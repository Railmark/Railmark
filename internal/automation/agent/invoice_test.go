package agent

import "testing"

func TestFeeReceipt(t *testing.T) {
	ctx, r := WithFeeReceipt(t.Context(), "CNY")
	if r.Amount() != nil {
		t.Fatal("unknown fee must be reserved")
	}
	RecordFee(ctx, `{"cost":1.25,"currency":"CNY"}`)
	RecordFee(ctx, `{"cost":2,"currency":"CNY"}`)
	if r.Amount() == nil || *r.Amount() != 3.25 {
		t.Fatal("wrong provider amount")
	}
	RecordFee(ctx, `{"cost":1,"currency":"USD"}`)
	if r.Amount() != nil {
		t.Fatal("mixed currencies cannot be settled automatically")
	}
}
