//go:build !windows

package store

import "os"

func linked(fi os.FileInfo) bool { return fi.Mode()&os.ModeSymlink != 0 }
