package workflow

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"railmark/internal/automation/agent"
	"railmark/lib/i18n"
)

// AgentCopy pins the exact work product returned by edit or independent verification.
type AgentCopy struct {
	DirectoryID int64  `json:"directoryId"`
	Group       string `json:"group"`
	Branch      string `json:"branch"`
	Revision    int64  `json:"revision"`
	Snapshot    string `json:"snapshot"`
	Artifact    string `json:"artifact"`
	BaseCommit  string `json:"baseCommit"`
	Digest      string `json:"digest"`
}

type AgentRequest struct {
	CapabilityGrant string `json:"capabilityGrant,omitempty"`
	StageID         string `json:"stageId,omitempty"`
	ReplayKey       string `json:"replayKey,omitempty"`
	ReplayData      string `json:"replayData,omitempty"`
	verification    bool
	awaitCommit     bool
	subtask         bool
	subtaskOwner    string
	Mode            string                `json:"mode"`
	SpaceKey        string                `json:"spaceKey"`
	SessionID       string                `json:"sessionId"`
	RunID           string                `json:"runId"`
	ActorID         string                `json:"actorId"`
	Stage           string                `json:"stage"`
	Engine          string                `json:"engine"`
	Model           string                `json:"model"`
	Thinking        string                `json:"thinking"`
	Prompt          string                `json:"prompt"`
	Targets         []WorkflowDeliveryRef `json:"targets,omitempty"`
	Copies          []AgentCopy           `json:"copies,omitempty"`
	ReviewTargets   []WorkflowTarget      `json:"reviewTargets,omitempty"`
	RequirementID   int64                 `json:"requirementId,omitempty"`
	GitScope        string                `json:"gitScope,omitempty"`
	CloudTeamID     int64                 `json:"cloudTeamId,omitempty"`
	ReadOnly        bool                  `json:"readOnly,omitempty"`
	CodeMode        bool                  `json:"codeMode,omitempty"`
	LookupOnly      bool                  `json:"lookupOnly,omitempty"`
	LocalLimit      int                   `json:"localLimit,omitempty"`
}

type agentSession struct {
	turn      agentTurn
	bus       agent.Bus
	cancel    context.CancelFunc
	runID     string
	actorID   string
	engine    string
	completed bool
	commands  chan agent.Control
	done      <-chan struct{}
	branches  map[string]*agentBranch
}

type agentRegistry struct {
	mu       sync.Mutex
	sessions map[string]*agentSession
}

func (r *agentRegistry) get(spaceKey, sessionID string) *agentSession {
	if r.sessions == nil {
		r.sessions = make(map[string]*agentSession)
	}
	key := spaceKey + "\x00" + sessionID
	if r.sessions[key] == nil {
		r.sessions[key] = &agentSession{}
	}
	return r.sessions[key]
}

func (a *Automation) ProjectAgentText(text string) string {
	return agent.ProjectText(text)
}

func (a *Automation) ProjectAgentJSON(text string) (string, error) {
	return i18n.Result(agent.ProjectJSON(text))
}

func (a *Automation) AgentEvents(spaceKey, sessionID string, afterSeq int64) []agent.AgentEvent {
	a.agents.mu.Lock()
	session := a.agents.sessions[spaceKey+"\x00"+sessionID]
	a.agents.mu.Unlock()
	if session == nil {
		return []agent.AgentEvent{}
	}
	return session.bus.Since(afterSeq)
}

func (a *Automation) AgentControl(spaceKey, sessionID, runID, action, text string) error {
	a.agents.mu.Lock()
	s := a.agents.sessions[spaceKey+"\x00"+sessionID]
	if s != nil && action == "abort" && s.branches[runID] != nil {
		for _, branch := range s.branches {
			if branch.cancel != nil {
				branch.cancel()
			}
		}
		a.agents.mu.Unlock()
		return nil
	}
	if s == nil || s.runID != runID || s.cancel == nil {
		a.agents.mu.Unlock()
		return i18n.Display(i18n.New("当前轮次已结束"))
	}
	if action == "abort" {
		s.cancel()
		a.agents.mu.Unlock()
		return nil
	}
	if s.commands == nil {
		a.agents.mu.Unlock()
		return i18n.Display(i18n.New("当前阶段暂不接收 Pi 指令，请等待 Pi 开始回复"))
	}
	if (action != "steer" && action != "follow_up") || strings.TrimSpace(text) == "" || len(text) > 128<<10 {
		a.agents.mu.Unlock()
		return i18n.Display(i18n.New("无效的 Pi 指令"))
	}
	reply := make(chan error, 1)
	done := s.done
	select {
	case s.commands <- agent.Control{Action: action, Text: text, Reply: reply}:
		a.agents.mu.Unlock()
	default:
		a.agents.mu.Unlock()
		return i18n.Display(i18n.New("Pi 正在处理上一条指令"))
	}
	// The round can end while a command is queued. Only report success after Pi acknowledges it.
	select {
	case err := <-reply:
		return i18n.Display(err)
	case <-done:
		select {
		case err := <-reply:
			return i18n.Display(err)
		default:
			return i18n.Display(i18n.New("当前轮次已结束"))
		}
	}
}

func (a *Automation) RunAgent(ctx context.Context, req AgentRequest, events *mygo.Channel[agent.AgentEvent]) (string, error) {
	if req.SessionID == "" || req.RunID == "" || req.ActorID == "" || req.SpaceKey == "" || req.Prompt == "" || len(req.Prompt) > 1<<20 {
		return "", i18n.Display(i18n.New("协作执行参数无效"))
	}
	ctx, stop, err := a.agentScope(context.WithoutCancel(ctx), req)
	if err != nil {
		return "", i18n.Display(err)
	}
	defer stop()
	if req.ReadOnly || req.LookupOnly {
		if req.CapabilityGrant != "" {
			return "", changed
		}
		return i18n.Result(a.readOnlyAgent(ctx, req, events))
	}
	req.awaitCommit = true
	return i18n.Result(a.agentRound(ctx, req, events, func(ctx context.Context) (string, error) {
		text, err := a.executeAgent(ctx, req)
		if err != nil {
			return "", err
		}
		return structuredReply(text)
	}))
}

func (a *Automation) agentRound(ctx context.Context, req AgentRequest, events *mygo.Channel[agent.AgentEvent], run func(context.Context) (string, error)) (string, error) {
	a.agents.mu.Lock()
	s := a.agents.get(req.SpaceKey, req.SessionID)
	if s.cancel != nil || s.branchActive() {
		a.agents.mu.Unlock()
		return "", i18n.New("当前协作已有执行中的轮次")
	}
	first := s.runID != req.RunID || s.turn.started.IsZero()
	owner := req.ActorID
	if req.subtask && req.subtaskOwner != "" {
		owner = req.subtaskOwner
	}
	if !first && (s.turn.closed || s.turn.ready || s.actorID != owner) {
		a.agents.mu.Unlock()
		return "", i18n.New("当前轮次已结束")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Minute)
	if first {
		if !s.turn.started.IsZero() && !s.turn.closed {
			old := agent.AgentEvent{SessionID: req.SessionID, RunID: s.runID, ActorID: s.actorID, Engine: s.engine}
			s.finish(s.bus.Emitter(old, nil), "run.canceled", "上轮执行未确认")
		}
		s.turn = agentTurn{started: time.Now(), stage: req.Stage}
	}
	s.runID, s.cancel = req.RunID, cancel
	s.actorID, s.engine = owner, req.Engine
	s.completed = false
	a.agents.mu.Unlock()
	defer func() {
		cancel()
		a.agents.mu.Lock()
		s.cancel, s.commands, s.done = nil, nil, nil
		a.agents.mu.Unlock()
	}()
	base := agent.AgentEvent{SessionID: req.SessionID, RunID: req.RunID, ActorID: req.ActorID, Engine: req.Engine, Payload: agent.Payload{StageID: req.StageID}}
	emit := s.bus.Emitter(base, func(ev agent.AgentEvent) {
		if events != nil && events.Send(ev) != nil {
			events = nil
		}
	})
	if req.subtask {
		emit = s.turn.stepEmitter(req.RunID, emit)
	}
	ctx = agent.WithEmitter(ctx, emit)
	if req.Engine == "pi" && !req.verification {
		ctx = agent.WithControl(ctx, a.piControl(s, emit))
	}
	if first {
		emit("run.started", agent.Payload{Stage: req.Stage, StageID: req.StageID})
	}
	if req.subtask {
		emit("tool.start", agent.Payload{ToolName: req.Stage})
	}
	release, err := a.enterWorkflowLimit(ctx, req.LocalLimit)
	var result string
	if err == nil {
		defer release()
		if req.StageID != "" && !req.verification {
			emit("model.invoked", agent.Payload{StageID: req.StageID, Stage: req.Stage})
		}
		result, err = run(ctx)
	}
	return a.completeAgentStep(ctx, s, req, emit, result, err)
}

// A blocked verifier may publish its report and gate, but no other artifact.
// The caller cannot select event visibility, timestamps, sequence or runner.
func (a *Automation) PublishAgentMilestone(ev agent.AgentEvent) error {
	invalid := i18n.Display(i18n.New("无效的协作里程碑"))
	p := ev.Payload
	switch ev.Type {
	case "doc.published":
		if p.DocID == "" || p.Version <= 0 || p.Markdown == "" || (p.DocKind != "requirement" && p.DocKind != "plan" && p.DocKind != "report") {
			return invalid
		}
	case "gate.locked", "gate.unlocked":
		if p.GateID == "" {
			return invalid
		}
	default:
		return invalid
	}
	if ev.SessionID == "" || ev.RunID == "" || ev.ActorID == "" {
		return invalid
	}
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	var session *agentSession
	for key, s := range a.agents.sessions {
		if !strings.HasSuffix(key, "\x00"+ev.SessionID) || s.runID != ev.RunID || s.actorID != ev.ActorID {
			continue
		}
		if session != nil || s.cancel != nil || !s.turn.closed ||
			(!s.completed && (!s.turn.blocked || (ev.Type == "doc.published" && p.DocKind != "report"))) {
			return invalid
		}
		session = s
	}
	if session == nil {
		return invalid
	}
	base := agent.AgentEvent{SessionID: ev.SessionID, RunID: session.runID, ActorID: session.actorID, Engine: session.engine}
	session.bus.Emitter(base, nil)(ev.Type, p)
	return nil
}
