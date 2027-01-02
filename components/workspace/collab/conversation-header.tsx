import type { CollabSession } from '@/lib/collab/types'
import { Files, PanelRight, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import { GroupAvatar } from './group-avatar'
import { actorName, statusLabel, useSession } from './context'
import { QueueToggle } from './session-queue'
import { MessageSearch } from './message-search'
import { CapabilityControls } from './capability-controls'
import styles from './conversation-header.module.scss'

export function ConversationHeader() {
  const view = useSession()
  const { session, drawer, setDrawer, showFlow } = view
  const { stageIndex, stages, gate, status } = session
  const stage = stages[stageIndex]
  const position = stageIndex + 1
  const pending = status === 'blocked' && gate
  const detail = pending ? pending.ownerActorId === view.myActorId
    ? session.messages.some(m => m.id === pending.id && m.questions) ? t('等你回答') : t('待我确认')
    : t('待 {0} 确认', actorName(view, pending.ownerActorId))
    : status === 'running' && stage ? actorName(view, stage.actorId) : statusLabel(session, view.myActorId)
  const subtitle = [stage?.title, detail].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')
  return <header className={styles.head}>
    <QueueToggle />
    <button type="button" className={styles.title}
      aria-expanded={!!drawer} onClick={() => setDrawer(drawer ? undefined : 'activity')}>
      <GroupAvatar session={session} size={32} />
      <span className="grid min-w-0 gap-0.5">
        <OverflowTip as="strong" className="truncate text-sm">{session.name}</OverflowTip>
        <OverflowTip className="truncate text-xs text-muted">{subtitle}</OverflowTip>
      </span>
    </button>
    {stage && <Button size="sm" variant="secondary" data-flow-trigger
      aria-label={t('查看编排进度，第 {0} 步，共 {1} 步', position, stages.length)}
      title={t('查看编排进度')} onClick={() => showFlow(true)}>
      <StageTrack session={session} />
      <span className={styles.count}>{position}/{stages.length}</span><Workflow />
    </Button>}
    {status === 'completed' && <Button size="icon-sm" variant="ghost" title={t('查看交付记录')}
      onClick={() => view.showDelivery(true)}><Files /></Button>}
    {view.busy && !view.readOnly && status === 'running' && session.runId && !!stage?.nodePolicy?.capabilities?.length &&
      <CapabilityControls key={session.runId} />}
    <MessageSearch />
    <Button size="icon-sm" variant={drawer ? 'secondary' : 'ghost'} data-group-trigger
      aria-label={t('动态与资料')} title={t('动态与资料')} aria-expanded={!!drawer}
      onClick={() => setDrawer(drawer ? undefined : 'activity')}><PanelRight /></Button>
  </header>
}

export function StageTrack({ session }: { session: CollabSession }) {
  const { stages, stageIndex, status } = session
  if (!stages[stageIndex] || stages.length > 12) return null
  return <span aria-hidden className={styles.track}>{stages.map((stage, i) =>
    <i key={stage.id ?? i} data-state={i < stageIndex || (i === stageIndex && status === 'completed') ? 'done' : i === stageIndex ? 'current' : ''} />)}
  </span>
}
