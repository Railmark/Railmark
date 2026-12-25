'use client'

import { Check, ChevronDown } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import {
  ARCHETYPE_MODULES,
  resetArchetypeOverrides,
  setGlobalArchetype,
  setModuleArchetypeOverride,
  useArchetypeOverrides,
  useGlobalArchetype,
  type ArchetypeModuleId,
  type PageArchetype,
  type PageArchetypeOverride,
} from '@/lib/page-archetype'
import { readableError } from '@/lib/utils'
import styles from './archetype-settings.module.scss'

function StudioWireframe() {
  return (
    <span className={styles.wireframe} aria-hidden="true">
      <span className={styles.wfDir}><i /><i /><i /></span>
      <span className={styles.wfHandle} />
      <span className={styles.wfCanvas}><i /><i /><i /></span>
      <span className={styles.wfCompanion}><i /><i /></span>
    </span>
  )
}

function IslandWireframe() {
  return (
    <span className={styles.wireframe} aria-hidden="true">
      <span className={styles.wfTray}>
        <span className={styles.wfTrayHead}><i /><i /></span>
        <span className={styles.wfTrayBody}>
          <span className={styles.wfRow} />
          <span className={styles.wfRow} data-active="true" />
          <span className={styles.wfRow} />
        </span>
      </span>
      <span className={styles.wfInspectorTray}>
        <span className={styles.wfInspectorInner}><i /><i /><i /></span>
      </span>
    </span>
  )
}

export function ArchetypeSettings({ onError }: { onError?: (message: string) => void }) {
  useLocale()
  const headingId = useId()
  const panelId = useId()
  const globalArchetype = useGlobalArchetype()
  const overrides = useArchetypeOverrides()
  const [expanded, setExpanded] = useState(false)

  const overrideCount = Object.keys(overrides).length

  const options: readonly {
    id: PageArchetype
    title: string
    description: string
  }[] = [
    {
      id: 'studio',
      title: t('同底工作台'),
      description: t('左窄目录 + 中央主画布 + 右侧伴随岛，适合聚焦单个对象深度编辑'),
    },
    {
      id: 'island',
      title: t('全景浮动岛'),
      description: t('全宽横向巡检表格托盘 + 右侧检视岛，适合多对象对比与快排'),
    },
  ]

  function save(action: () => void) {
    try {
      action()
      onError?.('')
    } catch (error) {
      onError?.(t('无法在本机保存外观偏好。{0}', readableError(error)))
    }
  }

  function handleRadioKey(event: KeyboardEvent<HTMLDivElement>) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const index = options.findIndex(item => item.id === globalArchetype)
    const next = options[(index + delta + options.length) % options.length]
    const group = event.currentTarget
    save(() => setGlobalArchetype(next.id))
    requestAnimationFrame(() => {
      group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[options.indexOf(next)]?.focus()
    })
  }

  function handleOverrideKey(
    event: KeyboardEvent<HTMLDivElement>,
    moduleId: ArchetypeModuleId,
    current: PageArchetypeOverride,
  ) {
    const choices: readonly PageArchetypeOverride[] = ['inherit', 'studio', 'island']
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const nextIndex = (choices.indexOf(current) + delta + choices.length) % choices.length
    const next = choices[nextIndex]
    const group = event.currentTarget
    save(() => setModuleArchetypeOverride(moduleId, next))
    requestAnimationFrame(() => {
      group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus()
    })
  }

  const overrideOptions: readonly { id: PageArchetypeOverride; label: string }[] = [
    { id: 'inherit', label: t('跟随全局') },
    { id: 'studio', label: t('工作台') },
    { id: 'island', label: t('浮动岛') },
  ]

  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <div className={styles.headingRow}>
        <h3 id={headingId} className={styles.heading}>{t('页面视图母版')}</h3>
        <p className={styles.subtitle}>{t('全局统一工作区结构，亦支持按模块例外微调')}</p>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={headingId}
        className={styles.radioGrid}
        onKeyDown={handleRadioKey}
      >
        {options.map(option => {
          const selected = globalArchetype === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              data-archetype-option={option.id}
              className={styles.card}
              onClick={() => save(() => setGlobalArchetype(option.id))}
            >
              {option.id === 'studio' ? <StudioWireframe /> : <IslandWireframe />}
              <span className={styles.cardTitleRow}>
                <span className={styles.cardTitle}>{option.title}</span>
                {selected && (
                  <span className={styles.checkBadge} aria-hidden="true">
                    <Check size={10} />
                  </span>
                )}
              </span>
              <span className={styles.cardDesc}>{option.description}</span>
            </button>
          )
        })}
      </div>

      <div className={styles.overrideBox}>
        <div className={styles.overrideHeader}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            className={styles.disclosureBtn}
            onClick={() => setExpanded(prev => !prev)}
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={styles.chevron}
              data-open={expanded || undefined}
            />
            <span>{t('按页面例外微调')}</span>
          </button>

          {overrideCount > 0 && (
            <div className={styles.overrideMeta}>
              <span className={styles.countChip}>
                {t('{0} 个模块已覆盖', overrideCount)}
              </span>
              <button
                type="button"
                className={styles.resetBtn}
                onClick={() => save(() => resetArchetypeOverrides())}
              >
                {t('全部恢复跟随')}
              </button>
            </div>
          )}
        </div>

        <div
          id={panelId}
          aria-hidden={!expanded || undefined}
          inert={!expanded}
          className={styles.collapseOuter}
          data-open={expanded || undefined}
        >
          <div className={styles.collapseInner}>
            <div className={styles.overrideList}>
              {ARCHETYPE_MODULES.map(mod => {
                const current: PageArchetypeOverride = overrides[mod.id] ?? 'inherit'
                return (
                  <div key={mod.id} className={styles.overrideRow}>
                    <div className={styles.modMeta}>
                      <span className={styles.modName}>{mod.label}</span>
                      <span className={styles.modDesc}>{mod.description}</span>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={t('{0} 视图母版', mod.label)}
                      className={styles.segTrack}
                      onKeyDown={event => handleOverrideKey(event, mod.id, current)}
                    >
                      {overrideOptions.map(choice => {
                        const checked = current === choice.id
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            tabIndex={checked ? 0 : -1}
                            className={styles.segBtn}
                            onClick={() => save(() => setModuleArchetypeOverride(mod.id, choice.id))}
                          >
                            {choice.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
