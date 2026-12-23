// Package instance enforces a single writer per desktop data directory.
// A notification failure must never be interpreted as acquiring the lock.
package instance

import (
	"errors"
	"os"
	"path/filepath"

	"railmark/lib/i18n"
)

var ErrRunning = i18n.New("已有 Railmark 实例正在使用本地资料")

type Lock struct {
	file   *os.File
	listen func(func())
	stop   func() error
}

// Acquire returns a live lock, nil for a notified secondary, or a diagnostic
// error. The kernel releases ownership on process exit, including crashes.
func Acquire(dir string) (*Lock, error) {
	if !filepath.IsAbs(dir) {
		return nil, i18n.New("本地资料目录必须为绝对路径")
	}
	f, err := os.OpenFile(filepath.Join(dir, "desktop.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	lock := &Lock{file: f}
	owner, err := claim(lock)
	if err != nil || !owner {
		return nil, errors.Join(err, f.Close())
	}
	return lock, nil
}

func (l *Lock) Listen(wake func()) {
	if l.listen != nil {
		l.listen(wake)
	}
}
func (l *Lock) Close() error {
	var err error
	if l.stop != nil {
		err = l.stop()
	}
	return errors.Join(err, l.file.Close())
}
