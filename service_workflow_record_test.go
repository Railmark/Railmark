package main

import (
	"fmt"
	"testing"
)

func TestWorkflowRecord(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	key := f.order().SpaceKey
	id := fmt.Sprint("req:", f.id)
	ctx := t.Context()
	if _, e := a.WorkflowRecord(ctx, "wrong", id, 0, "{}", ""); e == nil {
		t.Fatal("foreign space")
	}
	for i, body := range []string{`{"policy":{}}`, `{"policy":{},"job":{"status":"running"}}`} {
		r, e := a.WorkflowRecord(ctx, key, id, int64(i), body, "")
		checked(t, e)
		if r.Revision != int64(i+1) {
			t.Fatal(r)
		}
		if _, e = a.WorkflowRecord(ctx, key, id, int64(i), "{}", ""); e == nil {
			t.Fatal("stale writer")
		}
		got, e := a.WorkflowRecord(ctx, key, id, 0, "", "")
		checked(t, e)
		if got.Body != body || got.Revision != r.Revision {
			t.Fatal(got)
		}
	}
}

func TestWorkflowRecordReopen(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	s := &f.desk.spaces
	key := s.profile.Key(s.active)
	id := fmt.Sprint("req:", f.id)
	ctx := t.Context()
	const body = `{"policy":{},"job":{"status":"running","label":"并行研发"}}`
	_, err := a.WorkflowRecord(ctx, key, id, 0, body, "")
	checked(t, err)
	checked(t, s.stores[s.active].Close())
	delete(s.stores, s.active)
	checked(t, f.desk.SelectSpace(s.active, key))
	got, err := a.WorkflowRecord(ctx, key, id, 0, "", "")
	checked(t, err)
	if got.Body != body || got.Revision != 1 {
		t.Fatal(got)
	}
}

func TestWorkflowRecordLease(t *testing.T) {
	f := newCodeFixture(t)
	a := &Automation{desk: f.desk}
	key, id := f.order().SpaceKey, fmt.Sprint("req:", f.id)
	call := func(rev int64, body, owner string, ok bool) int64 {
		t.Helper()
		row, err := a.WorkflowRecord(t.Context(), key, id, rev, body, owner)
		if (err == nil) != ok {
			t.Fatalf("owner=%s revision=%d err=%v", owner, rev, err)
		}
		return row.Revision
	}
	const queued = `{"policy":{},"job":{"id":"one","status":"queued"}}`
	const running = `{"policy":{},"job":{"id":"one","status":"running"}}`
	const rival = `{"policy":{},"job":{"id":"two","status":"queued"}}`
	rev := call(0, queued, "one", true)
	rev = call(rev, running, "one", true)
	row, err := a.WorkflowRecord(t.Context(), key, id, 0, "", "")
	checked(t, err)
	if !row.Locked || row.Revision != rev {
		t.Fatal(row)
	}
	call(rev, rival, "two", false)
	call(rev, "{}", "", false)
	call(0, "", "two", false)
	call(0, "", "one", true)
	rev = call(rev, "{}", "one", true)
	rev = call(rev, rival, "two", true)
	call(rev, running, "one", false)
	rev = call(rev, `{"job":{"id":"two","status":"interrupted"}}`, "two", true)
	call(rev, "{}", "", true)
}
