// Package database looks up one approved value using one bound object key.
// The binding owns all identifiers. Model input is never SQL or a DSN.
package database

import (
	"context"
	"database/sql"
	"encoding/json/v2"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"railmark/internal/automation/capability/contract"
	"railmark/internal/automation/evidence"
)

const (
	invalid = contract.Error("INVALID_INPUT")
	denied  = contract.Error("SCOPE_DENIED")
	timeout = 10 * time.Second
)

var (
	identifier = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]{0,62}$`)
	templateID = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)
	objectID   = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,127}$`)
	sensitive  = regexp.MustCompile(`(?i)password|passphrase|passwd|credential|secret|token|private_?key|api_?key|cookie|authorization`)
)

type config struct {
	Database    string `json:"database"`
	User        string `json:"user"`
	Table       string `json:"table"`
	KeyColumn   string `json:"keyColumn"`
	ValueColumn string `json:"valueColumn"`
	Template    string `json:"template"`
	Parameter   string `json:"parameter"`
}

type provider string

func New(driver string) contract.Provider { return provider(driver) }

func (p provider) parse(b contract.Binding) (config, error) {
	var c config
	if b.Capability != "db.read" || b.Provider != string(p) || b.ID == "" {
		return c, denied
	}
	if len(b.Config) > 4096 || len(b.Endpoint) > 4096 || len(b.Secret) > 4096 ||
		strings.ContainsRune(b.Secret, 0) || json.Unmarshal([]byte(b.Config), &c, json.RejectUnknownMembers(true)) != nil {
		return c, invalid
	}
	if c.Template == "" {
		c.Template = "order-status"
	}
	if c.Parameter == "" {
		c.Parameter = "orderId"
	}
	if !templateID.MatchString(c.Template) || !identifier.MatchString(c.Parameter) || len(c.Parameter) > 48 ||
		!identifier.MatchString(c.Table) || !identifier.MatchString(c.KeyColumn) || !identifier.MatchString(c.ValueColumn) ||
		strings.EqualFold(c.KeyColumn, c.ValueColumn) {
		return c, invalid
	}
	if sensitive.MatchString(c.ValueColumn) || sensitive.MatchString(c.KeyColumn) {
		return c, denied
	}
	switch p {
	case "sqlite":
		if c.User != "" || c.Database != "" || b.Secret != "" {
			return c, invalid
		}
	case "mysql", "postgres":
		if !identifier.MatchString(c.User) || !identifier.MatchString(c.Database) || b.Secret == "" {
			return c, invalid
		}
	default:
		return c, denied
	}
	return c, nil
}

func (p provider) Verify(ctx context.Context, b contract.Binding) error {
	c, err := p.parse(b)
	if err != nil {
		return err
	}
	_, err = p.run(ctx, b, c, "")
	return err
}

func (p provider) Execute(ctx context.Context, b contract.Binding, r contract.Request) (contract.Observation, error) {
	var empty contract.Observation
	if !b.Verified || r.Capability != "db.read" || r.Target != b.ID || r.Version != 1 {
		return empty, denied
	}
	c, err := p.parse(b)
	if err != nil {
		return empty, err
	}
	var input struct {
		Query  string            `json:"query"`
		Params map[string]string `json:"params"`
	}
	if len(r.Input) > 2048 || json.Unmarshal(r.Input, &input, json.RejectUnknownMembers(true)) != nil ||
		len(input.Params) != 1 || !objectID.MatchString(input.Params[c.Parameter]) {
		return empty, invalid
	}
	if input.Query != c.Template || evidence.Sensitive(input.Params[c.Parameter]) {
		return empty, denied
	}
	return p.run(ctx, b, c, input.Params[c.Parameter])
}

// Verify and Execute always use a new read-only transaction. Recheck the
// account and table each time, even if the UI has already verified the binding.
func (p provider) run(parent context.Context, b contract.Binding, c config, key string) (out contract.Observation, err error) {
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	defer func() {
		switch {
		case ctx.Err() != nil:
			err = ctx.Err()
		case err != nil && !errors.Is(err, denied) && !errors.Is(err, invalid):
			// Driver diagnostics can contain host names, file paths or query text.
			err = contract.Error("PROVIDER_ERROR")
		}
		if err != nil {
			out = contract.Observation{}
		}
	}()
	if err = ctx.Err(); err != nil {
		return out, err
	}
	db, err := p.open(b, c)
	if err != nil {
		return out, err
	}
	defer db.Close()
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if err = p.checkAccess(ctx, tx, c); err != nil || key == "" {
		return out, err
	}
	return p.lookup(ctx, tx, c, key)
}

func (p provider) lookup(ctx context.Context, tx *sql.Tx, c config, key string) (contract.Observation, error) {
	var out contract.Observation
	// Keep the ordinary equality predicate indexable, then separately check
	// the exact text so case-insensitive and numeric comparisons cannot admit
	// a different object id.
	rows, err := tx.QueryContext(ctx, p.query(c), key, key)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	if !rows.Next() {
		return contract.Observation{Empty: true}, rows.Err()
	}
	var size sql.NullInt64
	var value sql.NullString
	if err = rows.Scan(&size, &value); err != nil {
		return out, err
	}
	if rows.Next() {
		return contract.Observation{Truncated: true}, nil
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	if !size.Valid {
		return contract.Observation{Empty: true}, nil
	}
	if !value.Valid || size.Int64 > 8192 || len(value.String) > 8192 {
		return contract.Observation{Truncated: true}, nil
	}
	if !utf8.ValidString(value.String) || evidence.PrivateText(value.String) || strings.ContainsRune(value.String, 0) {
		return out, denied
	}
	result, err := json.Marshal(map[string]string{"status": value.String})
	if err != nil {
		return out, err
	}
	out.Value = string(result)
	return out, nil
}

// Cap the cell before returning it to Go. LIMIT 2 distinguishes a unique
// match from ambiguous data without returning an arbitrary first row.
func (p provider) query(c config) string {
	q := func(id string) string {
		if p == "mysql" {
			return "\x60" + id + "\x60"
		}
		return `"` + id + `"`
	}
	table, key, col := q(c.Table), q(c.KeyColumn), q(c.ValueColumn)
	value := "CAST(" + col + " AS TEXT)"
	size := "length(CAST(" + col + " AS BLOB))"
	filter := key + " = ? AND CAST(" + key + " AS TEXT) COLLATE BINARY = ?"
	switch p {
	case "postgres":
		table = "ONLY public." + table
		size = "octet_length(" + value + ")"
		filter = key + ` = $1 AND CAST(` + key + ` AS TEXT) COLLATE "C" = $2`
	case "mysql":
		value = "CAST(" + col + " AS CHAR CHARACTER SET utf8mb4)"
		size = "OCTET_LENGTH(" + value + ")"
		filter = key + " = ? AND CAST(" + key + " AS BINARY) = CAST(? AS BINARY)"
	}
	return "SELECT " + size + ", CASE WHEN " + size + " <= 8192 THEN " + value + " END FROM " + table + " WHERE " + filter + " LIMIT 2"
}
