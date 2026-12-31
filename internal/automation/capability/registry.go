package capability

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"railmark/internal/automation/capability/contract"
)

type Binding = contract.Binding
type Request = contract.Request
type Observation = contract.Observation
type Provider = contract.Provider
type Error = contract.Error

const (
	Invalid     = Error("INVALID_INPUT")
	Denied      = Error("SCOPE_DENIED")
	Unavailable = Error("UNAVAILABLE")
	NotBound    = Error("NOT_BOUND")
	Busy        = Error("BUSY")
	Interrupted = Error("CANCELED")
	Unknown     = Error("EFFECT_UNKNOWN")
	Failure     = Error("PROVIDER_ERROR")
	Limit       = Error("BUDGET_EXCEEDED")
	Stale       = Error("STALE_REF")
)

var key = regexp.MustCompile("^[a-z][a-z0-9-]{0,63}$")
var token = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")

type Registry map[string]Adapter
type Adapter struct {
	Provider
	Capabilities []string
	Available    bool
}

func (r Registry) Detect() []contract.Detection {
	out := make([]contract.Detection, 0, len(r))
	for id, v := range r {
		out = append(out, contract.Detection{ID: id, Available: v.Available, Capabilities: v.Capabilities})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}
func ReadFor(c string) string {
	switch c {
	case "web.interact":
		return "web.read"
	case "desktop.interact":
		return "desktop.observe"
	}
	return ""
}
func Supports(b Binding, c string) bool {
	return c != "" && (b.Capability == c || ReadFor(b.Capability) == c)
}

// Decode rejects duplicate keys (including escaped aliases), invalid UTF-8,
// unrecognized fields, trailing values and excessive depth at both boundaries.
func Decode(raw []byte, out any) error {
	if len(raw) == 0 || len(raw) > 65536 || !utf8.Valid(raw) || !json.Valid(raw) {
		return Invalid
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if !unique(d, 0) {
		return Invalid
	}
	d = json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil || d.Decode(new(any)) != io.EOF {
		return Invalid
	}
	return nil
}
func unique(d *json.Decoder, depth int) bool {
	if depth > 12 {
		return false
	}
	t, e := d.Token()
	if e != nil {
		return false
	}
	if t != json.Delim('{') && t != json.Delim('[') {
		return true
	}
	seen := map[string]bool{}
	for d.More() {
		if t == json.Delim('{') {
			k, e := d.Token()
			s, ok := k.(string)
			if e != nil || !ok || seen[strings.ToLower(s)] {
				return false
			}
			seen[strings.ToLower(s)] = true
		}
		if !unique(d, depth+1) {
			return false
		}
	}
	_, e = d.Token()
	return e == nil
}
func fields(raw []byte, names ...string) bool {
	var m map[string]json.RawMessage
	if json.Unmarshal(raw, &m) != nil || len(m) != len(names) {
		return false
	}
	for _, k := range names {
		if m[k] == nil || string(m[k]) == "null" {
			return false
		}
	}
	return true
}
func Parse(raw []byte, capability string) (Request, error) {
	var r Request
	if Decode(raw, &r) != nil || r.Version != 1 || capability != r.Capability || !key.MatchString(r.Target) ||
		!fields(raw, "version", "capability", "target", "input") || !validInput(r) {
		return Request{}, Invalid
	}
	return r, nil
}

type Input struct {
	Action, Snapshot, Ref, ValueRef, Direction, View, Query, Region string
	Params                                                          map[string]any
}

func validInput(r Request) bool {
	var in Input
	if json.Unmarshal(r.Input, &in) != nil {
		return false
	}
	switch r.Capability {
	case "desktop.observe":
		return fields(r.Input, "region") && key.MatchString(in.Region)
	case "web.read", "db.read":
		if r.Capability == "web.read" {
			if !fields(r.Input, "view", "params") || !key.MatchString(in.View) {
				return false
			}
		} else if !fields(r.Input, "query", "params") || !key.MatchString(in.Query) {
			return false
		}
		if len(in.Params) > 16 {
			return false
		}
		for k, v := range in.Params {
			if !token.MatchString(k) || len(k) > 48 || k[0] < 'A' || strings.Contains(k, "-") {
				return false
			}
			switch x := v.(type) {
			case string:
				if len(x) == 0 || len(x) > 256 {
					return false
				}
			case bool:
			case float64:
				if x > 9007199254740991 || x < -9007199254740991 || x != float64(int64(x)) {
					return false
				}
			default:
				return false
			}
		}
		return true
	case "desktop.interact", "web.interact":
		if !token.MatchString(in.Snapshot) || !token.MatchString(in.Ref) {
			return false
		}
		switch in.Action {
		case "click":
			return fields(r.Input, "action", "snapshot", "ref")
		case "fill":
			return fields(r.Input, "action", "snapshot", "ref", "valueRef") && token.MatchString(in.ValueRef)
		case "scroll":
			return fields(r.Input, "action", "snapshot", "ref", "direction") && (in.Direction == "up" || in.Direction == "down")
		}
	}
	return false
}

func ToolName(id string) string { return "capability_" + strings.ReplaceAll(id, ".", "_") }

func safeError(err error) Error {
	var e Error
	if errors.Is(err, context.Canceled) {
		return Interrupted
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "TIMEOUT"
	}
	if errors.As(err, &e) {
		switch e {
		case Invalid, Denied, Unavailable, NotBound, Busy, Interrupted, Unknown, Limit, Stale, "LOGIN_REQUIRED", "TIMEOUT", "UNSUPPORTED", "NEEDS_REVIEW":
			return e
		}
	}
	return Failure
}
func Status(e Error) string {
	switch e {
	case Invalid, Denied, Stale, Limit:
		return "denied"
	case Unavailable, NotBound, Busy, "LOGIN_REQUIRED", "UNSUPPORTED", "NEEDS_REVIEW":
		return "unavailable"
	case Interrupted:
		return "canceled"
	case Unknown:
		return "unknown"
	}
	return "failed"
}
