package workspace

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"railmark/internal/automation/store"
	"railmark/lib/i18n"
)

type deliveryCopy struct {
	parent, root *os.Root
	info         os.FileInfo
}

// Inspect both write destinations before running Git. Operations reopen their
// handles at use; preflight is not the authorization for a subsequent write.
func preflightCopy(location string, w *WorkOrder) error {
	if filepath.Clean(location) != location || filepath.Base(location) != "automation" {
		return store.Unsafe
	}
	base, err := store.Open(filepath.Dir(location), "automation", true)
	if err != nil {
		return store.Unsafe
	}
	defer base.Close()
	if w == nil {
		return nil
	}
	if w.Previous != "" {
		if !store.Artifact(w.Previous) {
			return store.Unsafe
		}
		c, err := store.Child(base, w.Previous)
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, store.Unsafe) {
			return i18n.New("[ARTIFACT_INVALID] 原副本已丢失或路径失效")
		}
		if err != nil {
			return i18n.New("本机副本不可访问，请检查权限后重试")
		}
		c.Close()
		if _, err := store.ReadReceipt(filepath.Dir(location), w.Previous); err != nil {
			if errors.Is(err, store.Unsafe) || errors.Is(err, os.ErrNotExist) {
				return i18n.New("[ARTIFACT_INVALID] 本机凭据丢失或失效")
			}
			return i18n.New("无法访问本机副本凭据")
		}
		return nil
	}
	receipts, err := store.Open(filepath.Dir(location), "workflow-receipts", true)
	if err != nil {
		return store.Unsafe
	}
	return receipts.Close()
}

func openCopy(location, id string, create bool) (*deliveryCopy, error) {
	if filepath.Base(location) != "automation" || filepath.Clean(location) != location || (!create && !store.Artifact(id)) {
		return nil, store.Unsafe
	}
	parent, err := store.Open(filepath.Dir(location), "automation", create)
	if err != nil {
		return nil, store.Unsafe
	}
	if create {
		for {
			var nonce [8]byte
			rand.Read(nonce[:])
			id = fmt.Sprintf("%s-%d", time.Now().Format("20060102"), binary.BigEndian.Uint64(nonce[:]))
			err = parent.Mkdir(id, 0700)
			if !errors.Is(err, os.ErrExist) {
				break
			}
		}
		if err != nil {
			parent.Close()
			return nil, store.Unsafe
		}
	}
	root, err := store.Child(parent, id)
	if err != nil {
		parent.Close()
		return nil, store.Unsafe
	}
	info, err := root.Stat(".")
	if err != nil {
		root.Close()
		parent.Close()
		return nil, store.Unsafe
	}
	return &deliveryCopy{parent, root, info}, nil
}
func (c *deliveryCopy) check() error {
	p, err := filepath.EvalSymlinks(c.root.Name())
	if err != nil || p != c.root.Name() {
		return store.Unsafe
	}
	i, err := os.Lstat(p)
	if err != nil || !os.SameFile(i, c.info) {
		return store.Unsafe
	}
	return nil
}
func (c *deliveryCopy) close(keep bool) {
	c.root.Close()
	if !keep {
		name := filepath.Base(c.root.Name())
		if i, e := c.parent.Lstat(name); e == nil && os.SameFile(i, c.info) {
			_ = c.parent.RemoveAll(name)
		}
	}
	c.parent.Close()
}
