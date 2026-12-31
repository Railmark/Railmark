package database

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// Explicit LOCK TABLE requires table-wide permission, which a column-only
// reader must not need. Parse and rewrite a constant projection without ever
// executing it, then require our session's ACCESS SHARE locks on the target
// and its base. The locks survive statement close until transaction rollback.
func postgresTarget(ctx context.Context, tx *sql.Tx, c config) error {
	if err := check(ctx, tx, postgresAccess, c.Table, c.KeyColumn, c.ValueColumn); err != nil {
		return err
	}
	stmt, err := tx.PrepareContext(ctx, `SELECT 1 FROM ONLY public."`+c.Table+`" WHERE FALSE`)
	if err != nil {
		return denied
	}
	if err = stmt.Close(); err != nil {
		return err
	}
	var oid int64
	var kind string
	if err := tx.QueryRowContext(ctx, `SELECT oid, relkind FROM pg_class
		WHERE relnamespace='public'::regnamespace AND relname=$1 AND oid IN (`+heldRelations+`)`, c.Table).Scan(&oid, &kind); err != nil {
		return err
	}
	// A concurrent DDL operation may have won the race before the lock was
	// acquired. Validate the locked relation again before trusting the columns.
	if err := check(ctx, tx, postgresAccess, c.Table, c.KeyColumn, c.ValueColumn); err != nil {
		return err
	}
	if kind == "r" {
		return nil
	}
	if kind != "v" {
		return denied
	}
	var base string
	// pg_depend excludes pinned objects such as built-in functions. Check
	// the full projection below as well, never just the dependencies.
	if err := tx.QueryRowContext(ctx, simpleViewBase, oid, c.KeyColumn, c.ValueColumn).Scan(&base); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return denied
		}
		return err
	}
	if !identifier.MatchString(base) {
		return denied
	}
	if err := check(ctx, tx, postgresAccess, base, c.KeyColumn, c.ValueColumn); err != nil {
		return err
	}
	// search_path is pinned to pg_catalog. Compare the complete deparsed
	// definition, including its schema, column names and order. Unsupported
	// forms and unfamiliar server renderings are rejected without a lookup.
	var actual, expected string
	if err := tx.QueryRowContext(ctx, `SELECT pg_get_viewdef($1::oid, false),
		format('SELECT %I, %I FROM public.%I;', $2::text, $3::text, $4::text)`,
		oid, c.KeyColumn, c.ValueColumn, base).Scan(&actual, &expected); err != nil {
		return err
	}
	if strings.Join(strings.Fields(actual), " ") != expected {
		return denied
	}
	return nil
}

const heldRelations = `SELECT relation FROM pg_locks WHERE pid=pg_backend_pid()
	AND locktype='relation' AND granted AND mode='AccessShareLock'`

// The only acceptable underlying object is one public, unpartitioned heap
// without rewrite rules, RLS policies or inherited children. Both named
// columns must be direct dependencies of the view. Other columns or external
// dependencies (other relations, routines, casts, etc.) disqualify it.
const simpleViewBase = `SELECT b.relname
	FROM pg_class v
	JOIN pg_rewrite r ON r.ev_class=v.oid AND r.rulename='_RETURN' AND r.ev_type='1'
	JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid
	JOIN pg_class b ON d.refclassid='pg_class'::regclass AND b.oid=d.refobjid
	JOIN pg_attribute a ON a.attrelid=b.oid AND a.attnum=d.refobjsubid
	WHERE v.oid=$1 AND v.relkind='v' AND v.relnatts=2
	AND (SELECT count(*) FROM pg_options_to_table(v.reloptions)
	     WHERE option_name IN ('security_invoker','security_barrier') AND option_value::boolean)=2
	AND b.relnamespace='public'::regnamespace AND b.relkind='r'
	AND b.oid IN (` + heldRelations + `)
	AND NOT (b.relrowsecurity OR b.relhasrules OR b.relispartition OR b.relhassubclass)
	AND a.attname IN ($2,$3) AND NOT a.attisdropped AND a.attgenerated=''
	AND NOT EXISTS (
		SELECT 1 FROM pg_depend other
		WHERE other.classid=d.classid AND other.objid=r.oid
		AND (other.refclassid <> d.refclassid OR
			(other.refobjid<>v.oid AND (other.refobjid<>b.oid OR other.refobjsubid=0))))
	GROUP BY b.oid HAVING count(DISTINCT a.attname)=2
	AND (SELECT count(*) FROM pg_depend x JOIN pg_rewrite y ON x.objid=y.oid
	     WHERE x.classid='pg_rewrite'::regclass AND y.ev_class=$1 AND y.rulename='_RETURN'
	     AND x.refobjid=b.oid AND x.refclassid='pg_class'::regclass)=2`
