import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { createWorkflowFixture,uid } from './workflow-integration-db.mjs'

const fixture=await createWorkflowFixture(process.argv[2] ?? '.')
const tokens=[crypto.randomUUID(),crypto.randomUUID()]
const dir=await mkdtemp(join(tmpdir(),'railmark-integration-'))
const devices=new Map()
const server=createServer(async(req,res)=>{
  try {
    const token=req.headers.authorization?.replace(/^Bearer /,''); const n=tokens.indexOf(token)+1
    assert.ok(n,'missing test credential')
    const url=new URL(req.url,'http://localhost'); const path=url.pathname
    const chunks=[]; for await(const chunk of req) chunks.push(chunk)
    const params=chunks.length?JSON.parse(Buffer.concat(chunks)):null
    let value
    if (path.startsWith('/rest/v1/rpc/')) value=await fixture.serve(uid(n),path.slice('/rest/v1/rpc/'.length),params)
    else if (path==='/rest/v1/handoff_events') value=await fixture.handoff(uid(n),url.searchParams)
    else if (path==='/fixture') {
      assert.equal(n,1);assert.equal(typeof params.machine,'boolean')
      value={ids:fixture.ids,actors:await fixture.configureTeam(params.machine),project:fixture.project,web:fixture.web,archive:fixture.archive,devices:Object.fromEntries([...devices].map(([k,v])=>[k,v.meta]))}
    }
    else if (path==='/native') {
      const d=devices.get(params.device);assert.ok(d)
      const id=++d.sequence
      const result=await new Promise((resolve,reject)=>{
        d.pending.set(id,{resolve,reject});d.child.stdin.write(JSON.stringify({...params,id})+'\n')
      })
      if(result.error)throw Error(result.error);value=result.value
    } else throw Error('unexpected integration route')
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))
  } catch(e){console.error(req.url,e.message);res.statusCode=400;res.end(JSON.stringify({message:e.message}))}
})
try {
  server.listen(0,'127.0.0.1');await once(server,'listening'); const endpoint='http://127.0.0.1:'+server.address().port
  const binary=join(dir,'worker');execFileSync('go',['test','-c','-tags','desktopintegration','-o',binary,'./internal/desktop/workflow'],{stdio:'inherit'})
  for(const device of ['A','B']){
    const child=spawn(binary,['-test.run','^TestCloudWorkflowIntegrationPipe$'],{env:{...process.env,RAILMARK_DEVICE:device,RAILMARK_INTEGRATION_ENDPOINT:endpoint},stdio:['pipe','pipe','inherit']})
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    const d={child,stopped:once(child,'exit'),sequence:0,pending:new Map()};devices.set(device,d)
    d.meta=JSON.parse((await lines.next()).value)
    d.read=(async()=>{
      try {
        for await(const line of lines){
          if(line==='PASS')continue
          const reply=JSON.parse(line),waiter=d.pending.get(reply.id)
          assert.ok(waiter);d.pending.delete(reply.id);waiter.resolve(reply)
        }
      }finally{for(const waiter of d.pending.values())waiter.reject(Error('native test bridge closed'))}
    })()
  }
  const metadata=devices.get('A').meta
  assert.notEqual(metadata.directoryId,devices.get('B').meta.directoryId)
  const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:endpoint,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',RAILMARK_UI_TOKENS:JSON.stringify(tokens)}
  const browser=spawn('node',['node_modules/vitest/vitest.mjs','run','--config','tests/postgres/workflow-ui.config.mts'],{env,stdio:'inherit'})
  const [status]=await once(browser,'exit');assert.equal(status,0,'RequirementWorkflow browser acceptance')
  for(const id of fixture.ids.slice(0,3)){
    const key='req:'+id;const row=await fixture.serve(uid(1),'workflow_record_read',{p_team_id:1,p_key:key})
    const receipts=await fixture.serve(uid(1),'workflow_current_receipts',{p_team_id:1,p_key:key});const run=JSON.parse(row.body).run
    assert.equal(row.locked,false);assert.equal(run.cursor,run.plan.steps.length);assert.ok(!JSON.parse(row.body).job)
    assert.equal(receipts.filter(r=>r.eventKind==='review_decision').length,1);assert.ok(receipts.some(r=>r.eventKind==='tester_pass'))
    assert.ok(tokens.every(s=>!row.body.includes(s)));assert.ok(!/leaseToken|leaseId|\/Users\/|diff --git|export const n|LocalOnlyEditorSummary/.test(row.body))
    const shared=row.body+JSON.stringify(receipts)
    for(const [privateId,cred] of fixture.credentials){
      assert.ok(!shared.includes(privateId)&&!shared.includes(cred.token))
      if(cred.key===key)assert.equal(cred.terminals,1)
    }
    if(id===fixture.ids[0])assert.ok(receipts.some(r=>r.eventKind==='manual_delivery'))
    else {
      for(const target of run.plan.targets){
        const edit=receipts.findLast(r=>r.eventKind==='delivery_product'&&r.projectId===target.projectId&&r.groupName===target.group)
        assert.ok(edit)
        if(edit.projectId===fixture.project)assert.equal(edit.baseCommit,metadata.base)
        assert.match(edit.digest,/^[0-9a-f]{64}$/)
        assert.ok(receipts.some(r=>r.eventKind==='verify_receipt'&&r.artifact===edit.artifact&&r.status==='passed'))
      }
    }
  }
  assert.ok(!fixture.calls.some(c=>c.fn==='workflow_execution_authorize'&&c.key==='req:'+fixture.ids[0]))
  assert.deepEqual(new Set(fixture.calls.filter(c=>c.fn==='workflow_execution_authorize').map(c=>c.action)),new Set(['edit','verify','recheck']))
  await fixture.db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid(3)])
  await assert.rejects(fixture.db.query('select workflow_record_read(1,$1)',['req:'+fixture.ids[2]]),/TEAM_ACCESS|权限|团队/)
  console.log('Verified completed/unlocked DB state, current per-target receipts and isolated cross-team access.')
} finally {
  for(const d of devices.values()){d.child.stdin.end();const [code]=await d.stopped;await d.read;if(code!==0)process.exitCode=1}
  server.close();await fixture.db.close();await rm(dir,{recursive:true,force:true})
}
