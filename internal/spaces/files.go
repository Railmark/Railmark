package spaces

import (
	"database/sql"
	"os"
	"railmark/internal/store/sqlite"
)

func initialize(path, source, key string, id int64) error {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	if source != "" {
		db, err := original(source)
		if err != nil {
			return err
		}
		defer db.Close()
		if _, err = db.Exec("VACUUM INTO ?", path); err != nil {
			return err
		}
	}
	db, err := sqlite.Open(path)
	if err != nil {
		return err
	}
	defer db.Close()
	return stamp(db, key, id)
}
func stamp(db *sql.DB, key string, id int64) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("CREATE TABLE desktop_space(space_key TEXT PRIMARY KEY,team_id INTEGER NOT NULL)"); err != nil {
		return err
	}
	if _, err = tx.Exec("INSERT INTO desktop_space VALUES(?,?)", key, id); err != nil {
		return err
	}
	return tx.Commit()
}
