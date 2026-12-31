package drivers

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"railmark/internal/automation/capability/contract"
	"railmark/internal/testcli"
)

func TestMain(m *testing.M) {
	switch strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe") {
	case "cua-driver":
		mockCua()
		return
	case "ego-browser":
		if os.Args[1] == "--version" {
			fmt.Fprintln(os.Stderr, "ego-browser 0.6.6.28")
			return
		}
		p, _ := io.ReadAll(os.Stdin)
		if !bytes.Contains(p, []byte("https://orders.example.test/orders/O-42")) ||
			!bytes.Contains(p, []byte("redirect:'manual'")) || os.Getenv("DRIVER_PRIVATE") != "" {
			os.Exit(1)
		}
		fmt.Println(`RAILMARK_VIEW {"Loader":"1-2","Closed":true,"Field":{"status":"paid","role":"text"}}`)
		return
	}
	os.Exit(m.Run())
}

func mockCua() {
	if strings.Join(os.Args[1:], " ") != "mcp --direct --text-only" || os.Getenv("DRIVER_PRIVATE") != "" ||
		os.Getenv("CUA_DRIVER_PERMISSION_MODE") != "bounded" || os.Getenv("CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED") != "1" {
		os.Exit(2)
	}
	manifest, _ := os.ReadFile(os.Getenv("CUA_DRIVER_CAPABILITY_MANIFEST_FILE"))
	if !bytes.Contains(manifest, []byte(`"display":false`)) || bytes.Contains(manifest, []byte("clipboard")) {
		os.Exit(3)
	}
	scanner := bufio.NewScanner(os.Stdin)
	clicked := false
	for scanner.Scan() {
		var call struct {
			ID     int
			Method string
			Params struct {
				Name, Cursor string
				Arguments    object
			}
		}
		if json.Unmarshal(scanner.Bytes(), &call) != nil {
			os.Exit(4)
		}
		out := object{}
		switch call.Method {
		case "initialize":
			out = object{"protocolVersion": "2025-06-18", "serverInfo": object{"name": "cua-driver", "version": "0.73.7"}}
		case "notifications/initialized":
			continue
		case "tools/list":
			if call.Params.Cursor == "" {
				out = object{"nextCursor": "2", "tools": []object{{"name": "get_session"}, {"name": "run_script"}}}
			} else {
				var entries []object
				for _, n := range []string{"get_window_state", "check_permissions", "type_text", "scroll", "click"} {
					props := object{
						"delivery_mode": object{"type": "string", "enum": []string{"background", "foreground"}},
						"tree_format":   object{"type": "string", "enum": []string{"elements"}},
						"direction":     object{"type": "string", "enum": []string{"up", "down"}},
					}
					for kind, keys := range map[string]string{"integer": "pid window_id max_elements amount ui_tree_revision", "string": "query element_token text", "boolean": "include_screenshot include_accessibility_tree prompt probe_direct_capture"} {
						for _, k := range strings.Fields(keys) {
							props[k] = object{"type": kind}
						}
					}
					props["target"] = object{"type": "object"}
					entries = append(entries, object{"name": n, "inputSchema": object{"properties": props}})
				}
				out["tools"] = entries
			}
		case "tools/call":
			a := call.Params.Arguments
			data := object{}
			switch call.Params.Name {
			case "get_session":
				out["isError"] = true
				data["code"] = "permission_denied"
			case "check_permissions":
				if a["prompt"] != false || a["probe_direct_capture"] != false {
					os.Exit(5)
				}
				data = object{"accessibility": true, "source": object{"direct_runtime": true}}
			case "get_window_state":
				if a["pid"] != float64(12) || a["window_id"] != float64(34) || a["query"] != "Filter" || a["include_screenshot"] != false {
					os.Exit(6)
				}
				data = object{"pid": 12, "window_id": 34, "ui_tree_revision": 5, "elements": []object{
					{"label": "Filter", "value": clicked, "role": "AXCheckBox", "element_token": "s00000001:12"},
					{"label": "Filter secret", "value": "DO-NOT-RETURN", "role": "AXTextField"},
				}}
			case "click":
				if !bytes.Contains(manifest, []byte(`"click"`)) || a["element_token"] != "s00000001:12" || a["delivery_mode"] != "background" ||
					a["ui_tree_revision"] != float64(5) || a["x"] != nil {
					os.Exit(7)
				}
				data["effect"] = "applied"
				clicked = true
			default:
				os.Exit(8)
			}
			out["structuredContent"] = data
		default:
			os.Exit(9)
		}
		_ = json.NewEncoder(os.Stdout).Encode(object{"jsonrpc": "2.0", "id": call.ID, "result": out})
	}
}

func replaceCLI(t *testing.T, name string) {
	dir := t.TempDir()
	testcli.Home(t, dir)
	if err := testcli.InstallSelf(filepath.Join(dir, name)); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir)
	t.Setenv("DRIVER_PRIVATE", "must-not-forward")
}

func TestEgoContract(t *testing.T) {
	replaceCLI(t, "ego-browser")
	b := target()
	b.Capability = "web.read"
	d := New(b.Provider)
	if e := d.Verify(t.Context(), b); e != nil {
		t.Fatal(e)
	}
	first, e := d.Execute(t.Context(), b, readRequest(b))
	if e != nil || first.Snapshot != "" || !strings.Contains(first.Value, "paid") {
		t.Fatal(first, e)
	}
}

func appTarget() contract.Binding {
	app := "com.example.RailmarkTest"
	if runtime.GOOS != "darwin" {
		app, _ = os.Executable()
	}
	return contract.Binding{ID: "client", Provider: "cua-driver", Environment: "test", Verified: true, Capability: "desktop.interact", Endpoint: app,
		Config: `{"pid":12,"windowId":34,"region":"filter","label":"Filter"}`}
}

func TestCuaContract(t *testing.T) {
	replaceCLI(t, "cua-driver")
	b := appTarget()
	d := New(b.Provider)
	if e := d.Verify(t.Context(), b); e != nil {
		t.Fatal(e)
	}
	req := contract.Request{Version: 1, RunID: "test-cua", Target: b.ID, Capability: "desktop.observe", Input: []byte(`{"region":"filter"}`)}
	defer Close(req.RunID)
	first, e := d.Execute(t.Context(), b, req)
	if e != nil || first.Snapshot == "" || strings.Contains(first.Value, "DO-NOT-RETURN") {
		t.Fatal(first, e)
	}
	req.Capability = b.Capability
	req.Input, _ = json.Marshal(action{Action: "click", Snapshot: first.Snapshot, Ref: first.Ref})
	second, e := d.Execute(t.Context(), b, req)
	if e != nil || !strings.Contains(second.Value, "true") {
		t.Fatal(second, e)
	}
	if _, e = d.Execute(t.Context(), b, req); e != stale {
		t.Fatal(e)
	}
}

func TestInexactWindowRefused(t *testing.T) {
	cfg, _ := desktopBinding(appTarget())
	el := control{Role: "AXButton", Label: "Filter"}
	for _, state := range []tree{
		{PID: 13}, {Window: 99}, {Degraded: "unresolved"}, {Truncated: true}, {Elements: []control{el, el}},
		{Elements: []control{{Role: "AXSecureTextField", Label: "Filter"}}},
	} {
		if _, _, err := state.find(cfg); err != denied {
			t.Fatal(state, err)
		}
	}
}

func TestSchemaDrift(t *testing.T) {
	if compatibleProperty("delivery_mode", json.RawMessage(`{"type":"string","enum":["foreground"]}`)) ||
		compatibleProperty("pid", json.RawMessage(`{"type":"string"}`)) ||
		compatibleProperty("include_screenshot", nil) {
		t.Fatal("accepted incompatible MCP schema")
	}
}

func TestCuaProbeOnly(t *testing.T) {
	if os.Getenv("RAILMARK_CUA_PROBE") != "1" {
		t.Skip("optional MCP catalog and non-prompting permission check")
	}
	b := appTarget()
	err := New(b.Provider).Verify(t.Context(), b)
	if err != nil && err != denied {
		t.Fatal(err)
	}
	t.Log("metadata-only permission status", err)
}

func TestEgoProbeOnly(t *testing.T) {
	if os.Getenv("RAILMARK_EGO_PROBE") != "1" {
		t.Skip("optional version check only")
	}
	if err := New("ego").Verify(t.Context(), target()); err != nil {
		t.Fatal(err)
	}
}
