package dispatch

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"

	"railmark/internal/automation/consult"
	"railmark/internal/automation/direct"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/git"
)

func pairingFixture(t *testing.T, mode string) (*Service, consultBinding, string) {
	t.Helper()
	d := desktop.NewDesk(t.TempDir())
	a := New(d, &git.New(d).Guard)
	scope := `["profile","https://example.test:account:3",1]`
	session := cloud.SessionRequest{GitScope: scope, CloudTeamID: 3, Endpoint: "https://example.test", AccessToken: "mock", PublishableKey: "mock"}
	d.Spaces.Cloud.Replace(session)
	path, err := a.devicePath(scope, 3, mode)
	desktoptest.Check(t, err)
	binding := consultBinding{GitScope: scope, TeamID: 3, Mode: mode, Action: "pair", Name: "My laptop"}
	if mode == "team" {
		binding.Credentials = consult.Credentials{"grok": "first-form-key"}
	}
	return &a, binding, path
}

func TestConsultPairLostAck(t *testing.T) {
	for _, mode := range []string{"personal", "team"} {
		for _, probe := range []string{"active", "missing"} {
			t.Run(mode+"-"+probe, func(t *testing.T) {
				a, binding, path := pairingFixture(t, mode)
				attempts, ready := 0, false
				var id, proof string
				rpc := func(op string, p map[string]any, out any) error {
					if op == "claim" && p["heartbeat"] == true {
						d, err := a.pairedDevice(binding.GitScope, 3, mode)
						desktoptest.Check(t, err)
						if d.ID != p["id"] || d.Secret != p["secret"] {
							t.Fatal("early heartbeat")
						}
						ready = true
						return errors.New("heartbeat failed")
					}
					if op != "pair" {
						t.Fatal(op)
					}
					raw, _ := json.Marshal(p)
					if strings.Contains(string(raw), "form-key") {
						t.Fatal("model authorization leaked")
					}
					saved, err := readConsultDevice(path, mode)
					desktoptest.Check(t, err)
					if !saved.Pending || saved.Credentials != nil || saved.ID != p["id"] || saved.Secret != p["secret"] {
						t.Fatal("missing pre-write")
					}
					if p["probe"] == true {
						*out.(*string) = probe
						return nil
					}
					if p["pending"] != true {
						t.Fatal("node advertised before confirmation")
					}
					attempts++
					if attempts == 1 {
						id, proof = saved.ID, saved.Secret
						return errors.New("lost response")
					}
					if id != saved.ID || proof != saved.Secret {
						t.Fatal("created a second registration")
					}
					*out.(*bool) = true
					return nil
				}
				if status, err := a.nodeWithRPC(t.Context(), binding, rpc); err == nil || status.NodeID != "" {
					t.Fatal("pair succeeded early")
				}
				if _, err := a.pairedDevice(binding.GitScope, 3, mode); err == nil {
					t.Fatal("pending credential trusted")
				}
				q := binding
				q.Action = "status"
				status, err := a.nodeWithRPC(t.Context(), q, rpc)
				desktoptest.Check(t, err)
				if status.NodeID != "" || len(status.Engines) > 0 {
					t.Fatal("pending status advertised")
				}
				q.Action = "pulse"
				if _, err := a.nodeWithRPC(t.Context(), q, rpc); err == nil {
					t.Fatal("pending heartbeat")
				}
				if mode == "team" {
					binding.Credentials = consult.Credentials{"grok": "second-form-key"}
				}
				status, err = a.nodeWithRPC(t.Context(), binding, rpc)
				desktoptest.Check(t, err)
				if status.NodeID != id || attempts != 2 || !ready {
					t.Fatal("registration identity changed")
				}
				device, err := a.pairedDevice(binding.GitScope, 3, mode)
				desktoptest.Check(t, err)
				if device.Pending || device.ID != id || device.Secret != proof || device.Credentials["grok"] != binding.Credentials["grok"] {
					t.Fatal("wrong stored authorization")
				}
			})
		}
	}
}

func TestConsultPairProtectExisting(t *testing.T) {
	a, req, path := pairingFixture(t, "team")
	original := consultDevice{ID: uuid.NewString(), Secret: strings.Repeat("c", 64), Name: "office", Credentials: consult.Credentials{"grok": "first-key"}}
	raw, _ := json.Marshal(original)
	desktoptest.Check(t, direct.WritePrivate(path, raw))
	probe := "active"
	rpc := func(op string, p map[string]any, out any) error {
		if op == "claim" && p["heartbeat"] == true {
			return nil
		}
		if op != "pair" {
			t.Fatal(op)
		}
		if p["probe"] == true {
			if probe == "error" {
				return errors.New("offline")
			}
			*out.(*string) = probe
			return nil
		}
		if probe != "retired" || p["id"] == original.ID || p["secret"] == original.Secret {
			t.Fatal("reused or replaced existing credentials")
		}
		*out.(*bool) = true
		return nil
	}
	for _, result := range []string{"active", "error", ""} {
		probe = result
		if _, err := a.nodeWithRPC(t.Context(), req, rpc); err == nil {
			t.Fatal("active or unknown authorization replaced")
		}
		d, err := a.pairedDevice(req.GitScope, 3, "team")
		desktoptest.Check(t, err)
		if d.ID != original.ID || d.Credentials["grok"] != "first-key" {
			t.Fatal("changed active grant")
		}
	}
	probe = "retired"
	status, err := a.nodeWithRPC(t.Context(), req, rpc)
	desktoptest.Check(t, err)
	if status.NodeID == original.ID || status.NodeID == "" {
		t.Fatal("revived revoked grant")
	}
}

func TestConsultPairRecoverDamaged(t *testing.T) {
	a, req, path := pairingFixture(t, "team")
	desktoptest.Check(t, direct.WritePrivate(path, []byte("{bad-json")))
	calls := 0
	rpc := func(op string, p map[string]any, out any) error {
		if op == "claim" && p["heartbeat"] == true {
			return nil
		}
		calls++
		if op != "pair" || p["probe"] == true {
			t.Fatal("used invalid device")
		}
		*out.(*bool) = true
		return nil
	}
	q := req
	q.Action = "status"
	status, err := a.nodeWithRPC(t.Context(), q, rpc)
	desktoptest.Check(t, err)
	if status.NodeID != "" || len(status.Engines) != 0 {
		t.Fatal("automatic fallback")
	}
	q.Action = "pulse"
	if _, err := a.nodeWithRPC(t.Context(), q, rpc); err == nil {
		t.Fatal("damaged heartbeat")
	}
	q.Action = "pair"
	q.Credentials = nil
	if _, err := a.nodeWithRPC(t.Context(), q, rpc); err == nil || calls != 0 {
		t.Fatal("team key not required")
	}
	status, err = a.nodeWithRPC(t.Context(), req, rpc)
	desktoptest.Check(t, err)
	if calls != 1 || status.NodeID == "" {
		t.Fatal("explicit repair failed")
	}
	desktoptest.Check(t, os.Remove(path))
	desktoptest.Check(t, os.Mkdir(path, 0700))
	if _, err := a.nodeWithRPC(t.Context(), req, rpc); err == nil || calls != 1 {
		t.Fatal("pair attempted after I/O error")
	}
}
