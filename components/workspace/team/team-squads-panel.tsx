'use client'

import { Avatar } from '@heroui/react/avatar'
import { AvatarGroup } from '@heroui/react/avatar-group'
import { Chip } from '@heroui/react/chip'
import { ArrowRight, Bot, Component, GitFork, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamSquad } from '../../../lib/cloud/types'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { ErrorLine } from '../../ui/form-parts'
import { Separator } from '../../ui/separator'
import { EmptyPanel } from '../shared/empty-panel'
import { BotEngineIcon } from './bot-engine-avatar'
import { RemoveSquadDialog } from './remove-squad-dialog'
import { actorInitials, findCurrentUserActor } from './squad-actor-picker'
import { SquadActorPopover } from './squad-actor-popover'
import { SquadEditorDialog } from './squad-editor-dialog'
import { TeamPageHeader } from './team-page-header'
import styles from './team-squads.module.scss'

export function TeamSquadsPage({ onOpenWorkflow }: { onOpenWorkflow: () => void }) {
  const { user, teams, activeTeamId, squads, actors, workflows, saveSquad, removeSquad } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const humans = actors.filter(a => a.kind === 'human')
  const bots = actors.filter(a => a.kind === 'bot')
  const myActor = findCurrentUserActor(actors, user?.id)
  const visibleSquads = isAdmin
    ? squads
    : (myActor ? squads.filter(s => s.actorIds.includes(myActor.id)) : [])

  const [editing, setEditing] = useState<{ open: boolean, squad?: TeamSquad }>({ open: false })
  const [removingId, setRemovingId] = useState<number>()
  const [removingTarget, setRemovingTarget] = useState<TeamSquad>()
  const [error, setError] = useState('')
  const triggerRef = useRef<HTMLElement | null>(null)
  const removeTriggerRef = useRef<HTMLElement | null>(null)

  function openEditor(trigger: HTMLElement | null, squad?: TeamSquad): void {
    triggerRef.current = trigger
    setEditing({ open: true, squad })
  }

  function restoreFocus(): void {
    if (triggerRef.current?.isConnected) {
      triggerRef.current.focus({ preventScroll: true })
    } else {
      document.getElementById('team-squads-title')?.focus({ preventScroll: true })
    }
  }

  function openRemoveDialog(trigger: HTMLElement | null, targetSquad: TeamSquad): void {
    removeTriggerRef.current = trigger
    setRemovingTarget(targetSquad)
  }

  function restoreRemoveFocus(): void {
    if (removeTriggerRef.current?.isConnected) {
      removeTriggerRef.current.focus({ preventScroll: true })
    } else {
      document.getElementById('team-squads-title')?.focus({ preventScroll: true })
    }
  }

  async function handleRemoveSquad(id: number): Promise<void> {
    if (removingId !== undefined) return
    setRemovingId(id)
    setError('')
    try {
      await removeSquad(id)
    } catch (problem) {
      setError(readableError(problem))
      throw problem
    } finally {
      setRemovingId(undefined)
    }
  }

  const headerMeta = isAdmin
    ? `${squads.length} 个小团队 · ${humans.length} 位成员 · ${bots.length} 个 Bot`
    : `已加入 ${visibleSquads.length} 个小团队`

  return (
    <section aria-labelledby="team-squads-title" className="@container rm-enter space-y-5">
      <TeamPageHeader
        headingId="team-squads-title"
        title="小团队"
        meta={headerMeta}
        actions={isAdmin ? (
          <Button type="button" size="sm" onClick={event => openEditor(event.currentTarget)}>
            <Plus aria-hidden="true" />新建小团队
          </Button>
        ) : undefined}
      />

      <ErrorLine message={error} />

      {!visibleSquads.length ? (
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<Component className="size-4" />}
          title={isAdmin ? '还没有小团队编组' : '暂未加入任何小团队'}
          body={isAdmin
            ? '把需要协同的人类成员与 Bot 机器自由组合到一个小团队，即可共享默认编排流。'
            : '请联系空间管理员将你编入对应小团队，编入后即可在此查看同组协作者、Bot 与默认编排流。'}
          action={isAdmin ? (
            <Button type="button" size="sm" onClick={event => openEditor(event.currentTarget)}>
              <Plus aria-hidden="true" />新建第一个小团队
            </Button>
          ) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 content-start gap-3.5 @min-[42rem]:grid-cols-2">
          {visibleSquads.map((squad, index) => {
            const memberSet = new Set(squad.actorIds)
            const squadHumans = humans.filter(h => memberSet.has(h.id))
            const squadBots = bots.filter(b => memberSet.has(b.id))
            const workflow = workflows.find(w => w.id === squad.defaultWorkflowId)
            const removing = removingId === squad.id

            return (
              <Card
                key={squad.id}
                variant="default"
                style={{ '--rm-stagger': `${Math.min(index * 45, 180)}ms` } as CSSProperties}
                className={cn(styles.squadCard, 'min-w-0 justify-between gap-3.5 overflow-hidden border p-4')}
              >
                <div className="min-w-0 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <Chip size="sm" variant="secondary">
                          <Chip.Label className="font-mono font-medium">{squad.issuePrefix}</Chip.Label>
                        </Chip>
                        <h2 className="truncate text-sm font-semibold">{squad.name}</h2>
                      </div>
                      {squad.description && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted">{squad.description}</p>
                      )}
                    </div>
                    {isAdmin && (
                      <div className={styles.cardActions} data-busy={removing ? 'true' : undefined}>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          aria-label={`编辑 ${squad.name}`}
                          className="h-7 px-2 text-xs"
                          onClick={event => openEditor(event.currentTarget, squad)}
                        >
                          <Pencil aria-hidden="true" className="size-3" />编辑
                        </Button>
                        <Separator orientation="vertical" isDecorative className="mx-0.5 h-3.5" />
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          title={`删除 ${squad.name}`}
                          aria-label={`删除 ${squad.name}`}
                          disabled={removing}
                          className="size-7 text-foreground/70 hover:bg-danger/10 hover:text-danger"
                          onClick={event => openRemoveDialog(event.currentTarget, squad)}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className={cn(styles.rosterSurface, 'space-y-2.5')}>
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                        <Users aria-hidden="true" className="size-3.5" />
                        成员 <span className="tabular-nums">({squadHumans.length})</span>
                      </span>
                      {squadHumans.length > 0 ? (
                        <div className="flex min-w-0 items-center gap-2">
                          <AvatarGroup size="sm" max={5}>
                            {squadHumans.map(member => (
                              <Avatar key={member.id} size="sm" variant="soft" color={member.userId ? 'accent' : 'default'}>
                                <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                              </Avatar>
                            ))}
                          </AvatarGroup>
                          <span className="min-w-0 truncate text-xs text-foreground/85">
                            {squadHumans.map(member => {
                              const isSelf = myActor?.id === member.id && !member.displayName.startsWith('我')
                              return isSelf ? `${member.displayName}（我）` : member.displayName
                            }).join('、')}
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs text-muted">暂未编入成员</p>
                      )}
                    </div>

                    <Separator />

                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                        <Bot aria-hidden="true" className="size-3.5" />
                        Bot <span className="tabular-nums">({squadBots.length})</span>
                      </span>
                      {squadBots.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {squadBots.map(bot => {
                            const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : undefined
                            const tooltip = [engineLabel, !bot.enabled ? '已停用' : undefined].filter(Boolean).join(' · ')
                            return (
                              <Chip
                                key={bot.id}
                                size="sm"
                                variant="secondary"
                                title={tooltip || undefined}
                                className={cn(!bot.enabled && 'opacity-65')}
                              >
                                <BotEngineIcon engine={bot.botEngine} className="size-3.5 shrink-0" />
                                <Chip.Label>
                                  {bot.displayName}
                                  {!bot.enabled ? ' · 已停用' : ''}
                                </Chip.Label>
                              </Chip>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-muted">暂未编入 Bot</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="min-w-0 space-y-2.5">
                  <Separator />
                  <div className="flex flex-col items-start gap-1.5 @min-[26rem]:flex-row @min-[26rem]:items-center @min-[26rem]:justify-between">
                    {workflow ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className={cn(styles.workflowTrigger, '-ms-1 min-w-0 max-w-full justify-start overflow-hidden ps-2 pe-2.5 text-muted hover:text-foreground @min-[26rem]:flex-1')}
                        onClick={onOpenWorkflow}
                      >
                        <GitFork aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">{workflow.name}</span>
                        <ArrowRight aria-hidden="true" className={cn(styles.workflowArrow, 'size-3 shrink-0 opacity-70')} />
                      </Button>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-xs text-muted">未绑定默认编排流</span>
                    )}
                    {isAdmin && (
                      <div className="shrink-0 @min-[26rem]:ms-auto">
                        <SquadActorPopover squad={squad} />
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {isAdmin && (
        <SquadEditorDialog
          open={editing.open}
          squad={editing.squad}
          onSave={saveSquad}
          restoreFocus={restoreFocus}
          onClose={() => setEditing({ open: false })}
        />
      )}

      {isAdmin && (
        <RemoveSquadDialog
          squad={removingTarget}
          humans={removingTarget ? humans.filter(h => removingTarget.actorIds.includes(h.id)) : []}
          bots={removingTarget ? bots.filter(b => removingTarget.actorIds.includes(b.id)) : []}
          onConfirm={handleRemoveSquad}
          restoreFocus={restoreRemoveFocus}
          onClose={() => setRemovingTarget(undefined)}
        />
      )}
    </section>
  )
}
