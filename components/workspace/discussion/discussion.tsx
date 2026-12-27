import { t as translate, appLocale } from '@/lib/i18n'
import { ArrowUp, MessagesSquare, Reply, FileCheck2 } from 'lucide-react'
import { useContext, useState } from 'react'
import type { Requirement } from '@/lib/mygo'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { handoffSnapshot } from '@/lib/planning/handoff'
import { SourceNavigation } from './sources'
import { QuoteDialog } from './quote-dialog'
import { refreshInbox, goToSource } from '@/lib/discussion/inbox'
import { Button } from '@/components/ui/button'
import { CommentText } from './comment-text'
import { CommentBot } from '../discussion-bot'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { Original, Resolution } from './thread-tools'
import { Composer } from './composer'
import { locate, type Thread } from './use-discussion'
import styles from './discussion.module.scss'

export function Jump({ thread, compact }: { thread: Thread; compact?: boolean }) {
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className={styles.jump}
      aria-label={compact ? translate('讨论') + ' ' + thread.rows.length : undefined}
      onClick={() => thread.jump(thread.unread.at(-1)?.id)}
    >
      <MessagesSquare />
      {!compact && translate('讨论')} {compact && !thread.rows.length ? null : thread.error ? '—' : thread.rows.length}
      {!!thread.unread.length && (
        <span className="rounded bg-accent px-1 text-xs text-accent-foreground">{thread.unread.length} {translate('未读')}</span>
      )}
    </Button>
  )
}

export function Discussion({ thread, frozen, root, island, pool }: { pool?: boolean; thread: Thread; frozen: boolean; root: Requirement; island?: boolean }) {
  const [quoting, quote] = useState('')
  const data = useWorkspace((s) => s.data)
  const { teams, user, actors, activeTeamId: t } = useTeamStore()
  const open = useContext(SourceNavigation)
  // Activity keeps the reader mounted behind detail. Only the visible discussion owns the DOM ids.
  const behindDetail = useWorkspace(s => pool && s.view === 'requirement')
  if (behindDetail) return null
  const cloud = teams.some((team) => team.id === t && team.source === 'cloud')
  const me = actors.find((a) => user && a.teamId === t && a.enabled && a.kind === 'human' && a.userId === user.id)?.id
  const engineer = [root.engineerId, root.assigneeActorId].find((id) =>
    actors.some((a) => a.id === id && a.kind === 'human' && a.teamId === t && a.enabled && (!cloud || a.userId)),
  )
  const allowed = !pool && !frozen && !!data?.planning && (!cloud || (!!me && me === engineer))
  const history = data?.planning?.handoffs.filter((h) => h.requirementId === root.id) ?? []
  const snapshot = history.length ? handoffSnapshot(root, data!.requirements) : ''
  const links = new Map<string, Map<string, { label: string; revision: number }>>()
  for (const event of history)
    for (const q of event.questions)
      for (const source of q.sources ?? []) {
        if (source.requirementId !== thread.id) continue
        const group = links.get(source.commentId) ?? new Map()
        const signed = q.answerState === 'confirmed' && !!q.answer
        const historical =
          event.revision !== history.at(-1)?.revision || event.snapshot !== snapshot || event.status === 'canceled'
        const label = signed ? (historical ? translate('查看历史结论') : translate('查看正式结论')) : translate('查看关联问题')
        group.set(q.id, { label, revision: event.revision })
        links.set(source.commentId, group)
      }
  const { rows, error, retry } = thread
  const byId = new Map(rows.map((row) => [row.id, row]))
  const source = byId.get(quoting)
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const key = row.rootId || row.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  const visible = [...groups.values()].filter(group => {
    if (thread.status !== 'all' && !!group[0].resolvedAt !== (thread.status === 'resolved')) return false
    return !thread.mine || group.some(r => r.mine || thread.related.some(n => n.id === r.id))
  }).flat()
  return (
    <section id={pool ? 'pool-discussion' : 'discussion'} tabIndex={-1} aria-label={translate('讨论')} className={styles.section}>
      {!island && <div className="flex flex-wrap items-center gap-2">
        <MessagesSquare className="size-4 text-muted" />
        <h2 className="text-[13px] font-semibold">{translate('讨论')}</h2>
        <span className="text-xs text-muted">{rows.length}</span>
        <Button
          type="button"
          className="ms-auto"
          variant="ghost"
          size="xs"
          onClick={() => locate(pool ? 'pool-requirement-title' : 'requirement-detail-title')}
        >
          <ArrowUp />
          {translate('回到需求')}
        </Button>
      </div>}
      {!!rows.length && (
        <div className={styles.filters}>
          <button
            type="button"
            aria-pressed={thread.status === 'all' && !thread.mine}
            onClick={() => { thread.filter('all'); thread.setMine(false) }}
          >
            {translate('全部')}
          </button>
          {(['open', 'resolved'] as const).map(state => <button key={state} type="button"
            aria-pressed={thread.status === state} onClick={() => thread.filter(thread.status === state ? 'all' : state)}>
            {state === 'open' ? translate('未解决') : translate('已解决')}
          </button>)}
          {cloud && <button
            type="button"
            aria-pressed={thread.mine}
            onClick={() => thread.setMine(!thread.mine)}
          >
            {translate('与我相关')}
          </button>}
          {!!thread.unread.length && (
            <button
              type="button"
              className="ms-auto text-accent-soft-foreground"
              onClick={() => void refreshInbox(thread.unread.map((n) => n.id))}
            >
              {translate('全部标为已读')}
            </button>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}{' '}
          <Button size="xs" onClick={retry}>
            {translate('重新读取')}
          </Button>
        </p>
      ) : (
        !visible.length && <p className="py-3 text-xs text-muted">
          {rows.length ? translate('没有符合筛选条件的讨论') : translate('选中正文即可评论，也可以在下方发起讨论。')}
        </p>
      )}
      {visible.map((row) => {
          const bot = row.authorKind === 'bot' && actors.find(a => a.id === row.authorId && a.teamId === t)
          const parent = row.replyTo ? byId.get(row.replyTo) : undefined
          return (
            <article
              key={row.id}
              id={row.id}
              tabIndex={-1}
              className={[styles.row, parent && styles.reply].filter(Boolean).join(' ')}
            >
              {bot ? <BotCharacterAvatar size={24} avatar={bot.botConfig?.avatar}
                seed={{ id: bot.id, name: bot.displayName, role: bot.botRole }} /> : <span aria-hidden className={styles.avatar}>
                {row.authorName.slice(0, 1)}
              </span>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <strong className="text-foreground">{row.authorName}</strong>
                  {!!row.authorId && <span>#{row.authorId}</span>}
                  <time dateTime={row.createdAt}>
                    {new Date(row.createdAt).toLocaleString(appLocale, { dateStyle: 'short', timeStyle: 'short' })}
                  </time>
                  {thread.unread.some((n) => n.id === row.id) && (
                    <button className="text-accent-soft-foreground" onClick={() => thread.jump(row.id)}>
                      {translate('● 未读')}
                    </button>
                  )}
                  {!parent && <Resolution row={row} thread={thread} />}
                </div>
                <Original row={row} thread={thread} />
                {parent && (
                  <button type="button" className={styles.quote} onClick={() => thread.jump(parent.id)}>
                    {translate('回复')} {parent.authorName} · {parent.body.slice(0, 90)}
                  </button>
                )}
                <p className="mt-0.5 text-[13px] leading-relaxed whitespace-pre-wrap">
                  <CommentText row={row} />
                </p>
                {(row.botMentions?.length || row.authorKind === 'bot') ?
                  <CommentBot row={row} thread={thread} frozen={frozen} /> : null}
                <div className="flex flex-wrap gap-x-3">
                  <button
                      type="button"
                      data-secondary="true"
                      className={styles.link}
                      onClick={() => thread.respond(row.id)}
                    >
                      <Reply aria-hidden className="me-1 inline size-3" />
                      {translate('回复')}
                    </button>
                  {[...(links.get(row.id) ?? [])].map(([questionId, link]) => (
                    <button
                      type="button"
                      key={questionId}
                      className={styles.link}
                      onClick={() => {
                        goToSource({ questionId, requirementId: root.id, revision: link.revision })
                        open(root)
                      }}
                    >
                      {link.label} {translate('· 第 {0} 版', link.revision)}
                    </button>
                  ))}
                  {allowed && (
                    <button
                      type="button"
                      className={styles.link}
                      data-secondary={links.has(row.id)}
                      onClick={() => quote(row.id)}
                    >
                      <FileCheck2 aria-hidden className="me-1 inline size-3" />
                      {links.has(row.id) ? translate('另提问题') : translate('转为待确认事项')}
                    </button>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      {allowed && source && <QuoteDialog source={source} root={root} rows={rows} open={open} onClose={() => quote('')} />}
      {frozen && <p className="py-3 text-xs text-muted">{translate('正文只读，仍可评论和咨询 Bot。')}</p>}
      <Composer thread={thread} pool={pool} />
    </section>
  )
}
