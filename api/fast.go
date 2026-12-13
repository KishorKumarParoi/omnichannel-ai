package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	defaultVapiPublicKey = "48c227b4-a687-446b-a633-09dbf479e587"
	defaultSophiaID      = "47b92dd7-6751-4c12-b531-23adf3614d35"
	defaultMarcusID      = "b23fc3d1-5b92-44fb-97f0-4f66d2af2cc9"
	defaultRileyID       = "2c981c2c-db26-40c5-b988-be4320ccbbd2"
	defaultKishorID      = "f757f914-c3d7-432c-b81b-830f0d21b017"
	defaultTasnimID      = "a2a1355f-2a93-4ebf-a5f1-fc84d8286688"
	defaultRaiyanID      = "540fd7be-9e09-4373-b68d-d3b188080533"
	defaultSquadID       = "767bf6bc-c1fb-4de8-bc32-d33d2522d07b"
	vapiUserAgent        = "OmniVoice/2.0 (+https://omnivoice.chat)"
)

var (
	vapiCacheMu     sync.RWMutex
	vapiCacheExpiry time.Time
	cachedSophiaID  string
	cachedSquadID   string
	httpClient      = &http.Client{Timeout: 3500 * time.Millisecond}
)

func envFirst(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

func envOr(fallback string, keys ...string) string {
	if v := envFirst(keys...); v != "" {
		return v
	}
	return fallback
}

func vapiGetJSON(url, apiKey string, out any) int {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return 0
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", vapiUserAgent)

	resp, err := httpClient.Do(req)
	if err != nil {
		return 0
	}
	defer resp.Body.Close()
	if out != nil && resp.StatusCode == http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
		_ = json.Unmarshal(body, out)
	}
	return resp.StatusCode
}

func resolveLiveVapiIDs(configuredAssistant, configuredSquad string) (string, string) {
	now := time.Now()
	vapiCacheMu.RLock()
	if now.Before(vapiCacheExpiry) && (cachedSophiaID != "" || cachedSquadID != "") {
		a, s := cachedSophiaID, cachedSquadID
		vapiCacheMu.RUnlock()
		if a == "" {
			a = configuredAssistant
		}
		if s == "" {
			s = configuredSquad
		}
		return a, s
	}
	vapiCacheMu.RUnlock()

	apiKey := envFirst("VAPI_API_KEY", "VAPI_PRIVATE_KEY")
	if apiKey == "" {
		return configuredAssistant, configuredSquad
	}

	resolvedAssistant := configuredAssistant
	resolvedSquad := configuredSquad

	var wg sync.WaitGroup
	wg.Add(2)

	go func() {
		defer wg.Done()
		if configuredAssistant == "" {
			return
		}
		if vapiGetJSON("https://api.vapi.ai/assistant/"+configuredAssistant, apiKey, nil) == http.StatusOK {
			return
		}
		var list []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if vapiGetJSON("https://api.vapi.ai/assistant?limit=20", apiKey, &list) == http.StatusOK && len(list) > 0 {
			for _, item := range list {
				lower := strings.ToLower(item.Name)
				if strings.Contains(lower, "sophia") || strings.Contains(lower, "receptionist") {
					resolvedAssistant = item.ID
					return
				}
			}
			resolvedAssistant = list[0].ID
		}
	}()

	go func() {
		defer wg.Done()
		if configuredSquad == "" {
			return
		}
		if vapiGetJSON("https://api.vapi.ai/squad/"+configuredSquad, apiKey, nil) == http.StatusOK {
			return
		}
		var list []struct {
			ID string `json:"id"`
		}
		if vapiGetJSON("https://api.vapi.ai/squad?limit=10", apiKey, &list) == http.StatusOK && len(list) > 0 {
			resolvedSquad = list[0].ID
		}
	}()

	wg.Wait()

	vapiCacheMu.Lock()
	cachedSophiaID = resolvedAssistant
	cachedSquadID = resolvedSquad
	vapiCacheExpiry = time.Now().Add(10 * time.Minute)
	vapiCacheMu.Unlock()

	return resolvedAssistant, resolvedSquad
}

func writeJSON(w http.ResponseWriter, status int, cacheControl string, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-OmniVoice-Runtime", "go-fastpath")
	if cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// Handler serves latency-critical OmniVoice endpoints natively in Go (~2ms warm, ~20ms cold).
func Handler(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimSuffix(r.URL.Path, "/")
	if path == "" {
		path = "/"
	}

	// Support explicit ?route= from vercel.json rewrites as well as direct path matching.
	route := strings.TrimSpace(r.URL.Query().Get("route"))
	if route == "" {
		switch {
		case path == "/health" || path == "/api/health":
			route = "health"
		case path == "/api/config":
			route = "config"
		case path == "/api/voice/vapi-config":
			route = "vapi-config"
		default:
			route = "health"
		}
	}

	switch route {
	case "health":
		writeJSON(w, http.StatusOK, "no-store", map[string]any{
			"status":    "healthy",
			"service":   "Universal AI Voice Receptionist",
			"version":   "2.0.0",
			"runtime":   "go",
			"timestamp": float64(time.Now().UnixNano()) / 1e9,
		})
		return

	case "config":
		writeJSON(w, http.StatusOK, "public, max-age=0, s-maxage=300, stale-while-revalidate=86400", map[string]any{
			"vapi_public_key":       envFirst("VAPI_PUBLIC_KEY", "VAPI_PUBLIC_API_KEY", "VAPI_PUBLIC"),
			"vapi_assistant_id":     envOr(defaultSophiaID, "VAPI_SOPHIA_ASSISTANT_ID", "VAPI_ASSISTANT_ID"),
			"clerk_publishable_key": envFirst("CLERK_PUBLISHABLE_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
			"omnivoice_url":         envOr("https://omnivoice.chat", "OMNIVOICE_URL"),
			"runtime":               "go",
		})
		return

	case "vapi-config":
		publicKey := envOr(defaultVapiPublicKey, "VAPI_PUBLIC_API_KEY", "VAPI_PUBLIC_KEY", "VAPI_PUBLIC")
		configuredSophia := envOr(defaultSophiaID, "VAPI_SOPHIA_ASSISTANT_ID", "VAPI_ASSISTANT_ID")
		configuredSquad := envOr(defaultSquadID, "VAPI_SQUAD_ID")
		sophiaID, squadID := resolveLiveVapiIDs(configuredSophia, configuredSquad)
		rileyID := envOr(defaultRileyID, "VAPI_RILEY_ASSISTANT_ID")
		marcusID := envOr(defaultMarcusID, "VAPI_MARCUS_ASSISTANT_ID")
		kishorID := envOr(defaultKishorID, "VAPI_KISHOR_ASSISTANT_ID")
		tasnimID := envOr(defaultTasnimID, "VAPI_TASNIM_ASSISTANT_ID")
		raiyanID := envOr(defaultRaiyanID, "VAPI_RAIYAN_ASSISTANT_ID")

		writeJSON(w, http.StatusOK, "public, max-age=0, s-maxage=60, stale-while-revalidate=300", map[string]any{
			"status":      "success",
			"runtime":     "go",
			"publicKey":   publicKey,
			"assistantId": sophiaID,
			"rileyId":     rileyID,
			"sophiaId":    sophiaID,
			"marcusId":    marcusID,
			"kishorId":    kishorID,
			"tasnimId":    tasnimID,
			"raiyanId":    raiyanID,
			"squadId":     squadID,
			"assistants": map[string]string{
				"riley":  rileyID,
				"sophia": sophiaID,
				"marcus": marcusID,
				"kishor": kishorID,
				"tasnim": tasnimID,
				"raiyan": raiyanID,
				"squad":  squadID,
			},
			"roster": []map[string]string{
				{"id": rileyID, "key": "riley", "name": "Riley", "role": "Salon Owner & Managing Partner"},
				{"id": sophiaID, "key": "sophia", "name": "Sophia", "role": "Lead Concierge & Receptionist"},
				{"id": marcusID, "key": "marcus", "name": "Marcus Vance", "role": "Creative Director & Master Stylist"},
				{"id": kishorID, "key": "kishor", "name": "Kishor", "role": "AI Forward Deployment Engineer"},
				{"id": tasnimID, "key": "tasnim", "name": "Tasnim", "role": "Head of Sales & Growth Strategy"},
				{"id": raiyanID, "key": "raiyan", "name": "Raiyan", "role": "Director of Communications & PR"},
			},
			"sdkLoaded": publicKey != "" && (sophiaID != "" || squadID != ""),
		})
		return

	default:
		writeJSON(w, http.StatusNotFound, "no-store", map[string]any{"error": "route not found", "runtime": "go"})
	}
}
