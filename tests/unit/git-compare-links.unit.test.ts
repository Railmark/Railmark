import {expect,it} from 'vitest'
import {buildCompareUrl} from '../../lib/git-remote-links'

it('D normalizes one base reference while preserving literal branch components',()=>{
  for(const base of ['main','origin/main','refs/heads/main','refs/remotes/origin/main']){
    for(const host of ['github.com','gitee.com']){
      const link=buildCompareUrl('git@'+host+':team/项目.git',base,'review/退款')!
      expect(decodeURIComponent(new URL(link.url).pathname)).toBe('/team/项目/compare/main...review/退款')
    }
  }
  expect(buildCompareUrl('https://github.com/a/b','refs/heads/origin/main','feature')?.url).toContain('compare/origin/main...feature')
  expect(buildCompareUrl('https://github.com/a/b','refs/remotes/upstream/main','feature')).toBeNull()
  expect(buildCompareUrl('https://github.com/a/b','main','../feature')).toBeNull()
})
it('D encodes literal group paths once, drops credentials and preserves the web port',()=>{
  const literal = encodeURIComponent('项目')
  for (const [remote,path,port] of [
    ['git@gitlab.example:team/unit/'+literal+'.git',literal,''],
    ['https://me:secret@gitlab.example:8443/team/unit/'+literal+'.git?token=secret','项目','8443'],
    ['ssh://git@gitlab.com/team/unit/'+encodeURIComponent(literal),literal,''],
  ]){
    const link=buildCompareUrl(remote,'refs/remotes/origin/release/主线','review/分支')!
    const url=new URL(link.url)
    expect(url.port).toBe(port)
    expect(decodeURIComponent(url.pathname)).toBe('/team/unit/'+path+'/-/merge_requests/new')
    expect(url.searchParams.get('merge_request[source_branch]')).toBe('review/分支')
    expect(url.searchParams.get('merge_request[target_branch]')).toBe('release/主线')
    expect(url.href).not.toContain('secret')
  }
  for (const uri of ['https://gitlab.example/team/a%2Fb','ssh://git@gitlab.example:2222/a/b','https://notgitlab.example/a/b'])
    expect(buildCompareUrl(uri,'main','feature')).toBeNull()
})
