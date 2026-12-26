'use client'

import { Avatar } from '@heroui/react/avatar'
import { ArrowUpRight, GitFork, Pencil, Plus, Trash2 } from 'lucide-react'
import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { BotCharacterAvatar } from './bot-character-avatar'
import { actorInitials } from './squad-actor-picker'
import { SquadActorPopover } from './squad-actor-popover'
import { workflowCoverage } from './squad-workflow-rail'
import type { SquadActions, SquadView } from './squad-views'
import type { ActorWorkload } from './workload-utils'
import styles from './team-island.module.scss'

export function SquadIslandInspector({
  selected,
  workloads,
  actions,
}: {
  selected: SquadView
  workloads: Map<number, ActorWorkload>
  actions: SquadActions
}) {
  const allActors = actions.actors ?? []
  const workflows = actions.workflows ?? []
  const selectedCoverage = selected.workflow
    ? workflowCoverage(selected.workflow, selected.squad, allActors.length ? allActors : selected.bots)
    : undefined

  const workflowOptions = [
    { value: '__none__', label: t('未绑默认流') },
    ...workflows.map(wf => ({ value: String(wf.id), label: wf.name })),
  ]

  return (
    <FloatingInspectorTray
      ariaLabel={t('小团队检视')}
      flush
      header={
        <div className={styles.inspectorHead}>
          <div className={styles.inspectorTitleGroup}>
            <span className={styles.prefixPill}>{selected.squad.issuePrefix}</span>
            <h2 className={styles.inspectorTitle}>{selected.squad.name}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions.onEdit && (
              <Button type="button" size="icon-xs" variant="ghost" className="rounded-full"
                aria-label={t('编辑 {0}', selected.squad.name)} onClick={e => actions.onEdit?.(e.currentTarget, selected.squad)}>
                <Pencil className="size-3.5" aria-hidden />
              </Button>
            )}
            {actions.onRemove && (
              <Button type="button" size="icon-xs" variant="ghost" className="rounded-full text-muted hover:text-danger"
                aria-label={t('删除 {0}', selected.squad.name)} onClick={e => actions.onRemove?.(e.currentTarget, selected.squad)}>
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className={styles.inspectorSection}>
        <div className={styles.sectionLabel}>
          <span>{t('编入与分工')}</span>
          {actions.onEdit && <SquadActorPopover squad={selected.squad} />}
        </div>
        <p className="text-xs leading-relaxed text-muted">{selected.squad.description || t('未填写职责说明')}</p>
      </div>

      <div className={styles.inspectorSection}>
        <div className={styles.sectionLabel}>
          <span className="inline-flex items-center gap-1"><GitFork className="size-3" aria-hidden />{t('默认编排流')}</span>
          {selected.workflow && (
            <Button id={`squad-island-${selected.squad.id}-wf`} type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs"
              onClick={e => actions.onOpenWorkflow(selected.workflow!.id, e.currentTarget.id)}>
              <span>{t('编排画布')}</span>
              <ArrowUpRight className="size-3" aria-hidden />
            </Button>
          )}
        </div>
        {actions.isAdmin && actions.onSwitchWorkflow && workflows.length > 0 ? (
          <OptionSelect aria-label={t('切换默认流')} className={styles.filterPill} options={workflowOptions}
            value={selected.squad.defaultWorkflowId ? String(selected.squad.defaultWorkflowId) : '__none__'}
            onChange={val => actions.onSwitchWorkflow?.(selected.squad, val === '__none__' ? undefined : Number(val))} />
        ) : (
          <span className="text-xs text-foreground">{selected.workflow?.name ?? t('未绑默认流')}</span>
        )}
        {selectedCoverage ? (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className={styles.statusPill} data-tone={selectedCoverage.missingBotIds.length === 0 ? 'ok' : 'warn'}>
              {selectedCoverage.missingBotIds.length === 0
                ? t('节点 Bot 已就绪 ({0}/{1})', selectedCoverage.coveredCount, selectedCoverage.requiredBotIds.length)
                : t('缺 {0} 台节点 Bot', selectedCoverage.missingBotIds.length)}
            </span>
            {selectedCoverage.missingBotIds.length > 0 && actions.isAdmin && actions.onAssignActor && (
              <Button type="button" size="xs" variant="outline" className="h-6 rounded-full px-2 text-[11px]"
                onClick={() => selectedCoverage.missingBotIds.forEach(botId => actions.onAssignActor?.(selected.squad.id, botId))}>
                <Plus className="size-3" aria-hidden />{t('一键补入')}
              </Button>
            )}
          </div>
        ) : null}
      </div>

      <div className={styles.inspectorSection}>
        <div className={styles.sectionLabel}>
          <span>{t('协同 Bot 编队')}</span>
          <span className="tabular-nums">{selected.bots.length}</span>
        </div>
        {!selected.bots.length ? <p className={styles.emptyCell}>{t('暂未编入 Bot')}</p> : selected.bots.length >= 4 ? (
          <div className={styles.botCompactGrid}>
            {selected.bots.map(bot => (
              <div key={bot.id} className={styles.botCompactCard} title={`${bot.displayName} · ${bot.enabled ? t('已启用') : t('已停用')}`}>
                <BotCharacterAvatar avatar={bot.botConfig?.avatar}
                  seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                  size={20} disabled={!bot.enabled} />
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{bot.displayName}</span>
                <span className={styles.botStatusDot} data-enabled={bot.enabled ? 'true' : undefined} aria-hidden="true" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1.5">
            {selected.bots.map(bot => (
              <div key={bot.id} className={styles.memberLoadRow}>
                <div className="flex min-w-0 items-center gap-2">
                  <BotCharacterAvatar avatar={bot.botConfig?.avatar}
                    seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                    size={22} disabled={!bot.enabled} />
                  <span className="truncate text-xs font-medium text-foreground">{bot.displayName}</span>
                </div>
                <span className={styles.statusPill} data-tone={bot.enabled ? 'ok' : 'off'}>
                  {bot.enabled ? t('已启用') : t('已停用')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={styles.inspectorSection}>
        <div className={styles.sectionLabel}>
          <span>{t('成员负荷')}</span>
          <span className="tabular-nums">{selected.humans.length}</span>
        </div>
        {!selected.humans.length ? <p className={styles.emptyCell}>{t('暂未编入成员')}</p> : (
          <div className="space-y-1.5">
            {selected.humans.map((member: TeamActor) => {
              const wl = workloads.get(member.id)
              const load = wl?.percent ?? 0
              return (
                <div key={member.id} className={styles.memberLoadRow}>
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-6 shrink-0">
                      <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                    </Avatar>
                    <span className="truncate text-xs font-medium text-foreground">{member.displayName}</span>
                  </div>
                  <div className={styles.loadCell} title={wl?.breakdown || undefined}>
                    <span className={styles.loadTrack} aria-hidden>
                      <span className={styles.loadFill} data-over={load > 100 || undefined} data-zero={load === 0 || undefined}
                        style={{ width: `${Math.min(100, load)}%` }} />
                    </span>
                    <span className={styles.loadNum} data-over={load > 100 || undefined}>{load}%</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </FloatingInspectorTray>
  )
}
