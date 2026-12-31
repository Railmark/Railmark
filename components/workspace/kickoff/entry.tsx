'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronUp, History, PanelRightOpen, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useCommentOnly } from '@/lib/discussion/permission'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { label as l } from '@/lib/kickoff/draft'
import { useKickoffScope } from '@/lib/kickoff/storage'
import { useWizard, type Props } from './use-wizard'
import { KickoffSteps } from './steps'
import { AgentBinding } from './agent-binding'
import { CrewDialog } from './crew'
import { Result } from './result'
import styles from './assistant.module.scss'

import { Options, type Page, type DockOptions } from './assistant-options'
export type { DockOptions } from './assistant-options'

export function KickoffEntry(props: Props) {
  const scope = useKickoffScope()
  const [session, identify] = useState<{ key: string; id: string }>()
  const context = JSON.stringify([scope, props.seed?.versionId])
  const [open, setOpen] = useState(false)
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  if (!desktop || restricted) return null
  return (
    <>
      <Button type="button" size="xs" variant="outline" onClick={() => setOpen(true)}>
        <Sparkles aria-hidden />
        {l('需求助手', 'Requirements assistant')}
      </Button>
      {open && (
        <Session
          {...props}
          key={context}
          scope={scope}
          close={() => setOpen(false)}
          draftId={session?.key === context ? session.id : undefined}
          onDraftId={(id) => identify({ key: context, id })}
        />
      )}
    </>
  )
}

export function KickoffDock(props: Props & DockOptions) {
  const scope = useKickoffScope()
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  if (!desktop || restricted) return null
  return <Session {...props} embedded key={scope} scope={scope} close={props.onCollapse} dock={props} />
}

function Session(props: Props & { scope: string; close: () => void; dock?: DockOptions }) {
  const w = useWizard(props)
  const { dock, close } = props
  const [page, show] = useState<Page>('chat')
  const [expanded, expand] = useState(false)
  const [edit, setEdit] = useState<{ index: number; text: string }>()
  const [review, setReview] = useState(false)
  if (!w) {
    const text = l('团队或小队已变化，请重新核对', 'Team changed. Check your selection.')
    if (dock)
      return dock.target
        ? createPortal(
            <div className="p-4 text-sm">
              <p>{text}</p>
              {dock.onProperties && (
                <Button type="button" onClick={dock.onProperties}>
                  {l('查看属性', 'Show properties')}
                </Button>
              )}
              <Button type="button" onClick={dock.onCollapse}>
                {l('收起需求助手', 'Collapse assistant')}
              </Button>
            </div>,
            dock.target,
          )
        : null
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent>
          <DialogTitle>{text}</DialogTitle>
        </DialogContent>
      </Dialog>
    )
  }
  const { d, agent, error, busy, result } = w
  if (w.crewOpen && !result && !w.d.intent && agent) return <CrewDialog wizard={w} onPause={w.pause} />
  const settings = !result && (!agent || page === 'settings')
  const view =
    result || d.intent
      ? 'result'
      : settings
        ? 'settings'
        : page === 'chat' && d.confirmed && !edit
          ? 'summary'
          : page === 'chat' && review && !edit
            ? 'review'
            : page
  const dismiss = () => {
    if (expanded) expand(false)
    else w.dismiss()
  }
  const resetView = () => {
    show('chat')
    setEdit(undefined)
    setReview(false)
  }
  const inline = dock?.placement === 'inline' && !expanded
  const heading = (
    <>
      <Sparkles size={16} aria-hidden />
      {w.title}
    </>
  )
  const inner = (
    <div className={styles.assistant} data-kickoff-view={view} data-inline={inline || undefined}>
      <div className={styles.header}>
        {expanded || !dock ? (
          <DialogTitle className={styles.heading}>{heading}</DialogTitle>
        ) : (
          <strong className={styles.heading}>{heading}</strong>
        )}
        {agent &&
          !result &&
          (page !== 'chat' || edit || view === 'review' ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                if (edit) setEdit(undefined)
                else if (page !== 'chat') show('chat')
                else setReview(false)
              }}
              disabled={busy}
            >
              {l('返回', 'Back')}
            </Button>
          ) : (
            !d.confirmed &&
            !!d.answers.length && (
              <Button type="button" variant="secondary" size="xs" onClick={() => show('history')}>
                <History size={13} />
                {l('已回答', 'Answered')} {d.answers.length}
              </Button>
            )
          ))}
        <div className={styles.tools}>
          {dock &&
            !expanded &&
            (inline ? (
              <Button type="button" size="xs" variant="ghost" onClick={dock.onMove}>
                <PanelRightOpen />
                {l('移至浮窗', 'Float')}
              </Button>
            ) : (
              dock.onProperties && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={dock.onProperties}
                  aria-label={l('查看属性', 'Show properties')}
                >
                  <SlidersHorizontal />
                  <span>{l('属性', 'Properties')}</span>
                </Button>
              )
            ))}
          {!expanded && (
            <Options
              w={w}
              dock={dock}
              show={show}
              expand={() => expand(true)}
              reset={() => {
                resetView()
                w.reset()
              }}
            />
          )}
          {dock && !expanded ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={l('收起需求助手', 'Collapse assistant')}
              onClick={dock.onCollapse}
            >
              <ChevronUp />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={l('关闭', 'Close')}
              disabled={busy && !expanded}
              onClick={dismiss}
            >
              <X />
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div className={styles.error}>
          <ErrorLine message={error} />
        </div>
      )}
      {view === 'result' ? (
        <Result w={w} onOpen={props.onOpen} />
      ) : settings ? (
        <ScrollArea className={styles.scroll}>
          <AgentBinding />
        </ScrollArea>
      ) : page === 'drafts' ? (
        <ScrollArea className={styles.scroll}>
          {w.drafts.map((row) => (
            <Button
              key={row.id}
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                resetView()
                w.switchDraft(row.id)
              }}
            >
              {(row.title || row.original).slice(0, 72)}
            </Button>
          ))}
        </ScrollArea>
      ) : (
        <KickoffSteps
          key={d.id}
          w={w}
          page={page}
          show={show}
          review={review}
          setReview={setReview}
          edit={edit}
          setEdit={setEdit}
          inline={inline}
          onImport={dock?.onImport}
        />
      )}
      {!dock && (
        <div className={styles.exit}>
          <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={dismiss}>
            {result ? l('关闭', 'Close') : l('保存退出', 'Save and close')}
          </Button>
        </div>
      )}
    </div>
  )
  if (dock && !expanded) return dock.target ? createPortal(inner, dock.target) : null
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss()
      }}
    >
      <DialogContent size="lg" className={styles.dialog} showCloseButton={false}>
        {inner}
      </DialogContent>
    </Dialog>
  )
}
