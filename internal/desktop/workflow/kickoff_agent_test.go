//go:build unix

package workflow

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
	f := newCodeFixture(t)
	remote := t.TempDir()
	f.git(t, "init", "--bare", remote)
	f.git(t, "remote", "add", "origin", remote)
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
	checked(t, os.WriteFile(filepath.Join(dir, "codex"), []byte(script), 0700))
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	t.Setenv("HOME", home)
	a := New(f.ops)
	ctx := t.Context()
	ref, err := a.KickoffTurn(ctx, "codex", "", "must not reach verification")
	checked(t, err)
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
	checked(t, err)
	if !json.Valid([]byte(result)) || !strings.Contains(result, "check retry") {
		t.Fatal("missing answer")
	}
	if len(a.AgentEvents("local", "test", 0)) != 0 || f.git(t, "--git-dir="+remote, "for-each-ref", "--format=%(objectname) %(refname)") != "" {
		t.Fatal("planning started execution")
	}
	checked(t, os.WriteFile(filepath.Join(dir, "codex"), []byte(`#!/bin/sh
cat >/dev/null
echo '{"type":"turn.failed","error":{"message":"401 Unauthorized private-trace"}}'
exit 1
`), 0700))
	_, err = a.KickoffTurn(ctx, "codex", "", "")
	if err == nil || strings.Contains(err.Error(), "private-trace") ||
		(!strings.Contains(err.Error(), "认证失败") && !strings.Contains(strings.ToLower(err.Error()), "authentication")) {
		t.Fatalf("expected a redacted sign-in error, got %v", err)
	}
}
