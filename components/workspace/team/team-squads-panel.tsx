'use client'

import { Component, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { SaveSquadInput, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { OptionSelect } from '@/components/ui/option-select'
import board from '../dashboard/dashboard.module.scss'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { useListPane } from '../shared/list-detail-split'
import { RemoveSquadDialog } from './remove-squad-dialog'
import { findCurrentUserActor } from './squad-actor-picker'
import { SquadEditorDialog } from './squad-editor-dialog'
import { SquadDirectory, SquadGroup, type SquadView } from './squad-views'
import layout from './squad-views.module.scss'
import organization from './team-organization.module.scss'
import { TeamPageHeader } from './team-page-header'

type SquadLayout = 'directory' | 'groups'
const layoutKey = 'railmark.squad-layout.v1'
const layoutOptions = [
  { value: 'directory', get label() { return t('团队目录') } },
  { value: 'groups', get label() { return t('分组折叠') } },
]

function matches(view: SquadView, query: string) {
  const { squad, humans, bots } = view
  return !query || [squad.name, squad.issuePrefix, squad.description,
    ...humans.map(actor => actor.displayName), ...bots.map(actor => actor.displayName)]
    .some(text => text.toLocaleLowerCase().includes(query))
}

export function TeamSquadsPage({ embedded, active = true, initialSquadId, onOpenWorkflow, onOpenBots }: {
  embedded?: boolean
  active?: boolean
  initialSquadId?: number
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots?: (triggerId: string) => void
}) {
  const hasHeader = useHasWorkspaceHeader() && !!embedded
  const { user, teams, activeTeamId, squads, actors, workflows, saveSquad, removeSquad, toggleSquadActor, initialized, busy, error } = useTeamStore()
  const isAdmin = isTeamAdminRole(teams.find(team => team.id === activeTeamId)?.role)
  const myActor = findCurrentUserActor(actors, user?.id)
  const visibleSquads = isAdmin ? squads : squads.filter(squad => myActor && squad.actorIds.includes(myActor.id))
  const actorById = new Map(actors.map(actor => [actor.id, actor]))
  function describe(squad: TeamSquad): SquadView {
    const assigned = squad.actorIds.flatMap(id => {
      const actor = actorById.get(id)
      return actor ? [actor] : []
    })
    return {
      squad,
      humans: assigned.filter(actor => actor.kind === 'human' && actor.enabled),
      bots: assigned.filter(actor => actor.kind === 'bot'),
      workflow: workflows.find(workflow => workflow.id === squad.defaultWorkflowId),
    }
  }
  const entries = visibleSquads.map(describe)

  const [currentLayout, setLayout] = useState<SquadLayout>('directory')
  const [query, setQuery] = useState('')
  const [reading, setReading] = useState(!!initialSquadId)
  const [selectedId, setSelectedId] = useState(initialSquadId)
  const [expandedIds, setExpandedIds] = useState<Set<number>>()
  const [closedMatches, setClosedMatches] = useState<Set<number>>(new Set())
  const [editing, setEditing] = useState<{ open: boolean, squad?: TeamSquad }>({ open: false })
  const [removing, setRemoving] = useState<SquadView>()
  const editorTrigger = useRef<HTMLElement>(null)
  const removeTrigger = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      setLayout(localStorage.getItem(layoutKey) === 'groups' ? 'groups' : 'directory')
    } catch { /* Default layout also works without storage. */ }
  }, [])

  const keyword = query.trim().toLocaleLowerCase()
  const filtered = entries.filter(entry => matches(entry, keyword))
  const selected = filtered.find(entry => entry.squad.id === selectedId) ?? filtered[0]
  const listPane = useListPane('squads', !!selected)
  const selectedSquadId = entries.find(entry => entry.squad.id === selectedId)?.squad.id ?? entries[0]?.squad.id
  const expanded = expandedIds ?? new Set(selectedSquadId === undefined ? [] : [selectedSquadId])
  const loading = busy || (!initialized && !error)

  function openEditor(trigger: HTMLElement, squad?: TeamSquad) {
    editorTrigger.current = trigger
    setEditing({ open: true, squad })
  }

  function restoreFocus(trigger: HTMLElement | null) {
    requestAnimationFrame(() => {
      const target = trigger?.isConnected && trigger.getClientRects().length ? trigger : search.current
      target?.focus({ preventScroll: true })
    })
  }

  function updateSearch(value: string) {
    setQuery(value)
    setReading(false)
    setClosedMatches(new Set())
  }

  function changeLayout(value: string) {
    const next = value === 'groups' ? 'groups' : 'directory'
    if (next === currentLayout) return
    if (next === 'groups' && selected) {
      const id = selected.squad.id
      if (keyword) setClosedMatches(previous => new Set([...previous].filter(item => item !== id)))
      else setExpandedIds(new Set([...expanded, id]))
    }
    if (next === 'directory') setReading(false)
    setLayout(next)
    try { localStorage.setItem(layoutKey, next) } catch { /* Keep for this session. */ }
  }

  function toggleGroup(id: number) {
    if (keyword) {
      const next = new Set(closedMatches)
      if (!next.delete(id)) next.add(id)
      else setSelectedId(id)
      setClosedMatches(next)
      return
    }
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else {
      next.add(id)
      setSelectedId(id)
    }
    setExpandedIds(next)
  }

  async function save(input: SaveSquadInput) {
    const id = await saveSquad(input)
    setSelectedId(id)
    const saved = useTeamStore.getState().squads.find(squad => squad.id === id)
    if (keyword && saved && !matches(describe(saved), keyword)) updateSearch('')
    setExpandedIds(new Set([...expanded, id]))
    return id
  }

  const actions = {
    myActorId: myActor?.id, isAdmin, workflows, actors, onOpenWorkflow, onOpenBots,
    onEdit: isAdmin ? openEditor : undefined,
    onRemove: isAdmin ? (trigger: HTMLElement, squad: TeamSquad) => {
      removeTrigger.current = trigger
      setRemoving(entries.find(entry => entry.squad.id === squad.id))
    } : undefined,
    onSwitchWorkflow: isAdmin ? (squad: TeamSquad, defaultWorkflowId?: number) => {
      void saveSquad({
        id: squad.id, teamId: activeTeamId, name: squad.name,
        issuePrefix: squad.issuePrefix, description: squad.description,
        defaultWorkflowId, actorIds: squad.actorIds,
      })
    } : undefined,
    onAssignActor: isAdmin ? (squadId: number, botActorId: number) => {
      void toggleSquadActor(squadId, botActorId, true)
    } : undefined,
  }

  const createBtn = isAdmin ? (
    <Button type="button" size="xs" className="shrink-0 whitespace-nowrap rounded-full" disabled={loading}
      onClick={event => openEditor(event.currentTarget)}>
      <Plus aria-hidden className="size-3.5 shrink-0" />
      <span>{t('新建小团队')}</span>
    </Button>
  ) : null

  const compositeBar = (
    <div className={layout.dirComposite}>
      <Search size={13.5} aria-hidden className="shrink-0" />
      <input ref={search} type="search" aria-label={t('搜索小团队')} placeholder={t('搜索小团队…')}
        value={query} onChange={event => updateSearch(event.currentTarget.value)} />
      {query && (
        <button type="button" className={layout.clearBtn} aria-label={t('清空小团队搜索')} onClick={() => {
          updateSearch('')
          requestAnimationFrame(() => search.current?.focus())
        }}>
          <X size={13} aria-hidden />
        </button>
      )}
      <span className={layout.compositeSep} aria-hidden />
      <OptionSelect aria-label={t('小团队布局')} className={layout.layoutSelect}
        options={layoutOptions} value={currentLayout} onChange={changeLayout} />
    </div>
  )

  const showTopComposite = !selected || currentLayout === 'groups'

  return (
    <div className={cn(embedded ? organization.embedded : cn(board.workspace, '@container'), layout.squadTheme)}>
      {!embedded && <TeamPageHeader headingId="team-squads-title" title={t('小团队')} meta={isAdmin
        ? t('{0} 个小团队 · {1} 位成员 · {2} 个 Bot', squads.length,
          actors.filter(actor => actor.kind === 'human' && actor.enabled).length, actors.filter(actor => actor.kind === 'bot').length)
        : t('已加入 {0} 个小团队', entries.length)} />}
      {hasHeader && <WorkspaceHeaderSlot active={active} actions={createBtn} />}
      {!hasHeader && !showTopComposite && createBtn && (
        <div className={organization.toolbar}>{createBtn}</div>
      )}
      <section className={cn(hasHeader ? organization.embeddedFullBody : organization.body, embedded && layout.fullPage)} aria-label={t('小团队')}>
        {showTopComposite && (
          <div className={layout.groupsTopBar}>
            {compositeBar}
            {!hasHeader && createBtn}
          </div>
        )}
        {loading ? <p role="status" className="p-4 text-muted">{t('正在读取小团队…')}</p>
          : !initialized && error ? (!embedded && <ErrorLine message={error} />)
            : !selected ? (
              <div className="p-6">
                <EmptyPanel variant="inline" surface="outline" icon={<Component className="size-4" />}
                  title={entries.length ? t('没有匹配的小团队') : isAdmin ? t('还没有小团队编组') : t('暂未加入任何小团队')}
                  body={entries.length ? t('可按团队名称、前缀、成员或 Bot 搜索。')
                    : isAdmin ? t('把需要协同的成员与 Bot 机器编入同一小团队，即可共享默认编排流。')
                      : t('请联系空间管理员将你编入对应小团队，编入后即可在此查看同组协作者、Bot 与默认编排流。')}
                  action={entries.length ? <Button type="button" size="xs" variant="outline" onClick={() => {
                    updateSearch('')
                    requestAnimationFrame(() => search.current?.focus())
                  }}>{t('清空搜索')}</Button> : isAdmin ? <Button type="button" size="xs" variant="outline"
                    onClick={event => openEditor(event.currentTarget)}><Plus aria-hidden />{t('新建第一个小团队')}</Button> : undefined} />
              </div>
            ) : currentLayout === 'directory' ? (
              <SquadDirectory entries={filtered} selected={selected} reading={reading} listPane={listPane}
                listHeader={compositeBar}
                onRead={id => { setSelectedId(id); setReading(true) }} onBack={() => setReading(false)} actions={actions} />
            ) : (
              <div className={layout.groupsScroll}>
                <div className={layout.groups} aria-label={t('分组折叠')}>
                  {filtered.map(view => <SquadGroup key={view.squad.id} view={view}
                    open={keyword ? !closedMatches.has(view.squad.id) : expanded.has(view.squad.id)}
                    onToggle={() => toggleGroup(view.squad.id)} actions={actions} />)}
                </div>
              </div>
            )}
      </section>
      {isAdmin && <>
        <SquadEditorDialog open={editing.open} squad={editing.squad} onSave={save}
          restoreFocus={() => restoreFocus(editorTrigger.current)} onClose={() => setEditing({ open: false })} />
        <RemoveSquadDialog squad={removing?.squad} humans={removing?.humans ?? []} bots={removing?.bots ?? []}
          onConfirm={async id => {
            await removeSquad(id)
            removeTrigger.current = null
          }} restoreFocus={() => restoreFocus(removeTrigger.current)} onClose={() => setRemoving(undefined)} />
      </>}
    </div>
  )
}
