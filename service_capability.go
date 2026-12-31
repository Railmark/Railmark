package main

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
	"railmark/lib/i18n"
)

type capabilityHost struct {
	mu       sync.Mutex
	current  *cap.Broker
	scope    string
	lifetime context.Context
	cleanup  func()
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

func (a *Automation) capabilityScope(scope string) (string, error) {
	if a.desk == nil || scope == "" {
		return "", changed
	}
	s := &a.desk.spaces
	s.mu.Lock()
	profile, active, ok := s.profile, s.active, s.stores[s.active] != nil
	s.mu.Unlock()
	if !ok || active < 1 || profile.Profile == "" || profile.Key(active) == "" {
		return "", changed
	}
	s.git.mu.Lock()
	cloud, git := s.git.cloud, s.git.scope
	s.git.mu.Unlock()
	if strings.HasPrefix(scope, "desktop:") {
		if cloud || "desktop:"+profile.Key(active) != scope {
			return "", changed
		}
		return "", nil
	}
	if !cloud || active != 1 {
		return "", changed
	}
	parsed, e := parseCloudGitScope(git)
	var parts []json.RawMessage
	var current string
	if e != nil || json.Unmarshal([]byte(git), &parts) != nil || json.Unmarshal(parts[1], &current) != nil || current != scope {
		return "", changed
	}
	if _, ok := s.cloudAuth.snapshot(git, parsed.teamID); !ok {
		return "", changed
	}
	return git, nil
}

func (a *Automation) capabilityBroker(scope string) (*cap.Broker, error) {
	git, e := a.capabilityScope(scope)
	if e != nil {
		return nil, e
	}
	data, e := a.trustedDataDir()
	if e != nil {
		return nil, e
	}
	s := &a.desk.spaces
	s.mu.Lock()
	key := cap.Hash(s.profile.Profile, scope)
	s.mu.Unlock()
	h := &a.capabilities
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != nil {
		if h.scope == key && h.lifetime.Err() == nil {
			return h.current, nil
		}
		h.cleanup()
		h.current.Close()
		h.current = nil
	}
	lifetime, stop := registerSpaceCancel(context.Background(), s)
	if git != "" {
		var end func()
		lifetime, end, e = s.git.registerCloudScopeCancel(lifetime, git)
		if e != nil {
			stop()
			return nil, e
		}
		clear := stop
		stop = func() { end(); clear() }
	}
	if active, err := a.capabilityScope(scope); err != nil || active != git {
		stop()
		return nil, changed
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
		return i18n.Display(changed)
	}
	return i18n.Display(i18n.Errorf("本机能力请求未完成（%s）", string(code)))
}

func capabilityApproval(details string, share bool) (bool, bool) {
	if !mygo.App.IsReady() {
		return false, false
	}
	title := desktopText("Railmark · 本机能力", "Railmark · Device capabilities")
	prompt := desktopText("确认本次操作及目标？交互可能更改测试数据。", "Allow this action? Interaction may change test data.")
	checkbox := ""
	if share {
		prompt = desktopText("允许此节点访问下列目标？最多 3 分钟、20 次。仅向模型返回执行状态、控件引用和同单比对结论，交互需再次确认。", "Allow these targets for up to 3 minutes and 20 calls? Only execution status, control references and same-order comparison results go to the model. Input requires another confirmation.")
		checkbox = desktopText("允许向模型发送读取的状态字段（可能进入协作回复）", "Allow status values in model input and collaboration replies")
	}
	result, e := mygo.Dialog.Message(mygo.MessageOptions{Title: title, Type: mygo.MessageQuestion, Message: prompt, Detail: details, CheckboxLabel: checkbox,
		Buttons: []string{desktopText("拒绝", "Deny"), desktopText("允许本次", "Allow once")}, DefaultButton: 0, CancelButton: 0})
	return e == nil && result.Button == 1, result.CheckboxChecked
}

// CapabilityCenter provides a display-only snapshot and explicit device-bound
// configuration commands. There is deliberately no arbitrary execution action.
func (a *Automation) CapabilityCenter(ctx context.Context, scope, request string) (string, error) {
	var cmd cap.Command
	if cap.Decode([]byte(request), &cmd) != nil {
		return "", capabilityFailure(cap.Invalid)
	}
	m, e := a.capabilityBroker(scope)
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
	if _, e = a.capabilityScope(scope); e != nil {
		return "", capabilityFailure(e)
	}
	data, e := json.Marshal(state)
	return string(data), e
}

func (a *Automation) AuthorizeCapabilities(ctx context.Context, scope, request string) (string, error) {
	var p cap.Plan
	if cap.Decode([]byte(request), &p) != nil {
		return "", capabilityFailure(cap.Invalid)
	}
	m, err := a.capabilityBroker(scope)
	if err != nil {
		return "", capabilityFailure(err)
	}
	check := func(c context.Context) error { return a.checkCapabilityPlan(c, scope, p) }
	id, e := m.Authorize(ctx, p, check, capabilityApproval)
	return id, capabilityFailure(e)
}

func (a *Automation) CancelCapabilityGrant(token string) error {
	h := &a.capabilities
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != nil {
		h.current.Cancel(token)
	}
	return nil
}

func (a *Automation) compareCapability(ctx context.Context, scope string, web string, webRevision int64, db string, dbRevision int64, orderID string) (contract.Observation, contract.Observation, error) {
	m, e := a.capabilityBroker(scope)
	if e != nil {
		return contract.Observation{}, contract.Observation{}, capabilityFailure(e)
	}
	check := func(c context.Context) error {
		if _, e := a.capabilityScope(scope); e != nil {
			return e
		}
		return c.Err()
	}
	w, d, e := m.Compare(ctx, web, webRevision, db, dbRevision, orderID, check)
	return w, d, capabilityFailure(e)
}
