// Package store anchors delivery operations to the trusted desktop data directory.
package store

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	"railmark/lib/i18n"
)

var Unsafe = i18n.New("任务目录不可用")
var artifact = regexp.MustCompile(`^[0-9]{8}-[0-9]+$`)

func Artifact(id string) bool { return artifact.MatchString(id) }

func same(a, b string) bool { return a == b || runtime.GOOS == "windows" && strings.EqualFold(a, b) }

// Open allows system aliases above desktopData, but not on desktopData itself.
func Open(data, category string, create bool) (*os.Root, error) {
	if !filepath.IsAbs(data) || filepath.Clean(data) != data || (category != "automation" && category != "workflow-receipts") {
		return nil, Unsafe
	}
	if runtime.GOOS == "windows" && strings.HasPrefix(filepath.ToSlash(data), "//") {
		return nil, Unsafe
	}
	parent, err := filepath.EvalSymlinks(filepath.Dir(data))
	if err != nil {
		return nil, err
	}
	ancestor, err := os.OpenRoot(parent)
	if err != nil {
		return nil, err
	}
	defer ancestor.Close()
	root, err := Child(ancestor, filepath.Base(data))
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if create {
		if err = root.Mkdir(category, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return nil, err
		}
	}
	return Child(root, category)
}
func Child(root *os.Root, name string) (*os.Root, error) {
	if !filepath.IsLocal(name) || filepath.Base(name) != name || strings.ContainsAny(name, `/\:`) || strings.TrimRight(name, " .") != name {
		return nil, Unsafe
	}
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || linked(info) {
		return nil, Unsafe
	}
	child, err := root.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	path := child.Name()
	real, err := filepath.EvalSymlinks(path)
	held, e := child.Stat(".")
	visible, v := os.Lstat(path)
	if err != nil || e != nil || v != nil || !same(real, path) || !os.SameFile(info, held) || !os.SameFile(held, visible) {
		child.Close()
		return nil, Unsafe
	}
	return child, nil
}
func ReadReceipt(data, id string) ([]byte, error) {
	if !Artifact(id) {
		return nil, Unsafe
	}
	r, err := Open(data, "workflow-receipts", false)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	name := id + ".json"
	fi, err := r.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !fi.Mode().IsRegular() || linked(fi) {
		return nil, Unsafe
	}
	f, err := r.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	held, err := f.Stat()
	if err != nil || !os.SameFile(held, fi) {
		return nil, Unsafe
	}
	b, err := io.ReadAll(io.LimitReader(f, (64<<10)+1))
	if len(b) > 64<<10 {
		return nil, Unsafe
	}
	return b, err
}
func WriteReceipt(data, id string, b []byte) error {
	if !Artifact(id) {
		return Unsafe
	}
	r, err := Open(data, "workflow-receipts", true)
	if err != nil {
		return Unsafe
	}
	defer r.Close()
	f, err := r.OpenFile(id+".json", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return Unsafe
	}
	_, err = f.Write(b)
	ce := f.Close()
	if err != nil || ce != nil {
		return Unsafe
	}
	return nil
}
