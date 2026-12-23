package spaces

import (
	"encoding/json"

	"railmark/lib/i18n"
)

type raw = json.RawMessage
type entity struct {
	ID          int64
	TeamID      int64
	Kind        string
	UserID      string
	DisplayName string
	ActorIDs    []int64
}

func entities(items []raw) (map[int64]entity, error) {
	result := map[int64]entity{}
	for _, v := range items {
		var e entity
		if json.Unmarshal(v, &e) != nil || e.ID < 1 || result[e.ID].ID != 0 {
			return nil, i18n.New("名册中存在重复或无效编号，请核对原始资料")
		}
		result[e.ID] = e
	}
	return result, nil
}

func validate(s Snapshot, prior *Snapshot) error {
	if !validKey(s.Profile) || s.Next < 1 || s.Actors == nil || s.Squads == nil || s.Invites == nil || s.Workflows == nil {
		return mismatch
	}
	teams := map[int64]bool{}
	keys := map[string]bool{}
	for _, t := range s.Teams {
		if t.ID <= 0 || teams[t.ID] || t.Source != "local" || t.Name == "" {
			return mismatch
		}
		if s.Revision != 0 && prior == nil && !validKey(t.SpaceKey) {
			return mismatch
		}
		if prior != nil && prior.Key(t.ID) != t.SpaceKey {
			return mismatch
		}
		if t.SpaceKey != "" && keys[t.SpaceKey] {
			return mismatch
		}
		teams[t.ID] = true
		keys[t.SpaceKey] = true
	}
	if !teams[1] || !teams[s.Active] {
		return mismatch
	}
	if prior != nil {
		if s.Next < prior.Next {
			return mismatch
		}
		for _, t := range prior.Teams {
			if !teams[t.ID] {
				return mismatch
			}
		}
	}
	actors, err := entities(s.Actors)
	if err != nil {
		return err
	}
	for i, items := range [][]raw{s.Actors, s.Squads} {
		rows, err := entities(items)
		if err != nil {
			return err
		}
		var previous map[int64]entity
		if prior != nil {
			previous, err = entities([][]raw{prior.Actors, prior.Squads}[i])
			if err != nil {
				return err
			}
		}
		for id, e := range rows {
			if !teams[e.TeamID] || id >= s.Next {
				return mismatch
			}
			if i == 1 {
				for _, member := range e.ActorIDs {
					if actors[member].TeamID != e.TeamID {
						return mismatch
					}
				}
			}
			if prior == nil {
				continue
			}
			old, ok := previous[id]
			if !ok {
				if id < prior.Next {
					return mismatch
				}
				continue
			}
			if old.TeamID != e.TeamID || old.Kind != e.Kind || old.UserID != e.UserID {
				return mismatch
			}
			// Human renames are authoritative in planning_ops, not this cache.
			if old.Kind == "human" && old.DisplayName != e.DisplayName {
				return mismatch
			}
		}
	}
	return nil
}

// Only the verified native snapshot may feed the existing planning transaction.
func (s Snapshot) Roster(id int64) (string, error) {
	if s.Key(id) == "" {
		return "", mismatch
	}
	result := map[string][]raw{"actors": {}, "squads": {}}
	for name, items := range map[string][]raw{"actors": s.Actors, "squads": s.Squads} {
		for _, v := range items {
			var e entity
			if err := json.Unmarshal(v, &e); err != nil {
				return "", err
			}
			if e.TeamID == id {
				result[name] = append(result[name], v)
			}
		}
	}
	b, err := json.Marshal(result)
	return string(b), err
}
