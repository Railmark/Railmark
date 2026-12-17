//go:build unix

package direct

import "os"

func protectConfig(tmp *os.File) error { return tmp.Chmod(0600) }
