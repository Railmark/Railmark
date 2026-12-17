package main

import (
	"os"
	"path/filepath"
	"railmark/internal/railmark"
	"testing"
)

func TestReopenDesktopData(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "用户 甲")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	d := &Desk{}
	d.spaces.dir = dir
	if err := d.SelectSpace(9); err != nil {
		t.Fatal(err)
	}
	if _, err := d.SaveRequirement(t.Context(), railmark.SaveRequirementInput{Title: "数据持久化", State: "todo"}); err != nil {
		t.Fatal(err)
	}
	d.spaces.close()
	if d.current() != nil {
		t.Fatal("closed store still active")
	}
	file := filepath.Join(dir, "railmark-team-9.sqlite3")
	if err := os.Rename(file, file+".bak"); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(file+".bak", file); err != nil {
		t.Fatal(err)
	}
	defer d.spaces.close()
	for _, id := range []int64{1, 9} {
		if err := d.SelectSpace(id); err != nil {
			t.Fatal(err)
		}
		ws, err := d.Workspace(t.Context())
		if err != nil || id == 1 && len(ws.Requirements) != 0 || id == 9 && (len(ws.Requirements) != 1 || ws.Requirements[0].Title != "数据持久化") {
			t.Fatal(err, id)
		}
	}
}
