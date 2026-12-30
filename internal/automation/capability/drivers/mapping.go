package drivers

import (
	"context"
	"encoding/json"
	"slices"
)

type mappedTool struct {
	params     []string
	compatible func(string, json.RawMessage) bool
	probeOnly  bool
}

// Mappings are compiled into the adapter. Discovery can only narrow access.
// This descriptor deliberately has no executable, arguments or runtime loader.
type stdioMapping struct {
	server, version, protocol string
	tools                     map[string]mappedTool
}

func approvedMapping(id provider, act bool) stdioMapping {
	if id != "cua-driver" {
		return stdioMapping{}
	}
	required := map[string][]string{
		"get_window_state":  {"pid", "window_id", "query", "include_screenshot", "tree_format", "max_elements", "include_accessibility_tree"},
		"check_permissions": {"prompt", "probe_direct_capture"},
	}
	if act {
		for _, name := range []string{"click", "type_text", "scroll"} {
			required[name] = []string{"target", "element_token", "ui_tree_revision", "delivery_mode"}
		}
		required["type_text"] = append(required["type_text"], "text")
		required["scroll"] = append(required["scroll"], "direction", "amount")
	}

	tools := map[string]mappedTool{"get_session": {probeOnly: true}}
	for n, fields := range required {
		tools[n] = mappedTool{params: fields, compatible: compatibleProperty}
	}
	return stdioMapping{"cua-driver", "0.73.7", "2025-06-18", tools}
}

func (m *mcp) discover(ctx context.Context, mapping stdioMapping) error {
	m.allowed = nil
	if mapping.server == "" || mapping.version == "" || mapping.protocol == "" || len(mapping.tools) == 0 {
		return unavailable
	}
	version := mapping.protocol
	var hello struct {
		ProtocolVersion string
		ServerInfo      struct{ Name, Version string }
	}
	if m.invoke(ctx, "initialize", object{
		"protocolVersion": version, "clientInfo": object{"name": "Railmark", "version": "1"}, "capabilities": object{},
	}, &hello) != nil || hello.ProtocolVersion != version || hello.ServerInfo.Name != mapping.server || hello.ServerInfo.Version != mapping.version {
		return unavailable
	}
	if m.exchange(ctx, object{"jsonrpc": "2.0", "method": "notifications/initialized"}, nil) != nil {
		return unavailable
	}
	seen := map[string]bool{}
	matched := map[string]mappedTool{}
	cursors := map[string]bool{}
	args := object{}
	for page := 0; page < 8; page++ {
		var catalog struct {
			Tools []struct {
				Name        string
				InputSchema struct {
					Properties map[string]json.RawMessage
					Required   []string
				}
			}
			NextCursor string
		}
		if m.invoke(ctx, "tools/list", args, &catalog) != nil {
			return unavailable
		}
		for _, tool := range catalog.Tools {
			if seen[tool.Name] {
				return unavailable
			}
			seen[tool.Name] = true
			rule, ok := mapping.tools[tool.Name]
			if !ok {
				continue
			}
			for _, field := range tool.InputSchema.Required {
				if !slices.Contains(rule.params, field) {
					return unavailable
				}
			}
			for _, field := range rule.params {
				if rule.compatible == nil || !rule.compatible(field, tool.InputSchema.Properties[field]) {
					return unavailable
				}
			}
			matched[tool.Name] = rule
		}
		if catalog.NextCursor == "" {
			if len(matched) != len(mapping.tools) {
				return unavailable
			}
			m.allowed = matched
			return nil
		}
		if cursors[catalog.NextCursor] || len(catalog.NextCursor) > 1024 {
			return unavailable
		}
		cursors[catalog.NextCursor] = true
		args["cursor"] = catalog.NextCursor
	}
	return unavailable
}
