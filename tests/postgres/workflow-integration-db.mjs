import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'

export const uid = n => `00000000-0000-0000-0000-00000000000${n}`
export async function createWorkflowFixture(deps) {
  const { PGlite } = createRequire(resolve(deps, 'package.json'))('@electric-sql/pglite')
  const db = new PGlite()
  const sql = p => readFileSync(p, 'utf8')
  const query = async (s,args=[]) => (await db.query(s,args)).rows[0]?.v
  const as = n => db.exec(`set request.jwt.claim.sub='${uid(n)}'`)
  await db.exec(`create role authenticated; create role anon; create role service_role; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create publication supabase_realtime; grant usage on schema auth to authenticated;
    alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
    alter default privileges in schema public grant usage,select on sequences to authenticated;`)
  for (const f of readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort()) {
    if (f.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/'+f))
  }
  await db.exec(sql('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0]); await db.exec('reset role')
  const project = Number(await query("insert into projects(team_id,name,canonical_remote,sort_order) values(1,'API','https://github.com/org/api.git',1) returning id v"))
  const web = Number(await query("insert into projects(team_id,name,canonical_remote,sort_order) values(1,'Web','https://github.com/org/web.git',2) returning id v"))
  await db.exec('set role authenticated'); await as(3)
  await query("select create_team_with_owner('Other','EXT','Other') v")
  await as(1)
  const cmd = (c,rev=null) => query('select workspace_command(1,$1,$2,$3) v',[rev,crypto.randomUUID(),JSON.stringify(c)])
  const rev = async () => (await query('select planning_workspace(1) v')).planning.revision
  const coder = Number(await query("select id v from team_actors where team_id=1 and bot_role='coder'"))
  async function configureTeam(machine) {
    return db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[uid(1)])
      await tx.query("update team_actors set enabled=($1 and id=$2),bot_engine='claude' where team_id=1 and kind='bot'",[machine,coder])
      return (await tx.query(`select a.id,a.team_id as "teamId",a.kind,a.user_id as "userId",a.display_name as "displayName",a.enabled,
        a.bot_role as "botRole",a.bot_engine as "botEngine",m.role from team_actors a left join team_members m using (team_id,user_id) where a.team_id=1 order by a.id`)).rows
    })
  }
  const ids=[]
  for (const mode of ['human','desktop','multi','cancel']) {
    const desktop=mode!=='human'
    const targets=[{projectId:project,group:'backend',branch:'main',state:'todo',baseBranch:'main',pushTarget:''}]
    if(mode==='multi')targets.push({...targets[0],projectId:web,branch:'feature'})
    const rid = Number(await cmd({kind:'issue',input:{id:0,versionId:0,title:mode+' 联调',scope:'国内',acceptance:mode==='multi'?'两仓字段一致':'数值为一',assigneeActorId:5,productActorId:1,engineerId:5,projects:targets}}))
    const q={id:crypto.randomUUID(),revision:0,question:'范围？',impact:'国内',required:true}
    await as(2); await cmd({kind:'handoff',requirementId:rid,action:'submit',expectedRound:0,summary:'确认',questions:[q]},await rev())
    await as(1); await cmd({kind:'handoff',requirementId:rid,action:'confirm',expectedRound:1,questions:[{...q,revision:1,answer:'国内 SignedLimitAnchor'}]},await rev())
    const policy={workflow:'signed',bindings:{architect:5,contract:5,coder:desktop?coder:5,tester:1,review:1}}
    await query('select workflow_draft_save(1,$1,0,$2) v',['req:'+rid,JSON.stringify({schemaVersion:1,policy})]); ids.push(rid)
  }
  const archive=Number(await cmd({kind:'issue',input:{id:0,title:'历史接续',versionId:0,productActorId:1,engineerId:5,projects:[{projectId:project,group:'backend',branch:'main',state:'todo',baseBranch:'main',pushTarget:''}]}}))
  const names=new Set(['workspace_command','planning_workspace','workflow_record_read','workflow_current_receipts','workflow_draft_save','workflow_transition','workflow_lease_acquire','workflow_lease_renew','workflow_lease_commit','workflow_execution_authorize','workflow_history_read','workflow_history_import'])
  const calls=[],credentials=new Map()
  async function serve(user,fn,params) {
    assert.ok(names.has(fn)); const keys=Object.keys(params); assert.ok(keys.every(k=>/^(?:t|p_[a-z_]+)$/.test(k)))
    return db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user]); const args=keys.map((k,i)=>`${k} => $${i+1}`).join(',')
      const {rows}=await tx.query(`select public.${fn}(${args}) v`,Object.values(params))
      const result=rows[0].v
      calls.push({fn,key:params.p_key??'req:'+params.p_requirement_id,action:params.p_action})
      if(fn==='workflow_lease_acquire')credentials.set(result.leaseId,{key:params.p_key,token:result.leaseToken,terminals:0})
      if(fn==='workflow_lease_commit' && ['complete','release','interrupt'].includes(params.p_action))credentials.get(params.p_lease_id).terminals++
      return result
    })
  }
  async function handoff(user,p) {
    const n=k=>Number(p.get(k)?.split('.')[1]); const exact=p.get('id')?.startsWith('eq.')
    assert.equal(p.get('select'),'id,source,body'); if (!exact) {assert.equal(p.get('body->>action'),'eq.submit');assert.equal(p.get('order'),'id.desc');assert.equal(p.get('limit'),'1')}
    return db.transaction(async tx=>{await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);return (await tx.query(`select id,source,body from handoff_events where team_id=$1 and requirement_id=$2 and id ${exact?'=':'<'} $3 ${exact?'':"and body->>'action'='submit' and body->>'revision'=$4 order by id desc limit 1"}`,[n('team_id'),n('requirement_id'),n('id'),...(exact?[]:[String(n('body->>revision'))])])).rows})
  }
  return {db,ids,configureTeam,project,web,archive,calls,credentials,serve,handoff}
}
