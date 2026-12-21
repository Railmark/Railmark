package railmark

import (
	"path/filepath"
	"testing"
)

func TestWorkflowLeaseExpiry(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lease.sqlite3")
	open := func() *Store {
		s, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { s.Close() })
		return s
	}
	first, second := open(), open()
	ctx := t.Context()
	const key = "line:test"
	const jobA = `{"job":{"id":"A","status":"queued"}}`
	const jobB = `{"job":{"id":"B","status":"queued"}}`
	row, err := first.WorkflowRecord(ctx, key, 0, jobA, "A")
	if err != nil {
		t.Fatal(err)
	}
	if probe, e := second.WorkflowRecord(ctx, key, -1, "", ""); e != nil || !probe.Locked || probe.Revision != row.Revision || probe.Body != "" {
		t.Fatal(probe, e)
	}
	if _, err = second.WorkflowRecord(ctx, key, row.Revision, jobB, "B"); err == nil {
		t.Fatal("two owners")
	}
	if _, err = first.db.Exec("UPDATE workflow_leases SET expires_at=0"); err != nil {
		t.Fatal(err)
	}
	if _, err = first.WorkflowRecord(ctx, key, 0, "", "A"); err == nil {
		t.Fatal("expired heartbeat revived owner")
	}
	row, err = second.WorkflowRecord(ctx, key, row.Revision, jobB, "B")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = first.WorkflowRecord(ctx, key, row.Revision, "{}", "A"); err == nil {
		t.Fatal("expired writer")
	}
	if _, err = second.WorkflowRecord(ctx, key, row.Revision, "{}", "B"); err != nil {
		t.Fatal(err)
	}
}
