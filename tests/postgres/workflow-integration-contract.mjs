import assert from 'node:assert/strict'
import { uid } from './workflow-integration-db.mjs'

// Exercise the database boundary separately from the UI's earlier rejection.
// Reuse the actual renderer plan, snapshot and human events; do not mint
// synthetic worker products, digests or verifier results. Roll back this run.
export async function checkSharedContract(db,rid){
  const key='req:'+rid
  await db.exec('begin')
  try {
    const login=n=>db.query("select set_config('request.jwt.claim.sub',$1,true)",[uid(n)])
    await login(2)
    const row=(await db.query('select workflow_record_read(1,$1) r',[key])).rows[0].r
    const completed=JSON.parse(row.body),original=completed.run
    const run={...original,runId:crypto.randomUUID(),cursor:0,log:[],revision:undefined}
    const record={schemaVersion:completed.schemaVersion,policy:completed.policy,previous:[...(completed.previous??[]),original],run}
    let rev=row.revision
    async function persist(fn){rev=(await db.query(`select ${fn}(1,$1,$2,$3) r`,[key,rev,JSON.stringify(record)])).rows[0].r.revision}
    await persist('workflow_draft_save')
    for(const entry of original.log){
      if(entry.step.slot==='coder')break
      await login(entry.operatorId===1?1:2);run.log.push(entry);run.cursor++
      if(entry.kind==='freeze')run.revision=original.revision
      await persist('workflow_transition')
    }
    await login(2)
    const source=original.log.find(e=>e.step.slot==='coder'&&e.kind==='pass')
    const ids=Object.keys(source.contracts);assert.equal(ids.length,2)
    const pass={...source,evidence:Object.fromEntries(ids.map((k,i)=>[k,'PR #'+(700+i)])),contracts:{...source.contracts}}
    run.log.push(pass);run.cursor++
    for(const wrong of ['value:string','value:number\nvalue:string','']){
      pass.contracts[ids[0]]=wrong
      await db.exec('savepoint mismatch')
      await assert.rejects(persist('workflow_transition'),/CONTRACT_MISMATCH|CONTRACT_INVALID|CONTRACT_MISSING/)
      await db.exec('rollback to mismatch; release mismatch')
      assert.equal((await db.query('select workflow_record_read(1,$1) r',[key])).rows[0].r.revision,rev)
    }
    pass.contracts[ids[0]]=source.contracts[ids[0]];await persist('workflow_transition')
    const receipts=(await db.query('select workflow_current_receipts(1,$1) r',[key])).rows[0].r
    assert.equal(receipts.filter(r=>r.eventKind==='manual_delivery').length,2)
    await login(3);await assert.rejects(db.query('select workflow_record_read(1,$1)',[key]),/TEAM_ACCESS|权限|团队/)
  }finally{await db.exec('rollback')}
}
