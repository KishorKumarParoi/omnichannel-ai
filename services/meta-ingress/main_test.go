package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestTelnyxVerification(t *testing.T) {
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	service := ingress{telnyxKey: pub}
	body := []byte(`{"data":{"payload":{}}}`)
	now := time.Now().Unix()

	for _, tc := range []struct {
		name     string
		age      int64
		tampered bool
		want     bool
	}{
		{"fresh", 0, false, true},
		{"tampered", 0, true, false},
		{"expired", 301, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/webhook/telnyx", nil)
			timestamp := strconv.FormatInt(now-tc.age, 10)
			signature := ed25519.Sign(key, append([]byte(timestamp+"|"), body...))
			req.Header.Set("Telnyx-Timestamp", timestamp)
			req.Header.Set("Telnyx-Signature-Ed25519", base64.StdEncoding.EncodeToString(signature))
			candidate := body
			if tc.tampered {
				candidate = []byte("{}")
			}
			if service.telnyxValid(req, candidate) != tc.want {
				t.Fatal("unexpected Telnyx verification result")
			}
		})
	}
}
