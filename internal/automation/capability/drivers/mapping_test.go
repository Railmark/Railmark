package drivers

import (
	"bufio"
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

type testSink struct{ bytes.Buffer }

func (*testSink) Close() error { return nil }

// Test-only mapping and in-memory stdio transcript. No process or executable.
func testMapping() stdioMapping {
	return stdioMapping{"fixture", "1", "2025-06-18", map[string]mappedTool{
		"lookup": {params: []string{"item"}, compatible: func(name string, raw json.RawMessage) bool {
			var prop struct{ Type string }
			return name == "item" && json.Unmarshal(raw, &prop) == nil && prop.Type == "string"
		}},
	}}
}

func TestClosedMapping(t *testing.T) {
	if len(approvedMapping("fixture", false).tools) != 0 {
		t.Fatal("test mapping registered for production")
	}
	const transcript = `{"id":1,"jsonrpc":"2.0","result":{"serverInfo":{"name":"fixture","version":"1"},"protocolVersion":"2025-06-18"}}
{"id":2,"jsonrpc":"2.0","result":{"tools":[{"name":"other"}],"nextCursor":"a"}}
{"id":3,"jsonrpc":"2.0","result":{"tools":[{"name":"lookup","inputSchema":{"required":["item"],"properties":{"item":{"type":"string"}}}}]}}
{"id":4,"jsonrpc":"2.0","result":{"structuredContent":{"state":"ready"}}}
`
	for _, tc := range []struct{ name, old, new string }{
		{"compatible", "", ""},
		{"server", `"fixture"`, `"foreign"`},
		{"version", `"version":"1"`, `"version":"2"`},
		{"protocol", "2025-06-18", "2025-11-25"},
		{"schema", `"type":"string"`, `"type":"number"`},
		{"duplicate", `"other"`, `"lookup"`},
		{"cursor", `"id":3,"jsonrpc":"2.0","result":{`, `"id":3,"jsonrpc":"2.0","result":{"nextCursor":"a",`},
		{"required", `["item"]`, `["item","path"]`},
		{"missing", `"lookup"`, `"unknown"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sink := &testSink{}
			data := strings.Replace(transcript, tc.old, tc.new, 1)
			m := mcp{pipe: &pipe{input: sink, output: bufio.NewScanner(strings.NewReader(data)), stop: func() {}}}
			e := m.discover(t.Context(), testMapping())
			var result struct{ State string }
			if tc.old != "" {
				if e != unavailable || m.allowed != nil {
					t.Fatal(e, m.allowed)
				}
				return
			}
			if e != nil || !strings.Contains(sink.String(), `"cursor":"a"`) {
				t.Fatal(e, sink.String())
			}
			n := sink.Len()
			if m.tool(t.Context(), "other", object{}, &result) != denied || m.tool(t.Context(), "lookup", object{"path": "test"}, &result) != denied || sink.Len() != n {
				t.Fatal("unapproved tool or field reached stdio")
			}
			if m.tool(t.Context(), "lookup", object{"item": "order"}, &result) != nil || result.State != "ready" {
				t.Fatal(result)
			}
		})
	}
}
