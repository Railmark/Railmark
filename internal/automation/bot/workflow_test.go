package bot

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"railmark/internal/testcli"
	"slices"
	"strings"
	"testing"
)

func TestMain(m *testing.M) {
	name := strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe")
	switch name {
	case "claude":
		_, _ = io.Copy(io.Discard, os.Stdin)
		fmt.Print(`{"type":"result","subtype":"success","structured_output":{"output":" review "}}`)
		os.Exit(0)
	case "codex":
		_, _ = io.Copy(io.Discard, os.Stdin)
		i := slices.Index(os.Args[1:], "--output-last-message")
		if i < 0 || i+2 >= len(os.Args) {
			os.Exit(1)
		}
		if err := os.WriteFile(os.Args[i+2], []byte(`{"output":" review "}`), 0600); err != nil {
			os.Exit(1)
		}
		os.Exit(0)
	case "agy":
		joined := strings.Join(os.Args[1:], " ")
		for _, want := range []string{"--no-server", "--sandbox", "--input-format", "stream-json", "--model", "test-model"} {
			if !strings.Contains(joined, want) {
				os.Exit(2)
			}
		}
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && len(line) == 0 {
			os.Exit(3)
		}
		if !strings.Contains(line, `"event":"user"`) || !strings.Contains(line, `"content":`) {
			os.Exit(3)
		}
		fmt.Print(`{"event":"result","result":{"status":"SUCCESS","structured_output":{"output":"{\"output\":\" review \"}"}}}`)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestWorkflowDraft(t *testing.T) {
	bin := t.TempDir()
	testcli.Home(t, t.TempDir())
	t.Setenv("PATH", bin)
	for _, name := range []string{"claude", "codex", "agy"} {
		if err := testcli.InstallSelf(filepath.Join(bin, name)); err != nil {
			t.Fatal(err)
		}
	}
	for _, provider := range []string{"codex", "claude", "antigravity"} {
		output, err := WorkflowDraft(context.Background(), "", provider, "test-model", "{}")
		if err != nil || output.Output != "review" {
			t.Fatalf("%s: %v %v", provider, output, err)
		}
	}
	for _, input := range [][3]string{{"custom", "", "{}"}, {"codex", "bad name", "{}"}, {"claude", "", "x"}} {
		if _, err := WorkflowDraft(context.Background(), "", input[0], input[1], input[2]); err == nil {
			t.Fatal(input)
		}
	}
	for _, raw := range []string{"{}", "invalid", `{"output":" "}`} {
		if _, err := parseWorkflowDraft([]byte(raw)); err == nil {
			t.Fatal(raw)
		}
	}
}

func TestWorkflowFindings(t *testing.T) {
	raw := []byte(`{"output":"未验证","findings":[{"id":"AC1","verdict":"unverified","reason":"第四次未测"}]}`)
	if _, err := parseWorkflowDraft(raw, "AC1"); err != nil {
		t.Fatal(err)
	}
	for _, ids := range [][]string{{}, {"AC2"}, {"AC1", "AC2"}} {
		if _, err := parseWorkflowDraft(raw, ids...); err == nil {
			t.Fatal("bad mapping", ids)
		}
	}
}

func TestWorkflowOutput(t *testing.T) {
	required := []string{"AC1", "AC2"}
	r, e := parseOutput([]byte(`{"items":[{"id":"AC2","text":"回写"},{"id":"AC1","text":"付款"}]}`), required)
	if e != nil || r.Items[0].ID != "AC1" || r.Output != "AC1 · 付款\nAC2 · 回写" {
		t.Fatal(r, e)
	}
	for _, bad := range []string{`{}`, `{"items":[{"id":"AC1","text":"多收"},{"id":"AC1","text":"重复"}]}`, `{"items":[{"id":"AC1","text":"x"},{"id":"AC2","text":" "}]}`} {
		if _, e := parseOutput([]byte(bad), required); e == nil {
			t.Fatal(bad)
		}
	}
}

func TestWorkflowLongReply(t *testing.T) {
	body := strings.Repeat("正文", 15000)
	raw := []byte(`{"output":"` + body + `"}`)
	reply, err := parseWorkflowDraft(raw)
	if err != nil || reply.Output != body {
		t.Fatal("long reply rejected", err)
	}
	raw = []byte(`{"items":[{"id":"AC1","text":"` + body + `"}]}`)
	reply, err = parseOutput(raw, []string{"AC1"})
	if err != nil || reply.Items[0].Text != body {
		t.Fatal("long artifact rejected", err)
	}
}
