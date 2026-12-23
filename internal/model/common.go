package model

import (
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"railmark/lib/i18n"
)

func CanonicalDirectory(path string) (string, error) {
	if !filepath.IsAbs(path) {
		return "", i18n.New("请选择一个本地文件夹")
	}
	path, err := filepath.EvalSymlinks(filepath.Clean(path))
	if err != nil {
		return "", i18n.New("无法访问本地目录，请检查路径和权限")
	}
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return "", i18n.New("本地目录不可用")
	}
	return path, nil
}

func URLAllowed(value string) bool {
	u, err := url.Parse(value)
	return err == nil && u.Hostname() != "" && (u.Scheme == "https" || u.Scheme == "http") && u.User == nil
}

func LocalBranchName(value string) string {
	return strings.TrimPrefix(strings.TrimSpace(value), "refs/heads/")
}

func Stamp() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000000000Z")
}
