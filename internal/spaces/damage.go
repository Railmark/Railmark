package spaces

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"railmark/lib/i18n"
)

var catalogs = []string{"railmark-catalog.sqlite3", "railmark-directory-copy.sqlite3"}

// An access error, lock contention, missing file or newer schema does not
// establish corruption. Never move a file in those cases.
func damaged(path string) bool {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return false
	}
	defer db.Close()
	var result string
	err = db.QueryRow("PRAGMA quick_check(1)").Scan(&result)
	if err == nil {
		return result != "ok"
	}
	var problem *sqlite.Error
	return errors.As(err, &problem) && (problem.Code()&255 == sqlite3.SQLITE_CORRUPT || problem.Code()&255 == sqlite3.SQLITE_NOTADB)
}

func HasDamage(dir string) bool {
	for _, name := range catalogs {
		if damaged(filepath.Join(dir, name)) {
			return true
		}
	}
	return false
}

// Called only on explicit confirmation, before any profile is active. Keep
// diagnostic files together. A journal may be necessary for crash recovery.
func PreserveDamaged(dir string) error {
	for _, name := range catalogs {
		path := filepath.Join(dir, name)
		if !damaged(path) {
			continue
		}
		for _, suffix := range []string{"-journal", "-wal", "-shm"} {
			if _, err := os.Lstat(path + suffix); !errors.Is(err, os.ErrNotExist) {
				return i18n.Errorf("%s 仍有日志或文件占用，请退出并备份整个资料目录后检查", name)
			}
		}
		folder, err := os.MkdirTemp(dir, "damaged-")
		if err != nil {
			return err
		}
		if err = os.Rename(path, filepath.Join(folder, name)); err != nil {
			return err
		}
	}
	return nil
}
