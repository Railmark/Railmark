package main

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"railmark/internal/automation/agent"
	cap "railmark/internal/automation/capability"
)

type capabilityTurn struct {
	agent.Files
	ctx   context.Context
	grant *cap.Grant
}

func (a *Automation) capabilityTools(ctx context.Context, req AgentRequest) (capabilityTurn, func(), error) {
	var empty capabilityTurn
	if req.CapabilityGrant == "" || !supportsLocalCapabilities(req) || ctx.Err() != nil {
		return empty, nil, changed
	}
	scope := req.SpaceKey
	if req.Mode == "local" {
		scope = "desktop:" + scope
	} else if req.Mode != "cloud" || req.GitScope == "" {
		return empty, nil, changed
	}
	git, e := a.capabilityScope(scope)
	if e != nil || git != req.GitScope {
		return empty, nil, changed
	}
	if req.Mode == "cloud" {
		bound, err := parseCloudGitScope(git)
		if err != nil || bound.teamID != req.CloudTeamID {
			return empty, nil, changed
		}
	}
	m, e := a.capabilityBroker(scope)
	if e != nil {
		return empty, nil, changed
	}
	who := cap.Identity{SessionID: req.SessionID, RunID: req.RunID, StageID: req.StageID, ActorID: req.ActorID, Engine: req.Engine, RequirementID: req.RequirementID}
	g, e := m.Take(req.CapabilityGrant, who)
	if e != nil {
		return empty, nil, changed
	}
	release := func() { m.Cancel(req.CapabilityGrant) }
	if !g.Valid(ctx) {
		release()
		return empty, nil, changed
	}
	stop := context.AfterFunc(ctx, release)
	files := capabilityFiles(g)
	if len(files.Tools) == 0 {
		stop()
		release()
		return empty, nil, changed
	}
	linked, unlink := g.Link(ctx)
	return capabilityTurn{files, linked, g}, func() { unlink(); stop(); release() }, nil
}

// Build the wire schema only from host-approved public aliases. Endpoint,
// database structure, selectors and replacement values are not model input.
func capabilityFiles(g *cap.Grant) agent.Files {
	scopes := map[string][]string{}
	help := map[string][]string{}
	for c, b := range g.Targets() {
		var cfg struct {
			Template, Parameter, View, Region string
			Values                            map[string]string
		}
		if json.Unmarshal([]byte(b.Config), &cfg) != nil {
			continue
		}
		var hint string
		switch c.Capability {
		case "db.read":
			if cfg.Template == "" {
				cfg.Template = "order-status"
			}
			if cfg.Parameter == "" {
				cfg.Parameter = "orderId"
			}
			hint = fmt.Sprintf(`{"query":%q,"params":{%q:"..."}}`, cfg.Template, cfg.Parameter)
			if strings.HasPrefix(cfg.Template, "lookup-") {
				hint += "。参数值必须是同环境同名网页视图返回的 $local: 引用。没有引用时停止，禁止猜测或改用原值。"
			}
		case "web.read":
			params := "{}"
			if strings.Contains(b.Endpoint, "{orderId}") {
				params = `{"orderId":"..."}`
			}
			hint = fmt.Sprintf(`{"view":%q,"params":%s}`, cfg.View, params)
			if strings.HasPrefix(cfg.View, "lookup-") {
				hint += "。仅将 lookupRef 作为同名查询的绑定参数，禁止跨环境或用于其他工具。"
			}
		case "desktop.observe":
			hint = fmt.Sprintf(`{"region":%q}`, cfg.Region)
		case "desktop.interact", "web.interact":
			keys := []string{}
			for k := range cfg.Values {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			hint = `{"action":"click","snapshot":"...","ref":"..."}，可选 scroll 需 direction=up/down，fill 需 valueRef 取自 ` + strings.Join(keys, ",")
		default:
			continue
		}
		scopes[c.Capability] = append(scopes[c.Capability], c.Target)
		help[c.Capability] = append(help[c.Capability], c.Target+" input "+hint)
	}
	names := map[string]string{}
	files := agent.Files{}
	for c, targets := range scopes {
		name := cap.ToolName(c)
		sort.Strings(targets)
		sort.Strings(help[c])
		names[name] = c
		schema, _ := json.Marshal(map[string]any{
			"type": "object", "additionalProperties": false,
			"required": []string{"version", "target", "capability", "input"},
			"properties": map[string]any{
				"version":    map[string]any{"type": "integer", "enum": []int{1}},
				"capability": map[string]any{"type": "string", "enum": []string{c}},
				"target":     map[string]any{"type": "string", "enum": targets},
				"input":      map[string]any{"type": "object"},
			},
		})
		files.Tools = append(files.Tools, agent.Tool{Name: name, InputSchema: schema, Description: "本次获准能力 " + c + "。参数 version=1。" + strings.Join(help[c], "。")})
	}
	sort.Slice(files.Tools, func(i, j int) bool { return files.Tools[i].Name < files.Tools[j].Name })
	files.Call = func(ctx context.Context, name string, raw json.RawMessage) (string, error) {
		id, ok := names[name]
		if !ok {
			return "", cap.Denied
		}
		return g.Call(ctx, id, raw, compareOrderStatuses)
	}
	return files
}
