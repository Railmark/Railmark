package capability

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"railmark/internal/automation/evidence"
)

// Selects a physical resource independently from the user-visible target name.
func resourceOf(b Binding) string {
	switch b.Provider {
	case "cua-driver":
		var c struct{ PID, WindowID int }
		_ = json.Unmarshal([]byte(b.Config), &c)
		return Hash(b.Provider, c.PID, c.WindowID)
	case "ego", "playwright":
		return Hash("web", strings.ToLower(b.Endpoint))
	}
	return ""
}

func (g *Grant) current(ctx context.Context, r Request) (Binding, Adapter, error) {
	m := g.broker
	if ctx.Err() != nil || g.ctx.Err() != nil {
		return Binding{}, Adapter{}, Interrupted
	}
	if g.visible.Paused {
		return Binding{}, Adapter{}, Busy
	}
	rev, ok := g.permit[Choice{Capability: r.Capability, Target: r.Target}]
	if !ok {
		return Binding{}, Adapter{}, Denied
	}
	b, err := m.binding(ctx, r.Target)
	if err != nil || !Supports(b, r.Capability) || !b.Verified || b.Revision != rev {
		return Binding{}, Adapter{}, Stale
	}
	p := m.providers[b.Provider]
	if p.Provider == nil || !p.Available {
		return Binding{}, Adapter{}, Unavailable
	}
	return b, p, nil
}

func (g *Grant) action(ctx context.Context, b Binding, r *Request) (string, error) {
	var in Input
	if json.Unmarshal(r.Input, &in) != nil {
		return "", Invalid
	}
	m := g.broker
	m.mu.Lock()
	prev := g.refs[b.ID]
	m.mu.Unlock()
	if prev.Ref != in.Ref || prev.Snapshot != in.Snapshot {
		return "", Stale
	}
	detail := fmt.Sprintf("Bot %s · %s · %s (%s)\n%s\n%s · %s · %s", g.who.ActorID, b.Environment, b.Label, b.ID, targetDetail(b), in.Action, prev.Role, in.Direction)
	if in.Action == "fill" {
		var c struct{ Values map[string]string }
		if json.Unmarshal([]byte(b.Config), &c) != nil {
			return "", Denied
		}
		value, ok := c.Values[in.ValueRef]
		if !ok || len(value) > 256 || evidence.Sensitive(value) {
			return "", Denied
		}
		detail += fmt.Sprintf("\n%s = %q", in.ValueRef, value)
		r.Value = value
	}
	if approved, _ := g.confirm(detail, false); !approved || ctx.Err() != nil {
		return "", Denied
	}
	// Never use an LLM invocation id or a volatile element handle as the
	// deduplication identity. A retry with a new handle still refers to this step.
	return Hash(m.scope, g.who, b.ID, in.Action, in.Direction, in.ValueRef), nil
}

func (g *Grant) Invoke(ctx context.Context, c string, raw []byte) (Observation, error) {
	r, err := Parse(raw, c)
	if err != nil {
		return Observation{}, err
	}
	return g.invoke(ctx, r)
}

func (g *Grant) invoke(ctx context.Context, r Request) (out Observation, err error) {
	if !g.mu.TryLock() {
		return out, Busy
	}
	defer g.mu.Unlock()
	m := g.broker
	sub, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(g.ctx, cancel)
	defer stop()
	defer cancel()
	m.mu.Lock()
	b, p, e := g.current(sub, r)
	delete(g.captures, Choice{Capability: r.Capability, Target: r.Target})
	if ReadFor(r.Capability) != "" {
		clear(g.captures)
	}
	gen := g.generation
	r.RunID = g.session
	g.stepCancel = cancel
	m.mu.Unlock()
	defer func() { m.mu.Lock(); g.stepCancel = nil; m.mu.Unlock() }()
	id := ""
	effect := ""
	defer func() {
		code, status := Error(""), "ok"
		if out.Empty {
			status = "empty"
		}
		if err != nil {
			out = Observation{}
			code = safeError(err)
			err = code
			status = Status(code)
		}
		if id == "" {
			m.record(r, status, code)
			return
		}
		if m.finish(id, status, code) != nil {
			out = Observation{}
			err = Failure
			if effect != "" {
				err = Unknown
			}
		} else if err == nil {
			m.mu.Lock()
			if _, _, e := g.current(sub, r); e != nil || gen != g.generation {
				out = Observation{}
				err = Interrupted
				if effect != "" {
					err = Unknown
				}
			} else {
				g.capture(id, b, r, out)
			}
			m.mu.Unlock()
		}
	}()
	if e != nil {
		return out, e
	}
	if !validInput(r) {
		return out, Invalid
	}
	if g.check(sub) != nil {
		return out, Denied
	}
	if r.Capability == "db.read" {
		if e = g.resolveLookup(sub, b, &r); e != nil {
			return out, e
		}
	}
	if ReadFor(r.Capability) != "" {
		if effect, e = g.action(sub, b, &r); e != nil {
			return out, e
		}
		if g.check(sub) != nil {
			return out, Denied
		}
	}
	m.mu.Lock()
	_, _, e = g.current(sub, r)
	if e == nil && gen != g.generation {
		e = Stale
	}
	if e == nil {
		id, e = m.begin(sub, b, r, Hash(g.who), effect, resourceOf(b))
		if e == nil {
			delete(g.refs, b.ID)
		}
	}
	m.mu.Unlock()
	if e != nil {
		return out, e
	}
	deadline, done := context.WithTimeout(sub, driverTimeout(b.Provider))
	defer done()
	if sub.Err() != nil {
		return out, Interrupted
	}
	out, err = p.Execute(deadline, b, r)
	if deadline.Err() != nil {
		if effect != "" {
			return out, Unknown
		}
		return out, deadline.Err()
	}
	if err != nil {
		code := safeError(err)
		if effect != "" && code != Denied && code != Stale && code != Invalid {
			return out, Unknown
		}
		return out, code
	}
	if len(out.Value) > 65536 || len(out.Snapshot) > 128 || len(out.Ref) > 128 || len(out.Role) > 128 ||
		(out.Snapshot != "" && (!token.MatchString(out.Snapshot) || !token.MatchString(out.Ref))) ||
		(out.Empty && out.Truncated) || evidence.Sensitive(out.Value) {
		if effect != "" {
			return out, Unknown
		}
		return out, Failure
	}
	if g.check(sub) != nil {
		if effect != "" {
			return out, Unknown
		}
		return out, Denied
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, _, e = g.current(sub, r); e != nil || gen != g.generation {
		if effect != "" {
			return out, Unknown
		}
		return out, Interrupted
	}
	if out.Snapshot != "" && !out.Truncated {
		g.refs[b.ID] = out
	}
	return out, nil
}

// Project never forwards arbitrary driver output or the content of a
// database record. Only the approved single status field may be disclosed.
func (g *Grant) Project(out Observation, err error) string {
	if err != nil {
		code := safeError(err)
		return string(inputBytes(map[string]any{"status": Status(code), "code": code}))
	}
	if out.Empty {
		return `{"status":"empty"}`
	}
	if out.Truncated {
		return `{"status":"ok","truncated":true}`
	}
	result := map[string]any{"status": "ok"}
	if out.Snapshot != "" {
		result["snapshot"] = out.Snapshot
		result["ref"] = out.Ref
	}
	if g.share {
		var data struct{ Status string }
		if json.Unmarshal([]byte(out.Value), &data) == nil && len(data.Status) <= 256 && !evidence.Sensitive(data.Status) {
			result["value"] = data.Status
		}
	}
	return string(inputBytes(result))
}

func (m *Broker) Compare(ctx context.Context, web string, webRev int64, db string, dbRev int64, order string, check Guard) (Observation, Observation, error) {
	var a, b Observation
	if !token.MatchString(order) || check(ctx) != nil {
		return a, b, Invalid
	}
	permit := map[Choice]int64{{Capability: "web.read", Target: web}: webRev, {Capability: "db.read", Target: db}: dbRev}
	who := Identity{SessionID: uuid.NewString(), RunID: uuid.NewString(), StageID: "compare", ActorID: "local"}
	tokenID, e := m.issue(ctx, who, permit, check, nil, false)
	if e != nil {
		return a, b, e
	}
	defer m.Cancel(tokenID)
	g, e := m.Take(tokenID, who)
	if e != nil {
		return a, b, e
	}
	items := g.Targets()
	w := items[Choice{Capability: "web.read", Target: web}]
	d := items[Choice{Capability: "db.read", Target: db}]
	if w.Environment == "" || w.Environment != d.Environment || !strings.Contains(w.Endpoint, "/{orderId}") || !Supports(w, "web.read") || !Supports(d, "db.read") {
		return a, b, Denied
	}
	param := map[string]string{"orderId": order}
	a, e = g.invoke(ctx, Request{Version: 1, Capability: "web.read", Target: web, Input: inputBytes(map[string]any{"view": "order-status", "params": param})})
	if e != nil {
		return Observation{}, Observation{}, e
	}
	b, e = g.invoke(ctx, Request{Version: 1, Capability: "db.read", Target: db, Input: inputBytes(map[string]any{"query": "order-status", "params": param})})
	if e != nil || check(ctx) != nil || g.ctx.Err() != nil || len(g.Targets()) != 2 {
		if e == nil {
			e = Denied
		}
		return Observation{}, Observation{}, e
	}
	return a, b, nil
}
