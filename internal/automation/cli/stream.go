package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os/exec"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/platform"
	"railmark/lib/i18n"
)

type lineWriter struct {
	pending []byte
	consume func([]byte)
}

func (w *lineWriter) Write(data []byte) (int, error) {
	n := len(data)
	for len(data) > 0 {
		line, rest, complete := bytes.Cut(data, []byte("\n"))
		if len(w.pending)+len(line) > MaxOutput {
			return 0, i18n.New("CLI 单行输出过长")
		}
		w.pending = append(w.pending, line...)
		if complete {
			w.flush()
		}
		data = rest
	}
	return n, nil
}
func (w *lineWriter) flush() {
	if len(w.pending) > 0 {
		w.consume(w.pending)
		w.pending = nil
	}
}

func CommandLines(ctx context.Context, path, dir string, env []string, stdin io.Reader, consume func([]byte), args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Dir, cmd.Env, cmd.Stdin = dir, env, stdin
	platform.Configure(cmd)
	stderr := &tailOutput{limit: 4 << 10}
	lines := &lineWriter{consume: consume}
	cmd.Stderr, cmd.Stdout = stderr, lines
	err := cmd.Start()
	if err == nil {
		agent.Started(ctx)
		err = cmd.Wait()
	}
	lines.flush()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	return stderr.Bytes(), err
}

type cliStream struct {
	failure  json.RawMessage
	model    string
	ctx      context.Context
	provider string
	final    []byte
	text     strings.Builder
	tools    map[int]agent.Payload
}

func (s *cliStream) consume(line []byte) {
	var frame struct {
		Model string
		Usage json.RawMessage
		Stats struct {
			Input  *int64 `json:"input_tokens"`
			Output *int64 `json:"output_tokens"`
			Total  *int64 `json:"total_tokens"`
		}
		Type, Event, Role, ID, Content, Text string
		Delta                                bool
		Item                                 struct {
			Type, ID, Text, Tool, Server, Name string
			Arguments                          json.RawMessage
			Error                              json.RawMessage
			Result                             struct {
				Meta map[string]agent.Payload `json:"_meta"`
			}
			ExitCode *int `json:"exit_code"`
		}
		Message struct{ Role, Content, Text string }
		Part    struct {
			Type, Text, Tool, CallID string
			State                    struct{ Status string }
		}
		StreamEvent struct {
			Type  string
			Index int
			Delta struct {
				Type, Text, Thinking string
				PartialJSON          string `json:"partial_json"`
			}
			Block struct{ Type, Name, ID string } `json:"content_block"`
		} `json:"event"`
		ToolName   string `json:"tool_name"`
		ToolID     string `json:"tool_id"`
		Parameters json.RawMessage
	}
	// Some CLIs use a string event name, others embed a streaming event.
	var envelope map[string]json.RawMessage
	if json.Unmarshal(line, &envelope) != nil {
		return
	}
	if raw := envelope["event"]; len(raw) > 0 && raw[0] == '"' {
		_ = json.Unmarshal(raw, &frame.Event)
		delete(envelope, "event")
	}
	raw, _ := json.Marshal(envelope)
	_ = json.Unmarshal(raw, &frame)
	if frame.Model != "" {
		s.model = frame.Model
	}
	if frame.Type == "turn.completed" || frame.Type == "result" {
		usage := agent.ParsedUsage(frame.Usage, s.model)
		if frame.Stats.Total != nil || frame.Stats.Input != nil || frame.Stats.Output != nil {
			usage = agent.Usage{Model: s.model, Input: frame.Stats.Input, Output: frame.Stats.Output, Total: frame.Stats.Total}
		}
		agent.ReportUsage(s.ctx, usage)
	}
	switch frame.Type {
	case "turn.failed", "error":
		if s.provider == "codex" {
			// Used for local error classification only. Never surface provider output.
			if detail := envelope["error"]; len(detail) > 0 {
				s.failure = detail
			} else if detail := envelope["message"]; len(detail) > 0 {
				s.failure = detail
			}
		}
	case "result":
		s.final = bytes.Clone(line)
	case "stream_event":
		event := frame.StreamEvent

		agent.Delta(s.ctx, frame.ID, event.Delta.Text, event.Delta.Thinking)
		switch event.Type {
		case "content_block_start":
			if event.Block.Type == "tool_use" {
				s.tool(event.Index, event.Block.ID, event.Block.Name)
			}
		case "content_block_delta":
			if event.Delta.PartialJSON != "" {
				s.update(event.Index, event.Delta.PartialJSON)
			}
		case "content_block_stop":
			s.end(event.Index)
		}
	case "item.started", "item.updated", "item.completed":
		item := frame.Item
		switch item.Type {
		case "reasoning":
			if frame.Type == "item.completed" {
				agent.Delta(s.ctx, item.ID, "", item.Text)
			}
		case "agent_message":
			if frame.Type == "item.completed" {
				agent.Delta(s.ctx, item.ID, item.Text, "")
			}
		case "mcp_tool_call", "command_execution", "file_change":
			kind := map[string]string{"item.started": "tool.start", "item.updated": "tool.update", "item.completed": "tool.end"}[frame.Type]
			p := agent.Payload{ToolCallID: item.ID, ToolName: item.Tool, Summary: string(item.Arguments), ExitCode: item.ExitCode}
			if item.Type == "mcp_tool_call" {
				var args struct{ Path, Before, After string }
				_ = json.Unmarshal(item.Arguments, &args)
				p.Summary = args.Path
				if trace, ok := item.Result.Meta["railmark/tool"]; ok {
					p.ExitCode = trace.ExitCode
				}
				if frame.Type == "item.completed" {
					status := 0
					if len(item.Error) > 0 && string(item.Error) != "null" {
						status = 1
					}
					if p.ExitCode == nil {
						p.ExitCode = &status
					}
					if item.Tool == "edit_file" && *p.ExitCode == 0 {
						p.DiffPreview = "- " + args.Before + "\n+ " + args.After
					}
				}
			}
			agent.Send(s.ctx, kind, p)
		}
	case "text":
		s.appendText(frame.ID, frame.Part.Text)
	case "reasoning":
		agent.Delta(s.ctx, frame.ID, "", frame.Part.Text)
	case "tool_use":
		if s.provider == "opencode" {
			p := agent.Payload{ToolName: frame.Part.Tool, ToolCallID: frame.Part.CallID}
			agent.Send(s.ctx, "tool.start", p)
			agent.Send(s.ctx, "tool.end", p)
			return
		}
		fallthrough
	case "tool_result":
		kind := "tool.start"
		if frame.Type == "tool_result" {
			kind = "tool.end"
		}
		agent.Send(s.ctx, kind, agent.Payload{ToolCallID: frame.ToolID, ToolName: frame.ToolName, Summary: string(frame.Parameters)})
	case "message":
		if frame.Role == "assistant" {
			s.appendText(frame.ID, frame.Content)
		}

	}
	switch frame.Event {
	case "result":
		s.final = bytes.Clone(line)
	case "thinking", "thinking_delta":
		agent.Delta(s.ctx, frame.ID, "", frame.Message.Content)
	case "assistant", "message", "message_delta", "text_delta":
		if frame.Message.Role != "user" {
			s.appendText(frame.ID, frame.Message.Content)
		}
	}
}
func (s *cliStream) appendText(id, text string) {
	if s.text.Len()+len(text) > MaxOutput {
		return
	}
	s.text.WriteString(text)
	agent.Delta(s.ctx, id, text, "")
}

func (s *cliStream) tool(index int, id, name string) {
	if s.tools == nil {
		s.tools = make(map[int]agent.Payload)
	}
	p := agent.Payload{ToolCallID: id, ToolName: name}
	s.tools[index] = p
	agent.Send(s.ctx, "tool.start", p)
}
func (s *cliStream) update(index int, text string) {
	if p, ok := s.tools[index]; ok {
		p.Summary = text
		agent.Send(s.ctx, "tool.update", p)
	}
}
func (s *cliStream) end(index int) {
	if p, ok := s.tools[index]; ok {
		agent.Send(s.ctx, "tool.end", p)
		delete(s.tools, index)
	}
}
