package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

const planRead = `select json_object(
 'revision',(select value from preferences where key='planning_revision'),
 'lines',json((select json_group_array(json_object('id',id,'name',name,'description',description,'tone',tone,'ownerId',coalesce(owner_id,0),'archivedAt',archived_at)) from business_lines)),
 'goals',json((select json_group_array(json_object('businessLineId',business_line_id,'versionId',version_id,'goal',goal,'ownerId',coalesce(owner_id,0))) from business_line_versions)),
 'assignments',json((select json_group_array(json_object('id',id,'versionId',version_id,'actorId',actor_id,'startDate',start_date,'endDate',end_date,'percent',percent,'role',role,'revision',revision,'squadId',coalesce(squad_id,0))) from version_assignments)),
 'handoffs',json((select json_group_array(json(body) order by id) from planning_events)),
 'profiles',json(coalesce((select body from planning_ops where id='profiles'),'{}'))
)`

func (s *Store) ReadPlanning(ctx context.Context, roster string) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if roster != "" {
		_, err = tx.ExecContext(ctx, `delete from local_actors;
    insert into local_actors select value->>'id',json_patch(value,coalesce((select json_extract(body,'$."'||(value->>'id')||'"') from planning_ops where id='profiles'),'{}')) from json_each(?1,'$.actors');
    delete from local_squads;
    insert into local_squads select value->>'id',value from json_each(?1,'$.squads');`, roster)
		if err != nil {
			return "", err
		}
	}
	var p []byte
	if err := tx.QueryRowContext(ctx, planRead).Scan(&p); err != nil {
		return "", err
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return "", err
	}
	raw, err := json.Marshal(struct {
		Workspace
		Planning json.RawMessage `json:"planning"`
	}{data, p})
	if err != nil {
		return "", err
	}
	return string(raw), tx.Commit()
}

func (s *Store) CommitPlanning(ctx context.Context, body string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var expected, current int64
	var key string
	if err = tx.QueryRowContext(ctx, `select ?1->>'expected',?1->>'key',value from preferences where key='planning_revision'`, body).Scan(&expected, &key, &current); err != nil {
		return err
	}
	if key == "" || key == "profiles" {
		return i18n.New("无效操作")
	}
	var saved string
	if err = tx.QueryRowContext(ctx, "select body from planning_ops where id=?", key).Scan(&saved); err == nil {
		return nil
	} else if err != sql.ErrNoRows {
		return err
	}
	if expected != current {
		return i18n.New("修订冲突，请刷新核对")
	}
	if err := validateHandoffs(ctx, tx, body); err != nil {
		return err
	}
	for _, stmt := range planningWrites {
		if _, err = tx.ExecContext(ctx, stmt, body); err != nil {
			return err
		}
	}
	if err = validateRecipients(ctx, tx, body); err != nil {
		return err
	}
	var invalid int
	if err = tx.QueryRowContext(ctx, invalidPlan).Scan(&invalid); err != nil {
		return err
	}
	if invalid != 0 {
		return i18n.New("人员安排越界、重叠或引用错误")
	}
	if _, err = tx.ExecContext(ctx, "update preferences set value=value+1 where key='planning_revision'"); err != nil {
		return err
	}
	return tx.Commit()
}

var planningWrites = []string{
	`insert into planning_ops values(?1->>'key',?1)`,
	`insert or replace into planning_ops values('profiles',?1->'profiles')`,
	`update local_actors set body=json_patch(body,value) from json_each(?1,'$.profiles') j where local_actors.id=cast(j.key as integer)`,
	`insert into business_lines select value->>'id',value->>'name',value->>'description',value->>'tone',value->>'ownerId',value->>'archivedAt'
 from json_each(?1,'$.lines') where true on conflict(id) do update set name=excluded.name, description=excluded.description,tone=excluded.tone,owner_id=excluded.owner_id,archived_at=excluded.archived_at`,
	`delete from business_line_versions where (business_line_id,version_id) in (select value->>'businessLineId',value->>'versionId' from json_each(?1,'$.removedGoals'))`,
	`insert or replace into business_line_versions select value->>'businessLineId',value->>'versionId',value->>'goal',value->>'ownerId' from json_each(?1,'$.goals')`,
	`delete from version_assignments where id in (select value from json_each(?1,'$.removed'))`,
	`insert into version_assignments select value->>'id',value->>'versionId',value->>'actorId',value->>'startDate',value->>'endDate',value->>'percent',value->>'revision',value->>'role',value->>'squadId' from json_each(?1,'$.assignments')`,
	`update versions set sort_order=value->>'sortOrder',owner_id=value->>'ownerId',name=value->>'name',description=value->>'description',health=value->>'health',state=value->>'state',start_date=value->>'startDate',release_date=value->>'releaseDate'
 from json_each(?1,'$.versions') j where versions.id=j.value->>'id'`,
	`update requirements set version_id=nullif(value->>'versionId',0), direction=value->>'direction',business_line_id=nullif(value->>'businessLineId',0),
 assignee=value->>'assignee',assignee_actor_id=nullif(value->>'assigneeActorId',0),squad_id=value->>'squadId',planned_date=nullif(value->>'plannedDate',''),
 planned_start_time=nullif(value->>'plannedStartTime',''),planned_end_time=nullif(value->>'plannedEndTime',''),
 product_actor_id=value->>'productActorId',engineer_id=value->>'engineerId',updated_at=value->>'updatedAt'
 from json_each(?1,'$.issues') j where requirements.id=j.value->>'id'`,
	`insert into planning_events(requirement_id,body) select value->>'requirementId',value from json_each(?1,'$.events')`,
	`insert into logs(requirement_id,kind,text,created_at) select value->>'id','system',?1->>'message',value->>'updatedAt' from json_each(?1,'$.issues')`,
}

const invalidPlan = `select exists(
 select 1 from version_assignments a join versions v on v.id=a.version_id
 where a.start_date<>'' and (a.start_date<v.start_date or (v.release_date<>'' and a.end_date>v.release_date)
 or exists(select 1 from version_assignments b where b.version_id=a.version_id and b.actor_id=a.actor_id and a.id<>b.id and a.start_date<=b.end_date and b.start_date<=a.end_date))
 union all select 1 from requirements c join requirements p on p.id=c.parent_id where p.parent_id is not null or p.version_id is not c.version_id or p.business_line_id is not c.business_line_id
)`
