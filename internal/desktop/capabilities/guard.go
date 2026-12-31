package capabilities

import (
	"context"
	"encoding/json"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	cap "railmark/internal/automation/capability"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
)

type capabilityActor struct {
	ID        int64
	Kind      string
	Enabled   bool
	BotEngine string
	BotConfig struct{ Capabilities []cap.Choice }
}
type capabilityLedger struct {
	ID, RunID, Status string
	RequirementID     int64
	StageIndex        int
	WorkflowSnapshot  struct {
		Version string
		Cloud   bool
	}
	Lease  struct{ ExpiresAt time.Time }
	Stages []struct {
		ID         string
		ActorID    int64
		NodePolicy struct {
			CapabilityActorID int64
			Capabilities      []cap.Choice
		}
	}
	Messages []struct {
		Type, ConsultationID string
		ActorID              int64
		StageIndex           *int
		CommentIndex         *int
		Canceled             bool
	}
}

func (s capabilityLedger) allows(p cap.Plan, bot capabilityActor, cloud bool, now time.Time) bool {
	if s.ID != p.SessionID || s.RunID != p.RunID || s.RequirementID != p.RequirementID || s.Status != "running" ||
		s.WorkflowSnapshot.Version == "" || s.WorkflowSnapshot.Cloud != cloud || s.StageIndex < 0 || s.StageIndex >= len(s.Stages) ||
		!s.Lease.ExpiresAt.After(now) || len(s.Messages) == 0 {
		return false
	}
	n := s.Stages[s.StageIndex]
	last := s.Messages[len(s.Messages)-1]
	if n.ID != p.StageID || n.ActorID < 1 || strconv.FormatInt(n.ActorID, 10) != p.ActorID || n.ActorID != bot.ID ||
		n.NodePolicy.CapabilityActorID != bot.ID || bot.Kind != "bot" || !bot.Enabled ||
		last.Type != "plan" || last.ConsultationID != "" || last.CommentIndex != nil || last.Canceled ||
		last.ActorID != bot.ID || last.StageIndex == nil || *last.StageIndex != s.StageIndex {
		return false
	}
	engine := bot.BotEngine
	if engine == "" {
		engine = "codex"
	}
	if engine == "custom" || engine == "grok" {
		engine = "api:" + engine
	}
	if engine != p.Engine || len(p.Node) == 0 {
		return false
	}
	for _, c := range p.Node {
		if !slices.Contains(n.NodePolicy.Capabilities, c) || !slices.Contains(bot.BotConfig.Capabilities, cap.Choice{Capability: c.Capability, Target: c.Target}) {
			return false
		}
	}
	for _, c := range n.NodePolicy.Capabilities {
		if c.Required && !slices.Contains(p.Node, c) {
			return false
		}
	}
	return true
}

func (h *Host) CheckPlan(ctx context.Context, scope string, p cap.Plan) error {
	git, e := h.Scope(scope)
	if e != nil {
		return e
	}
	if git != "" {
		return h.checkCloudCapability(ctx, git, p)
	}
	key := strings.TrimPrefix(scope, "desktop:")
	ctx, end, local, e := h.desk.Spaces.EnterLocal(ctx, key, true)
	if e != nil {
		return e
	}
	defer end()
	raw, e := local.Store.CollabLedger(ctx, `{"action":"list"}`)
	var rows []capabilityLedger
	if e != nil || json.Unmarshal([]byte(raw), &rows) != nil {
		return desktop.ErrChanged
	}
	roster, e := h.desk.Spaces.Roster(local.Team)
	var loaded struct{ Actors []capabilityActor }
	if e != nil || json.Unmarshal([]byte(roster), &loaded) != nil {
		return desktop.ErrChanged
	}
	for _, row := range rows {
		if row.ID != p.SessionID {
			continue
		}
		for _, actor := range loaded.Actors {
			if row.allows(p, actor, false, time.Now()) {
				return ctx.Err()
			}
		}
	}
	return desktop.ErrChanged
}

func (h *Host) checkCloudCapability(ctx context.Context, git string, p cap.Plan) error {
	parsed, e := cloud.ParseGitScope(git)
	if e != nil {
		return e
	}
	sess, ok := h.desk.Spaces.Cloud.Snapshot(git, parsed.TeamID)
	if !ok {
		return desktop.ErrChanged
	}
	client := cloud.NewClient()
	defer client.CloseIdleConnections()
	sub, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var who struct{ ID string }
	if _, e = cloud.GetJSON(sub, client, sess, "/auth/v1/user", &who); e != nil || who.ID != parsed.UserID {
		return desktop.ErrChanged
	}
	var records []struct {
		Snapshot     capabilityLedger `json:"snapshot"`
		LeaseActor   int64            `json:"lease_actor"`
		LeaseExpires time.Time        `json:"lease_expires"`
	}
	team := "team_id=eq." + strconv.FormatInt(parsed.TeamID, 10)
	endpoint := "/rest/v1/collab_sessions?select=snapshot,lease_actor,lease_expires&" + team + "&id=eq." + url.QueryEscape(p.SessionID)
	if _, e = cloud.GetJSON(sub, client, sess, endpoint, &records); e != nil || len(records) != 1 || records[0].LeaseActor < 1 {
		return desktop.ErrChanged
	}
	id, e := strconv.ParseInt(p.ActorID, 10, 64)
	if e != nil || id < 1 {
		return desktop.ErrChanged
	}
	var actors []struct {
		ID        int64
		Kind      string
		Enabled   bool
		UserID    string                              `json:"user_id"`
		BotEngine string                              `json:"bot_engine"`
		BotConfig struct{ Capabilities []cap.Choice } `json:"bot_config"`
	}
	endpoint = "/rest/v1/team_actors?select=id,kind,enabled,user_id,bot_engine,bot_config&" + team + "&id=in.(" + strconv.FormatInt(records[0].LeaseActor, 10) + "," + p.ActorID + ")"
	now, e := cloud.GetJSON(sub, client, sess, endpoint, &actors)
	if e != nil || len(actors) != 2 {
		return desktop.ErrChanged
	}
	leased := false
	var actor capabilityActor
	for _, row := range actors {
		if row.ID == records[0].LeaseActor && row.Enabled && row.Kind == "human" && row.UserID == who.ID {
			leased = true
		}
		if row.ID == id {
			actor = capabilityActor{ID: id, Kind: row.Kind, Enabled: row.Enabled, BotEngine: row.BotEngine, BotConfig: row.BotConfig}
		}
	}
	current := records[0].Snapshot
	current.Lease.ExpiresAt = records[0].LeaseExpires
	if !leased || !current.allows(p, actor, true, now) {
		return desktop.ErrChanged
	}
	return sub.Err()
}
