//go:build desktopintegration

package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"railmark/internal/railmark"
)

// Loopback serves only the offline static export. The simulated WebView
// transport is a private pipe to this test process, never an HTTP API.
func TestDesktopProfileFlow(t *testing.T) {
	files := http.FileServer(http.Dir("out"))
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Use deterministic script and stylesheet types even when a Windows
		// runner has different file associations in the registry.
		switch filepath.Ext(r.URL.Path) {
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".css":
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		}
		files.ServeHTTP(w, r)
	}))
	defer server.Close()
	d := &Desk{}
	d.spaces.dir = t.TempDir()
	defer d.spaces.close()
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	runBridgeScript(t, ctx, d, "tests/browser/desktop-bridge.mjs", server.URL)
}

func TestWorkflowSQLiteQueue(t *testing.T) {
	f := newCodeFixture(t)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	runBridgeScript(t, ctx, f.desk, "tests/browser/workflow-sqlite-queue.mjs", f.order().SpaceKey, fmt.Sprint(f.id))
}

func runBridgeScript(t *testing.T, ctx context.Context, d *Desk, args ...string) {
	t.Helper()
	cmd := exec.CommandContext(ctx, "node", args...)
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	scanner := bufio.NewScanner(out)
	scanner.Buffer(nil, 4<<20)
	automation := &Automation{desk: d}
	defer func() {
		if automation.capabilities.current != nil {
			automation.capabilities.current.Close()
		}
	}()
	for scanner.Scan() {
		var req struct {
			ID     int
			Method string
			Args   []json.RawMessage
		}
		if err = json.Unmarshal(scanner.Bytes(), &req); err != nil {
			t.Fatal(err)
		}
		var value any
		var problem error
		switch req.Method {
		case "Automation.CapabilityCenter", "Automation.CompareCapabilityStatus":
			value, problem = invokeCapabilityTest(ctx, automation, req.Method, req.Args)
		default:
			value, problem = invokeTest(ctx, d, req.Method, req.Args)
		}
		var message string
		if problem != nil {
			message = problem.Error()
		}
		if err = json.NewEncoder(in).Encode(map[string]any{"id": req.ID, "value": value, "error": message}); err != nil {
			t.Fatal(err)
		}
	}
	if err = scanner.Err(); err != nil {
		t.Fatal(err)
	}
	if err = cmd.Wait(); err != nil {
		t.Fatal(err)
	}
}

func invokeTest(ctx context.Context, d *Desk, method string, args []json.RawMessage) (any, error) {
	str := func(i int) string { var s string; _ = json.Unmarshal(args[i], &s); return s }
	id := func(i int) int64 { var v int64; _ = json.Unmarshal(args[i], &v); return v }
	switch method {
	case "restart":
		d.spaces.close()
		return nil, nil
	case "Desk.Profiles":
		return d.Profiles()
	case "Desk.StartProfile":
		return d.StartProfile(str(0), str(1))
	case "Desk.SaveProfile":
		return d.SaveProfile(str(0))
	case "Desk.SelectSpace":
		return nil, d.SelectSpace(id(0), str(1))
	case "Desk.ReadPlanning":
		return d.ReadPlanning(ctx, id(0), str(1))
	case "Desk.SaveRequirement":
		var r railmark.SaveRequirementInput
		if err := json.Unmarshal(args[1], &r); err != nil {
			return nil, err
		}
		return d.SaveRequirement(ctx, id(0), r)
	case "Desk.Discussion":
		return d.Discussion(ctx, id(0), id(1), str(2))
	case "Tracker.LocalInbox":
		return (&Tracker{desk: d}).LocalInbox(ctx, str(0), id(1), id(2), str(3))
	case "Tracker.NotificationReady":
		return "", nil
	case "Tracker.NotificationStatus", "Tracker.SyncNotifications", "Tracker.NotificationTest":
		return "unsupported", nil
	case "Desk.Logs":
		return d.Logs(ctx, id(0), id(1))
	case "Desk.Appearance":
		return "system", nil
	case "GitOps.ConfigureGit":
		return nil, nil
	case "Automation.WorkflowRecord":
		return (&Automation{desk: d}).WorkflowRecord(ctx, str(0), str(1), id(2), str(3), str(4))
	case "Automation.Capabilities":
		return map[string]any{"providers": []any{}}, nil
	}
	return nil, errors.New("test bridge: unexpected " + method)
}
