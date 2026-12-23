import { expect, it } from 'vitest'
import { serializeCloudWorkflowRecord, fromCloudWorkflowRecordDTO } from '@/lib/cloud/workflow-record-schema'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { start, advance } from '@/lib/orchestration/run'
import { emptyPending } from '@/lib/orchestration/checkpoint'
import { buildStarterBots } from '@/lib/cloud/workflow-templates'
import { deliveryId } from '@/lib/orchestration/delivery'
import { sanitizeHumanText } from '@/lib/cloud/workflow-record-sanitize'

let id = 1
const actors: Context['actors'] = [{id:1,teamId:1,kind:'human',displayName:'Owner',role:'owner',enabled:true,userId:'owner'}, ...buildStarterBots(1,()=>++id)]
const target = {projectId:50,directoryId:0,projectName:'App',group:'frontend',branch:'feat/app',path:'',state:'todo',baseBranch:'main',pushTarget:'',conflicts:[]}
const ctx: Context = {teamId:1,cloud:true,actors,squads:[],workflows:[],requirement:{id:1,squadId:0,workflowId:0,projects:[target]}}
const snapshot=JSON.stringify({acceptance:'确保重复支付幂等',children:[]})
const env={cloud:true,actors,snapshot,userId:'owner',history:[]}
const encode=serializeCloudWorkflowRecord

it('reopened requirement overrides cancel inherited approval, target, capability and optional expert',()=>{
  const key=deliveryId(target,true)
  const coder=actors.find(a=>a.botRole==='coder')!.id
  const business={workflow:'signed' as const,approvals:{architect:1},targetActors:{[key]:coder},capabilities:{architect:'nonexistent'},parallel:true,experts:['sre' as const]}
  const overrides={approvals:{architect:0},targetActors:{[key]:0},capabilities:{architect:''},parallel:false,experts:[]}
  const saved=fromCloudWorkflowRecordDTO(JSON.parse(encode({policy:overrides},false)))
  const plan=resolvePlan(ctx,business,saved.policy)
  expect(plan.steps.find(s=>s.slot==='architect')?.approverId).toBe(0)
  expect(plan.steps.find(s=>s.slot==='architect')?.capability).toBe('')
  expect(plan.steps.find(s=>s.slot==='coder')?.targetActors).toBeUndefined()
  expect(plan.steps.some(s=>s.slot==='sre')).toBe(false)
  expect(saved.policy.parallel).toBe(false)
  expect(JSON.parse(encode({policy:{actorIds:[0,1],bindings:{architect:0}}},false)).policy).toEqual({actorIds:[1]})
})

it.each([false,true])('excludes machine draft contents before/after human confirmation (edited=%s)',edited=>{
  const run=start(resolvePlan(ctx,{workflow:'full'}),snapshot)
  const text='charge.total += originalAmount * localTax;'
  const drafted=advance(run,env,{kind:'draft',text})
  const copied=edited ? `人工批注 ${text.slice(12)}` : text
  const pending={...emptyPending,text:copied,contracts:{AC1:text},resolutions:{AC1:text},evidence:{AC1:'人工核对订单 77'}}
  const first=JSON.parse(encode({policy:{},run:drafted,pending},false))
  expect(JSON.stringify(first)).not.toContain('originalAmount')
  expect(first.pending.evidence.AC1).toBe('人工核对订单 77')
  const passed=advance(drafted,env,{kind:'pass',text:copied})
  expect(passed.log.at(-1)?.origin).toBe(edited?'edited_bot':'confirmed_bot')
  const next=advance(passed,env,{kind:'pass',text:'补充：'+text.slice(12)})
  const body=encode({policy:{},run:next,previous:[passed]},false)
  expect(body).not.toContain('originalAmount')
  expect(JSON.parse(encode(fromCloudWorkflowRecordDTO(JSON.parse(body)),false))).toEqual(JSON.parse(body))
})

it('a later draft cannot rewrite earlier human logs, but cannot be pasted into the next run either',()=>{
  const plan=resolvePlan(ctx,{workflow:'full'})
  const original=advance(start(plan,snapshot),env,{kind:'pass',text:'人工记录核对退款订单状态'})
  const old=JSON.parse(encode({policy:{},run:original},false)).run.log
  const machine='人工记录核对退款订单状态\nunpublished receipt fragment'
  const previous=advance(original,env,{kind:'draft',text:machine})
  const current=start(plan,snapshot)
  const pending={...emptyPending,text:'引用 unpublished receipt fragment',evidence:{AC1:machine},resolutions:{}}
  const body=JSON.parse(encode({policy:{},run:current,previous:[previous],pending},false))
  expect(body.previous[0].log.slice(0,old.length)).toEqual(old)
  expect(JSON.stringify(body)).not.toContain('unpublished receipt')
  expect(JSON.parse(encode(fromCloudWorkflowRecordDTO(body),false))).toEqual(body)
})

it('removes embedded and quoted host paths, credentials, bearer tokens and complete diff hunks',()=>{
  const human='业务接口 refundOrder 收到 202 状态'
  const message=[human,JSON.stringify({client_secret:'Hidden Value',work:'C:/Users/alice/PrivateFile',leaseId:'secretLease',nested:JSON.stringify({api_key:'escapedSecret'})}),
    'Authorization: Bearer accessToken123','database_password="SecretPass"','file://server/hiddenPath','\\\\host\\share\\HiddenLog','/var/lib/secret/HiddenFile',
    'diff --git a/test b/test','@@ -1 +1 @@','-secretRemoved();','+secretAdded();',' contextLine();'].join('\n')
  const body=sanitizeHumanText(message)
  expect(body).toContain(human)
  for(const secret of ['Hidden Value','PrivateFile','secretLease','escapedSecret','accessToken123','SecretPass','hiddenPath','HiddenLog','HiddenFile','secretAdded','secretRemoved','contextLine']) expect(body).not.toContain(secret)
})
