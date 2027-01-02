'use client'

import { ChevronLeft, GitFork, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ListDetailSplit, SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { SquadActorPopover } from './squad-actor-popover'
import { SquadRoster } from './squad-roster'
import { matchNodeBot, SquadWorkflowRail, workflowCoverage } from './squad-workflow-rail'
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
  onOpenBots?: (triggerId: string, botId?: number) => void
  onOpenMember?: (memberId: number) => void
  onSwitchWorkflow?: (squad: TeamSquad, workflowId?: number) => void
  onAssignActor?: (squadId: number, botActorId: number) => void
}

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
  entries, selected, empty, reading, onRead, onBack, actions, listPane, searchBar,
}: {
  entries: SquadView[]
  empty: ReactNode
  selected?: SquadView
  reading: boolean
  onRead: (id: number) => void
  onBack: () => void
  actions: SquadActions
  listPane: ListPane
  searchBar: ReactNode
}) {
  const option = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const detailId = useId()
  const [hoverNodeId, setHoverNodeId] = useState<string>()
  const [pinnedNodeId, setPinnedNodeId] = useState<string>()
  const [hoverBotId, setHoverBotId] = useState<number>()
  const [pinnedBotId, setPinnedBotId] = useState<number>()

  useEffect(() => {
    setHoverNodeId(undefined); setPinnedNodeId(undefined); setHoverBotId(undefined); setPinnedBotId(undefined)
  }, [selected?.squad.id])

  const workflows = actions.workflows ?? []
  const allActors = actions.actors ?? []
  const activeNodeId = hoverNodeId ?? pinnedNodeId
  const activeNode = activeNodeId ? selected?.workflow?.nodes.find(n => n.id === activeNodeId) : undefined
  const nodeLinkedBotId = activeNode ? matchNodeBot(activeNode, allActors.length ? allActors : selected?.bots ?? [])?.id : undefined
  const activeBotId = hoverBotId ?? pinnedBotId ?? nodeLinkedBotId
  const highlightHumans = activeNode?.data.kind === 'review'

  function read(id: number) {
    onRead(id)
    requestAnimationFrame(() => { if (back.current?.offsetParent) detail.current?.focus() })
  }

  return (
    <ListDetailSplit pane={listPane} flush seamless className={styles.directory} mobileDetail={reading && !!selected}
      list={
        <nav aria-label={t('小团队目录')} className={styles.listPane}>
          <div className={styles.listPaneHead}>
            {searchBar}
            {!listPane.collapsed ? <SeamlessPaneToggle pane={listPane} /> : null}
          </div>
          <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
            <div className={styles.dirSectionHead}>
              <span>{t('小团队编组')}</span>
              <span className="tabular-nums">{entries.length}</span>
            </div>
            {empty}
            <ul className={styles.directoryList}>
              {entries.map(view => {
                const current = selected?.squad.id === view.squad.id
                const missing = view.workflow ? workflowCoverage(view.workflow, view.squad, allActors).missingBotIds.length : 0
                return (
                  <li key={view.squad.id}>
                    <button ref={current ? option : undefined} type="button" className={styles.directoryRow}
                      aria-current={current ? 'true' : undefined} aria-controls={detailId} onClick={() => read(view.squad.id)}>
                      <span className={styles.rowTop}>
                        <span className={styles.prefix}>{view.squad.issuePrefix}</span>
                        <OverflowTip className={styles.rowName}>{view.squad.name}</OverflowTip>
                        <Tip content={summary(view)}><span className={styles.rowCount}>
                          {t('{0}人 · {1}Bot', view.humans.length, view.bots.length)}
                        </span></Tip>
                      </span>
                      <span className={styles.rowSub}>
                        <OverflowTip className={styles.rowWf} text={view.workflow?.name ?? t('未绑定默认编排流')}>
                          <GitFork size={11} aria-hidden className="shrink-0" />
                          <span className="truncate">{view.workflow?.name ?? t('未绑默认流')}</span>
                        </OverflowTip>
                        {missing > 0 && <span className={styles.missingPill}>{t('缺 {0} Bot', missing)}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        </nav>
      }
    >
      {selected ? (
        <article id={detailId} className={styles.detail} aria-labelledby={`${detailId}-title`}>
          <header className={styles.detailHeader}>
            <div className={styles.detailTitleGroup}>
              <Button ref={back} type="button" size="xs" variant="ghost" className={`${styles.narrowBack} shrink-0 whitespace-nowrap rounded-full`}
                onClick={() => { onBack(); requestAnimationFrame(() => option.current?.focus()) }}>
                <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
                <span>{t('返回小团队列表')}</span>
              </Button>
              {listPane.collapsed ? <SeamlessPaneToggle pane={listPane} /> : null}
              <span className={styles.prefix}>{selected.squad.issuePrefix}</span>
              <Tip content={selected.squad.name}><h2 ref={detail} tabIndex={-1} id={`${detailId}-title`} className={styles.detailTitle}>
                {selected.squad.name}
              </h2></Tip>
              {selected.squad.description && (
                <OverflowTip className={styles.detailDesc}>{selected.squad.description}</OverflowTip>
              )}
            </div>
            <div className={styles.detailTools}>
              {actions.onEdit && <SquadActorPopover squad={selected.squad} />}
              <Management squad={selected.squad} {...actions} />
            </div>
          </header>

          <div className={styles.studioBody}>
            <ScrollArea className="flex-1 min-w-0 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.rosterScroll }}>
              <div className={styles.tonalSheet}>
                <SquadRoster
                  key={selected.squad.id} squadId={selected.squad.id} issuePrefix={selected.squad.issuePrefix}
                  humans={selected.humans} bots={selected.bots} workflow={selected.workflow} actors={allActors}
                  myActorId={actions.myActorId} highlightedBotId={activeBotId} highlightHumans={highlightHumans}
                  onHoverBot={setHoverBotId}
                  onSelectBot={id => { setPinnedNodeId(undefined); setPinnedBotId(prev => prev === id ? undefined : id) }}
                  onOpenBots={actions.onOpenBots}
                  onOpenMember={actions.onOpenMember}
                />
              </div>
            </ScrollArea>
            <ScrollArea className={styles.workflowCol} scrollbarSize="thin" viewportProps={{ size: 0 }}>
              <SquadWorkflowRail
                squad={selected.squad} workflow={selected.workflow} workflows={workflows} humans={selected.humans}
                actors={allActors} isAdmin={Boolean(actions.isAdmin)}
                activeNodeId={activeNodeId} activeBotId={activeBotId}
                onHoverNode={setHoverNodeId}
                onSelectNode={id => { setPinnedBotId(undefined); setPinnedNodeId(prev => prev === id ? undefined : id) }}
                onOpenWorkflow={actions.onOpenWorkflow}
                onSwitchWorkflow={actions.onSwitchWorkflow}
                onAssignActor={actions.onAssignActor}
              />
            </ScrollArea>
          </div>
        </article>
      ) : listPane.collapsed ? (
        <div className={styles.detail}>
          <header className={styles.detailHeader}><SeamlessPaneToggle pane={listPane} /></header>
        </div>
      ) : null}
    </ListDetailSplit>
  )
}
