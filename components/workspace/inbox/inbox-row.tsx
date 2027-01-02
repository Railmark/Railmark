'use client'

import { Check } from 'lucide-react'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { InboxContext } from '@/lib/inbox/context'
import type { InboxItem } from '@/lib/inbox/types'
import { HumanAvatar, MemberAvatar } from '../collab/group-avatar'
import styles from './inbox.module.scss'

export interface InboxRowProps {
  row: InboxItem
  context: InboxContext
  selected: boolean
  saving: boolean
  onSelect: () => void
  onOpen: () => void
  onMarkRead: () => void
}

export function InboxRow({
  row,
  context,
  selected,
  saving,
  onSelect,
  onOpen,
  onMarkRead,
}: InboxRowProps) {
  const showStatus = Boolean(row.status && row.status !== row.action)
  return (
    <li
      className={styles.rowItem}
      data-unread={row.unread ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
    >
      <button
        type="button"
        data-inbox-item={row.id}
        aria-current={selected ? 'true' : undefined}
        className={styles.row}
        onClick={onSelect}
        onDoubleClick={onOpen}
      >
        <span className={styles.unreadSlot} aria-hidden="true">
          <span className={styles.unreadDot} />
        </span>

        <span className={styles.avatarSlot} aria-hidden="true">
          {context.authorActor
            ? <MemberAvatar actor={context.authorActor} size={28} />
            : <HumanAvatar name={context.authorName} size={28} />}
        </span>

        <span className={styles.rowMain}>
          <span className={styles.rowMeta}>
            {context.key ? <span className={styles.issueKey}>{context.key}</span> : null}
            <span className={styles.statusPill} data-tone={context.badgeTone}>
              {showStatus ? row.status : row.action}
            </span>
            <Tip content={context.absoluteTime} side="top">
              <time dateTime={row.createdAt} className={styles.relTime}>
                {context.relativeTime}
              </time>
            </Tip>
          </span>

          <OverflowTip as="strong" className={styles.rowTitle}>
            {context.headline}
          </OverflowTip>

          {row.excerpt ? (
            <OverflowTip className={styles.rowExcerpt} text={row.excerpt}>
              {row.author ? `${row.author} · ${row.excerpt}` : row.excerpt}
            </OverflowTip>
          ) : (
            <span className={styles.rowExcerpt}>
              {row.author ? `${row.author} ${row.action}` : row.action}
            </span>
          )}
        </span>
      </button>

      <span className={styles.rowActionSlot}>
        {row.unread ? (
          <Tip content={t('标为已读')} side="left">
            <button
              type="button"
              className={styles.markBtn}
              disabled={saving}
              aria-label={t('标为已读')}
              onClick={event => {
                event.stopPropagation()
                onMarkRead()
              }}
            >
              <Check className="size-3.5" aria-hidden="true" />
            </button>
          </Tip>
        ) : null}
      </span>
    </li>
  )
}
