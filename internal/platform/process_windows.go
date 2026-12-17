package platform

import (
	"context"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

func background() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW, HideWindow: true}
}

// CommandContext normally kills only the direct child. Git may be waiting on
// ssh or a credential helper which still holds the output pipes.
func Configure(cmd *exec.Cmd) {
	cmd.SysProcAttr = background()
	cmd.WaitDelay = time.Second
	cmd.Cancel = func() error {
		if dir, err := windows.GetSystemDirectory(); err == nil {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			kill := exec.CommandContext(ctx, filepath.Join(dir, "taskkill.exe"), "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
			kill.SysProcAttr = background()
			kill.Env = ChildEnv()
			if kill.Run() == nil {
				return nil
			}
		}
		return cmd.Process.Kill()
	}
}
