package gitops

import (
	"os"
	"path/filepath"

	"railmark/internal/platform"
)

func Executable() (string, error) {
	p := platform.Executable("git",
		filepath.Join(os.Getenv("ProgramFiles"), "Git", "cmd"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Git", "cmd"),
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "Git", "cmd"))
	if p == "" {
		return "", errMissingGit
	}
	return p, nil
}

const gitPlatformName = "Git for Windows"
