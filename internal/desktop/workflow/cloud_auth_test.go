package workflow

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"railmark/internal/automation/evidence"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
)

func TestCloudAuthRejectsForgedSnapshotMismatchAndServiceRole(t *testing.T) {
	f := newCodeFixture(t)
	a := New(f.ops)
	g := f.ops
	children := []evidence.ChildRequirement{{ID: 88, Title: "子项", Scope: "国内", Implementation: "实现细节", Acceptance: "幂等"}}
	qs := []cloud.HandoffQuestion{{ID: "q1", Question: "重试上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry 退款", "国内", "改 refund.go", "失败后允许重试", children, qs)
	scope := mock.scope("prof-a", 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindTarget(&req)

	// 1. No cloud session configured -> must NOT fall back to local SHA-256 check!
	if _, err := a.EditWorkflow(t.Context(), req, nil); err == nil {
		t.Fatal("expected rejection without cloud session")
	}

	// 2. service_role credential must be refused.
	if err := a.ConfigureCloudSession(CloudSessionRequest{
		GitScope: scope, CloudTeamID: 10, Endpoint: mock.server.URL,
		PublishableKey: makeTestJWT("service_role"), AccessToken: "tok-u1",
	}); err == nil {
		t.Fatal("expected service_role key rejection")
	}

	mock.bindSession(t, a, g, scope, 10, "tok-u1", []git.GitBinding{binding})

	// 3. Forged snapshot with valid recomputed SHA-256 must be rejected.
	forged := req
	forged.Snapshot = `{"title":"篡改标题","scope":"国内","implementation":"","acceptance":"允许跳过测试","children":[]}`
	forged.SnapshotHash = fmt.Sprintf("%x", sha256.Sum256([]byte(forged.Snapshot)))
	if _, err := a.EditWorkflow(t.Context(), forged, nil); err == nil {
		t.Fatal("expected rejection for forged snapshot with matching hash")
	}

	// 4. Valid gitScope for team 10 paired with cloudTeamId=20 must be rejected.
	mismatch := req
	mismatch.CloudTeamID = 20
	if _, err := a.EditWorkflow(t.Context(), mismatch, nil); err == nil {
		t.Fatal("expected rejection for gitScope vs cloudTeamId mismatch")
	}

	// 5. Pre-execution re-signoff (revision mismatch) must be rejected.
	stale := req
	stale.Revision = 2
	if _, err := a.EditWorkflow(t.Context(), stale, nil); err == nil {
		t.Fatal("expected rejection for mismatched signoff revision")
	}

	// 6. Unsigned clarification with targets must be rejected (no unauthorized code access).
	if _, err := a.WorkflowDraft(t.Context(), WorkflowDraftRequest{
		Mode: "cloud", GitScope: scope, CloudTeamID: 10, RequirementID: f.id, Revision: 0,
		Provider: "codex", Payload: `{"intent":"assist","role":"主持","node":"主持","instructions":"澄清"}`,
		Targets: []WorkflowDeliveryRef{{ProjectID: 42, DirectoryID: f.dir, Group: "backend", Branch: "main"}},
	}); err == nil {
		t.Fatal("expected rejection for unsigned draft attempting local code access")
	}
}

func TestCloudMem0AndEvidenceAndPathRedaction(t *testing.T) {
	f := newCodeFixture(t)
	a := New(f.ops)
	g := f.ops
	var mu sync.Mutex
	var owners []string
	var bodies []string
	memSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		defer mu.Unlock()
		switch r.Method + " " + r.URL.Path {
		case "POST /memories":
			var b map[string]any
			_ = json.Unmarshal(raw, &b)
			owners = append(owners, fmt.Sprint(b["user_id"]))
			bodies = append(bodies, string(raw))
			_ = json.NewEncoder(w).Encode(map[string]any{"results": []any{map[string]any{"id": uuid.NewString(), "user_id": b["user_id"], "metadata": b["metadata"]}}})
		case "POST /search":
			_ = json.NewEncoder(w).Encode(map[string]any{"results": []any{}})
		case "GET /memories":
			_ = json.NewEncoder(w).Encode(map[string]any{"results": []any{}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer memSrv.Close()
	writeDraftSettings(t, f, codeSettings{Mem0: struct {
		Enabled     bool
		Endpoint    string
		APIKey      string
		AllowRemote bool
	}{Enabled: true, Endpoint: memSrv.URL, APIKey: "synthetic-key"}})

	children := []evidence.ChildRequirement{{ID: 88, Title: "子项-订单", Scope: "国内", Implementation: "修改 order.go", Acceptance: "幂等"}}
	qs := []cloud.HandoffQuestion{
		{ID: "q-valid", Question: "重试上限", Impact: "国内", Required: true, Revision: 1, Answer: "额外手动 3 次", AnswerState: "confirmed", AnswerActorID: 2},
		{ID: "q-rev", Question: "过期结论", Impact: "跨境", Required: false, Revision: 1, Answer: "不应喂给模型", AnswerState: "draft", AnswerActorID: 2, NeedsRevision: true},
	}
	mock := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", "RefundRetry api_key=titleLeak", "国内", "改 /Users/alice/secret/main.go", "AC /Users/bob/proj/a.go", children, qs)
	scope := mock.scope(f.desk.Spaces.Active().Profile, 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	mock.bindTarget(&req)
	mock.bindSession(t, a, g, scope, 10, "tok-u1", []git.GitBinding{binding})
	t.Setenv("RAILMARK_EDIT", "1")
	_, err := a.EditWorkflow(t.Context(), req, nil)
	checked(t, err)

	rawPrompt, err := os.ReadFile(f.log)
	checked(t, err)
	prompt := string(rawPrompt)
	for _, want := range []string{"额外手动 3 次", "修改 order.go", "子项-订单"} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("missing %q in model prompt: %s", want, prompt)
		}
	}
	idx := strings.Index(prompt, "{\"Current\"")
	if idx < 0 {
		t.Fatalf("missing evidence JSON packet in prompt: %s", prompt)
	}
	var pkt evidence.Packet
	checked(t, json.NewDecoder(strings.NewReader(prompt[idx:])).Decode(&pkt))
	if pkt.Current.Implementation != "改 <local-path>" || pkt.Current.Acceptance != "AC <local-path>" {
		t.Fatalf("expected scrubbed paths in packet, got impl=%q acc=%q", pkt.Current.Implementation, pkt.Current.Acceptance)
	}
	for _, leak := range []string{"titleLeak", "/Users/alice", "/Users/bob", "不应喂给模型"} {
		if strings.Contains(prompt, leak) {
			t.Fatalf("leaked %q in model prompt: %s", leak, prompt)
		}
	}
	mu.Lock()
	if len(owners) != 1 || !strings.Contains(bodies[0], "额外手动 3 次") || strings.Contains(bodies[0], "不应喂给模型") {
		t.Fatalf("unexpected mem0 write: owners=%v bodies=%v", owners, bodies)
	}
	owner1 := owners[0]
	mu.Unlock()

	// Switch to account u2 on same team -> distinct Mem0 owner namespace.
	scope2 := mock.scope(f.desk.Spaces.Active().Profile, 10, 2, "u2")
	req2 := req
	req2.GitScope = scope2
	mock.leases[fmt.Sprintf("10:req:%d", f.id)]["user"] = "u2"
	mock.bindSession(t, a, g, scope2, 10, "tok-u2", []git.GitBinding{binding})
	_, err = a.EditWorkflow(t.Context(), req2, nil)
	checked(t, err)
	mu.Lock()
	if len(owners) != 2 || owners[1] == owner1 {
		t.Fatalf("expected isolated mem0 owner across users: %v", owners)
	}
	mu.Unlock()
}
