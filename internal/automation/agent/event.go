package agent

import (
	"context"
	"encoding/json"
	"sync"
	"time"
)

type EventVisibility string

const (
	VisibilityLocalOnly      EventVisibility = "local_only"
	VisibilityCloudMilestone EventVisibility = "cloud_milestone"
)

type AgentEvent struct {
	Seq        int64           `json:"seq"`
	SessionID  string          `json:"sessionId"`
	RunID      string          `json:"runId"`
	ActorID    string          `json:"actorId"`
	Engine     string          `json:"engine"`
	Type       string          `json:"type"`
	Visibility EventVisibility `json:"visibility"`
	Timestamp  string          `json:"timestamp"`
	Payload    Payload         `json:"payload"`
}

type Payload struct {
	StageID         string `json:"stageId,omitempty"`
	Usage *Usage `json:"usage,omitempty"`
	Stage           string   `json:"stage,omitempty"`
	Reason          string   `json:"reason,omitempty"`
	DurationMs      int64    `json:"durationMs,omitempty"`
	Text            string   `json:"text,omitempty"`
	Options         []string `json:"options,omitempty"`
	OwnerActorID    string   `json:"ownerActorId,omitempty"`
	UnverifiedItems []string `json:"unverifiedItems,omitempty"`
	DocID           string   `json:"docId,omitempty"`
	DocKind         string   `json:"docKind,omitempty"`
	Version         int      `json:"version,omitempty"`
	Summary         string   `json:"summary,omitempty"`
	Markdown        string   `json:"markdown,omitempty"`
	GateID          string   `json:"gateId,omitempty"`
	UnresolvedItems []string `json:"unresolvedItems,omitempty"`
	DecidedBy       string   `json:"decidedBy,omitempty"`
	Delta           string   `json:"delta,omitempty"`
	MessageID       string   `json:"messageId,omitempty"`
	TurnID          string   `json:"turnId,omitempty"`
	ToolCallID      string   `json:"toolCallId,omitempty"`
	ToolName        string   `json:"toolName,omitempty"`
	ExitCode        *int     `json:"exitCode,omitempty"`
	DiffPreview     string   `json:"diffPreview,omitempty"`
}

type Emit func(string, Payload)

type eventKey struct{}

func WithEmitter(ctx context.Context, emit Emit) context.Context {
	return context.WithValue(ctx, eventKey{}, emit)
}

// Deltas stay local-only in the event bus. Tool arguments and results may
// contain repository contents and are kept out of the activity log.
func ProgramEvents(ctx context.Context) context.Context {
	return WithEmitter(ctx, func(kind string, p Payload) {
		switch kind {
		case "stream.delta", "thinking.delta", "model.usage":
			Send(ctx, kind, p)
		case "pi.control.ready", "pi.control.closed":
			Send(ctx, kind, Payload{})
		case "tool.start", "tool.update", "tool.end":
			if p.ToolName == inspectTool || p.ToolName == "find_files" || p.ToolName == "read_file" || isCapability(p.ToolName) {
				Send(ctx, kind, Payload{ToolCallID: p.ToolCallID, ToolName: p.ToolName, ExitCode: p.ExitCode})
			}
		}
	})
}
func Send(ctx context.Context, kind string, payload Payload) {
	if emit, ok := ctx.Value(eventKey{}).(Emit); ok {
		emit(kind, payload)
	}
}

type Bus struct {
	mu     sync.Mutex
	seq    int64
	events []AgentEvent
	bytes  int
}

func (b *Bus) Emitter(base AgentEvent, send func(AgentEvent)) Emit {
	return func(kind string, payload Payload) {
		b.mu.Lock()
		defer b.mu.Unlock()
		ev := base
		if kind == "model.usage" {
			payload.StageID = base.Payload.StageID
		}
		ev.Type, ev.Payload = kind, payload
		ev.Visibility = VisibilityLocalOnly
		if projected, ok := Project(ev); ok {
			if projected.PayloadChanged(ev) {
				warning := base
				warning.Type, warning.Visibility = "projection.warning", VisibilityLocalOnly
				warning.Payload = Payload{Text: "已过滤疑似凭据、本机路径或源码"}
				b.publish(warning, send)
			}
			ev = projected
		}
		b.publish(ev, send)
	}
}

func (b *Bus) publish(ev AgentEvent, send func(AgentEvent)) {
	b.seq++
	ev.Seq = b.seq
	ev.Timestamp = time.Now().UTC().Format(time.RFC3339Nano)
	b.events = append(b.events, ev)
	b.bytes += ev.size()
	for len(b.events) > 1 && (len(b.events) > 10000 || b.bytes > 16<<20) {
		b.bytes -= b.events[0].size()
		b.events[0] = AgentEvent{}
		b.events = b.events[1:]
	}
	if send != nil {
		send(ev)
	}
}
func (ev AgentEvent) size() int {
	raw, _ := json.Marshal(ev)
	return len(raw)
}
func (b *Bus) Since(after int64) []AgentEvent {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := []AgentEvent{}
	for _, ev := range b.events {
		if ev.Seq > after {
			out = append(out, ev)
		}
	}
	return out
}
