package workflow

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"railmark/internal/automation/agent"
	"railmark/internal/railmark"
)

func TestAgentMilestoneAuthority(t *testing.T) {
	a := &Automation{}
	req := AgentRequest{SpaceKey: "local", SessionID: "session", RunID: "run", ActorID: "member", Engine: "pi"}
	_, err := a.agentRound(t.Context(), req, nil, func(context.Context) (string, error) {
		return `{"summary":"完成"}`, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	ev := agent.AgentEvent{SessionID: req.SessionID, RunID: req.RunID, ActorID: req.ActorID, Type: "gate.locked", Payload: agent.Payload{GateID: "gate", Reason: "原因 /Users/private"}}
	for _, invalid := range []agent.AgentEvent{
		{SessionID: req.SessionID, RunID: req.RunID, ActorID: "other", Type: ev.Type, Payload: ev.Payload},
		{SessionID: req.SessionID, RunID: "other", ActorID: req.ActorID, Type: ev.Type, Payload: ev.Payload},
		{SessionID: req.SessionID, RunID: req.RunID, ActorID: req.ActorID, Type: "run.completed"},
	} {
		if a.PublishAgentMilestone(invalid) == nil {
			t.Fatal("invalid milestone accepted")
		}
	}
	if err := a.PublishAgentMilestone(ev); err != nil {
		t.Fatal(err)
	}
	events := a.AgentEvents(req.SpaceKey, req.SessionID, 0)
	last := events[len(events)-1]
	if last.Seq != 5 || last.Visibility != agent.VisibilityCloudMilestone || last.Engine != "pi" || last.Payload.Reason != "原因 <local-path>" {
		t.Fatal(last)
	}
	if len(a.AgentEvents("other", req.SessionID, 0)) > 0 {
		t.Fatal("cross-space replay")
	}
}

func TestAgentReadVerifiedCopy(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a Unix CLI fixture")
	}
	f := newCodeFixture(t)
	a := New(f.ops)
	order := f.order()
	t.Setenv("RAILMARK_EDIT", "1")
	result, err := a.EditWorkflow(t.Context(), order, nil)
	checked(t, err)
	order.Artifact = result.Artifact
	verified, err := a.VerifyWorkflow(t.Context(), order, false)
	checked(t, err)
	// The requested file exists only in the sealed delivery, never in the source branch.
	script := `#!/bin/sh
read -r prompt
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"{\"tool\":\"read_file\",\"arguments\":{\"path\":\"edit.ts\"}}"}}'
echo '{"type":"agent_end"}'
read -r response
case "$response" in *"export const n = 1"*) ;; *) exit 1;; esac
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"read delivery"}}'
echo '{"type":"agent_end"}'
`
	checked(t, os.WriteFile(filepath.Join(f.desk.Spaces.DataDir(), "pi"), []byte(script), 0700))
	req := AgentRequest{Mode: "local", SpaceKey: order.SpaceKey, SessionID: "session", RunID: "run",
		ActorID: "bot", Engine: "pi", RequirementID: f.id, Prompt: "read the delivery",
		Copies: []AgentCopy{{DirectoryID: f.dir, Group: order.Group, Branch: order.Branch, Revision: order.Revision,
			Snapshot: order.Snapshot, Artifact: verified.Artifact, BaseCommit: verified.Base, Digest: verified.Digest}}}
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Minute)
	defer cancel()
	for _, stage := range []string{"coder", "tester"} {
		req.Stage = stage
		out, err := a.executeAgent(ctx, req)
		checked(t, err)
		if out != "read delivery" {
			t.Fatal(out)
		}
	}
	for _, change := range []func(*AgentCopy){
		func(c *AgentCopy) { c.Artifact = "" },
		func(c *AgentCopy) { c.Digest = "other" },
		func(c *AgentCopy) { c.BaseCommit = "other" },
		func(c *AgentCopy) { c.Revision++ },
		func(c *AgentCopy) { c.Snapshot = "{}" },
	} {
		invalid := req
		invalid.Copies = append([]AgentCopy(nil), req.Copies...)
		change(&invalid.Copies[0])
		if _, err := a.executeAgent(ctx, invalid); err == nil {
			t.Fatal("accepted an invalid delivery")
		}
	}
	// Bind a second repo and pass the receipts in reverse order. Each target must
	// be authenticated against its own delivery path, not the aggregate snapshot.
	original := f.repo
	f.repo = filepath.Join(f.desk.Spaces.DataDir(), "web")
	checked(t, os.Mkdir(f.repo, 0700))
	f.git(t, "init", "-b", "main")
	checked(t, os.WriteFile(filepath.Join(f.repo, "index.ts"), []byte("export const web = true"), 0600))
	f.git(t, "add", ".")
	f.git(t, "commit", "-m", "web fixture")
	web, err := f.desk.Spaces.Current().ImportProject(ctx, f.repo, 0, "web")
	checked(t, err)
	f.repo = original
	f.input.Projects = append(f.input.Projects, railmark.ProjectLink{DirectoryID: web.ID, Group: "frontend", Branch: "main", State: "todo"})
	f.update(t)
	order.DirectoryID, order.Group, order.Artifact = web.ID, "frontend", ""
	t.Setenv("RAILMARK_EDIT", "2")
	second, err := a.EditWorkflow(ctx, order, nil)
	checked(t, err)
	multi := req
	multi.Copies = []AgentCopy{{DirectoryID: web.ID, Group: order.Group, Branch: order.Branch, Revision: order.Revision,
		Snapshot: order.Snapshot, Artifact: second.Artifact, BaseCommit: second.BaseCommit, Digest: second.Digest}, req.Copies[0]}
	script = `#!/bin/sh
read -r prompt
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"{\"tool\":\"read_file\",\"arguments\":{\"path\":\"1/edit.ts\"}}"}}'
echo '{"type":"agent_end"}'
read -r response
case "$response" in *"export const n = 1"*) ;; *) exit 1;; esac
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"{\"tool\":\"read_file\",\"arguments\":{\"path\":\"2/edit.ts\"}}"}}'
echo '{"type":"agent_end"}'
read -r response
case "$response" in *"export const n = 2"*) ;; *) exit 1;; esac
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"read both"}}'
echo '{"type":"agent_end"}'
`
	checked(t, os.WriteFile(filepath.Join(f.desk.Spaces.DataDir(), "pi"), []byte(script), 0700))
	out, err := a.executeAgent(ctx, multi)
	checked(t, err)
	if out != "read both" {
		t.Fatal(out)
	}
	checked(t, os.WriteFile(filepath.Join(result.Directory, "edit.ts"), []byte("tampered"), 0600))
	if _, err := a.executeAgent(ctx, req); err == nil {
		t.Fatal("accepted a modified delivery")
	}
	files, err := os.ReadDir(filepath.Join(f.desk.Spaces.DataDir(), "automation"))
	checked(t, err)
	if len(files) != 2 || f.git(t, "status", "--porcelain") != "" {
		t.Fatal("temporary copy leaked or source branch changed")
	}
}

func TestAgentPiControls(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a Unix CLI fixture")
	}
	f := newCodeFixture(t)
	a := New(f.ops)
	script := `#!/bin/sh
read -r prompt
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"initial"}}'
read -r command
case "$command" in *'"message":"priority"'*'"type":"steer"'*) ;; *) exit 1;; esac
echo '{"type":"response","command":"steer","success":true}'
read -r command
case "$command" in *'"message":"detail"'*'"type":"follow_up"'*) ;; *) exit 2;; esac
echo '{"type":"response","command":"follow_up","success":true}'
echo '{"type":"turn_start"}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"corrected"}}'
echo '{"type":"agent_end"}'
`
	checked(t, os.WriteFile(filepath.Join(f.desk.Spaces.DataDir(), "pi"), []byte(script), 0700))
	req := AgentRequest{Mode: "local", SpaceKey: f.order().SpaceKey, SessionID: "session", RunID: "run",
		ActorID: "bot", Engine: "pi", Prompt: "task"}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	result := make(chan error, 1)
	go func() {
		out, err := a.agentRound(ctx, req, nil, func(ctx context.Context) (string, error) { return a.executeAgent(ctx, req) })
		if err == nil && out != "corrected" {
			t.Errorf("unexpected output: %s", out)
		}
		result <- err
	}()
	for ctx.Err() == nil {
		events := a.AgentEvents(req.SpaceKey, req.SessionID, 0)
		if len(events) > 0 && events[len(events)-1].Type == "stream.delta" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	checked(t, ctx.Err())
	checked(t, a.AgentControl(req.SpaceKey, req.SessionID, req.RunID, "steer", "priority"))
	checked(t, a.AgentControl(req.SpaceKey, req.SessionID, req.RunID, "follow_up", "detail"))
	checked(t, <-result)
	if err := a.AgentControl(req.SpaceKey, req.SessionID, req.RunID, "follow_up", "late"); err == nil {
		t.Fatal("accepted command after the round finished")
	}
}

func TestCollabTurnOneTerminalEvent(t *testing.T) {
	for _, tc := range []struct{ name, want string }{
		{"invalid", "run.failed"}, {"invalid revision", "run.failed"}, {"editor failed", "run.failed"},
		{"cancel verification", "run.canceled"}, {"accepted", "run.completed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := &Automation{}
			req := AgentRequest{SpaceKey: "local", SessionID: "s", RunID: "r", Stage: "研发", ActorID: "bot", subtask: true}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			_, err := a.agentRound(ctx, req, nil, func(context.Context) (string, error) {
				if tc.name == "editor failed" {
					return "", os.ErrInvalid
				}
				if tc.name == "cancel verification" {
					cancel()
				}
				return "edit", nil
			})
			if err == nil {
				if a.FinishAgentTurn("local", "s", "r", "run.completed", "") == nil {
					t.Fatal("edit completed a whole turn")
				}
				req.subtask, req.awaitCommit = false, true
				_, err = a.agentRound(ctx, req, nil, func(context.Context) (string, error) {
					if tc.name == "invalid" {
						return structuredReply(`{"summary":"缺少证据"}`)
					}
					return structuredReply("```json\n{\"summary\":\"ok\",\"unverifiedItems\":[]}\n```")
				})
				if err == nil {
					checked(t, a.FinishAgentTurn("local", "s", "r", tc.want, ""))
				}
			}
			if a.FinishAgentTurn("local", "s", "r", "run.failed", "") == nil {
				t.Fatal("double finish")
			}
			var start, end int
			for _, e := range a.AgentEvents("local", "s", 0) {
				switch e.Type {
				case "run.started":
					start++
				case "run.failed", "run.canceled", "run.completed":
					end++
					if e.Type != tc.want {
						t.Fatal(e.Type)
					}
				}
			}
			if start != 1 || end != 1 {
				t.Fatal(start, end)
			}
		})
	}
}
