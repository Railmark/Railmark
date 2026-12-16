package direct

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSaveLoadResolveAndMaskKeys(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("XAI_API_KEY", "xai-env-12345678")
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("GEMINI_API_KEY", "")
	t.Setenv("GOOGLE_API_KEY", "")

	cfgPath := filepath.Join(t.TempDir(), "ai-providers.json")
	statuses, err := SaveProvider(cfgPath, DirectProviderInput{
		ID:      "openai",
		APIKey:  "sk-openai-secret-9876",
		Model:   "gpt-5.4",
		Default: true,
	})
	if err != nil {
		t.Fatalf("SaveProvider failed: %v", err)
	}
	raw, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatalf("expected config file written: %v", err)
	}
	info, err := os.Stat(cfgPath)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("expected 0600 file perms, got %v err=%v", info.Mode().Perm(), err)
	}
	if !strings.Contains(string(raw), "sk-openai-secret-9876") {
		t.Fatal("expected api key persisted in config file")
	}

	byID := map[string]DirectProviderStatus{}
	for _, s := range statuses {
		byID[s.ID] = s
	}
	if !byID["openai"].Configured || byID["openai"].FromEnv || byID["openai"].KeyHint != "sk-o••••9876" || !byID["openai"].IsDefault {
		t.Fatalf("unexpected openai status: %+v", byID["openai"])
	}
	if !byID["grok"].Configured || !byID["grok"].FromEnv || byID["grok"].KeyHint != "xai-••••5678" {
		t.Fatalf("unexpected grok env status: %+v", byID["grok"])
	}

	// Updating model without re-sending apiKey keeps saved key intact.
	statuses, err = SaveProvider(cfgPath, DirectProviderInput{
		ID:    "openai",
		Model: "o3",
	})
	if err != nil {
		t.Fatalf("SaveProvider update failed: %v", err)
	}
	resolved, err := ResolveProvider(cfgPath, "auto", "")
	if err != nil || resolved.ID != "openai" || resolved.APIKey != "sk-openai-secret-9876" || resolved.Model != "o3" {
		t.Fatalf("unexpected auto resolve: %+v err=%v", resolved, err)
	}

	// ClearKey removes saved key.
	statuses, err = SaveProvider(cfgPath, DirectProviderInput{ID: "openai", ClearKey: true})
	if err != nil {
		t.Fatalf("ClearKey failed: %v", err)
	}
	if _, err := ResolveProvider(cfgPath, "openai", ""); err == nil {
		t.Fatal("expected error after clearing openai key")
	}
	if resAuto, err := ResolveProvider(cfgPath, "auto", ""); err != nil || resAuto.ID != "grok" {
		t.Fatalf("expected fallback auto resolve to grok env, got %+v err=%v", resAuto, err)
	}
	_ = statuses
}

func TestCompleteJSONWithMockOpenAIServer(t *testing.T) {
	var authHeader string
	var capturedModel string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader = r.Header.Get("Authorization")
		var body struct {
			Model string `json:"model"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		capturedModel = body.Model
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"chatcmpl-1","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"` + "```json\\n{\\\"title\\\":\\\"支持 Grok 直连\\\"}\\n```" + `"}}]}`))
	}))
	defer server.Close()

	cfgPath := filepath.Join(t.TempDir(), "ai-providers.json")
	if _, err := SaveProvider(cfgPath, DirectProviderInput{
		ID:      "grok",
		APIKey:  "xai-test-key",
		BaseURL: server.URL + "/v1",
		Model:   "grok-4",
	}); err != nil {
		t.Fatal(err)
	}

	resolved, err := ResolveProvider(cfgPath, "api:grok", "")
	if err != nil {
		t.Fatal(err)
	}
	out, err := CompleteJSON(context.Background(), resolved, "sys", "usr", "")
	if err != nil {
		t.Fatalf("CompleteJSON failed: %v", err)
	}
	if authHeader != "Bearer xai-test-key" || capturedModel != "grok-4" {
		t.Fatalf("unexpected request auth=%q model=%q", authHeader, capturedModel)
	}
	var parsed struct {
		Title string `json:"title"`
	}
	if json.Unmarshal(out, &parsed) != nil || parsed.Title != "支持 Grok 直连" {
		t.Fatalf("unexpected parsed JSON: %s", string(out))
	}
}
