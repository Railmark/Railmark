'use client'

import { Loader2, Sparkles, X } from 'lucide-react'
import type { RefObject } from 'react'
import { t } from '@/lib/i18n'
import { BotAnchoredPopover } from './bot-anchored-popover'
import type { StudioPolishState } from './use-bot-studio-state'
import styles from './team-bots-studio.module.scss'

export function BotAiPolishPopover({
  open,
  anchor,
  polishState,
  onApply,
  onDismiss,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  polishState: StudioPolishState | null
  onApply: () => void
  onDismiss: () => void
}) {
  return (
    <BotAnchoredPopover
      open={open && Boolean(polishState)}
      anchor={anchor}
      placement="bottom end"
      onClose={onDismiss}
      label={t('AI 润色建议')}
      className="w-[340px] max-w-[92vw] p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground">{t('AI 润色建议')}</span>
        </div>
        <button type="button" className={styles.iconPill} aria-label={t('关闭')} onClick={onDismiss}>
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {polishState?.loading ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 rounded-xl bg-[var(--surface-lane)] px-2.5 py-2 text-xs text-muted">
            <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" aria-hidden="true" />
            <span>{t('正在推演结构化规则优化…')}</span>
          </div>
          <div className="flex justify-end">
            <button type="button" className={styles.pillBtn} style={{ height: 26 }} onClick={onDismiss}>
              {t('取消润色')}
            </button>
          </div>
        </div>
      ) : polishState ? (
        <div className="flex flex-col gap-2.5">
          {polishState.fallbackNotice ? (
            <span className="w-fit rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-soft-foreground)]">
              {polishState.fallbackNotice}
            </span>
          ) : null}
          <p className="text-[11.5px] leading-snug text-muted">{polishState.summary}</p>
          <div className={styles.polishDiff}>
            <div className={styles.diffDel}><span>−</span><span className="truncate">{polishState.beforeSnippet}</span></div>
            <div className={styles.diffAdd}>
              <span>+</span>
              <span className="truncate">
                {polishState.afterPrompt.split('\n').find(l => l.trim().startsWith('- ')) ?? polishState.afterPrompt.slice(0, 88)}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button type="button" className={styles.pillBtn} style={{ height: 26 }} onClick={onDismiss}>
              {t('保留原文')}
            </button>
            <button type="button" className={styles.primaryPill} style={{ height: 26, fontSize: 11.5 }} onClick={onApply}>
              ✓ {t('应用润色结果')}
            </button>
          </div>
        </div>
      ) : null}
    </BotAnchoredPopover>
  )
}
