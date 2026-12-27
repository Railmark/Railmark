package agent

import "testing"

func TestReportedUsageOnly(t *testing.T) {
	var got []Usage
	ctx := WithEmitter(t.Context(), func(kind string, payload Payload) {
		if kind == "model.usage" {
			got = append(got, *payload.Usage)
		}
	})
	ReportUsage(ctx, ParsedUsage([]byte(`{"prompt_tokens":10,"completion_tokens":0,"prompt_tokens_details":{"cached_tokens":4}}`), "m"))
	ReportUsage(ctx, ParsedUsage([]byte(`{"input_tokens":-1}`), "m"))
	ReportUsage(ctx, ParsedUsage([]byte(`{}`), "m"))
	if len(got) != 1 || *got[0].Input != 10 || *got[0].Output != 0 || *got[0].Cached != 4 || got[0].Total != nil {
		t.Fatal(got)
	}
}
