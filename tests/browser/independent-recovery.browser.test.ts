import { expect, it, vi } from 'vitest'
import { createLocalTeam, selectLocalTeam, addLocalMember } from '../../lib/cloud/local-team-store'

vi.mock('mygo-runtime', () => ({ isMyGo: () => true }))

it('两个不同 WebView 用户资料不能将完全不同的新空间路由到同一个旧库', () => {
  function fresh(name: string, prefix: string, member:string){
    localStorage.clear()
    sessionStorage.clear()
    if(prefix==='NEW') localStorage.setItem('railmark.teams.v1','{bad JSON')
    selectLocalTeam()
    const {teamId}=createLocalTeam(name,prefix)
    const state=selectLocalTeam(teamId,addLocalMember(teamId,member,''))
    const person=state.actors.find(a=>a.displayName===member)!
    sessionStorage.clear()
    expect(selectLocalTeam().activeTeamId).toBe(teamId)
    return {name,teamId,memberId:person.id,roster:{
      actors:state.actors,
      squads:state.squads
    }}
  }
  const first=fresh('支付研发','PAY','小林')
  const second=fresh('供应链研发','SUP','小陈')
  const third=fresh('旧资料损坏后重新初始化','NEW','小周')
  expect(first.teamId).not.toEqual(second.teamId)
  expect(first.teamId).not.toEqual(third.teamId)
  expect(first.memberId).toEqual(second.memberId)
})
