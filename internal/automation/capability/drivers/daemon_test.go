package drivers

import (
	"encoding/json"
	"testing"
)

func TestProxyManifestDenial(t *testing.T) {
	const refusal = "Permission denied: tool 'get_session' is outside the capability manifest"
	const wrapped = `{"code":"tool_invocation_failed","exit_code":1}`
	for _, tc := range []struct {
		name, code, text     string
		proxy, failed, valid bool
	}{
		{"direct", `{"code":"permission_denied"}`, "", false, true, true},
		{"daemon", wrapped, refusal, true, true, true},
		{"no failure", wrapped, refusal, true, false, false},
		{"wrong tool", wrapped, "Permission denied: tool 'click' is outside the capability manifest", true, true, false},
		{"unrelated failure", wrapped, "timeout", true, true, false},
		{"missing details", wrapped, "", true, true, false},
		{"direct wrapper", wrapped, refusal, false, true, false},
		{"different exit", `{"code":"tool_invocation_failed","exit_code":2}`, refusal, true, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := new(mcp)
			if tc.proxy {
				m.daemon = new(privateDaemon)
			}
			reply := toolReply{IsError: tc.failed, StructuredContent: json.RawMessage(tc.code)}
			if tc.text != "" {
				reply.Content = append(reply.Content, struct{ Type, Text string }{"text", tc.text})
			}
			if m.rejectedOutsideManifest(reply) != tc.valid {
				t.Error("incorrect isolation verdict")
			}
		})
	}
}
