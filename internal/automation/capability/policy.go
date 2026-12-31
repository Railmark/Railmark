package capability

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

type Broker struct {
	mu          sync.Mutex
	db          *sql.DB
	data, scope string
	providers   Registry
	access      map[string]localAccess
	grants      map[string]*Grant
	closeRun    func(string)
}

func Open(data, scope string, providers Registry, closeRun func(string)) (*Broker, error) {
	if scope == "" || closeRun == nil {
		return nil, Denied
	}
	db, err := openJournal(data)
	if err != nil {
		return nil, Unavailable
	}
	return &Broker{db: db, scope: scope, data: data, providers: providers, closeRun: closeRun,
		grants: map[string]*Grant{}, access: map[string]localAccess{}}, nil
}

func (m *Broker) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.clear()
	m.db.Close()
}
func (m *Broker) Clear() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.clear()
}
func (m *Broker) clear() {
	for _, g := range m.grants {
		m.revoke(g)
	}
	clear(m.access)
}
func (m *Broker) Refresh(providers Registry) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.providers = providers
	m.retireUnavailable()
}

type Choice struct {
	Capability string `json:"capability"`
	Target     string `json:"target"`
	Required   bool   `json:"required,omitempty"`
}

type Identity struct {
	SessionID     string `json:"sessionId"`
	RunID         string `json:"runId"`
	ActorID       string `json:"actorId"`
	StageID       string `json:"stageId"`
	Engine        string `json:"engine"`
	RequirementID int64  `json:"requirementId"`
}

type Plan struct {
	Identity
	Bot  []Choice `json:"bot"`
	Node []Choice `json:"node"`
}

type VisibleGrant struct {
	ID        string   `json:"id"`
	ActorID   string   `json:"actorId"`
	RunID     string   `json:"runId"`
	Targets   []string `json:"targets"`
	ExpiresAt string   `json:"expiresAt"`
	Paused    bool     `json:"paused"`
}

type Guard func(context.Context) error
type Confirm func(detail string, allowShare bool) (approved, share bool)
type Grant struct {
	broker     *Broker
	mu         sync.Mutex
	who        Identity
	ctx        context.Context
	revoke     context.CancelFunc
	permit     map[Choice]int64
	visible    VisibleGrant
	secret     string
	once       bool
	share      bool
	check      Guard
	confirm    Confirm
	generation int
	session    string
	stepCancel context.CancelFunc
	resume     chan struct{}
	refs       map[string]Observation
	captures   map[Choice]capture
}

func (m *Broker) authorizeTargets(ctx context.Context, p Plan) (map[Choice]int64, []string, error) {
	if len(p.Node) == 0 || len(p.Node) > 32 || len(p.Bot) > 64 || p.SessionID == "" || p.StageID == "" || p.Engine == "" || p.RunID == "" || p.ActorID == "" || p.RequirementID < 1 {
		return nil, nil, Denied
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	permit := map[Choice]int64{}
	labels := []string{}
	for _, n := range p.Node {
		c := Choice{Capability: n.Capability, Target: n.Target}
		if !slices.Contains(p.Bot, c) || !key.MatchString(c.Target) {
			return nil, nil, Denied
		}
		b, err := m.binding(ctx, c.Target)
		if err != nil || !b.Verified || !m.providers[b.Provider].Available || !Supports(b, c.Capability) {
			if n.Required {
				return nil, nil, NotBound
			}
			continue
		}
		permit[c] = b.Revision
		labels = append(labels, fmt.Sprintf("%s · %s · %s (%s) · %s · %s", b.Environment, b.Provider, b.Label, b.ID, c.Capability, targetDetail(b)))
	}
	for c := range permit {
		if read := ReadFor(c.Capability); read != "" && permit[Choice{Capability: read, Target: c.Target}] == 0 {
			return nil, nil, Denied
		}
	}
	sort.Strings(labels)
	return permit, labels, nil
}

// Authorize must be called from the trusted host. Membership and the active
// ledger are checked both sides of the native dialog and on each invocation.
func (m *Broker) Authorize(ctx context.Context, p Plan, check Guard, confirm Confirm) (string, error) {
	if check == nil || confirm == nil || check(ctx) != nil {
		return "", Denied
	}
	permit, labels, err := m.authorizeTargets(ctx, p)
	if err != nil || len(labels) == 0 {
		return "", err
	}
	approved, share := confirm(fmt.Sprintf("Bot %s · %s · #%d\n%s", p.ActorID, p.Engine, p.RequirementID, strings.Join(labels, "\n")), true)
	if !approved || ctx.Err() != nil || check(ctx) != nil {
		return "", Denied
	}
	return m.issue(ctx, p.Identity, permit, check, confirm, share)
}

func (m *Broker) issue(ctx context.Context, identity Identity, permit map[Choice]int64, check Guard, confirm Confirm, share bool) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	names := []string{}
	for c, rev := range permit {
		b, e := m.binding(ctx, c.Target)
		if e != nil || !b.Verified || b.Revision != rev {
			return "", Stale
		}
		if !slices.Contains(names, b.ID) {
			names = append(names, b.ID)
		}
	}
	for _, g := range m.grants {
		if g.who == identity {
			return "", Busy
		}
	}
	sort.Strings(names)
	expiry, err := m.deadline(ctx, Hash(identity))
	if err != nil {
		return "", err
	}
	lifetime, cancel := context.WithDeadline(context.Background(), expiry)
	secret := uuid.NewString()
	g := &Grant{broker: m, who: identity, permit: permit, secret: secret, check: check, confirm: confirm, share: share, session: uuid.NewString(),
		visible: VisibleGrant{ID: uuid.NewString(), ActorID: identity.ActorID, RunID: identity.RunID, Targets: names, ExpiresAt: expiry.UTC().Format(time.RFC3339Nano)},
		ctx:     lifetime, revoke: cancel, refs: map[string]Observation{}}
	m.grants[secret] = g
	context.AfterFunc(lifetime, func() { m.Cancel(secret) })
	return secret, nil
}

func (m *Broker) Take(secret string, who Identity) (*Grant, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	g := m.grants[secret]
	if g == nil || g.who != who || g.once || g.ctx.Err() != nil {
		return nil, Denied
	}
	g.once = true
	return g, nil
}

func (g *Grant) Valid(ctx context.Context) bool {
	if g.ctx.Err() != nil || g.check(ctx) != nil {
		return false
	}
	return len(g.Targets()) == len(g.permit)
}
func (m *Broker) Cancel(secret string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if g := m.grants[secret]; g != nil {
		m.revoke(g)
	}
}
func (m *Broker) revoke(g *Grant) {
	g.revoke()
	clear(g.refs)
	clear(g.captures)
	delete(m.grants, g.secret)
	if g.stepCancel != nil {
		g.stepCancel()
	}
	go m.closeRun(g.session)
}
func (m *Broker) revokeTarget(target string) {
	for _, g := range m.grants {
		if slices.Contains(g.visible.Targets, target) {
			m.revoke(g)
		}
	}
}
func (m *Broker) Control(cmd Command, confirm Confirm) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, g := range m.grants {
		if g.visible.ID != cmd.ID {
			continue
		}
		switch cmd.Action {
		case "revoke":
			m.revoke(g)
		case "pause", "takeover":
			if g.resume == nil {
				g.resume = make(chan struct{})
			}
			g.visible.Paused = true
			g.generation++
			if g.stepCancel != nil {
				g.stepCancel()
			}
			go m.closeRun(g.session)
			g.session = uuid.NewString()
			clear(g.refs)
			clear(g.captures)
		case "resume":
			if !g.visible.Paused {
				return Invalid
			}
			gen := g.generation
			m.mu.Unlock()
			ok, _ := confirm("Bot "+g.who.ActorID+" · "+strings.Join(g.visible.Targets, ", "), false)
			m.mu.Lock()
			if !ok || m.grants[g.secret] != g || g.generation != gen || !g.visible.Paused {
				return Denied
			}
			close(g.resume)
			g.resume = nil
			g.visible.Paused = false
		default:
			return Invalid
		}
		return nil
	}
	return Denied
}

func (g *Grant) Targets() map[Choice]Binding {
	m := g.broker
	m.mu.Lock()
	defer m.mu.Unlock()
	result := map[Choice]Binding{}
	for c, revision := range g.permit {
		if b, err := m.binding(g.ctx, c.Target); err == nil && b.Verified && b.Revision == revision {
			b.Secret = ""
			result[c] = b
		}
	}
	return result
}
func inputBytes(v any) json.RawMessage { b, _ := json.Marshal(v); return b }
