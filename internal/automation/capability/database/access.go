package database

import (
	"context"
	"database/sql"
	"regexp"
	"strings"
)

// All verification queries inspect metadata only. The caller cannot provide a
// function, expression, view definition or SQL fragment for either column.
func (p provider) checkAccess(ctx context.Context, tx *sql.Tx, c config) error {
	switch p {
	case "sqlite":
		if strings.HasPrefix(strings.ToLower(c.Table), "sqlite_") {
			return denied
		}
		var readonly, safe int
		if err := tx.QueryRowContext(ctx, "PRAGMA query_only").Scan(&readonly); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, "PRAGMA trusted_schema").Scan(&safe); err != nil {
			return err
		}
		if readonly != 1 || safe != 0 {
			return denied
		}
		return check(ctx, tx, `SELECT
			EXISTS(SELECT 1 FROM pragma_table_list WHERE schema='main' AND type='table' AND name=?)
			AND 2=(SELECT count(*) FROM pragma_table_xinfo(?, 'main') WHERE name IN (?,?) AND hidden=0)`,
			c.Table, c.Table, c.KeyColumn, c.ValueColumn)
	case "postgres":
		return postgresTarget(ctx, tx, c)
	case "mysql":
		if err := mysqlAccess(ctx, tx); err != nil {
			return err
		}
		return check(ctx, tx, `SELECT COUNT(*) = 2 FROM information_schema.columns c
			JOIN information_schema.tables t ON c.table_schema=t.table_schema AND c.table_name=t.table_name
			WHERE c.table_schema=DATABASE() AND c.table_name=? AND t.table_type='BASE TABLE'
			AND c.column_name IN (?,?) AND c.generation_expression=''
			AND c.data_type IN ('char','varchar','text','tinytext','smallint','integer','int','bigint','tinyint','enum','mediumint')`,
			c.Table, c.KeyColumn, c.ValueColumn)
	default:
		return denied
	}
}

func check(ctx context.Context, tx *sql.Tx, query string, args ...any) error {
	var ok bool
	if err := tx.QueryRowContext(ctx, query, args...).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return denied
	}
	return nil
}

// Refuse accounts with elevated or write privileges, including grants from
// PUBLIC and inherited roles. Restrict the template to plain scalar columns.
const postgresAccess = `SELECT
	current_setting('transaction_read_only')='on'
	AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND
	  (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
	AND NOT has_database_privilege(current_database(),'CREATE')
	AND NOT has_schema_privilege('public','CREATE')
	AND NOT EXISTS (
	  SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
	  WHERE c.relkind IN ('r','v','p','f') AND ns.nspname NOT IN ('pg_catalog','information_schema')
	  AND (has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
	    OR has_any_column_privilege(c.oid,'INSERT,UPDATE')))
	AND 2 = (SELECT count(*) FROM pg_attribute a
	  JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
	  WHERE ns.nspname='public' AND c.relname=$1 AND c.relkind IN ('r','v')
	  AND a.attname IN ($2,$3) AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated=''
	  AND a.atttypid IN ('text'::regtype,'varchar'::regtype,'int2'::regtype,'int4'::regtype,
	    'int8'::regtype,'uuid'::regtype,'bool'::regtype)
	  AND has_column_privilege(c.oid,a.attnum,'SELECT'))`

// MySQL SHOW GRANTS exposes role memberships and every level of grant. Accept
// only plain USAGE and SELECT grants; unfamiliar or composite grants fail closed.
var columnGrant = regexp.MustCompile("^SELECT \\(\x60?[A-Za-z0-9_]+\x60?(, \x60?[A-Za-z0-9_]+\x60?)*\\)$")

func grantAllowed(grant string) bool {
	if !strings.HasPrefix(grant, "GRANT ") || strings.Contains(grant, " WITH ") {
		return false
	}
	kind, rest, ok := strings.Cut(strings.TrimPrefix(grant, "GRANT "), " ON ")
	return ok && strings.Contains(rest, " TO ") && (kind == "USAGE" || kind == "SELECT" || columnGrant.MatchString(kind))
}

func mysqlAccess(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, "SHOW GRANTS FOR CURRENT_USER()")
	if err != nil {
		return err
	}
	defer rows.Close()
	seen := false
	for rows.Next() {
		var grant string
		if err = rows.Scan(&grant); err != nil {
			return err
		}
		if !grantAllowed(grant) {
			return denied
		}
		seen = true
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if !seen {
		return denied
	}
	return nil
}
