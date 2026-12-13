package automation

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSearchSkillsRegistry(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/search" {
			http.NotFound(w, r)
			return
		}
		if r.URL.Query().Get("q") != "react" {
			t.Fatalf("unexpected query: %q", r.URL.Query().Get("q"))
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"skills": []map[string]any{
				{
					"id":       "vercel-labs/agent-skills/vercel-react-best-practices",
					"source":   "vercel-labs/agent-skills",
					"skillId":  "vercel-react-best-practices",
					"name":     "vercel-react-best-practices",
					"installs": 985287,
				},
				{
					"id":       "vercel-labs/agent-skills/vercel-react-best-practices",
					"source":   "vercel-labs/agent-skills",
					"skillId":  "vercel-react-best-practices",
					"name":     "duplicate",
					"installs": 1,
				},
			},
		})
	}))
	defer server.Close()

	prev := skillsRegistryBaseURL
	skillsRegistryBaseURL = server.URL
	defer func() { skillsRegistryBaseURL = prev }()

	items, err := SearchSkillsRegistry(context.Background(), " react ", 12)
	if err != nil {
		t.Fatalf("SearchSkillsRegistry error: %v", err)
	}
	if len(items) != 1 || items[0].SkillID != "vercel-react-best-practices" || items[0].Installs != 985287 {
		t.Fatalf("unexpected items: %+v", items)
	}

	empty, err := SearchSkillsRegistry(context.Background(), "   ", 12)
	if err != nil || len(empty) != 0 {
		t.Fatalf("expected empty slice for blank query, got %+v, %v", empty, err)
	}
}

func TestFetchRegistrySkillAndFallback(t *testing.T) {
	skillsServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/download/vercel-labs/agent-skills/vercel-react-best-practices":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"files": []map[string]string{
					{"path": "README.md", "contents": "fallback"},
					{
						"path": "SKILL.md",
						"contents": "---\nname: React Best Practices\ndescription: Performance guidelines for React\n---\n\n# Overview\n\n- Eliminate waterfalls",
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer skillsServer.Close()

	ghServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/acme/skills/main/skills/audit/SKILL.md" {
			_, _ = w.Write([]byte("---\nname: Audit\nsummary: Security check\n---\n\nCheck auth boundaries."))
			return
		}
		http.NotFound(w, r)
	}))
	defer ghServer.Close()

	prevBase, prevGH := skillsRegistryBaseURL, githubRawBaseURL
	skillsRegistryBaseURL = skillsServer.URL
	githubRawBaseURL = ghServer.URL
	defer func() {
		skillsRegistryBaseURL = prevBase
		githubRawBaseURL = prevGH
	}()

	detail, err := FetchRegistrySkill(context.Background(), "vercel-labs/agent-skills", "vercel-react-best-practices")
	if err != nil {
		t.Fatalf("FetchRegistrySkill error: %v", err)
	}
	if detail.Name != "React Best Practices" || detail.Summary != "Performance guidelines for React" {
		t.Fatalf("unexpected metadata: %+v", detail)
	}
	if !strings.HasPrefix(detail.Instructions, "# Overview") || !strings.Contains(detail.URL, "vercel-labs/agent-skills/vercel-react-best-practices") {
		t.Fatalf("unexpected detail body/url: %+v", detail)
	}

	fallback, err := FetchRegistrySkill(context.Background(), "acme/skills", "audit")
	if err != nil {
		t.Fatalf("expected GitHub raw fallback to succeed: %v", err)
	}
	if fallback.Name != "Audit" || fallback.Instructions != "Check auth boundaries." {
		t.Fatalf("unexpected fallback detail: %+v", fallback)
	}

	if _, err := FetchRegistrySkill(context.Background(), "../etc", "passwd"); err == nil {
		t.Fatal("expected path traversal source to fail")
	}
}
