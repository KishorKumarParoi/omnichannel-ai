package main

import (
	"encoding/json"
	"mime"
	"net/http"
)

func (i ingress) whatsapp(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		i.meta(w, r, i.appSecret, i.verifyToken)
		return
	}
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media == "application/x-www-form-urlencoded" {
		i.twilio(w, r)
		return
	}
	// Match the provider to the payload shape FastAPI uses to select a dispatch path.
	i.forward(w, r, func(body []byte) bool {
		var payload struct {
			Data map[string]json.RawMessage
		}
		if json.Unmarshal(body, &payload) != nil {
			return false
		}
		if _, telnyx := payload.Data["payload"]; telnyx {
			return i.telnyxValid(r, body)
		}
		return validMetaSignature(i.appSecret, r, body)
	})
}
