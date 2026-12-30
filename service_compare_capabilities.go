package main

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"railmark/internal/automation/capability/contract"
)

var orderReference = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// CompareCapabilityStatus is an explicit local action. Do not expose either raw provider
// response to the renderer, model, or delivery verifier.
func (a *Automation) CompareCapabilityStatus(ctx context.Context, scope, web string, webRevision int64, database string, dbRevision int64, orderID string) (string, error) {
	if scope == "" || web == "" || database == "" || web == database || webRevision < 1 || dbRevision < 1 || !orderReference.MatchString(orderID) {
		return "", changed
	}
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	page, row, err := a.compareCapability(ctx, scope, web, webRevision, database, dbRevision, orderID)
	if err != nil || ctx.Err() != nil {
		return "", changed
	}
	return compareOrderStatuses(page, row), nil
}

func compareOrderStatuses(page, row contract.Observation) string {
	if page.Empty || row.Empty || page.Truncated || row.Truncated {
		return "inconclusive"
	}
	a, b := canonicalPaymentState(page.Value), canonicalPaymentState(row.Value)
	if a == "" || b == "" {
		return "inconclusive"
	}
	if a == b {
		return "match"
	}
	return "mismatch"
}

// Use an explicit vocabulary. Unknown labels, even when equal, are not evidence.
func canonicalPaymentState(value string) string {
	var fields struct {
		Status string `json:"status"`
	}
	if len(value) > 64<<10 || json.Unmarshal([]byte(value), &fields) != nil {
		return ""
	}
	switch strings.ToLower(strings.TrimSpace(fields.Status)) {
	case "paid", "已支付":
		return "paid"
	case "pending", "待支付":
		return "pending"
	case "refunded", "已退款":
		return "refunded"
	case "cancelled", "canceled", "已取消":
		return "canceled"
	}
	return ""
}
