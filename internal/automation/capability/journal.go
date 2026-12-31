package capability

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
	"railmark/internal/automation/store"
)

type Activity struct {
	Target     string `json:"target"`
	Capability string `json:"capability"`
	Status     string `json:"status"`
	Code       string `json:"code,omitempty"`
	At         string `json:"at"`
}

func Hash(parts ...any) string {
	encoded, _ := json.Marshal(parts)
	h := sha256.Sum256(encoded)
	return hex.EncodeToString(h[:])
}

func openJournal(data string) (*sql.DB, error) {
	r, err := store.Open(data, "automation", true)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	const name = "capabilities.sqlite3"
	file, err := r.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil && !errors.Is(err, os.ErrExist) {
		return nil, err
	}
	if err == nil {
		file.Close()
	}
	st, err := r.Lstat(name)
	if err != nil || !st.Mode().IsRegular() {
		return nil, Denied
	}
	path := filepath.ToSlash(filepath.Join(r.Name(), name))
	if path[0] != '/' {
		path = "/" + path
	}
	address := url.URL{Scheme: "file", Path: path, RawQuery: "mode=rw&_pragma=busy_timeout(2000)&_txlock=immediate"}
	db, err := sql.Open("sqlite", address.String())
	if err != nil {
		return nil, err
	}
	// One connection owns the temporary completion claims. A restarted broker
	// can inspect the durable log, but cannot finish a call from a dead process.
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS targets (
 scope TEXT, id TEXT, revision INTEGER, body TEXT, PRIMARY KEY(scope,id));
 CREATE TABLE IF NOT EXISTS usage (scope TEXT, run TEXT, calls INTEGER, PRIMARY KEY(scope,run));
 CREATE TABLE IF NOT EXISTS run_deadlines (scope TEXT, run TEXT, expiry INTEGER, PRIMARY KEY(scope,run));
 CREATE TABLE IF NOT EXISTS action_log (
 seq INTEGER PRIMARY KEY,scope TEXT, call TEXT UNIQUE, target TEXT, capability TEXT, status TEXT, code TEXT, stamp TEXT, effect TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS resources (id TEXT PRIMARY KEY, call TEXT, expires INTEGER);
 CREATE TEMP TABLE pending_calls(scope TEXT NOT NULL, call TEXT PRIMARY KEY);`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func (m *Broker) history(ctx context.Context) ([]Activity, error) {
	rows, err := m.db.QueryContext(ctx, "SELECT target,capability,status,code,stamp FROM action_log WHERE scope=? ORDER BY seq DESC LIMIT 64", m.scope)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Activity{}
	for rows.Next() {
		var a Activity
		if err = rows.Scan(&a.Target, &a.Capability, &a.Status, &a.Code, &a.At); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}
func timestamp() string { return time.Now().UTC().Format(time.RFC3339Nano) }

// A second grant for an existing run cannot reset its wall-clock budget.
func (m *Broker) deadline(ctx context.Context, key string) (time.Time, error) {
	var expiry int64
	if err := m.db.QueryRowContext(ctx, `INSERT INTO run_deadlines VALUES(?,?,unixepoch()+180)
	ON CONFLICT(scope,run) DO UPDATE SET expiry=expiry RETURNING expiry`, m.scope, key).Scan(&expiry); err != nil {
		return time.Time{}, Unavailable
	}
	until := time.Unix(expiry, 0).UTC()
	if !until.After(time.Now()) {
		return time.Time{}, Limit
	}
	return until, nil
}

// The durable row precedes any physical action. A crash after commit cannot
// turn the outcome into permission to repeat a possibly completed mutation.
func (m *Broker) begin(ctx context.Context, b Binding, r Request, run, effect, resource string) (string, error) {
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		return "", Unavailable
	}
	defer tx.Rollback()
	var rev int64
	if tx.QueryRow("SELECT revision FROM targets WHERE scope=? AND id=? AND body<>''", m.scope, b.ID).Scan(&rev) != nil || rev != b.Revision {
		return "", Denied
	}
	res, err := tx.Exec(`INSERT INTO usage VALUES(?,?,1) ON CONFLICT(scope,run) DO UPDATE SET calls=calls+1 WHERE calls<20`, m.scope, run)
	if err != nil {
		return "", Unavailable
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", Limit
	}
	id := uuid.NewString()
	if resource != "" {
		res, err = tx.Exec(`INSERT INTO resources VALUES(?,?,unixepoch()+60)
 ON CONFLICT(id) DO UPDATE SET call=excluded.call,expires=excluded.expires WHERE resources.expires<unixepoch()`, resource, id)
		if err != nil {
			return "", Unavailable
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return "", Busy
		}
	}
	status, code := "failed", "TIMEOUT"
	if effect != "" {
		status, code = "unknown", string(Unknown)
	}
	res, err = tx.Exec(`INSERT INTO action_log(scope,call,target,capability,status,code,stamp,effect)
 VALUES(?,?,?,?,?,?,?,NULLIF(?,'')) ON CONFLICT(effect) DO NOTHING`, m.scope, id, b.ID, r.Capability, status, code, timestamp(), effect)
	if err != nil {
		return "", Unavailable
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", Unknown
	}
	if _, err = tx.Exec("INSERT INTO temp.pending_calls(scope,call) VALUES(?,?)", m.scope, id); err != nil {
		return "", Unavailable
	}
	if tx.Commit() != nil {
		return "", Unavailable
	}
	return id, nil
}

func (m *Broker) finish(id string, status string, code Error) error {
	tx, err := m.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	claim, err := tx.Exec("DELETE FROM temp.pending_calls WHERE scope=? AND call=?", m.scope, id)
	if err != nil {
		return err
	}
	if n, err := claim.RowsAffected(); err != nil || n != 1 {
		return Stale
	}
	row, err := tx.Exec("UPDATE action_log SET status=?,code=? WHERE scope=? AND call=?", status, code, m.scope, id)
	if err != nil {
		return err
	}
	if n, err := row.RowsAffected(); err != nil || n != 1 {
		return Stale
	}
	if _, err = tx.Exec("DELETE FROM resources WHERE call=?", id); err != nil {
		return err
	}
	return tx.Commit()
}
func (m *Broker) record(r Request, status string, code Error) {
	if !key.MatchString(r.Target) || r.Capability == "" {
		return
	}
	_, _ = m.db.Exec("INSERT INTO action_log(scope,call,target,capability,status,code,stamp) VALUES(?,?,?,?,?,?,?)", m.scope, uuid.NewString(), r.Target, r.Capability, status, code, timestamp())
}
