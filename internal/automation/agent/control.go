package agent

import (
	"context"
	"encoding/json"
)

type Control struct {
	Action, Text string
	Reply        chan<- error
}
type controlKey struct{}

type ControlScope func() (<-chan Control, func())

func WithControl(ctx context.Context, open ControlScope) context.Context {
	return context.WithValue(ctx, controlKey{}, open)
}

func OpenControl(ctx context.Context) (<-chan Control, func()) {
	if open, ok := ctx.Value(controlKey{}).(ControlScope); ok {
		return open()
	}
	return nil, func() {}
}

func Milestones(ctx context.Context, text string) {
	var result struct {
		Plan            string
		Question        json.RawMessage
		Options         []string
		Summary         string
		UnverifiedItems []string
		Document        Payload
	}
	if json.Unmarshal([]byte(text), &result) != nil {
		return
	}
	if result.Plan != "" {
		Send(ctx, "milestone.plan", Payload{Text: result.Plan})
	}
	if len(result.Question) > 0 {
		var q Payload
		if json.Unmarshal(result.Question, &q) != nil {
			_ = json.Unmarshal(result.Question, &q.Text)
		}
		if len(q.Options) == 0 {
			q.Options = result.Options
		}
		if q.Text != "" {
			Send(ctx, "milestone.question", q)
		}
	}
	if result.Summary != "" {
		Send(ctx, "milestone.summary", Payload{Text: result.Summary, UnverifiedItems: result.UnverifiedItems})
	}
	if result.Document.DocID != "" && result.Document.Markdown != "" && result.Document.Version > 0 {
		Send(ctx, "doc.published", result.Document)
	}
}
