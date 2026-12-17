import { ensureCurrent, generation } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { getSupabase } from '../cloud/supabase-client'
import { readWebSnapshot } from '../cloud/web-workspace-store'
import { isDesktopRuntime } from '../cloud/runtime'
import { Desk } from '../mygo'
import { locked } from '../planning/web'
import { check, open } from '../planning/workspace'
import { commentKey, localRows, type Comment, type Message } from './types'

function web(id: number, input?: Message) {
  const data = readWebSnapshot()
  const item = data.requirements.find(r => r.id === id)
  check(item, '需求已不存在')
  const rows = localRows(id)
  if (!input) return rows
  const prior = rows.find(row => row.id === input.id)
  if (prior) {
    check(prior.body === input.body, '评论编号已使用')
    return rows
  }
  if (item.versionId) open(data, item.versionId)
  check(item.state !== 'canceled' && !data.requirements.some(p => p.id === item.parentId && p.state === 'canceled'), '需求已取消')
  rows.push({ ...input, requirementId: id, authorId: 0, authorName: '本地记录', createdAt: new Date().toISOString() })
  localStorage.setItem(commentKey(id), JSON.stringify(rows))
  return rows
}

export async function comments(id: number, input?: Message): Promise<Comment[]> {
  const token = generation()
  const { user, teams, activeTeamId: t } = useTeamStore.getState()
  const team = teams.find(team => team.id === t)
  check(team, '请重新选择团队')
  let rows: Comment[]
  if (team.source === 'cloud') {
    check(user, '请重新登录')
    const {data,error} = await getSupabase().rpc('discussion',{t,account:user.id,r:id,c:input ?? null})
    if (error) throw new Error(error.message)
    rows = data
  } else if (isDesktopRuntime()) {
    rows = JSON.parse(await Desk.discussion(t,id,input ? JSON.stringify(input) : ''))
  } else rows = await locked(() => web(id,input))
  ensureCurrent(token)
  return rows
}

export function postComment(id: number, message: Message) {
  const body = message.body.trim()
  check(body && body.length <= 8000 && message.id?.length === 36, '请填写 1 至 8000 字的评论')
  return comments(id, { id:message.id, body })
}
