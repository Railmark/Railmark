//go:build windows

package store

import (
	"os"
	"syscall"
)

// Junctions and vendor-specific reparse points need not have ModeSymlink.
func linked(fi os.FileInfo) bool {
	attributes, ok := fi.Sys().(*syscall.Win32FileAttributeData)
	return !ok || attributes.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0
}
