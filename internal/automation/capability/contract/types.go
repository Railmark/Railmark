// Package contract defines the host-side adapter boundary. It contains no transport.
package contract

import (
	"context"
	"encoding/json"
)

type Binding struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Provider    string `json:"provider"`
	Capability  string `json:"capability"`
	Environment string `json:"environment"`
	Endpoint    string `json:"endpoint,omitempty"`
	Config      string `json:"config,omitempty"`
	Secret      string `json:"-"`
	Revision    int64  `json:"revision"`
	Verified    bool   `json:"verified"`
}

type Request struct {
	Version    int             `json:"version"`
	Capability string          `json:"capability"`
	Target     string          `json:"target"`
	Input      json.RawMessage `json:"input"`
	RunID      string          `json:"-"`
	Value      string          `json:"-"`
}

type Provider interface {
	Verify(context.Context, Binding) error
	Execute(context.Context, Binding, Request) (Observation, error)
}

type Observation struct {
	Value, Snapshot, Ref, Role string
	Empty, Truncated           bool
}

type Detection struct {
	ID           string   `json:"id"`
	Available    bool     `json:"available"`
	Capabilities []string `json:"capabilities"`
}

type Error string

func (e Error) Error() string { return string(e) }
