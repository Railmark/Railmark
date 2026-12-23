// Package spaces owns the desktop directory. Browser storage holds only a
// selection hint. A numeric id has meaning only inside one registered profile.
package spaces

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type Team struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Source   string `json:"source"`
	Role     string `json:"role"`
	Prefix   string `json:"issuePrefix"`
	SpaceKey string `json:"spaceKey"`
}
type Snapshot struct {
	Profile   string            `json:"profile"`
	Revision  int64             `json:"revision"`
	Active    int64             `json:"activeTeamId"`
	Next      int64             `json:"nextId"`
	Teams     []Team            `json:"teams"`
	Actors    []json.RawMessage `json:"actors"`
	Squads    []json.RawMessage `json:"squads"`
	Invites   []json.RawMessage `json:"invites"`
	Workflows []json.RawMessage `json:"workflows"`
}
type Choice struct {
	Recoverable bool   `json:"recoverable"`
	Profile     string `json:"profile"`
	Names       string `json:"names"`
	Created     string `json:"created"`
}

var mismatch = i18n.New("工作区身份或名册不一致，已停止打开。请重启并核对本地资料")

func (s Snapshot) Key(id int64) string {
	for _, team := range s.Teams {
		if team.ID == id {
			return team.SpaceKey
		}
	}
	return ""
}

func catalog(dir string) (*sql.DB, error) {
	if !filepath.IsAbs(dir) {
		return nil, mismatch
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "railmark-catalog.sqlite3"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY,revision INTEGER NOT NULL, snapshot TEXT NOT NULL,created TEXT NOT NULL,legacy INTEGER UNIQUE);`)
	if err == nil {
		err = attach(db, dir)
	}
	if err != nil {
		db.Close()
		return nil, i18n.Errorf("打开桌面名册失败，保留原文件后重试：%w", err)
	}
	return db, nil
}
func Load(dir, key string) (Snapshot, error) {
	db, err := catalog(dir)
	if err != nil {
		return Snapshot{}, err
	}
	defer db.Close()
	all, err := records(db)
	if err != nil {
		return Snapshot{}, err
	}
	r, repair := all[key].best()
	if !r.valid || repair {
		return Snapshot{}, mismatch
	}
	return r.snap, nil
}

func Create(dir string, s Snapshot) (Snapshot, error) {
	s.Teams = append([]Team(nil), s.Teams...)
	s.Profile = uuid.NewString()
	s.Revision = 0
	return persist(dir, s, nil, nil)
}
func Save(dir string, prior, next Snapshot) (Snapshot, error) {
	if prior.Profile == "" || prior.Profile != next.Profile || prior.Revision != next.Revision {
		return Snapshot{}, mismatch
	}
	next.Teams = append([]Team(nil), next.Teams...)
	return persist(dir, next, &prior, nil)
}

// A new file is private until its catalog transaction commits. Failure leaves
// the original database and previous catalog revision untouched.
func persist(dir string, s Snapshot, prior *Snapshot, legacy map[int64]string) (Snapshot, error) {
	if err := validate(s, prior); err != nil {
		return Snapshot{}, err
	}
	db, err := catalog(dir)
	if err != nil {
		return Snapshot{}, err
	}
	defer db.Close()
	for i, t := range s.Teams {
		if prior != nil && prior.Key(t.ID) != "" {
			continue
		}
		key := uuid.NewString()
		if err := initialize(filepath.Join(dir, key+".sqlite3"), legacy[t.ID], key, t.ID); err != nil {
			return Snapshot{}, err
		}
		s.Teams[i].SpaceKey = key
	}
	s.Revision++
	raw, err := json.Marshal(s)
	if err != nil {
		return Snapshot{}, err
	}
	tx, err := db.Begin()
	if err != nil {
		return Snapshot{}, err
	}
	defer tx.Rollback()
	if prior == nil {
		var imported any
		if legacy != nil {
			imported = 1
		}
		_, err = tx.Exec("INSERT INTO profiles VALUES(?,?,?,?,?)", s.Profile, s.Revision, string(raw), time.Now().Format(time.RFC3339), imported)
	} else {
		var result sql.Result
		result, err = tx.Exec(`UPDATE main.profiles AS p SET revision=?,snapshot=? WHERE id=? AND revision=? AND EXISTS(
 SELECT 1 FROM recovery.profiles b WHERE b.id=p.id AND b.revision=p.revision AND b.snapshot=p.snapshot)`, s.Revision, string(raw), s.Profile, prior.Revision)
		if err == nil {
			if n, e := result.RowsAffected(); e != nil || n != 1 {
				return Snapshot{}, mismatch
			}
		}
	}
	if err != nil {
		return Snapshot{}, err
	}
	if _, err = tx.Exec("INSERT OR REPLACE INTO recovery.profiles SELECT * FROM main.profiles WHERE id=?", s.Profile); err != nil {
		return Snapshot{}, err
	}
	return s, tx.Commit()
}

func Open(dir string, s Snapshot, id int64, key string) (*railmark.Store, error) {
	if key == "" || s.Key(id) != key || !validKey(key) {
		return nil, mismatch
	}
	path := filepath.Join(dir, key+".sqlite3")
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() {
		return nil, i18n.New("工作区数据库丢失或路径异常，请恢复原文件")
	}
	return railmark.OpenRegistered(path, key, id)
}

func validKey(key string) bool {
	id, err := uuid.Parse(key)
	return err == nil && id.String() == key && id != uuid.Nil
}
