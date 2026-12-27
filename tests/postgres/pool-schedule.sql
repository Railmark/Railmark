-- The acceptance fixture contains an unscheduled parent (1), a child (2) and two open versions.
begin;
do $$
declare
 rev bigint:=(planning_workspace(1)#>>'{planning,revision}')::bigint;
 move jsonb:='{"kind":"batch","schedule":{"kind":"batch","ids":[1],"versionId":2,"dates":"keep",
    "scheduleById":{"2":{"plannedDate":"2027-01-11","plannedStartTime":"11:30","plannedEndTime":"12:00"}}}}';
 restore jsonb:='{"kind":"batch","schedule":{"kind":"batch","ids":[1],"versionId":0,"dates":"keep",
    "scheduleById":{"2":{"plannedDate":"2026-12-22","plannedStartTime":"11:30","plannedEndTime":"12:00"}}}}';
begin
 perform workspace_command(1,rev,'schedule-base','{"kind":"batch","ids":[1,2],"plannedDate":"2026-12-22",
   "plannedStartTime":"11:30","plannedEndTime":"12:00"}');
 perform workspace_command(1,rev+1,'schedule-move',move);
 perform workspace_command(1,rev+1,'schedule-move',move);
 if (select count(*) from requirements where id in (1,2) and version_id=2 and planned_start_time='11:30'
    and planned_end_time='12:00' and planned_date=case id when 1 then date '2026-12-22' else date '2027-01-11' end)<>2
 then raise exception 'incorrect per-item schedule';end if;
 begin
  perform workspace_command(1,rev+1,'schedule-stale',restore);
  raise exception 'accepted stale undo';
 exception when others then if sqlerrm not like '修订冲突%' then raise;end if;end;
 begin
  perform workspace_command(1,rev+2,'schedule-scope',jsonb_set(restore,'{schedule,scheduleById,-1}',restore#>'{schedule,scheduleById,2}'));
  raise exception 'accepted out-of-scope override';
 exception when others then if sqlerrm<>'需求已变化' then raise;end if;end;
 begin
  perform workspace_command(1,rev+2,'schedule-slot',jsonb_set(restore,'{schedule,scheduleById,2,plannedEndTime}','"10:00"'));
  raise exception 'accepted invalid time slot';
 exception when others then if sqlerrm<>'计划时段无效' then raise;end if;end;
 if (select count(*) from requirements where id in (1,2) and version_id=2)<>2 then raise exception 'partial move';end if;
 perform workspace_command(1,rev+2,'schedule-undo',restore);
 if (select count(*) from requirements where id in (1,2) and version_id is null and planned_date='2026-12-22' and
   planned_start_time='11:30' and planned_end_time='12:00')<>2 then raise exception 'incorrect undo';end if;
end $$;
rollback;
