package main

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/egoist/mygo"
	"railmark/internal/spaces"
)

func (d *Desk) Profiles() (string, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	choices, legacy, err := spaces.List(s.dir)
	if err != nil {
		return "", err
	}
	data, err := json.Marshal(map[string]any{"choices": choices, "legacy": legacy, "running": s.profile.Profile})
	return string(data), err
}

// One profile per desktop process. A page reload can only reattach to that
// profile. Switching to a different directory requires a clean process restart.
func (d *Desk) StartProfile(action, input string) (string, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.profile.Profile != "" {
		if action != "open" || input != s.profile.Profile {
			return "", errors.New("请完全退出 Railmark，再选择其他本地资料")
		}
		return s.encode()
	}
	var p spaces.Snapshot
	var err error
	switch action {
	case "open":
		p, err = spaces.Load(s.dir, input)
	case "recover":
		p, err = spaces.Recover(s.dir, input)
	case "create":
		if err = json.Unmarshal([]byte(input), &p); err == nil {
			p, err = spaces.Create(s.dir, p)
		}
	default:
		return "", errors.New("未知的本地资料操作")
	}
	if err != nil {
		return "", err
	}
	s.profile = p
	if err = s.selectLocked(1, p.Key(1)); err != nil {
		s.profile = spaces.Snapshot{}
		return "", err
	}
	if mygo.App.IsReady() {
		if mode, err := s.stores[1].Appearance(context.Background()); err == nil {
			mygo.Theme.SetSource(mygo.ThemeSource(mode))
		}
	}
	return s.encode()
}
func (d *Desk) SaveProfile(snapshot string) (string, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	var next spaces.Snapshot
	if err := json.Unmarshal([]byte(snapshot), &next); err != nil {
		return "", err
	}
	updated, err := spaces.Save(s.dir, s.profile, next)
	if err != nil {
		return "", err
	}
	s.profile = updated
	return s.encode()
}
func (s *localSpaces) encode() (string, error) {
	data, err := json.Marshal(s.profile)
	return string(data), err
}
