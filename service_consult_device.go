package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/google/uuid"
	"railmark/internal/automation/agent"
	"railmark/internal/automation/consult"
	"railmark/internal/automation/direct"
	"railmark/lib/i18n"
)

type consultBinding struct {
	TeamID                       int64
	GitScope, Mode, Name, Action string
	Credentials                  consult.Credentials
}

type consultDevice struct {
	ID, Name, Secret string
	Credentials      consult.Credentials
	Pending          bool `json:",omitempty"`
}

type consultStatus struct {
	NodeID    string   `json:"nodeId"`
	Name      string   `json:"name"`
	Engines   []string `json:"engines"`
	Processed bool     `json:"processed"`
}

var pairingLock sync.Mutex
var invalidDevice = i18n.New("电脑授权无效，请重新配对")

func (a *Automation) devicePath(scope string, team int64, mode string) (string, error) {
	who, err := parseCloudGitScope(scope)
	if err != nil || who.teamID != team || (mode != "team" && mode != "personal") || a.desk == nil {
		return "", changed
	}
	sess, ok := a.cloudAuthState().snapshot(scope, team)
	if !ok || !strings.EqualFold(sess.endpoint, who.origin) {
		return "", changed
	}
	a.desk.spaces.mu.Lock()
	dir := a.desk.spaces.dir
	a.desk.spaces.mu.Unlock()
	if !filepath.IsAbs(dir) {
		return "", changed
	}
	// Epoch is deliberately excluded: a validated new session of the same
	// account and native profile may resume serving *new* questions.
	identity, _ := json.Marshal([]any{who.profile, who.origin, who.userID, team, mode})
	return filepath.Join(dir, "execution-nodes", fmt.Sprintf("%x.json", sha256.Sum256(identity))), nil
}

func readConsultDevice(path, mode string) (consultDevice, error) {
	var d consultDevice
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return d, nil
	}
	if err != nil {
		return consultDevice{}, i18n.New("无法读取本地电脑授权")
	}
	if json.Unmarshal(data, &d) != nil || uuid.Validate(d.ID) != nil || len(d.Secret) != 64 ||
		(mode == "team" && !d.Pending && d.Credentials.Validate() != nil) ||
		((mode == "personal" || d.Pending) && d.Credentials != nil) {
		return consultDevice{}, invalidDevice
	}
	if _, err := hex.DecodeString(d.Secret); err != nil || d.Secret != strings.ToLower(d.Secret) {
		return consultDevice{}, invalidDevice
	}
	return d, nil
}

func (a *Automation) pairedDevice(scope string, team int64, mode string) (consultDevice, error) {
	path, err := a.devicePath(scope, team, mode)
	if err != nil {
		return consultDevice{}, err
	}
	d, err := readConsultDevice(path, mode)
	if err != nil {
		return consultDevice{}, err
	}
	if d.ID == "" || d.Pending {
		return consultDevice{}, i18n.New("请先配对当前电脑")
	}
	return d, nil
}

// ConsultNode accepts no command, engine, model or prompt. A desktop pulse
// can only execute work independently claimed from the pinned deployment.
func (a *Automation) ConsultNode(ctx context.Context, raw string) (string, error) {
	var req consultBinding
	if len(raw) > 32768 || json.Unmarshal([]byte(raw), &req) != nil || a.desk == nil {
		return "", i18n.Display(changed)
	}
	ctx, stop, err := a.desk.spaces.git.registerCloudScopeCancel(ctx, req.GitScope)
	if err != nil {
		return "", i18n.Display(err)
	}
	defer stop()
	status, err := a.nodeAction(ctx, req)
	if err != nil {
		return "", i18n.Display(err)
	}
	data, err := json.Marshal(status)
	return string(data), err
}

func (a *Automation) nodeAction(ctx context.Context, req consultBinding) (consultStatus, error) {
	return a.nodeWithRPC(ctx, req, func(op string, p map[string]any, out any) error {
		return a.dispatchRPC(ctx, req.GitScope, req.TeamID, "", op, p, out)
	})
}

func (a *Automation) nodeWithRPC(ctx context.Context, req consultBinding,
	rpc func(string, map[string]any, any) error) (consultStatus, error) {
	var status consultStatus
	if req.Action == "pair" || req.Action == "forget" {
		pairingLock.Lock()
		defer pairingLock.Unlock()
	}
	path, err := a.devicePath(req.GitScope, req.TeamID, req.Mode)
	if err != nil {
		return status, err
	}
	d, err := readConsultDevice(path, req.Mode)
	if err != nil && err != invalidDevice {
		return status, err
	}
	if (err != nil || d.Pending) && req.Action != "pair" && req.Action != "forget" {
		if req.Action == "status" {
			return consultStatus{Engines: []string{}}, nil
		}
		return status, invalidDevice
	}
	err = nil
	if d.ID != "" && (req.Action == "pair" || req.Action == "forget" && d.Pending) {
		// Distinguish a lost acknowledgment from a revoked grant. A probe
		// never registers a node or refreshes its heartbeat.
		var result string
		probe := map[string]any{"id": d.ID, "secret": d.Secret, "mode": req.Mode, "probe": true, "engines": []string{}}
		if err := rpc("pair", probe, &result); err != nil {
			return status, err
		}
		switch result {
		case "active":
			if !d.Pending {
				return status, i18n.New("当前电脑已配对，请先解除绑定")
			}
		case "missing":
			if !d.Pending || req.Action == "forget" {
				d = consultDevice{}
			}
		case "retired":
			d = consultDevice{}
		default:
			return status, changed
		}
	}
	if req.Action == "forget" {
		if d.ID != "" {
			var revoked bool
			if err := rpc("revoke", map[string]any{"id": d.ID}, &revoked); err != nil {
				return status, err
			}
			if !revoked {
				return status, changed
			}
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return status, i18n.New("无法移除本地电脑授权")
		}
		return consultStatus{Engines: []string{}}, nil
	}
	if req.Action == "pair" {
		req.Name = strings.TrimSpace(req.Name)
		if req.Name == "" || utf8.RuneCountInString(req.Name) > 96 {
			return status, i18n.New("请填写电脑名称")
		}
		if req.Mode == "team" {
			if err := req.Credentials.Validate(); err != nil {
				return status, err
			}
		} else if req.Credentials != nil {
			return status, changed
		}
		if d.ID == "" {
			secret := make([]byte, 32)
			if _, err := rand.Read(secret); err != nil {
				return status, err
			}
			d = consultDevice{ID: uuid.NewString(), Secret: hex.EncodeToString(secret), Pending: true}
		}
		// Persist the retry identity before the first request. Model keys
		// are saved only on success and only from this explicit form.
		d.Name = req.Name
		pending, _ := json.Marshal(d)
		if err := direct.WritePrivate(path, pending); err != nil {
			return status, err
		}
		d.Credentials = req.Credentials
	}
	env := a.consultEnvironment(d)
	status = consultStatus{NodeID: d.ID, Name: d.Name, Engines: env.Engines()}
	if req.Mode == "team" && d.ID == "" {
		status.Engines = []string{}
	}
	switch req.Action {
	case "status":
	case "pair":
		body := map[string]any{"id": d.ID, "secret": d.Secret, "name": d.Name, "mode": req.Mode,
			"engines": status.Engines, "kind": "computer", "protocol": 1, "pending": true}
		var paired bool
		if err := rpc("pair", body, &paired); err != nil {
			return consultStatus{}, err
		}
		if !paired {
			return consultStatus{}, changed
		}
		d.Pending = false
		data, _ := json.Marshal(d)
		if err := direct.WritePrivate(path, data); err != nil {
			return consultStatus{}, err
		}
		// Publish readiness only after the file is durable. This never
		// claims a job. A lost heartbeat is repaired by the usual pulse.
		var empty json.RawMessage
		_ = rpc("claim", map[string]any{"id": d.ID, "secret": d.Secret,
			"engines": status.Engines, "heartbeat": true}, &empty)
	case "pulse":
		if d.ID != "" {
			status.Processed, err = a.pulseConsult(ctx, req, d, env, status.Engines)
		}
	default:
		err = changed
	}
	return status, err
}

func (a *Automation) consultEnvironment(d consultDevice) consult.Environment {
	a.desk.spaces.mu.Lock()
	defer a.desk.spaces.mu.Unlock()
	return consult.Environment{Team: d.Credentials, DirectPath: filepath.Join(a.desk.spaces.dir, "ai-providers.json")}
}

func (a *Automation) runTeamEngine(ctx context.Context, req AgentRequest, files agent.Files) (string, error) {
	d, err := a.pairedDevice(req.GitScope, req.CloudTeamID, "team")
	if err != nil {
		return "", err
	}
	engine := consult.Engine{ID: strings.TrimPrefix(req.Engine, "api:"), Model: req.Model, Thinking: req.Thinking}
	system := req.systemPrompt()
	if req.subtask {
		system = "在独立副本中按签署范围修改。只调用受控文件工具，完成后用中文说明改动和未核对项。"
	}
	return a.consultEnvironment(d).Run(ctx, engine, system, req.Prompt, files, req.ReadOnly)
}
