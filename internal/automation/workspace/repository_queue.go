package workspace

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
)

// Different directory bindings and linked worktrees can share one Git repository.
// Queue only writers. Readers always use separate, immutable checkout snapshots.
var writers struct {
	sync.Mutex
	active []*repositoryWriter
}

type repositoryWriter struct {
	repo  os.FileInfo
	ready chan struct{}
}

func queueRepository(ctx context.Context, dir string) (func(), error) {
	common, err := repositoryGit(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(filepath.Clean(strings.TrimSpace(common)))
	if err != nil {
		return nil, err
	}
	return queueWriter(ctx, info)
}

func queueWriter(ctx context.Context, repo os.FileInfo) (func(), error) {
	w := &repositoryWriter{repo: repo, ready: make(chan struct{})}
	writers.Lock()
	waiting := false
	for _, other := range writers.active {
		if os.SameFile(repo, other.repo) {
			waiting = true
			break
		}
	}
	if !waiting {
		close(w.ready)
	}
	writers.active = append(writers.active, w)
	writers.Unlock()
	select {
	case <-w.ready:
	case <-ctx.Done():
	}
	if err := ctx.Err(); err != nil {
		w.release()
		return nil, err
	}
	return w.release, nil
}

func (w *repositoryWriter) release() {
	writers.Lock()
	defer writers.Unlock()
	i := slices.Index(writers.active, w)
	if i < 0 {
		return
	}
	writers.active = slices.Delete(writers.active, i, i+1)
	select {
	case <-w.ready:
	default:
		// A cancelled waiter must not release an earlier writer.
		return
	}
	for _, next := range writers.active {
		if os.SameFile(w.repo, next.repo) {
			close(next.ready)
			break
		}
	}
}
