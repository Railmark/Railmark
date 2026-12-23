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

	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/railmark"
	"railmark/internal/testcli"
)

func sleepDraftSync() { time.Sleep(25 * time.Millisecond) }

func runFakeTokenSave(args []string) int {
	if len(args) == 1 && args[0] == "--version" {
		fmt.Println("tokensave 7.19.1")
		return 0
	}
	if len(args) >= 1 && args[0] == "init" {
		return 0
	}
	if len(args) >= 2 && args[0] == "tool" && args[1] == "search" {
		if _, err := os.Stat("refund.go"); err == nil {
			fmt.Println(`{"content":[{"type":"text","text":"[{\"name\":\"RefundRetry\",\"file\":\"refund.go\",\"line\":2}]"}]}`)
			return 0
		}
		if _, err := os.Stat("retry.ts"); err == nil {
			fmt.Println(`{"content":[{"type":"text","text":"[{\"name\":\"refundRetry\",\"file\":\"retry.ts\",\"line\":1}]"}]}`)
			return 0
		}
		fmt.Println(`{"content":[{"type":"text","text":"[]"}]}`)
		return 0
	}
	if len(args) >= 2 && args[0] == "tool" && args[1] == "callers" {
		fmt.Println(`{"content":[{"type":"text","text":"{\"matches\":[]}"}]}`)
		return 0
	}
	return 1
}

func (f *codeFixture) draftReq(slot string, revision int64, targets []WorkflowDeliveryRef, payload string) WorkflowDraftRequest {
	s := &f.desk.spaces
	return WorkflowDraftRequest{
		Mode: "local", SpaceKey: s.profile.Key(s.active), RequirementID: f.id,
		Revision: revision, Snapshot: f.event["snapshot"].(string),
		Targets: targets, Slot: slot, Provider: "codex", Payload: payload,
	}
}

func installFakeTokenSave(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	checked(t, err)
	bin := filepath.Join(dir, "tokensave")
	script := `#!/bin/sh
case "$1" in
  --version) echo "tokensave 7.19.1" ;;
  init) exit 0 ;;
  tool)
    if [ "$2" = "search" ]; then
      if [ -f refund.go ]; then
        printf '%s\n' '{"content":[{"type":"text","text":"[{\"name\":\"RefundRetry\",\"file\":\"refund.go\",\"line\":2}]"}]}'
      elif [ -f retry.ts ]; then
        printf '%s\n' '{"content":[{"type":"text","text":"[{\"name\":\"refundRetry\",\"file\":\"retry.ts\",\"line\":1}]"}]}'
      else
        printf '%s\n' '{"content":[{"type":"text","text":"[]"}]}'
      fi
    elif [ "$2" = "callers" ]; then
      printf '%s\n' '{"content":[{"type":"text","text":"{\"matches\":[]}"}]}'
    else
      exit 1
    fi
    ;;
  *) exit 1 ;;
esac
`
	checked(t, testcli.Write(bin, []byte(script)))
	return bin
}

func writeDraftSettings(t *testing.T, f *codeFixture, c codeSettings) {
	t.Helper()
	raw, err := json.Marshal(c)
	checked(t, err)
	checked(t, os.WriteFile(filepath.Join(f.desk.spaces.dir, "code-context.json"), raw, 0600))
}

func assertNoLeakedCheckout(t *testing.T, f *codeFixture) {
	t.Helper()
	files, err := os.ReadDir(filepath.Join(f.desk.spaces.dir, "automation"))
	if !os.IsNotExist(err) {
		checked(t, err)
	}
	if len(files) > 0 || f.git(t, "status", "--porcelain") != "" {
		t.Fatal("checkout leaked or original changed")
	}
}

func TestWorkflowDraftZeroSingleAndMultiRepo(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	ctx := t.Context()
	tsBin := installFakeTokenSave(t)

	var memHits atomic.Int32
	memSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		memHits.Add(1)
		io.Copy(io.Discard, r.Body)
		switch r.URL.Path {
		case "/memories":
			if r.Method == "POST" {
				fmt.Fprint(w, `{"results":[{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328"}]}`)
				return
			}
			fmt.Fprint(w, `{"results":[]}`)
		case "/search":
			fmt.Fprint(w, `{"results":[]}`)
		}
	}))
	defer memSrv.Close()
	writeDraftSettings(t, f, codeSettings{
		Mem0: mem0.Config{Enabled: true, Endpoint: memSrv.URL, APIKey: "synthetic"},
		TokenSave: struct {
			Enabled bool
			Binary  string
		}{Enabled: true, Binary: tsBin},
	})

	// 1. 0-repo early clarifier (revision=0, no targets): skips TokenSave, runs Snapshot + Mem0.
	t.Setenv("RAILMARK_DRAFT_OUT", `{"items":[{"id":"已知事实","text":"国内3次"},{"id":"待决策问题","text":"无"},{"id":"验收建议","text":"覆盖第4次"}]}`)
	zeroReq := f.draftReq("clarifier", 0, nil, `{"intent":"produce","role":"需求主持","node":"需求主持","instructions":"梳理","requiredOutputs":["已知事实","待决策问题","验收建议"],"requirement":{"title":"伪造"},"decisions":[["伪造问题","伪造答案"]]}`)
	reply, err := a.WorkflowDraft(ctx, zeroReq)
	checked(t, err)
	if len(reply.Items) != 3 || memHits.Load() == 0 {
		t.Fatalf("0-repo clarifier failed: reply=%+v memHits=%d", reply, memHits.Load())
	}
	raw, err := os.ReadFile(f.log)
	checked(t, err)
	body := string(raw)
	if strings.Contains(body, "伪造答案") || !strings.Contains(body, decision) || strings.Contains(body, "refund.go") {
		t.Fatalf("0-repo envelope violated isolation: %s", body)
	}
	assertNoLeakedCheckout(t, f)

	// 2. Post-freeze slot MUST reject revision=0.
	badRev := f.draftReq("architect", 0, nil, `{"intent":"assist","role":"架构","node":"架构","instructions":"拆解"}`)
	if _, err := a.WorkflowDraft(ctx, badRev); err == nil {
		t.Fatal("post-freeze slot accepted revision=0")
	}

	// 3. Multi-repo (2 repos): round-robin verified Locations + per-repo difference + zero leaked checkouts.
	webRepo := filepath.Join(filepath.Dir(f.repo), "web")
	checked(t, os.Mkdir(webRepo, 0700))
	f.repo, webRepo = webRepo, f.repo
	f.git(t, "init", "-b", "main")
	checked(t, os.WriteFile(filepath.Join(f.repo, "retry.ts"), []byte("export function refundRetry() { return 6 }\n"), 0600))
	f.git(t, "add", ".")
	f.git(t, "commit", "-m", "web fixture")
	f.repo, webRepo = webRepo, f.repo
	webDir, err := f.desk.current().ImportProject(ctx, webRepo, 0, "web")
	checked(t, err)
	f.input.Projects = append(f.input.Projects, railmark.ProjectLink{DirectoryID: webDir.ID, Group: "frontend", Branch: "main", State: "todo"})
	f.update(t)

	t.Setenv("RAILMARK_DRAFT_OUT", `{"items":[{"id":"AC1","text":"统一前后端重试上限为3"}]}`)
	targets := []WorkflowDeliveryRef{
		{DirectoryID: webDir.ID, Group: "frontend", Branch: "main"},
		{DirectoryID: f.dir, Group: "backend", Branch: "main"},
	}
	multiReq := f.draftReq("architect", 1, targets, `{"intent":"produce","role":"架构拆解","node":"架构拆解","instructions":"按条款拆解","requiredOutputs":["AC1"]}`)
	reply, err = a.WorkflowDraft(ctx, multiReq)
	checked(t, err)
	if len(reply.Items) != 1 {
		t.Fatalf("multi-repo reply: %+v", reply)
	}
	raw, err = os.ReadFile(f.log)
	checked(t, err)
	var env evidence.WorkflowEnvelope
	checked(t, json.Unmarshal(raw[strings.IndexByte(string(raw), '{'):], &env))
	if len(env.Evidence.Code) != 2 || len(env.Evidence.Differences) != 2 {
		t.Fatalf("expected 2 repo locations and 2 differences: code=%+v diffs=%+v", env.Evidence.Code, env.Evidence.Differences)
	}
	assertNoLeakedCheckout(t, f)
}

func TestWorkflowDraftRejectsDriftAndModeSpoofing(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	ctx := t.Context()

	// Mode spoofing guards
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"云端建议"}`)
	for _, bad := range []WorkflowDraftRequest{
		{Mode: "", Provider: "codex", Payload: `{"intent":"assist"}`},
		{Mode: "local", SpaceKey: "", RequirementID: f.id, Slot: "clarifier", Provider: "codex", Payload: `{"intent":"assist"}`},
		{Mode: "cloud", SpaceKey: f.desk.spaces.profile.Key(f.desk.spaces.active), Provider: "codex", Payload: `{"intent":"assist"}`},
	} {
		if _, err := a.WorkflowDraft(ctx, bad); err == nil {
			t.Fatalf("accepted invalid mode/spaceKey: %+v", bad)
		}
	}
	if _, err := a.WorkflowDraft(ctx, WorkflowDraftRequest{Mode: "cloud", Provider: "codex", Payload: `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`}); err == nil {
		t.Fatal("accepted unauthenticated cloud draft without scope or session")
	}
	gx := &GitOps{desk: f.desk}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, nil)
	scope := mock.scope("prof-a", 10, 1, "u1")
	mock.bindSession(t, a, gx, scope, 10, "tok-u1", nil)
	cloudReply, err := a.WorkflowDraft(ctx, mock.draft(WorkflowDraftRequest{Mode: "cloud", GitScope: scope, CloudTeamID: 10, Provider: "codex", Payload: `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`}, f.id))
	checked(t, err)
	if cloudReply.Output != "云端建议" {
		t.Fatalf("cloud mode failed: %+v", cloudReply)
	}

	// Mid-flight drift (post-LLM discard) for switch, cancel, requirement, delivery, branch.
	for _, mode := range []string{"switch", "cancel", "requirement", "delivery", "branch"} {
		t.Run(mode, func(t *testing.T) {
			fx := newCodeFixture(t)
			au := &Automation{desk: fx.desk}
			syncDir := t.TempDir()
			t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
			t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"过期建议"}`)
			reqCtx, cancel := context.WithCancel(t.Context())
			defer cancel()
			targets := []WorkflowDeliveryRef{{DirectoryID: fx.dir, Group: "backend", Branch: "main"}}
			req := fx.draftReq("sre", 1, targets, `{"intent":"assist","role":"稳定性","node":"稳定性","instructions":"检查风险"}`)
			done := make(chan error, 1)
			go func() { _, err := au.WorkflowDraft(reqCtx, req); done <- err }()

			ready := filepath.Join(syncDir, "ready")
			deadline := time.Now().Add(8 * time.Second)
			for time.Now().Before(deadline) {
				if _, err := os.Stat(ready); err == nil {
					break
				}
				time.Sleep(15 * time.Millisecond)
			}
			if _, err := os.Stat(ready); err != nil {
				t.Fatal("draft subprocess did not start")
			}
			switch mode {
			case "cancel":
				cancel()
			case "switch":
				checked(t, fx.desk.SelectSpace(9, fx.desk.spaces.profile.Key(9)))
				checked(t, fx.desk.SelectSpace(1, fx.desk.spaces.profile.Key(1)))
			case "requirement":
				fx.input.Acceptance = "已变更"
				fx.update(t)
			case "delivery":
				fx.input.Projects[0].Branch = "new"
				fx.update(t)
			case "branch":
				fx.git(t, "commit", "--allow-empty", "-m", "moved")
			}
			checked(t, os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600))
			if err := <-done; err == nil {
				t.Fatalf("%s: stale workflow draft was not discarded", mode)
			}
			assertNoLeakedCheckout(t, fx)
		})
	}
}
