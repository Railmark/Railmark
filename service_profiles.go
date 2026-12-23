package main

import (
	"context"
	"encoding/json"
	"log"

	"github.com/egoist/mygo"
	"railmark/internal/spaces"
	"railmark/lib/i18n"
)

func (d *Desk) Profiles() (string, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	choices, legacy, err := spaces.List(s.dir)
	if err != nil {
		if s.profile.Profile == "" && spaces.HasDamage(s.dir) {
			return `{"damaged":true,"choices":[]}`, nil
		}
		return "", i18n.Display(err)
	}
	data, err := json.Marshal(map[string]any{"choices": choices, "legacy": legacy, "running": s.profile.Profile})
	return string(data), i18n.Display(err)
}

// One profile per desktop process. A page reload can only reattach to that
// profile. Switching to a different directory requires a clean process restart.
func (d *Desk) StartProfile(action, input string) (string, error) {
	s := &d.spaces
	s.mu.Lock()
	data, err := s.start(action, input)
	var mode, iconMode string
	if err == nil {
		var prefErr error
		mode, prefErr = s.stores[1].Appearance(context.Background())
		if prefErr != nil {
			log.Printf("读取外观设置：%v", prefErr)
		}
		iconMode, prefErr = s.stores[1].AppIcon(context.Background())
		if prefErr != nil {
			log.Printf("读取应用图标设置：%v", prefErr)
		}
	}
	s.mu.Unlock()
	// Theme.SetSource waits for the main thread, which also serves the tray.
	if mode != "" && mygo.App.IsReady() {
		mygo.Theme.SetSource(mygo.ThemeSource(mode))
	}
	if err == nil {
		d.applySavedAppIcon(iconMode)
	}
	return data, i18n.Display(err)
}
func (s *localSpaces) start(action, input string) (string, error) {
	if s.profile.Profile != "" {
		if action != "open" || input != s.profile.Profile {
			return "", i18n.New("请完全退出 Railmark，再选择其他本地资料")
		}
		return s.encode()
	}
	var p spaces.Snapshot
	var err error
	switch action {
	case "repair":
		p, err = spaces.Repair(s.dir, input)
	case "open":
		p, err = spaces.Load(s.dir, input)
	case "recover":
		p, err = spaces.Recover(s.dir, input)
	case "create":
		if err = json.Unmarshal([]byte(input), &p); err == nil {
			p, err = spaces.Create(s.dir, p)
		}
	default:
		return "", i18n.New("未知的本地资料操作")
	}
	if err != nil {
		return "", err
	}
	s.profile = p
	if err = s.selectLocked(1, p.Key(1)); err != nil {
		s.profile = spaces.Snapshot{}
		return "", err
	}
	return s.encode()
}
func (d *Desk) SaveProfile(snapshot string) (string, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	var next spaces.Snapshot
	if err := json.Unmarshal([]byte(snapshot), &next); err != nil {
		return "", i18n.Display(err)
	}
	updated, err := spaces.Save(s.dir, s.profile, next)
	if err != nil {
		return "", i18n.Display(err)
	}
	s.stopCode()
	s.profile = updated
	return i18n.Result(s.encode())
}
func (s *localSpaces) encode() (string, error) {
	data, err := json.Marshal(s.profile)
	return string(data), err
}

func (d *Desk) PreserveDamagedCatalog() error {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.profile.Profile != "" || s.dir == "" {
		return i18n.Display(i18n.New("请完全退出后重新检查本地资料"))
	}
	return i18n.Display(spaces.PreserveDamaged(s.dir))
}
