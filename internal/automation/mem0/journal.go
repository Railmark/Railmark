package mem0

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

func digest(parts ...any) string {
	b, _ := json.Marshal(parts)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func validID(v string) bool {
	id, err := uuid.Parse(v)
	return err == nil && id != uuid.Nil && id.String() == v
}

type entry struct {
	Target         int64
	Source, Remote string
	Updated        int64
}

// No prompts, identities of people, answers, credentials or recalled text at rest.
// A blank remote ID is a durable in-flight write, including lost acknowledgements.
type journal struct{ *sql.DB }

func (a Adapter) journal(ctx context.Context, namespace string) (journal, error) {
	path := filepath.Join(a.Dir, "code-memory-"+namespace+".sqlite3")
	if f, err := os.Lstat(path); err == nil && !f.Mode().IsRegular() {
		return journal{}, failed
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return journal{}, err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.ExecContext(ctx, "PRAGMA busy_timeout = 1500"); err != nil {
		db.Close()
		return journal{}, err
	}
	if _, err = db.ExecContext(ctx, `create table if not exists deliveries(
 target integer not null,source text primary key,remote text not null,updated integer not null)`); err != nil {
		db.Close()
		return journal{}, err
	}
	return journal{db}, nil
}

func (j journal) targets(ctx context.Context, current int64) ([]int64, error) {
	rows, err := j.QueryContext(ctx, "select distinct target from deliveries where target<>?", current)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (j journal) load(ctx context.Context, target int64) (map[string]entry, error) {
	rows, err := j.QueryContext(ctx, "select target,source,remote,updated from deliveries where target=?", target)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	m := map[string]entry{}
	for rows.Next() {
		var v entry
		if err = rows.Scan(&v.Target, &v.Source, &v.Remote, &v.Updated); err != nil {
			return nil, err
		}
		m[v.Source] = v
	}
	return m, rows.Err()
}

func (j journal) reserve(ctx context.Context, target int64, key string) bool {
	result, err := j.ExecContext(ctx, `insert into deliveries values(?,?,'',?)
 on conflict(source) do update set updated=excluded.updated
 where remote='' and updated<excluded.updated-300`, target, key, time.Now().Unix())
	if err != nil {
		return false
	}
	n, err := result.RowsAffected()
	return err == nil && n == 1
}

func (j journal) acknowledge(ctx context.Context, key, id string) error {
	if !validID(id) {
		return failed
	}
	_, err := j.ExecContext(ctx, "update deliveries set remote=? where source=? and remote=''", id, key)
	return err
}

func (j journal) remove(ctx context.Context, key string) error {
	_, err := j.ExecContext(ctx, "delete from deliveries where source=?", key)
	return err
}
