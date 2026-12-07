package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"time"
)

type ingress struct {
	appSecret, verifyToken, threadsSecret, threadsToken string
	twilioToken, publicOrigin                           string
	telnyxKey                                           ed25519.PublicKey
	proxy                                               *httputil.ReverseProxy
}

func (i ingress) forward(w http.ResponseWriter, r *http.Request, verified func([]byte) bool) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1024*1024))
	if err != nil {
		var sizeError *http.MaxBytesError
		if errors.As(err, &sizeError) {
			http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
		} else {
			http.Error(w, "invalid body", http.StatusBadRequest)
		}
		return
	}
	if !verified(body) {
		http.Error(w, "invalid signature", http.StatusUnauthorized)
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	r.ContentLength = int64(len(body))
	i.proxy.ServeHTTP(w, r)
}

func main() {
	upstream, err := url.Parse(os.Getenv("BACKEND_URL"))
	key := os.Getenv("OMNI_INGRESS_KEY")
	if err != nil || upstream.Host == "" || key == "" {
		log.Fatal("BACKEND_URL and OMNI_INGRESS_KEY required")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.ResponseHeaderTimeout = 25 * time.Second
	proxy := &httputil.ReverseProxy{
		Transport: transport,
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(upstream)
			r.Out.Header.Del("X-Matched-Path")
			r.Out.Header.Set("X-Omni-Ingress", key)
		},
	}
	telnyxKey, _ := base64.StdEncoding.DecodeString(os.Getenv("TELNYX_PUBLIC_KEY"))
	i := ingress{
		appSecret: os.Getenv("META_APP_SECRET"), verifyToken: os.Getenv("META_VERIFY_TOKEN"),
		threadsSecret: os.Getenv("THREADS_APP_SECRET"), threadsToken: os.Getenv("THREADS_VERIFY_TOKEN"),
		twilioToken: os.Getenv("TWILIO_AUTH_TOKEN"), publicOrigin: strings.TrimRight(os.Getenv("PUBLIC_WEBHOOK_ORIGIN"), "/"),
		telnyxKey: telnyxKey, proxy: proxy,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	for _, path := range []string{"/webhook/messenger", "/webhook/instagram", "/webhook/threads"} {
		for _, method := range []string{"GET", "POST"} {
			mux.HandleFunc(method+" "+path, func(w http.ResponseWriter, r *http.Request) {
				if path == "/webhook/threads" {
					i.meta(w, r, i.threadsSecret, i.threadsToken)
				} else {
					i.meta(w, r, i.appSecret, i.verifyToken)
				}
			})
		}
	}
	mux.HandleFunc("GET /webhook/whatsapp", i.whatsapp)
	mux.HandleFunc("POST /webhook/whatsapp", i.whatsapp)
	mux.HandleFunc("POST /webhook/sms", i.twilio)
	mux.HandleFunc("POST /webhook/twilio-voice", i.twilio)
	mux.HandleFunc("GET /webhook/twilio-voice", i.twilio)
	mux.HandleFunc("POST /webhook/telnyx", func(w http.ResponseWriter, r *http.Request) {
		i.forward(w, r, func(body []byte) bool { return i.telnyxValid(r, body) })
	})
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = "0.0.0.0:8082"
	}
	server := &http.Server{
		Addr: address, Handler: mux, ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 15 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}
