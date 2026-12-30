package drivers

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"slices"

	"railmark/internal/automation/capability/contract"
)

type object = map[string]any

type mcp struct {
	*pipe
	id      int
	allowed map[string]mappedTool
	daemon  *privateDaemon
}

func (m *mcp) close() {
	if m.daemon != nil {
		defer m.daemon.close()
	}
	m.pipe.close()
}

func (m *mcp) invoke(ctx context.Context, method string, params object, dst any) error {
	m.id++
	call := object{"jsonrpc": "2.0", "id": m.id, "method": method, "params": params}
	var response struct {
		JSONRPC string
		ID      int
		Result  json.RawMessage
		Error   json.RawMessage
	}
	// Any unexpected server request, changed tool list or unrelated message
	// invalidates this connection, including during an in-flight operation.
	if m.exchange(ctx, call, &response) != nil || response.JSONRPC != "2.0" || response.ID != m.id ||
		response.Error != nil || len(response.Result) == 0 || json.Unmarshal(response.Result, dst) != nil {
		return failure
	}
	return nil
}

type toolReply struct {
	IsError           bool
	StructuredContent json.RawMessage
	Content           []struct{ Type, Text string }
}

func (m *mcp) rejectedOutsideManifest(r toolReply) bool {
	var reason struct {
		Code     string
		ExitCode int `json:"exit_code"`
	}
	if !r.IsError || json.Unmarshal(r.StructuredContent, &reason) != nil {
		return false
	}
	if reason.Code == "permission_denied" {
		return true
	}
	// In 0.73.7 the daemon proxy wraps a refusal in a generic invocation
	// error. A timeout or arbitrary error must never prove isolation.
	return m.daemon != nil && reason.Code == "tool_invocation_failed" && reason.ExitCode == 1 &&
		len(r.Content) == 1 && r.Content[0].Type == "text" &&
		r.Content[0].Text == "Permission denied: tool 'get_session' is outside the capability manifest"
}

func compatibleProperty(name string, raw json.RawMessage) bool {
	var prop struct {
		Type string
		Enum []string
	}
	if json.Unmarshal(raw, &prop) != nil {
		return false
	}
	switch name {
	case "target":
		return prop.Type == "object"
	case "window_id", "pid", "ui_tree_revision", "amount", "max_elements":
		return prop.Type == "integer"
	case "include_screenshot", "include_accessibility_tree", "prompt", "probe_direct_capture":
		return prop.Type == "boolean"
	case "delivery_mode":
		return prop.Type == "string" && slices.Contains(prop.Enum, "background")
	case "tree_format":
		return prop.Type == "string" && slices.Contains(prop.Enum, "elements")
	case "direction":
		return prop.Type == "string" && slices.Contains(prop.Enum, "up") && slices.Contains(prop.Enum, "down")
	case "element_token", "text", "query":
		return prop.Type == "string"
	}
	return false
}

func (m *mcp) tool(ctx context.Context, name string, args object, dst any) error {
	tool, ok := m.allowed[name]
	if !ok || tool.probeOnly || len(args) != len(tool.params) {
		return denied
	}
	for k := range args {
		if !slices.Contains(tool.params, k) {
			return denied
		}
	}
	var reply toolReply
	if m.invoke(ctx, "tools/call", object{"name": name, "arguments": args}, &reply) != nil || reply.IsError ||
		len(reply.StructuredContent) == 0 || reply.StructuredContent[0] != '{' ||
		json.Unmarshal(reply.StructuredContent, dst) != nil {
		return failure
	}
	return nil
}

func (m *mcp) check(ctx context.Context) error {
	// A side-effect-free, unlisted read must be refused by the actual runtime.
	var rejected toolReply
	if m.invoke(ctx, "tools/call", object{"name": "get_session", "arguments": object{}}, &rejected) != nil ||
		!m.rejectedOutsideManifest(rejected) {
		return denied
	}
	if runtime.GOOS == "darwin" {
		var permissions struct {
			Accessibility bool
			Source        struct {
				Direct      bool `json:"direct_runtime"`
				Attribution string
				PID         int
				BundleID    string `json:"bundle_id"`
				Executable  string
			}
		}
		if m.tool(ctx, "check_permissions", object{"prompt": false, "probe_direct_capture": false}, &permissions) != nil ||
			!permissions.Accessibility {
			return denied
		}
		src := permissions.Source
		if m.daemon != nil {
			if src.PID != m.daemon.pid || src.Attribution != "driver-daemon" || src.BundleID != "com.trycua.driver" ||
				src.Executable != m.daemon.binary {
				return denied
			}
		} else if !src.Direct {
			return denied
		}
	}
	return nil
}

func manifest(b contract.Binding, act, exact bool) []byte {
	allowed := []string{"start_session", "end_session", "check_permissions", "get_window_state"}
	if act {
		allowed = append(allowed, "click", "type_text", "scroll")
	}
	app := object{"windows": "all"}
	if runtime.GOOS == "darwin" {
		app["bundle_id"] = b.Endpoint
	} else {
		app["executable"] = b.Endpoint
	}
	resources := object{"apps": []object{app}, "desktop": object{"display": false}}
	if exact {
		c, err := desktopBinding(b)
		if err != nil {
			return nil
		}
		resources = object{"desktop": object{"display": false, "windows": []object{{"pid": c.PID, "window_id": c.WindowID}}}}
	}
	spec, _ := json.Marshal(object{"version": 3, "expires_after": "3m", "idle_timeout": "1m",
		"allow": object{"tools": allowed}, "resources": resources})
	return spec
}

func connectCua(ctx context.Context, b contract.Binding, bin, dir string, act bool) (*mcp, error) {
	path := filepath.Join(dir, "manifest.json")
	exact := driverApplication(bin)
	if exact && !matchesNativeApp(b) {
		return nil, denied
	}
	spec := manifest(b, act, exact)
	if len(spec) == 0 || os.WriteFile(path, spec, 0600) != nil {
		return nil, unavailable
	}
	env := append(runtimeEnv(), "CUA_DRIVER_PERMISSION_MODE=bounded",
		"CUA_DRIVER_CAPABILITY_MANIFEST_FILE="+path, "CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED=1", "DO_NOT_TRACK=1")
	args := []string{"mcp", "--direct", "--text-only"}
	daemon, err := startPrivateDaemon(ctx, bin, path)
	if err != nil {
		return nil, err
	}
	if exact != (daemon != nil) {
		if daemon != nil {
			daemon.close()
		}
		return nil, denied
	}
	if daemon != nil {
		args = []string{"mcp", "--socket", daemon.socket, "--text-only"}
	}
	p, err := startPipe(bin, dir, env, args...)
	if err != nil {
		if daemon != nil {
			daemon.close()
		}
		return nil, err
	}
	m := &mcp{pipe: p, daemon: daemon}
	if err = m.discover(ctx, approvedMapping(provider(b.Provider), act)); err == nil {
		err = m.check(ctx)
	}
	if err != nil {
		m.close()
		return nil, err
	}
	return m, nil
}

func verifyCua(ctx context.Context, b contract.Binding, bin, dir string) error {
	m, err := connectCua(ctx, b, bin, dir, b.Capability == "desktop.interact")
	if err == nil {
		m.close()
	}
	return err
}
