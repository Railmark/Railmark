package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCloudWorkflowDraftCancelsOnSpaceSwitchAndClose(t *testing.T) {
	for _, trigger := range []string{"SelectSpace", "close"} {
		t.Run(trigger, func(t *testing.T) {
			fx := newCodeFixture(t)
			au := &Automation{desk: fx.desk}
			gx := &GitOps{desk: fx.desk}
			mock := newCloudAuthMock(t, 10, fx.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, nil)
			scope := mock.scope("prof-a", 10, 1, "u1")
			mock.bindSession(t, au, gx, scope, 10, "tok-u1", nil)
			syncDir := t.TempDir()
			t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
			t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"不应落盘的云端结果"}`)

			req := WorkflowDraftRequest{
				Mode:        "cloud",
				GitScope:    scope,
				CloudTeamID: 10,
				Provider:    "codex",
				Payload:     `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`,
			}
			req = mock.draft(req, fx.id)
			done := make(chan error, 1)
			go func() {
				_, err := au.WorkflowDraft(t.Context(), req)
				done <- err
			}()

			ready := filepath.Join(syncDir, "ready")
			deadline := time.Now().Add(8 * time.Second)
			for time.Now().Before(deadline) {
				if _, err := os.Stat(ready); err == nil {
					break
				}
				time.Sleep(15 * time.Millisecond)
			}
			if _, err := os.Stat(ready); err != nil {
				t.Fatal("cloud draft subprocess did not start")
			}

			switch trigger {
			case "SelectSpace":
				checked(t, fx.desk.SelectSpace(9, fx.desk.spaces.profile.Key(9)))
			case "close":
				fx.desk.spaces.close()
			}

			// Do NOT write release: stopCode() must cancel the in-flight cloud subprocess immediately.
			select {
			case err := <-done:
				if err == nil {
					t.Fatalf("%s: expected cancellation error for in-flight cloud draft", trigger)
				}
			case <-time.After(5 * time.Second):
				_ = os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600)
				t.Fatalf("%s: in-flight cloud draft was not canceled by stopCode", trigger)
			}
		})
	}
}

func TestCloudWorkflowDraftRedactsRequirementAndDecisionsEndToEnd(t *testing.T) {
	fx := newCodeFixture(t)
	au := &Automation{desk: fx.desk}
	gx := &GitOps{desk: fx.desk}
	mock := newCloudAuthMock(t, 10, fx.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, nil)
	scope := mock.scope("prof-a", 10, 1, "u1")
	mock.bindSession(t, au, gx, scope, 10, "tok-u1", nil)
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"已脱敏分析"}`)

	payload := `{
		"intent":"assist","role":"主持","node":"主持","instructions":"分析",
		"requiredOutputs":["AC1"],
		"clauses":[{"id":"AC1","text":"允许手动重试"}],
		"requirement":{
			"title":"退款 api_key=cloudReqTitleSecret",
			"background":"password=cloudReqBgSecret",
			"scope":"Bearer sk-cloudScopeSecret123456",
			"implementation":"token: cloudImplSecret",
			"acceptance":"允许手动重试\nsecret=cloudAccSecret",
			"children":[{"id":8,"title":"子项","scope":"国内","implementation":"https://u:cloudChildPass@db.local/x","acceptance":"幂等"}]
		},
		"decisions":[["额度","api_key=cloudDecSecret"]]
	}`
	reply, err := au.WorkflowDraft(t.Context(), mock.draft(WorkflowDraftRequest{
		Mode: "cloud", GitScope: scope, CloudTeamID: 10, Provider: "codex", Payload: payload,
	}, fx.id))
	checked(t, err)
	if reply.Output != "已脱敏分析" {
		t.Fatalf("unexpected cloud reply: %+v", reply)
	}
	raw, err := os.ReadFile(fx.log)
	checked(t, err)
	logged := string(raw)
	for _, leak := range []string{
		"cloudReqTitleSecret", "cloudReqBgSecret", "cloudScopeSecret123456",
		"cloudImplSecret", "cloudAccSecret", "cloudChildPass", "cloudDecSecret",
	} {
		if strings.Contains(logged, leak) {
			t.Fatalf("cloud secret %q leaked to model CLI: %s", leak, logged)
		}
	}
	for _, keep := range []string{`"intent":"assist"`, `"requiredOutputs":["AC1"]`, `"id":"AC1"`} {
		if !strings.Contains(logged, keep) {
			t.Fatalf("protocol field %s missing from cloud payload: %s", keep, logged)
		}
	}
}
