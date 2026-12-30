package drivers

import (
	"context"
	"sync"
	"time"

	"github.com/google/uuid"
	"railmark/internal/automation/capability/contract"
)

type handle struct{ run, target string }
type session struct {
	binary, snapshot, ref  string
	binding                contract.Binding
	space, address, loader string
	Field                  field
	revision               uint64
	cancel                 context.CancelFunc
	expiry                 *time.Timer
	browser                *pipe
	native                 *mcp
}

// Only the holder of an in-flight session may touch its control state. Closing
// such a session cancels the operation; disposal runs in the holder's defer.
var sessions = struct {
	sync.Mutex
	m map[handle]*session
}{m: make(map[handle]*session)}

func (s *session) rotate() (string, string) {
	s.snapshot, s.ref = uuid.NewString(), uuid.NewString()
	return s.snapshot, s.ref
}

func (s *session) dispose() {
	if s.native != nil {
		go s.native.close()
	}
	if s.browser != nil {
		go s.browser.close()
	}
	if s.space != "" {
		space, bin := s.space, s.binary
		go finishSpace(bin, space)
	}
}

func reserve(b contract.Binding, r contract.Request, a action, bin string, cancel context.CancelFunc) (*session, func(bool), error) {
	sessions.Lock()
	defer sessions.Unlock()
	h := handle{r.RunID, b.ID}
	s := sessions.m[h]
	if s != nil && s.cancel != nil {
		return nil, nil, contract.Error("BUSY")
	}
	if a.Action != "" {
		if s == nil || s.snapshot != a.Snapshot || s.ref != a.Ref || s.binding != b || s.binary != bin {
			return nil, nil, stale
		}
		s.expiry.Stop()
		s.snapshot, s.ref = "", ""
	} else {
		if s != nil {
			s.expiry.Stop()
			s.dispose()
		}
		s = &session{binding: b, binary: bin}
		sessions.m[h] = s
	}
	s.cancel = cancel
	finish := func(keep bool) {
		sessions.Lock()
		defer sessions.Unlock()
		s.cancel = nil
		if keep && sessions.m[h] == s {
			revision := s.snapshot
			s.expiry = time.AfterFunc(3*time.Minute, func() {
				sessions.Lock()
				defer sessions.Unlock()
				if sessions.m[h] == s && s.cancel == nil && s.snapshot == revision {
					delete(sessions.m, h)
					s.dispose()
				}
			})
			return
		}
		if sessions.m[h] == s {
			delete(sessions.m, h)
		}
		s.dispose()
	}
	return s, finish, nil
}

func Close(runID string) {
	var closing []*mcp
	sessions.Lock()
	for h, s := range sessions.m {
		if h.run != runID {
			continue
		}
		delete(sessions.m, h)
		if s.cancel != nil {
			s.cancel()
		} else {
			s.expiry.Stop()
			if s.native != nil {
				closing = append(closing, s.native)
				s.native = nil
			}
			s.dispose()
		}
	}
	sessions.Unlock()
	for _, m := range closing {
		m.close()
	}
}
