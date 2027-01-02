'use client'

import { ArrowLeft, ArrowUpRight, Check, FileText, GitBranch, Inbox, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import type { InboxContext } from '@/lib/inbox/context'
import type { InboxItem } from '@/lib/inbox/types'
import type { PageArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { HumanAvatar, MemberAvatar } from '../collab/group-avatar'
import { type ListPane, SeamlessPaneToggle } from '../shared/list-detail-split'
import listStyles from './inbox.module.scss'
import styles from './inbox-preview.module.scss'

export interface InboxPreviewProps {
  row?: InboxItem
  context?: InboxContext
  archetype: PageArchetype
  pane: ListPane
  mobileDetail: boolean
  saving: boolean
  onBackToList: () => void
  onMarkRead: (row: InboxItem) => void
  onVisit: (row: InboxItem) => void
}

export function InboxPreview({
  row,
  context,
  archetype,
  pane,
  mobileDetail,
  saving,
  onBackToList,
  onMarkRead,
  onVisit,
}: InboxPreviewProps) {
  if (!row || !context) {
    return (
      <div className={styles.previewShell} data-archetype={archetype}>
        <div className={styles.previewInner}>
          {pane.collapsed ? (
            <div className={styles.previewHdr}>
              <SeamlessPaneToggle pane={pane} />
            </div>
          ) : null}
          <div className={listStyles.emptyPane} style={{ flex: 1 }}>
            <Inbox className="size-5" aria-hidden="true" />
            <strong>{t('选择一条消息查看详情')}</strong>
          </div>
        </div>
      </div>
    )
  }

  const primaryLabel = row.pending ? t('前往处理') : t('定位原记录')
  const showOpenReq = Boolean(context.requirement && (row.target.kind === 'gate' || row.target.kind === 'room'))
  const hasMeta = Boolean(
    context.version
    || context.stageTitle
    || (context.sessionName && context.sessionName !== context.headline)
    || context.deliveries.length > 0,
  )

  return (
    <div className={styles.previewShell} data-archetype={archetype} aria-label={t('收件箱预览')}>
      <div className={styles.previewInner}>
        <header className={styles.previewHdr}>
          {pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
          {!pane.desktop && mobileDetail ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="shrink-0 rounded-full"
              onClick={onBackToList}
            >
              <ArrowLeft className="size-3" aria-hidden="true" />
              <span>{t('返回列表')}</span>
            </Button>
          ) : null}
          <div className={styles.previewHdrMain}>
            <div className={styles.previewMeta}>
              {context.key ? <span className={listStyles.issueKey}>{context.key}</span> : null}
              <span className={listStyles.statusPill} data-tone={context.badgeTone}>{context.badgeLabel}</span>
              <span className={styles.previewAuthorTag}>
                {context.authorName} {row.action}
              </span>
            </div>
            <h2 className={styles.previewTitle}>{context.headline}</h2>
          </div>
          {showOpenReq && context.requirement ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="shrink-0 rounded-full text-muted"
              onClick={() => useWorkspace.getState().openRequirement(context.requirement!.id, context.requirement!.versionId)}
            >
              <span>{t('查看关联需求')}</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Button>
          ) : null}
        </header>

        <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin">
          <div key={row.id} className={styles.previewScroll}>
            <section className={styles.contextWell}>
              <div className={styles.authorLine}>
                <span className={listStyles.avatarSlot} aria-hidden="true">
                  {context.authorActor
                    ? <MemberAvatar actor={context.authorActor} size={28} />
                    : <HumanAvatar name={context.authorName} size={28} />}
                </span>
                <div className={styles.authorInfo}>
                  <span className={styles.authorName}>{context.authorName}</span>
                  <time dateTime={row.createdAt} className={styles.authorSub}>
                    {context.relativeTime} · {context.absoluteTime}
                  </time>
                </div>
              </div>

              {context.bodyText ? (
                <p className={styles.contextBody}>{context.bodyText}</p>
              ) : null}

              {context.options?.length ? (
                <div className={styles.optionChips} aria-label={t('触发选项')}>
                  {context.options.map((opt, idx) => (
                    <span key={idx} className={styles.optionChip}>{opt}</span>
                  ))}
                </div>
              ) : null}

              {context.detailItems?.length ? (
                <div className="flex flex-col gap-2">
                  {context.detailHeading ? (
                    <span className="text-xs font-semibold text-muted">{context.detailHeading}</span>
                  ) : null}
                  <ul className={styles.detailList}>
                    {context.detailItems.map((entry, idx) => (
                      <li key={idx} className={styles.detailEntry}>
                        <span className={styles.detailEntryLabel}>{entry.label}</span>
                        {entry.value ? <span className={styles.detailEntryValue}>{entry.value}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {context.docSummary ? (
                <div className={styles.detailList}>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <FileText className="size-3.5" aria-hidden="true" />
                    <span>{t('最新文档摘要')} · {context.docSummary.title}</span>
                  </span>
                  {context.docSummary.summary ? (
                    <span className="text-xs text-foreground">{context.docSummary.summary}</span>
                  ) : null}
                </div>
              ) : null}

              {hasMeta ? <div className={styles.metaStrip}>
                {context.version ? (
                  <button
                    type="button"
                    className={`${styles.metaChip} hover:underline`}
                    onClick={() => useWorkspace.getState().openVersion(context.version!.id)}
                  >
                    <Layers className="size-3.5 text-muted" aria-hidden="true" />
                    <span>{context.version.name}</span>
                  </button>
                ) : null}
                {context.stageTitle ? (
                  <span className={styles.metaChip}>
                    <span>{t('当前阶段')}</span>
                    <strong className="font-semibold">{context.stageTitle}</strong>
                    {context.stageProgress ? <span className={styles.metaMono}>{context.stageProgress}</span> : null}
                  </span>
                ) : null}
                {context.sessionName && context.sessionName !== context.headline ? (
                  <span className={styles.metaChip}>{context.sessionName}</span>
                ) : null}
                {context.deliveries.slice(0, 2).map((d, idx) => (
                  <span key={`${d.projectId}-${idx}`} className={`${styles.metaChip} ${styles.metaMono}`}>
                    <GitBranch className="size-3.5 text-muted" aria-hidden="true" />
                    <span>{d.projectName} · {d.branch}</span>
                  </span>
                ))}
              </div> : null}
            </section>

            {row.target.kind === 'comment' ? (
              <p className={styles.previewNote}>
                {t('仅显示提醒摘要，完整讨论请前往原记录查看。')}
              </p>
            ) : null}
          </div>
        </ScrollArea>

        <footer className={styles.previewFoot}>
          <span className={styles.footHint} aria-hidden="true">
            <kbd>↑</kbd><kbd>↓</kbd><span>{t('切换')}</span>
            <kbd>M</kbd><span>{t('标为已读')}</span>
            <kbd>↵</kbd><span>{t('跳转')}</span>
          </span>
          <div className={styles.footActions}>
            <span className={styles.readSlot}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-hidden={!row.unread}
                tabIndex={row.unread ? undefined : -1}
                className="h-[30px] w-full rounded-full px-3 text-xs"
                style={{ gridArea: '1 / 1', visibility: row.unread ? 'visible' : 'hidden', pointerEvents: row.unread ? 'auto' : 'none' }}
                disabled={saving || !row.unread}
                onClick={() => onMarkRead(row)}
              >
                {t('标为已读')}
              </Button>
              <span
                className={styles.readDone}
                aria-hidden={row.unread}
                style={{ gridArea: '1 / 1', visibility: row.unread ? 'hidden' : 'visible' }}
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span>{t('已读')}</span>
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              className="h-[30px] rounded-full px-3.5 text-xs"
              onClick={() => onVisit(row)}
            >
              <span>{primaryLabel}</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </footer>
      </div>
    </div>
  )
}
