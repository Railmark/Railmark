package capabilities

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"

	"github.com/egoist/mygo"

	cap "railmark/internal/automation/capability"
	"railmark/internal/automation/capability/contract"
	"railmark/internal/automation/capability/database"
	"railmark/internal/automation/capability/drivers"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
	"railmark/lib/i18n"
)

type Host struct {
	desk     *desktop.Desk
	git      *git.Guard
	mu       sync.Mutex
	current  *cap.Broker
	scope    string
	lifetime context.Context
	cleanup  func()
}

func New(d *desktop.Desk, guard *git.Guard) Host { return Host{desk: d, git: guard} }

func (h *Host) Close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != nil {
		h.closeLocked()
	}
}

func (h *Host) closeLocked() {
	h.cleanup()
	h.current.Close()
	h.current = nil
}

func capabilityProviders() cap.Registry {
	out := cap.Registry{}
	for _, id := range []string{"sqlite", "mysql", "postgres"} {
		out[id] = cap.Adapter{Provider: database.New(id), Capabilities: []string{"db.read"}, Available: true}
	}
	for _, id := range []string{"ego", "playwright", "cua-driver"} {
		modes := []string{"web.read", "web.interact"}
		if id == "cua-driver" {
			modes = []string{"desktop.observe", "desktop.interact"}
		}
		out[id] = cap.Adapter{Provider: drivers.New(id), Capabilities: modes, Available: drivers.Available(id)}
	}
	return out
}

func (h *Host) Scope(scope string) (string, error) {
	if h.desk == nil || scope == "" {
		return "", desktop.ErrChanged
	}
	current := h.desk.Spaces.Active()
	if current.Store == nil || current.Team < 1 || current.Profile == "" || current.Key == "" {
		return "", desktop.ErrChanged
	}
	cloudMode, git := h.git.Scope()
	if strings.HasPrefix(scope, "desktop:") {
		if cloudMode || "desktop:"+current.Key != scope {
			return "", desktop.ErrChanged
		}
		return "", nil
	}
	if !cloudMode || current.Team != 1 {
		return "", desktop.ErrChanged
	}
	parsed, e := cloud.ParseGitScope(git)
	var parts []json.RawMessage
	var currentScope string
	if e != nil || json.Unmarshal([]byte(git), &parts) != nil || json.Unmarshal(parts[1], &currentScope) != nil || currentScope != scope {
		return "", desktop.ErrChanged
	}
	if _, ok := h.desk.Spaces.Cloud.Snapshot(git, parsed.TeamID); !ok {
		return "", desktop.ErrChanged
	}
	return git, nil
}

func (h *Host) Broker(scope string) (*cap.Broker, error) {
	git, e := h.Scope(scope)
	if e != nil {
		return nil, e
	}
	data, e := desktop.TrustedDataDir(h.desk)
	if e != nil {
		return nil, e
	}
	key := cap.Hash(h.desk.Spaces.Active().Profile, scope)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != nil {
		if h.scope == key && h.lifetime.Err() == nil {
			return h.current, nil
		}
		h.closeLocked()
	}
	lifetime, stop := h.desk.Spaces.Watch(context.Background())
	if git != "" {
		var end func()
		lifetime, end, e = h.git.WatchScope(lifetime, git)
		if e != nil {
			stop()
			return nil, e
		}
		clear := stop
		stop = func() { end(); clear() }
	}
	if active, err := h.Scope(scope); err != nil || active != git {
		stop()
		return nil, desktop.ErrChanged
	}
	broker, e := cap.Open(data, key, capabilityProviders(), drivers.Close)
	if e != nil {
		stop()
		return nil, e
	}
	h.current, h.scope, h.lifetime, h.cleanup = broker, key, lifetime, stop
	context.AfterFunc(lifetime, broker.Clear)
	return broker, nil
}

func capabilityFailure(e error) error {
	if e == nil {
		return nil
	}
	var code contract.Error
	if !errors.As(e, &code) {
		return i18n.Display(desktop.ErrChanged)
	}
	return i18n.Display(i18n.Errorf("本机能力请求未完成（%s）", string(code)))
}

func capabilityApproval(details string, share bool) (bool, bool) {
	if !mygo.App.IsReady() {
		return false, false
	}
	title := desktop.Text("Railmark · 本机能力", "Railmark · Device capabilities")
	prompt := desktop.Text("确认本次操作及目标？交互可能更改测试数据。", "Allow this action? Interaction may change test data.")
	checkbox := ""
	if share {
		prompt = desktop.Text("允许此节点访问下列目标？最多 3 分钟、20 次。仅向模型返回执行状态、控件引用和同单比对结论，交互需再次确认。", "Allow these targets for up to 3 minutes and 20 calls? Only execution status, control references and same-order comparison results go to the model. Input requires another confirmation.")
		checkbox = desktop.Text("允许向模型发送读取的状态字段（可能进入协作回复）", "Allow status values in model input and collaboration replies")
	}
	result, e := mygo.Dialog.Message(mygo.MessageOptions{Title: title, Type: mygo.MessageQuestion, Message: prompt, Detail: details, CheckboxLabel: checkbox,
		Buttons: []string{desktop.Text("拒绝", "Deny"), desktop.Text("允许本次", "Allow once")}, DefaultButton: 0, CancelButton: 0})
	return e == nil && result.Button == 1, result.CheckboxChecked
}

func (h *Host) CapabilityCenter(ctx context.Context, scope, request string) (string, error) {
	var cmd cap.Command
	if cap.Decode([]byte(request), &cmd) != nil {
		return "", capabilityFailure(cap.Invalid)
	}
	m, e := h.Broker(scope)
	if e != nil {
		return "", capabilityFailure(e)
	}
	switch cmd.Action {
	case "list":
		m.Refresh(capabilityProviders())
	case "bind", "rename", "verify", "unbind":
		e = m.Update(ctx, cmd)
	case "revoke", "pause", "takeover", "resume":
		e = m.Control(cmd, capabilityApproval)
	default:
		e = cap.Invalid
	}
	if e != nil {
		return "", capabilityFailure(e)
	}
	state, e := m.Snapshot(ctx)
	if e != nil {
		return "", capabilityFailure(e)
	}
	if _, e = h.Scope(scope); e != nil {
		return "", capabilityFailure(e)
	}
	data, e := json.Marshal(state)
	return string(data), e
}

func (h *Host) AuthorizeCapabilities(ctx context.Context, scope, request string) (string, error) {
	var p cap.Plan
	if cap.Decode([]byte(request), &p) != nil {
		return "", capabilityFailure(cap.Invalid)
	}
	m, err := h.Broker(scope)
	if err != nil {
		return "", capabilityFailure(err)
	}
	check := func(c context.Context) error { return h.CheckPlan(c, scope, p) }
	id, e := m.Authorize(ctx, p, check, capabilityApproval)
	return id, capabilityFailure(e)
}

func (h *Host) CancelCapabilityGrant(token string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != nil {
		h.current.Cancel(token)
	}
	return nil
}

func (h *Host) compareCapability(ctx context.Context, scope string, web string, webRevision int64, db string, dbRevision int64, orderID string) (contract.Observation, contract.Observation, error) {
	m, e := h.Broker(scope)
	if e != nil {
		return contract.Observation{}, contract.Observation{}, capabilityFailure(e)
	}
	check := func(c context.Context) error {
		if _, e := h.Scope(scope); e != nil {
			return e
		}
		return c.Err()
	}
	w, d, e := m.Compare(ctx, web, webRevision, db, dbRevision, orderID, check)
	return w, d, capabilityFailure(e)
}
