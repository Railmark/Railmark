import { commands, page } from 'vitest/browser'
import { expect,it,vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { RequirementWorkflow } from '@/components/workspace/requirement/requirement-workflow'
import { scopeKey } from '@/lib/cloud/scope'
import { workflowStorageKeys } from '@/components/workspace/requirement/use-workflow-record'
import { loadCloudWorkspace } from '@/lib/cloud/workspace-loader'
import { useWorkspace } from '@/lib/workspace-store'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import type { WorkflowTarget } from '@/lib/mygo-automation'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'

declare const __WORKFLOW_TOKENS__: string[]
declare module 'vitest/browser' { interface BrowserCommands { workflowRequest(path:string,token:string,body?:unknown):Promise<unknown> } }
type Device={directoryId:number,identity:string,webDirectoryId:number,webIdentity:string}
let desktop=false,account=1,project=0,web=0,device:'A'|'B'='A',local:Device,workerSessions=0
const user=(n:number)=>'00000000-0000-0000-0000-00000000000'+n
const scope=()=>JSON.stringify(['integration',`${process.env.NEXT_PUBLIC_SUPABASE_URL}:${user(account)}:1`,1])
const call=(path:string,body?:unknown)=>commands.workflowRequest(path,__WORKFLOW_TOKENS__[account-1],body)
const native=(method:string,fields:object={})=>call('/native',{device,method,...fields})
const rpc=(name:string,body:object)=>call('/rest/v1/rpc/'+name,body)
vi.mock('@/lib/cloud/runtime',()=>({isDesktopRuntime:()=>desktop,useIsDesktopRuntime:()=>desktop}))
vi.mock('@/lib/cloud/supabase-client',()=>({isSupabaseConfigured:()=>true,getSupabase:()=>({
  rpc:(name:string,body:object)=>{const p=rpc(name,body).then(data=>({data,error:null}),error=>({data:null,error}));return Object.assign(p,{abortSignal:()=>p})},
  auth:{getSession:async()=>({data:{session:{access_token:__WORKFLOW_TOKENS__[account-1]}},error:null})},
})}))
vi.mock('@/lib/cloud/local-git-bridge',()=>({gitScope:()=>scope(),
  resolveCloudLocalBindings:async()=>desktop?new Map([project,web].map(id=>[id,{state:'manual',match:{directory:{id:id===project?local.directoryId:local.webDirectoryId,path:'',remote:`https://github.com/org/${id===project?'api':'web'}.git`},source:'manual',identity:id===project?local.identity:local.webIdentity,branch:id===project?'main':'feature'}}])):new Map(),
}))
vi.mock('mygo-runtime',()=>({Channel:class { close(){} },event:()=>({on:()=>()=>{}}),isMyGo:()=>desktop}))
vi.mock('@/lib/mygo-automation',()=>({Automation:{
  configureCloudSession:(session:object)=>{workerSessions++;return native('session',{session})},editWorkflow:(target:WorkflowTarget)=>native('edit',{target}),
  verifyWorkflow:(target:WorkflowTarget,test:boolean)=>native('verify',{target,test}),localWorkflowArtifactStatuses:(artifacts:string[])=>native('probe',{artifacts}),
}}))

for(const [index,scenario] of ['human delivery and two-account acceptance','desktop Git delivery, local independent verification, Web review','multi-repository failure, cross-device regeneration and verification','authoritative cancellation kills a blocked editor'].entries())it(scenario,async()=>{
  const machine=index>0,multi=index===2
  desktop=machine;account=1;device='A';workerSessions=0
  const f=await call('/fixture',{machine}) as {ids:number[],actors:TeamActor[],project:number,web:number,archive:number,devices:Record<'A'|'B',Device>}
  expect(f.actors.some(a=>a.kind==='bot'&&a.enabled)).toBe(machine)
  project=f.project;web=f.web
  const id=f.ids[index],key='req:'+id
  async function login(n:number){
    account=n
    local=f.devices[device]
    useTeamStore.setState({initialized:true,user:{id:user(n),email:'member@example.test',name:n===1?'产品':'小林'},activeTeamId:1,
      teams:[{id:1,name:'支付',issuePrefix:'RM',role:n===1?'owner':'member',source:'cloud'}],
      actors:f.actors,squads:[],workflows:[]})
    if(desktop)await native('bind',{scope:scope(),bindings:[{projectId:project,directoryId:local.directoryId,identity:local.identity},{projectId:web,directoryId:local.webDirectoryId,identity:local.webIdentity}]})
    const data=await loadCloudWorkspace(1);useWorkspace.setState({data}); const req=data.requirements.find(r=>r.id===id)!
    expect(req.projects?.find(p=>p.projectId===project)?.directoryId).toBe(desktop?local.directoryId:0)
    return render(<RequirementWorkflow requirement={req} readOnly={false}/>)
  }
  const state=async()=>{const row=await rpc('workflow_record_read',{p_team_id:1,p_key:key}) as {body:string,locked:boolean};return {...JSON.parse(row.body) as Checkpoint,locked:row.locked}}
  const cursor=async(n:number)=>expect.poll(async()=>(await state()).run?.cursor,{message:document.body.innerText,timeout:5000}).toBe(n)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});const fill=(name:string,text:string)=>page.getByRole('textbox',{name,exact:true}).fill(text)
  const pass=()=>btn('人工核对并继续').click()
  type Lease={leaseId:string,leaseToken:string,revision:number}
  let held: (Lease & {body:string})|undefined
  if(!machine){
    const args={p_team_id:1,p_key:key}
    const initial=await rpc('workflow_record_read',args) as {body:string,revision:number}
    const job={id:crypto.randomUUID(),label:'另一个窗口',status:'queued',at:new Date().toISOString()}
    const lease=await rpc('workflow_lease_acquire',{...args,p_expected:initial.revision,p_body:JSON.stringify({...JSON.parse(initial.body),job}),p_job_id:job.id}) as Lease
    held={...lease,body:initial.body}
  }
  let screen=await login(1)
  try{
    if(held){
      await expect.element(page.getByText(/其他窗口正在执行任务/).first()).toBeVisible()
      await rpc('workflow_lease_commit',{p_team_id:1,p_key:key,p_expected:held.revision,p_body:held.body,p_action:'complete',p_lease_id:held.leaseId,p_lease_token:held.leaseToken})
      window.dispatchEvent(new Event('focus'))
    }
    await page.getByText('启动配置',{exact:true}).click();await btn('开始编排').click();await cursor(0)
    await btn('读取交接中的已确认版本').click();await cursor(1)
    await screen.unmount();screen=await login(2)
    await fill('节点产物','依次核对接口与边界');await pass();await cursor(2)
    if(index===3){
      await native('block-editor');await btn('在独立副本改码').click();await native('await-editor')
      const ws=await rpc('planning_workspace',{t:1}) as {requirements:{id:number,revision:number}[]}
      await commands.workflowRequest('/rest/v1/rpc/workspace_command',__WORKFLOW_TOKENS__[0],{p_team_id:1,p_expected:null,p_key:crypto.randomUUID(),p_cmd:{kind:'state',input:{id,state:'canceled',revision:ws.requirements.find(r=>r.id===id)!.revision}}})
      await native('assert-exited')
      await expect.element(page.getByRole('alert').first()).toBeVisible()
      expect((await state()).run!.log.some(e=>e.product)).toBe(false)
      return
    }
    if(multi){
      await fill('节点产物','value:number');await pass();await cursor(3)
      await page.getByRole('button',{name:/并行改码/}).click()
      await expect.poll(async()=>(await state()).run?.log.filter(e=>e.kind==='edit').length).toBe(2)
      await expect.element(btn('人工核对并继续')).toBeEnabled()
      await fill('API 实际契约','value:number');await fill('Web 实际契约','value:string');await pass()
      await expect.element(page.getByText(/跨仓字段缺失或类型不一致/).first()).toBeVisible()
      await fill('Web 实际契约','value:number')
    }else if(machine){
      await btn('在独立副本改码').click()
      await expect.poll(async()=>(await state()).run?.log.some(e=>e.kind==='edit'),{timeout:10000}).toBe(true)
      await expect.element(btn('人工核对并继续')).toBeEnabled()
    }else await fill('节点产物','PR #423')
    await pass();await cursor(multi?4:3)
    await screen.unmount();desktop=true;screen=await login(1)
    if(multi){
      await btn('验证全部未核验副本').click()
      const checks=async()=>(await state()).run!.log.filter(e=>e.kind==='verify')
      await expect.poll(async()=>(await checks()).map(e=>e.check!.status).sort()).toEqual(['failed','passed'])
      const failed=(await checks()).find(e=>e.check?.status==='failed')!.check!
      await fill('节点产物','Web 数值错误，退回修复');await fill('AC1 实测证据','实际数值不符')
      await pass();await cursor(4);await expect.element(page.getByText(/有仓库验证失败/).first()).toBeVisible()
      await btn('退回修改').click();await page.getByRole('dialog').getByRole('button',{name:'退回修改'}).click();await cursor(3)
      await screen.unmount();device='B';screen=await login(2)
      const regenerate=async()=>{
        await page.getByRole('button',{name:'重新生成独立副本'}).last().click()
        await page.getByRole('dialog').getByRole('button',{name:'重新生成独立副本'}).click()
      }
      await regenerate()
      await expect.poll(async()=>(await state()).run!.log.filter(e=>e.kind==='edit').length).toBe(3)
      let latest=(await state()).run!.log.findLast(e=>e.product)!.product!
      expect(latest.target.projectId).toBe(web);expect(latest.result.artifact).not.toBe(failed.artifact);expect(latest.result.digest).toBe(failed.digest)
      await fill('API 实际契约','value:number');await fill('Web 实际契约','value:number');await pass()
      await expect.element(page.getByText(/验证失败，需提交修复后的变更/).first()).toBeVisible();await cursor(3)
      await native('advance-web-base')
      await page.getByRole('button',{name:'沿用副本修复'}).click()
      await expect.element(page.getByText(/基准分支或仓库目标已变化/).first()).toBeVisible()
      await expect.element(btn('人工核对并继续')).toBeEnabled()
      expect((await state()).run!.log.filter(e=>e.kind==='edit')).toHaveLength(3)
      await native('repair-editor');await regenerate()
      await expect.poll(async()=>(await state()).run!.log.filter(e=>e.kind==='edit').length).toBe(4)
      latest=(await state()).run!.log.findLast(e=>e.product)!.product!
      expect(latest.result.digest).not.toBe(failed.digest);expect(latest.result.baseCommit).not.toBe(failed.base)
      await fill('Web 实际契约','value:number');await pass();await cursor(4)
      await screen.unmount();screen=await login(1)
      for(const target of ['B','A'] as const){
        if(target!==device){await screen.unmount();device=target;screen=await login(1)}
        await page.getByRole('button',{name:'复核变更并离线测试',disabled:false}).click()
        await expect.poll(async()=>(await checks()).length).toBe(target==='B'?3:4)
      }
    }else if(machine){
      await btn('复核变更并离线测试').click();await expect.poll(async()=>(await state()).run?.log.find(e=>e.kind==='verify')?.check?.status,{timeout:10000}).toBe('passed')
    }
    await fill('节点产物','已核对实际行为');await pass();await expect.element(page.getByText(/缺少.*实测|实测证据不能为空|请.*实测/).first()).toBeVisible();await cursor(multi?4:3)
    await fill('AC1 实测证据','操作后显示约定值，重新打开仍一致');await pass();await cursor(multi?5:4)
    if(machine && !multi){
      const artifact=(await state()).run!.log.find(e=>e.product)!.product!.result.artifact
      await native('damage',{artifacts:[artifact]});await fill('验收意见','复核本机记录');await btn('人工验收通过').click()
      await expect.element(page.getByText(/本机副本与交付凭据不符/).first()).toBeVisible();await cursor(4)
    }
    await screen.unmount();desktop=multi;device='B';screen=await login(1)
    await fill('验收意见','已核对交付与测试记录');await btn('人工验收通过').click();await cursor(multi?6:5)
    await expect.element(page.getByText('人工验收已通过',{exact:true})).toBeVisible()
    await screen.unmount();screen=await login(2);await expect.element(page.getByText('人工验收已通过',{exact:true})).toBeVisible()
    expect((await state()).locked).toBe(false)
    if(!machine)expect(workerSessions).toBe(0)
    if(machine&&!multi){
      const data=useWorkspace.getState().data!, req=data.requirements.find(r=>r.id===f.archive)!
      const key=workflowStorageKeys(req,scopeKey(),useTeamStore.getState().teams[0],false).storage
      const old=(await state()).run!,target={projectName:'API',directoryId:77,group:'backend',branch:'main'}
      const legacy={...old,runId:undefined,plan:{...old.plan,requirementId:req.id,cloud:undefined,targets:[target]},
        log:old.log.map(e=>e.product?{...e,product:{...e.product,target,result:{...e.product.result,directory:'/Users/fixture/private'}}}:e)}
      const raw=JSON.stringify({policy:{workflow:'signed',approvals:{tester:0}},run:legacy,job:{id:'old',at:'t',label:'旧任务',status:'running'}})
      localStorage.setItem(key,raw)
      await screen.rerender(<RequirementWorkflow requirement={req} readOnly={false}/>)
      await expect.element(btn('确认脱敏并同步到云端')).toBeVisible()
      const args={p_team_id:1,p_key:'req:'+req.id}
      expect(await rpc('workflow_history_read',args)).toEqual([]);expect(localStorage.getItem(key)).toBe(raw)
      await btn('确认脱敏并同步到云端').click();await expect.poll(()=>localStorage.getItem(key)).toBeNull()
      await screen.rerender(<RequirementWorkflow requirement={data.requirements.find(r=>r.id===id)!} readOnly={false}/>)
      await expect.element(page.getByText('人工验收已通过',{exact:true})).toBeVisible()
      await screen.rerender(<RequirementWorkflow requirement={req} readOnly={false}/>)
      await page.getByText('运行记录',{exact:true}).click();await page.getByText('只读历史档案',{exact:true}).click()
      await btn('查看云端历史档案').click();await page.getByRole('button',{name:/#[0-9]+/}).click()
      await expect.element(page.getByText('历史档案不提供交付、测试或验收凭据。')).toBeVisible()
      const active=await rpc('workflow_record_read',args) as {body:string}
      expect(JSON.parse(active.body)).toEqual({schemaVersion:1,policy:{workflow:'signed',approvals:{tester:0}}})
      expect(await rpc('workflow_current_receipts',args)).toEqual([])
    }
  }catch(e){console.error(document.body.innerText);throw e}finally{await screen.unmount()}
})
