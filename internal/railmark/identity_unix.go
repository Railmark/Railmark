//go:build unix

package railmark

import (
	"fmt"
	"os"
	"syscall"
)

func physicalID(path string) (string, error) {
	stat, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	sys := stat.Sys().(*syscall.Stat_t)
	return fmt.Sprintf("%d:%d", sys.Dev, sys.Ino), nil
}
