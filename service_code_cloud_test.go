package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"railmark/internal/automation/workspace"
)

func (f *codeFixture) cloudTarget(t *testing.T, scope string, cloudTeamID, projectID int64) (WorkflowTarget, GitBinding) {
	t.Helper()
	g := &GitOps{desk: f.desk}
	repos, err := g.LocalRepositories(t.Context())
	checked(t, err)
	if len(repos) != 1 {
		t.Fatalf("expected 1 local repo, got %d", len(repos))
	}
	binding := GitBinding{ProjectID: projectID, DirectoryID: f.dir, Identity: repos[0].Identity}
	checked(t, g.ConfigureGit(scope, 1, true, []GitBinding{binding}))
	snap := f.event["snapshot"].(string)
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte(snap)))
	return WorkflowTarget{
		Mode:          "cloud",
		GitScope:      scope,
		CloudTeamID:   cloudTeamID,
		ProjectID:     projectID,
		ProjectName:   "refund-cloud",
		RequirementID: f.id,
		DirectoryID:   f.dir,
		Group:         "backend",
		Branch:        "main",
		Revision:      1,
		Snapshot:      snap,
		SnapshotHash:  hash,
		Provider:      "claude",
		Context:       `{"task":"AC1","secret":"api_key=cloudCoderLeak"}`,
	}, binding
}

func TestCloudWorkflowEditVerifyAndRepair(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	ctx := t.Context()
	g := &GitOps{desk: f.desk}
	qs := []cloudHandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
	scope := mock.scope("prof-a", 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindTarget(&req)
	mock.bindSession(t, a, g, scope, 10, "tok-u1", []GitBinding{binding})

	t.Setenv("RAILMARK_EDIT", "1")
	result, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	if result.Artifact == "" || result.Digest == "" {
		t.Fatalf("missing artifact/digest: %+v", result)
	}
	if result.Directory != "" {
		t.Fatalf("cloud EditWorkflow leaked absolute directory: %q", result.Directory)
	}
	if f.git(t, "status", "--porcelain") != "" {
		t.Fatal("source repository modified")
	}
	logged, err := os.ReadFile(f.log)
	checked(t, err)
	if strings.Contains(string(logged), "cloudCoderLeak") {
		t.Fatalf("cloud context secret leaked: %s", string(logged))
	}

	got := a.LocalWorkflowArtifacts([]string{result.Artifact, "20261222-999999", "../escape", result.Artifact})
	if len(got) != 1 || got[0] != result.Artifact {
		t.Fatalf("unexpected local artifacts probe: %v", got)
	}

	req.Artifact = result.Artifact
	req.StepID = "tester"
	verified, err := a.VerifyWorkflow(ctx, req, false)
	checked(t, err)
	if verified.Status != "manual" || verified.Digest != result.Digest || verified.Base == "" || verified.Report == "" || verified.Diff != "" {
		t.Fatalf("unexpected cloud verify result: %+v", verified)
	}

	t.Setenv("RAILMARK_EDIT", "")
	req.StepID = "coder"
	retry, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	if retry.Artifact == result.Artifact || retry.Digest != result.Digest || retry.Directory != "" {
		t.Fatalf("cloud repair failed: first=%+v retry=%+v", result, retry)
	}
}

func TestCloudWorkflowVerificationSanitizesDiffSecretsAndPaths(t *testing.T) {
	redacted := sanitizeCloudVerification(workspace.Verification{
		Artifact: "20261222-1", Digest: "abc", Base: "deadbeef", Status: "failed",
		Diff:   "diff --git a/a.ts b/a.ts\n+export const secret = 1\n",
		Report: "隔离测试未通过。api_key=cloudReportSecret123",
	})
	if redacted.Diff != "" || strings.Contains(redacted.Report, "cloudReportSecret123") || redacted.Report == "" || redacted.Status != "failed" || redacted.Digest != "abc" || redacted.Base != "deadbeef" {
		t.Fatalf("unexpected redacted verification: %+v", redacted)
	}
	pathScrubbed := sanitizeCloudVerification(workspace.Verification{
		Status: "failed", Diff: "raw diff",
		Report: `failed at /Users/alice/private/repo/main.go:12 and /private/var/folders/x/pkg0/src and C:\Users\alice\repo\a.go:4`,
	})
	if pathScrubbed.Diff != "" || strings.Contains(pathScrubbed.Report, "/Users/alice") || strings.Contains(pathScrubbed.Report, "/private/var/") || strings.Contains(pathScrubbed.Report, `C:\Users\alice`) {
		t.Fatalf("expected stripped diff and scrubbed paths, got %+v", pathScrubbed)
	}
	clean := sanitizeCloudVerification(workspace.Verification{
		Status: "manual", Diff: "raw diff", Report: "git diff --check 通过，尚未执行行为测试",
	})
	if clean.Diff != "" || clean.Report != "git diff --check 通过，尚未执行行为测试" {
		t.Fatalf("clean report altered unexpectedly: %+v", clean)
	}
}

func TestCloudWorkflowLocalArtifactsRetainsMissingReceipt(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	ctx := t.Context()
	g := &GitOps{desk: f.desk}
	qs := []cloudHandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
	scope := mock.scope("prof-a", 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindTarget(&req)
	mock.bindSession(t, a, g, scope, 10, "tok-u1", []GitBinding{binding})
	t.Setenv("RAILMARK_EDIT", "1")
	result, err := a.EditWorkflow(ctx, req, nil)
	checked(t, err)
	checked(t, os.Remove(filepath.Join(f.desk.spaces.dir, "workflow-receipts", result.Artifact+".json")))

	got := a.LocalWorkflowArtifacts([]string{result.Artifact})
	if len(got) != 1 || got[0] != result.Artifact {
		t.Fatalf("expected artifact to remain discoverable when receipt is missing, got %v", got)
	}
	req.Artifact = result.Artifact
	req.StepID = "review"
	if _, err := a.VerifyWorkflow(ctx, req, false); err == nil {
		t.Fatal("expected VerifyWorkflow to reject artifact with missing receipt")
	}
}

func TestCloudWorkflowRejectsUnboundDriftAndScopeSwitch(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	g := &GitOps{desk: f.desk}
	ctx := t.Context()
	qs := []cloudHandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
	scope := mock.scope("prof-a", 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindTarget(&req)
	mock.bindSession(t, a, g, scope, 10, "tok-u1", []GitBinding{binding})

	for name, mutate := range map[string]func(*WorkflowTarget){
		"spaceKey":     func(r *WorkflowTarget) { r.SpaceKey = "local-key" },
		"wrongProject": func(r *WorkflowTarget) { r.ProjectID = 99 },
		"wrongDir":     func(r *WorkflowTarget) { r.DirectoryID = 999 },
		"badSnapshot":  func(r *WorkflowTarget) { r.Snapshot = `{"title":"x"}` },
		"zeroRevision": func(r *WorkflowTarget) { r.Revision = 0 },
		"wrongScope":   func(r *WorkflowTarget) { r.GitScope = mock.scope("prof-a", 20, 2, "u1") },
		"badContext":   func(r *WorkflowTarget) { r.Context = "not-json" },
	} {
		bad := req
		mutate(&bad)
		if _, err := a.EditWorkflow(ctx, bad, nil); err == nil {
			t.Fatalf("%s: expected rejection", name)
		}
	}

	// Clearing binding blocks execution.
	checked(t, g.ConfigureGit(req.GitScope, 1, true, nil))
	if _, err := a.EditWorkflow(ctx, req, nil); err == nil {
		t.Fatal("unbound project allowed")
	}

	// Repo identity drift (changing remote URL on disk) blocks execution.
	checked(t, g.ConfigureGit(req.GitScope, 1, true, []GitBinding{binding}))
	f.git(t, "remote", "add", "origin", "https://example.org/drifted.git")
	if _, err := a.EditWorkflow(ctx, req, nil); err == nil {
		t.Fatal("identity drift allowed")
	}

	// Mid-flight ConfigureGit team switch cancels running cloud edit immediately.
	fx := newCodeFixture(t)
	au := &Automation{desk: fx.desk}
	gx := &GitOps{desk: fx.desk}
	mockX := newCloudAuthMock(t, 10, fx.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
	scopeX := mockX.scope("prof-a", 10, 1, "u1")
	inFlightReq, bindingX := fx.cloudTarget(t, scopeX, 10, 42)
	mockX.bindTarget(&inFlightReq)
	mockX.bindSession(t, au, gx, scopeX, 10, "tok-u1", []GitBinding{bindingX})
	syncDir := t.TempDir()
	t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
	t.Setenv("RAILMARK_EDIT", "1")
	done := make(chan error, 1)
	go func() {
		_, err := au.EditWorkflow(t.Context(), inFlightReq, nil)
		done <- err
	}()
	waitForReadyFile(t, filepath.Join(syncDir, "ready"))
	checked(t, gx.ConfigureGit(mockX.scope("prof-a", 99, 2, "u1"), 1, true, nil))
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("expected cancellation after gitScope switch")
		}
	case <-time.After(5 * time.Second):
		_ = os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600)
		t.Fatal("in-flight cloud edit was not canceled after ConfigureGit scope switch")
	}
}

func TestOpenAutomationDirectoryHardening(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	base := filepath.Join(f.desk.spaces.dir, "automation")
	checked(t, os.MkdirAll(base, 0700))

	if err := a.OpenAutomationDirectory("20261222-999999"); err == nil || !strings.Contains(err.Error(), "不在当前设备") {
		t.Fatalf("expected missing-device error, got %v", err)
	}

	outside := t.TempDir()
	link := filepath.Join(base, "20261222-888888")
	checked(t, os.Symlink(outside, link))

	for _, bad := range []string{"../secret", "20261222-1/../x", "/etc/passwd", ".", "..", link, "20261222-888888"} {
		err := a.OpenAutomationDirectory(bad)
		if err == nil || !strings.Contains(err.Error(), "任务目录不可用") {
			t.Fatalf("path %q expected unavailable error, got %v", bad, err)
		}
	}
}

func TestCloudMem0NamespaceIsolation(t *testing.T) {
	f := newCodeFixture(t)
	s1 := cloudMem0Space(`["prof-a","cloud:u1:10",1]`, 10)
	s1NextGen := cloudMem0Space(`["prof-a","cloud:u1:10",99]`, 10)
	s2 := cloudMem0Space(`["prof-a","cloud:u1:20",1]`, 20)
	localKey := f.desk.spaces.profile.Key(1)

	if _, err := uuid.Parse(s1); err != nil {
		t.Fatalf("invalid cloud mem0 uuid: %q (%v)", s1, err)
	}
	if s1 != s1NextGen {
		t.Fatalf("cloud mem0 space changed across generation: %s vs %s", s1, s1NextGen)
	}
	if s1 == s2 || s1 == localKey || s2 == localKey {
		t.Fatalf("namespace collision: s1=%s s2=%s local=%s", s1, s2, localKey)
	}
}
