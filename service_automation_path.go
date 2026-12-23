package main

import (
	"errors"
	"os"
	"path/filepath"
	"railmark/internal/automation/store"
	"railmark/lib/i18n"
	"runtime"
	"strings"
)

var artifactNotLocalErr = i18n.New("该独立副本不在当前设备，请在生成该变更的桌面设备查看")
var errDirUnavailable = i18n.New("任务目录不可用")

func isSafeArtifactID(id string) bool {
	return store.Artifact(id)
}

func equalPath(a, b string) bool {
	ca, cb := filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(ca, cb)
	}
	return ca == cb
}

func equalBaseName(a, b string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func hasTraversalSegment(name string) bool {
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

func (d *Automation) trustedDataDir() (string, error) {
	if d != nil && d.desk != nil {
		d.desk.spaces.mu.Lock()
		dir := d.desk.spaces.dir
		d.desk.spaces.mu.Unlock()
		if dir != "" {
			if !filepath.IsAbs(dir) || hasTraversalSegment(dir) {
				return "", errDirUnavailable
			}
			return filepath.Clean(dir), nil
		}
	}
	dir, err := desktopData()
	if err != nil {
		return "", err
	}
	if !filepath.IsAbs(dir) {
		return "", errDirUnavailable
	}
	return filepath.Clean(dir), nil
}

func (d *Automation) automationBaseDir() (string, error) {
	dataDir, err := d.trustedDataDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dataDir, "automation"), nil
}

// resolveTrustedRoot verifies that <dataDir>/automation is a real directory
// (never a symlink) whose canonical path sits directly inside canonical <dataDir>.
// System symlinks strictly above dataDir (e.g. macOS /var -> /private/var) are allowed.
func resolveTrustedRoot(dataDir string) (realBase string, exists bool, state string, err error) {
	root, err := store.Open(dataDir, "automation", false)
	if errors.Is(err, os.ErrNotExist) {
		return "", false, ArtifactMissing, nil
	}
	if errors.Is(err, store.Unsafe) {
		return "", true, ArtifactInvalid, errDirUnavailable
	}
	if err != nil {
		return "", false, ArtifactUnavailable, errDirUnavailable
	}
	defer root.Close()
	return root.Name(), true, ArtifactPresent, nil
}

func probeEntryDir(base, realBase, entryName string) (string, string, string) {
	root, err := store.Open(filepath.Dir(base), "automation", false)
	if err != nil {
		return "", ArtifactUnavailable, "无法访问本机副本目录"
	}
	defer root.Close()
	if !equalPath(root.Name(), realBase) {
		return "", ArtifactInvalid, "副本目录已变化"
	}
	child, err := store.Child(root, entryName)
	if errors.Is(err, os.ErrNotExist) {
		return "", ArtifactMissing, "该独立副本不在当前设备"
	}
	if errors.Is(err, store.Unsafe) {
		return "", ArtifactInvalid, "副本目录不受信任"
	}
	if err != nil {
		return "", ArtifactUnavailable, "探测本机副本失败（权限或 I/O 异常）"
	}
	defer child.Close()
	return child.Name(), ArtifactPresent, ""
}

func (d *Automation) resolveAutomationDirectory(name string) (string, error) {
	if name == "" || strings.ContainsRune(name, 0) {
		return "", errDirUnavailable
	}
	dataDir, err := d.trustedDataDir()
	if err != nil {
		return "", errDirUnavailable
	}
	base := filepath.Join(dataDir, "automation")
	if isSafeArtifactID(name) {
		realBase, exists, state, err := resolveTrustedRoot(dataDir)
		if err != nil || state == ArtifactInvalid || state == ArtifactUnavailable {
			return "", errDirUnavailable
		}
		if !exists {
			if probeAbsentCopy(dataDir, name).State != ArtifactMissing {
				return "", errDirUnavailable
			}
			return "", artifactNotLocalErr
		}
		realPath, entryState, _ := probeEntryDir(base, realBase, name)
		switch entryState {
		case ArtifactMissing:
			if probeAbsentCopy(dataDir, name).State != ArtifactMissing {
				return "", errDirUnavailable
			}
			return "", artifactNotLocalErr
		case ArtifactPresent:
			return realPath, nil
		default:
			return "", errDirUnavailable
		}
	}
	if !filepath.IsAbs(name) || hasTraversalSegment(name) {
		return "", errDirUnavailable
	}
	clean := filepath.Clean(name)
	if !equalPath(clean, name) {
		return "", errDirUnavailable
	}
	realBase, exists, state, err := resolveTrustedRoot(dataDir)
	if err != nil || !exists || state != ArtifactPresent {
		return "", errDirUnavailable
	}
	entryName := filepath.Base(clean)
	if !equalPath(filepath.Dir(clean), base) && !equalPath(filepath.Dir(clean), realBase) {
		return "", errDirUnavailable
	}
	if entryName == "" || entryName == "." || entryName == ".." || strings.ContainsAny(entryName, "/\\:") {
		return "", errDirUnavailable
	}
	realPath, entryState, _ := probeEntryDir(filepath.Dir(clean), realBase, entryName)
	if entryState != ArtifactPresent {
		return "", errDirUnavailable
	}
	return realPath, nil
}
