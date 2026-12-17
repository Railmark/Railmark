//go:build unix

package cli

import (
	"os"
	"os/exec"
	"path/filepath"
)

func FindCLI(name string, home string) string {
	if path, err := exec.LookPath(name); err == nil {
		return path
	}
	paths := []string{
		filepath.Join(home, ".local/bin", name), filepath.Join(home, ".dws/bin", name),
		filepath.Join("/opt/homebrew/bin", name), filepath.Join("/usr/local/bin", name),
	}
	if name == "codex" {
		paths = append(paths, "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex")
	}
	for _, path := range paths {
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0111 != 0 {
			return path
		}
	}
	return ""
}

func extraPaths(home string) []string {
	return []string{filepath.Join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"}
}
func envKey(a, b string) bool { return a == b }
