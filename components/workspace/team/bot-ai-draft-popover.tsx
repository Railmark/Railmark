'use client'

import { Sparkles, X } from 'lucide-react'
import type { RefObject } from 'react'
import { t } from '@/lib/i18n'
import { BotAnchoredPopover } from './bot-anchored-popover'
import styles from './team-bots-studio.module.scss'

export function BotAiDraftPopover({
  open,
  anchor,
  aiGoal,
  aiBusy,
  canUndoAi,
  onChangeAiGoal,
  onRunAiDraft,
  onUndoAiDraft,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  aiGoal: string
  aiBusy: boolean
  canUndoAi: boolean
  onChangeAiGoal: (value: string) => void
  onRunAiDraft: () => void
  onUndoAiDraft: () => void
  onClose: () => void
}) {
  return (
    <BotAnchoredPopover
      open={open}
      anchor={anchor}
      placement="bottom end"
      onClose={onClose}
      label={t('AI 草拟')}
      className="w-[320px] max-w-[92vw] p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground">{t('AI 草拟')}</span>
        </div>
        <button type="button" className={styles.iconPill} aria-label={t('关闭')} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <p className="mb-2 text-[11px] leading-snug text-muted">
        {t('AI 一句话草拟角色、挂载 Skills 与结构化红线')}
      </p>
      <textarea
        aria-label={t('用自然语言描述 Bot 职责')}
        rows={3}
        className="w-full resize-none rounded-xl border border-[var(--table-cell-divider)] bg-[var(--surface-lane)] p-2 text-xs leading-relaxed text-foreground outline-none placeholder:text-muted focus:border-[var(--focus)]"
        placeholder={t('例如：创建一个审查 Go 并发锁竞争与慢查询红线的只读审计 Bot…')}
        value={aiGoal}
        onChange={e => onChangeAiGoal(e.currentTarget.value)}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && aiGoal.trim() && !aiBusy) {
            e.preventDefault()
            onRunAiDraft()
            onClose()
          }
        }}
      />
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div>
          {canUndoAi ? (
            <button type="button" className="text-[11px] text-[var(--accent-soft-foreground)] underline"
              onClick={() => { onUndoAiDraft(); onClose() }}>
              {t('撤销填充')}
            </button>
          ) : null}
        </div>
        <button
          type="button"
          disabled={aiBusy || !aiGoal.trim()}
          className={styles.primaryPill}
          style={{ height: 26, fontSize: 11.5 }}
          onClick={() => { onRunAiDraft(); onClose() }}
        >
          <Sparkles className="size-3" aria-hidden="true" />
          <span>{aiBusy ? t('正在推演…') : t('智能推演配置')}</span>
        </button>
      </div>
    </BotAnchoredPopover>
  )
}
