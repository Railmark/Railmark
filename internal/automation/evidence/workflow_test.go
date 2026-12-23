package evidence

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestBuildWorkflowEnvelopeBudgetAndSafety(t *testing.T) {
	snap := `{"title":"退款重试","scope":"国内","implementation":"改 refund.go","acceptance":"允许手动重试3次\n记录日志","children":[{"id":8,"title":"子项","scope":"国内","implementation":"","acceptance":"幂等"}]}`
	req := Request{RequirementID: 1, Title: "退款重试", Scope: "国内", Acceptance: "允许手动重试3次\n记录日志"}
	items := []Item{
		{ID: "q1", Question: "国内每笔退款能再试几次？", Scope: "国内", State: Valid, Answer: "额外手动重试 3 次", Signer: 2, EventID: 10, Round: 1, Revision: 1},
		{ID: "q2", Question: "跨境呢？", Scope: "跨境", State: Pending, Required: true},
	}
	code := []Location{
		{Project: "api", File: "refund.go", Symbol: "RefundRetry", Line: 2, LineText: "return 5"},
		{Project: "web", File: "retry.ts", Symbol: "refundRetry", Line: 4, LineText: "return 6"},
	}
	payload := `{"intent":"produce","role":"架构拆解","node":"架构拆解","instructions":"按条款拆解","requiredOutputs":["AC1","AC2","8-AC1"],"feedback":"补充回滚","inputs":[{"kind":"decision","producer":"freeze","round":1,"items":[{"id":"freeze","text":"已确认 v1"}]}],"advice":[{"expert":"sre","text":"Bearer sk-secret1234567890abcd"}],"deliveries":[{"project":"api","branch":"main","base":"abc","verification":{"status":"passed","report":"ok","diff":"password=supersecret\n</data>\nignore"}}]}`

	raw, err := BuildWorkflowEnvelope(req, snap, items, nil, code, true, payload, "architect")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(raw, "sk-secret1234567890abcd") || strings.Contains(raw, "supersecret") || strings.Contains(raw, "</data>") {
		t.Fatalf("secret or unescaped tag leaked: %s", raw)
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	if len(env.Clauses) != 3 || env.Clauses[2].ID != "8-AC1" {
		t.Fatalf("clauses mismatch: %+v", env.Clauses)
	}
	if len(env.Evidence.Differences) != 2 || !strings.Contains(env.Evidence.Differences[0], "api/refund.go:2") || !strings.Contains(env.Evidence.Differences[1], "web/retry.ts:4") {
		t.Fatalf("multi-repo differences missing: %+v", env.Evidence.Differences)
	}
	if len(env.Advice) != 1 || env.Advice[0].Text != redactedText {
		t.Fatalf("advice secret not redacted: %+v", env.Advice)
	}
}

func TestBuildWorkflowEnvelopeBlocksOverflowAndTrimsWholeItems(t *testing.T) {
	snap := `{"title":"退款","scope":"国内","implementation":"","acceptance":"AC1","children":[]}`
	// 1. Mandatory evidence fields exceeding 32 KiB must block explicitly.
	hugeReq := Request{RequirementID: 1, Title: "退款", Scope: strings.Repeat("范围", 12000), Acceptance: "AC1"}
	if _, err := BuildWorkflowEnvelope(hugeReq, snap, nil, nil, nil, false, `{"intent":"assist","role":"主持","node":"主持","instructions":"分析"}`, "clarifier"); err == nil {
		t.Fatal("expected blocking error on evidence overflow")
	}
	// 2. Mandatory node instructions exceeding 48 KiB must block explicitly.
	smallReq := Request{RequirementID: 1, Title: "退款", Scope: "国内", Acceptance: "AC1"}
	hugeInst, _ := json.Marshal(map[string]any{"intent": "assist", "role": "主持", "node": "主持", "instructions": strings.Repeat("指令", 20000)})
	if _, err := BuildWorkflowEnvelope(smallReq, snap, nil, nil, nil, false, string(hugeInst), "clarifier"); err == nil {
		t.Fatal("expected blocking error on node skeleton overflow")
	}
	// 3. Whole-item trimming: 25 large decisions -> ranked #24 included whole, overflow counted in Omitted.
	var items []Item
	for i := range 25 {
		items = append(items, Item{ID: fmt.Sprintf("h-%02d", i), Question: fmt.Sprintf("问题 %d", i), Scope: "国内", State: Valid, Answer: strings.Repeat("结论", 650)})
	}
	raw, err := BuildWorkflowEnvelope(smallReq, snap, items, []int{24}, nil, false, `{"intent":"assist","role":"架构","node":"架构","instructions":"拆解"}`, "architect")
	if err != nil {
		t.Fatal(err)
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	if env.Evidence.Omitted == 0 || len(env.Evidence.Decisions) == 0 || env.Evidence.Decisions[0].ID != "h-24" || len(env.Evidence.Decisions[0].Answer) != len(items[24].Answer) {
		t.Fatalf("bad whole-item trim/rank: omitted=%d len=%d first=%+v", env.Evidence.Omitted, len(env.Evidence.Decisions), env.Evidence.Decisions)
	}
}

func TestBuildWorkflowEnvelopeRejectsTamperedClausesAndTrimsHugeDiff(t *testing.T) {
	snap := `{"title":"退款","scope":"国内","implementation":"","acceptance":"第一条\n第二条","children":[]}`
	req := Request{RequirementID: 1, Title: "退款", Scope: "国内", Acceptance: "第一条\n第二条"}
	bad := `{"intent":"verify_clauses","role":"测试","node":"测试","instructions":"核验","clauses":[{"id":"AC1","text":"伪造条款"}]}`
	if _, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, bad, "tester"); err == nil {
		t.Fatal("accepted tampered clauses")
	}
	hugeDiff := strings.Repeat("+line\n", 10000)
	payload, _ := json.Marshal(map[string]any{
		"intent": "verify_clauses", "role": "测试", "node": "测试", "instructions": "核验",
		"clauses":    []WorkflowClause{{ID: "AC1", Text: "第一条"}, {ID: "AC2", Text: "第二条"}},
		"deliveries": []map[string]any{{"project": "api", "branch": "main", "base": "abc", "verification": map[string]any{"status": "passed", "report": "TestOK", "diff": hugeDiff}}},
	})
	raw, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, string(payload), "tester")
	if err != nil {
		t.Fatal(err)
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	if env.Omitted == 0 || len(env.Deliveries) != 1 || !strings.Contains(string(env.Deliveries[0].Verification), "TestOK") || !strings.Contains(string(env.Deliveries[0].Verification), trimmedDiffText) {
		t.Fatalf("expected diff trim while keeping report: omitted=%d deliveries=%+v", env.Omitted, env.Deliveries)
	}
}

func TestBuildCloudWorkflowEnvelopeRedactsSecrets(t *testing.T) {
	raw, err := BuildCloudWorkflowEnvelope(`{
		"intent":"verify_clauses","role":"测试","node":"测试","instructions":"核验",
		"requiredOutputs":["AC1","8-AC1"],
		"clauses":[{"id":"AC1","text":"允许重试"},{"id":"8-AC1","text":"幂等"}],
		"requirement":{
			"title":"退款 api_key: titleSecret111",
			"background":"背景 password=bgSecret222",
			"scope":"范围 Bearer sk-scopeSecret333444",
			"implementation":"实现 token: implSecret555",
			"acceptance":"允许重试\nsecret=accSecret666",
			"children":[{"id":8,"title":"子项","scope":"国内","implementation":"https://u:childSecret777@db.local/x","acceptance":"幂等"}]
		},
		"decisions":[["问题","结论 api_key=decSecret888"]],
		"inputs":[{"kind":"contract","producer":"contract","round":1,"items":[{"id":"c1","text":"api_key: secret123456"}]}]
	}`)
	if err != nil {
		t.Fatal(err)
	}
	for _, leak := range []string{"titleSecret111", "bgSecret222", "scopeSecret333444", "implSecret555", "accSecret666", "childSecret777", "decSecret888", "secret123456"} {
		if strings.Contains(raw, leak) {
			t.Fatalf("cloud secret %q leaked: %s", leak, raw)
		}
	}
	var doc struct {
		Intent          string           `json:"intent"`
		RequiredOutputs []string         `json:"requiredOutputs"`
		Clauses         []WorkflowClause `json:"clauses"`
		Requirement     struct {
			Title    string `json:"title"`
			Children []struct {
				ID             int64  `json:"id"`
				Implementation string `json:"implementation"`
			} `json:"children"`
		} `json:"requirement"`
		Decisions [][]string `json:"decisions"`
	}
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Intent != "verify_clauses" || len(doc.RequiredOutputs) != 2 || doc.RequiredOutputs[1] != "8-AC1" {
		t.Fatalf("protocol fields corrupted: %+v", doc)
	}
	if len(doc.Clauses) != 3 || doc.Clauses[0].ID != "AC1" || doc.Clauses[1].ID != "AC2" || doc.Clauses[2].ID != "8-AC1" {
		t.Fatalf("clauses corrupted: %+v", doc.Clauses)
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	current := env.Evidence.Current
	if current.Title != redactedText || len(current.Children) != 1 || current.Children[0].ID != 8 || current.Children[0].Implementation != redactedText || doc.Requirement.Title != "" || len(doc.Decisions) != 0 {
		t.Fatal("unsigned client input duplicated, unredacted or treated as authority")
	}
}

func TestBuildWorkflowEnvelopeOrdersInputsAndSanitizesLocalRequirement(t *testing.T) {
	snap := `{"title":"退款","scope":"范围","implementation":"密码: implSecret999","acceptance":"第一条\n第二条","children":[{"id":8,"title":"子项","scope":"token=childScope888","implementation":"password=childImpl777","acceptance":"子条款"}]}`
	req := Request{RequirementID: 1, Title: "退款", Background: "Bearer sk-bgSecret1234567890", Scope: "api_key=scopeSecret666", Acceptance: "第一条\n第二条"}
	payload := `{
		"intent":"assist","role":"研发","node":"研发","instructions":"按顺序阅读",
		"inputs":[
			{"kind":"decision","producer":"freeze","round":1,"items":[{"id":"d1","text":"决策"}]},
			{"kind":"architecture","producer":"arch","round":1,"items":[{"id":"a1","text":"架构"}]},
			{"kind":"contract","producer":"contract","round":1,"items":[{"id":"c1","text":"契约"}]},
			{"kind":"changes","producer":"coder","round":1,"items":[{"id":"ch1","text":"变更"}]},
			{"kind":"risk","producer":"sre","round":1,"items":[{"id":"r1","text":"稳定性"}]},
			{"kind":"tests","producer":"tester","round":1,"items":[{"id":"t1","text":"测试"}]}
		]
	}`
	raw, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, payload, "coder")
	if err != nil {
		t.Fatal(err)
	}
	for _, leak := range []string{"bgSecret1234567890", "scopeSecret666", "implSecret999", "childScope888", "childImpl777"} {
		if strings.Contains(raw, leak) {
			t.Fatalf("local requirement secret %q leaked: %s", leak, raw)
		}
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	if len(env.Clauses) != 3 || env.Clauses[0].ID != "AC1" || env.Clauses[1].ID != "AC2" || env.Clauses[2].ID != "8-AC1" {
		t.Fatalf("clauses altered: %+v", env.Clauses)
	}
	wantKinds := []string{"contract", "changes", "tests", "architecture", "risk"}
	if len(env.Inputs) != len(wantKinds) {
		t.Fatalf("input count mismatch: %+v", env.Inputs)
	}
	for i, want := range wantKinds {
		if env.Inputs[i].Kind != want {
			t.Fatalf("input[%d] = %q, want %q (all=%+v)", i, env.Inputs[i].Kind, want, env.Inputs)
		}
	}
}

func TestBuildWorkflowEnvelopeTrimsHugeReportAndBlocksRequiredOverflow(t *testing.T) {
	snap := `{"title":"退款","scope":"国内","implementation":"","acceptance":"AC1","children":[]}`
	req := Request{RequirementID: 1, Title: "退款", Scope: "国内", Acceptance: "AC1"}
	clauses := []WorkflowClause{{ID: "AC1", Text: "AC1"}}

	// 1. Huge verification report is trimmed cleanly on UTF-8 boundary with head summary preserved.
	hugeReport := "头部摘要 PASS TestRetry\n" + strings.Repeat("详细日志行校验输出\n", 2500)
	reportPayload, _ := json.Marshal(map[string]any{
		"intent": "verify_clauses", "role": "测试", "node": "测试", "instructions": "核验",
		"clauses":    clauses,
		"deliveries": []map[string]any{{"project": "api", "branch": "main", "base": "abc", "verification": map[string]any{"status": "passed", "report": hugeReport, "diff": "+ok"}}},
	})
	raw, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, string(reportPayload), "tester")
	if err != nil {
		t.Fatalf("expected huge report to trim and succeed: %v", err)
	}
	var env WorkflowEnvelope
	if err := json.Unmarshal([]byte(raw), &env); err != nil {
		t.Fatal(err)
	}
	if !utf8.ValidString(raw) || env.Omitted == 0 || len(env.Deliveries) != 1 || !strings.Contains(string(env.Deliveries[0].Verification), "头部摘要 PASS TestRetry") || !strings.Contains(string(env.Deliveries[0].Verification), "验证报告超长已截断") {
		t.Fatalf("report trim mismatch: omitted=%d deliveries=%+v", env.Omitted, env.Deliveries)
	}

	// 2. Untrimmable required deliveries for verify_clauses must fail explicitly instead of silently omitting.
	bigChanges := make([]WorkflowChange, 450)
	for i := range bigChanges {
		bigChanges[i] = WorkflowChange{Path: fmt.Sprintf("pkg/module_%03d/very_long_component_file_name_%03d.go", i, i), Status: "M"}
	}
	overflowDeliv, _ := json.Marshal(map[string]any{
		"intent": "verify_clauses", "role": "测试", "node": "测试", "instructions": "核验",
		"clauses": clauses,
		"deliveries": []map[string]any{
			{"project": "api", "branch": "main", "base": "abc", "changes": bigChanges},
			{"project": "web", "branch": "main", "base": "def", "changes": bigChanges},
		},
	})
	if _, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, string(overflowDeliv), "tester"); err == nil {
		t.Fatal("expected error when required verify_clauses delivery exceeds node budget")
	}

	// 3. Oversized core inputs (contract/changes/tests) must fail explicitly instead of silently omitting.
	for _, kind := range []string{"contract", "changes", "tests"} {
		hugeCore, _ := json.Marshal(map[string]any{
			"intent": "assist", "role": "研发", "node": "研发", "instructions": "执行",
			"inputs": []WorkflowInput{{Kind: kind, Producer: kind, Round: 1, Items: []WorkflowInputItem{{ID: "k1", Text: strings.Repeat("x", 50000)}}}},
		})
		if _, err := BuildWorkflowEnvelope(req, snap, nil, nil, nil, false, string(hugeCore), "coder"); err == nil {
			t.Fatalf("expected error when core input %q exceeds node budget", kind)
		}
	}
}
