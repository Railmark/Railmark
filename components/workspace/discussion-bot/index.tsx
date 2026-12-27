'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { useTeamStore } from '@/lib/cloud/team-store'
import { consultEngineLabel, isolatedEngine, supportsTeamPi } from '@/lib/consult/labels'
import { activeJob, latestJob, loadDispatch, requestBot, resolveTarget, useAttempt, useDispatch } from '@/lib/consult/client'
import { statusText } from '@/lib/consult/labels'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import { dispatchMessage } from '@/lib/dispatch'
import type { Comment } from '@/lib/discussion/types'
import type { Thread } from '../discussion/use-discussion'
import { Suggestion } from './suggestion'

export { askCommentBots, botQuote } from '@/lib/consult/client'

interface Props { row: Comment, thread: Thread, frozen: boolean }

function useTarget(botId: number, id = 0) {
  const view = useDispatch(id)
  const bot = useTeamStore(s => s.actors.find(a => a.id === botId && a.kind === 'bot' && a.teamId === s.activeTeamId))
  const cloud = useTeamStore(s => s.teams.some(team => team.id === s.activeTeamId && team.source === 'cloud'))
  const target = resolveTarget(view, botId)
  const { policy, node } = target
  const engine = policy?.engine || bot?.botEngine || 'codex'
  const label = policy?.mode === 'team' ? t('团队额度') : t('个人额度')
  const supported = isolatedEngine(engine)
  const info = !supported ? [t('该引擎暂不支持隔离咨询')] : !cloud ? [label, isDesktopRuntime() ? t('当前电脑') : t('需桌面端')]
    : !policy ? [view?.error || (view ? t('待配置') : t('正在核对授权'))]
      : [label, node?.name, !node ? t('未配对') : !node.engines.includes(engine) ? t('电脑缺少指定引擎')
        : engine === 'pi' && policy.mode === 'team' && !supportsTeamPi(policy.model, node.engines) ? t('请为 Pi 选择团队电脑已授权的模型提供商')
        : node.online ? t('在线') : t('离线')]
  return { ...target, bot, view, cloud, supported, summary: [consultEngineLabel(engine), policy?.model, ...info].filter(Boolean).join(' · ') }
}

export function BotOption({ id }: { id: number }) {
  const { summary } = useTarget(id)
  return <span className="text-xs text-muted">{summary}</span>
}

export function CommentBot(props: Props) {
  const { row, thread } = props
  if (row.authorKind === 'bot') return <Suggestion {...props} />
  return <>{row.botMentions?.map(id => thread.rows.some(r => r.replyTo === row.id && r.authorId === id && r.authorKind === 'bot')
    ? null : <Request key={id} id={id} {...props} />)}</>
}

function Request({ id, row, thread }: Props & { id: number }) {
  const { bot, summary, quote, view, cloud, supported } = useTarget(id, row.requirementId)
  const attempt = useAttempt(row.id, id)
  const job = latestJob(view?.state, row.id, id)
  const pending = activeJob(job)
  const answered = job?.status === 'answered'
  const reload = thread.retry
  useEffect(() => {
    if (answered) { reload(); return }
    if (!pending) return
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    function poll() {
      void loadDispatch(row.requirementId).catch(() => {}).finally(() => {
        if (!stopped) timer = setTimeout(poll, document.hidden ? 20000 : 3500)
      })
    }
    timer = setTimeout(poll, 2400)
    return () => { stopped = true; clearTimeout(timer) }
  }, [row.requirementId, answered, pending])
  const admin = useTeamStore(s => s.teams.some(team => team.id === s.activeTeamId && team.role !== 'member'))
  if (answered) return null
  const reason = !supported ? t('该引擎暂不支持隔离咨询') : job?.unsettled && (job.mode === 'team' ? admin : job.mine)
    ? t('请在执行与额度的调用记录中核账') : pending ? statusText(job!.status) : attempt?.busy ? t('正在处理')
    : attempt?.error || view?.error || (job?.unsettled ? t('结果待核对，请联系管理员') : job?.reason && dispatchMessage(job.reason))
      || (cloud && !view ? t('正在核对授权') : !cloud && !isDesktopRuntime() ? t('本地空间请在桌面端咨询 Bot') : t('尚未收到答复'))
  const retry = supported && row.mine && !pending && !attempt?.busy && !job?.unsettled && !!bot?.enabled && (cloud || isDesktopRuntime())
  return <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
    <span role="status" className="min-w-0 break-words text-muted">{bot?.displayName || '#' + id} · {reason}</span>
    {job?.unsettled && <Button size="xs" variant="ghost" onClick={() => void loadDispatch(row.requirementId,true).catch(() => {})}>{t('刷新')}</Button>}
    {retry && <>
      <span className="basis-full break-words text-muted">{summary}</span>
      {cloud && !quote
        ? <Button size="xs" type="button" variant="ghost" onClick={() => void loadDispatch(row.requirementId, true).catch(() => {})}>{t('刷新')}</Button>
        : <Button size="xs" type="button" variant="outline" onClick={() => void requestBot(row, id, quote, job)}>{t('重试咨询')}</Button>}
    </>}
  </div>
}
