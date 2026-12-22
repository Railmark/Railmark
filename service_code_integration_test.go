package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo"
	"railmark/internal/automation/mem0"
	"railmark/internal/railmark"
)

func (f *codeFixture) config(t *testing.T, c codeSettings) {
	t.Helper()
	raw, err := json.Marshal(c)
	checked(t, err)
	checked(t, os.WriteFile(filepath.Join(f.desk.spaces.dir, "code-context.json"), raw, 0600))
}

func (f *codeFixture) clean(t *testing.T) {
	t.Helper()
	files, err := os.ReadDir(filepath.Join(f.desk.spaces.dir, "automation"))
	if !os.IsNotExist(err) {
		checked(t, err)
	}
	if len(files) > 0 || f.git(t, "status", "--porcelain") != "" {
		t.Fatal("checkout leaked or original changed")
	}
}

func TestJointLocalTools(t *testing.T) {
	bin, file := os.Getenv("RAILMARK_TEST_TOKENSAVE"), os.Getenv("RAILMARK_TEST_MEM0_FILE")
	if bin == "" || file == "" {
		t.Skip("requires isolated tools")
	}
	f := newCodeFixture(t)
	before := f.git(t, "config", "--local", "--list")
	raw, err := os.ReadFile(file)
	checked(t, err)
	var c codeSettings
	checked(t, json.Unmarshal(raw, &c.Mem0))
	if !strings.HasPrefix(c.Mem0.Endpoint, "http://127.0.0.1:") {
		t.Fatal("only use disposable local OSS")
	}
	c.TokenSave.Binary = bin
	for _, mode := range []int{0, 1, 2, 3} {
		c.TokenSave.Enabled = mode&1 != 0
		c.Mem0.Enabled = mode&2 != 0
		f.config(t, c)
		var messages []string
		start := time.Now()
		result, err := (&Automation{desk: f.desk}).runCode(t.Context(), f.id, f.dir, "backend", "main", "codex", func(s string) { messages = append(messages, s) })
		checked(t, err)
		log := strings.Join(messages, " ")
		prompt, err := os.ReadFile(f.log)
		checked(t, err)
		if strings.Contains(log, decision) || strings.Contains(log, c.Mem0.APIKey) || strings.Contains(string(prompt), c.Mem0.APIKey) {
			t.Fatal("disclosed data")
		}
		t.Logf("mode=%d elapsed=%s bytes=%d %s", mode, time.Since(start), len(prompt), log)
		if strings.Contains(log, "TokenSave") != c.TokenSave.Enabled || strings.Contains(log, "Mem0") != c.Mem0.Enabled ||
			c.Mem0.Enabled && !strings.Contains(log, "Mem0 命中 1 采纳 1") ||
			strings.Contains(string(prompt), "refund.go") != c.TokenSave.Enabled ||
			strings.Count(string(prompt), decision) != 1 || len(result.Changes) != 0 || result.Directory != "" {
			t.Error("unexpected routing", mode)
		}
		f.clean(t)
	}
	f.input.Scope = "国内、跨境"
	f.update(t)
	for _, bot := range []string{"codex", "claude"} {
		body, err := f.run(t.Context(), bot)
		checked(t, err)
		if strings.Count(body, decision) != 1 || !strings.Contains(body, "新增范围未确认") || !strings.Contains(body, "实现差异") ||
			!strings.Contains(body, "return 5") || !strings.Contains(body, `"Calls":"RefundRetry"`) {
			t.Errorf("%s missing scoped difference", bot)
		}
		t.Logf("%s expanded=%d B", bot, len(body))
		f.clean(t)
	}
	checked(t, os.WriteFile(filepath.Join(f.repo, "refund.go"), []byte("package refund\nfunc RefundRetry() int { return 7 }\n"), 0600))
	f.git(t, "commit", "-am", "next commit")
	t.Setenv("RAILMARK_EDIT", "1")
	result, err := (&Automation{desk: f.desk}).RunRequirementAutomation(t.Context(), f.id, f.dir, "backend", "main", "claude", &mygo.Channel[string]{})
	checked(t, err)
	prompt, err := os.ReadFile(f.log)
	checked(t, err)
	if len(result.Changes) != 1 || result.Changes[0].Path != "edit.ts" || result.BaseCommit != f.git(t, "rev-parse", "HEAD") ||
		!strings.Contains(string(prompt), "return 7") || strings.Contains(string(prompt), "return 5") || f.git(t, "status", "--porcelain") != "" ||
		before != f.git(t, "config", "--local", "--list") {
		t.Fatal("wrong changes, commit, index or config")
	}
	t.Log("changed", result.Changes)
}

func TestCodeRejectLateResults(t *testing.T) {
	for _, mode := range []string{"switch", "cancel", "requirement", "branch", "delivery"} {
		t.Run(mode, func(t *testing.T) {
			f := newCodeFixture(t)
			wait, release := make(chan struct{}, 1), make(chan struct{})
			var calls atomic.Int32
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				io.Copy(io.Discard, r.Body)
				if r.URL.Path == "/memories" {
					wait <- struct{}{}
					<-release
				}
				fmt.Fprint(w, `{"results":[{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","memory":"伪造的历史"}]}`)
			}))
			defer s.Close()
			f.config(t, codeSettings{Mem0: mem0.Config{Enabled: true, Endpoint: s.URL, APIKey: "synthetic"}})
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			done := make(chan error, 1)
			go func() { _, err := f.run(ctx, "codex"); done <- err }()
			select {
			case <-wait:
			case <-time.After(10 * time.Second):
				close(release)
				t.Fatal("no memory operation")
			}
			func() {
				defer close(release)
				switch mode {
				case "cancel":
					cancel()
				case "switch":
					checked(t, f.desk.SelectSpace(9, f.desk.spaces.profile.Key(9)))
					id, err := f.desk.current().SaveRequirement(t.Context(), railmark.SaveRequirementInput{Title: "另一空间", State: "todo"})
					checked(t, err)
					if id != f.id {
						t.Fatal("need overlapping IDs")
					}
					checked(t, f.desk.SelectSpace(1, f.desk.spaces.profile.Key(1)))
				case "requirement":
					f.input.Acceptance = "已变更"
					f.update(t)
				case "delivery":
					_, err := f.desk.current().UpdateDeliveryField(t.Context(), f.id, f.dir, "backend", "branch", "new", 1)
					checked(t, err)
				case "branch":
					f.git(t, "commit", "--allow-empty", "-m", "moved")
				}
			}()
			if err := <-done; err == nil || strings.Contains(err.Error(), decision) {
				t.Fatal("stale task accepted or content leaked")
			}
			if _, err := os.Stat(f.log); !os.IsNotExist(err) {
				t.Fatal("editor started")
			}
			if calls.Load() != 1 {
				t.Error("operation after invalidation", calls.Load())
			}
			f.clean(t)
		})
	}
}

func TestCodeServiceDegrades(t *testing.T) {
	f := newCodeFixture(t)
	var count atomic.Int32
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		http.Error(w, "private failure", 500)
	}))
	defer bad.Close()
	c := codeSettings{Mem0: mem0.Config{Endpoint: bad.URL, APIKey: "synthetic"}}
	c.TokenSave.Binary = filepath.Join(f.repo, "tokensave")
	f.config(t, c)
	_, err := f.run(t.Context(), "codex")
	checked(t, err)
	if count.Load() != 0 {
		t.Fatal("disabled service accessed")
	}
	c.Mem0.Enabled = true
	c.TokenSave.Enabled = true
	f.config(t, c)
	body, err := f.run(t.Context(), "claude")
	checked(t, err)
	if count.Load() == 0 || strings.Count(body, decision) != 1 || strings.Contains(body, "private failure") {
		t.Fatal("degradation failed")
	}
	f.clean(t)
}
