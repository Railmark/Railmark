package desktop

import (
	"path/filepath"
	"strings"

	"railmark/lib/i18n"
)

func HasTraversalSegment(name string) bool {
	for _, part := range strings.FieldsFunc(name, func(r rune) bool { return r == '/' || r == '\\' }) {
		if part == ".." || part == "." {
			return true
		}
		if part != "" && strings.TrimRight(part, " .") != part {
			return true
		}
	}
	return false
}

func TrustedDataDir(d *Desk) (string, error) {
	if d != nil {
		dir := d.Spaces.DataDir()
		if dir != "" {
			if !filepath.IsAbs(dir) || HasTraversalSegment(dir) {
				return "", i18n.New("任务目录不可用")
			}
			return filepath.Clean(dir), nil
		}
	}
	dir, err := DataDir()
	if err != nil {
		return "", err
	}
	if !filepath.IsAbs(dir) {
		return "", i18n.New("任务目录不可用")
	}
	return filepath.Clean(dir), nil
}
