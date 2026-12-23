package instance

import (
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"sync/atomic"
	"time"

	"golang.org/x/sys/windows"

	"railmark/lib/i18n"
)

// The owner exclusively locks byte zero. Bytes 1..4 advertise the owner PID
// only to find its auto-reset event, never to decide ownership.
func eventName(pid uint32) *uint16 {
	name, _ := windows.UTF16PtrFromString(fmt.Sprintf(`Local\Railmark.Activate.%d`, pid))
	return name
}

func claim(l *Lock) (bool, error) {
	err := windows.LockFileEx(windows.Handle(l.file.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &windows.Overlapped{})
	if errors.Is(err, windows.ERROR_LOCK_VIOLATION) {
		return false, notify(l.file)
	}
	if err != nil {
		return false, err
	}
	pid := uint32(os.Getpid())
	event, err := windows.CreateEvent(nil, 0, 0, eventName(pid))
	if err != nil {
		if event != 0 {
			windows.CloseHandle(event)
		}
		return false, err
	}
	var data [4]byte
	binary.LittleEndian.PutUint32(data[:], pid)
	if _, err = l.file.WriteAt(data[:], 1); err != nil {
		windows.CloseHandle(event)
		return false, err
	}
	var stopping atomic.Bool
	var done chan struct{}
	l.listen = func(wake func()) {
		done = make(chan struct{})
		go func() {
			defer close(done)
			for !stopping.Load() {
				state, err := windows.WaitForSingleObject(event, windows.INFINITE)
				if err != nil || state != windows.WAIT_OBJECT_0 || stopping.Load() {
					return
				}
				wake()
			}
		}()
	}
	l.stop = func() error {
		if done != nil {
			stopping.Store(true)
			if err := windows.SetEvent(event); err != nil {
				return err
			}
			<-done
		}
		return windows.CloseHandle(event)
	}
	return true, nil
}

func notify(f *os.File) error {
	var data [4]byte
	// A fast second launch may precede event publication.
	for i := 0; i < 80; i++ {
		if _, err := f.ReadAt(data[:], 1); err == nil {
			pid := binary.LittleEndian.Uint32(data[:])
			h, err := windows.OpenEvent(windows.EVENT_MODIFY_STATE, false, eventName(pid))
			if err == nil {
				defer windows.CloseHandle(h)
				// Windows decides whether this launcher may transfer foreground rights.
				windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow").Call(uintptr(pid))
				if err := windows.SetEvent(h); err != nil {
					return errors.Join(ErrRunning, err)
				}
				return nil
			}
		}
		time.Sleep(25 * time.Millisecond)
	}
	return i18n.Errorf("%w，无法唤起窗口。请从托盘打开，或检查其他登录会话", ErrRunning)
}
