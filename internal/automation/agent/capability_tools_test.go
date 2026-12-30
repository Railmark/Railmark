package agent

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestIsolatedCapabilityTools(t *testing.T) {
	const call = `{"tool":"capability_db_read","arguments":{"version":1,"capability":"db.read","target":"demo","input":{"query":"order-status","params":{"orderId":"O-42"}}}}`
	for _, program := range []bool{true, false} {
		used, read := 0, 0
		f := Files{Tools: []Tool{{Name: "read_file"}, {Name: "find_files"}}, Call: func(_ context.Context, name string, _ json.RawMessage) (string, error) {
			if name != "read_file" {
				t.Fatal(name)
			}
			read++
			return "note", nil
		}}
		ctx := t.Context()
		var events []Payload
		ctx = WithEmitter(ctx, func(_ string, p Payload) { events = append(events, p) })
		if program {
			var mode CodeMode
			f = mode.Files(f)
			ctx = ProgramEvents(ctx)
		}
		extra := Files{Tools: []Tool{{Name: "capability_db_read", InputSchema: json.RawMessage(`{"type":"object"}`)}}, Call: func(_ context.Context, _ string, _ json.RawMessage) (string, error) {
			used++
			return "match", nil
		}}
		tools, err := f.WithCapabilities(extra)
		if err != nil || !strings.Contains(tools.Prompt(""), "capability_db_read") {
			t.Fatal(err)
		}
		if s, e := tools.Next(ctx, call); e != nil || !strings.Contains(s, "match") || used != 1 || read != 0 {
			t.Fatal(e, s, used, read)
		}
		if len(events) != 2 || events[0].ToolName != "capability_db_read" || events[1].ExitCode == nil || *events[1].ExitCode != 0 {
			t.Fatal(events)
		}
		next := `{"tool":"read_file","arguments":{"path":"a.txt"}}`
		if program {
			next = `read("a.txt")`
		}
		if _, e := tools.Next(ctx, next); e != nil || read != 1 || used != 1 {
			t.Fatal(e, read)
		}
		if _, err := tools.Next(ctx, `{"tool":"capability_db_read","arguments":{},"arguments":{}}`); err == nil {
			t.Fatal("duplicate key accepted")
		}
		if _, err := tools.Invoke(ctx, "", "edit_file", nil); err == nil {
			t.Fatal("editing unexpectedly enabled")
		}
		if _, err := tools.WithCapabilities(extra); err == nil {
			t.Fatal("tool collision accepted")
		}
		if _, err := tools.Invoke(ctx, "", "capability_db_read", json.RawMessage(`{"x":0,"x":1}`)); err == nil {
			t.Fatal("duplicate input accepted")
		}
		c, cancel := context.WithCancel(ctx)
		cancel()
		if _, err := tools.Next(c, call); err != nil && !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		if used != 1 {
			t.Fatal("cancelled or malformed tool executed")
		}
	}
}

func TestOnlyCapabilitiesWithoutRepository(t *testing.T) {
	x := Files{Tools: []Tool{{Name: "capability_web_read", InputSchema: json.RawMessage(`{}`)}}, Call: func(context.Context, string, json.RawMessage) (string, error) { return "", errors.New("private error") }}
	c, err := (Files{}).WithCapabilities(x)
	if err != nil || len(c.Tools) != 1 {
		t.Fatal(c, err)
	}
	ctx := WithEmitter(t.Context(), func(_ string, p Payload) {
		if p.Summary != "" {
			t.Fatal("private error/args in summary")
		}
	})
	if _, err := c.Invoke(ctx, "", "capability_web_read", json.RawMessage(`{"path":"private"}`)); err == nil {
		t.Fatal("unexpected success")
	}
	x.Tools[0].Name = "edit_file"
	if _, err := (Files{}).WithCapabilities(x); err == nil {
		t.Fatal("capability injected edit_file")
	}
}
