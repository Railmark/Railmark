package platform

import (
	"os"
	"path/filepath"
)

// LookPath appends PATHEXT even to an explicit .exe when the exact file is
// missing. Ignore relative entries, current-directory lookups and batch shims.
func Executable(name string, extra ...string) string {
	if filepath.Base(name) != name {
		return ""
	}
	for _, dir := range append(filepath.SplitList(os.Getenv("PATH")), extra...) {
		if !filepath.IsAbs(dir) {
			continue
		}
		file := filepath.Join(dir, name+".exe")
		if info, err := os.Stat(file); err == nil && info.Mode().IsRegular() {
			return file
		}
	}
	return ""
}
