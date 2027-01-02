'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MessagesSquare, PanelLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { CollabDoc, CollabView } from '@/lib/collab/types'
import type { MessagePart } from '@/lib/collab/message-part'
import { createComposerDrafts } from '@/lib/collab/composer-files'
import { pendingConsultation } from '@/lib/collab/consultation'
import { displayError, t } from '@/lib/i18n'
import { usePageArchetype } from '@/lib/page-archetype'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import { WorkspaceContext, useWorkspace, type Drawer, type Workspace } from './context'
import { NewCollab, NewCollabHeader, useHasStartableRequirement } from './new-collab'
import { SessionQueue, useSessionQueue } from './session-queue'
import { useSubmissionReceipt } from './submission-receipt'
import { RunningFlow } from './running-flow'
import { DeliverySummary } from './delivery-summary'
import { Conversation } from './conversation'
import { Canvas } from './canvas'
import { ConflictReview } from './conflict-review'
import { Inspector } from './inspector'
import { useRoomData } from './rooms'
import type { ConsultDraft } from '@/lib/collab/guest-consult'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace as useAppWorkspace } from '@/lib/workspace-store'
import { createConsultDrafts } from './drafts'
import styles from './layout.module.scss'

export function CollabPage(props: CollabView) {
  const island = usePageArchetype('collab') === 'island'
  const pane = useListPane('collab', Boolean(props.session))
  const [queue, setQueue] = useState(false)
  const roomData = useRoomData()
  const directory = useSessionQueue(props, roomData)
  const session = directory.selected ? props.session : undefined
  const { receipt, send, answerQuestions } = useSubmissionReceipt(props, directory)
  const [flow, setFlow] = useState<string>()
  const [history, setHistory] = useState<string>()
  const [delivery, setDelivery] = useState<string>()
  const flowOpen = !!session && session.id === flow && !props.anchor
  const deliveryOpen = !props.anchor && session?.status === 'completed' &&
    (delivery === session.id || directory.filters.filter === 'archived' && history !== session.id)
  function showFlow(open: boolean) {
    if (open) setDrawer(undefined)
    setFlow(open ? session?.id : undefined)
  }
  function showDelivery(open: boolean) {
    setDelivery(open ? session?.id : undefined)
    setHistory(open ? undefined : session?.id)
    setDrawer(undefined)
  }
  const fileDrafts = useMemo(createComposerDrafts, [roomData?.fileScope, props.myActorId])
  const room = session && roomData?.rooms[session.id]
  const [replies, setReplies] = useState(() => new Map<string, { id: string, part?: MessagePart }>())
  const [replyScope, setReplyScope] = useState(directory.storageKey)
  if (replyScope !== directory.storageKey) {
    setReplyScope(directory.storageKey)
    setReplies(new Map())
  }
  const reference = session && replies.get(session.id)
  const replyTo = room?.isMember && !room.readOnly && reference &&
    (room.messages.some(message => message.id === reference.id) || session?.messages.some(message => message.id === reference.id))
    ? reference.id : undefined
  const scope = useTeamStore(scopeKey)
  const consults = useMemo(() => createConsultDrafts(scope, props.myActorId), [scope, props.myActorId])
  const [, refreshConsult] = useState(0)
  const consultFor = (id: string) => roomData?.rooms[id]?.isMember ? consults.get(id) : undefined
  const consultDraft = session && consultFor(session.id)
  function openConsult(draft?: ConsultDraft, expected?: ConsultDraft) {
    if (!props.session || !consults.set(props.session.id, draft, expected)) return
    refreshConsult(version => version + 1)
  }
  const [readingPositions] = useState(() => new Map<string, number>())
  const [mentionRequest, setMention] = useState<Workspace['mentionRequest']>()
  const [drawer, setDrawer] = useState<Drawer>()
  const [target, setTarget] = useState<{ id: string, compare?: CollabDoc, anchor?: string }>()
  const doc = session?.docs.find(item => item.id === props.docId)
  const last = session?.messages.at(-1)
  const inlineError = props.error && session && !doc && !flowOpen && !deliveryOpen && !props.busy &&
    last?.type === 'failed' && last.consultationId && last.text === props.error &&
    pendingConsultation(session, props.myActorId)?.id === last.consultationId
  const targetDoc = target?.id === doc?.id ? target : undefined
  const [width, setWidth] = useState(0)
  const wide = width >= 760
  const host = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => () => fileDrafts.prune(), [fileDrafts])
  useLayoutEffect(() => fileDrafts.prune(roomData?.rooms), [fileDrafts, roomData?.rooms])
  useLayoutEffect(() => {
    if (!replies.size) return
    const allowed = new Map(replies)
    for (const id of replies.keys()) {
      const current = roomData?.rooms[id]
      if (!current?.isMember || current.readOnly) allowed.delete(id)
    }
    if (allowed.size !== replies.size) setReplies(allowed)
  }, [replies, roomData?.rooms])

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setMention(undefined)
    setQueue(false)
    setDrawer(undefined)
    setTarget(undefined)
  }, [props.session?.id])

  useLayoutEffect(() => {
    if (!session) setDrawer(undefined)
    if (!session || flow !== session.id || props.anchor) setFlow(undefined)
    if (!session || session.id !== delivery || props.anchor) setDelivery(undefined)
    if (!session || session.id !== history || props.anchor) setHistory(props.anchor ? session?.id : undefined)
  }, [session?.id, props.anchor])

  function openDoc(next: CollabDoc, compare?: CollabDoc, anchor?: string) {
    if (!props.session) return
    setFlow(undefined)
    setTarget({ id: next.id, compare, anchor })
    if (!wide) setDrawer(undefined)
    props.select(props.session.id, next.id)
  }

  function back(anchor?: string) {
    setTarget(undefined)
    setFlow(undefined)
    if (anchor) setHistory(session?.id)
    setDrawer(undefined)
    if (props.session) props.select(props.session.id, undefined, anchor)
  }

  const list = <SessionQueue key={directory.storageKey} queue={directory} close={() => setQueue(false)} />
  return <WorkspaceContext.Provider value={{
    ...props, send, answerQuestions, flowOpen, showFlow, deliveryOpen, showDelivery,
    session, pane, island, drawer, readingPositions, mentionRequest, roomData, room, fileDrafts, replyTo, consultDraft, consultFor, openConsult,
    select: (id, docId, anchor) => {
      setFlow(undefined)
      setDelivery(undefined)
      setHistory(anchor ? id : undefined)
      if (!session && props.session?.id === id) directory.clear()
      props.select(id, docId, anchor)
    },
    replyPart: replyTo ? reference?.part : undefined,
    reply: (id, part) => {
      if (!session) return
      setReplies(current => {
        const next = new Map(current)
        if (id) next.set(session.id, { id, part })
        else if (current.get(session.id) === reference) next.delete(session.id)
        return next
      })
      if (id) {
        openConsult()
        if (doc || flowOpen || deliveryOpen) { showDelivery(false); back() }
        setDrawer(undefined)
        requestAnimationFrame(() => host.current?.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus())
      }
    },
    clearMention: () => setMention(undefined),
    requestMention: actorId => {
      if (!props.session) return
      if (doc || flowOpen || deliveryOpen) { showDelivery(false); back() }
      setDrawer(undefined)
      openConsult()
      setMention({ actorId, sessionId: props.session.id })
    },
    setDrawer: next => {
      setDrawer(next)
      if (!next && drawer) requestAnimationFrame(() => {
        host.current?.querySelector<HTMLElement>(doc ? '[data-canvas-back]' : '[data-group-trigger]')?.focus({ preventScroll: true })
      })
    },
    openQueue: () => pane.collapsed ? pane.toggle() : setQueue(true),
    openDoc, comparison: targetDoc?.compare, docAnchor: targetDoc?.anchor, back,
  }}>
    {props.sessions.length > 0 && <NewCollabHeader />}
    <section aria-label={t('协作空间')} className={styles.workspace} data-island={island}>
      <ListDetailSplit pane={pane} seamless mobileDetail list={pane.desktop ? list : null}>
        <div ref={host} className={styles.main}>
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel minSize={wide && drawer ? 440 : 0} id="collab-main">
              <div className={styles.surface} inert={!!session && !wide && !!drawer}>
                {session && props.conflict && props.resolveConflict && <ConflictReview key={props.conflict.local.id}
                  conflict={props.conflict} resolve={props.resolveConflict} />}
                {(!props.session || session || receipt) && props.error && !inlineError &&
                  <ScrollArea className={styles.error} role="alert">{displayError(props.error)}</ScrollArea>}
                {roomData?.error && <div className={styles.error} role="alert">{displayError(roomData.error)}</div>}
                {session ? <SessionSurface key={session.id} doc={doc} /> : receipt ?? <EmptySession directory={directory} />}
              </div>
            </ResizablePanel>
            {wide && drawer && session && <>
              <ResizableHandle className={styles.handle} aria-label={t('调整右侧抽屉宽度')}>
                <span />
              </ResizableHandle>
              <ResizablePanel minSize={290} maxSize={Math.min(480, width - 452)} defaultSize={340}
                id="collab-inspector" groupResizeBehavior="preserve-pixel-size">
                <Inspector />
              </ResizablePanel>
            </>}
          </ResizablePanelGroup>
          {!wide && drawer && session && <div className={styles.detailPage}><Inspector /></div>}
        </div>
      </ListDetailSplit>
      <Sheet open={!pane.desktop && queue} onOpenChange={setQueue}>
        <SheetContent side="left" className={styles.sheet} aria-label={t('会话目录')} showCloseButton={false}>
          {list}
        </SheetContent>
      </Sheet>
    </section>
  </WorkspaceContext.Provider>
}

function SessionSurface({ doc }: { doc?: CollabDoc }) {
  const { anchor, flowOpen, deliveryOpen } = useWorkspace()
  const covered = !!doc || flowOpen || deliveryOpen
  const surface = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (covered) {
      if (!trigger.current && surface.current?.contains(document.activeElement)) trigger.current = document.activeElement as HTMLElement
      surface.current?.querySelector<HTMLElement>('[data-canvas-back]')?.focus({ preventScroll: true })
    } else if (trigger.current) {
      if (!anchor) trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [doc?.id, flowOpen, deliveryOpen])
  return <div className={styles.stack} ref={surface} data-session-surface>
    <div inert={covered} className={styles.layer} data-visible={!covered}>
      <Conversation />
    </div>
    {covered && <div className={styles.layer} data-visible>
      {flowOpen ? <RunningFlow /> : doc ? <Canvas doc={doc} /> : <DeliverySummary />}
    </div>}
  </div>
}

function EmptySession({ directory }: { directory: ReturnType<typeof useSessionQueue> }) {
  const view = useWorkspace()
  const hasRequirement = useHasStartableRequirement()
  const workflows = useTeamStore(s => s.workflows)
  const actors = useTeamStore(s => s.actors)
  const activeTeamId = useTeamStore(s => s.activeTeamId)
  const hasWorkflow = workflows.some(f => f.enabled && f.teamId === activeTeamId)
  const hasBot = actors.some(a => a.teamId === activeTeamId && a.kind === 'bot' && a.enabled)
  const choose = view.sessions.length > 0
  const missingSetup = !choose && (!hasWorkflow || !hasBot)
  const canStart = !!view.myActorId && hasRequirement && !missingSetup
  const listVisible = view.pane.desktop && !view.pane.collapsed
  return <ScrollArea className="min-h-0 flex-1">
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <MessagesSquare className="size-9 text-muted" strokeWidth={1.5} aria-hidden />
      <div className="space-y-1.5">
        <h2 className="text-[15px] font-semibold">{!choose
          ? (missingSetup ? (!hasWorkflow ? t('尚未启用自动化流程') : t('尚未配置可用的 AI 助手')) : t('暂无协作会话'))
          : directory.empty ? (listVisible ? t('试试其他关键词或筛选条件') : t('当前筛选下暂无会话')) : t('选择一个会话')}</h2>
        {!choose && <p className="max-w-sm text-[13px] text-muted">
          {missingSetup
            ? (!hasWorkflow
                ? t('请先在「团队与 AI」中启用至少一条自动化流程，再发起协作。')
                : t('请先在「团队与 AI」中启用至少一个 AI 助手并连接本机引擎，再发起协作。'))
            : canStart ? t('选择一项需求，开始与 Bot 协作。') : t('在需求池中查看或创建需求。')}
        </p>}
      </div>
      {choose ? <div className="flex flex-wrap justify-center gap-2">
        {!listVisible && <Button size="sm" onClick={view.openQueue}>
          <PanelLeft />{t('会话目录')}
        </Button>}
        <Button size="sm" variant="secondary" onClick={directory.clear}>{t('清除筛选')}</Button>
      </div> : missingSetup ? <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" onClick={() => useAppWorkspace.getState().openTeam(!hasWorkflow ? 'team-workflow' : 'team-bots')}>
          {t('前往团队与 AI')}
        </Button>
        <Button size="sm" variant="secondary" onClick={view.openPool}>{t('前往需求池')}</Button>
      </div> : canStart ? <NewCollab /> : <Button size="sm" onClick={view.openPool}>{t('前往需求池')}</Button>}
    </div>
  </ScrollArea>
}
