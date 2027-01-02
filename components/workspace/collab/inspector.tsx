import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, AtSign, ChevronRight, Pencil, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t } from '@/lib/i18n'
import { memberDuties } from '@/lib/collab/participants'
import { pendingRequest } from '@/lib/collab/interventions'
import { messageText } from '@/lib/collab/message-text'
import { isConsultationCancellation } from '@/lib/collab/consultation'
import { cancellationLabel } from './conversation-progress'
import { actorName, statusLabel, time, useSession, type Drawer } from './context'
import { WorkActivity } from './activity'
import { ModelUsage } from './model-usage'
import { FlowStateAction } from './flow-state-action'
import { groupMembers, MemberAvatar } from './group-avatar'
import { runningFlowData } from './running-flow-data'
import { RenameInput } from './session-queue'
import { Library } from './inspector-library'
import { GroupInvites } from './group-invites'
import styles from './inspector.module.scss'

export function Inspector() {
  const { session } = useSession()
  return <GroupDetails key={session.id} />
}

function GroupDetails() {
  const { drawer, setDrawer } = useSession()
  const asideRef = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    asideRef.current?.focus({ preventScroll: true })
  }, [])

  return <aside ref={asideRef} tabIndex={-1} className={`${styles.inspector} focus:outline-none`} aria-label={t('群聊详情')} onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented ||
      !event.currentTarget.contains(event.target as Node)) return
    event.stopPropagation()
    setDrawer()
  }}>
    <header className={styles.head}>
      <div className="flex w-full items-center justify-between">
        <h2 className="text-[15px] font-semibold">{t('动态与资料')}</h2>
        <Button className={styles.close} variant="ghost" size="icon-xs"
          aria-label={t('收起右侧抽屉')} tooltip={t('收起右侧抽屉')} onClick={() => setDrawer()}><X /></Button>
      </div>
      <Tabs className={styles.tabs} value={drawer} onValueChange={value => setDrawer(value as Drawer)}>
        <TabsList aria-label={t('群聊详情')}>
          <TabsTrigger value="activity">{t('详情')}</TabsTrigger>
          <TabsTrigger value="library">{t('资料库')}</TabsTrigger>
          <TabsTrigger value="members">{t('成员')}</TabsTrigger>
        </TabsList>
      </Tabs>
    </header>
    {drawer === 'library' ? <Library /> :
      <ScrollArea className="flex-1" key={drawer}>
        {drawer === 'members' ? <Members /> : <Activity />}
      </ScrollArea>}
  </aside>
}

function Activity() {
  const view = useSession()
  const { session, myActorId, readOnly } = view
  const [rename, setRename] = useState(false)
  const edit = useRef<HTMLButtonElement>(null)
  const { current, ownerActorId, next, nodes } = runningFlowData(session, myActorId)
  const actor = view.actors.find(item => item.id === ownerActorId)
  const owner = actor?.id === myActorId ? t('{0}（你）', actor.displayName) : actor?.displayName
  const recent = session.messages.filter(message => !message.consultationId || message.type !== 'plan').slice(-4).reverse()
  return <>
    <section className={styles.progress}>
      <div className="flex items-center justify-between">
        <h3>{t('当前进度')}</h3>
        {nodes.length > 0 && <Button size="xs" variant="ghost" className="text-muted" onClick={() => view.showFlow(true)}>
          {t('查看编排')}<ArrowUpRight />
        </Button>}
      </div>
      <div className="flex items-center gap-2.5">
        {actor && <MemberAvatar actor={actor} size={30} />}
        <div className="min-w-0">
          <strong>{current?.stage.title ?? statusLabel(session, myActorId)}</strong>
          {current && <p className="text-xs text-muted">{[owner, current.label].filter(Boolean).join(' · ')}</p>}
        </div>
      </div>
      {current?.detail && <OverflowTip as="p" lines={3} className="line-clamp-3">{current.detail}</OverflowTip>}
      {next && <p className="text-xs text-muted">{t('下一步')} · {next}</p>}
    </section>
    <dl className={styles.meta}>
      <dt>{t('关联需求')}</dt>
      <dd><Button size="xs" variant="ghost" className="max-w-full text-(--board-link)"
        onClick={() => view.openRequirement(session.requirementId)}>
        <span className="truncate">{session.requirementKey}</span><ChevronRight />
      </Button></dd>
      {session.workflowSnapshot?.name && <>
        <dt>{t('编排流')}</dt><dd>{session.workflowSnapshot.name}</dd>
      </>}
      <dt>{t('会话名称')}</dt>
      <dd>{rename ? <RenameInput session={session} done={() => {
        setRename(false)
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) edit.current?.focus({ preventScroll: true })
        })
      }} /> : readOnly ? session.name :
        <Button ref={edit} variant="ghost" size="xs" className="max-w-full" aria-label={t('重命名会话')}
          onClick={() => setRename(true)}>
          <OverflowTip className="truncate">{session.name}</OverflowTip><Pencil size={14} />
        </Button>}
      </dd>
    </dl>
    <FlowStateAction session={session} />
    <ModelUsage />
    {recent.length > 0 && <section className={styles.recent}>
      <h3>{t('最近动态')}</h3>
      {recent.map(message => {
        const text = isConsultationCancellation(message) ? cancellationLabel(view, message)
          : actorName(view, message.actorId) + ' · ' + messageText(message)
        return <Tip key={message.id} content={text}><button type="button" onClick={() => view.back(message.id)}>
          <time>{time(new Date(message.createdAt))}</time>
          <span className="truncate">{text}</span>
        </button></Tip>
      })}
    </section>}
    <WorkActivity />
  </>
}

function Members() {
  const view = useSession()
  const { session, myActorId } = view
  const lead = runningFlowData(session, myActorId).ownerActorId
  const members = groupMembers(view, session)
  const writable = !view.busy && !view.readOnly && session.status !== 'completed' &&
    (!session.gate || session.gate.ownerActorId === myActorId) && !session.gate?.approval && !pendingRequest(session)

  return <>
    <GroupInvites />
    <ul className={styles.members}>
    {members.map(actor => {
      const { id } = actor
      const bot = actor.kind === 'bot'
      const duties = memberDuties(session, id)
      const canMention = actor.enabled && (bot ? writable && session.stages.some(stage => stage.actorId === id)
        : view.room?.isMember && !view.room.readOnly && id !== myActorId)
      return <li key={id}>
        <MemberAvatar actor={actor} size={30} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1">
            <OverflowTip as="strong" className="truncate">{actor.displayName}</OverflowTip>
            <span className="text-xs text-muted">{bot ? 'Bot' : t('真人')}</span>
            {lead === id && <span className={styles.lead}>{t('当前主责')}</span>}
            {session.creatorActorId === id && <span className={styles.lead}>{t('发起人')}</span>}
            {view.room?.invitedIds.includes(id) && <span className={styles.lead}>{t('临时')}</span>}
          </div>
          {duties.map(duty => <p key={duty.index} className="wrap-anywhere text-xs text-muted">
            {duty.approves ? t('审批人') : duty.confirms ? t('确认人') : t('执行人')} · {duty.title}
          </p>)}
        </div>
        {canMention && view.requestMention && <Button variant="ghost" size="xs" className="ml-auto shrink-0"
          aria-label={t('提及{0}', actor.displayName)} onClick={() => view.requestMention?.(actor.id)}>
          <AtSign />{t('提及')}
        </Button>}
      </li>
    })}
    </ul>
  </>
}
