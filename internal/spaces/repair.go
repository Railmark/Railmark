package spaces

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"railmark/lib/i18n"
)

// The two small directory databases use SQLite's rollback journal and are
// committed in one attached-database transaction. Never put them in WAL mode.
func attach(db *sql.DB, dir string) error {
	if _, err := db.Exec("ATTACH DATABASE ? AS recovery", filepath.Join(dir, "railmark-directory-copy.sqlite3")); err != nil {
		return err
	}
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS recovery.profiles(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,snapshot TEXT NOT NULL,created TEXT NOT NULL,legacy INTEGER UNIQUE)`)
	return err
}

type record struct {
	data     string
	revision int64
	created  string
	legacy   bool
	snap     Snapshot
	valid    bool
}
type pair struct{ main, backup record }
type reader interface {
	Query(string, ...any) (*sql.Rows, error)
}

func records(db reader) (map[string]pair, error) {
	rows, err := db.Query(`SELECT id,created,snapshot,revision,coalesce(legacy,0),0 FROM main.profiles
 UNION ALL SELECT id,created,snapshot,revision,coalesce(legacy,0),1 FROM recovery.profiles`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	records := map[string]pair{}
	for rows.Next() {
		var r record
		var id string
		var backup bool
		if err := rows.Scan(&id, &r.created, &r.data, &r.revision, &r.legacy, &backup); err != nil {
			return nil, err
		}
		r.valid = json.Unmarshal([]byte(r.data), &r.snap) == nil && r.snap.Profile == id && r.snap.Revision == r.revision && r.revision > 0 && validate(r.snap, nil) == nil
		v := records[id]
		if backup {
			v.backup = r
		} else {
			v.main = r
		}
		records[id] = v
	}
	return records, rows.Err()
}

// An equally recent fork with two plausible histories needs a human backup
// decision. Don't infer that either is authoritative from its filename.
func (p pair) best() (record, bool) {
	a, b := p.main, p.backup
	if a.valid && b.valid && a.revision == b.revision {
		if a.data != b.data {
			return record{}, false
		}
		return a, false
	}
	if a.valid && a.revision >= b.revision {
		return a, true
	}
	if b.valid && b.revision >= a.revision {
		return b, true
	}
	return record{}, false
}

func List(dir string) ([]Choice, bool, error) {
	db, err := catalog(dir)
	if err != nil {
		return nil, false, err
	}
	defer db.Close()
	all, err := records(db)
	if err != nil {
		return nil, false, err
	}
	choices := []Choice{}
	registered := map[string]bool{}
	var imported, broken bool
	for id, p := range all {
		imported = imported || p.main.legacy || p.backup.legacy
		r, repair := p.best()
		if !r.valid {
			broken = true
			continue
		}
		names := []string{}
		for _, t := range r.snap.Teams {
			names = append(names, t.Name)
			registered[t.SpaceKey] = true
		}
		choices = append(choices, Choice{Profile: id, Names: strings.Join(names, "、"), Created: r.created, Recoverable: repair})
	}
	sort.Slice(choices, func(i, j int) bool { return choices[i].Created < choices[j].Created })
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, false, err
	}
	for _, file := range entries {
		if key, ok := strings.CutSuffix(file.Name(), ".sqlite3"); ok && validKey(key) && !registered[key] {
			broken = true
		}
	}
	if broken {
		choices = append(choices, Choice{Names: "存在未登记或冲突的工作区。请保留原文件并从备份恢复登记库，或另建空白资料。"})
	}
	files, err := legacyFiles(dir)
	return choices, !imported && len(files) > 0, err
}

func Repair(dir, key string) (Snapshot, error) {
	if !validKey(key) {
		return Snapshot{}, mismatch
	}
	db, err := catalog(dir)
	if err != nil {
		return Snapshot{}, err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return Snapshot{}, err
	}
	defer tx.Rollback()
	all, err := records(tx)
	if err != nil {
		return Snapshot{}, err
	}
	r, repair := all[key].best()
	if !r.valid {
		return Snapshot{}, mismatch
	}
	s := r.snap
	if !repair {
		return s, nil
	}
	for _, t := range s.Teams {
		st, err := Open(dir, s, t.ID, t.SpaceKey)
		if err != nil {
			return Snapshot{}, i18n.Errorf("恢复前核对数据库失败：%w", err)
		}
		if err = st.Close(); err != nil {
			return Snapshot{}, err
		}
	}
	if _, err = tx.Exec("CREATE TABLE IF NOT EXISTS profile_history AS SELECT * FROM main.profiles WHERE 0"); err != nil {
		return Snapshot{}, err
	}
	for _, table := range []string{"main.profiles", "recovery.profiles"} {
		if _, err = tx.Exec("INSERT INTO profile_history SELECT * FROM "+table+" WHERE id=?", key); err != nil {
			return Snapshot{}, err
		}
		var imported any
		if r.legacy {
			imported = 1
		}
		if _, err = tx.Exec("INSERT INTO "+table+` VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot,revision=excluded.revision,legacy=excluded.legacy`, key, r.revision, r.data, r.created, imported); err != nil {
			return Snapshot{}, err
		}
	}
	return s, tx.Commit()
}
