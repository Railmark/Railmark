package pi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/agent"
)

func TestPiRPC(t *testing.T) {
	if os.PathSeparator == '\\' {
		t.Skip("uses a Unix CLI fixture")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "pi")
	script := `#!/bin/sh
case "$*" in *--mode*rpc*--no-tools*--no-extensions*--model*openai/test*--thinking*xhigh*) ;; *) exit 1;; esac
read -r request
case "$request" in *'"type":"prompt"'*) ;; *) exit 2;; esac
echo '{"type":"response","success":true,"command":"prompt","data":{"disposition":"started"}}'
echo '{"type":"turn_start"}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","delta":"private"}}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"{\"tool\":\"read_file\",\"arguments\":{\"path\":\"src.go\"}}"}}'
echo '{"type":"agent_end"}'
echo '{"type":"agent_settled","aborted":false}'
read -r request
case "$request" in *"source text"*) ;; *) exit 3;; esac
echo '{"type":"turn_start"}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","delta":"private"}}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"done"}}'
echo '{"type":"agent_end"}'
`
	if err := os.WriteFile(path, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	var kinds, ids []string
	ctx := agent.WithEmitter(t.Context(), func(k string, p agent.Payload) {
		kinds = append(kinds, k)
		if p.MessageID != "" || p.TurnID != "" {
			ids = append(ids, p.MessageID+p.TurnID)
		}
	})
	active := false
	ctx = agent.WithControl(ctx, func() (<-chan agent.Control, func()) {
		active = true
		return nil, func() { active = false }
	})
	files := agent.Files{Tools: []agent.Tool{{Name: "read_file"}}, Call: func(context.Context, string, json.RawMessage) (string, error) {
		if active {
			t.Fatal("accepted commands while executing a host tool")
		}
		return "source text", nil
	}}
	out, err := Run(ctx, path, dir, "openai/test", "xhigh", "task", files)
	if err != nil || string(out) != "done" || active || !slices.Equal(kinds, []string{"thinking.delta", "stream.delta", "tool.start", "tool.end", "thinking.delta", "stream.delta"}) {
		t.Fatal(string(out), err, kinds)
	}
	if !slices.Equal(ids, []string{"1", "1", "2", "2"}) {
		t.Fatal(ids)
	}
}

func TestPiControls(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	commands := make(chan agent.Control, 2)
	commands <- agent.Control{Action: "steer", Text: "优先处理"}
	commands <- agent.Control{Action: "follow_up", Text: "补齐说明"}
	var input bytes.Buffer
	lines := make(chan []byte)
	result := make(chan error, 1)
	go func() {
		scope := func() (<-chan agent.Control, func()) { return commands, func() {} }
		_, err := exchange(agent.WithControl(ctx, scope), &input, lines, "task", agent.Files{})
		result <- err
	}()
	for len(commands) > 0 && ctx.Err() == nil {
		time.Sleep(time.Millisecond)
	}
	cancel()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	for _, command := range []string{"prompt", "steer", "follow_up", "abort"} {
		if !strings.Contains(input.String(), command) {
			t.Fatal("missing", command)
		}
	}
	args, err := arguments("", "default")
	if err != nil || slices.Contains(args, "--thinking") || slices.Contains(args, "--model") {
		t.Fatal(args, err)
	}
	for _, bad := range []string{"bad", "foo/", "foo/--bash", "a/b c"} {
		if _, err := arguments(bad, "low"); err == nil {
			t.Fatal("bad model", bad)
		}
	}
}
