package capability

import (
	"context"
	"encoding/json"
	"fmt"
	"railmark/internal/automation/evidence"
	"strings"
	"time"
)

// A lookup-* view and a same-named query explicitly opt into a one-way,
// one-field binding. The renderer and model do not need the original value.
func inputView(r Request) string {
	var in Input
	_ = json.Unmarshal(r.Input, &in)
	return in.View
}
func inputReference(projected, ref string) string {
	var out map[string]any
	if ref == "" || json.Unmarshal([]byte(projected), &out) != nil {
		return projected
	}
	delete(out, "value")
	out["lookupRef"] = "$local:" + ref
	return string(inputBytes(out))
}

func (g *Grant) lookupSource(ctx context.Context, dest Binding, query, ref string) (Binding, string, error) {
	m := g.broker
	m.mu.Lock()
	defer m.mu.Unlock()
	for choice, item := range g.captures {
		if choice.Capability != "web.read" || item.DataRef != ref {
			continue
		}
		if item.Truncated || item.Status != "ok" || item.environment != dest.Environment ||
			time.Since(item.Source.ObservedAt) > 30*time.Second {
			return Binding{}, "", Stale
		}
		src, _, err := g.current(ctx, Request{Capability: choice.Capability, Target: choice.Target})
		var config struct{ View string }
		var value struct{ Status string }
		if err != nil || src.Revision != item.Source.BindingRevision || json.Unmarshal([]byte(src.Config), &config) != nil ||
			config.View != query || json.Unmarshal([]byte(item.observed.Value), &value) != nil ||
			!token.MatchString(value.Status) || evidence.Sensitive(value.Status) {
			return Binding{}, "", Denied
		}
		return src, value.Status, nil
	}
	return Binding{}, "", Stale
}

func (g *Grant) resolveLookup(ctx context.Context, b Binding, r *Request) error {
	var in Input
	if json.Unmarshal(r.Input, &in) != nil {
		return Invalid
	}
	if !strings.HasPrefix(in.Query, "lookup-") {
		for _, v := range in.Params {
			if s, ok := v.(string); ok && strings.HasPrefix(s, "$local:") {
				return Denied
			}
		}
		return nil
	}
	var dst struct{ Template, Parameter string }
	if b.Environment == "production" || g.confirm == nil || len(in.Params) != 1 ||
		json.Unmarshal([]byte(b.Config), &dst) != nil || dst.Template != in.Query {
		return Denied
	}
	if dst.Parameter == "" {
		dst.Parameter = "orderId"
	}
	v, ok := in.Params[dst.Parameter].(string)
	id, tagged := strings.CutPrefix(v, "$local:")
	if !ok || !tagged || !token.MatchString(id) {
		return Denied
	}
	src, val, err := g.lookupSource(ctx, b, in.Query, id)
	if err != nil {
		return err
	}
	detail := fmt.Sprintf("Bot %s · %s · %s\n%s → %s\n%s = %q", g.who.ActorID, b.Environment, in.Query, targetDetail(src), targetDetail(b), dst.Parameter, val)
	yes, _ := g.confirm(detail, false)
	if !yes || g.check(ctx) != nil || ctx.Err() != nil {
		return Denied
	}
	// Re-check after the dialog. The grant serializes tool calls, but an
	// operator may have revoked either resource while the prompt was open.
	if _, _, err = g.lookupSource(ctx, b, in.Query, id); err != nil {
		return err
	}
	r.Input = inputBytes(map[string]any{"query": in.Query, "params": map[string]string{dst.Parameter: val}})
	return nil
}
