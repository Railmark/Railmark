package evidence

import (
	"encoding/json"
	"strconv"
	"strings"

	"railmark/lib/i18n"
)

// Preserve clause numbering even when one line contains a secret.
func sanitizeAcceptance(s string) string {
	if !strings.Contains(s, "\n") {
		return SanitizeCloudText(s)
	}
	lines := strings.Split(s, "\n")
	for i := range lines {
		lines[i] = SanitizeCloudText(lines[i])
	}
	return strings.Join(lines, "\n")
}

// Scope and acceptance stay in evidence, never duplicated as client clauses.
// The clause IDs refer to non-empty acceptance lines (including child IDs).
func nodeEnvelope(payload WorkflowNodePayload, p Packet, limit int) (string, error) {
	return envelopeWithCollaboration(payload, p, limit, nil)
}

func envelopeWithCollaboration(payload WorkflowNodePayload, p Packet, limit int, collaboration *EditCollaboration) (string, error) {
	if size(p) > Budget {
		return "", i18n.New("当前范围或验收条件超过证据预算，无法完整传入")
	}
	clauses := appendClauses(nil, "", p.Current.Acceptance)
	for _, c := range p.Current.Children {
		clauses = appendClauses(clauses, strconv.FormatInt(c.ID, 10)+"-", c.Acceptance)
	}
	for i := range clauses {
		clauses[i].Text = ""
	}
	env := WorkflowEnvelope{Intent: payload.Intent, RequiredOutputs: payload.RequiredOutputs, Clauses: clauses, Role: sanitizeText(payload.Role), Node: sanitizeText(payload.Node), Instructions: sanitizeText(payload.Instructions), OutputFormat: sanitizeText(payload.OutputFormat), Evidence: p}
	env.Collaboration = collaboration
	dedupNode(&payload, p)
	// Account for the actual serialized skeleton, including its assembled packet.
	// Leave room for JSON property names, commas and the omitted count.
	coreBytes := 0
	for _, in := range payload.Inputs {
		if isCoreInputKind(in.Kind) {
			coreBytes += size(sanitizeInput(in)) + 2
		}
	}
	if payload.Intent == "verify_clauses" {
		for _, d := range payload.Deliveries {
			d = sanitizeDelivery(d)
			if slim, ok := trimDeliveryDiff(d, true); ok {
				d = slim
			}
			coreBytes += size(d) + 2
		}
	}
	capacity := limit - size(env) + size(p) - 96 - coreBytes
	if size(p) > capacity {
		trimOptionalPacket(&env.Evidence, capacity)
	}
	remaining := limit - size(env) - 96
	if remaining < 0 {
		return "", i18n.New("节点指令或必需证据超过上下文限制，无法完整传入")
	}
	if err := appendNodeContext(&env, payload, remaining); err != nil {
		return "", err
	}
	b, err := json.Marshal(env)
	if err != nil || len(b) > limit {
		return "", i18n.New("最终节点请求超过上下文限制")
	}
	return string(b), nil
}
func dedupNode(p *WorkflowNodePayload, packet Packet) {
	seen := map[string]bool{}
	remember := func(s string) bool {
		s = strings.TrimSpace(s)
		if s == "" || seen[s] {
			return false
		}
		seen[s] = true
		return true
	}
	r := packet.Current
	for _, s := range []string{r.Title, r.Background, r.Scope, r.Acceptance, r.Implementation} {
		remember(s)
	}
	for _, c := range r.Children {
		remember(c.Title)
		remember(c.Scope)
		remember(c.Acceptance)
		remember(c.Implementation)
	}
	for _, group := range [][]Item{packet.Decisions, packet.Pending, packet.Review} {
		for _, item := range group {
			remember(item.Question)
			remember(item.Answer)
		}
	}
	inputs := make([]WorkflowInput, 0, len(p.Inputs))
	for _, i := range orderInputs(p.Inputs) {
		in := p.Inputs[i]
		if in.Kind == "decision" || in.Producer == "freeze" || r.SignedRevision > 0 && in.Revision != 0 && int64(in.Revision) != r.SignedRevision {
			continue
		}
		out := in.Items[:0]
		for _, v := range in.Items {
			if remember(v.Text) {
				out = append(out, v)
			}
		}
		in.Items = out
		if len(out) > 0 || len(in.Contracts) > 0 {
			inputs = append(inputs, in)
		}
	}
	p.Inputs = inputs
	if !remember(p.Feedback) {
		p.Feedback = ""
	}
	advice := p.Advice[:0]
	for _, v := range p.Advice {
		if remember(v.Text) {
			advice = append(advice, v)
		}
	}
	p.Advice = advice
}

func EditPrompt(r Request, items []Item, rank []int, code []Location, raw string) (string, error) {
	p, overflow := Assemble(r, items, rank, code, false)
	if overflow || size(p) > Budget {
		return "", i18n.New("当前范围或验收条件超过上下文限制，无法完整传入")
	}
	if strings.TrimSpace(raw) == "" {
		b, _ := json.Marshal(p)
		return Instructions + string(b), nil
	}
	var node editPayload
	if len(raw) > MaxPayloadJSON || json.Unmarshal([]byte(raw), &node) != nil || !node.normalize() {
		return "", i18n.New("编排资料格式无效或超过上限")
	}
	if node.PreviousTest != "" {
		node.Advice = append(node.Advice, WorkflowAdvice{Expert: "上轮验证", Text: node.PreviousTest})
	}
	out, err := envelopeWithCollaboration(node.WorkflowNodePayload, p, NodeBudget-len(Instructions), node.Collaboration)
	if err != nil {
		return "", err
	}
	return Instructions + out, nil
}
