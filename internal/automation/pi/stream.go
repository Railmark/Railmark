package pi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/lib/i18n"
)

type message struct {
	Model string
	Usage struct {
		Input  *int64
		Output *int64
		Total  *int64 `json:"totalTokens"`
		Cached *int64 `json:"cacheRead"`
	}
	Role, StopReason string
	Content          []struct{ Type, Text string }
}

type stream struct {
	reported       int
	text           strings.Builder
	turn           int
	started        bool
	waitForSettled bool
	failed         bool
	pending        map[string][]chan<- error
}

func (s *stream) consume(ctx context.Context, line []byte) (bool, error) {
	var frame struct {
		Type, Command, ToolCallID, ToolName string
		Success, IsError, Aborted           bool
		Data                                struct{ Disposition string }
		AssistantMessageEvent               struct{ Type, Delta string }
		Message                             message
		Messages                            []message
		Args, PartialResult, Result         json.RawMessage
	}
	if json.Unmarshal(line, &frame) != nil {
		return false, i18n.New("Pi RPC 返回无效数据")
	}
	switch frame.Type {
	case "response":
		if replies := s.pending[frame.Command]; len(replies) > 0 {
			var err error
			if !frame.Success {
				err = i18n.New("Pi 拒绝执行此指令，请检查当前轮次")
			}
			replies[0] <- err
			s.pending[frame.Command] = replies[1:]
			return false, nil
		}
		if frame.Command == "prompt" && frame.Data.Disposition == "handled" {
			return false, i18n.New("Pi 未启动执行轮次")
		}
		if frame.Data.Disposition != "" {
			s.waitForSettled = true
		}
		if !frame.Success {
			return false, i18n.New("Pi 拒绝执行，请检查登录和模型设置")
		}
	case "agent_settled":
		if frame.Aborted || s.failed {
			return false, i18n.New("Pi 未完成本轮执行，请检查模型或重试")
		}
		return true, nil
	case "turn_start":
		s.failed = false
		s.turn++
		s.started = true
		s.text.Reset()
	case "message_update":
		s.ensureTurn()
		e := frame.AssistantMessageEvent
		id := fmt.Sprint(s.turn)
		switch e.Type {
		case "text_delta":
			if s.text.Len()+len(e.Delta) > cli.MaxOutput {
				return false, i18n.New("Pi 输出超过大小限制")
			}
			s.text.WriteString(e.Delta)
			agent.Delta(ctx, id, e.Delta, "")
		case "thinking_delta":
			agent.Delta(ctx, id, "", e.Delta)
		}
	case "tool_execution_start", "tool_execution_update", "tool_execution_end":
		p := agent.Payload{ToolCallID: frame.ToolCallID, ToolName: frame.ToolName, Summary: string(frame.Args)}
		kind := "tool.start"
		if frame.Type == "tool_execution_update" {
			kind = "tool.update"
			p.Summary = string(frame.PartialResult)
		}
		if frame.Type == "tool_execution_end" {
			kind = "tool.end"
			p.Summary = string(frame.Result)
			status := 0
			if frame.IsError {
				status = 1
			}
			p.ExitCode = &status
		}
		agent.Send(ctx, kind, p)
		if frame.ToolName == "bash" {
			return false, i18n.New("Pi 禁止执行裸 shell")
		}
	case "turn_end", "message_end", "agent_end":
		msg := frame.Message
		if frame.Type == "agent_end" && len(frame.Messages) > 0 {
			msg = frame.Messages[len(frame.Messages)-1]
		}
		if msg.StopReason == "error" || msg.StopReason == "aborted" || msg.StopReason == "length" {
			if !s.waitForSettled {
				return false, i18n.New("Pi 未完成本轮执行，请检查模型或重试")
			}
			s.failed = true
			return false, nil
		}
		if msg.Role == "assistant" {
			s.ensureTurn()
			if s.reported != s.turn && agent.ReportUsage(ctx, agent.Usage{Model: msg.Model,
				Input: msg.Usage.Input, Output: msg.Usage.Output, Total: msg.Usage.Total, Cached: msg.Usage.Cached}) {
				s.reported = s.turn
			}
			var text strings.Builder
			for _, part := range msg.Content {
				if part.Type == "text" {
					text.WriteString(part.Text)
				}
			}
			if text.Len() > 0 {
				if s.text.Len() == 0 {
					s.ensureTurn()
					agent.Delta(ctx, fmt.Sprint(s.turn), text.String(), "")
				}
				s.text.Reset()
				s.text.WriteString(text.String())
			}
		}
		return frame.Type == "agent_end" && !s.waitForSettled, nil
	}
	return false, nil
}

// Older RPC versions may send deltas without a turn_start frame.
func (s *stream) ensureTurn() {
	if !s.started {
		s.turn++
		s.started = true
	}
}
