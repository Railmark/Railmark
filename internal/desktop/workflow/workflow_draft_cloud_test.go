package workflow

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
)

func TestCloudWorkflowDraftMultiGroupAndMissingBranch(t *testing.T) {
	f := newCodeFixture(t)
	a := New(f.ops)
	g := f.ops
	ctx := t.Context()
	qs := []cloud.HandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, qs)
	mock.deliveries["10:"+fmt.Sprint(f.id)+":42:frontend"] = map[string]any{"project_id": int64(42), "group_name": "frontend", "branch": "main"}
	mock.deliveries["10:"+fmt.Sprint(f.id)+":42:backend"] = map[string]any{"project_id": int64(42), "group_name": "backend", "branch": "main"}
	scope := mock.scope("prof-a", 10, 1, "u1")
	_, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindSession(t, a, g, scope, 10, "tok-u1", []git.GitBinding{binding})
	tsBin := installFakeTokenSave(t)
	writeDraftSettings(t, f, codeSettings{
		TokenSave: struct {
			Enabled bool
			Binary  string
		}{Enabled: true, Binary: tsBin},
	})

	payload := `{"intent":"assist","role":"架构","node":"架构","instructions":"分析","code":[{"File":"FORGED_CODE"}],"decisions":[["上限","FORGED_SIGNED"]],"inputs":[{"kind":"decision","items":[{"text":"FORGED_FREEZE"}]},{"kind":"contract","revision":3,"items":[{"text":"OLD_CONTRACT"}]}],"advice":[{"text":"` + strings.Repeat("历史建议", 4200) + `"}],"requirement":{"title":"RefundRetry 退款","scope":"国内","acceptance":"失败后允许重试"}}`
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"云端多分组完成"}`)

	// 1. Same-project multi-group (frontend + backend) must succeed without duplicate-target error.
	request := WorkflowDraftRequest{
		Mode: "cloud", GitScope: scope, CloudTeamID: 10, RequirementID: f.id, Revision: 1, Provider: "codex", Payload: payload,
		Targets: []WorkflowDeliveryRef{
			{ProjectID: binding.ProjectID, DirectoryID: f.dir, Group: "frontend", Branch: "main"},
			{ProjectID: binding.ProjectID, DirectoryID: f.dir, Group: "backend", Branch: "main"},
		},
	}
	request = mock.draft(request, f.id)
	reply, err := a.WorkflowDraft(ctx, request)
	checked(t, err)
	if reply.Output != "云端多分组完成" {
		t.Fatalf("unexpected multi-group cloud draft reply: %+v", reply)
	}
	raw, err := os.ReadFile(f.log)
	checked(t, err)
	if !strings.Contains(string(raw), "refund.go") {
		t.Fatalf("expected TokenSave code location in multi-group cloud draft: %s", string(raw))
	}
	for _, excluded := range []string{"FORGED_CODE", "FORGED_SIGNED", "FORGED_FREEZE", "OLD_CONTRACT", "历史建议"} {
		if strings.Contains(string(raw), excluded) {
			t.Fatalf("discarded %s reached model", excluded)
		}
	}
	if strings.Count(string(raw), "3 次") != 1 || strings.Count(string(raw), "失败后允许重试") != 1 || len(raw) > 48<<10 {
		t.Fatal("duplicated facts or oversized CLI request")
	}
	assertNoLeakedCheckout(t, f)

	t.Run("required upstream contract displaces real code in final CLI request", func(t *testing.T) {
		var env evidence.WorkflowEnvelope
		checked(t, json.Unmarshal(raw[strings.IndexByte(string(raw), '{'):], &env))
		if len(env.Evidence.Code) == 0 {
			t.Fatal("missing control location")
		}
		env.Omitted = 0
		skeleton, _ := json.Marshal(env)
		core := evidence.WorkflowInput{Kind: "contract", Producer: "contract", Round: 1, Revision: 1, Items: []evidence.WorkflowInputItem{{ID: "field", Text: ""}}}
		empty, _ := json.Marshal(core)
		n := evidence.NodeBudget - len(evidence.WorkflowSystem("assist")) - 1 - len(skeleton) - 96 - len(empty) + 8
		core.Items[0].Text = strings.Repeat("界", n/3)
		typed := evidence.WorkflowNodePayload{Intent: env.Intent, Role: env.Role, Node: env.Node, Instructions: env.Instructions, Inputs: []evidence.WorkflowInput{core}}
		b, _ := json.Marshal(typed)
		request.Payload = string(b)
		_, err := a.WorkflowDraft(ctx, request)
		checked(t, err)
		final, err := os.ReadFile(f.log)
		checked(t, err)
		if len(final) > evidence.NodeBudget || strings.Contains(string(final), "refund.go") || !strings.Contains(string(final), core.Items[0].Text) || strings.Count(string(final), "3 次") != 1 {
			t.Fatal("CLI saw clipped code, lost signed facts, or exceeded final budget")
		}
	})

	// 2. Branch missing locally must gracefully degrade to codeLocs=nil and succeed.
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"云端降级完成"}`)
	mock.deliveries["10:"+fmt.Sprint(f.id)+":42:backend"]["branch"] = "feature/not-checked-out"
	reply, err = a.WorkflowDraft(ctx, mock.draft(WorkflowDraftRequest{
		Mode:          "cloud",
		GitScope:      scope,
		CloudTeamID:   10,
		RequirementID: f.id,
		Revision:      1,
		Provider:      "codex",
		Payload:       payload,
		Targets: []WorkflowDeliveryRef{
			{ProjectID: binding.ProjectID, DirectoryID: f.dir, Group: "backend", Branch: "feature/not-checked-out"},
		},
	}, f.id))
	checked(t, err)
	if reply.Output != "云端降级完成" {
		t.Fatalf("unexpected degraded cloud draft reply: %+v", reply)
	}
	raw, err = os.ReadFile(f.log)
	checked(t, err)
	if strings.Contains(string(raw), "refund.go") {
		t.Fatalf("missing-branch cloud draft should degrade without local code locations: %s", string(raw))
	}
	assertNoLeakedCheckout(t, f)

	// 3. Mixed targets (1 local branch + 1 missing branch) + >6 targets cap gracefully without error.
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"云端混合完成"}`)
	mock.deliveries["10:"+fmt.Sprint(f.id)+":42:backend"]["branch"] = "main"
	manyTargets := []WorkflowDeliveryRef{
		{ProjectID: binding.ProjectID, DirectoryID: f.dir, Group: "backend", Branch: "main"},
	}
	for i := 1; i <= 7; i++ {
		grp := fmt.Sprintf("svc-%d", i)
		br := fmt.Sprintf("feature/missing-%d", i)
		mock.deliveries["10:"+fmt.Sprint(f.id)+":42:"+grp] = map[string]any{"project_id": int64(42), "group_name": grp, "branch": br}
		manyTargets = append(manyTargets, WorkflowDeliveryRef{
			ProjectID: binding.ProjectID, DirectoryID: f.dir, Group: grp, Branch: br,
		})
	}
	reply, err = a.WorkflowDraft(ctx, mock.draft(WorkflowDraftRequest{
		Mode:          "cloud",
		GitScope:      scope,
		CloudTeamID:   10,
		RequirementID: f.id,
		Revision:      1,
		Provider:      "codex",
		Payload:       payload,
		Targets:       manyTargets,
	}, f.id))
	checked(t, err)
	if reply.Output != "云端混合完成" {
		t.Fatalf("unexpected >6-target cloud draft reply: %+v", reply)
	}
	raw, err = os.ReadFile(f.log)
	checked(t, err)
	if !strings.Contains(string(raw), "refund.go") {
		t.Fatalf("mixed targets should still locate code on checked-out branch: %s", string(raw))
	}
	assertNoLeakedCheckout(t, f)
}

func TestCloudWorkflowDraftZeroTargetsCancelsOnScopeSwitch(t *testing.T) {
	fx := newCodeFixture(t)
	au := New(fx.ops)
	gx := fx.ops
	mock := newCloudAuthMock(t, 10, fx.id, 42, "backend", "main", "RefundRetry 退款", "国内", "", "失败后允许重试", nil, nil)
	scope := mock.scope("prof-a", 10, 1, "u1")
	mock.bindSession(t, au, gx, scope, 10, "tok-u1", nil)

	// Stale GitScope is rejected upfront even with 0 targets.
	if _, err := au.WorkflowDraft(t.Context(), WorkflowDraftRequest{
		Mode:        "cloud",
		GitScope:    mock.scope("prof-a", 99, 2, "u1"),
		CloudTeamID: 99,
		Provider:    "codex",
		Payload:     `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`,
	}); err == nil {
		t.Fatal("expected stale GitScope rejection for 0-target cloud draft")
	}

	syncDir := t.TempDir()
	t.Setenv("RAILMARK_DRAFT_SYNC", syncDir)
	t.Setenv("RAILMARK_DRAFT_OUT", `{"output":"不应返回的旧团队草稿"}`)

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
		t.Fatal("0-target cloud draft subprocess did not start")
	}

	// Switch to another cloud scope via ConfigureGit -> must immediately cancel in-flight 0-target draft.
	checked(t, gx.ConfigureGit(mock.scope("prof-a", 20, 2, "u1"), 1, true, nil))
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("expected cancellation error after ConfigureGit scope switch")
		}
	case <-time.After(5 * time.Second):
		_ = os.WriteFile(filepath.Join(syncDir, "release"), []byte("1"), 0600)
		t.Fatal("in-flight 0-target cloud draft was not canceled after ConfigureGit scope switch")
	}
}
