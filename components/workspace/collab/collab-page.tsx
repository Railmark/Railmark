'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessagesSquare, PanelLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { CollabDoc, CollabView } from '@/lib/collab/types'
import { displayError, t } from '@/lib/i18n'
import { usePageArchetype } from '@/lib/page-archetype'
import { EmptyPanel } from '../shared/empty-panel'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import { WorkspaceContext, useWorkspace, type Drawer } from './context'
import { SessionQueue } from './session-queue'
import { Conversation } from './conversation'
import { Canvas } from './canvas'
import { ConflictReview } from './conflict-review'
import { Inspector } from './inspector'
import styles from './layout.module.scss'

export function CollabPage(props: CollabView) {
  const island = usePageArchetype('collab') === 'island'
  const pane = useListPane('collab', Boolean(props.session))
  const [queue, setQueue] = useState(false)
  const [drawer, setDrawer] = useState<Drawer>()
  const [target, setTarget] = useState<{ id: string, compare?: CollabDoc, anchor?: string }>()
  const doc = props.session?.docs.find(item => item.id === props.docId)
  const targetDoc = target?.id === doc?.id ? target : undefined
  const [width, setWidth] = useState(0)
  const wide = width >= 828
  const host = useRef<HTMLDivElement>(null)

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
    setQueue(false)
    setDrawer(undefined)
    setTarget(undefined)
  }, [props.session?.id])

  function openDoc(next: CollabDoc, compare?: CollabDoc, anchor?: string) {
    if (!props.session) return
    setTarget({ id: next.id, compare, anchor })
    if (!wide) setDrawer(undefined)
    props.select(props.session.id, next.id)
  }

  function back() {
    setTarget(undefined)
    if (props.session) props.select(props.session.id)
  }

  const list = <SessionQueue close={() => setQueue(false)} />
  return <WorkspaceContext.Provider value={{
    ...props, pane, island, drawer, setDrawer, openQueue: () => setQueue(true),
    openDoc, comparison: targetDoc?.compare, docAnchor: targetDoc?.anchor, back,
  }}>
    <section aria-label={t('协作空间')} className={styles.workspace} data-island={island}>
      <ListDetailSplit pane={pane} seamless mobileDetail list={pane.desktop ? list : null}>
        <div ref={host} className={styles.main}>
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel minSize={wide && drawer ? 440 : 0} id="collab-main">
              <div className={styles.surface}>
                {props.conflict && props.resolveConflict && <ConflictReview key={props.conflict.local.id}
                  conflict={props.conflict} resolve={props.resolveConflict} />}
                {props.error && <ScrollArea className={styles.error} role="alert">{displayError(props.error)}</ScrollArea>}
                {props.session ? <SessionSurface key={props.session.id} doc={doc} /> : <EmptySession />}
              </div>
            </ResizablePanel>
            {wide && drawer && props.session && <>
              <ResizableHandle className={styles.handle} aria-label={t('调整右侧抽屉宽度')}>
                <span />
              </ResizableHandle>
              <ResizablePanel minSize={290} maxSize={Math.min(480, width - 452)} defaultSize={340}
                id="collab-inspector" groupResizeBehavior="preserve-pixel-size">
                <Inspector />
              </ResizablePanel>
            </>}
          </ResizablePanelGroup>
        </div>
      </ListDetailSplit>
      <Sheet open={!pane.desktop && queue} onOpenChange={setQueue}>
        <SheetContent side="left" className={styles.sheet} aria-label={t('会话目录')} showCloseButton={false}>
          {list}
        </SheetContent>
      </Sheet>
      <Sheet open={!wide && !!drawer && !!props.session} onOpenChange={open => { if (!open) setDrawer(undefined) }}>
        <SheetContent className={styles.sheet} aria-label={t('动态与资料')} showCloseButton={false}>
          {drawer && props.session && <Inspector />}
        </SheetContent>
      </Sheet>
    </section>
  </WorkspaceContext.Provider>
}

function SessionSurface({ doc }: { doc?: CollabDoc }) {
  const surface = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (doc) {
      if (!trigger.current && surface.current?.contains(document.activeElement)) trigger.current = document.activeElement as HTMLElement
      surface.current?.querySelector<HTMLElement>('[data-canvas-back]')?.focus({ preventScroll: true })
    } else if (trigger.current) {
      trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [doc?.id])
  return <div className={styles.stack} ref={surface}>
    <div inert={Boolean(doc)} className={styles.layer} data-visible={!doc}>
      <Conversation />
    </div>
    {doc && <div className={styles.layer} data-visible>
      <Canvas doc={doc} />
    </div>}
  </div>
}

function EmptySession() {
  const view = useWorkspace()
  return <>
    {!view.pane.desktop && <Button className="m-2 self-start" variant="ghost" onClick={view.openQueue}>
      <PanelLeft />{t('会话目录')}
    </Button>}
    <div className="m-auto px-4">
      <EmptyPanel icon={<MessagesSquare />} title={view.sessions.length ? t('选择一个会话') : t('暂无协作会话')}
        action={<Button onClick={view.openPool}>{t('前往需求池')}</Button>} />
    </div>
  </>
}
