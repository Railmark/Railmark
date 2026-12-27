package agent

import (
	"context"
	"encoding/json"
	"math"
	"strings"
	"sync"
)

type feeKey struct{}
type FeeReceipt struct {
	mu                   sync.Mutex
	currency             string
	amount               float64
	reported, incomplete bool
}

// Only an explicit cost in the team's own currency counts. Never convert
// currencies or infer a price from a model name or a token count.
func WithFeeReceipt(ctx context.Context, currency string) (context.Context, *FeeReceipt) {
	r := &FeeReceipt{currency: currency}
	return context.WithValue(ctx, feeKey{}, r), r
}

func RecordFee(ctx context.Context, raw string) {
	r, _ := ctx.Value(feeKey{}).(*FeeReceipt)
	if r == nil {
		return
	}
	var u struct {
		Cost     *float64 `json:"cost"`
		Currency string   `json:"currency"`
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.currency == "" || json.Unmarshal([]byte(raw), &u) != nil || strings.ToUpper(u.Currency) != r.currency || u.Cost == nil ||
		*u.Cost < 0 || *u.Cost > 1e9 || math.IsNaN(*u.Cost) {
		r.incomplete = true
		return
	}
	r.reported = true
	r.amount += *u.Cost
}
func (r *FeeReceipt) Amount() *float64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.incomplete || !r.reported {
		return nil
	}
	fee := r.amount
	return &fee
}

// Reset starts a new receipt only after the previous result was acknowledged.
func (r *FeeReceipt) Reset(currency string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.currency, r.amount, r.reported, r.incomplete = currency, 0, false, false
}
