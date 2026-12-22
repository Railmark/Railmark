package evidence

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
)

const (
	NodeBudget      = 48 << 10
	MaxWorkflowJSON = 96 << 10
	MaxPayloadJSON  = 128 << 10
	redactedText    = "内容含疑似凭据，已隐藏"
	trimmedDiffText = "变更超过当前节点预算，请在独立副本中复核"
)

type WorkflowClause struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type WorkflowInputItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type WorkflowInput struct {
	Kind      string              `json:"kind"`
	Producer  string              `json:"producer"`
	Round     int                 `json:"round"`
	Revision  int                 `json:"revision,omitempty"`
	Contracts map[string]string   `json:"contracts,omitempty"`
	Items     []WorkflowInputItem `json:"items"`
}

type WorkflowAdvice struct {
	Expert string `json:"expert"`
	Text   string `json:"text"`
}

type WorkflowChange struct {
	Path   string `json:"path"`
	Status string `json:"status"`
}

type WorkflowDeliveryEvidence struct {
	Project      string           `json:"project"`
	Branch       string           `json:"branch"`
	Base         string           `json:"base"`
	Changes      []WorkflowChange `json:"changes,omitempty"`
	Verification json.RawMessage  `json:"verification,omitempty"`
}

type WorkflowNodePayload struct {
	Intent          string                     `json:"intent"`
	Role            string                     `json:"role"`
	Node            string                     `json:"node"`
	Instructions    string                     `json:"instructions"`
	OutputFormat    string                     `json:"outputFormat,omitempty"`
	RequiredOutputs []string                   `json:"requiredOutputs,omitempty"`
	Clauses         []WorkflowClause           `json:"clauses,omitempty"`
	Inputs          []WorkflowInput            `json:"inputs,omitempty"`
	Feedback        string                     `json:"feedback,omitempty"`
	Advice          []WorkflowAdvice           `json:"advice,omitempty"`
	Deliveries      []WorkflowDeliveryEvidence `json:"deliveries,omitempty"`
}

type WorkflowEnvelope struct {
	Intent          string                     `json:"intent"`
	RequiredOutputs []string                   `json:"requiredOutputs,omitempty"`
	Clauses         []WorkflowClause           `json:"clauses,omitempty"`
	Role            string                     `json:"role"`
	Node            string                     `json:"node"`
	Instructions    string                     `json:"instructions"`
	OutputFormat    string                     `json:"outputFormat,omitempty"`
	Evidence        Packet                     `json:"evidence"`
	Feedback        string                     `json:"feedback,omitempty"`
	Deliveries      []WorkflowDeliveryEvidence `json:"deliveries,omitempty"`
	Inputs          []WorkflowInput            `json:"inputs,omitempty"`
	Advice          []WorkflowAdvice           `json:"advice,omitempty"`
	Omitted         int                        `json:"omitted,omitempty"`
}

// ParseLiveSnapshot extracts authoritative implementation, child requirements,
// and acceptance clauses directly from the SQLite liveSource snapshot.
func ParseLiveSnapshot(snapshot string) (string, []ChildRequirement, []WorkflowClause, error) {
	var src struct {
		Implementation string             `json:"implementation"`
		Acceptance     string             `json:"acceptance"`
		Children       []ChildRequirement `json:"children"`
	}
	if json.Unmarshal([]byte(snapshot), &src) != nil {
		return "", nil, nil, errors.New("需求快照格式无效")
	}
	clauses := appendClauses(nil, "", src.Acceptance)
	for _, child := range src.Children {
		clauses = appendClauses(clauses, fmt.Sprintf("%d-", child.ID), child.Acceptance)
	}
	return src.Implementation, src.Children, clauses, nil
}

func appendClauses(out []WorkflowClause, prefix, acceptance string) []WorkflowClause {
	n := 0
	for line := range strings.SplitSeq(acceptance, "\n") {
		text := strings.TrimSpace(line)
		if text == "" {
			continue
		}
		n++
		out = append(out, WorkflowClause{ID: fmt.Sprintf("%sAC%d", prefix, n), Text: text})
	}
	return out
}

// BuildWorkflowEnvelope builds the unified, verified JSON envelope for read-only
// desktop workflow nodes using the shared 32 KiB evidence core + 48 KiB node budget.
func BuildWorkflowEnvelope(req Request, snapshot string, items []Item, rank []int, code []Location, multiRepo bool, rawPayload, slot string) (string, error) {
	if len(rawPayload) == 0 || len(rawPayload) > MaxPayloadJSON || !json.Valid([]byte(rawPayload)) {
		return "", errors.New("编排节点输入无效或超过 128 KiB")
	}
	var payload WorkflowNodePayload
	if json.Unmarshal([]byte(rawPayload), &payload) != nil {
		return "", errors.New("编排节点输入解析失败")
	}
	impl, children, verifiedClauses, err := ParseLiveSnapshot(snapshot)
	if err != nil {
		return "", err
	}
	req.Implementation = impl
	req.Children = children
	if err := validateNodeClauses(payload, verifiedClauses, slot); err != nil {
		return "", err
	}
	packet, overflow := Assemble(req, items, rank, code, multiRepo)
	if overflow || size(packet) > Budget {
		return "", errors.New("当前范围或验收条件超过上下文限制，无法完整传入")
	}
	env := WorkflowEnvelope{
		Intent: payload.Intent, RequiredOutputs: payload.RequiredOutputs, Clauses: verifiedClauses,
		Role: payload.Role, Node: payload.Node, Instructions: payload.Instructions, OutputFormat: payload.OutputFormat,
		Evidence: packet,
	}
	skeleton := WorkflowEnvelope{
		Intent: env.Intent, RequiredOutputs: env.RequiredOutputs, Clauses: env.Clauses,
		Role: env.Role, Node: env.Node, Instructions: env.Instructions, OutputFormat: env.OutputFormat,
	}
	remaining := NodeBudget - size(skeleton) - 32
	if remaining < 0 {
		return "", errors.New("节点指令或验收条款超过上下文限制，无法完整传入")
	}
	if err := appendNodeContext(&env, payload, remaining); err != nil {
		return "", err
	}
	out, err := json.Marshal(env)
	if err != nil || len(out) > MaxWorkflowJSON {
		return "", errors.New("编排上下文超过安全上限，无法完整传入")
	}
	return string(out), nil
}

func validateNodeClauses(payload WorkflowNodePayload, verified []WorkflowClause, slot string) error {
	if payload.Intent == "verify_clauses" {
		if len(verified) == 0 || !reflect.DeepEqual(payload.Clauses, verified) {
			return errors.New("验收条款与当前需求快照不一致，请刷新后重试")
		}
	}
	if payload.Intent == "produce" && slot == "architect" && len(verified) > 0 {
		ids := make([]string, len(verified))
		for i, c := range verified {
			ids[i] = c.ID
		}
		if !reflect.DeepEqual(payload.RequiredOutputs, ids) {
			return errors.New("架构输出条款与当前需求快照不一致，请刷新后重试")
		}
	}
	return nil
}

func appendNodeContext(env *WorkflowEnvelope, payload WorkflowNodePayload, remaining int) error {
	ordered := orderInputs(payload.Inputs)
	var coreInputs, extraInputs []WorkflowInput
	coreInputBytes := 0
	for _, idx := range ordered {
		in := sanitizeInput(payload.Inputs[idx])
		if isCoreInputKind(in.Kind) {
			coreInputs = append(coreInputs, in)
			coreInputBytes += size(in) + 2
		} else {
			extraInputs = append(extraInputs, in)
		}
	}
	deliveries := make([]WorkflowDeliveryEvidence, len(payload.Deliveries))
	deliveryBytes := 0
	for i, raw := range payload.Deliveries {
		deliveries[i] = sanitizeDelivery(raw)
		deliveryBytes += size(deliveries[i]) + 2
	}
	deliveryBudget := remaining - coreInputBytes
	for _, trimReport := range []bool{false, true} {
		if deliveryBytes <= deliveryBudget {
			break
		}
		for i, d := range deliveries {
			if deliveryBytes <= deliveryBudget {
				break
			}
			if slim, ok := trimDeliveryDiff(d, trimReport); ok {
				deliveryBytes -= size(d) - size(slim)
				deliveries[i] = slim
				env.Omitted++
			}
		}
	}
	for _, d := range deliveries {
		if cost := size(d) + 2; cost <= remaining-coreInputBytes {
			env.Deliveries = append(env.Deliveries, d)
			remaining -= cost
			continue
		}
		if payload.Intent == "verify_clauses" {
			return fmt.Errorf("交付验证证据（%s）超过节点上下文预算，无法完整审核，请精简变更摘要后重试", d.Project)
		}
		env.Omitted++
	}
	for _, in := range coreInputs {
		if cost := size(in) + 2; cost <= remaining {
			env.Inputs = append(env.Inputs, in)
			remaining -= cost
			continue
		}
		return fmt.Errorf("核心上游产物（%s）超过节点上下文预算，无法完整传入，请精简后重试", in.Kind)
	}
	if fb := sanitizeText(strings.TrimSpace(payload.Feedback)); fb != "" {
		if cost := size(fb) + 16; cost <= remaining {
			env.Feedback = fb
			remaining -= cost
		} else {
			env.Omitted++
		}
	}
	for _, in := range extraInputs {
		if cost := size(in) + 2; cost <= remaining {
			env.Inputs = append(env.Inputs, in)
			remaining -= cost
		} else {
			env.Omitted++
		}
	}
	for _, adv := range payload.Advice {
		clean := WorkflowAdvice{Expert: adv.Expert, Text: sanitizeText(adv.Text)}
		if cost := size(clean) + 2; cost <= remaining {
			env.Advice = append(env.Advice, clean)
			remaining -= cost
		} else {
			env.Omitted++
		}
	}
	return nil
}
