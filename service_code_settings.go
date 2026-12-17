package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"runtime"

	"railmark/internal/automation"
	"railmark/internal/automation/workspace"
)

type codeSettings struct {
	TokenSave struct {
		Enabled bool
		Binary  string
	}
}

func loadCodeSettings(dir string) codeSettings {
	var c codeSettings
	path := filepath.Join(dir, "code-context.json")
	fi, err := os.Lstat(path)
	if err != nil || !fi.Mode().IsRegular() || fi.Size() > 16<<10 || (runtime.GOOS != "windows" && fi.Mode().Perm()&0077 != 0) {
		return c
	}
	f, err := os.Open(path)
	if err != nil {
		return c
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, 16<<10+1))
	if err != nil || len(raw) > 16<<10 || json.Unmarshal(raw, &c) != nil {
		return codeSettings{}
	}
	return c
}

func (c codeSettings) configure(t *automation.Task) {
	if c.TokenSave.Enabled {
		t.Code = workspace.TokenSave{Repository: t.Directory, Binary: c.TokenSave.Binary}
	}
}
