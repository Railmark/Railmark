package verification

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"time"

	_ "modernc.org/sqlite"
)

type Ledger struct {
	db    *sql.DB
	auth  Authority
	clock func() time.Time
}

// Open expects the device's private journal, never the user's query target.
func Open(ctx context.Context, db *sql.DB, auth Authority) (*Ledger, error) {
	if db == nil || auth == nil {
		return nil, ErrUnverified
	}
	_, err := db.ExecContext(ctx, `
      create table if not exists capability_receipts(
        id text primary key, plan text not null, body text not null, expires_at integer not null,
        content_key text not null
      );
      create index if not exists capability_receipt_plan on capability_receipts(plan);
      create index if not exists capability_content_key on capability_receipts(content_key);
      create trigger if not exists capability_immutable_update before update on capability_receipts
        begin select raise(abort,'immutable receipt'); end;
      create trigger if not exists capability_immutable_delete before delete on capability_receipts
        begin select raise(abort,'immutable receipt'); end;`)
	if err != nil {
		return nil, err
	}
	return &Ledger{db: db, auth: auth, clock: time.Now}, nil
}

func fingerprint(v any) string {
	body, _ := json.Marshal(v)
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}

// Retrying, changing the attempt ID or rebuilding identical content does not
// clear a failure. Retest only applies after a relevant product has changed.
func contentKey(scope Scope, products []Product) string {
	scope.Round = 0
	content := make([][3]string, 0, len(products))
	for _, p := range products {
		content = append(content, [3]string{p.Project, p.Group, p.Digest})
	}
	slices.SortFunc(content, func(a, b [3]string) int {
		return cmp.Or(cmp.Compare(a[0], b[0]), cmp.Compare(a[1], b[1]))
	})
	return fingerprint([]any{scope, content})
}

// Check never takes a verdict, assertion definition or raw observation from
// the caller. Incomplete data cannot become a passing receipt.
func (l *Ledger) Check(ctx context.Context) ([]Receipt, error) {
	plan, err := l.auth.Current(ctx)
	if err != nil || !validPlan(plan) {
		return nil, ErrUnverified
	}
	hash := fingerprint(plan)
	records := make([]Receipt, 0, len(plan.Assertions))
	for _, rule := range plan.Assertions {
		r, err := evaluate(ctx, l.auth, plan, rule, l.clock)
		if err != nil {
			if errors.Is(err, ErrUnverified) {
				continue
			}
			return nil, err
		}
		r.ReceiptID = fingerprint(r)
		records = append(records, r)
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	current, err := l.auth.Current(ctx)
	if err != nil || hash != fingerprint(current) || hash != fingerprint(plan) {
		return nil, ErrStale
	}
	tx, err := l.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	for _, r := range records {
		if !r.expiresAt.After(l.clock()) {
			return nil, ErrUnverified
		}
		body, err := json.Marshal(r)
		if err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `insert into capability_receipts(id,plan,body,expires_at,content_key)
          values(?,?,?,?,?) on conflict(id) do nothing`, r.ReceiptID, hash, string(body), r.expiresAt.UnixNano(), contentKey(plan.Scope, plan.Products)); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return records, nil
}

func matches(r Receipt, plan Plan) bool {
	id := r.ReceiptID
	r.ReceiptID = ""
	return r.Version == 1 && id == fingerprint(r) && r.Scope == plan.Scope && r.BuildDigest == plan.BuildDigest &&
		slices.Equal(r.Products, plan.Products) && (r.Status == Passed || r.Status == Failed)
}

// Verdicts rechecks the current authority, rather than accepting old JSON or
// the latest successful call. A failed assertion dominates the entire round.
func (l *Ledger) Verdicts(ctx context.Context) (map[string]string, error) {
	p, err := l.auth.Current(ctx)
	if err != nil || !validPlan(p) {
		return nil, ErrUnverified
	}
	hash := fingerprint(p)
	basis := contentKey(p.Scope, p.Products)
	rows, err := l.db.QueryContext(ctx, "select plan,body,expires_at from capability_receipts where content_key=?", basis)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	failed := map[string]bool{}
	passed := map[Rule]bool{}
	for rows.Next() {
		var body, storedPlan string
		var expiry int64
		if err := rows.Scan(&storedPlan, &body, &expiry); err != nil {
			return nil, err
		}
		var r Receipt
		if json.Unmarshal([]byte(body), &r) != nil || contentKey(r.Scope, r.Products) != basis {
			return nil, ErrStale
		}
		if storedPlan != hash {
			if r.Status == Failed {
				failed[r.Tag] = true
			}
			continue
		}
		if !matches(r, p) {
			return nil, ErrStale
		}
		if r.Status == Failed {
			failed[r.Tag] = true
		} else if l.clock().UnixNano() < expiry {
			passed[r.Rule] = true
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	statuses := map[string]string{}
	for _, a := range p.Assertions {
		switch {
		case failed[a.Tag]:
			statuses[a.Tag] = Failed
		case !passed[a.Rule] || statuses[a.Tag] == Inconclusive:
			statuses[a.Tag] = Inconclusive
		default:
			statuses[a.Tag] = Passed
		}
	}
	current, err := l.auth.Current(ctx)
	if err != nil || fingerprint(current) != hash {
		return nil, ErrStale
	}
	return statuses, ctx.Err()
}
