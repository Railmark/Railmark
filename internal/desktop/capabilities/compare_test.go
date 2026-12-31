package capabilities

import (
	"testing"

	"railmark/internal/automation/capability/contract"
)

func TestPaymentStatusEvidence(t *testing.T) {
	page := contract.Observation{Value: `{"status":"已支付","role":"label"}`}
	for _, tc := range []struct {
		row  contract.Observation
		want string
	}{
		{contract.Observation{Value: `{"status":"PAID"}`}, "match"},
		{contract.Observation{Value: `{"status":"pending"}`}, "mismatch"},
		{contract.Observation{Value: `{"status":"待支付"}`, Truncated: true}, "inconclusive"},
		{contract.Observation{Value: `{"status":"已支付"}`, Empty: true}, "inconclusive"},
		{contract.Observation{Value: `{"status":"invalid"}`}, "inconclusive"},
		{contract.Observation{Value: `{"status":false}`}, "inconclusive"},
	} {
		if got := compareOrderStatuses(page, tc.row); got != tc.want {
			t.Errorf("%v: %s", tc, got)
		}
	}
	for _, invalid := range []string{"", "../order", "x/1", "a b"} {
		if _, e := new(Host).CompareCapabilityStatus(t.Context(), "test", "web", 1, "db", 1, invalid); e == nil {
			t.Fatal(invalid)
		}
	}
}
