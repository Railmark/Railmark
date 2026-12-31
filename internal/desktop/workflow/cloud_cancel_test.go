package workflow

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
)

func waitForReadyFile(t *testing.T, path string) {
	t.Helper()
	waitForWorkerReady(t, path, nil, 8*time.Second)
}

func waitForWorkerReady(t *testing.T, path string, done <-chan error, startup time.Duration) {
	t.Helper()
	tick := time.NewTicker(15 * time.Millisecond)
	defer tick.Stop()
	deadline := time.NewTimer(startup)
	defer deadline.Stop()
	for {
		select {
		case err := <-done:
			t.Fatalf("workflow exited before its CLI was ready: %v", err)
		case <-tick.C:
			if _, err := os.Stat(path); err == nil {
				return
			} else if !os.IsNotExist(err) {
				t.Fatal(err)
			}
		case <-deadline.C:
			t.Fatalf("CLI startup exceeded %v without creating %s", startup, path)
		}
	}
}

func TestCloudAuthMidFlightRevocationFreezeAndResign(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(m *cloudAuthMock, reqID int64)
	}{
		{"resign", func(m *cloudAuthMock, reqID int64) {
			src := cloud.NormalizeSource(cloud.Source{Title: "RefundRetry 退款", Scope: "国内", Implementation: "", Acceptance: "失败后允许重试"})
			m.setHandoff(reqID, 2, 2, 1, src, nil, "confirmed")
		}},
		{"deliveryChanged", func(m *cloudAuthMock, reqID int64) {
			m.deliveries[fmt.Sprintf("10:%d:42:backend", reqID)]["branch"] = "changed"
		}},
		{"memberRemoved", func(m *cloudAuthMock, _ int64) {
			delete(m.members[10], "u1")
		}},
		{"actorDisabled", func(m *cloudAuthMock, _ int64) {
			for _, a := range m.actors[10] {
				if a["user_id"] == "u1" {
					a["enabled"] = false
				}
			}
		}},
		{"requirementCanceled", func(m *cloudAuthMock, reqID int64) {
			m.reqs[reqID]["state"] = "canceled"
		}},
		{"versionReleased", func(m *cloudAuthMock, _ int64) {
			m.versions[5]["state"] = "released"
		}},
		{"leaseExpired", func(m *cloudAuthMock, reqID int64) {
			m.leases[fmt.Sprintf("10:req:%d", reqID)]["expires_at"] = time.Now().Add(-10 * time.Second).UTC().Format(time.RFC3339Nano)
		}},
		{"leaseTakenOver", func(m *cloudAuthMock, reqID int64) {
			m.leases[fmt.Sprintf("10:req:%d", reqID)]["id"] = "other-device"
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newCodeFixture(t)
			a := New(f.ops)
			g := f.ops
			qs := []cloud.HandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
			mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
			scope := mock.scope("prof-a", 10, 1, "u1")
			req, binding := f.cloudTarget(t, scope, 10, 42)
			mock.bindTarget(&req)
			mock.bindSession(t, a, g, scope, 10, "tok-u1", []git.GitBinding{binding})
			syncDir := t.TempDir()
			t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
			t.Setenv("RAILMARK_EDIT", "1")

			done := make(chan error, 1)
			go func() {
				_, err := a.EditWorkflow(t.Context(), req, nil)
				done <- err
			}()
			// Startup includes cloning an isolated Git worktree under the race detector.
			// The revocation clock starts only after the CLI has actually blocked.
			waitForWorkerReady(t, filepath.Join(syncDir, "ready"), done, 45*time.Second)
			mock.mu.Lock()
			tc.mutate(mock, f.id)
			mock.mu.Unlock()
			// Do not release the blocked CLI. Only revocation can complete this task.
			select {
			case err := <-done:
				if err == nil {
					t.Fatalf("%s: expected stale result rejection", tc.name)
				}
			case <-time.After(8 * time.Second):
				t.Fatalf("%s: timed out waiting for EditWorkflow exit", tc.name)
			}
		})
	}
}

func TestCloudJobCancelKillsOnlyTargetJob(t *testing.T) {
	f := newCodeFixture(t)
	a := New(f.ops)
	g := f.ops
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试",
		[]evidence.ChildRequirement{}, []cloud.HandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}})
	scope := mock.scope("prof-a", 10, 1, "u1")
	checked(t, g.ConfigureGit(scope, 1, true, nil))
	checked(t, a.ConfigureCloudSession(CloudSessionRequest{
		GitScope: scope, CloudTeamID: 10, Endpoint: mock.server.URL,
		PublishableKey: makeTestJWT("anon"), AccessToken: "tok-u1",
	}))
	syncDir := t.TempDir()
	t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"任务完成"}`)

	reqA := WorkflowDraftRequest{
		Mode: "cloud", GitScope: scope, CloudTeamID: 10, JobID: "job-A",
		RequirementID: f.id, Revision: 1, Provider: "codex",
		Payload: `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`,
	}
	reqA = mock.draft(reqA, f.id)
	reqB := reqA
	reqB.JobID = "job-B"

	errA := make(chan error, 1)
	errB := make(chan error, 1)
	go func() {
		_, err := a.WorkflowDraft(t.Context(), reqA)
		errA <- err
	}()
	ready := filepath.Join(syncDir, "ready")
	waitForWorkerReady(t, ready, errA, 45*time.Second)
	checked(t, os.Remove(ready))
	go func() {
		_, err := a.WorkflowDraft(t.Context(), reqB)
		errB <- err
	}()

	waitForWorkerReady(t, ready, errB, 45*time.Second)

	// Cancel only job-A; its blocking CLI must exit immediately without releasing syncDir.
	checked(t, a.CancelWorkflowJob(scope, "job-A"))
	select {
	case err := <-errA:
		if err == nil {
			t.Fatal("expected job-A to be canceled")
		}
	case <-time.After(5 * time.Second):
		_ = os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600)
		t.Fatal("job-A did not exit after CancelWorkflowJob")
	}

	// Ensure job-B is still alive before releasing.
	select {
	case err := <-errB:
		t.Fatalf("job-B should not have been canceled by job-A cancel, exited with: %v", err)
	case <-time.After(150 * time.Millisecond):
	}
	checked(t, os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600))
	select {
	case err := <-errB:
		checked(t, err)
	case <-time.After(8 * time.Second):
		t.Fatal("job-B timed out after release")
	}
}
