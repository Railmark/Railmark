//go:build darwin

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	cap "railmark/internal/automation/capability"
)

type orderSession struct {
	stopRenewal func()
	t           *testing.T
	a           *Automation
	key         string
	rev         int
	token       string
	body        map[string]any
}

func (s *orderSession) command(action string) string {
	s.t.Helper()
	cmd := map[string]any{"action": action, "id": "order-42", "revision": s.rev, "owner": "fixture", "token": s.token}
	if action == "save" {
		cmd["snapshot"] = s.body
	}
	raw, err := s.a.CollabLedger(s.t.Context(), s.key, 1, orderJSON(s.t, cmd))
	checked(s.t, err)
	if action == "save" {
		s.rev++
	}
	return raw
}

func (s *orderSession) step(index int, kind, text string) {
	s.t.Helper()
	messages, _ := s.body["messages"].([]any)
	s.body["stageIndex"] = index
	s.body["runId"] = fmt.Sprintf("order-turn-%d", index)
	s.body["messages"] = append(messages, map[string]any{"id": fmt.Sprint("message-", len(messages)), "actorId": index + 3, "type": kind, "text": text, "stageIndex": index})
	s.command("save")
}
func (s *orderSession) record(index int, req AgentRequest, summary string) {
	s.t.Helper()
	s.step(index, "summary", summary)
	checked(s.t, s.a.FinishAgentTurn(s.key, req.SessionID, req.RunID, "run.completed", ""))
}

func makeOrderSession(t *testing.T, f *codeFixture, bindings []cap.Binding) (*orderSession, AgentRequest, *cap.Broker) {
	t.Helper()
	ctx := t.Context()
	d := f.desk
	key := d.spaces.profile.Key(1)
	scope := "desktop:" + key
	a := &Automation{desk: d}
	m, e := a.capabilityBroker(scope)
	checked(t, e)
	t.Cleanup(m.Close)
	req := AgentRequest{Mode: "local", SpaceKey: key, RequirementID: f.id, ActorID: "3", SessionID: "order-42",
		StageID: "investigate", Stage: "核对状态和定位实现", Engine: "codex", RunID: "order-turn-0", Prompt: "Inspect order O-42 in all three sources. Locate both mappings only if the sources agree."}
	p := cap.Plan{Identity: cap.Identity{SessionID: req.SessionID, ActorID: req.ActorID, StageID: req.StageID, Engine: req.Engine, RunID: req.RunID, RequirementID: req.RequirementID}}
	for _, b := range bindings {
		if e = m.Update(ctx, cap.Command{Action: "bind", Binding: cap.Form{Binding: b}}); e != nil {
			t.Fatal(b.Provider, "bind", e)
		}
		if e = m.Update(ctx, cap.Command{Action: "verify", ID: b.ID, Revision: 1}); e != nil {
			t.Fatal(b.Provider, "verify", e)
		}
		c := cap.Choice{Target: b.ID, Capability: b.Capability}
		p.Bot = append(p.Bot, c)
		c.Required = true
		p.Node = append(p.Node, c)
	}
	stages := []any{}
	for i, name := range []string{req.StageID, "coder", "tester"} {
		actor := map[string]any{"id": i + 3, "teamId": 1, "kind": "bot", "enabled": true, "botEngine": "codex", "displayName": name}
		stage := map[string]any{"id": name, "title": name, "actorId": i + 3, "slot": name}
		if i == 0 {
			actor["botConfig"] = map[string]any{"capabilities": p.Bot}
			stage["nodePolicy"] = map[string]any{"capabilityActorId": 3, "capabilities": p.Node}
		}
		d.spaces.profile.Actors = append(d.spaces.profile.Actors, json.RawMessage(orderJSON(t, actor)))
		stages = append(stages, stage)
	}
	s := &orderSession{t: t, a: a, key: key, body: map[string]any{
		"id": req.SessionID, "name": "Order O-42", "workflowId": 42, "status": "running", "requirementId": f.id,
		"workflowSnapshot": map[string]any{"version": cap.Hash(stages), "cloud": false}, "stages": stages, "docs": []any{}, "comments": []any{},
	}}
	s.step(0, "plan", req.Prompt)
	s.token = strings.Repeat("42", 16)
	s.command("acquire")
	// Match the desktop scheduler. A slow local browser or a verifier should
	// not artificially expire the lease while this test still owns it.
	renewal := orderJSON(t, map[string]any{"action": "renew", "id": "order-42", "token": s.token})
	stop, finished := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(finished)
		ticker := time.NewTicker(25 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ctx.Done():
				return
			case <-ticker.C:
				if _, err := a.CollabLedger(ctx, key, 1, renewal); err != nil {
					return
				}
			}
		}
	}()
	t.Cleanup(func() { s.stopRenewal() })
	s.stopRenewal = func() {
		select {
		case <-stop:
		default:
			close(stop)
		}
		<-finished
	}
	guard := func(c context.Context) error { return a.checkCapabilityPlan(c, scope, p) }
	req.CapabilityGrant, e = m.Authorize(ctx, p, guard, func(detail string, share bool) (bool, bool) {
		if !share || !strings.Contains(detail, "web.read") || !strings.Contains(detail, "db.read") || !strings.Contains(detail, "desktop.observe") || strings.Contains(detail, "interact") {
			t.Fatal("wrong permission set")
		}
		return true, true // scripted consent for these synthetic status values only
	})
	checked(t, e)
	return s, req, m
}

// One opt-in run, one signed requirement and one collab lease. Only the
// decision-making CLI and human approval are scripted. All three providers,
// both real repositories, the isolation service and the verifiers are live.
func TestCapabilityMultiRepoNativeE2E(t *testing.T) {
	if os.Getenv("RAILMARK_NATIVE_E2E") != "1" {
		t.Skip("requires the macOS AppKit fixture, Ego and CUA")
	}
	ctx := t.Context()
	f, repos := orderRepos(t)
	for _, repo := range repos {
		t.Cleanup(func() { repo.unchanged(t) })
	}
	native := startCapabilityFixture(t)
	bindings, hits := orderSources(t, native)
	s, req, m := makeOrderSession(t, f, bindings)
	if hits.Load() != 0 {
		t.Fatal("web target contacted before authorization")
	}
	for _, repo := range repos {
		req.Targets = append(req.Targets, WorkflowDeliveryRef{DirectoryID: repo.id, Branch: "main", Group: repo.group})
	}
	t.Log("O-42 signed and leased. Scripted approval and CLI, live web, database and desktop.")
	reply, e := s.a.RunAgent(ctx, req, nil)
	if e != nil {
		activity, _ := m.Snapshot(ctx)
		t.Fatalf("investigation %v, activity=%+v events=%+v", e, activity.Activity, s.a.AgentEvents(s.key, req.SessionID, 0))
	}
	var proof struct {
		Summary         string
		Files, Observed []string
	}
	checked(t, json.Unmarshal([]byte(reply), &proof))
	if proof.Summary != "O-42 verified status paid" || !slices.Equal(proof.Observed, []string{"已支付", "paid", "paid"}) ||
		!slices.Equal(proof.Files, []string{"backend.mjs", "frontend.mjs"}) || hits.Load() != 1 {
		t.Fatalf("no attributable decision: %+v", proof)
	}
	snap, e := m.Snapshot(ctx)
	checked(t, e)
	if len(snap.Activity) != 3 || len(snap.Grants) != 0 {
		t.Fatal(snap.Activity)
	}
	for i, entry := range snap.Activity {
		if entry.Status != "ok" || entry.Capability != bindings[2-i].Capability || entry.Target != bindings[2-i].ID {
			t.Fatal(entry)
		}
	}
	var tools []string
	for _, ev := range s.a.AgentEvents(s.key, req.SessionID, 0) {
		if ev.Type == "tool.end" && ev.Payload.ExitCode != nil && *ev.Payload.ExitCode == 0 {
			tools = append(tools, ev.Payload.ToolName)
		}
	}
	if !slices.Equal(tools, []string{"capability_web_read", "capability_db_read", "capability_desktop_observe", "find_files", "read_file", "find_files", "read_file"}) {
		t.Fatal(tools)
	}
	for _, repo := range repos {
		repo.unchanged(t)
	}
	t.Logf("O-42 observations=%v, tools=%v, locations=%v", proof.Observed, tools, proof.Files)
	s.record(0, req, proof.Summary+" "+strings.Join(proof.Files, ", "))
	req.Targets = nil
	req.CapabilityGrant = ""
	work := make([]WorkflowTarget, len(repos))
	var records []string
	for stage, id := range []string{"coder", "tester"} {
		index := stage + 1
		s.step(index, "plan", proof.Summary)
		req.Stage, req.StageID, req.RunID, req.ActorID = id, id, s.body["runId"].(string), strconv.Itoa(index+3)
		for i, repo := range repos {
			if stage == 0 {
				work[i] = f.order()
				work[i].DirectoryID, work[i].Group = repo.id, repo.group
				work[i].Context = orderJSON(t, map[string]string{"plan": proof.Summary + " " + proof.Files[i]})
			}
			target := &work[i]
			target.SessionID, target.ActorID, target.RunID = req.SessionID, req.ActorID, req.RunID
			target.EventStageID, target.Stage = req.StageID, id+"-"+repo.group
			if stage == 0 {
				result, e := s.a.EditWorkflow(ctx, *target, nil)
				checked(t, e)
				if result.BaseCommit != repo.head || result.Artifact == "" || result.Digest == "" || result.Directory == repo.path {
					t.Fatal("incomplete delivery", result)
				}
				target.Artifact, target.DeliveryDigest = result.Artifact, result.Digest
				if i == 1 && (target.Artifact == work[0].Artifact || target.DeliveryDigest == work[0].DeliveryDigest) {
					t.Fatal("aliased artifacts")
				}
				repo.unchanged(t)
				continue
			}
			v, e := s.a.VerifyWorkflow(ctx, *target, true)
			checked(t, e)
			if v.Base != repo.head || v.Artifact != target.Artifact || v.Digest != target.DeliveryDigest || v.Status != "passed" || len(v.Runs) != 1 ||
				v.Runs[0].ExitCode == nil || *v.Runs[0].ExitCode != 0 || !slices.Contains(v.Runs[0].Passed, "AC1") ||
				!strings.Contains(v.Diff, "+"+"export const "+repo.group+"OrderStatus = 'paid'") {
				t.Fatalf("%s bad receipt: %+v", repo.group, v)
			}
			receipt := fmt.Sprintf("%s AC1 %s artifact=%s base=%s digest=%s", repo.group, v.Status, v.Artifact, v.Base, v.Digest)
			records = append(records, receipt)
			t.Log(receipt)
		}
		req.Prompt = "record stage " + id + " " + proof.Summary
		_, e := s.a.RunAgent(ctx, req, nil)
		checked(t, e)
		s.record(index, req, req.Prompt+" "+strings.Join(records, " "))
	}
	s.stopRenewal()
	s.command("release")
	saved := s.command("list")
	for _, record := range records {
		if !strings.Contains(saved, record) {
			t.Fatal("missing receipt association")
		}
	}
}
