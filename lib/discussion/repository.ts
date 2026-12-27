import { t as translate } from '../i18n'
import { denied } from './inbox'
import { ensureCurrent, generation } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { getSupabase } from '../cloud/supabase-client'
import { readWebSnapshot } from '../cloud/web-workspace-store'
import { isDesktopRuntime } from '../cloud/runtime'
import { Desk } from '../mygo'
import { locked } from '../planning/web'
import { actor, check } from '../planning/workspace'
import { commentKey, localRows, type Comment, type Message } from './types'

type Command = Message | { id: string, resolved: boolean }

function web(id: number, input?: Command) {
  const rows = localRows(id)
  if (!input) return rows
  const data = readWebSnapshot()
  check(data.requirements.some((r) => r.id === id), translate('需求已不存在'))
  const prior = rows.find((row) => row.id === input.id)
  if ('resolved' in input) {
    check(prior && !prior.replyTo && !prior.authorId, translate('无法更改此讨论的状态'))
    if (!!prior.resolvedAt === input.resolved) return rows
    const at = new Date().toISOString()
    prior.resolvedAt = input.resolved ? at : undefined
    prior.resolutions = [...(prior.resolutions ?? []), { resolved: input.resolved, at, by: translate('本地记录') }]
  } else if (prior) {
    check(
      !prior.authorId && prior.body === input.body && prior.replyTo === input.replyTo &&
        String(prior.mentions ?? []) === String(input.mentions ?? []) &&
        String(prior.botMentions ?? []) === String(input.botMentions ?? []) &&
        JSON.stringify(prior.anchor) === JSON.stringify(input.anchor),
      translate('评论编号已使用'),
    )
    return rows
  } else {
    const parent = rows.find((row) => row.id === input.replyTo)
    check(!input.replyTo || parent, translate('原评论不属于此需求'))
    for (const member of input.mentions ?? []) {
      actor(member)
      check(data.profiles?.[member]?.enabled !== false, translate('成员已失效，请重新选择'))
    }
    for (const bot of input.botMentions ?? []) {
      check(actor(bot, false).kind === 'bot', translate('成员已失效，请重新选择'))
    }
    rows.push({
      ...input,
      rootId: parent?.rootId || parent?.id || input.id,
      requirementId: id,
      authorId: 0,
      authorName: translate('本地记录'),
      createdAt: new Date().toISOString(),
    })
  }
  window.localStorage.setItem(commentKey(id), JSON.stringify(rows))
  return rows
}

async function discussion(id: number, input?: Command): Promise<Comment[]> {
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
  } else {
    if (isDesktopRuntime()) rows = JSON.parse(await Desk.discussion(t, id, input ? JSON.stringify(input) : ''))
    else rows = await locked(() => web(id, input))
    // Desktop keeps a fixed label in the local ledger. Translate it only for display.
    const local = translate('本地记录')
    rows = rows.map(row => ({
      ...row, mine: !row.authorId, canResolve: !row.replyTo && !row.authorId,
      authorName: row.authorId || row.authorKind === 'bot' ? row.authorName : local,
      resolutions: row.resolutions?.map(event => ({ ...event, by: event.by === '本地记录' || event.by === 'Local record' ? local : event.by })),
    }))
  }
  ensureCurrent(token)
  return rows
}

export const comments = (id: number) => discussion(id)
export const resolveThread = (id: number, root: string, resolved: boolean) => discussion(id, { id: root, resolved })

export async function postComment(id: number, message: Message) {
  const body = message.body.trim()
  check(body && body.length <= 8000 && message.id?.length === 36, translate('请填写 1 至 8000 字的评论'))
  const { anchor, replyTo } = message
  if (anchor) check(!replyTo && anchor.length > 0 && anchor.length <= 128 &&
    anchor.every(a => a.text.trim() && a.start >= 0 && a.blockId.length <= 128 && a.before.length <= 96 && a.after.length <= 96)
    && anchor.reduce((n, part) => n + part.text.length, 0) <= 16000, translate('请选择较短的原文后再评论'))
  return discussion(id, { id: message.id, body, replyTo, anchor, mentions: [...new Set(message.mentions)],
    botMentions: [...new Set(message.botMentions)] })
}
