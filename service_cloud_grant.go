package main

import (
	"context"
	"fmt"
	"reflect"
	"time"

	"railmark/lib/i18n"
)

type cloudDeliveryGrant struct {
	ProjectID                                                           int64
	ProjectName, CanonicalRemote, Group, Branch, BaseBranch, PushTarget string
}
type cloudAuthority struct {
	ExecutorActorID  int64
	ExecutorKind     string
	SignedSourceHash string
	Delivery         cloudDeliveryGrant
}
type cloudRPCGrant struct {
	AuthzID, Phase, Mode                                                                string
	LeaseRequired                                                                       bool
	Authorized, LeaseValid                                                              bool
	ErrorCode, Message, UserID, RecordKey, Action, RunID, StepID, LeaseID, ExecutorKind string
	ActorID, TeamID, RequirementID, ExecutorActorID                                     int64
	Epoch                                                                               *int
	Round                                                                               int
	ServerNow, ValidUntil, LeaseExpiresAt                                               time.Time
	ValidForMs                                                                          int64
	Signoff                                                                             *struct {
		HandoffRevision, SignerActorID, ConfirmEventID int64
		SignedSourceHash                               string
	}
	Delivery *cloudDeliveryGrant
}

func (g cloudRPCGrant) validate(req cloudAuthRequest, user, action string, started time.Time) (cloudAuthResult, error) {
	var r cloudAuthResult
	if g.TeamID != req.CloudTeamID || g.RequirementID != req.RequirementID || g.RecordKey != fmt.Sprintf("req:%d", req.RequirementID) || g.UserID != user || g.ActorID <= 0 || g.Action != action || g.RunID != req.RunID || g.StepID != req.StepID || g.Epoch == nil || *g.Epoch != req.Epoch || g.Round != req.Round || !g.LeaseValid || g.LeaseID != req.LeaseID {
		return r, i18n.New("云端执行授权与运行实例、节点轮次或租约不一致")
	}
	phase, mode := "post_signoff", "readonly"
	if action == "clarify" || action == "spec_review" {
		phase = "pre_signoff"
	}
	if action == "edit" || action == "recheck" || action == "verify" {
		mode = "execute"
	}
	if g.AuthzID == "" || g.Phase != phase || g.Mode != mode || g.LeaseRequired != (mode == "execute") {
		return r, i18n.New("云端授权动作或阶段不一致")
	}
	switch g.ExecutorKind {
	case "builtin_bot":
		if g.ExecutorActorID != 0 {
			return r, i18n.New("内置执行主体不符")
		}
	case "bot":
		if g.ExecutorActorID <= 0 {
			return r, i18n.New("云端执行成员无效")
		}
	case "human":
		if g.ExecutorActorID <= 0 || (action != "verify" && action != "recheck") {
			return r, i18n.New("人工节点不允许自动生成")
		}
	default:
		return r, i18n.New("未知云端执行主体")
	}
	if g.ValidForMs <= 0 || g.ValidForMs > 60000 || g.ServerNow.IsZero() || g.ValidUntil.IsZero() || g.LeaseExpiresAt.IsZero() {
		return r, i18n.New("云端授权时间边界无效")
	}
	ttl := min(time.Duration(g.ValidForMs)*time.Millisecond, g.ValidUntil.Sub(g.ServerNow), g.LeaseExpiresAt.Sub(g.ServerNow))
	r.Deadline = started.Add(ttl)
	if !time.Now().Before(r.Deadline) {
		return r, i18n.New("云端授权已过期")
	}
	r.UserID, r.ActorID = user, g.ActorID
	r.Authority.ExecutorActorID, r.Authority.ExecutorKind = g.ExecutorActorID, g.ExecutorKind
	if g.Delivery != nil {
		r.Authority.Delivery = *g.Delivery
	}
	if req.ProjectID != 0 && (r.Authority.Delivery.ProjectID != req.ProjectID || r.Authority.Delivery.Group != req.Group || r.Authority.Delivery.Branch != req.Branch) {
		return r, i18n.New("云端交付目标不一致")
	}
	if req.Revision > 0 {
		if g.Signoff == nil || g.Signoff.HandoffRevision != req.Revision || g.Signoff.ConfirmEventID <= 0 || g.Signoff.SignerActorID <= 0 || g.Signoff.SignedSourceHash == "" {
			return r, i18n.New("云端签署或需求修订已变化")
		}
		r.Revision, r.SignerID, r.ConfirmID = req.Revision, g.Signoff.SignerActorID, g.Signoff.ConfirmEventID
		r.Authority.SignedSourceHash = g.Signoff.SignedSourceHash
	}
	return r, nil
}

func sameGrant(a, b cloudAuthResult) bool {
	return a.UserID == b.UserID && a.ActorID == b.ActorID && a.Authority == b.Authority && a.ConfirmID == b.ConfirmID && a.SignerID == b.SignerID && a.Revision == b.Revision && sameCloudSource(a.Source, b.Source) && reflect.DeepEqual(a.Items, b.Items)
}

// Revalidate even when the model/CLI is blocked. A failed refresh cannot extend
// the previous grant; the old deadline also bounds the in-flight HTTP request.
func watchCloudGrant(parent context.Context, initial cloudAuthResult, refresh func(context.Context) (cloudAuthResult, error)) (context.Context, func()) {
	ctx, cancel := context.WithCancel(parent)
	done := make(chan struct{})
	go func() {
		defer close(done)
		deadline := initial.Deadline
		expiry := time.AfterFunc(time.Until(deadline), cancel)
		defer expiry.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(min(time.Until(deadline)/2, 2*time.Second)):
			}
			bounded, stop := context.WithDeadline(ctx, deadline)
			grant, err := refresh(bounded)
			expired := bounded.Err() != nil || !time.Now().Before(deadline)
			stop()
			if err != nil || expired || !sameGrant(initial, grant) {
				cancel()
				return
			}
			deadline = grant.Deadline
			if !expiry.Reset(time.Until(deadline)) {
				cancel()
				return
			}
		}
	}()
	return ctx, func() { cancel(); <-done }
}
