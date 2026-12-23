//go:build !darwin && !linux

package workspace

import "os"

// Windows uses rooted directory handles plus the identity check in copyGit.
func checkedGitCommand(_ os.FileInfo, binary string, args []string) (string, []string) {
	return binary, args
}
