package desktop

import (
	"context"
	"log"
	"sync"

	"railmark/internal/desktop/cloud"
	"railmark/internal/railmark"
	"railmark/internal/spaces"
	"railmark/lib/i18n"
)

// Spaces owns the per-profile stores and cancellation state shared by all bridges.
// Its methods are separate from Desk so MyGo only publishes renderer operations.
type Spaces struct {
	mu         sync.Mutex
	dir        string
	stores     map[int64]*railmark.Store
	active     int64
	profile    spaces.Snapshot
	cancelCode map[*context.CancelFunc]bool
	Cloud      cloud.State
	Jobs       JobRegistry
}

func (s *Spaces) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stopCode()
	for _, db := range s.stores {
		if err := db.Close(); err != nil {
			log.Printf("关闭本地数据库：%v", err)
		}
	}
	s.stores = nil
	s.active = 0
	s.profile = spaces.Snapshot{}
}

func (s *Spaces) Current() *railmark.Store {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stores[s.active]
}

func (d *Desk) SelectSpace(id int64, key string) error {
	s := &d.Spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	return i18n.Display(s.selectLocked(id, key))
}
func (s *Spaces) selectLocked(id int64, key string) error {
	if key == "" || s.profile.Key(id) != key {
		return i18n.New("工作区身份不匹配，已阻止切换")
	}
	if s.stores == nil {
		s.stores = map[int64]*railmark.Store{}
	}
	if s.stores[id] == nil {
		store, err := spaces.Open(s.dir, s.profile, id, key)
		if err != nil {
			return err
		}
		s.stores[id] = store
	}
	if s.active != id {
		s.stopCode()
	}
	s.active = id
	return nil
}

func (s *Spaces) Space(id int64) (*railmark.Store, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id != s.active || s.stores[id] == nil {
		return nil, i18n.New("本地空间已切换")
	}
	return s.stores[id], nil
}

func (d *Desk) ReadPlanning(ctx context.Context, teamID int64, key string) (string, error) {
	s := &d.Spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active != teamID || key == "" || s.profile.Key(teamID) != key || s.stores[teamID] == nil {
		return "", i18n.Display(i18n.New("本地空间已切换"))
	}
	roster, err := s.profile.Roster(teamID)
	if err != nil {
		return "", i18n.Display(err)
	}
	return i18n.Result(s.stores[teamID].ReadPlanning(ctx, roster))
}
func (d *Desk) CommitPlanning(ctx context.Context, teamID int64, body string) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.CommitPlanning(ctx, body))
}

func (d *Desk) Discussion(ctx context.Context, teamID, requirementID int64, message string) (string, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return "", i18n.Display(err)
	}
	return i18n.Result(store.Discussion(ctx, requirementID, message))
}

func NewDesk(dir string) *Desk {
	return &Desk{Spaces: Spaces{dir: dir}}
}

func (s *Spaces) Key(id int64) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.profile.Key(id)
}

func (s *Spaces) Roster(team int64) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.profile.Roster(team)
}

func (s *Spaces) DataDir() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.dir
}

var ErrStaleGit = i18n.New("仓库、工作区或绑定已变化，请重新检查项目绑定并刷新 Git 面板")
