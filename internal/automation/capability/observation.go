package capability

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Source is authored by the host. The provider cannot supply a more trusted
// origin than the adapter that actually executed the request.
type Source struct {
	Kind            string    `json:"kind"`
	Provider        string    `json:"provider"`
	BindingRevision int64     `json:"bindingRevision"`
	ObservedAt      time.Time `json:"observedAt"`
}

type Result struct {
	Version    int    `json:"version"`
	CallID     string `json:"callId"`
	Capability string `json:"capability"`
	Target     string `json:"target"`
	Status     string `json:"status"`
	Source     Source `json:"source"`
	DataRef    string `json:"dataRef,omitempty"`
	Truncated  bool   `json:"truncated"`
}

type capture struct {
	Result
	observed    Observation
	order       string
	environment string
}

func targetDetail(b Binding) string {
	var c struct {
		Template, Parameter, Selector, Label, Table, KeyColumn, ValueColumn string
		WindowID                                                            uint64
	}
	_ = json.Unmarshal([]byte(b.Config), &c)
	switch b.Provider {
	case "cua-driver":
		return fmt.Sprintf("%q · #%d · %q", b.Endpoint, c.WindowID, c.Label)
	case "ego", "playwright":
		detail := fmt.Sprintf("%q · %q", b.Endpoint, c.Selector)
		if b.Provider == "ego" && b.Capability == "web.interact" {
			detail += " · 离线预览 / Offline preview"
		}
		return detail
	default:
		return fmt.Sprintf("%q · %q (%q → %q)", b.Endpoint, c.Table, c.KeyColumn, c.ValueColumn)
	}
}

// Store only the latest read per granted target. No raw data, order ID or
// reference is written to the journal. A failed re-read invalidates old data.
func (g *Grant) capture(call string, b Binding, r Request, out Observation) {
	kind := "web"
	if r.Capability == "db.read" {
		kind = "database"
	}
	if strings.HasPrefix(r.Capability, "desktop.") {
		kind = "window"
	}
	result := Result{Version: 1, CallID: call, Capability: r.Capability, Target: r.Target, Status: "ok", Truncated: out.Truncated,
		Source: Source{Kind: kind, Provider: b.Provider, BindingRevision: b.Revision, ObservedAt: time.Now().UTC()}}
	if out.Empty {
		result.Status = "empty"
	} else {
		result.DataRef = uuid.NewString()
	}
	item := capture{Result: result, observed: out, environment: b.Environment}
	var in Input
	if json.Unmarshal(r.Input, &in) == nil && len(in.Params) == 1 {
		if id, ok := in.Params["orderId"].(string); ok && token.MatchString(id) &&
			((r.Capability == "web.read" && in.View == "order-status" && strings.Contains(b.Endpoint, "/{orderId}")) ||
				(r.Capability == "db.read" && in.Query == "order-status")) {
			item.order = Hash(id)
		}
	}
	if g.captures == nil {
		g.captures = make(map[Choice]capture)
	}
	g.captures[Choice{Capability: r.Capability, Target: r.Target}] = item
}

// Call is the model-facing boundary. Compare only a unique, recent direct read
// of the same object from each of the two independently approved sources.
func (g *Grant) Call(ctx context.Context, c string, raw []byte, compare func(Observation, Observation) string) (string, error) {
	if err := g.Await(ctx); err != nil {
		return "", err
	}
	r, e := Parse(raw, c)
	if e != nil {
		return "", e
	}
	out, e := g.invoke(ctx, r)
	if e != nil {
		return "", e
	}
	m := g.broker
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, _, e = g.current(ctx, r); e != nil {
		return "", e
	}
	current, ok := g.captures[Choice{Capability: c, Target: r.Target}]
	if !ok || current.observed != out {
		return "", Stale
	}
	projected := g.Project(out, nil)
	if current.Capability == "web.read" && !out.Empty && !out.Truncated && strings.HasPrefix(inputView(r), "lookup-") {
		return inputReference(projected, current.DataRef), nil
	}
	if current.order == "" || compare == nil {
		return projected, nil
	}
	var pages, rows []Observation
	for choice, record := range g.captures {
		if record.order != current.order || record.environment != current.environment {
			continue
		}
		if time.Since(record.Source.ObservedAt) > 30*time.Second {
			continue
		}
		if _, _, e = g.current(ctx, Request{Target: choice.Target, Capability: choice.Capability}); e != nil {
			return "", e
		}
		switch choice.Capability {
		case "web.read":
			pages = append(pages, record.observed)
		case "db.read":
			rows = append(rows, record.observed)
		}
	}
	if len(pages) == 0 || len(rows) == 0 {
		return projected, nil
	}
	var res map[string]any
	if json.Unmarshal([]byte(projected), &res) != nil {
		return "", Failure
	}
	verdict := "inconclusive"
	if len(pages) == 1 && len(rows) == 1 {
		if v := compare(pages[0], rows[0]); v == "match" || v == "mismatch" {
			verdict = v
		}
	}
	res["comparison"] = verdict
	return string(inputBytes(res)), nil
}
