import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'vite'

const require = createRequire(resolve(process.argv[2] || '.', 'package.json'))
const { PGlite } = require('@electric-sql/pglite')
const db = new PGlite()
// Replace only the HTTP transport. Named PostgREST arguments resolve against
// the migrated database, with the same authenticated role and RLS as production.
const transport = { name: 'pglite-postgrest', enforce: 'pre',
  resolveId(id, importer) {
    if (id === './supabase-client' && /workflow-(?:history-client|lease)\.ts/.test(importer ?? '')) return '\0pglite-postgrest'
  },
  load(id) { if (id === '\0pglite-postgrest') return 'export const getSupabase=()=>globalThis.workflowDatabaseTransport' },
}
const vite = await createServer({ configFile: false, appType: 'custom', resolve: { alias: { '@': resolve('.') } },
  plugins: [transport], server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } })
const file = p => readFileSync(p,'utf8')
const query = async (sql,args=[]) => (await db.query(sql,args)).rows[0]?.v
const rpc = (name,args) => query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) v`,args)
const as = n => db.exec(`set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${n}'`)
try {
  await db.exec(`create role authenticated; create role anon; create role service_role; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create publication supabase_realtime; grant usage on schema auth to authenticated;
    alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
    alter default privileges in schema public grant usage,select on sequences to authenticated;`)
  for (const f of readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort()) {
    if (f.startsWith('202612160002')) await db.exec(file('tests/postgres/legacy.sql'))
    await db.exec(file('supabase/migrations/'+f))
  }
  await db.exec(file('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0]); await db.exec('reset role')
  const p = Number(await query("insert into projects(team_id,name,canonical_remote,sort_order) values(1,'API','https://github.com/org/api.git',1) returning id v"))
  await db.exec('set role authenticated'); await as(1)
  const cmd = (c,rev=null) => rpc('workspace_command',[1,rev,crypto.randomUUID(),JSON.stringify(c)])
  const rid = Number(await cmd({kind:'issue',input:{id:0,versionId:0,title:'订单',acceptance:'下单成功',assigneeActorId:5,productActorId:1,engineerId:5,projects:[{projectId:p,group:'backend',state:'todo',branch:'feat/api',baseBranch:'main',pushTarget:''}]}}))
  const key = 'req:'+rid
  const q = {id:crypto.randomUUID(),revision:0,question:'范围？',impact:'国内',suggestion:'国内',required:true}
  const rev = async () => (await rpc('planning_workspace',[1])).planning.revision
  await as(2); await cmd({kind:'handoff',requirementId:rid,action:'submit',expectedRound:0,summary:'确认',questions:[q]},await rev())
  await as(1); await cmd({kind:'handoff',requirementId:rid,action:'confirm',expectedRound:1,questions:[{...q,revision:1,answer:'国内'}]},await rev())
  const snapshot = await query('select source::text v from handoff_events where requirement_id=$1 order by id desc limit 1',[rid])
  const { serializeCloudWorkflowRecord: encode, serializeWithCloudBaseline: withBase, fromCloudWorkflowRecordDTO: decode } = await vite.ssrLoadModule('/lib/cloud/workflow-record-schema.ts')
  const step = slot => ({ id:slot, slot, label:slot })
  const steps = [step('freeze'),step('architect'),step('coder'),step('tester'),{...step('review'),actorId:5}]
  const target = { projectId:p,directoryId:0,projectName:'API',group:'backend',branch:'feat/api' }
  const plan = { teamId:1,requirementId:rid,workflow:'signed',name:'订单',steps,risk:{level:2,reasons:[],multi:false,policy:{}},skipped:[],cloud:true,targets:[target],explicitReturns:true }
  const policy = {targetActors:{[JSON.stringify(['project',p,'backend'])]:0},approvals:{tester:0},parallel:false,experts:[]}
  let record = {policy,run:{plan,snapshot,runId:crypto.randomUUID(),cursor:0,log:[]}}
  let version = 0
  const secret = 'invoice.total += chargeAmount;'
  const payload = () => { const body = encode(record,false); assert.ok(!body.includes(secret) && !body.includes('chargeAmount')); return body }
  const write = async (rpcName,...credentials) => {version=(await rpc(rpcName,[1,key,version,payload(),...credentials])).revision}
  await write('workflow_draft_save')
  const append = (kind,text,fields={},move=false) => {
    const r=record.run; const s=steps[r.cursor]
    r.log.push({step:s,kind,by:'授权成员',operatorId:kind==='freeze'?1:5,at:'2026-12-23',round:1,text,...fields}); if(move) r.cursor++
  }
  append('freeze','已确认',{},true); record.run.revision=1; await write('workflow_transition'); await as(2)
  const job={id:'dto-job',label:'评估',status:'queued',at:'t'}; record.job=job
  const lease=await rpc('workflow_lease_acquire',[1,key,version,payload(),job.id,90]); version=lease.revision; job.status='running'
  const save=async(done=false)=>{if(done) delete record.job; await write('workflow_lease_commit',lease.leaseId,lease.leaseToken,done?'complete':'save')}
  const output={kind:'tasks',producer:'architect',round:1,items:[{id:'AC1',text:secret}]}
  append('draft',secret,{output}); record.pending={text:secret,evidence:{},resolutions:{}}; await save()
  record.pending.text='人工补充 · '+secret.slice(9); await save(); delete record.pending
  append('pass','人工补充 · '+secret.slice(9),{output},true); await save()
  const result={artifact:'20261223-71',digest:'a'.repeat(64),baseCommit:'b'.repeat(40),branch:target.branch,directory:'C:/Users/bob/copy',summary:secret,changes:[{status:'M',path:'src/order.ts'}],moreChanges:false}
  append('edit',secret,{product:{target,result}}); await save(); append('pass','人工交付',{},true); await save()
  append('verify',secret,{check:{artifact:result.artifact,digest:result.digest,base:result.baseCommit,status:'passed',report:'隔离 node --test\nok 1 - AC1 '+secret+'\nstdout: secret\n# pass 1',diff:'secret'}}); await save(true)
  const read=async()=> (await rpc('workflow_record_read',[1,key])).body
  const baseline=await read(); const original=JSON.parse(baseline)
  const check=original.run.log.at(-1).check
  assert.deepEqual(check.structured,{status:'passed',passedCount:1,failedCount:0,cases:[{id:'AC1',title:'AC1',passed:true}],redacted:true,reason:'structured_tap_only'})
  record=decode(original); assert.equal(record.run.runId,original.run.runId); record.pending={text:'人工核验订单号',evidence:{},resolutions:{}}
  const edited=withBase(record,false,baseline)
  assert.deepEqual(JSON.parse(edited).run,original.run)
  await rpc('workflow_draft_save',[1,key,version,edited]); assert.deepEqual(JSON.parse(await read()).run.log.at(-1).check,check)
  globalThis.workflowDatabaseTransport = { rpc(name,args) {
    const params=Object.keys(args)
    assert.match(name,/^workflow_[a-z_]+$/)
    assert.ok(params.every(k=>/^p_[a-z_]+$/.test(k)))
    const promise=query(`select public.${name}(${params.map((k,i)=>`${k} => $${i+1}`)}) v`,Object.values(args))
      .then(data=>({data,error:null}),error=>({data:null,error}))
    return Object.assign(promise,{abortSignal:()=>promise})
  }}
  const {openJournal}=await vite.ssrLoadModule('/lib/orchestration/journal.ts')
  const {createCloudWorkflowBackend}=await vite.ssrLoadModule('/lib/cloud/workflow-record-repository.ts')
  const map=new Map()
  const storage={getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k),setItem:(k,v)=>map.set(k,v)}
  const backend=k=>createCloudWorkflowBackend(1,k,undefined,{targets:[target]})
  const journal=await openJournal(storage,key,backend(key))
  const current=journal.current()
  await journal.save(current,{...current,pending:{text:'另一设备的人工核验',resolutions:{},evidence:{}}})
  assert.equal(JSON.parse(await read()).pending.text,'另一设备的人工核验')
  assert.deepEqual(JSON.parse(await read()).run.log.at(-1).check,check)
  const receipts = await rpc('workflow_current_receipts',[1,key]); assert.ok(receipts.some(r=>r.eventKind==='verify_receipt'))
  // Re-saving pending through slim DTO keeps critical receipt fields intact across devices.
  await db.exec('begin')
  try {
    for (const [status,structured] of [['passed',{status:'passed',redacted:true,reason:'raw_log_omitted'}],['manual',undefined],['failed',{status:'failed',redacted:true,reason:'raw_log_omitted'}]]) {
      const row=await rpc('workflow_record_read',[1,key]); const stored=JSON.parse(row.body)
      const j={...job,id:crypto.randomUUID(),status:'queued'}
      const acq=await rpc('workflow_lease_acquire',[1,key,row.revision,JSON.stringify({...stored,job:j}),j.id])
      const prior=stored.run.log.at(-1)
      const legacyCheck={artifact:check.artifact,digest:check.digest,base:check.base,status,report:'独立验证摘要',diff:'',structured}
      stored.run.log.push({...prior,text:'独立验证结果',check:legacyCheck})
      await rpc('workflow_lease_commit',[1,key,acq.revision,JSON.stringify(stored),acq.leaseId,acq.leaseToken,'complete'])
      const another=await openJournal(storage,key,backend(key))
      const prev=another.current()
      await another.save(prev,{...prev,pending:{text:status,evidence:{},resolutions:{}}})
      const savedLog=JSON.parse(await read()).run.log
      assert.equal(savedLog.length,stored.run.log.length)
      assert.equal(savedLog.at(-1).check.status,status)
      assert.equal(savedLog.at(-1).check.digest,check.digest)
    }
  } finally { await db.exec('rollback') }
  const history={...record,run:{...record.run,runId:undefined},previous:[{...record.run,runId:undefined}]}
  const archive=await rpc('workflow_history_import',[1,key,encode(history,false)])
  assert.equal((await rpc('workflow_history_read',[1,key]))[0].archiveId,archive.archiveId)
  const old=await rpc('workflow_history_read',[1,key,null,archive.archiveId]); assert.equal(old.trusted,false); assert.deepEqual(JSON.parse(old.body).policy,policy)
  assert.deepEqual(await rpc('workflow_current_receipts',[1,key]),receipts)
  const bad=JSON.parse(old.body); bad.leaseToken='leaked-secret'
  await assert.rejects(rpc('workflow_history_import',[1,key,JSON.stringify(bad)]),/FORBIDDEN_SECRET_FIELD/)
  // Personal caches are isolated even when interrupted in the middle of a job.
  const legacyKey='req:1'
  await db.exec('reset role')
  const web=Number(await query("insert into projects(team_id,name,canonical_remote,sort_order) values(1,'Web','https://github.com/org/web.git',2) returning id v"))
  await db.exec('set role authenticated')
  const oldTarget={...target,projectId:undefined,directoryId:9}
  const oldWeb={projectName:'Web',branch:'feat/web',group:'frontend',directoryId:12}
  const trusted=[{...target,directoryId:9,bindingState:'manual'},{...oldWeb,projectId:web,bindingState:'manual'}]
  const localKey='[12,\"frontend\"]', cloudKey=JSON.stringify(['project',web,'frontend'])
  const localPolicy={...policy,targetActors:{[localKey]:0}}
  const legacyRun={...record.run,runId:undefined,plan:{...plan,cloud:undefined,requirementId:1,targets:[oldTarget,oldWeb],
    risk:{...plan.risk,policy:localPolicy},steps:plan.steps.map(s=>s.slot==='coder'?{...s,targetActors:{[localKey]:5}}:s)},
    log:record.run.log.map(e=>e.product?{...e,product:{...e.product,target:oldTarget}}:e)}
  const failedRun={...legacyRun,log:legacyRun.log.map(e=>e.check?{...e,check:{...e.check,status:'failed',report:'隔离测试未通过',structured:undefined}}:e)}
  const legacy={...record,policy:localPolicy,run:legacyRun,previous:[failedRun],job:{...job,status:'running'},
    pending:{text:'待核对',evidence:{[localKey]:'PR #76'},resolutions:{},contracts:{[localKey]:'page:number'}}}
  map.set(legacyKey,JSON.stringify(legacy))
  const legacyBackend=()=>createCloudWorkflowBackend(1,legacyKey,undefined,{targets:trusted})
  const migrated=await openJournal(storage,legacyKey,legacyBackend())
  assert.ok(!migrated.current().run && !map.has(legacyKey))
  const reopened = await openJournal(storage,legacyKey,legacyBackend())
  assert.deepEqual(reopened.current().policy,migrated.current().policy)
  assert.equal(reopened.current().policy.targetActors[cloudKey],0)
  const [summary]=await migrated.archives.list()
  const archived=await migrated.archives.read(summary.archiveId)
  assert.equal(archived.job,undefined);assert.equal(archived.run.runId,undefined);assert.equal(archived.previous[0].runId,undefined)
  assert.equal(archived.run.log.at(-1).check.status,'passed')
  assert.equal(archived.previous[0].log.at(-1).check.status,'failed')
  assert.equal(archived.pending.evidence[cloudKey],'PR #76')
  assert.equal(archived.previous[0].plan.risk.policy.targetActors[cloudKey],0)
  assert.equal(archived.run.plan.steps.find(s=>s.slot==='coder').targetActors[cloudKey],5)
  assert.equal(archived.run.log.find(e=>e.product).product.target.projectId,p)
  assert.deepEqual(await rpc('workflow_current_receipts',[1,legacyKey]),[])
  // A deployed old run must use restart, never a blind draft overwrite.
  await db.exec('reset role')
  await db.query('update workflow_records set revision=revision+1,body=$2 where team_id=1 and record_key=$1',[legacyKey,JSON.stringify(legacy)])
  await db.exec('set role authenticated')
  const legacyJournal=await openJournal(storage,legacyKey,legacyBackend())
  assert.equal(legacyJournal.readOnly,true);assert.equal(legacyJournal.canRestart,true)
  const fresh={policy:{},run:{plan:{...legacyRun.plan,workflow:'clarify',targets:[],steps:[step('clarifier'),step('freeze')]},snapshot,runId:crypto.randomUUID(),log:[],cursor:0}}
  await legacyJournal.save(legacyJournal.current(),fresh)
  assert.equal(legacyJournal.readOnly,false)
  assert.equal(JSON.parse((await rpc('workflow_record_read',[1,legacyKey])).body).run.runId,fresh.run.runId)
  console.log('DTO round-trip, machine boundaries, policy overrides, archive import/list/detail and deployed restart passed')
} finally { delete globalThis.workflowDatabaseTransport; await vite.close(); await db.close() }
