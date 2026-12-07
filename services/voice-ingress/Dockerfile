FROM rust:1.100-bookworm AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src/ src/
RUN cargo build --locked --release

FROM debian:bookworm-slim
COPY --from=build /build/target/release/voice-ingress /usr/local/bin/voice-ingress
USER 65532:65532
EXPOSE 8081
ENTRYPOINT ["/usr/local/bin/voice-ingress"]
