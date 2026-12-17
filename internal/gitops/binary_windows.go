package gitops

import (
	"os"
	"os/exec"
	"path/filepath"
)

// Never resolve a relative PATH entry or a .bat/.cmd shim.
func Executable() (string, error) {
	if p, err := exec.LookPath("git.exe"); err == nil && filepath.IsAbs(p) {
		return p, nil
	}
	for _, base := range []string{os.Getenv("ProgramFiles"), filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs"), os.Getenv("ProgramFiles(x86)")} {
		if !filepath.IsAbs(base) {
			continue
		}
		if p, err := exec.LookPath(filepath.Join(base, "Git", "cmd", "git.exe")); err == nil {
			return p, nil
		}
	}
	return "", errMissingGit
}

const gitPlatformName = "Git for Windows"
