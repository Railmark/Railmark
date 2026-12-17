//go:build unix

package gitops

import (
	"os/exec"
	"path/filepath"
)

func Executable() (string, error) {
	for _, name := range []string{"git", "/usr/bin/git"} {
		if p, err := exec.LookPath(name); err == nil && filepath.IsAbs(p) {
			return p, nil
		}
	}
	return "", errMissingGit
}

const gitPlatformName = "Git"
