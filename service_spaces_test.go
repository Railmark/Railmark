package main

import (
	"railmark/internal/railmark"
	"testing"
)

func TestIsolateLocalTeams(t *testing.T) {
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	startTestDesk(t, d, 2, 22)
	defer d.spaces.close()
	ctx := t.Context()
	for _, id := range []int64{1, 22} {
		if err := d.SelectSpace(id, d.spaces.profile.Key(id)); err != nil {
			t.Fatal(err)
		}
		ws, err := d.Workspace(ctx)
		if err != nil || len(ws.Requirements) > 0 {
			t.Fatal(ws, err)
		}
		if _, err := d.SaveRequirement(ctx, id, railmark.SaveRequirementInput{Title: "退款", State: "todo"}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := d.SaveRequirement(ctx, 1, railmark.SaveRequirementInput{Title: "越权串写", State: "todo"}); err == nil {
		t.Fatal("stale team write accepted")
	}
	if _, err := d.ReadPlanning(ctx, 1, ""); err == nil {
		t.Fatal("old team read accepted")
	}
	if err := d.SelectSpace(1, d.spaces.profile.Key(1)); err != nil {
		t.Fatal(err)
	}
	ws, err := d.Workspace(ctx)
	if err != nil || len(ws.Requirements) != 1 {
		t.Fatal(ws, err)
	}
}

func TestDeskDiscussionIsolation(t *testing.T) {
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	startTestDesk(t, d, 2, 22)
	defer d.spaces.close()
	ctx := t.Context()
	const msg = `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"第一空间"}`
	var first int64
	for _, space := range []int64{1, 2} {
		if err := d.SelectSpace(space, d.spaces.profile.Key(space)); err != nil {
			t.Fatal(err)
		}
		id, err := d.SaveRequirement(ctx, space, railmark.SaveRequirementInput{Title: "同号需求", State: "todo"})
		if err != nil {
			t.Fatal(err)
		}
		if space == 1 {
			first = id
			if _, err = d.Discussion(ctx, space, id, msg); err != nil {
				t.Fatal(err)
			}
		} else if rows, err := d.Discussion(ctx, space, id, ""); err != nil || rows != "[]" || first != id {
			t.Fatal(rows, err)
		}
	}
	if _, err := d.Discussion(ctx, 1, first, msg); err == nil {
		t.Fatal("stale write allowed")
	}
	if err := d.SelectSpace(1, d.spaces.profile.Key(1)); err != nil {
		t.Fatal(err)
	}
	if rows, err := d.Discussion(ctx, 1, first, ""); err != nil || rows == "[]" {
		t.Fatal(rows, err)
	}
}
