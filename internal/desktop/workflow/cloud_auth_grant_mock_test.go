package workflow

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"railmark/internal/desktop/cloud"
)

const mockLeaseID = "71d2f7f0-b47d-4f1f-b920-ded0581d1700"
const mockRunID = "f23d3ce0-e1bb-4412-8fd2-413ef96419a7"
const mockToken = "private_random_credential_fixture"

func (m *cloudAuthMock) bindTarget(r *WorkflowTarget) {
	r.RunID, r.StepID, r.Epoch, r.Round = mockRunID, "coder", 1, 1
	r.JobID, r.LeaseID, r.LeaseToken = "public-job", mockLeaseID, mockToken
	r.Snapshot = string(m.handoffs[r.RequirementID][0].Source)
}
func (m *cloudAuthMock) draft(r WorkflowDraftRequest, id int64) WorkflowDraftRequest {
	r.RequirementID, r.RunID, r.StepID, r.Round = id, mockRunID, "architect", 1
	if r.JobID == "" {
		r.JobID = "public-job"
	}
	r.Epoch = 1
	if r.Revision == 0 {
		r.Slot, r.StepID, r.Epoch = "clarifier", "clarifier", 0
	}
	r.LeaseID, r.LeaseToken, r.Snapshot = mockLeaseID, mockToken, string(m.handoffs[id][0].Source)
	return r
}
func (m *cloudAuthMock) grant(w http.ResponseWriter, body map[string]any, tid, rid int64, uid string, actorID int64, action string) {
	deny := func(code string) {
		_ = json.NewEncoder(w).Encode(map[string]any{"authorized": false, "errorCode": code, "message": "云端执行授权已失效", "serverNow": time.Now()})
	}
	lease := m.leases[fmt.Sprintf("%d:req:%d", tid, rid)]
	if lease == nil || lease["id"] != body["p_lease_id"] || lease["token"] != body["p_lease_token"] || lease["user"] != uid {
		deny("LEASE_CREDENTIAL_INVALID")
		return
	}
	exp, _ := time.Parse(time.RFC3339Nano, lease["expires_at"].(string))
	now := time.Now()
	ttl := min(exp.Sub(now), time.Minute)
	if ttl <= 0 {
		deny("LEASE_EXPIRED")
		return
	}
	if body["p_run_id"] != mockRunID {
		deny("RUN_MISMATCH")
		return
	}
	step := body["p_step_id"]
	epoch := 1
	switch action {
	case "clarify":
		if step != "clarifier" {
			deny("STEP_MISMATCH")
			return
		}
		epoch = 0
	case "locate", "review":
		if step != "architect" {
			deny("STEP_MISMATCH")
			return
		}
	case "edit":
		if step != "coder" {
			deny("STEP_MISMATCH")
			return
		}
	case "verify":
		if step != "tester" {
			deny("STEP_MISMATCH")
			return
		}
	case "recheck":
		if step != "tester" && step != "review" {
			deny("STEP_MISMATCH")
			return
		}
	default:
		deny("INVALID_ACTION")
		return
	}
	signed := m.handoffs[rid][0]
	src, _ := cloud.ParseSource(signed.Source)
	wire, _ := body["p_snapshot"].(string)
	live, err := cloud.ParseSource([]byte(wire))
	if err != nil || !cloud.SameSource(src, live) {
		deny("SNAPSHOT_MISMATCH")
		return
	}
	resp := map[string]any{"authorized": true, "teamId": tid, "requirementId": rid, "actorId": actorID, "userId": uid, "leaseValid": true, "leaseId": mockLeaseID, "leaseExpiresAt": exp, "recordKey": fmt.Sprintf("req:%d", rid), "runId": mockRunID, "stepId": step, "round": 1, "epoch": epoch, "action": action, "serverNow": now, "validUntil": now.Add(ttl), "validForMs": ttl.Milliseconds(), "executorActorId": 0, "executorKind": "builtin_bot"}
	resp["authzId"], resp["phase"], resp["mode"], resp["leaseRequired"] = mockRunID, "pre_signoff", "readonly", false
	if epoch != 0 {
		resp["phase"] = "post_signoff"
	}
	if action == "edit" || action == "verify" || action == "recheck" {
		resp["mode"], resp["leaseRequired"] = "execute", true
	}
	if step == "review" {
		resp["executorActorId"], resp["executorKind"] = actorID, "human"
	}
	if epoch != 0 {
		var b cloud.HandoffBody
		_ = json.Unmarshal(signed.Body, &b)
		if body["p_handoff_revision"] != float64(b.Revision) {
			deny("SIGNOFF_REVISION_MISMATCH")
			return
		}
		resp["signoff"] = map[string]any{"handoffRevision": b.Revision, "signerActorId": b.ActorID, "confirmEventId": signed.ID, "signedSourceHash": "server-source-hash"}
	}
	if project := body["p_project_id"]; project != nil {
		resp["delivery"] = map[string]any{"projectId": project, "branch": body["p_branch"], "group": body["p_group"], "projectName": "refund-cloud"}
	}
	_ = json.NewEncoder(w).Encode(resp)
}
