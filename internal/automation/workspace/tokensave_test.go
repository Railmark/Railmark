package workspace

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
)

func TestTokenSaveMirror(t *testing.T) {
	source, mirror := t.TempDir(), t.TempDir()
	for _, name := range []string{"refund.go", "dir/pay.ts", "config.ts", ".env.go", "vendor/pkg.go", "private/k.ts", ".git/hooks/x.ts", "node_modules/a.ts", "dist/app.ts", "keys.ts", "secret.go", "creds.ts"} {
		f := filepath.Join(source, name)
		if err := os.MkdirAll(filepath.Dir(f), 0700); err != nil {
			t.Fatal(err)
		}
		body := "func RefundRetry() int { return 5 }"
		if name == "creds.ts" {
			body = "const api_key = 'test-only'"
		}
		if err := os.WriteFile(f, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.Symlink(filepath.Join(source, "refund.go"), filepath.Join(source, "link.go"))
	root, err := os.OpenRoot(source)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	visible, err := mirrorFiles(t.Context(), root, mirror)
	if err != nil || len(visible) != 2 {
		t.Fatalf("unexpected allowlist %v %v", visible, err)
	}
	for _, file := range []string{"../refund.go", "link.go", "keys.ts", "./refund.go", "C:/repo/file.ts", "refund.go:bad", "dir\\pay.ts", "/refund.go"} {
		if _, ok := verified(root, visible, symbol{File: file, Line: 1, Name: "RefundRetry"}); ok {
			t.Fatal(file)
		}
	}
	if _, ok := verified(root, visible, symbol{File: "refund.go", Name: "Unknown", Line: 1}); ok {
		t.Fatal("invented symbol")
	}
	if err := os.WriteFile(filepath.Join(source, "refund.go"), []byte("func RefundRetry() int { return 6 }"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, ok := verified(root, visible, symbol{File: "refund.go", Name: "RefundRetry", Line: 1}); ok {
		t.Fatal("stale hit")
	}
}

func TestTokenSaveLocalCLI(t *testing.T) {
	bin := os.Getenv("RAILMARK_TEST_TOKENSAVE")
	if bin == "" {
		t.Skip("set RAILMARK_TEST_TOKENSAVE to a trusted 7.19.1 binary")
	}
	temp := t.TempDir()
	for _, key := range []string{"TMPDIR", "TEMP", "TMP"} {
		t.Setenv(key, temp)
	}
	for _, tc := range []struct{ file, body, query, value string }{
		{"refund.go", "package refund\nfunc RefundRetry() int { return 5 }\nfunc Process() int { return RefundRetry() }", "退款重试", "return 5"},
		{"refund.go", "package refund\nfunc RefundRetry() int { return 8 }\nfunc Process() int { return RefundRetry() }", "RefundRetry", "return 8"},
		{"pay.ts", "export function retryPayment(){ return 2 }\nexport function submit(){ return retryPayment() }", "retryPayment", "return 2"},
	} {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, tc.file), []byte(tc.body), 0600); err != nil {
			t.Fatal(err)
		}
		start := time.Now()
		tool := TokenSave{Binary: bin, Repository: dir}
		loc, r := tool.Locate(t.Context(), dir, evidence.Request{Title: tc.query})
		data, _ := json.Marshal(loc)
		t.Log(time.Since(start), r, string(data))
		if len(loc) < 2 || !strings.Contains(loc[0].LineText, tc.value) || loc[1].Calls != loc[0].Symbol {
			t.Fatal("missing verified call")
		}
		tool.Timeout = time.Nanosecond
		if hits, stats := tool.Locate(t.Context(), dir, evidence.Request{Title: tc.query}); len(hits) != 0 || !strings.Contains(stats.Reason, "超时") {
			t.Fatal(stats)
		}
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		if hits, _ := tool.Locate(ctx, dir, evidence.Request{Title: tc.query}); len(hits) != 0 {
			t.Fatal("canceled")
		}
	}
	files, err := os.ReadDir(temp)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		if strings.HasPrefix(f.Name(), "railmark-index-") {
			t.Fatal("index retained")
		}
	}
}

func TestTokenSaveDeniesProjectBinaryAndCorruptResults(t *testing.T) {
	repo := t.TempDir()
	path := filepath.Join(repo, "tokensave")
	if err := os.WriteFile(path, []byte("not executable"), 0600); err != nil {
		t.Fatal(err)
	}
	tool := TokenSave{Binary: path, Repository: repo}
	loc, r := tool.Locate(t.Context(), t.TempDir(), evidence.Request{Title: "RefundRetry"})
	if len(loc) != 0 || !strings.Contains(r.Reason, "不可信") {
		t.Fatal(r)
	}
	var dest []symbol
	for _, raw := range []string{`{}`, `{"isError":true,"content":[{"type":"text","text":"[]"}]}`, `{"content":[{"type":"text","text":"not json"}]}`} {
		if decodeTool([]byte(raw), &dest) == nil {
			t.Fatal(raw)
		}
	}
}
