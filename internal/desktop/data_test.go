package desktop

import (
	"os"
	"path/filepath"
	"testing"

	"railmark/internal/desktop/desktoptest"
	"railmark/internal/railmark"
)

func TestReopenDesktopData(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "用户 甲")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	d := &Desk{}
	d.Spaces.dir = dir
	desktoptest.Start(t, d, 9)
	profile := d.Spaces.profile
	if err := d.SelectSpace(9, d.Spaces.profile.Key(9)); err != nil {
		t.Fatal(err)
	}
	if _, err := d.SaveRequirement(t.Context(), 9, railmark.SaveRequirementInput{Title: "数据持久化", State: "todo"}); err != nil {
		t.Fatal(err)
	}
	d.Spaces.Close()
	if d.Spaces.Current() != nil {
		t.Fatal("closed store still active")
	}
	file := filepath.Join(dir, profile.Key(9)+".sqlite3")
	if err := os.Rename(file, file+".bak"); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(file+".bak", file); err != nil {
		t.Fatal(err)
	}
	defer d.Spaces.Close()
	if _, err := d.StartProfile("open", profile.Profile); err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{1, 9} {
		if err := d.SelectSpace(id, d.Spaces.profile.Key(id)); err != nil {
			t.Fatal(err)
		}
		ws, err := d.Workspace(t.Context())
		if err != nil || id == 1 && len(ws.Requirements) != 0 || id == 9 && (len(ws.Requirements) != 1 || ws.Requirements[0].Title != "数据持久化") {
			t.Fatal(err, id)
		}
	}
}
