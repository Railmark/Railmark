package verification

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"
)

type fixture struct {
	Plan
	obs           map[string]Observation
	revoked       bool
	failAfterRead bool
	now           time.Time
}

func (f *fixture) Current(ctx context.Context) (Plan, error) {
	if f.revoked {
		return Plan{}, ErrUnverified
	}
	return f.Plan, ctx.Err()
}

func (f *fixture) Read(ctx context.Context, p Plan, r Rule, s Source) (Observation, error) {
	if f.failAfterRead {
		f.revoked = true
	}
	return f.obs[s.Target], ctx.Err()
}

func testLedger(t *testing.T) (*Ledger, *fixture) {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	now := time.Date(2026, 12, 30, 10, 0, 0, 0, time.UTC)
	val := "private-value"
	f := &fixture{Plan: Plan{
		Scope:       Scope{"s1", 3, "r1", "tester", 1, strings.Repeat("d", 64), "test"},
		BuildDigest: strings.Repeat("b", 64),
		Products: []Product{{"p1", "backend", "20261230-1", strings.Repeat("c", 40), strings.Repeat("a", 64), 1},
			{"p2", "frontend", "20261230-2", strings.Repeat("c", 40), strings.Repeat("a", 64), 1}},
		Assertions: []Assertion{
			{Rule{"AC1V2", "compare", 1, "verifier", 1}, []Source{{"web", "page", 1}, {"database", "orders", 1}}, time.Minute, 4 * time.Second, "O-42", nil},
			{Rule{"AC1V2", "match", 1, "verifier", 1}, []Source{{"web", "page", 1}}, time.Minute, 4 * time.Second, "O-42", &val},
		},
	}, obs: map[string]Observation{}, now: now}
	for _, s := range f.Assertions[0].Sources {
		f.obs[s.Target] = Observation{s, s.Target, f.BuildDigest, "O-42", val, now, now, false, false}
	}
	l, err := Open(t.Context(), db, f)
	if err != nil {
		t.Fatal(err)
	}
	l.clock = func() time.Time { return f.now }
	return l, f
}

func TestAllAssertionsAndProductsRequired(t *testing.T) {
	ctx := t.Context()
	l, f := testLedger(t)
	for range 2 {
		receipts, err := l.Check(ctx)
		if err != nil || len(receipts) != 2 {
			t.Fatal(receipts, err)
		}
		outcome, err := l.Verdicts(ctx)
		if err != nil || outcome["AC1V2"] != Passed || outcome["AC1"] != "" {
			t.Fatal(outcome, err)
		}
	}
	var count int
	var body string
	if err := l.db.QueryRow("select count(*),group_concat(body) from capability_receipts").Scan(&count, &body); err != nil || count != 2 ||
		strings.Contains(body, "private-value") || strings.Contains(body, "O-42") {
		t.Fatal(count, err)
	}
	for _, cmd := range []string{"update capability_receipts set body='{}'", "delete from capability_receipts"} {
		if _, err := l.db.Exec(cmd); err == nil {
			t.Fatal("mutable evidence")
		}
	}
	f.Products[1].Revision++
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Inconclusive {
		t.Fatal(verdicts)
	}
	f.Products[1].Revision--
	f.now = f.now.Add(time.Minute)
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Inconclusive {
		t.Fatal(verdicts)
	}
}

func TestMissingOrWrongSourceLeavesUnmeasured(t *testing.T) {
	for name, edit := range map[string]func(*Observation){
		"old-window":       func(o *Observation) { o.Kind = "window" },
		"wrong-build":      func(o *Observation) { o.BuildDigest = strings.Repeat("a", 64) },
		"changed-target":   func(o *Observation) { o.Revision++ },
		"wrong-order":      func(o *Observation) { o.ObjectID = "O-43" },
		"stale":            func(o *Observation) { o.BusinessAt = o.BusinessAt.Add(-time.Hour) },
		"skew":             func(o *Observation) { o.BusinessAt = o.BusinessAt.Add(-5 * time.Second) },
		"no-business-time": func(o *Observation) { o.BusinessAt = time.Time{} },
		"duplicate":        func(o *Observation) { o.ID = "page" },
		"empty":            func(o *Observation) { o.Empty = true },
		"truncated":        func(o *Observation) { o.Truncated = true },
	} {
		t.Run(name, func(t *testing.T) {
			ctx := t.Context()
			l, f := testLedger(t)
			obs := f.obs["orders"]
			edit(&obs)
			f.obs["orders"] = obs
			receipts, err := l.Check(ctx)
			if err != nil || len(receipts) != 1 {
				t.Fatal(receipts, err)
			}
			if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Inconclusive {
				t.Fatal(verdicts)
			}
		})
	}
}

func TestFailureStickyAndRepair(t *testing.T) {
	ctx := t.Context()
	l, f := testLedger(t)
	obs := f.obs["orders"]
	wrong := obs
	wrong.Value = "other"
	f.obs["orders"] = wrong
	if _, err := l.Check(ctx); err != nil {
		t.Fatal(err)
	}
	obs.ID = "orders2"
	f.obs["orders"] = obs
	if _, err := l.Check(ctx); err != nil {
		t.Fatal(err)
	}
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Failed {
		t.Fatal(verdicts)
	}
	f.Round++
	f.Products[0].Artifact = "20261231-4"
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Failed {
		t.Fatal(verdicts)
	}
	f.Products[0].Digest = strings.Repeat("f", 64)
	f.BuildDigest = strings.Repeat("9", 64)
	for k, v := range f.obs {
		v.BuildDigest = f.BuildDigest
		v.ID += "new"
		f.obs[k] = v
	}
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Inconclusive {
		t.Fatal(verdicts)
	}
	if _, err := l.Check(ctx); err != nil {
		t.Fatal(err)
	}
	if verdicts, _ := l.Verdicts(ctx); verdicts["AC1V2"] != Passed {
		t.Fatal(verdicts)
	}
}

func TestRevocationAndInvalidPlans(t *testing.T) {
	l, f := testLedger(t)
	f.failAfterRead = true
	if _, err := l.Check(t.Context()); !errors.Is(err, ErrStale) {
		t.Fatal(err)
	}
	f.revoked, f.failAfterRead = false, false
	if verdicts, _ := l.Verdicts(t.Context()); verdicts["AC1V2"] != Inconclusive {
		t.Fatal(verdicts)
	}
	f.Products[0] = f.Products[1]
	if _, err := l.Check(t.Context()); !errors.Is(err, ErrUnverified) {
		t.Fatal(err)
	}
	if _, err := Open(t.Context(), l.db, nil); !errors.Is(err, ErrUnverified) {
		t.Fatal(err)
	}
}
