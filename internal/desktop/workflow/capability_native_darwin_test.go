package workflow

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	cap "railmark/internal/automation/capability"
	"railmark/internal/automation/capability/drivers"
)

const fixtureBundle = "org.railmark.OrderCheckFixture"

// Each test gets its own bundle and PID, but the fixture need only be linked once.
var fixtureImage = sync.OnceValues(func() ([]byte, error) {
	dir, err := os.MkdirTemp("", "railmark-appkit-build-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "OrderFixture")
	cc := exec.Command("/usr/bin/clang", "-fobjc-arc", "-framework", "Cocoa", filepath.Join("..", "..", "..", "tests", "native", "order-fixture.m"), "-o", path)
	if log, e := cc.CombinedOutput(); e != nil {
		return nil, fmt.Errorf("building fixture: %w %s", e, log)
	}
	return os.ReadFile(path)
})

// Creates its own AppKit application. Never search for or operate a pre-existing window.
func startCapabilityFixture(t *testing.T) cap.Binding {
	t.Helper()
	if os.Getenv("RAILMARK_NATIVE_E2E") != "1" {
		t.Skip("opt-in macOS AppKit test")
	}
	app := filepath.Join(t.TempDir(), "RailmarkOrderTest.app", "Contents")
	bin := filepath.Join(app, "MacOS", "OrderFixture")
	checked(t, os.MkdirAll(filepath.Dir(bin), 0700))
	info := `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
	<key>CFBundleIdentifier</key><string>` + fixtureBundle + `</string>
	<key>CFBundleExecutable</key><string>OrderFixture</string>
	<key>CFBundleName</key><string>Railmark Order Fixture</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>LSUIElement</key><true/></dict></plist>`
	checked(t, os.WriteFile(filepath.Join(app, "Info.plist"), []byte(info), 0600))
	image, e := fixtureImage()
	checked(t, e)
	checked(t, os.WriteFile(bin, image, 0700))
	if log, err := exec.CommandContext(t.Context(), "/usr/bin/codesign", "--force", "--sign", "-", "--timestamp=none", filepath.Dir(app)).CombinedOutput(); err != nil {
		t.Fatal(err, string(log))
	}
	cmd := exec.CommandContext(t.Context(), bin)
	cmd.Stderr = os.Stderr
	stdin, e := cmd.StdinPipe()
	checked(t, e)
	stdout, e := cmd.StdoutPipe()
	checked(t, e)
	checked(t, cmd.Start())
	t.Cleanup(func() {
		_ = stdin.Close()
		timer := time.AfterFunc(8*time.Second, func() { _ = cmd.Process.Kill() })
		_ = cmd.Wait()
		timer.Stop()
	})
	ready := make(chan int, 1)
	go func() {
		line, _ := bufio.NewReader(stdout).ReadString('\n')
		id, _ := strconv.Atoi(strings.TrimSpace(line))
		ready <- id
	}()
	var id int
	select {
	case id = <-ready:
	case <-time.After(60 * time.Second):
		t.Fatal("no AppKit window")
	}
	if id < 1 {
		t.Fatal("invalid fixture window")
	}
	return cap.Binding{ID: "native-state", Label: "Order review", Environment: "test", Endpoint: fixtureBundle,
		Provider: "cua-driver", Capability: "desktop.interact",
		Config: fmt.Sprintf(`{"pid":%d,"windowId":%d,"region":"state","label":"Order O-42"}`, cmd.Process.Pid, id)}
}

func TestCapabilityNativeCua(t *testing.T) {
	b := startCapabilityFixture(t)
	p := drivers.New(b.Provider)
	ctx := t.Context()
	if e := p.Verify(ctx, b); e != nil {
		t.Fatal("native permission or driver verification:", e)
	}
	b.Verified = true
	b.Revision = 1
	r := cap.Request{Version: 1, Capability: "desktop.observe", Target: b.ID, RunID: "native-review", Input: json.RawMessage(`{"region":"state"}`)}
	defer drivers.Close(r.RunID)
	state, e := p.Execute(ctx, b, r)
	if e != nil || !strings.Contains(state.Value, `"paid"`) {
		t.Fatal("read order:", e, state)
	}
	t.Log("Order O-42", state.Value)
	b.ID = "native-review"
	b.Config = strings.Replace(b.Config, "Order O-42", "Review O-42", 1)
	r.Target = b.ID
	before, e := p.Execute(ctx, b, r)
	if e != nil || before.Ref == "" {
		t.Fatal("read checkbox:", e, before)
	}
	click := r
	click.Capability = "desktop.interact"
	click.Input = json.RawMessage(fmt.Sprintf(`{"action":"click","snapshot":%q,"ref":%q}`, before.Snapshot, before.Ref))
	after, e := p.Execute(ctx, b, click)
	if e != nil || after.Value == before.Value {
		t.Fatal("checkbox action:", e, before, after)
	}
	if _, e = p.Execute(ctx, b, click); e == nil {
		t.Fatal("replayed old action")
	}
	verify, e := p.Execute(ctx, b, r)
	if e != nil || verify.Value != after.Value {
		t.Fatal("fresh read:", e, verify)
	}
	t.Log("confirmed toggle, refused replay", before.Value, "→", verify.Value)
}
