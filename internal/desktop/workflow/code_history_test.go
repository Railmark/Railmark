package workflow

import (
	"encoding/json"
	"strings"
	"testing"

	"railmark/internal/automation/evidence"
)

func (f *codeFixture) update(t *testing.T) {
	current, _, err := f.desk.Spaces.Current().AutomationTarget(t.Context(), f.id, f.dir, "backend", "main")
	checked(t, err)
	f.input.Revision = current.Revision
	_, err = f.desk.Spaces.Current().SaveRequirement(t.Context(), f.input)
	checked(t, err)
}

func TestCodeRecheck(t *testing.T) {
	f := newCodeFixture(t)
	f.input.Scope = "国内、跨境"
	f.update(t)
	body, err := f.run(t.Context(), "codex")
	checked(t, err)
	if strings.Count(body, decision) != 1 || !strings.Contains(body, "新增范围未确认") || !strings.Contains(body, `"Scope":"跨境"`) {
		t.Fatal(body)
	}
	f.input.Acceptance = "范围重新核对"
	f.update(t)
	body, err = f.run(t.Context(), "claude")
	checked(t, err)
	if strings.Contains(body, decision) || !strings.Contains(body, "依据已变更") {
		t.Fatal(body)
	}
	var snap map[string]any
	checked(t, json.Unmarshal([]byte(f.event["snapshot"].(string)), &snap))
	snap["scope"] = f.input.Scope
	snap["acceptance"] = f.input.Acceptance
	data, err := json.Marshal(snap)
	checked(t, err)
	f.event["snapshot"] = string(data)
	f.event["revision"] = 2
	f.question["answerState"] = "invalid"
	f.question["revision"] = 2
	f.question["answer"] = ""
	f.question["previousAnswer"] = decision
	f.commit(t, "submit", "product", 1)
	f.question["answer"] = "不传草稿"
	f.question["answerState"] = "draft"
	f.commit(t, "draft", "product", 2)
	f.commit(t, "return", "returned", 2)
	body, err = f.run(t.Context(), "codex")
	checked(t, err)
	if strings.Contains(body, decision) || strings.Contains(body, "不传草稿") || !strings.Contains(body, "待决定") {
		t.Fatal(body)
	}
}

func TestCodeConflictAndBudget(t *testing.T) {
	items := []evidence.Item{
		{ID: "manual", Scope: "手动", Question: "几次？", State: evidence.Valid, Answer: "三次"},
		{ID: "auto", Scope: "自动", Question: "几次?", State: evidence.Valid, Answer: "一次"},
		{ID: "other", Scope: "手动", Question: "几次", State: evidence.Valid, Answer: "四次"},
	}
	evidence.Related(items)
	if items[0].Answer != "" || items[2].Answer != "" || items[1].Answer != "一次" || items[1].Related != "manual" {
		t.Fatal(items)
	}
	for range 200 {
		items = append(items, evidence.Item{State: evidence.Valid, Answer: strings.Repeat("x", 500)})
	}
	items = append(items, evidence.Item{Required: true, State: evidence.Pending, Question: "关键未决"})
	prompt := evidence.Prompt(evidence.Request{Acceptance: "必要验收", Background: strings.Repeat("B", 90000)}, items, []int{1, 1, 9999}, nil)
	if len(prompt) > evidence.Budget+len(evidence.Instructions) || !strings.Contains(prompt, "关键未决") || !strings.Contains(prompt, "必要验收") || strings.Count(prompt, "一次") != 1 {
		t.Fatal("budget or duplicate")
	}
}
