package mem0

import (
	"context"
	"fmt"
	"path/filepath"

	"time"

	"railmark/internal/automation/evidence"
)

type Adapter struct {
	Config              Config
	Dir, Profile, Space string
	Team                int64
	Check               func(context.Context) error
	Retired             func(context.Context, int64) (bool, error)
	Timeout             time.Duration
}

func (a Adapter) namespace() string {
	return digest("railmark-v1", a.Config.Endpoint, a.Profile, a.Space, a.Team)
}

func (a Adapter) Rank(parent context.Context, req evidence.Request, items []evidence.Item) ([]int, evidence.Result) {
	if !a.Config.Enabled {
		return nil, evidence.Result{}
	}
	if !a.Config.trusted() || a.Team <= 0 || !validID(a.Profile) || !validID(a.Space) || req.RequirementID <= 0 ||
		!filepath.IsAbs(a.Dir) || a.Check == nil || a.Check(parent) != nil {
		return nil, evidence.Result{Reason: "身份或端点无效"}
	}
	limit := a.Timeout
	if limit <= 0 || limit > 15*time.Second {
		limit = 6 * time.Second
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	ns := a.namespace()
	j, err := a.journal(ctx, ns)
	if err != nil {
		return nil, evidence.Result{Reason: "本地映射不可用"}
	}
	defer j.Close()
	s := a.open()
	defer s.client.CloseIdleConnections()
	order, r := s.rank(ctx, j, ns, req, items)
	if ctx.Err() != nil {
		return nil, evidence.Result{Reason: "记忆服务超时或取消"}
	}
	if a.Check(ctx) != nil {
		return nil, evidence.Result{Reason: "授权或快照已变化"}
	}
	return order, r
}

func (s *session) rank(ctx context.Context, j journal, ns string, req evidence.Request, items []evidence.Item) ([]int, evidence.Result) {
	var r evidence.Result
	owner := digest(ns, req.RequirementID)
	allowed := map[string]int{}
	var keys []string
	for i, v := range items {
		if v.State != evidence.Valid || v.Answer == "" || v.Question == "" || v.RequirementID <= 0 || v.Revision <= 0 || v.Signer < 1 || v.EventID < 1 || v.ID == "" || v.Scope == "" {
			continue
		}
		text := content(v)
		if len(text) > 2048 || evidence.PrivateText(text) {
			r.Rejected++
			continue
		}
		key := digest(owner, v.RequirementID, v.EventID, v.Round, v.ID, v.Revision, v.Scope, v.Question, v.Answer)
		if _, ok := allowed[key]; !ok {
			allowed[key] = i
			keys = append(keys, key)
		}
	}
	records, err := j.load(ctx, req.RequirementID)
	if err != nil {
		return nil, evidence.Result{Reason: "无法读取映射"}
	}
	if !s.reconcile(ctx, j, owner, records, allowed) {
		r.Reason = "待核对写入或清理"
	}
	// A canceled/deleted target can no longer start an edit. Sweep its opaque
	// mappings on the next authorized invocation in this very same desktop space.
	if s.Retired != nil {
		ids, err := j.targets(ctx, req.RequirementID)
		if err != nil {
			return nil, evidence.Result{Reason: "无法核对目标"}
		}
		for _, id := range ids {
			stale, err := s.Retired(ctx, id)
			if err != nil {
				return nil, evidence.Result{Reason: "无法核对目标"}
			}
			if !stale {
				continue
			}
			prior, err := j.load(ctx, id)
			if err != nil || !s.reconcile(ctx, j, digest(ns, id), prior, nil) {
				r.Reason = "待清理"
			}
		}
	}
	if len(keys) == 0 {
		if r.Rejected > 0 && r.Reason == "" {
			r.Reason = "内容受限"
		}
		return nil, r
	}
	writes := 0
	for _, key := range keys {
		if ctx.Err() != nil {
			break
		}
		if e, ok := records[key]; ok {
			if e.Remote != "" || time.Now().Unix()-e.Updated <= 300 || r.Reason != "" {
				continue
			}
		}
		if writes >= 32 {
			r.Reason = "分批同步"
			break
		}
		if !j.reserve(ctx, req.RequirementID, key) {
			r.Reason = "等待映射"
			continue
		}
		writes++
		added, err := s.request(ctx, "POST", "/memories", map[string]any{
			"messages": []map[string]string{{"role": "user", "content": content(items[allowed[key]])}},
			"user_id":  owner, "infer": false, "metadata": map[string]string{"rm_owner": owner, "rm_source": key},
		})
		if err != nil || len(added) != 1 || j.acknowledge(ctx, key, added[0].ID) != nil {
			r.Reason = "写入待核对"
			break
		}
		records[key] = entry{Remote: added[0].ID}
	}
	query := req.Title
	if len(query) > 512 || evidence.PrivateText(query) {
		r.Reason = "查询内容受限"
		return nil, r
	}
	results, err := s.request(ctx, "POST", "/search", map[string]any{"query": query, "top_k": 12, "threshold": 0.05,
		"filters": map[string]string{"user_id": owner, "rm_owner": owner}})
	if err != nil {
		r.Reason = "检索失败"
		return nil, r
	}
	r.Hits = len(results)
	var order []int
	seen := map[int]bool{}
	for _, v := range results {
		key := v.Metadata.Source
		i, ok := allowed[key]
		if !ok || !v.belongs(owner) || records[key].Remote != v.ID || seen[i] {
			r.Rejected++
			continue
		}
		order = append(order, i)
		seen[i] = true
	}
	if r.Rejected > 0 && r.Reason == "" {
		r.Reason = "重复、来源不符或内容受限"
	}
	r.Accepted = len(order)
	return order, r
}

func content(v evidence.Item) string {
	return fmt.Sprintf("范围 %s\n问题 %s\n结论 %s", v.Scope, v.Question, v.Answer)
}

func (v remote) belongs(owner string) bool {
	return validID(v.ID) && v.User == owner && v.Metadata.Owner == owner
}

func (s *session) reconcile(ctx context.Context, j journal, owner string, records map[string]entry, live map[string]int) bool {
	need := false
	for key, e := range records {
		if _, ok := live[key]; !ok || e.Remote == "" {
			need = true
			break
		}
	}
	if !need {
		return true
	}
	list, err := s.request(ctx, "GET", "/memories?user_id="+owner+"&top_k=1000", nil)
	if err != nil {
		return false
	}
	found := map[string][]string{}
	for _, v := range list {
		if v.belongs(owner) {
			found[v.Metadata.Source] = append(found[v.Metadata.Source], v.ID)
		}
	}
	ok := true
	for key, e := range records {
		_, active := live[key]
		if active && e.Remote != "" {
			continue
		}
		if len(found[key]) == 0 {
			if !active || time.Now().Unix()-e.Updated <= 300 {
				ok = false
			}
			continue
		}
		if e.Remote == "" {
			e.Remote = found[key][0]
			if j.acknowledge(ctx, key, e.Remote) != nil {
				ok = false
				continue
			}
			records[key] = e
		}
		if active {
			continue
		}
		removed := false
		for _, id := range found[key] {
			if id != e.Remote {
				continue
			}
			if _, err = s.request(ctx, "DELETE", "/memories/"+id, nil); err == nil && j.remove(ctx, key) == nil {
				removed = true
			}
			break
		}
		if !removed {
			ok = false
		}
	}
	return ok
}
