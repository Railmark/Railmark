//go:build unix

package instance

import (
	"errors"
	"golang.org/x/sys/unix"
)

// Used by the process-level regression on Unix. The macOS app keeps its
// existing lifecycle and never requests the Windows desktop guard.
func claim(l *Lock) (bool, error) {
	err := unix.Flock(int(l.file.Fd()), unix.LOCK_EX|unix.LOCK_NB)
	if errors.Is(err, unix.EWOULDBLOCK) {
		return false, nil
	}
	return err == nil, err
}
