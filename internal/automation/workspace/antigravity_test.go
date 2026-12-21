package workspace

import (
	"os"
	"testing"
)

func TestAntigravityEdits(t *testing.T) {
	root, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	for _, file := range []string{"risk.ts", "other.ts", "risk.test.mjs", ".env.ts"} {
		if err := root.WriteFile(file, []byte("let a = 5"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := root.WriteFile("auth.ts", []byte("const password = 5"), 0600); err != nil {
		t.Fatal(err)
	}
	files, err := patchSources(root, Task{Scope: "保留 risk.test.mjs，忽略 auth.ts .env.ts ../other.ts", Workflow: &WorkOrder{Implementation: "仅改 risk.ts 的资金匹配", Context: "other.ts"}})
	if err != nil || len(files) != 1 || files["risk.ts"] == "" {
		t.Fatal(files, err)
	}
	for _, edit := range []string{`{"path":"other.ts","before":"5","after":"3"}`, `{"path":"risk.ts","before":"5"}`, `{"path":"risk.ts","before":"6","after":"3"}`, `{"path":"risk.ts","before":"","after":"3"}`} {
		if _, e := applyEdits(root, files, []byte(`{"summary":"ok","edits":[`+edit+`]}`)); e == nil {
			t.Fatal(edit)
		}
	}
	_, err = applyEdits(root, files, []byte(`{"summary":"ok","edits":[{"path":"risk.ts","before":"5","after":"3"}]}`))
	b, _ := root.ReadFile("risk.ts")
	if err != nil || string(b) != "let a = 3" {
		t.Fatal(err, string(b))
	}
}
