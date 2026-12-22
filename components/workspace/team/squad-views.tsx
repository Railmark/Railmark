'use client'

import { Avatar } from '@heroui/react/avatar'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Component, GitFork, Pencil, Trash2 } from 'lucide-react'
import { useId, useRef } from 'react'
import { getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS, ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { ListDetailSplit, type ListPane } from '../shared/list-detail-split'
import { BotEngineAvatar } from './bot-engine-avatar'
import { actorInitials } from './squad-actor-picker'
import { SquadActorPopover } from './squad-actor-popover'
import styles from './squad-views.module.scss'

export interface SquadView {
  squad: TeamSquad
  humans: TeamActor[]
  bots: TeamActor[]
  workflow?: TeamWorkflow
}

interface SquadActions {
  myActorId?: number
  onEdit?: (trigger: HTMLElement, squad: TeamSquad) => void
  onRemove?: (trigger: HTMLElement, squad: TeamSquad) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots?: (triggerId: string) => void
}

function SquadIdentity({ squad, summary }: {
  squad: TeamSquad
  summary?: string
}) {
  return <>
    <span className={styles.squadIcon} aria-hidden><Component size={16} /></span>
    <span className={styles.squadIdentity}>
      <span className={styles.identityTitle}>
        <strong className="min-w-0 break-words">{squad.name}</strong>
        <span className={styles.prefix}>{squad.issuePrefix}</span>
      </span>
      {summary && <span className={styles.secondary}>{summary}</span>}
    </span>
  </>
}

function summary(view: SquadView) {
  return t('{0} 位成员 · {1} 个 Bot', view.humans.length, view.bots.length)
}

function WorkflowLink({ view, onOpen }: { view: SquadView, onOpen: SquadActions['onOpenWorkflow'] }) {
  const { squad, workflow } = view
  if (!workflow) return <p className={styles.empty}>{t('未绑定默认编排流')}</p>
  return <Button id={`squad-${squad.id}-workflow`} type="button" size="xs" variant="ghost" className={styles.workflow}
    aria-label={workflow.name} onClick={event => onOpen(workflow.id, event.currentTarget.id)}>
    <GitFork aria-hidden /><span>{workflow.name}</span><ArrowUpRight aria-hidden />
  </Button>
}

function Management({ squad, onEdit, onRemove }: { squad: TeamSquad } & Pick<SquadActions, 'onEdit' | 'onRemove'>) {
  if (!onEdit || !onRemove) return null
  return <div className={styles.actions}>
    <Button type="button" variant="ghost" size="xs" onClick={event => onEdit(event.currentTarget, squad)}
      aria-label={t('编辑 {0}', squad.name)}><Pencil aria-hidden />{t('编辑')}</Button>
    <Button type="button" variant="ghost" size="icon-xs" className="text-muted hover:text-danger"
      title={t('删除 {0}', squad.name)} onClick={event => onRemove(event.currentTarget, squad)}><Trash2 aria-hidden /></Button>
  </div>
}

function SquadRoster({ view, actions, compact = false }: { view: SquadView, actions: SquadActions, compact?: boolean }) {
  const { squad, humans, bots } = view
  const { onOpenBots } = actions
  return <div className={styles.roster} data-compact={compact}>
    <section className="min-w-0" aria-label={t('编组成员')}>
      <div className={styles.rosterHeading}>
        <h3>{t('编组成员')} <span>{humans.length}</span></h3>
        {actions.onEdit && <SquadActorPopover squad={squad} />}
      </div>
      {!humans.length ? <p className={styles.empty}>{t('暂未编入成员')}</p> :
        <ul className={styles.actorList}>
          {humans.map(member => <li key={member.id} className={styles.person}>
            <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-6 shrink-0">
              <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
            </Avatar>
            <div className={styles.actorDetails}>
              <div className="wrap-anywhere font-medium">
                {member.displayName}
                {actions.myActorId === member.id && !member.displayName.startsWith(t('我')) && (
                  <span className={styles.self}>{t('我')}</span>
                )}
              </div>
              {!!member.jobs?.length && <div className={styles.secondary}>{member.jobs.join(' · ')}</div>}
            </div>
            <span className={styles.role}>{ROLE_LABELS[member.role ?? 'member']}</span>
          </li>)}
        </ul>}
    </section>
    <section className="min-w-0" aria-label={t('Bot 机器')}>
      <div className={styles.rosterHeading}>
        <h3>Bot <span>{bots.length}</span></h3>
        {onOpenBots && <Button id={`squad-${squad.id}-bots`} type="button" size="xs" variant="ghost" className="text-accent-soft-foreground"
          onClick={event => onOpenBots(event.currentTarget.id)}>{t('管理 Bot')}<ArrowUpRight aria-hidden /></Button>}
      </div>
      {!bots.length ? <p className={styles.empty}>{t('暂未编入 Bot')}</p> :
        <ul className={styles.actorList}>
          {bots.map(bot => {
            const firstSkill = getBotSkillNames(bot.botConfig)[0]
            const model = [firstSkill, bot.botEngine && BOT_ENGINE_LABELS[bot.botEngine], bot.botConfig?.modelOverride].filter(Boolean).join(' · ')
            return <li key={bot.id} className={styles.bot}>
              <BotEngineAvatar engine={bot.botEngine} className="size-6" />
              <div className={styles.actorDetails}>
                <div className="wrap-anywhere font-medium">{bot.displayName}</div>
                {model && <div className={styles.secondary}>{model}</div>}
              </div>
              <span className={styles.botState}>
                <span aria-hidden className={styles.statusDot} data-enabled={bot.enabled} />
                {bot.enabled ? t('可用') : t('已停用')}
              </span>
            </li>
          })}
        </ul>}
    </section>
  </div>
}

export function SquadDirectory({ entries, selected, reading, onRead, onBack, actions, listPane }: {
  entries: SquadView[]
  selected: SquadView
  reading: boolean
  onRead: (id: number) => void
  onBack: () => void
  actions: SquadActions
  listPane: ListPane
}) {
  const option = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const detailId = useId()

  function read(id: number) {
    onRead(id)
    // On a narrow screen the directory is replaced by the selected team's detail.
    requestAnimationFrame(() => { if (back.current?.offsetParent) detail.current?.focus() })
  }

  return <ListDetailSplit pane={listPane} className={styles.directory} mobileDetail={reading}
    listHeader={<h2 className={styles.directoryTitle}>{t('小团队')} <span>{entries.length}</span></h2>} list={
    <nav aria-label={t('小团队目录')}>
      <ul className={styles.directoryList}>
        {entries.map(view => {
          const current = selected.squad.id === view.squad.id
          return <li key={view.squad.id}>
            <button ref={current ? option : undefined} type="button" className={styles.directoryRow}
              aria-current={current ? 'true' : undefined} aria-controls={detailId} onClick={() => read(view.squad.id)}>
              <SquadIdentity squad={view.squad} summary={summary(view)} />
              {current && <ChevronRight size={14} aria-hidden className="ms-auto shrink-0" />}
            </button>
          </li>
        })}
      </ul>
    </nav>
  }>
    <article id={detailId} className={styles.detail} aria-labelledby={`${detailId}-title`}>
      <Button ref={back} type="button" size="xs" variant="ghost" className={styles.narrowBack} onClick={() => {
        onBack()
        requestAnimationFrame(() => option.current?.focus())
      }}><ChevronLeft aria-hidden />{t('返回小团队列表')}</Button>
      <div className={styles.detailHeading}>
        <div className="min-w-0">
          <h2 ref={detail} tabIndex={-1} id={`${detailId}-title`} className="wrap-anywhere">
            {selected.squad.name} <span className={styles.prefix}>{selected.squad.issuePrefix}</span>
          </h2>
          {selected.squad.description && <p className={styles.secondary}>{selected.squad.description}</p>}
        </div>
        <div className={styles.detailTools}>
          <WorkflowLink view={selected} onOpen={actions.onOpenWorkflow} />
          <Management squad={selected.squad} {...actions} />
        </div>
      </div>
      <SquadRoster key={selected.squad.id} view={selected} actions={actions} />
    </article>
  </ListDetailSplit>
}

export function SquadGroup({ view, open, onToggle, actions }: {
  view: SquadView
  open: boolean
  onToggle: () => void
  actions: SquadActions
}) {
  const id = useId()

  return <article className={styles.group}>
    <div className={styles.groupBar}>
      <h2 className="min-w-0">
        <button type="button" className={styles.groupToggle} aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <ChevronDown size={14} aria-hidden className={styles.chevron} />
          <SquadIdentity squad={view.squad} />
          {view.squad.description && <span className={styles.groupDescription}>{view.squad.description}</span>}
          <span className={styles.groupSummary}>{summary(view)}</span>
        </button>
      </h2>
      <div className={styles.groupTools}>
        <WorkflowLink view={view} onOpen={actions.onOpenWorkflow} />
        <Management squad={view.squad} {...actions} />
      </div>
    </div>
    <div id={id} hidden={!open} className={styles.groupBody}>
      {open && <SquadRoster view={view} actions={actions} compact />}
    </div>
  </article>
}
