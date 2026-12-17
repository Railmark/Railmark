package testcli

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Run the original test scripts with Git for Windows' sh. This package is
// imported only by *_test.go. Never put sh on Railmark's production PATH.
func init() {
	exe, err := os.Executable()
	if err != nil || strings.HasSuffix(exe, ".test.exe") {
		return
	}
	script := strings.TrimSuffix(exe, ".exe")
	if _, err := os.Stat(script); err != nil {
		return
	}
	sh := os.Getenv("RAILMARK_TEST_SH")
	if sh == "" {
		sh = filepath.Join(os.Getenv("ProgramFiles"), "Git", "usr", "bin", "sh.exe")
	}
	cmd := exec.Command(sh, append([]string{filepath.ToSlash(script)}, os.Args[1:]...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	cmd.Env = append(os.Environ(), "PATH="+filepath.Dir(sh)+";"+os.Getenv("PATH"))
	if err := cmd.Run(); err != nil {
		if e, ok := err.(*exec.ExitError); ok {
			os.Exit(e.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(0)
}
