import { expect,it,vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CloudLocalBindCard } from '../../components/workspace/project/cloud-local-bind-card'
import { useTeamStore } from '../../lib/cloud/team-store'
import { readChoice, resolveCloudLocalBindings, saveChoice } from '../../lib/cloud/local-git-bridge'
import { mapCloudProject } from '../../lib/cloud/workspace-mapper'
import { useWorkspace } from '../../lib/workspace-store'
import { Desk } from '../../lib/mygo'
import { GitOps } from '../../lib/mygo-git'
vi.mock('../../lib/cloud/runtime',()=>({isDesktopRuntime:()=>true}))

it('C keeps off until confirmation and rejects cancellation, changed checkout and expired team context',async()=>{
  const canonicalRemote='git@gitlab.example:team/%E9%A1%B9%E7%9B%AE.git'
  const row={directory:{id:2,projectId:1,path:'/work/review',remote:canonicalRemote},projectName:'支付',branch:'main',identity:'copy',issue:''}
  useTeamStore.setState({activeTeamId:2,user:{id:'qa',name:'QA',email:''},teams:[2,3].map(id=>({id,name:'team',role:'owner',source:'cloud',issuePrefix:'T'}))})
  vi.spyOn(Desk,'selectSpace').mockResolvedValue()
  const list=vi.spyOn(GitOps,'localRepositories').mockResolvedValue([row])
  const configure=vi.spyOn(GitOps,'configureGit').mockResolvedValue()
  saveChoice(2,85,{mode:'off'})
  const load=async()=> (await resolveCloudLocalBindings(2,[{id:85,canonicalRemote}],true)).get(85)
  const project=mapCloudProject({id:85,canonical_remote:canonicalRemote},undefined,await load())
  const reload=vi.fn(load)
  useWorkspace.setState({reload:async()=>{await reload()}})
  await page.viewport(720,670)
  await render(<CloudLocalBindCard project={project}/>)
  const bind=page.getByRole('button',{name:/绑定.*review/})
  const confirm=page.getByRole('button',{name:'确认使用此目录'})
  const off=async()=>{
    expect(readChoice(2,85)).toEqual({mode:'off'})
    expect((await load())?.state).toBe('off')
    expect(configure.mock.calls.at(-1)?.[3]).toEqual([])
  }
  await expect.element(page.getByText('已选择不绑定')).toBeVisible()
  await bind.click()
  await off()
  await page.screenshot({path:'../../.vitest/foundation/address-review.png'})
  await page.getByRole('button',{name:'取消'}).click()
  await off()
  await bind.click()
  useTeamStore.setState({activeTeamId:3})
  useTeamStore.setState({activeTeamId:2})
  // The workspace store resets its methods when switching teams.
  useWorkspace.setState({reload:async()=>{await reload()}})
  await expect.element(confirm).not.toBeInTheDocument()
  await off()
  await bind.click()
  list.mockResolvedValue([{...row,identity:'changed'}])
  await confirm.click()
  await expect.element(page.getByText(/目录已发生变化/)).toBeVisible()
  list.mockResolvedValue([row])
  await off()
  await bind.click()
  await confirm.click()
  await expect.poll(()=>reload.mock.calls.length).toBe(1)
  expect((await load())?.match?.identity).toBe('copy')
  expect(configure.mock.calls.at(-1)?.[3]).toEqual([{projectId:85,directoryId:2,identity:'copy'}])
})
