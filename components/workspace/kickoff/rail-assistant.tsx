'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { useCommentOnly } from '@/lib/discussion/permission'
import { label as l } from '@/lib/kickoff/draft'
import { useKickoffScope } from '@/lib/kickoff/storage'
import { useWizard, type Props } from './use-wizard'
import { Options, type Page } from './assistant-options'
import { AgentBinding } from './agent-binding'
import type { FlowStageMode } from './business-panel'
import { CrewDialog } from './crew'
import { KickoffSteps } from './steps'
import { Result } from './result'
import styles from './rail-assistant.module.scss'

export interface RailAssistantProps extends Props {
  headerActionsTarget?: HTMLElement | null
  onSaved?: () => void
  onSwitchToProperties?: () => void
  flowMode?: FlowStageMode
  onFlowModeChange?: (next: FlowStageMode) => void
  onImport?: () => void
  onConfirmedChange?: (confirmed: boolean) => void
}

export function RailAssistant(props: RailAssistantProps) {
  const scope = useKickoffScope()
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  if (!desktop || restricted) return null
  return <RailSession {...props} embedded key={scope + ':' + (props.issue?.id ?? 'new')} scope={scope} />
}

function RailSession(props: RailAssistantProps & { scope: string }) {
  const { headerActionsTarget, onSaved, onSwitchToProperties, flowMode, onFlowModeChange, onImport, onConfirmedChange } = props
  const w = useWizard({ ...props, close: () => undefined, onSaved })
  const [page, show] = useState<Page>('chat')
  const [edit, setEdit] = useState<{ index: number; text: string }>()
  const [review, setReview] = useState(false)
  const confirmed = !!w?.d.confirmed
  useEffect(() => { onConfirmedChange?.(confirmed) }, [confirmed, onConfirmedChange])

  if (!w) {
    return (
      <div className={styles.rail}>
        <div className={styles.scroll}>
          <p>{l('团队或小队已变化，请重新核对。', 'Team changed. Check your selection.')}</p>
          {onSwitchToProperties && (
            <Button type="button" size="sm" variant="outline" onClick={onSwitchToProperties}>
              {l('查看属性', 'Show properties')}
            </Button>
          )}
        </div>
      </div>
    )
  }

  const { d, agent, error, busy, result } = w
  if (w.crewOpen && !result && !d.intent && agent) return <CrewDialog wizard={w} onPause={w.pause} />

  const settings = !result && (!agent || page === 'settings')
  const view = result || d.intent
    ? 'result'
    : settings
      ? 'settings'
      : page === 'chat' && d.confirmed && !edit
        ? 'summary'
        : page === 'chat' && review && !edit
          ? 'review'
          : page

  const resetView = () => {
    show('chat')
    setEdit(undefined)
    setReview(false)
  }

  const showBack = !!(agent && !result && (page !== 'chat' || edit || view === 'review'))
  const showAnswered = !!(agent && !result && !showBack && !d.confirmed && d.answers.length)

  const headerControls = (
    <div className={styles.headerActions}>
      {showBack ? (
        <button
          type="button"
          className={styles.metaPill}
          disabled={busy}
          onClick={() => {
            if (edit) setEdit(undefined)
            else if (page !== 'chat') show('chat')
            else setReview(false)
          }}
        >
          <ArrowLeft size={12} aria-hidden />
          {l('返回', 'Back')}
        </button>
      ) : showAnswered ? (
        <button type="button" className={styles.metaPill} onClick={() => show('history')}>
          <History size={12} aria-hidden />
          {l('已回答', 'Answered')} {d.answers.length}
        </button>
      ) : null}
      <Options
        w={w}
        dock={{
          target: null,
          placement: 'floating',
          rail: true,
          onMove: () => undefined,
          onCollapse: () => undefined,
          onImport,
        }}
        show={show}
        reset={() => {
          resetView()
          w.reset()
        }}
      />
    </div>
  )

  return (
    <div className={styles.rail} data-kickoff-view={view}>
      {headerActionsTarget
        ? createPortal(headerControls, headerActionsTarget)
        : (
          <div className={styles.selfHeader}>
            <strong>{w.title}</strong>
            <div className="ms-auto">{headerControls}</div>
          </div>
        )}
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
          rail
          onImport={onImport}
          onSwitchToProperties={onSwitchToProperties}
          flowMode={flowMode}
          onFlowModeChange={onFlowModeChange}
        />
      )}
    </div>
  )
}
