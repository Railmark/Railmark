package spaces

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/google/uuid"

	"railmark/lib/i18n"
)

var legacyName = regexp.MustCompile(`^railmark-team-([1-9][0-9]*)\.sqlite3$`)

func legacyFiles(dir string) (map[int64]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	files := map[int64]string{}
	for _, f := range entries {
		id := int64(1)
		if f.Name() != "railmark.sqlite3" {
			match := legacyName.FindStringSubmatch(f.Name())
			if match == nil {
				continue
			}
			id, err = strconv.ParseInt(match[1], 10, 64)
			if err != nil || id <= 1 || id > 9007199254740991 {
				return nil, mismatch
			}
		}
		if !f.Type().IsRegular() {
			return nil, mismatch
		}
		files[id] = filepath.Join(dir, f.Name())
	}
	return files, nil
}

func original(path string) (*sql.DB, error) {
	p := filepath.ToSlash(path)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	uri := url.URL{Scheme: "file", Path: p, RawQuery: "mode=ro"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	var valid int
	err = db.QueryRow("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('requirements','preferences')").Scan(&valid)
	if err != nil || valid != 2 {
		db.Close()
		return nil, i18n.Errorf("旧库 %s 结构不完整或无法读取，请检查备份与权限", filepath.Base(path))
	}
	return db, nil
}

// Recovery never passes a browser roster to an old database. Read SQLite's
// own rows, including disabled members.
func history(path string, id int64, s *Snapshot) error {
	db, err := original(path)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := reserveHistory(db, s); err != nil {
		return err
	}
	for _, v := range []struct {
		name string
		out  *[]raw
	}{{"local_actors", &s.Actors}, {"local_squads", &s.Squads}} {
		var exists int
		if err = db.QueryRow("SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?", v.name).Scan(&exists); err != nil {
			return err
		}
		if exists == 0 {
			continue
		}
		rows, err := db.Query("SELECT id,body FROM " + v.name + " ORDER BY id")
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var key int64
			var b []byte
			if err := rows.Scan(&key, &b); err != nil {
				return err
			}
			var e entity
			if json.Unmarshal(b, &e) != nil || e.ID != key || e.TeamID != id {
				return mismatch
			}
			s.Next = max(s.Next, key+1)
			*v.out = append(*v.out, b)
		}
		if err = rows.Err(); err != nil {
			return err
		}
	}
	return nil
}
func Recover(dir, cache string) (Snapshot, error) {
	db, err := catalog(dir)
	if err != nil {
		return Snapshot{}, err
	}
	defer db.Close()
	var prior string
	err = db.QueryRow("SELECT id FROM profiles WHERE legacy=1").Scan(&prior)
	if err == nil {
		return Load(dir, prior)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return Snapshot{}, err
	}
	files, err := legacyFiles(dir)
	if err != nil {
		return Snapshot{}, err
	}
	if len(files) == 0 {
		return Snapshot{}, i18n.New("未发现旧工作区")
	}
	s := Snapshot{Profile: uuid.NewString(), Next: 2, Active: 1, Teams: []Team{{ID: 1, Name: "个人研发空间", Source: "local", Role: "owner", Prefix: "RM"}}, Actors: []raw{}, Squads: []raw{}, Workflows: []raw{}, Invites: []raw{}}
	for id, path := range files {
		if id != 1 {
			s.Teams = append(s.Teams, Team{ID: id, Name: fmt.Sprintf("恢复的团队 %d", id), Source: "local", Role: "owner", Prefix: "RM"})
		}
		s.Next = max(s.Next, id+1)
		if err := history(path, id, &s); err != nil {
			return Snapshot{}, err
		}
	}
	// Never attribute a legacy database to a browser team by matching
	// numbers, display names, or starter rosters. Only restore the selected tab.
	if active, err := strconv.ParseInt(cache, 10, 64); err == nil && files[active] != "" {
		s.Active = active
	}
	return persist(dir, s, nil, files)
}
