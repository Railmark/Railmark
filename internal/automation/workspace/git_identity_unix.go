//go:build darwin || linux

package workspace

import (
	"fmt"
	"os"
	"runtime"
	"syscall"
)

// Cmd.Dir is a pathname. Verify the inherited cwd *after* chdir in the child;
// exec uses that same directory handle. Repository arguments never become script.
func checkedGitCommand(fi os.FileInfo, binary string, args []string) (string, []string) {
	s := fi.Sys().(*syscall.Stat_t)
	script := `[ "$(/usr/bin/stat -f '%d:%i' .)" = "$1" ] || exit 1; shift; exec "$@"`
	if runtime.GOOS == "linux" {
		script = `[ "$(/usr/bin/stat -c '%d:%i' .)" = "$1" ] || exit 1; shift; exec "$@"`
	}
	return "/bin/sh", append([]string{"-c", script, "railmark-git", fmt.Sprintf("%d:%d", s.Dev, s.Ino), binary}, args...)
}
