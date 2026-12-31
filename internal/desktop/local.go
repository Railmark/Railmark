package desktop

import (
	"context"
	"path/filepath"

	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

var ErrChanged = i18n.New("本地空间、需求或交付已变化，请刷新后重试")

func (s *Spaces) stopCode() {
	for cancel := range s.cancelCode {
		(*cancel)()
		delete(s.cancelCode, cancel)
	}
	s.Jobs.cancelAll()
	s.Cloud.Clear()
}

type LocalSpace struct {
	Team              int64
	Key, Profile, Dir string
	Store             *railmark.Store
}

func registerSpaceCancelLocked(ctx context.Context, s *Spaces) (context.Context, func()) {
	cctx, cancel := context.WithCancel(ctx)
	if s.cancelCode == nil {
		s.cancelCode = map[*context.CancelFunc]bool{}
	}
	s.cancelCode[&cancel] = true
	cleanup := func() {
		cancel()
		s.mu.Lock()
		delete(s.cancelCode, &cancel)
		s.mu.Unlock()
	}
	return cctx, cleanup
}

func (s *Spaces) Watch(ctx context.Context) (context.Context, func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return registerSpaceCancelLocked(ctx, s)
}

// Active takes a consistent snapshot without starting an operation.
func (s *Spaces) Active() LocalSpace {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.activeLocked()
}

func (s *Spaces) activeLocked() LocalSpace {
	return LocalSpace{Team: s.active, Key: s.profile.Key(s.active), Profile: s.profile.Profile, Dir: s.dir, Store: s.stores[s.active]}
}

func (s *Spaces) EnterLocal(ctx context.Context, spaceKey string, requireSpaceKey bool) (context.Context, func(), LocalSpace, error) {
	s.mu.Lock()
	current := s.activeLocked()
	local := false
	for _, t := range s.profile.Teams {
		if t.ID == current.Team && t.Source == "local" && (t.Role == "owner" || t.Role == "admin" || t.Role == "member") {
			local = true
		}
	}
	if (requireSpaceKey && spaceKey != current.Key) || !local || current.Store == nil || current.Key == "" || current.Profile == "" || !filepath.IsAbs(current.Dir) {
		s.mu.Unlock()
		return nil, nil, LocalSpace{}, ErrChanged
	}
	cctx, cleanup := registerSpaceCancelLocked(ctx, s)
	s.mu.Unlock()
	return cctx, cleanup, current, nil
}
