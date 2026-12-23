package workspace

import (
	"context"
	"maps"
	"path/filepath"
	"strings"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/internal/gitops"
	"railmark/lib/i18n"
)

type RepoTarget struct {
	Project   string
	Directory string
	Branch    string
	Group     string
}

func targetKey(t RepoTarget) string {
	return t.Directory + "\x00" + t.Branch
}

// ProbeBranches snapshots refs/heads/<branch> for every bound repository target.
// Missing branches are recorded as empty strings so branch creation mid-flight is also caught.
func ProbeBranches(ctx context.Context, targets []RepoTarget) (map[string]string, error) {
	if len(targets) == 0 {
		return nil, nil
	}
	bases := make(map[string]string, len(targets))
	for _, t := range targets {
		if strings.TrimSpace(t.Branch) == "" {
			continue
		}
		if strings.HasPrefix(t.Branch, "-") || strings.HasPrefix(t.Branch, "refs/") {
			return nil, i18n.New("请绑定有效的本地开发分支")
		}
		key := targetKey(t)
		root, err := repositoryGit(ctx, t.Directory, "rev-parse", "--show-toplevel")
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil || !gitops.IsRoot(t.Directory, gitops.Line(root)) {
			bases[key] = ""
			continue
		}
		head, err := repositoryGit(ctx, t.Directory, "show-ref", "--verify", "--hash", "--", "refs/heads/"+t.Branch)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil {
			bases[key] = ""
			continue
		}
		bases[key] = strings.TrimSpace(head)
	}
	return bases, nil
}

func CheckBranches(ctx context.Context, targets []RepoTarget, expected map[string]string) error {
	if len(expected) == 0 {
		return ctx.Err()
	}
	actual, err := ProbeBranches(ctx, targets)
	if err != nil {
		return err
	}
	if !maps.Equal(actual, expected) {
		return i18n.New("开发分支已变化，请重试")
	}
	return ctx.Err()
}

// LocateTargets runs TokenSave on ephemeral detached checkouts across 1..N repositories
// and interleaves verified Locations round-robin. Checkouts are always deleted immediately.
func LocateTargets(ctx context.Context, location, binary string, targets []RepoTarget, bases map[string]string, req evidence.Request, check func(context.Context) error) ([]evidence.Location, evidence.Result, error) {
	if len(targets) == 0 || strings.TrimSpace(binary) == "" {
		return nil, evidence.Result{}, nil
	}
	var active []RepoTarget
	for _, t := range targets {
		if t.Branch != "" && bases[targetKey(t)] != "" {
			active = append(active, t)
		}
	}
	if len(active) == 0 {
		return nil, evidence.Result{Reason: "分支未检出，跳过代码定位"}, nil
	}
	gitBin, err := gitops.Executable()
	if err != nil {
		return nil, evidence.Result{Reason: "Git 不可用"}, nil
	}
	gitBin, err = filepath.EvalSymlinks(gitBin)
	if err != nil {
		return nil, evidence.Result{Reason: "Git 不可用"}, nil
	}
	multiRepo := len(targets) > 1
	deadline := time.Now().Add(12 * time.Second)
	var groups [][]evidence.Location
	var total evidence.Result
	for i, t := range active {
		if check != nil {
			if err := check(ctx); err != nil {
				return nil, evidence.Result{}, err
			}
		}
		if !filepath.IsAbs(t.Directory) || !outside(gitBin, t.Directory) {
			total.Rejected++
			continue
		}
		rem := time.Until(deadline)
		if rem <= 0 {
			total.Reason = "多仓代码定位超时"
			break
		}
		perRepo := min(rem, max(3*time.Second, rem/time.Duration(len(active)-i)))
		hits, st, err := locateOne(ctx, location, binary, t, bases[targetKey(t)], req, perRepo, multiRepo)
		if err != nil {
			return nil, evidence.Result{}, err
		}
		total.Hits += st.Hits
		total.Accepted += st.Accepted
		total.Rejected += st.Rejected
		if total.Reason == "" && st.Reason != "" {
			total.Reason = st.Reason
		}
		if len(hits) > 0 {
			groups = append(groups, hits)
		}
		if check != nil {
			if err := check(ctx); err != nil {
				return nil, evidence.Result{}, err
			}
		}
	}
	limit := min(12, max(7, 3*len(active)))
	return interleaveLocations(groups, limit), total, nil
}

func locateOne(ctx context.Context, location, binary string, t RepoTarget, expectedBase string, req evidence.Request, timeout time.Duration, multiRepo bool) ([]evidence.Location, evidence.Result, error) {
	copy, base, err := checkout(ctx, location, Task{Directory: t.Directory, Branch: t.Branch})
	if err != nil {
		if ctx.Err() != nil {
			return nil, evidence.Result{}, ctx.Err()
		}
		return nil, evidence.Result{Reason: "副本不可用"}, nil
	}
	defer copy.close(false)
	dir := copy.root.Name()
	if base != expectedBase {
		return nil, evidence.Result{}, i18n.New("开发分支在定位期间已变化，请重试")
	}
	repoReq := req
	repoReq.Project = t.Project
	repoReq.Branch = t.Branch
	repoReq.Group = t.Group
	hits, st := TokenSave{Binary: binary, Repository: t.Directory, Timeout: timeout}.Locate(ctx, dir, repoReq)
	if ctx.Err() != nil {
		return nil, evidence.Result{}, ctx.Err()
	}
	if multiRepo {
		for i := range hits {
			hits[i].Project = t.Project
		}
	}
	return hits, st, nil
}

func interleaveLocations(groups [][]evidence.Location, limit int) []evidence.Location {
	var out []evidence.Location
	for depth := 0; len(out) < limit; depth++ {
		added := false
		for _, g := range groups {
			if depth < len(g) {
				out = append(out, g[depth])
				added = true
				if len(out) >= limit {
					break
				}
			}
		}
		if !added {
			break
		}
	}
	return out
}
