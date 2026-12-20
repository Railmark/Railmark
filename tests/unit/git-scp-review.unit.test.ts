import { expect, it, vi } from 'vitest'
import { Desk } from '../../lib/mygo'
import { GitOps } from '../../lib/mygo-git'
import { startProfile } from '../../lib/cloud/desktop-profile'
import { beginBindingReview, saveChoice, readChoice, resolveCloudLocalBindings, changeBinding } from '../../lib/cloud/local-git-bridge'
import { sharedRemote } from '../../lib/cloud/git-remote'
import { buildDirectoryIndex, choiceFor, resolveProject } from '../../lib/cloud/git-resolution'
import { useTeamStore } from '../../lib/cloud/team-store'
import { mapCloudProject } from '../../lib/cloud/workspace-mapper'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const original = 'git@forge.example:/Srv/项目.git'
// d42ffa5 serialized original to the exact literal below.
const stored = 'git@forge.example:/Srv/%E9%A1%B9%E7%9B%AE.git'
const [unicode,literal] = [original,stored].map((remote,i)=>({
  directory:{id:i+1,projectId:1,path:'/repo'+i,remote},identity:'repo'+i,branch:'main',issue:'',projectName:'QA'
}))
it('R3 unversioned SCP data never picks a checkout by inference',()=>{
  expect(sharedRemote(stored)).toBe(stored)
  for(const rows of [[unicode],[literal],[unicode,literal]]){
    const index=buildDirectoryIndex(rows)
    const result=resolveProject(stored,index)
    expect(result.match).toBeUndefined()
    expect(result.issue).toMatch(/核对/)
    expect(resolveProject(stored,index,{mode:'off'}).state).toBe('off')
    const old={mode:'manual' as const,id:2,path:'/repo1',identity:'repo1',remote:stored,target:index.key(stored)}
    expect(resolveProject(stored,index,old).match).toBeUndefined()
    for(const row of rows){
      expect(resolveProject(stored,index,choiceFor(row,stored)).match?.identity).toBe(row.identity)
    }
  }
})
it('R3 only explicit selection authorizes a directory on reload in this profile, account and team',async()=>{
  const map=new Map<string,string>()
  vi.stubGlobal('window',{localStorage:{getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v)}})
  const initial=useTeamStore.getState()
  vi.spyOn(GitOps,'localRepositories').mockResolvedValue([unicode,literal])
  const configure=vi.spyOn(GitOps,'configureGit').mockResolvedValue()
  vi.spyOn(Desk,'selectSpace').mockResolvedValue()
  vi.spyOn(Desk,'startProfile').mockImplementation(async(_,profile)=>JSON.stringify({profile,teams:[{id:1,spaceKey:profile+'1'}]}))
  const user=(id:string)=>({id,name:id,email:''})
  const data={id:5,canonicalRemote:stored}
  const load=async(team=7)=>(await resolveCloudLocalBindings(team,[data],true)).get(5)
  try{
    useTeamStore.setState({activeTeamId:7,user:user('A'),teams:[7,8].map(id=>({id,name:'t',role:'owner',source:'cloud',issuePrefix:'T'}))})
    await startProfile('open','one')
    saveChoice(7,5)
    expect((await load())?.match).toBeUndefined()
    expect(configure.mock.calls.at(-1)?.[3]).toEqual([])
    const project = mapCloudProject({id:5,canonical_remote:stored})
    await expect(changeBinding(project,literal)).rejects.toThrow(/核对/)
    const review = beginBindingReview(project,literal)
    await changeBinding(project,literal,review)
    await expect(changeBinding(project,literal,review)).rejects.toThrow(/核对/)
    expect((await load())?.match?.identity).toBe(literal.identity)
    expect(configure.mock.calls.at(-1)?.[3]).toEqual([{projectId:5,directoryId:2,identity:'repo1'}])
    useTeamStore.setState({activeTeamId:8})
    expect((await load(8))?.match).toBeUndefined()
    useTeamStore.setState({activeTeamId:7,user:user('B')})
    expect((await load())?.match).toBeUndefined()
    useTeamStore.setState({user:user('A')})
    await startProfile('open','two')
    expect((await load())?.match).toBeUndefined()
    await startProfile('open','one')
    expect((await load())?.match?.identity).toBe(literal.identity)
    saveChoice(7,5,{mode:'off'})
    expect(readChoice(7,5)).toEqual({mode:'off'})
    const old = beginBindingReview(project,literal)
    await startProfile('open','two')
    await startProfile('open','one')
    await expect(changeBinding(project,literal,old)).rejects.toThrow(/核对/)
    expect((await load())?.state).toBe('off')
    await changeBinding(project,'auto')
    expect((await load())?.needsConfirmation).toBe(true)
    expect(configure.mock.calls.at(-1)?.[3]).toEqual([])
  }finally{useTeamStore.setState(initial);vi.unstubAllGlobals()}
})
