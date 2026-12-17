package instance

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPrimary(t *testing.T) {
	if root := os.Getenv("RAILMARK_ISOLATED_LOCK_TEST"); root != "" {
		lock, err := Acquire(root)
		if err != nil {
			t.Fatal(err)
		}
		if lock == nil {
			os.Exit(12)
		}
		if err := os.WriteFile(filepath.Join(root, "ready"), nil, 0600); err != nil {
			t.Fatal(err)
		}
		time.Sleep(15 * time.Second)
		lock.Close()
		return
	}
	for _, broken := range []bool{false, true} {
		t.Run(fmt.Sprint(broken), func(t *testing.T) {
			root := filepath.Join(t.TempDir(), strings.Repeat("本地 项目", 13), strings.Repeat("本地 项目", 13))
			if err := os.MkdirAll(root, 0700); err != nil {
				t.Fatal(err)
			}
			if broken {
				for _, k := range []string{"TMPDIR", "TMP", "TEMP"} {
					t.Setenv(k, filepath.Join(root, "missing"))
				}
			}
			cmd := exec.Command(os.Args[0], "-test.run=^TestPrimary$")
			cmd.Env = append(os.Environ(), "RAILMARK_ISOLATED_LOCK_TEST="+root)
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer cmd.Process.Kill()
			for i := 0; i < 250; i++ {
				if _, err := os.Stat(filepath.Join(root, "ready")); err == nil {
					break
				}
				time.Sleep(20 * time.Millisecond)
			}
			if _, err := os.Stat(filepath.Join(root, "ready")); err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 6; i++ {
				if other, err := Acquire(root); err != nil || other != nil {
					t.Fatal("second writer", err)
				}
			}
			if err := cmd.Process.Kill(); err != nil {
				t.Fatal(err)
			}
			_ = cmd.Wait()
			for i := 0; i < 2; i++ {
				first, err := Acquire(root)
				if err != nil || first == nil {
					t.Fatal("restart", err)
				}
				if err = first.Close(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
func TestUnavailableLock(t *testing.T) {
	path := filepath.Join(t.TempDir(), "absent")
	if lock, err := Acquire(path); err == nil || lock != nil {
		t.Fatal("unavailable directory allowed")
	}
}
