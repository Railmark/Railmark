package cli

import (
	"os/exec"
	"path/filepath"
	"strings"
)

// Batch files require shell interpretation. Only advertise native tools.
func FindCLI(name, home string) string {
	if filepath.Base(name) != name {
		return ""
	}
	name += ".exe"
	for _, exe := range []string{name, filepath.Join(home, ".local", "bin", name), filepath.Join(home, ".dws", "bin", name)} {
		if p, err := exec.LookPath(exe); err == nil && filepath.IsAbs(p) {
			return p
		}
	}
	return ""
}

func extraPaths(home string) []string { return []string{filepath.Join(home, ".local", "bin")} }
func envKey(a, b string) bool         { return strings.EqualFold(a, b) }
