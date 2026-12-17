// Package testcli installs the repository's POSIX CLI doubles for Go tests only.
package testcli

import (
	"os"
	"runtime"
	"testing"
)

func Home(t *testing.T, home string) {
	t.Helper()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
}

func Write(path string, body []byte) error {
	if err := os.WriteFile(path, body, 0700); err != nil {
		return err
	}
	if runtime.GOOS != "windows" {
		return nil
	}
	return InstallSelf(path)
}

// InstallSelf runs a copy of the test executable under the CLI name.
// Without an adjacent shell script the caller's TestMain handles the args.
func InstallSelf(path string) error {
	if runtime.GOOS == "windows" {
		path += ".exe"
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if os.Link(exe, path) == nil {
		return nil
	}
	data, err := os.ReadFile(exe)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0700)
}
