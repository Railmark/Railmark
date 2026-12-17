package main

import (
	"encoding/json"
	"fmt"
	"railmark/internal/spaces"
	"testing"
)

func startTestDesk(t *testing.T, d *Desk, ids ...int64) {
	t.Helper()
	teams := []spaces.Team{{ID: 1, Name: "个人空间", Role: "owner", Source: "local"}}
	for _, id := range ids {
		if id != 1 {
			teams = append(teams, spaces.Team{ID: id, Name: fmt.Sprint(id), Role: "owner", Source: "local"})
		}
	}
	items := []json.RawMessage{}
	raw, err := json.Marshal(spaces.Snapshot{Active: 1, Next: 120, Teams: teams, Actors: items, Squads: items, Invites: items, Workflows: items})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.StartProfile("create", string(raw)); err != nil {
		t.Fatal(err)
	}
}
func TestDeskRequiresRegisteredIdentity(t *testing.T) {
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	defer d.spaces.close()
	if err := d.SelectSpace(108, ""); err == nil {
		t.Fatal("number-only selection accepted")
	}
	startTestDesk(t, d, 108)
	key := d.spaces.profile.Key(108)
	if err := d.SelectSpace(108, key); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ReadPlanning(t.Context(), 108, `{"actors":[],"squads":[]}`); err == nil {
		t.Fatal("caller roster accepted")
	}
	if _, err := d.ReadPlanning(t.Context(), 108, key); err != nil {
		t.Fatal(err)
	}
	if err := d.SelectSpace(1, d.spaces.profile.Key(1)); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ReadPlanning(t.Context(), 108, key); err == nil {
		t.Fatal("late read accepted")
	}
}
