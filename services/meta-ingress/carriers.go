package main

import (
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"io"
	"mime"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"time"
)

func (i ingress) twilio(w http.ResponseWriter, r *http.Request) {
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if r.Method == http.MethodPost && media != "application/x-www-form-urlencoded" {
		http.Error(w, "unsupported content type", http.StatusUnsupportedMediaType)
		return
	}

	i.forward(w, r, func(body []byte) bool {
		if i.twilioToken == "" || i.publicOrigin == "" {
			return false
		}
		form, err := url.ParseQuery(string(body))
		if err != nil {
			return false
		}
		keys := make([]string, 0, len(form))
		for key := range form {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		mac := hmac.New(sha1.New, []byte(i.twilioToken))
		io.WriteString(mac, i.publicOrigin+r.URL.RequestURI())
		for _, key := range keys {
			// Twilio includes unique values in lexical order for repeated parameters.
			sort.Strings(form[key])
			for n, value := range form[key] {
				if n == 0 || value != form[key][n-1] {
					io.WriteString(mac, key)
					io.WriteString(mac, value)
				}
			}
		}
		expected := base64.StdEncoding.EncodeToString(mac.Sum(nil))
		return hmac.Equal([]byte(expected), []byte(r.Header.Get("X-Twilio-Signature")))
	})
}

func (i ingress) telnyxValid(r *http.Request, body []byte) bool {
	timestamp := r.Header.Get("Telnyx-Timestamp")
	seconds, err := strconv.ParseInt(timestamp, 10, 64)
	now := time.Now().Unix()
	if err != nil || seconds < now-300 || seconds > now+300 || len(i.telnyxKey) != ed25519.PublicKeySize {
		return false
	}
	signature, err := base64.StdEncoding.DecodeString(r.Header.Get("Telnyx-Signature-Ed25519"))
	return err == nil && ed25519.Verify(i.telnyxKey, append([]byte(timestamp+"|"), body...), signature)
}
