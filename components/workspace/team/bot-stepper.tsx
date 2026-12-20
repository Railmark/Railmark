'use client'

import { t } from '../../../lib/i18n'
import { Check } from 'lucide-react'
import { Fragment } from 'react'
import styles from './bot-stepper.module.scss'

export type BotEditorStep = 0 | 1 | 2

export function BotStepper({
  step,
  totalSkills,
  canJump,
  onSelect,
}: {
  step: BotEditorStep
  totalSkills: number
  canJump: boolean
  onSelect: (next: BotEditorStep) => void
}) {
  const items: { id: BotEditorStep; label: string; count?: number }[] = [
    { id: 0, label: t('身份与引擎') },
    { id: 1, label: t('挂载 Skills'), count: totalSkills },
    { id: 2, label: t('执行规则') },
  ]

  return (
    <nav aria-label={t('配置步骤')} className={styles.stepper}>
      {items.map((item, idx) => {
        const active = step === item.id
        const completed = step > item.id
        const disabled = !canJump && item.id > step
        return (
          <Fragment key={item.id}>
            {idx > 0 && (
              <span
                aria-hidden="true"
                data-completed={completed || active ? 'true' : undefined}
                className={styles.stepLine}
              />
            )}
            <button
              type="button"
              disabled={disabled}
              aria-current={active ? 'step' : undefined}
              data-active={active ? 'true' : undefined}
              data-completed={completed ? 'true' : undefined}
              className={styles.stepButton}
              onClick={() => onSelect(item.id)}
            >
              <span className={styles.stepBadge}>
                {completed ? <Check aria-hidden="true" className="size-3" /> : item.id + 1}
              </span>
              <span className={styles.stepLabel}>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className={styles.stepCount}>({item.count})</span>
              )}
            </button>
          </Fragment>
        )
      })}
    </nav>
  )
}
