package workspace

import (
	"fmt"
	"slices"

	"railmark/internal/model"
)

func Transition(label, before, after string) string {
	if before == "" {
		before = "未设置"
	}
	if after == "" {
		after = "未设置"
	}
	return fmt.Sprintf("%s：%s → %s", label, before, after)
}

type branchKey struct {
	projectID int64
	branch    string
}

func AddBranchConflicts(data *model.Workspace) {
	activeVersions := make(map[int64]string)
	for _, v := range data.Versions {
		if v.State == "open" {
			activeVersions[v.ID] = v.Name
		}
	}
	bindings := make(map[branchKey]map[int64]string)
	for _, r := range data.Requirements {
		if activeVersions[r.VersionID] == "" {
			continue
		}
		for _, d := range r.Projects {
			branch := model.LocalBranchName(d.Branch)
			if branch == "" {
				continue
			}
			key := branchKey{d.ProjectID, branch}
			if bindings[key] == nil {
				bindings[key] = make(map[int64]string)
			}
			bindings[key][r.VersionID] = activeVersions[r.VersionID]
		}
	}
	for i := range data.Requirements {
		r := &data.Requirements[i]
		if activeVersions[r.VersionID] == "" {
			continue
		}
		for j := range r.Projects {
			d := &r.Projects[j]
			for id, name := range bindings[branchKey{d.ProjectID, model.LocalBranchName(d.Branch)}] {
				if id != r.VersionID {
					d.Conflicts = append(d.Conflicts, name)
				}
			}
			slices.Sort(d.Conflicts)
		}
	}
}
