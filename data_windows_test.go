package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWindowsUserStorage(t *testing.T) {
	for _, user := range []string{"用户 甲", "用户 乙"} {
		profile := filepath.Join(t.TempDir(), user)
		t.Setenv("LOCALAPPDATA", profile)
		dir, err := desktopData()
		if err != nil || dir != filepath.Join(profile, "Railmark", "Data") {
			t.Fatal(dir, err)
		}
		if _, err := os.Stat(dir); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("LOCALAPPDATA", "")
	if _, err := desktopData(); err == nil {
		t.Fatal("unexpected relative fallback")
	}
}
