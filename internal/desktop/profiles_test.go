package desktop

import (
	"testing"

	"railmark/internal/desktop/desktoptest"
)

func TestDeskRequiresRegisteredIdentity(t *testing.T) {
	d := &Desk{}
	d.Spaces.dir = t.TempDir()
	defer d.Spaces.Close()
	if err := d.SelectSpace(108, ""); err == nil {
		t.Fatal("number-only selection accepted")
	}
	desktoptest.Start(t, d, 108)
	key := d.Spaces.profile.Key(108)
	if err := d.SelectSpace(108, key); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ReadPlanning(t.Context(), 108, `{"actors":[],"squads":[]}`); err == nil {
		t.Fatal("caller roster accepted")
	}
	if _, err := d.ReadPlanning(t.Context(), 108, key); err != nil {
		t.Fatal(err)
	}
	if err := d.SelectSpace(1, d.Spaces.profile.Key(1)); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ReadPlanning(t.Context(), 108, key); err == nil {
		t.Fatal("late read accepted")
	}
}
