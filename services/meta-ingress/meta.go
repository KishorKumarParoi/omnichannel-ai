package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
)

func validMetaSignature(secret string, r *http.Request, body []byte) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return secret != "" && hmac.Equal([]byte(expected), []byte(r.Header.Get("X-Hub-Signature-256")))
}

func (i ingress) meta(w http.ResponseWriter, r *http.Request, secret, token string) {
	if r.Method == http.MethodGet {
		query := r.URL.Query()
		challenge := query.Get("hub.challenge")
		if token == "" || challenge == "" || query.Get("hub.mode") != "subscribe" ||
			!hmac.Equal([]byte(token), []byte(query.Get("hub.verify_token"))) {
			http.Error(w, "verification failed", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = io.WriteString(w, challenge)
		return
	}
	i.forward(w, r, func(body []byte) bool { return validMetaSignature(secret, r, body) })
}
