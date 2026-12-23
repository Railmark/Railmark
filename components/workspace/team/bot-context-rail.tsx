'use client'

import { ArrowUpRight, Check, GitFork, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { findBuiltinSkill } from '@/lib/cloud/bot-skills-catalog'
import type { BotCustomSkill, BotRole, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  isGuardIncluded,
  PROMPT_GUARD_PRESETS,
  type PromptGuardPreset,
} from './bot-prompt-guards'
import { BotSkillPicker } from './bot-skill-picker'
import styles from './team-bots-studio.module.scss'

export function BotContextRail({
  mode = 'studio',
  isAdmin,
  botRole,
  prompt,
  builtinSkillIds,
  customSkills,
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
  const [showAllGuards, setShowAllGuards] = useState(false)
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
  const shownGuards = showAllGuards ? PROMPT_GUARD_PRESETS : PROMPT_GUARD_PRESETS.slice(0, 4)
  const activeGuardCount = shownGuards.filter(g => isGuardIncluded(prompt, g)).length

  return (
    <ScrollArea role="complementary"
      className={styles.contextRail}
      data-skills-open={skillsOpen || undefined}
      aria-label={skillsOpen ? t('挂载 Skills 与社区检索') : t('Bot 关联上下文')}
      viewportProps={{ className: styles.contextViewport, size: 6 }}
      onKeyDown={event => {
        if (skillsOpen && event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
          event.stopPropagation()
          onCloseSkills()
        }
      }}
    >
      {skillsOpen ? (
        <BotSkillPicker
          botRole={botRole} builtinSkillIds={builtinSkillIds} customSkills={customSkills}
          onToggleBuiltin={onToggleBuiltinSkill} onAddCustom={onAddCustomSkill} onRemoveCustom={onRemoveCustomSkill}
          searchRef={skillSearch}
          closeAction={
            <button ref={skillToggle} type="button" className={styles.iconPill} aria-label={t('收起')} title={t('收起')} onClick={onCloseSkills}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          }
        />
      ) : (
        <>
          <div className={styles.railSec}>
            <div className={styles.railHead}>
              <span>
                {mode === 'create' ? t('推荐挂载 Skills') : t('挂载 Skills')}{' '}
                <span className="tabular-nums">{totalSkills}</span>
              </span>
              {isAdmin ? (
                <button
                  ref={skillToggle}
                  type="button"
                  className={styles.pillBtn}
                  style={{ height: 22, padding: '0 9px' }}
                  onClick={onOpenSkills}
                >
                  <Plus className="size-3" aria-hidden="true" />
                  <span>{t('挂载 / 市场')}</span>
                </button>
              ) : null}
            </div>
            {totalSkills === 0 ? (
              <div className={styles.railCard}>
                <span className="text-[11.5px] text-muted">{t('未挂载额外 Skill，直接按执行规则运行')}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {mountedBuiltins.map(skill => (
                  <div key={skill.id} className={styles.railCard}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1 truncate text-xs font-medium text-foreground">
                        <Sparkles className="size-3 shrink-0 text-accent" aria-hidden="true" />
                        <span className="truncate">{skill.shortName}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted">{skill.repo}</span>
                    </div>
                    <span className="line-clamp-2 text-[11px] text-muted">{skill.summary}</span>
                  </div>
                ))}
                {customSkills.map(skill => (
                  <div key={skill.id} className={styles.railCard}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1 truncate text-xs font-medium text-foreground">
                        <Sparkles className="size-3 shrink-0 text-accent" aria-hidden="true" />
                        <span className="truncate">{skill.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted">
                        {skill.repo ?? (skill.source === 'markdown' ? 'SKILL.md' : t('自定义'))}
                      </span>
                    </div>
                    {skill.summary ? <span className="line-clamp-2 text-[11px] text-muted">{skill.summary}</span> : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={styles.railSec}>
            <div className={styles.railHead}>
              <span>{t('常用约束')} <span className="tabular-nums">{activeGuardCount}/{shownGuards.length}</span></span>
              {PROMPT_GUARD_PRESETS.length > 4 ? (
                <button
                  type="button"
                  className={styles.pillBtn}
                  style={{ height: 22, padding: '0 8px' }}
                  onClick={() => setShowAllGuards(prev => !prev)}
                >
                  {showAllGuards ? t('收起') : t('展开全部 ({0})', PROMPT_GUARD_PRESETS.length)}
                </button>
              ) : null}
            </div>
            <div className={styles.railGuardList}>
              {shownGuards.map(guard => {
                const included = isGuardIncluded(prompt, guard)
                return (
                  <button
                    key={guard.id}
                    type="button"
                    disabled={!isAdmin}
                    aria-pressed={included}
                    className={styles.railGuardItem}
                    onClick={() => onToggleGuard(guard)}
                  >
                    <span className={styles.railGuardCheck} aria-hidden="true">
                      {included ? <Check className="size-2.5" /> : <Plus className="size-2.5" />}
                    </span>
                    <span className="truncate">{guard.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {mode === 'create' ? (
            <div className={styles.railSec}>
              <div className={styles.railHead}>
                <span>{t('创建后编入小团队')} <span className="tabular-nums">{selectedSquadIds?.length ?? 0}</span></span>
              </div>
              {!allSquads?.length ? (
                <span className="text-[11.5px] text-muted">{t('暂无小团队可绑定')}</span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {allSquads.map(sq => {
                    const selected = Boolean(selectedSquadIds?.includes(sq.id))
                    return (
                      <button
                        key={sq.id}
                        type="button"
                        className={styles.pillBtn}
                        style={{ height: 24 }}
                        data-active={selected ? 'true' : undefined}
                        aria-pressed={selected}
                        onClick={() => onToggleInitialSquad?.(sq.id)}
                      >
                        <span className="font-mono font-semibold">{selected ? '✓ ' : '+ '}{sq.issuePrefix}</span>
                        <span>{sq.name}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className={styles.railSec}>
                <div className={styles.railHead}>
                  <span>{t('所属小团队')} <span className="tabular-nums">{botSquads.length}</span></span>
                  {isAdmin && onOpenSquadsPopover ? (
                    <button
                      type="button"
                      className={styles.pillBtn}
                      style={{ height: 22, padding: '0 8px' }}
                      onClick={e => onOpenSquadsPopover(e.currentTarget)}
                    >
                      {t('调整')}
                    </button>
                  ) : null}
                </div>
                {botSquads.length === 0 ? (
                  <span className="text-[11.5px] text-muted">{t('暂未归属任何小团队')}</span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {botSquads.map(sq => (
                      <button
                        key={sq.id}
                        type="button"
                        className={styles.pillBtn}
                        style={{ height: 24 }}
                        onClick={() => onNavigateSquad?.(sq.id)}
                      >
                        <span className="font-mono font-semibold text-foreground">{sq.issuePrefix}</span>
                        <span>{sq.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className={styles.railSec}>
                <div className={styles.railHead}>
                  <span>{t('引用编排流')} <span className="tabular-nums">{botWorkflows.length}</span></span>
                </div>
                {botWorkflows.length === 0 ? (
                  <div className={styles.railCard}>
                    <span className="text-[11.5px] text-muted">{t('尚未被任何编排流节点引用')}</span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {botWorkflows.map(wf => (
                      <button
                        key={wf.id}
                        id={`bot-workflow-${wf.id}`}
                        type="button"
                        className={styles.workflowRow}
                        onClick={event => onOpenWorkflow?.(wf.id, event.currentTarget.id)}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
                          <GitFork className="size-3 shrink-0 text-muted" aria-hidden="true" />
                          <span className="truncate">{wf.name}</span>
                        </span>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </ScrollArea>
  )
}
