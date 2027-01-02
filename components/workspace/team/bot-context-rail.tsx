'use client'

import { ArrowUpRight, Check, GitFork, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { findBuiltinSkill } from '@/lib/cloud/bot-skills-catalog'
import type { BotCustomSkill, BotRole, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import {
  isGuardIncluded,
  PROMPT_GUARD_PRESETS,
  type PromptGuardPreset,
} from './bot-prompt-guards'
import { BotSkillPicker } from './bot-skill-picker'
import type { BotCapability } from '@/lib/capabilities/policy'
import { BotCapabilities } from './bot-capabilities'
import styles from './team-bots-studio.module.scss'

export function BotContextRail({
  mode = 'studio',
  isAdmin,
  botRole,
  prompt,
  builtinSkillIds,
  customSkills,
  capabilities,
  onChangeCapabilities,
  skillsOpen,
  botSquads,
  allSquads,
  selectedSquadIds,
  botWorkflows,
  onOpenSkills,
  onCloseSkills,
  onToggleBuiltinSkill,
  onAddCustomSkill,
  onRemoveCustomSkill,
  onToggleGuard,
  onOpenSquadsPopover,
  onToggleInitialSquad,
  onNavigateSquad,
  onOpenWorkflow,
}: {
  mode?: 'studio' | 'create'
  isAdmin: boolean
  botRole: BotRole
  prompt: string
  builtinSkillIds: string[]
  customSkills: BotCustomSkill[]
  capabilities?: BotCapability[]
  onChangeCapabilities: (selection?: BotCapability[]) => void
  skillsOpen: boolean
  botSquads: TeamSquad[]
  allSquads?: TeamSquad[]
  selectedSquadIds?: number[]
  botWorkflows: TeamWorkflow[]
  onOpenSkills: () => void
  onCloseSkills: () => void
  onToggleBuiltinSkill: (id: string) => void
  onAddCustomSkill: (skill: BotCustomSkill) => void
  onRemoveCustomSkill: (id: string) => void
  onToggleGuard: (guard: PromptGuardPreset) => void
  onOpenSquadsPopover?: (trigger: HTMLElement | null) => void
  onToggleInitialSquad?: (squadId: number) => void
  onNavigateSquad?: (squadId?: number) => void
  onOpenWorkflow?: (id: number, triggerId: string) => void
}) {
  const [guardsExpanded, setGuardsExpanded] = useState(false)
  const skillToggle = useRef<HTMLButtonElement>(null)
  const skillSearch = useRef<HTMLInputElement>(null)
  const restoreSkillFocus = useRef(false)

  useEffect(() => {
    if (skillsOpen) {
      skillToggle.current?.scrollIntoView({ block: 'start' })
      skillSearch.current?.focus({ preventScroll: true })
    } else if (restoreSkillFocus.current) {
      skillToggle.current?.focus()
    }
    restoreSkillFocus.current = skillsOpen
  }, [skillsOpen])

  const mountedBuiltins = builtinSkillIds
    .map(id => findBuiltinSkill(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
  const totalSkills = mountedBuiltins.length + customSkills.length
  const activeGuardCount = PROMPT_GUARD_PRESETS.filter(g => isGuardIncluded(prompt, g)).length
  const visibleGuards = guardsExpanded ? PROMPT_GUARD_PRESETS : PROMPT_GUARD_PRESETS.slice(0, 4)

  return (
    <ScrollArea role="complementary" scrollbarSize="thin" className={styles.contextRail}
      data-skills-open={skillsOpen || undefined}
      aria-label={skillsOpen ? t('挂载 Skills 与社区检索') : t('Bot 关联上下文')}
      viewportProps={{ className: styles.contextViewport, size: 0 }}
      onKeyDown={event => {
        if (skillsOpen && event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
          event.stopPropagation(); onCloseSkills()
        }
      }}>
      {skillsOpen ? (
        <div className={styles.skillsTray} data-expanded="true">
          <div className={styles.skillsTraySurface} data-expanded="true">
            <BotSkillPicker
              botRole={botRole} builtinSkillIds={builtinSkillIds} customSkills={customSkills}
              onToggleBuiltin={onToggleBuiltinSkill} onAddCustom={onAddCustomSkill} onRemoveCustom={onRemoveCustomSkill}
              searchRef={skillSearch}
              closeAction={
                <Tip content={t('收起')}><button ref={skillToggle} type="button" className={styles.iconPill} aria-label={t('收起')} onClick={onCloseSkills}>
                  <X className="size-3.5" aria-hidden="true" />
                </button></Tip>
              }
            />
          </div>
        </div>
      ) : (
        <>
          <section className={styles.skillsTray} aria-label={t('挂载 Skills')}>
            <div className={styles.skillsTrayHead}>
              <span>
                {mode === 'create' ? t('推荐装备 Skills') : t('已装备 Skills')}{' '}
                <span className="tabular-nums">{totalSkills}</span>
              </span>
              {isAdmin ? (
                <button ref={skillToggle} type="button" className={styles.pillBtn} style={{ height: 22, padding: '0 8px' }} onClick={onOpenSkills}>
                  <Plus className="size-3" aria-hidden="true" /><span>{t('挂载 / 市场')}</span>
                </button>
              ) : null}
            </div>
            <div className={styles.skillsTraySurface}>
              {totalSkills === 0 ? (
                <div className={styles.skillRow}>
                  <span className="text-[11.5px] text-muted">{t('未挂载额外 Skill，直接按执行规则运行')}</span>
                </div>
              ) : (
                <>
                  {mountedBuiltins.map(skill => (
                    <div key={skill.id} className={styles.skillRow}>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex min-w-0 items-center gap-1 truncate text-xs font-medium text-foreground">
                          <Sparkles className="size-3 shrink-0 text-accent" aria-hidden="true" />
                          <span className="truncate">{skill.shortName}</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="max-w-[82px] truncate font-mono text-[10.5px] text-muted">{skill.repo}</span>
                          {isAdmin ? (
                            <Tip content={t('移除 Skill {0}', skill.shortName)}><button type="button" className={styles.skillCardRemove}
                              aria-label={t('移除 Skill {0}', skill.shortName)}
                              onClick={() => onToggleBuiltinSkill(skill.id)}>
                              <X className="size-3" aria-hidden="true" />
                            </button></Tip>
                          ) : null}
                        </div>
                      </div>
                      <span className="truncate text-[11px] text-muted">{skill.summary}</span>
                    </div>
                  ))}
                  {customSkills.map(skill => (
                    <div key={skill.id} className={styles.skillRow}>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex min-w-0 items-center gap-1 truncate text-xs font-medium text-foreground">
                          <Sparkles className="size-3 shrink-0 text-accent" aria-hidden="true" />
                          <span className="truncate">{skill.name}</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="max-w-[82px] truncate font-mono text-[10.5px] text-muted">
                            {skill.repo ?? (skill.source === 'markdown' ? 'SKILL.md' : t('自定义'))}
                          </span>
                          {isAdmin ? (
                            <Tip content={t('移除 Skill {0}', skill.name)}><button type="button" className={styles.skillCardRemove}
                              aria-label={t('移除 Skill {0}', skill.name)}
                              onClick={() => onRemoveCustomSkill(skill.id)}>
                              <X className="size-3" aria-hidden="true" />
                            </button></Tip>
                          ) : null}
                        </div>
                      </div>
                      {skill.summary ? <span className="truncate text-[11px] text-muted">{skill.summary}</span> : null}
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>

          <BotCapabilities value={capabilities} onChange={onChangeCapabilities} disabled={!isAdmin} />
          <section className={styles.railSec} aria-label={t('常用约束')}>
            <div className={styles.railHead}>
              <span>{t('常用约束')} <span className="tabular-nums">{activeGuardCount}/{PROMPT_GUARD_PRESETS.length}</span></span>
              <button type="button" className={styles.railGhostBtn}
                aria-expanded={guardsExpanded} onClick={() => setGuardsExpanded(prev => !prev)}>
                {guardsExpanded ? t('收起') : t('全部 ({0})', PROMPT_GUARD_PRESETS.length)}
              </button>
            </div>
            <div className={styles.railGuardList}>
              {visibleGuards.map(guard => {
                const included = isGuardIncluded(prompt, guard)
                return (
                  <Tip key={guard.id} content={guard.text}><button type="button" disabled={!isAdmin} aria-pressed={included}
                    className={styles.railGuardItem} onClick={() => onToggleGuard(guard)}>
                    <span className={styles.railGuardCheck} aria-hidden="true">
                      {included ? <Check className="size-2.5" /> : <Plus className="size-2.5" />}
                    </span>
                    <span className="truncate">{guard.label}</span>
                  </button></Tip>
                )
              })}
            </div>
          </section>

          {mode === 'create' ? (
            <section className={styles.railSec} aria-label={t('编入团队')}>
              <div className={styles.railHead}>
                <span>{t('创建后编入小团队')} <span className="tabular-nums">{selectedSquadIds?.length ?? 0}</span></span>
              </div>
              {!allSquads?.length ? (
                <span className="text-[11.5px] text-muted">{t('暂无小团队可绑定')}</span>
              ) : (
                <div className={styles.attrCapsules}>
                  {allSquads.map(sq => {
                    const selected = Boolean(selectedSquadIds?.includes(sq.id))
                    return (
                      <button key={sq.id} type="button" className={styles.pillBtn} style={{ height: 24 }}
                        data-active={selected ? 'true' : undefined} aria-pressed={selected}
                        onClick={() => onToggleInitialSquad?.(sq.id)}>
                        <span className="font-mono font-semibold">{selected ? '✓ ' : '+ '}{sq.issuePrefix}</span>
                        <span>{sq.name}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          ) : (
            <section className={styles.attrCapsules} aria-label={t('归属')}>
              {botSquads.map(sq => (
                <button key={sq.id} type="button" className={styles.pillBtn} style={{ height: 24 }}
                  onClick={() => onNavigateSquad?.(sq.id)}>
                  <span className="font-mono font-semibold text-foreground">{sq.issuePrefix}</span>
                  <span>{sq.name}</span>
                </button>
              ))}
              {isAdmin && onOpenSquadsPopover ? (
                <button type="button" className={styles.pillBtn} style={{ height: 24 }}
                  aria-label={t('调整所属小团队')} onClick={e => onOpenSquadsPopover(e.currentTarget)}>
                  <Plus className="size-3" aria-hidden="true" /><span>{t('团队')}</span>
                </button>
              ) : null}
              {botWorkflows.map(wf => (
                <button key={wf.id} id={`bot-workflow-${wf.id}`} type="button" className={styles.pillBtn} style={{ height: 24 }}
                  onClick={event => onOpenWorkflow?.(wf.id, event.currentTarget.id)}>
                  <GitFork className="size-3 shrink-0 text-muted" aria-hidden="true" />
                  <span className="max-w-[140px] truncate text-foreground">{wf.name}</span>
                  <ArrowUpRight className="size-3 shrink-0 text-muted" aria-hidden="true" />
                </button>
              ))}
            </section>
          )}
        </>
      )}
    </ScrollArea>
  )
}
