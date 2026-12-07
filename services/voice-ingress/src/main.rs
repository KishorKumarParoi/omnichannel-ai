use axum::{
    Router,
    body::Body,
    extract::{Request, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
    serve::ListenerExt,
};
use std::{env, time::Duration};
use subtle::ConstantTimeEq;

#[derive(Clone)]
struct Ingress {
    client: reqwest::Client,
    backend: String,
    provider_key: String,
    internal_key: String,
}

async fn receive(State(ingress): State<Ingress>, request: Request) -> Response {
    let supplied = request
        .headers()
        .get("x-vapi-secret")
        .map(|value| value.as_bytes())
        .unwrap_or_default();
    if ingress.provider_key.is_empty()
        || !bool::from(supplied.ct_eq(ingress.provider_key.as_bytes()))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let (parts, body) = request.into_parts();
    // Vapi needs the synchronous tool result. Keep query parameters and the raw JSON intact.
    let Ok(body) = axum::body::to_bytes(body, 1024 * 1024).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let target = format!(
        "{}{}",
        ingress.backend,
        parts.uri.path_and_query().unwrap().as_str()
    );
    let mut upstream = ingress
        .client
        .post(target)
        .header("x-omni-ingress", &ingress.internal_key);
    if let Some(content_type) = parts.headers.get(header::CONTENT_TYPE) {
        upstream = upstream.header(header::CONTENT_TYPE, content_type);
    }
    let Ok(response) = upstream.body(body).send().await else {
        return StatusCode::BAD_GATEWAY.into_response();
    };
    let mut result = Response::builder().status(response.status());
    for name in [
        header::CONTENT_TYPE,
        header::CONTENT_ENCODING,
        header::CONTENT_LENGTH,
    ] {
        if let Some(value) = response.headers().get(&name) {
            result = result.header(name, value);
        }
    }
    result
        .body(Body::from_stream(response.bytes_stream()))
        .unwrap()
}

#[tokio::main]
async fn main() {
    let internal_key = env::var("OMNI_INGRESS_KEY").expect("OMNI_INGRESS_KEY required");
    assert!(!internal_key.is_empty(), "OMNI_INGRESS_KEY required");
    let ingress = Ingress {
        client: reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .tcp_nodelay(true)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap(),
        backend: env::var("BACKEND_URL")
            .expect("BACKEND_URL required")
            .trim_end_matches('/')
            .to_owned(),
        provider_key: env::var("VAPI_WEBHOOK_SECRET").unwrap_or_default(),
        internal_key,
    };
    let app = Router::new()
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .route("/webhook/vapi-tools", post(receive))
        .route("/api/vapi-tools", post(receive))
        .route("/webhook/vapi-end-of-call", post(receive))
        .route("/vapi-end-of-call", post(receive))
        .with_state(ingress);
    let listener = tokio::net::TcpListener::bind(
        env::var("LISTEN_ADDR").unwrap_or_else(|_| "0.0.0.0:8081".into()),
    )
    .await
    .unwrap();
    // Tool responses are small and synchronous. Flush them without waiting to coalesce packets.
    let listener = listener.tap_io(|socket| {
        let _ = socket.set_nodelay(true);
    });
    axum::serve(listener, app).await.unwrap();
}
