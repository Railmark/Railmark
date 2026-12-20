import { t as translate } from '../i18n'
import { denied } from './inbox'
import { ensureCurrent, generation } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { getSupabase } from '../cloud/supabase-client'
import { readWebSnapshot } from '../cloud/web-workspace-store'
import { isDesktopRuntime } from '../cloud/runtime'
import { Desk } from '../mygo'
import { locked } from '../planning/web'
import { actor, check, open } from '../planning/workspace'
import { commentKey, localRows, type Comment, type Message } from './types'

function web(id: number, input?: Message) {
  if (!input) return localRows(id)
  const data = readWebSnapshot()
  const item = data.requirements.find((r) => r.id === id)
  check(item, translate('需求已不存在'))
  const rows = localRows(id)
  const prior = rows.find((row) => row.id === input.id)
  if (prior) {
    check(
      prior.body === input.body &&
        prior.replyTo === input.replyTo &&
        String(prior.mentions ?? []) === String(input.mentions ?? []),
      translate('评论编号已使用'),
    )
    return rows
  }
  if (item.versionId) open(data, item.versionId)
  check(
    item.state !== 'canceled' && !data.requirements.some((p) => p.id === item.parentId && p.state === 'canceled'),
    translate('需求已取消'),
  )
  const parent = rows.find((row) => row.id === input.replyTo)
  check(!input.replyTo || parent, translate('原评论不属于此需求'))
  for (const member of input.mentions ?? []) {
    actor(member)
    check(data.profiles?.[member]?.enabled !== false, translate('成员已失效，请重新选择'))
  }
  rows.push({
    ...input,
    rootId: parent?.rootId || parent?.id || input.id,
    requirementId: id,
    authorId: 0,
    authorName: translate('本地记录'),
    createdAt: new Date().toISOString(),
  })
  window.localStorage.setItem(commentKey(id), JSON.stringify(rows))
  return rows
}

async function discussion(id: number, input?: Message): Promise<Comment[]> {
  const token = generation()
  const { user, teams, activeTeamId: t } = useTeamStore.getState()
  const team = teams.find((team) => team.id === t)
  check(team, translate('请重新选择团队'))
  let rows: Comment[]
  if (team.source === 'cloud') {
    check(user, translate('请重新登录'))
    const { data, error } = await getSupabase().rpc('discussion', { t, account: user.id, r: id, c: input ?? null })
    ensureCurrent(token)
    if (error?.code === '42501') denied()
    if (error) throw new Error(error.message)
    rows = data
  } else if (isDesktopRuntime()) {
    rows = JSON.parse(await Desk.discussion(t, id, input ? JSON.stringify(input) : ''))
  } else rows = await locked(() => web(id, input))
  ensureCurrent(token)
  return rows
}

export const comments = (id: number) => discussion(id)

export async function postComment(id: number, message: Message) {
  const body = message.body.trim()
  check(body && body.length <= 8000 && message.id?.length === 36, translate('请填写 1 至 8000 字的评论'))
  return discussion(id, { id: message.id, body, replyTo: message.replyTo, mentions: [...new Set(message.mentions)] })
}
