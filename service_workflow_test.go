package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/bot"
)

func (f *codeFixture) order() WorkflowTarget {
	s := &f.desk.spaces
	return WorkflowTarget{SpaceKey: s.profile.Key(s.active), RequirementID: f.id, DirectoryID: f.dir, Group: "backend", Branch: "main", Revision: 1, Snapshot: f.event["snapshot"].(string), Provider: "claude", Context: `{"task":"AC1"}`}
}

func TestWorkflowDelivery(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	req := f.order()
	ctx := t.Context()
	t.Setenv("RAILMARK_EDIT", "1")
	for _, bad := range []func(*WorkflowTarget){func(r *WorkflowTarget) { r.Revision++ }, func(r *WorkflowTarget) { r.SpaceKey = "wrong" }, func(r *WorkflowTarget) { r.Snapshot = "{}" }} {
		invalid := req
		bad(&invalid)
		if _, err := a.EditWorkflow(ctx, invalid, nil); err == nil {
			t.Fatal("stale order accepted")
		}
	}
	result, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	if result.Digest == "" || result.Artifact == "" || result.Directory == "" {
		t.Fatal(result)
	}
	req.Artifact = result.Artifact
	v, err := a.VerifyWorkflow(ctx, req, false)
	checked(t, err)
	if v.Status != "manual" || !strings.Contains(v.Diff, "export const") || v.Digest != result.Digest {
		t.Fatal(v)
	}
	t.Setenv("RAILMARK_EDIT", "")
	retry, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	if retry.Directory == result.Directory || retry.Digest != result.Digest {
		t.Fatal("repair lost prior changes")
	}
	checked(t, os.WriteFile(filepath.Join(result.Directory, "edit.ts"), []byte("changed"), 0600))
	if _, err := a.VerifyWorkflow(ctx, req, false); err == nil {
		t.Fatal("accepted tampered copy")
	}
	if _, err := a.EditWorkflow(ctx, req, nil); err == nil {
		t.Fatal("restored tampered copy")
	}
	req.Artifact = retry.Artifact
	f.git(t, "commit", "--allow-empty", "-m", "new base")
	if _, err := a.VerifyWorkflow(ctx, req, false); err == nil {
		t.Fatal("stale base")
	}
	if f.git(t, "status", "--porcelain") != "" {
		t.Fatal("original changed")
	}
}

// Explicit local smoke test. Only synthetic inputs and a disposable Git repository
// reach the configured model. The human decision is supplied by the fixture.
func TestWorkflowLive(t *testing.T) {
	if os.Getenv("RAILMARK_LIVE_WORKFLOW") != "1" {
		t.Skip("opt-in real CLI")
	}
	home, path := os.Getenv("HOME"), os.Getenv("PATH")
	f := newTitledFixture(t, "RefundRetry 退款 refund.go")
	t.Setenv("HOME", home)
	t.Setenv("PATH", path)
	t.Setenv("RAILMARK_CAPTURE", "")
	checked(t, os.WriteFile(filepath.Join(f.repo, "refund_test.go"), []byte(`package refund
import "testing"
func TestRetry(t *testing.T){ if Process()!=3 { t.Fatal("want 3 extra retries") } }
`), 0600))
	f.git(t, "add", "refund_test.go")
	f.git(t, "commit", "-m", "independent test")
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Minute)
	defer cancel()
	req := f.order()
	req.Provider = "codex"
	if os.Getenv("RAILMARK_LIVE_ENGINE") == "antigravity" {
		req.Provider = "antigravity"
		req.Model = "gemini-4-neon-medium"
	}
	t.Log(req.Provider, req.Model)
	notes := map[string]string{"需求": "AC1 国内退款失败后允许额外手动重试，确认重试次数。"}
	call := func(role, goal string) {
		request := map[string]any{"role": role, "instructions": goal + "，回答不超过90字。", "inputs": notes}
		if role == "测试工程师" {
			request["intent"] = "verify_clauses"
			request["clauses"] = []any{map[string]string{"id": "AC1", "text": "退款重试上限为3，第四次手动重试应被拦截"}}
		}
		raw, _ := json.Marshal(request)
		output, err := bot.WorkflowDraft(ctx, "", req.Provider, req.Model, string(raw))
		if err != nil {
			t.Fatalf("%s: %v", role, err)
		}
		t.Log(role, output.Output, output.Findings)
		if role == "测试工程师" && (len(output.Findings) != 1 || output.Findings[0].Verdict == "supported") {
			t.Fatal("incomplete evidence accepted")
		}
		notes[role] = output.Output
	}
	call("需求主持", "提出最关键的待确认问题")
	call("需求评审", "检查是否擅自补充或遗漏范围")
	notes["人工签署"] = decision
	call("架构拆解", "拆解最小修改。RefundRetry 返回可额外重试次数，当前为5")
	call("稳定性顾问", "指出主要风险和回滚检查项")
	raw, _ := json.Marshal(notes)
	req.Context = string(raw)
	a := &Automation{desk: f.desk}
	result, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	t.Log("研发工程师", result.Summary, result.Changes)
	req.Artifact = result.Artifact
	v, err := a.VerifyWorkflow(ctx, req, true)
	checked(t, err)
	notes["实测"] = v.Report
	notes["变更"] = v.Diff
	t.Log("独立验证", v.Status, v.Report)
	call("测试工程师", "依据实际变更和测试记录逐项核对 AC1，列出未覆盖范围")
	if v.Status != "passed" || f.git(t, "status", "--porcelain") != "" {
		t.Fatal("delivery not verified")
	}
}

func fixtureEdit(mode string) error {
	const wrong = "package refund\nfunc RefundRetry() int {return 4}\nfunc Process() int {return RefundRetry()}\n"
	switch mode {
	case "wrong":
		return os.WriteFile("refund.go", []byte(wrong), 0600)
	case "repair":
		prev, err := os.ReadFile("refund.go")
		if err != nil || string(prev) != wrong {
			return errors.New("previous change was not restored")
		}
		return os.WriteFile("refund.go", []byte(strings.Replace(wrong, "return 4", "return 3", 1)), 0600)
	default:
		return errors.New("unknown fixture mode")
	}
}

func TestWorkflowRepair(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS offline verification")
	}
	f := newCodeFixture(t)
	checked(t, os.WriteFile(filepath.Join(f.repo, "refund_test.go"), []byte(`package refund
import "testing"
func TestRetryLimit(t *testing.T){ if Process()!=3 { t.Fatal("retry limit must be 3") } }
`), 0600))
	f.git(t, "add", "refund_test.go")
	f.git(t, "commit", "-m", "independent test")
	a := &Automation{desk: f.desk}
	req := f.order()
	ctx := t.Context()
	var prior string
	for _, round := range []struct{ mode, want string }{{"wrong", "failed"}, {"repair", "passed"}} {
		t.Setenv("RAILMARK_TEST_WORKFLOW", round.mode)
		result, err := a.EditWorkflow(ctx, req, nil)
		checked(t, err)
		if result.Digest == prior {
			t.Fatal("reused stale result")
		}
		prior = result.Digest
		req.Artifact = result.Artifact
		check, err := a.VerifyWorkflow(ctx, req, true)
		checked(t, err)
		if check.Status != round.want || !strings.Contains(check.Report, "TestRetryLimit") {
			t.Fatalf("%s %s", check.Status, check.Report)
		}
		t.Log(round.mode, check.Status, check.Report)
	}
	if f.git(t, "status", "--porcelain") != "" {
		t.Fatal("original changed")
	}
}
