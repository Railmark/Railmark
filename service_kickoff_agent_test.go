//go:build unix

package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// This test uses the real desktop transport and temp directory, with a local
// executable fixture instead of a model subscription. It never uses a user's repository.
func TestKickoffBoundProvider(t *testing.T) {
	f := newLab(t, true)
	home := os.Getenv("HOME")
	script := `#!/bin/sh
set -eu
payload=$(cat)
while test "$1" != "--output-last-message"; do shift; done
case "$payload" in
 *railmark-ready*) result='{"reason":"railmark-ready"}' ;;
 *timeout*) result='{"title":"timeout","reason":"retry","steps":[{"role":"custom","title":"review","instructions":"check retry"}]}' ;;
 *) exit 2 ;;
esac
printf '%s' "$result" > "$2"
`
	dir := t.TempDir()
	mustLab(t, os.WriteFile(filepath.Join(dir, "codex"), []byte(script), 0700))
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	t.Setenv("HOME", home)
	a := &Automation{desk: f.d}
	ctx := t.Context()
	ref, err := a.KickoffTurn(ctx, "codex", "", "must not reach verification")
	mustLab(t, err)
	if len(ref) != 64 {
		t.Fatal("missing verification")
	}
	if _, err = a.KickoffTurn(ctx, "codex", "wrong", `{"input":"timeout"}`); err == nil {
		t.Fatal("accepted stale binding")
	}
	if _, err = a.KickoffTurn(ctx, "codex", ref, `{"input":"password=example"}`); err == nil {
		t.Fatal("accepted secret")
	}
	result, err := a.KickoffTurn(ctx, "codex", ref, `{"input":"timeout"}`)
	mustLab(t, err)
	if !json.Valid([]byte(result)) || !strings.Contains(result, "check retry") {
		t.Fatal("missing answer")
	}
	if len(a.AgentEvents("local", "test", 0)) != 0 || f.refs() != "" {
		t.Fatal("planning started execution")
	}
}
