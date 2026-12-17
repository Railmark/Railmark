package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"sync"

	"railmark/internal/railmark"
)

type localSpaces struct {
	mu     sync.Mutex
	dir    string
	stores map[int64]*railmark.Store
	active int64
}

func (s *localSpaces) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, db := range s.stores {
		if err := db.Close(); err != nil {
			log.Printf("关闭本地数据库：%v", err)
		}
	}
	s.stores = nil
	s.active = 0
}

func (d *Desk) current() *railmark.Store {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stores[s.active]
}

func (d *Desk) SelectSpace(id int64) error {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if id < 1 {
		return errors.New("无效的本地空间")
	}
	if s.stores == nil {
		s.stores = map[int64]*railmark.Store{}
	}
	if s.stores[id] == nil {
		name := "railmark.sqlite3"
		if id != 1 {
			name = fmt.Sprintf("railmark-team-%d.sqlite3", id)
		}
		store, err := railmark.Open(filepath.Join(s.dir, name))
		if err != nil {
			return err
		}
		s.stores[id] = store
	}
	s.active = id
	return nil
}

func (d *Desk) space(id int64) (*railmark.Store, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if id != s.active || s.stores[id] == nil {
		return nil, errors.New("本地空间已切换")
	}
	return s.stores[id], nil
}

func (d *Desk) ReadPlanning(ctx context.Context, teamID int64, roster string) (string, error) {
	store, err := d.space(teamID)
	if err != nil {
		return "", err
	}
	return store.ReadPlanning(ctx, roster)
}
func (d *Desk) CommitPlanning(ctx context.Context, teamID int64, body string) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.CommitPlanning(ctx, body)
}

func (d *Desk) Discussion(ctx context.Context, teamID, requirementID int64, message string) (string, error) {
	store, err := d.space(teamID)
	if err != nil {
		return "", err
	}
	return store.Discussion(ctx, requirementID, message)
}
