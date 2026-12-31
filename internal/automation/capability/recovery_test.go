package capability

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Re-exec this test in a disposable process so no deferred cleanup, in-memory
// lease or provider session can affect the next process's recovery decision.
func TestCapabilityJournalRecovery(t *testing.T) {
	if phase := os.Getenv("RAILMARK_TEST_CRASH_POINT"); phase != "" {
		writeInterruptedIntent(t, phase, os.Getenv("RAILMARK_TEST_CRASH_DIR"))
		return
	}
	for _, phase := range []string{"before_commit", "before_dispatch", "after_dispatch", "after_confirmation"} {
		t.Run(phase, func(t *testing.T) {
			dir := t.TempDir()
			child := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestCapabilityJournalRecovery$")
			child.Env = append(os.Environ(), "RAILMARK_TEST_CRASH_POINT="+phase, "RAILMARK_TEST_CRASH_DIR="+dir)
			output, err := child.CombinedOutput()
			var exit *exec.ExitError
			if !errors.As(err, &exit) || exit.ExitCode() != 37 {
				t.Fatalf("child did not reach crash point: %v %s", err, output)
			}
			resumed := new(fakeProvider)
			m := fakeBroker(t, resumed, dir, "team")
			secret, e := os.ReadFile(filepath.Join(dir, "fixture-grant"))
			if e != nil {
				t.Fatal(e)
			}
			if _, e = m.Take(string(secret), plan().Identity); e != Denied {
				t.Fatal("old authorization survived a restart")
			}
			_, markerErr := os.Stat(filepath.Join(dir, "fixture-effect"))
			dispatched := phase == "after_dispatch" || phase == "after_confirmation"
			if (markerErr == nil) != dispatched {
				t.Fatal("unexpected physical effect marker", markerErr)
			}
			want := 1 // the initial observation
			if phase != "before_commit" {
				want++
				var oldID string
				if e = m.db.QueryRow("SELECT call FROM action_log WHERE effect IS NOT NULL").Scan(&oldID); e != nil {
					t.Fatal(e)
				}
				if e = m.finish(oldID, "ok", ""); e != Stale {
					t.Fatalf("accepted old completion after restart: %v", e)
				}
			}
			usageIs(t, m, want)
			// Simulate elapsed lock timeout independently of the action deadline.
			if _, e = m.db.Exec("UPDATE resources SET expires=0"); e != nil {
				t.Fatal(e)
			}
			bindTest(t, m, "orders", 2)
			g := grantTest(t, m)
			if _, e = g.Invoke(t.Context(), "web.read", []byte(testRead)); e != nil {
				t.Fatal(e)
			}
			_, e = g.Invoke(t.Context(), "web.interact", []byte(testAct))
			if phase == "before_commit" {
				if e != nil || resumed.calls != 2 {
					t.Fatal("rolled back reservation failed to retry", resumed.calls, e)
				}
			} else if e != Unknown || resumed.calls != 1 {
				t.Fatal("duplicate action after restart", resumed.calls, e)
			}
			usageIs(t, m, 3)
			var status string
			if e = m.db.QueryRow("SELECT status FROM action_log WHERE effect IS NOT NULL").Scan(&status); e != nil {
				t.Fatal(e)
			}
			confirmed := phase == "after_confirmation" || phase == "before_commit"
			if (confirmed && status != "ok") || (!confirmed && status != "unknown") {
				t.Fatal("invalid recovery state", status)
			}
			for range 17 {
				if _, e = g.Invoke(t.Context(), "web.read", []byte(testRead)); e != nil {
					t.Fatal(e)
				}
			}
			if _, e = g.Invoke(t.Context(), "web.read", []byte(testRead)); e != Limit {
				t.Fatal("call limit reset", e)
			}
			usageIs(t, m, 20)
		})
	}
}
func usageIs(t *testing.T, m *Broker, want int) {
	t.Helper()
	var calls int
	if e := m.db.QueryRow("SELECT calls FROM usage WHERE scope=? AND run=?", m.scope, Hash(plan().Identity)).Scan(&calls); e != nil || calls != want {
		t.Fatal("usage", calls, "want", want, e)
	}
}

func writeInterruptedIntent(t *testing.T, phase, dir string) {
	t.Helper()
	if dir == "" || !filepath.IsAbs(dir) {
		t.Fatal("missing test directory")
	}
	provider := new(fakeProvider)
	m := fakeBroker(t, provider, dir, "team")
	b := bindTest(t, m, "orders", 0)
	g := grantTest(t, m)
	if e := os.WriteFile(filepath.Join(dir, "fixture-grant"), []byte(g.secret), 0600); e != nil {
		t.Fatal(e)
	}
	ctx := t.Context()
	if _, e := g.Invoke(ctx, "web.read", []byte(testRead)); e != nil {
		t.Fatal(e)
	}
	r, e := Parse([]byte(testAct), "web.interact")
	if e != nil {
		t.Fatal(e)
	}
	effect, e := g.action(ctx, b, &r)
	if e != nil {
		t.Fatal(e)
	}
	if phase == "before_commit" {
		if _, e = m.db.Exec(`CREATE TEMP TRIGGER fail_write BEFORE INSERT ON action_log
    BEGIN SELECT RAISE(ABORT, 'test interruption'); END`); e != nil {
			t.Fatal(e)
		}
	}
	id, e := m.begin(ctx, b, r, Hash(g.who), effect, resourceOf(b))
	if phase == "before_commit" {
		if e == nil || id != "" {
			t.Fatal("missing rollback")
		}
	} else if e != nil || id == "" {
		t.Fatal("missing reservation", e)
	}
	if phase == "after_dispatch" || phase == "after_confirmation" {
		if _, e = provider.Execute(ctx, b, r); e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(filepath.Join(dir, "fixture-effect"), []byte(id), 0600); e != nil {
			t.Fatal(e)
		}
	}
	if phase == "after_confirmation" {
		if e = m.finish(id, "ok", ""); e != nil {
			t.Fatal(e)
		}
	}
	os.Exit(37)
}

func TestCapabilityConfirmedResultCannotDowngrade(t *testing.T) {
	dir := t.TempDir()
	m := fakeBroker(t, new(fakeProvider), dir, "team")
	other := fakeBroker(t, new(fakeProvider), dir, "other")
	b := bindTest(t, m, "orders", 0)
	r, e := Parse([]byte(testAct), "web.interact")
	if e != nil {
		t.Fatal(e)
	}
	id, e := m.begin(t.Context(), b, r, Hash(plan().Identity), "effect", resourceOf(b))
	if e != nil {
		t.Fatal(e)
	}
	if e = other.finish(id, "ok", ""); e != Stale {
		t.Fatalf("cross-scope completion: %v", e)
	}
	var lockCount int
	if e = m.db.QueryRow("SELECT COUNT(*) FROM resources WHERE call=?", id).Scan(&lockCount); e != nil || lockCount != 1 {
		t.Fatalf("lost lock: count=%d err=%v", lockCount, e)
	}
	if e = m.finish(id, "ok", ""); e != nil {
		t.Fatal(e)
	}
	// A delayed cancellation must not invalidate the committed result.
	if e = m.finish(id, "unknown", Unknown); e != Stale {
		t.Fatalf("late completion: %v", e)
	}
	var status, code string
	if e = m.db.QueryRow("SELECT status,code FROM action_log WHERE call=?", id).Scan(&status, &code); e != nil || status != "ok" || code != "" {
		t.Fatalf("confirmed action was downgraded: status=%q code=%q err=%v", status, code, e)
	}
}
