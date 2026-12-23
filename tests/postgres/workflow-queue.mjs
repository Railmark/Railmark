import assert from 'node:assert/strict'
import { createServer } from 'vite'

// Only the PostgREST transport is replaced. Named parameters, privileges,
// credentials, revisions and trusted receipts are checked by the migrated DB.
export async function exerciseQueue(db, key, evidence, manual) {
  const names = [], calls = [], stats = { lostResponse: true }
  const invoke = async (fn, params) => {
    names.push(fn)
    const keys = Object.keys(params)
    const args = keys.map((k,i) => `${k} => $${i+1}`).join(',')
    const result = await db.query(`select public.${fn}(${args}) r`, Object.values(params))
    const data = result.rows[0].r
    if (fn === 'workflow_lease_commit') {
      calls.push(params.p_action)
      if (params.p_action === 'complete' && stats.lostResponse) {
        stats.lostResponse = false
        throw Error('response lost after commit')
      }
    }
    return { data, error: null }
  }
  globalThis.railmarkQueueTransport = { rpc(fn, params) {
    const p = invoke(fn, params); return Object.assign(p, { abortSignal: () => p })
  } }
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode:true, watch:null, ws:false },
    optimizeDeps: {noDiscovery:true}, resolve:{tsconfigPaths:true}, plugins:[{
      name:'postgres-queue-transport', enforce:'pre',
      resolveId(id) { if (id.endsWith('/supabase-client')) return '\0queue-db' },
      load(id) { if (id === '\0queue-db') return 'export const getSupabase=()=>globalThis.railmarkQueueTransport,isSupabaseConfigured=()=>false,mapAuthUser=()=>null' },
    }] })
  await db.exec('begin')
  try {
    const load = p => vite.ssrLoadModule('/lib/'+p+'.ts')
    const [{createCloudWorkflowBackend},{openJournal},{enqueue},{products,recheckCloud},{requireCloudWorkflowAuthorization}] = await Promise.all([
      load('cloud/workflow-record-repository'),load('orchestration/journal'),load('orchestration/queue'),load('orchestration/delivery'),load('cloud/workflow-authorization')])
    const storage = {getItem:()=>null, setItem:()=>assert.fail('cloud record written locally'),removeItem:()=>{}}
    const open = () => openJournal(storage,'queue:'+key,createCloudWorkflowBackend(1,key))
    let journal = await open()
    for (const slot of ['tester','review']) {
      const {run} = journal.current(), step=run.plan.steps[run.cursor]
      assert.equal(step.slot,slot)
      let after
      await enqueue(key,journal,'提交前复核',next=>{after=next},async (_checkpoint,control)=>{
        const target = {...run.plan.targets[0],directoryId:8,bindingState:'manual'}
        const product = [...products(run).values()][0]
        assert.equal(!!product,!manual)
        const probes = product && new Map([[product.result.artifact,{artifact:product.result.artifact,state:'present'}]])
        let rechecked = false
        await recheckCloud(run,{gitScope:'scope',cloudTeamId:1,control},[target],probes,async (wire,test)=>{
          assert.equal(test,false)
          const allowed = await requireCloudWorkflowAuthorization({teamId:1,requirementId:run.plan.requirementId,action:'recheck',
            handoffRevision:run.revision,snapshot:wire.snapshot,projectId:wire.projectId,group:wire.group,branch:wire.branch,
            lease:wire,stepId:wire.stepId,runId:wire.runId})
          assert.equal(allowed.stepId,wire.stepId); assert.equal(allowed.round,wire.round); assert.equal(allowed.epoch,wire.epoch)
          assert.notEqual(wire.jobId,allowed.leaseId)
          rechecked = true
          return product.check
        },!manual)
        assert.equal(rechecked,!manual)
        const operatorId = manual ? 1 : 5
        const event={step,operatorId,round:1,at:new Date().toISOString(),by:'人工验收',kind:'pass',text:'逐项人工核验',
          ...(slot==='tester'?{evidence}:{}), ...(step.approverId ? {approvedBy:step.approverId}: {})}
        return {run:{...run,log:[...run.log,event],cursor:run.cursor+1},pending:undefined}
      })
      assert.equal(after.job,undefined)
      assert.equal(after.run.cursor,run.cursor+1)
      journal = await open()
      assert.equal(journal.current().run.cursor,run.cursor+1)
      await journal.save(journal.current(),{...journal.current(),pending:{text:'手动后续备注',evidence:{},resolutions:{}}})
    }
    assert.deepEqual(calls,['save','complete','save','complete'])
    assert.equal(names.filter(n=>n==='workflow_lease_acquire').length,2)
    assert.equal((await invoke('workflow_current_receipts',{p_team_id:1,p_key:key})).data.at(-1).eventKind,'review_decision')
  } finally { await db.exec('rollback'); await vite.close(); delete globalThis.railmarkQueueTransport }
}
