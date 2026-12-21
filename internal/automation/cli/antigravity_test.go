package cli

import (
	"context"
	"strings"
	"testing"
)

func TestAntigravityResults(t *testing.T) {
	for _, result := range []string{
		`{"status":"SUCCESS","structured_output":{"output":"ok"},"response":"ignore"}`,
		`{"status":"SUCCESS","response":"{\"output\":\"ok\"}\n{\"output\":\"ok\"}"}`,
	} {
		out, err := agyResult([]byte("{}\n" + `{"event":"result","result":` + result + "}\n"))
		if err != nil || string(out) != `{"output":"ok"}` {
			t.Fatal(string(out), err)
		}
	}
	for _, bad := range []string{`{}`, `{"event":"result","result":{"status":"ERROR","structured_output":{"output":"ok"}}}`, `{"event":"result","result":{"status":"SUCCESS","response":"{}{\"x\":1}"}}`} {
		if _, e := agyResult([]byte(bad)); e == nil {
			t.Fatal(bad)
		}
	}
}
func TestProviderFailure(t *testing.T) {
	for input, want := range map[string]string{"workspace routing discovery timed out": "超时", "Reconnecting": "网络", "401 unauthorized": "认证", "429 rate limit": "额度", "unknown flag": "版本", "other": "配置"} {
		e := ProviderFailure(t.Context(), "Codex", []byte(input+" secret")).Error()
		if !strings.Contains(e, want) || strings.Contains(e, "secret") {
			t.Fatal(e)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if !strings.Contains(ProviderFailure(ctx, "Codex", []byte("timed out")).Error(), "取消") {
		t.Fatal("context ignored")
	}
}
