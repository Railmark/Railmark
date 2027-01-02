import { ArrowLeft, ArrowRight, History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import { actorName, statusLabel, time, useSession } from './context'
import { StageTrack } from './conversation-header'
import FlowPreviewCanvas from './flow-preview-canvas'
import { MemberAvatar } from './group-avatar'
import { runningFlowData, type RunningFlowData } from './running-flow-data'
import { QueueToggle } from './session-queue'
import styles from './running-flow.module.scss'

export function RunningFlow() {
  const view = useSession()
  const { session, myActorId, actors } = view
  const data = runningFlowData(session, myActorId)
  const { current, focus, next, nodes, revision } = data
  const actor = actors.find(item => item.id === data.ownerActorId)
  const workflow = session.workflowSnapshot?.name
  const owner = actor?.id === myActorId ? t('{0}（你）', actor.displayName) : actor?.displayName
  const status = current?.label ?? (focus == null ? t('状态未知') : statusLabel(session, myActorId))
  const summary = [owner, current && status, next && t('下一步') + ' · ' + next].filter(Boolean).join(' · ')

  function locate(anchor: string) {
    view.showFlow(false)
    view.back(anchor)
  }

  return <section className={styles.page} aria-label={t('编排进度')} onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
      event.stopPropagation()
      view.showFlow(false)
    }
  }}>
    <header className={styles.head}>
      <div className="flex items-center gap-1">
        <QueueToggle />
        <Button data-canvas-back variant="secondary" size="sm" onClick={() => view.showFlow(false)}>
          <ArrowLeft />{session.docs.some(doc => doc.id === view.docId) ? t('返回文档') :
            view.deliveryOpen ? t('返回交付记录') : t('返回对话')}
        </Button>
      </div>
      <h2>{t('编排进度')}</h2>
      <OverflowTip className="truncate text-xs text-muted">{session.requirementKey}</OverflowTip>
    </header>
    <ScrollArea className="flex-1">
      <div className={styles.content}>
        <div className={styles.summary}>
          {actor && <MemberAvatar actor={actor} size={36} />}
          <div className="min-w-0 flex-1">
            <OverflowTip as="h3" className="truncate" text={current?.stage.title}>{current?.stage.title ?? status}</OverflowTip>
            {summary && <OverflowTip as="p" className="truncate text-muted">{summary}</OverflowTip>}
          </div>
          {focus != null && <div className={styles.track}>
            <StageTrack session={session} />
            <span>{t('第 {0} / {1} 步', focus + 1, nodes.length)}</span>
          </div>}
        </div>
        {nodes.length ? <FlowPreviewCanvas stages={session.stages} members={actors} title={workflow} runtime={data}
          detail={index => <NodeDetail node={nodes[index]} locate={locate} />} />
          : <p className="m-auto text-muted">{t('暂无编排步骤')}</p>}
        {revision && <div className={styles.revision}>
          <History size={16} aria-hidden />
          <time>{time(new Date(revision.message.createdAt))}</time>
          <OverflowTip as="p" className="min-w-0 flex-1 truncate" text={revision.message.text}>
            {revision.from ? t('{0} 退回 {1}', revision.from.stage.title, revision.to.stage.title) : revision.message.text}
          </OverflowTip>
          <Button size="xs" variant="secondary" onClick={() => locate(revision.message.id)}>{t('查看修订')}</Button>
        </div>}
      </div>
    </ScrollArea>
  </section>
}

function NodeDetail({ node, locate }: { node: RunningFlowData['nodes'][number], locate: (anchor: string) => void }) {
  const view = useSession()
  const { anchor, stage, actorId, detail, label, question } = node
  const actor = actorId ? actorName(view, actorId) : undefined
  return <div className={styles.detail}>
    <p className="min-w-0 flex-1 wrap-anywhere">
      <strong>{stage.title}</strong>
      {actor && actor !== stage.title && <span>{actor}</span>}
      <span>{detail || label}</span>
    </p>
    {anchor && <Button size="sm" onClick={() => locate(anchor)}>
      {question ? t('定位题单') : t('定位消息')}<ArrowRight />
    </Button>}
  </div>
}
