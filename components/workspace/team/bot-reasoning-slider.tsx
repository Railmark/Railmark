'use client'

import { useId, type CSSProperties } from 'react'
import { BOT_REASONING_META, getSupportedReasoningEfforts, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import type { BotEngine, BotReasoningEffort } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import styles from './bot-reasoning-slider.module.scss'

function position(index: number, max: number): CSSProperties {
  return { '--effort-position': index / max } as CSSProperties
}

export function BotReasoningSlider({ engine, modelId, effort, onChange }: {
  engine: BotEngine
  modelId: string
  effort?: BotReasoningEffort
  onChange: (effort: BotReasoningEffort | undefined) => void
}) {
  const id = useId()
  const choices = getSupportedReasoningEfforts(engine, modelId)
  const selected = normalizeReasoningEffortForModel(engine, modelId, effort) ?? 'default'
  const index = choices.indexOf(selected)
  const max = choices.length - 1
  const meta = BOT_REASONING_META[selected]

  return (
    <div className={styles.control}>
      <div className={styles.heading}>
        <label htmlFor={id}>{t('思考等级')}</label>
        <output htmlFor={id} aria-live="off">{meta.label}</output>
      </div>

      <div className={styles.rail} style={position(index, max)}>
        <div aria-hidden="true" className={styles.track}>
          <span className={styles.fill} data-empty={index === 0 || undefined} />
          <div className={styles.dots}>
            {choices.map(choice => <span key={choice} />)}
          </div>
        </div>
        <input
          id={id}
          className={styles.slider}
          type="range"
          min={0}
          max={max}
          step={1}
          value={index}
          aria-valuetext={meta.label}
          aria-describedby={`${id}-hint`}
          onChange={event => {
            const next = choices[event.currentTarget.valueAsNumber]
            onChange(next === 'default' ? undefined : next)
          }}
        />
      </div>

      <div className={styles.marks} aria-hidden="true">
        {choices.map((choice, choiceIndex) => (
          <span key={choice} style={position(choiceIndex, max)} data-current={choice === selected || undefined}>
            {BOT_REASONING_META[choice].label}
          </span>
        ))}
      </div>
      <p id={`${id}-hint`} className={styles.hint}>{meta.description}</p>
    </div>
  )
}
