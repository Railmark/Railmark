'use client'

import { Plus, Sparkles, X } from 'lucide-react'
import { Tip } from '@/components/ui/tip'
import type { RefObject } from 'react'
import { BOT_BLUEPRINTS, type BotBlueprint } from '@/lib/cloud/bot-templates'
import { t } from '@/lib/i18n'
import { BotAnchoredPopover } from './bot-anchored-popover'
import styles from './team-bots-studio.module.scss'

const QUICK_BLUEPRINTS = BOT_BLUEPRINTS.filter(bp => !bp.slotKey)

export function BotTemplatePopover({
  open,
  anchor,
  mode,
  activeBlueprintId,
  onApply,
  onAppend,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  mode: 'studio' | 'create'
  activeBlueprintId?: string
  onApply: (bp: BotBlueprint) => void
  onAppend?: (bp: BotBlueprint) => void
  onClose: () => void
}) {
  return (
    <BotAnchoredPopover
      open={open}
      anchor={anchor}
      placement="bottom end"
      onClose={onClose}
      label={t('快速模板')}
      className="w-[310px] max-w-[92vw] p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground">{t('套用快速模板')}</span>
        </div>
        <button type="button" className={styles.iconPill} aria-label={t('关闭')} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <p className="mb-2.5 text-[11px] leading-snug text-muted">
        {mode === 'studio'
          ? t('点击模板替换当前规则与 Skills（可点「恢复原值」撤回），或仅追加规则段落。')
          : t('选择角色模板一键填充规则草案与推荐 Skills。')}
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {QUICK_BLUEPRINTS.map(bp => {
          const active = mode === 'create' && activeBlueprintId === bp.id
          return (
            <div key={bp.id} className={styles.tplCard} data-active={active ? 'true' : undefined}>
              <button
                type="button"
                className={styles.tplMainBtn}
                aria-pressed={mode === 'create' ? active : undefined}
                onClick={() => { onApply(bp); onClose() }}
              >
                <span className="truncate text-xs font-medium text-foreground">{bp.label}</span>
                <span className="truncate text-[11px] text-muted">✦ {bp.builtinSkillIds.length} Skills</span>
              </button>
              {mode === 'studio' && onAppend ? (
                <Tip content={t('追加「{0}」规则到末尾', bp.label)}><button
                  type="button"
                  className={styles.tplAppendBtn}
                  aria-label={t('追加「{0}」规则到末尾', bp.label)}
                  onClick={() => { onAppend(bp); onClose() }}
                >
                  <Plus className="size-3" aria-hidden="true" />
                  <span>{t('追加规则')}</span>
                </button></Tip>
              ) : null}
            </div>
          )
        })}
      </div>
    </BotAnchoredPopover>
  )
}
