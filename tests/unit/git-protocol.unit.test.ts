import { it, expect, vi } from 'vitest'
import { Desk } from '@/lib/mygo'
import { GitOps } from '@/lib/mygo-git'
import { needsForceBranchDeletion } from '@/lib/git-operations'
import { textForLocale } from '@/lib/i18n'
import { gitBindingKey, sharedRemote } from '@/lib/cloud/git-remote'
import { resolveCloudLocalBindings, saveChoice } from '@/lib/cloud/local-git-bridge'
import { choiceFor } from '@/lib/cloud/git-resolution'
import { useTeamStore } from '@/lib/cloud/team-store'
vi.mock('@/lib/cloud/runtime',()=>({isDesktopRuntime:()=>true}))

it('offers force deletion for the exact Git rejection in either desktop language', () => {
 const key = '该分支尚有未合并的提交，如需强制删除请再次确认'
 for (const locale of ['zh-CN', 'en-US'] as const) {
  const message = textForLocale(locale, key)
  expect(needsForceBranchDeletion(new Error(message))).toBe(true)
  expect(needsForceBranchDeletion(new Error(`git: ${message}`))).toBe(false)
 }
})

const host='gitlab.example'
const uri='https://'+host+'/team/项目.git'
const name=encodeURIComponent('项目')
const relative='git@'+host+':team/'
const absolute='git@'+host+':/team/'
const ssh='ssh://git@'+host+'/team/'
const aliases=[relative+'项目.git',relative+name+'.git',absolute+'项目.git',absolute+name+'.git',relative+'app.git',relative+'App.git',uri,uri.replace(host,host+':8443')]
const rows=aliases.map((remote,i)=>({directory:{remote,id:i+1,path:'/repo'+i,projectId:1},identity:'copy'+(i+1),issue:'',branch:'main',projectName:'QA'}))
const matrix:[string,number[],number?][]=[
 [uri,[1],1],[uri,[2]],[uri,[1,2],1],[uri,[1,7]],[uri,[3,4]],
 [uri.replace('https:','http:'),[2,1],1],[uri.replace(host,host+':443'),[1,8],1],
 [aliases[7],[1,8],8],[ssh+name,[1,2,3,4],3],[ssh+encodeURIComponent(name),[1,2,3,4],4],
 [aliases[1],[1,2]], [aliases[3],[3,4]],['https://'+host+'/team/app',[5,6],5],
 [uri.replace('team/','team%2F'),[1,2]], [uri.replace('项目',encodeURIComponent(name)),[1,2],2],
]
it('A maps network transports to actual registration IDs without folding literal percent or path separators',async()=>{
 const prev=useTeamStore.getState()
 const map=new Map<string,string>()
 vi.stubGlobal('window',{localStorage:{getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v)}})
 useTeamStore.setState({activeTeamId:2,teams:[{id:2,source:'cloud',role:'owner',issuePrefix:'Q',name:'QA'}],user:{id:'qa',name:'QA',email:''}})
 vi.spyOn(Desk,'selectSpace').mockResolvedValue()
 const list=vi.spyOn(GitOps,'localRepositories')
 const configure=vi.spyOn(GitOps,'configureGit').mockResolvedValue()
 try{
  const check=async(raw:string,ids:number[],want?:number)=>{
   list.mockResolvedValue(ids.map(i=>rows[i-1]))
   const canonicalRemote=sharedRemote(raw)
   const result=(await resolveCloudLocalBindings(2,[{id:85,canonicalRemote}],true)).get(85)
   const bindings=configure.mock.calls.at(-1)?.[3]
   expect(bindings,raw+' '+ids).toEqual(want?[{projectId:85,directoryId:want,identity:'copy'+want}]:[])
   expect(result?.match?.directory.id).toBe(want)
  }
  for (const item of matrix) await check(...item)
  saveChoice(2,85,choiceFor(rows[6],uri))
  await check(uri,[1,7],7)
  saveChoice(2,85,{mode:'off'})
  await check(uri,[1])
  expect(gitBindingKey(aliases[0])).not.toEqual(gitBindingKey(aliases[1]))
 }finally{useTeamStore.setState(prev);vi.unstubAllGlobals()}
})
