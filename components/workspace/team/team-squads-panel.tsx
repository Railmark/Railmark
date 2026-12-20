'use client'

import { t } from '../../../lib/i18n'
import { Component, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamSquad } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { EmptyPanel } from '../shared/empty-panel'
import { RemoveSquadDialog } from './remove-squad-dialog'
import { findCurrentUserActor } from './squad-actor-picker'
import { SquadCard } from './squad-card'
import { SquadEditorDialog } from './squad-editor-dialog'
import { TeamPageHeader } from './team-page-header'

export function TeamSquadsPage({ onOpenWorkflow }: { onOpenWorkflow: () => void }) {
  const { user, teams, activeTeamId, squads, actors, workflows, saveSquad, removeSquad } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const humans = actors.filter(a => a.kind === 'human' && a.enabled)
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
    ? t('{0} 个小团队 · {1} 位成员 · {2} 个 Bot', squads.length, humans.length, bots.length)
    : t('已加入 {0} 个小团队', visibleSquads.length)

  return (
    <section aria-labelledby="team-squads-title" className="@container rm-enter space-y-3.5">
      <TeamPageHeader
        headingId="team-squads-title"
        title={t('小团队')}
        meta={headerMeta}
        actions={isAdmin ? (
          <Button type="button" size="sm" onClick={event => openEditor(event.currentTarget)}>
            <Plus aria-hidden="true" />{t('新建小团队')}
          </Button>
        ) : undefined}
      />

      <ErrorLine message={error} />

      {!visibleSquads.length ? (
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<Component className="size-4" />}
          title={isAdmin ? t('还没有小团队编组') : t('暂未加入任何小团队')}
          body={isAdmin
            ? t('把需要协同的成员与 Bot 机器编入同一小团队，即可共享默认编排流。')
            : t('请联系空间管理员将你编入对应小团队，编入后即可在此查看同组协作者、Bot 与默认编排流。')}
          action={isAdmin ? (
            <Button type="button" size="sm" variant="outline" onClick={event => openEditor(event.currentTarget)}>
              <Plus aria-hidden="true" />{t('新建第一个小团队')}
            </Button>
          ) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 content-start gap-3.5 @min-[42rem]:grid-cols-[repeat(auto-fill,minmax(24rem,1fr))]">
          {visibleSquads.map((squad, index) => {
            const memberSet = new Set(squad.actorIds)
            const squadHumans = humans.filter(h => memberSet.has(h.id))
            const squadBots = bots.filter(b => memberSet.has(b.id))
            const workflow = workflows.find(w => w.id === squad.defaultWorkflowId)
            return (
              <SquadCard
                key={squad.id}
                squad={squad}
                index={index}
                squadHumans={squadHumans}
                squadBots={squadBots}
                workflow={workflow}
                myActorId={myActor?.id}
                isAdmin={isAdmin}
                removing={removingId === squad.id}
                onEdit={openEditor}
                onRemove={openRemoveDialog}
                onOpenWorkflow={onOpenWorkflow}
              />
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
