package cli

import (
	"path/filepath"
	"strings"

	"railmark/internal/platform"
)

// Batch files require shell interpretation. Only advertise native tools.
func FindCLI(name, home string) string {
	return platform.Executable(name, filepath.Join(home, ".local", "bin"), filepath.Join(home, ".dws", "bin"))
}

func extraPaths(home string) []string { return []string{filepath.Join(home, ".local", "bin")} }
func envKey(a, b string) bool         { return strings.EqualFold(a, b) }
