package railmark

import "context"

// The desktop delivery is authoritative. Never call this with cloud identifiers.
func (s *Store) DeliveryBinding(ctx context.Context, req, project, dir int64, group string) (branch, target, base string, revision int64, err error) {
	err = s.db.QueryRowContext(ctx, `select d.branch,d.push_target,d.base_branch,r.revision
 from deliveries d join requirements r on r.id=d.requirement_id join directories x on d.directory_id=x.id
 left join versions v on v.id=r.version_id where r.id=? and x.project_id=? and x.id=? and d.group_name=?
 and r.state<>'canceled' and coalesce(v.state,'open')<>'released'`, req, project, dir, group).Scan(&branch, &target, &base, &revision)
	return
}
