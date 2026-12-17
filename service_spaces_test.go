package main

import (
	"railmark/internal/railmark"
	"testing"
)

func TestIsolateLocalTeams(t *testing.T) {
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	defer d.spaces.close()
	ctx := t.Context()
	for _, id := range []int64{1, 22} {
		if err := d.SelectSpace(id); err != nil {
			t.Fatal(err)
		}
		ws, err := d.Workspace(ctx)
		if err != nil || len(ws.Requirements) > 0 {
			t.Fatal(ws, err)
		}
		if _, err := d.SaveRequirement(ctx, railmark.SaveRequirementInput{Title: "退款", State: "todo"}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := d.ReadPlanning(ctx, 1, ""); err == nil {
		t.Fatal("old team read accepted")
	}
	if err := d.SelectSpace(1); err != nil {
		t.Fatal(err)
	}
	ws, err := d.Workspace(ctx)
	if err != nil || len(ws.Requirements) != 1 {
		t.Fatal(ws, err)
	}
}
