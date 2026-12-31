package workflow

import (
	"context"
	"errors"
	"testing"

	"railmark/internal/automation/agent"
	"railmark/internal/desktop/dispatch"
)

func TestDispatchMeterGuards(t *testing.T) {
	for _, mode := range []string{"team", "personal", "denied", "mismatch", "offline", "unconfigured"} {
		t.Run(mode, func(t *testing.T) {
			req := AgentRequest{ActorID: "22", Engine: "api:grok", CloudTeamID: 2, GitScope: "scope", RequirementID: 4, SessionID: "session"}
			attempts, called := 0, 0
			var job string
			rpc := func(ctx context.Context, which, op string, p map[string]any, out any) error {
				switch op {
				case "lookup":
					if mode == "unconfigured" {
						return nil
					}
					pol := &effectivePolicy{Mode: "team", Engine: "grok", Model: "pinned", Version: "v1"}
					if mode == "personal" {
						pol.Mode = "personal"
					}
					if mode == "mismatch" {
						pol.Engine = "codex"
					}
					*out.(**effectivePolicy) = pol
				case "reserve":
					if mode == "offline" {
						return errors.New("offline")
					}
					job = p["jobId"].(string)
					*out.(*dispatch.Task) = dispatch.Task{JobID: job, BotID: 22, Mode: which, Engine: "grok", Model: "pinned", Meter: "amount", Currency: "CNY"}
				case "start":
					*out.(*bool) = mode != "denied"
				case "finish":
					attempts++
					if p["started"] != true || p["tokens"] != int64(15) || p["cost"] != 1.5 || p["jobId"] != job {
						t.Fatal(p)
					}
					if attempts == 1 {
						return errors.New("response lost")
					}
					ack := out.(*struct{ ID, Status string })
					ack.ID, ack.Status = job, "answered"
				default:
					t.Fatal(op)
				}
				return nil
			}
			invoke := func(who string) engineCall {
				return func(ctx context.Context, r AgentRequest) (string, error) {
					called++
					if who != mode && mode != "unconfigured" || mode != "unconfigured" && r.Model != "pinned" {
						t.Fatalf("wrong credentials or model %s %+v", who, r)
					}
					agent.Started(ctx)
					count := int64(15)
					agent.ReportUsage(ctx, agent.Usage{Total: &count})
					agent.RecordFee(ctx, `{"cost":1.5,"currency":"CNY"}`)
					return "ok", nil
				}
			}
			_, err := meteredEngine(t.Context(), req, rpc, invoke("personal"), invoke("team"))
			switch mode {
			case "team", "personal":
				if err != nil || attempts != 2 || called != 1 {
					t.Fatalf("%v %d %d", err, attempts, called)
				}
			case "unconfigured":
				if err != nil || attempts != 0 || called != 1 {
					t.Fatal(err)
				}
			default:
				if err == nil || called != 0 {
					t.Fatal("authorization was bypassed")
				}
			}
		})
	}
}

func TestDispatchBeforeEditing(t *testing.T) {
	a := &Automation{}
	target := WorkflowTarget{SessionID: "room", ActorID: "1", CloudTeamID: 1, RequirementID: 20, Provider: "codex", GitScope: "expired"}
	_, err := a.cloudEditGate(target)(t.Context(), "edit", agent.Files{}, func(context.Context, string) ([]byte, error) {
		t.Fatal("personal CLI started without checking the cloud grant")
		return nil, nil
	})
	if err == nil {
		t.Fatal("missing dispatch authorization")
	}
}
