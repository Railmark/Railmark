package workspace

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/evidence"
)

type promptLocations struct{}

func (promptLocations) Locate(context.Context, string, evidence.Request) ([]evidence.Location, evidence.Result) {
	return []evidence.Location{{Project: "api", File: "refund.go", Line: 10, LineText: "KEEP_CODE"}, {Project: "web", File: "billing.ts", Line: 4, LineText: "CUT_CODE" + strings.Repeat("长", 12000)}}, evidence.Result{}
}
func TestFinalEditorRequestBudgets(t *testing.T) {
	dir := t.TempDir()
	git := func(a ...string) string {
		t.Helper()
		s, e := repositoryGit(t.Context(), dir, a...)
		if e != nil {
			t.Fatal(e)
		}
		return strings.TrimSpace(s)
	}
	git("init", "--initial-branch=main")
	git("-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "--allow-empty", "-m", "seed")
	base := git("rev-parse", "HEAD")
	history := make([]evidence.Transition, 2000)
	for i := range history {
		history[i].EventID = int64(i + 1)
	}
	node := map[string]any{"feedback": "FEEDBACK", "decisions": [][]string{{"疑问", "FORGED"}}, "inputs": []any{map[string]any{"kind": "decision", "items": []any{map[string]string{"text": "OLD_DECISION"}}}}, "advice": []any{map[string]string{"text": "FEEDBACK"}, map[string]string{"text": strings.Repeat("历史", 4000)}}}
	raw, _ := json.Marshal(node)
	task := Task{Directory: dir, Branch: "main", Scope: "当前范围", Acceptance: "完整验收", History: history, Children: []evidence.ChildRequirement{{Title: "后端", Scope: strings.Repeat("子范围", 1800), Implementation: "跨仓调整"}}, Code: promptLocations{}, Items: []evidence.Item{{ID: "q", State: evidence.Valid, Question: "问", Answer: "AUTH_SIGNED"}}, Workflow: &WorkOrder{Context: string(raw)}}
	calls := 0
	capture := func(_ context.Context, _, _, _, prompt, _ string, _ cli.AgentMode) ([]byte, error) {
		calls++
		if len(prompt) > evidence.NodeBudget || !utf8.ValidString(prompt) {
			t.Fatal("final size/encoding", len(prompt))
		}
		for _, s := range []string{"AUTH_SIGNED", "FEEDBACK", "KEEP_CODE", "完整验收", "跨仓调整"} {
			if strings.Count(prompt, s) != 1 {
				t.Fatalf("%s missing or duplicated", s)
			}
		}
		for _, s := range []string{"CUT_CODE", "FORGED", "OLD_DECISION"} {
			if strings.Contains(prompt, s) {
				t.Fatalf("excluded field returned: %s", s)
			}
		}
		return []byte("ok"), nil
	}
	run := func() error {
		_, e := prepareEdit(t.Context(), task, "codex", dir, "", base, func(string) {}, capture)
		return e
	}
	if err := run(); err != nil {
		t.Fatal(err)
	}
	task.Acceptance = strings.Repeat("完整验收", 5000)
	if err := run(); err == nil || calls != 1 {
		t.Fatal("oversized mandatory text reached editor", err, calls)
	}
}
