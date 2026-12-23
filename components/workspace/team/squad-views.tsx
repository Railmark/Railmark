'use client'

import { ArrowUpRight, ChevronDown, ChevronLeft, GitFork, PanelRight, PanelTop, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { ListDetailSplit, type ListPane } from '../shared/list-detail-split'
import { SquadActorPopover } from './squad-actor-popover'
import { SquadRoster } from './squad-roster'
import { SquadStageView } from './squad-stage-view'
import { matchNodeBot, SquadWorkflowRail } from './squad-workflow-rail'
import styles from './squad-views.module.scss'

export interface SquadView {
  squad: TeamSquad
  humans: TeamActor[]
  bots: TeamActor[]
  workflow?: TeamWorkflow
}

export interface SquadActions {
  myActorId?: number
  isAdmin?: boolean
  workflows?: TeamWorkflow[]
  actors?: TeamActor[]
  onEdit?: (trigger: HTMLElement, squad: TeamSquad) => void
  onRemove?: (trigger: HTMLElement, squad: TeamSquad) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots?: (triggerId: string) => void
  onSwitchWorkflow?: (squad: TeamSquad, workflowId?: number) => void
  onAssignActor?: (squadId: number, botActorId: number) => void
}

type StageMode = 'top' | 'side'
const STAGE_MODE_KEY = 'railmark.squad-stage-mode.v1'

function summary(view: SquadView) {
  return t('{0} 位成员 · {1} 个 Bot', view.humans.length, view.bots.length)
}

function Management({ squad, onEdit, onRemove }: { squad: TeamSquad } & Pick<SquadActions, 'onEdit' | 'onRemove'>) {
  if (!onEdit || !onRemove) return null
  return (
    <div className={styles.actions}>
      <Button type="button" variant="ghost" size="xs" className="shrink-0 whitespace-nowrap rounded-full"
        onClick={event => onEdit(event.currentTarget, squad)} aria-label={t('编辑 {0}', squad.name)}>
        <Pencil aria-hidden className="size-3.5 shrink-0" />
        <span>{t('编辑')}</span>
      </Button>
      <Button type="button" variant="ghost" size="icon-xs" className="shrink-0 rounded-full text-muted hover:text-danger"
        title={t('删除 {0}', squad.name)} onClick={event => onRemove(event.currentTarget, squad)}>
        <Trash2 aria-hidden className="size-3.5 shrink-0" />
      </Button>
    </div>
  )
}

export function SquadDirectory({
  entries, selected, reading, onRead, onBack, actions, listPane, listHeader,
}: {
  entries: SquadView[]
  selected: SquadView
  reading: boolean
  onRead: (id: number) => void
  onBack: () => void
  actions: SquadActions
  listPane: ListPane
  listHeader: ReactNode
}) {
  const option = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const detailId = useId()
  const [stageMode, setStageMode] = useState<StageMode>('top')
  const [hoverNodeId, setHoverNodeId] = useState<string>()
  const [pinnedNodeId, setPinnedNodeId] = useState<string>()
  const [hoverBotId, setHoverBotId] = useState<number>()
  const [pinnedBotId, setPinnedBotId] = useState<number>()

  useEffect(() => {
    try {
      setStageMode(localStorage.getItem(STAGE_MODE_KEY) === 'side' ? 'side' : 'top')
    } catch { /* Default to top stage */ }
  }, [])

  useEffect(() => {
    setHoverNodeId(undefined); setPinnedNodeId(undefined); setHoverBotId(undefined); setPinnedBotId(undefined)
  }, [selected.squad.id])

  function changeStageMode(next: StageMode) {
    setStageMode(next)
    try { localStorage.setItem(STAGE_MODE_KEY, next) } catch { /* Session only */ }
  }

  const workflows = actions.workflows ?? []
  const allActors = actions.actors ?? []
  const workflowOptions = [
    { value: '__none__', label: t('未绑默认流') },
    ...workflows.map(wf => ({ value: String(wf.id), label: wf.name })),
  ]

  const activeNodeId = hoverNodeId ?? pinnedNodeId
  const activeNode = activeNodeId ? selected.workflow?.nodes.find(n => n.id === activeNodeId) : undefined
  const nodeLinkedBotId = activeNode ? matchNodeBot(activeNode, allActors.length ? allActors : selected.bots)?.id : undefined
  const activeBotId = hoverBotId ?? pinnedBotId ?? nodeLinkedBotId
  const highlightHumans = activeNode?.data.kind === 'review'

  function read(id: number) {
    onRead(id)
    requestAnimationFrame(() => { if (back.current?.offsetParent) detail.current?.focus() })
  }

  return (
    <ListDetailSplit pane={listPane} flush seamless className={styles.directory} mobileDetail={reading} listHeader={listHeader}
      list={
        <nav aria-label={t('小团队目录')} className="h-full overflow-y-auto">
          <div className={styles.dirSectionHead}>
            <span>{t('小团队编组')}</span>
            <span className="tabular-nums">{entries.length}</span>
          </div>
          <ul className={styles.directoryList}>
            {entries.map(view => {
              const current = selected.squad.id === view.squad.id
              return (
                <li key={view.squad.id}>
                  <button ref={current ? option : undefined} type="button" className={styles.directoryRow}
                    aria-current={current ? 'true' : undefined} aria-controls={detailId} onClick={() => read(view.squad.id)}>
                    <span className={styles.rowTop}>
                      <span className={styles.rowName} title={view.squad.name}>{view.squad.name}</span>
                      <span className={styles.prefix}>{view.squad.issuePrefix}</span>
                      <span className={styles.rowCount} title={summary(view)}>
                        {view.humans.length}:{view.bots.length}
                      </span>
                    </span>
                    <span className={styles.rowWf} title={view.workflow?.name ?? t('未绑定默认编排流')}>
                      <GitFork size={11} aria-hidden className="shrink-0" />
                      <span className="truncate">{view.workflow?.name ?? t('未绑默认流')}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      }
    >
      <article id={detailId} className={styles.detail} aria-labelledby={`${detailId}-title`}>
        <header className={styles.detailHeader}>
          <div className={styles.detailTitleGroup}>
            <Button ref={back} type="button" size="xs" variant="ghost" className={`${styles.narrowBack} shrink-0 whitespace-nowrap rounded-full`}
              onClick={() => { onBack(); requestAnimationFrame(() => option.current?.focus()) }}>
              <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
              <span>{t('返回小团队列表')}</span>
            </Button>
            <span className={styles.prefix}>{selected.squad.issuePrefix}</span>
            <h2 ref={detail} tabIndex={-1} id={`${detailId}-title`} className={styles.detailTitle} title={selected.squad.name}>
              {selected.squad.name}
            </h2>
            {selected.squad.description && (
              <span className={styles.detailDesc} title={selected.squad.description}>{selected.squad.description}</span>
            )}
          </div>
          <div className={styles.detailTools}>
            <div className={styles.modeSeg} role="group" aria-label={t('切换编排视图')}>
              <button type="button" aria-pressed={stageMode === 'side'} onClick={() => changeStageMode('side')}>
                <PanelRight size={12} aria-hidden /><span>{t('侧边联动')}</span>
              </button>
              <button type="button" aria-pressed={stageMode === 'top'} onClick={() => changeStageMode('top')}>
                <PanelTop size={12} aria-hidden /><span>{t('顶置舞台')}</span>
              </button>
            </div>
            {actions.isAdmin && actions.onSwitchWorkflow && workflows.length > 0 ? (
              <OptionSelect aria-label={t('切换默认流')} className={styles.wfSelect}
                options={workflowOptions}
                value={selected.squad.defaultWorkflowId ? String(selected.squad.defaultWorkflowId) : '__none__'}
                onChange={val => actions.onSwitchWorkflow?.(selected.squad, val === '__none__' ? undefined : Number(val))} />
            ) : selected.workflow ? (
              <span className={styles.wfReadOnly} title={selected.workflow.name}>
                <GitFork size={11} aria-hidden className="shrink-0" /><span className="truncate">{selected.workflow.name}</span>
              </span>
            ) : null}
            {actions.onEdit && <SquadActorPopover squad={selected.squad} />}
            <Management squad={selected.squad} {...actions} />
          </div>
        </header>

        <div className={styles.studioScroll}>
          <div className={stageMode === 'side' ? styles.studioInnerSide : styles.studioInnerTop}>
            {stageMode === 'top' ? (
              <>
                <SquadStageView
                  squad={selected.squad} workflow={selected.workflow} humans={selected.humans}
                  actors={allActors} isAdmin={Boolean(actions.isAdmin)}
                  activeNodeId={activeNodeId} activeBotId={activeBotId}
                  onHoverNode={setHoverNodeId}
                  onSelectNode={id => { setPinnedBotId(undefined); setPinnedNodeId(prev => prev === id ? undefined : id) }}
                  onOpenWorkflow={actions.onOpenWorkflow} onAssignActor={actions.onAssignActor}
                />
                <SquadRoster
                  key={selected.squad.id} squadId={selected.squad.id} issuePrefix={selected.squad.issuePrefix}
                  humans={selected.humans} bots={selected.bots} workflow={selected.workflow} actors={allActors}
                  myActorId={actions.myActorId} highlightedBotId={activeBotId} highlightHumans={highlightHumans}
                  onHoverBot={setHoverBotId}
                  onSelectBot={id => { setPinnedNodeId(undefined); setPinnedBotId(prev => prev === id ? undefined : id) }}
                  onOpenBots={actions.onOpenBots}
                />
              </>
            ) : (
              <div className={styles.sideLayout}>
                <SquadRoster
                  key={selected.squad.id} squadId={selected.squad.id} issuePrefix={selected.squad.issuePrefix}
                  humans={selected.humans} bots={selected.bots} workflow={selected.workflow} actors={allActors}
                  myActorId={actions.myActorId} highlightedBotId={activeBotId} highlightHumans={highlightHumans}
                  sideMode
                  onHoverBot={setHoverBotId}
                  onSelectBot={id => { setPinnedNodeId(undefined); setPinnedBotId(prev => prev === id ? undefined : id) }}
                  onOpenBots={actions.onOpenBots}
                />
                <SquadWorkflowRail
                  squad={selected.squad} workflow={selected.workflow} humans={selected.humans}
                  actors={allActors} isAdmin={Boolean(actions.isAdmin)}
                  activeNodeId={activeNodeId} activeBotId={activeBotId}
                  onHoverNode={setHoverNodeId}
                  onSelectNode={id => { setPinnedBotId(undefined); setPinnedNodeId(prev => prev === id ? undefined : id) }}
                  onOpenWorkflow={actions.onOpenWorkflow} onAssignActor={actions.onAssignActor}
                />
              </div>
            )}
          </div>
        </div>
      </article>
    </ListDetailSplit>
  )
}

export function SquadGroup({ view, open, onToggle, actions }: {
  view: SquadView, open: boolean, onToggle: () => void, actions: SquadActions
}) {
  const id = useId()
  return (
    <article className={styles.group}>
      <div className={styles.groupBar}>
        <button type="button" className={styles.groupToggle} aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <ChevronDown size={14} aria-hidden className={styles.chevron} />
          <strong className="shrink-0 text-[13px] font-semibold text-foreground">{view.squad.name}</strong>
          <span className={styles.prefix}>{view.squad.issuePrefix}</span>
          {view.squad.description && <span className={styles.groupDescription} title={view.squad.description}>{view.squad.description}</span>}
          <span className={styles.groupSummary}>{summary(view)}</span>
        </button>
        <div className={styles.groupTools}>
          {view.workflow && (
            <Button id={`squad-${view.squad.id}-workflow`} type="button" size="xs" variant="ghost" className={styles.wfPill}
              aria-label={view.workflow.name} onClick={event => actions.onOpenWorkflow(view.workflow!.id, event.currentTarget.id)}>
              <GitFork aria-hidden className="size-3 shrink-0" />
              <span>{view.workflow.name}</span>
              <ArrowUpRight aria-hidden className="size-3 shrink-0" />
            </Button>
          )}
          <Management squad={view.squad} {...actions} />
        </div>
      </div>
      <div id={id} hidden={!open} className={styles.groupBody}>
        {open && <SquadRoster squadId={view.squad.id} issuePrefix={view.squad.issuePrefix}
          humans={view.humans} bots={view.bots} workflow={view.workflow} actors={actions.actors}
          myActorId={actions.myActorId} onOpenBots={actions.onOpenBots} />}
      </div>
    </article>
  )
}
