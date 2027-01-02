import type { Editor } from '@tiptap/core'
import { ChevronUp, Sparkles } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { useCommentOnly } from '@/lib/discussion/permission'
import { t } from '@/lib/i18n'
import { label as l } from '@/lib/kickoff/draft'
import { discardDraft, readDraft, useKickoffScope } from '@/lib/kickoff/storage'
import type { RequirementType } from '@/lib/requirement-type'
import type { FlowStageMode } from '../kickoff/business-panel'
import { RailAssistant } from '../kickoff/rail-assistant'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { applyAssistantReply, type AssistantFields } from './pool-compose-assistant-document'
import type { PoolDraft } from './pool-compose-draft'
import styles from './pool-compose-island.module.scss'

interface Props {
  form: ReturnType<typeof useRequirementDraft>
  type: RequirementType
  stored?: PoolDraft
  active: boolean
  blocked: boolean
  direction: string
  plannedDate: string
  onOpen: (id: number) => void
  onImport?: () => void
}

export function useComposeIsland({ form, type, stored, active, blocked, direction, plannedDate, onOpen, onImport }: Props) {
  const desktop = useIsDesktopRuntime()
  const commentOnly = useCommentOnly()
  const enabled = desktop && !commentOnly
  const scope = useKickoffScope()
  const [assistantId, setAssistantId] = useState(stored?.assistantId)
  const [assistantChecks, setChecks] = useState(stored?.assistantChecks)
  const [busy, setBusy] = useState(false)
  const [epoch, restart] = useState(0)
  const [compact, setCompact] = useState(false)
  const [tab, setTab] = useState<'properties' | 'chat'>('chat')
  const [collapsed, setCollapsed] = useState<boolean>()
  const [flowMode, setFlowMode] = useState<FlowStageMode>('closed')
  const [confirmed, setConfirmed] = useState(false)
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null)
  const station = useRef<HTMLDivElement>(null)
  const propsTabRef = useRef<HTMLButtonElement>(null)
  const chatTabRef = useRef<HTMLButtonElement>(null)
  const editor = useRef<Editor | null>(null)
  const propsPanelId = useId()
  const chatPanelId = useId()
  const closed = collapsed ?? compact
  const modal = enabled && compact && !closed && !blocked
  const { draft, links, update } = form
  const pending = useRef<AssistantFields | null>(null)

  useLayoutEffect(() => {
    const panel = station.current?.closest('form')
    if (!enabled || !panel) return
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setCompact(entry.contentRect.width <= 760)
    })
    resize.observe(panel)
    return () => resize.disconnect()
  }, [enabled, active])

  function submitted() {
    if (!enabled || !assistantId) return false
    try {
      const row = readDraft(scope, assistantId)
      return !!(row?.request || row?.savedId || row?.intent)
    } catch {
      return true
    }
  }
  const locked = submitted()
  async function clear() {
    if (assistantId && enabled) await discardDraft(scope, assistantId)
  }
  function reset() {
    setAssistantId(undefined)
    setChecks(undefined)
    setConfirmed(false)
    setFlowMode('closed')
    restart(n => n + 1)
  }
  function apply(fields: AssistantFields) {
    if (!editor.current || editor.current.isDestroyed) {
      pending.current = fields
      return
    }
    if (fields.title.trim() && fields.title !== draft.title) update({ title: fields.title })
    setChecks(applyAssistantReply(editor.current, fields, type, assistantChecks))
  }
  function onReady(next: Editor) {
    editor.current = next
    if (!pending.current) return
    const queued = pending.current
    pending.current = null
    apply(queued)
  }

  function openTab(nextTab: 'properties' | 'chat') {
    setTab(nextTab)
    setCollapsed(false)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      document.querySelector('[role=dialog],[role=listbox],[role=menu]')
    ) return
    if (modal || (!closed && station.current?.contains(event.target as Node))) {
      event.preventDefault()
      setCollapsed(true)
    }
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next: 'properties' | 'chat' = event.key === 'Home' ? 'properties'
      : event.key === 'End' ? 'chat' : tab === 'properties' ? 'chat' : 'properties'
    openTab(next)
    requestAnimationFrame(() => (next === 'properties' ? propsTabRef : chatTabRef).current?.focus())
  }

  const reopenControl = enabled && closed ? (
    <button type="button" className={styles.reopenPill} onClick={() => setCollapsed(false)}>
      <Sparkles size={13} aria-hidden />
      {tab === 'chat' ? l('需求助手', 'Assistant') : t('需求属性')}
    </button>
  ) : null

  function inspector(rail: ReactNode, submitFooter?: ReactNode) {
    if (!enabled) return rail
    const isChat = tab === 'chat'
    return (
      <>
        {modal && <div className={styles.scrim} aria-hidden onClick={() => setCollapsed(true)} />}
        <div ref={station} className={styles.dockSlot} data-tool={tab} data-closed={closed} inert={blocked}>
          <FloatingInspectorTray
            ariaLabel={isChat ? l('需求助手', 'Requirements assistant') : t('需求属性')}
            fillHeight
            flush
            className={styles.tray}
          >
            <div className={styles.railHead}>
              <div className={styles.railTabs} role="tablist" aria-label={l('属性与助手', 'Inspector tabs')} onKeyDown={onTabKeyDown}>
                <button
                  ref={propsTabRef}
                  type="button"
                  role="tab"
                  tabIndex={tab === 'properties' ? 0 : -1}
                  className={styles.railTab}
                  aria-selected={tab === 'properties'}
                  aria-controls={propsPanelId}
                  onClick={() => openTab('properties')}
                >
                  {t('需求属性')}
                </button>
                <button
                  ref={chatTabRef}
                  type="button"
                  role="tab"
                  tabIndex={tab === 'chat' ? 0 : -1}
                  className={styles.railTab}
                  aria-selected={tab === 'chat'}
                  aria-controls={chatPanelId}
                  onClick={() => openTab('chat')}
                >
                  {l('需求助手', 'Assistant')}
                </button>
              </div>
              <div className={styles.railRight}>
                <div ref={setActionsTarget} hidden={!isChat} />
                <Tip content={l('收起面板', 'Collapse panel')}>
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={l('收起面板', 'Collapse panel')} onClick={() => setCollapsed(true)}>
                    <ChevronUp size={15} aria-hidden />
                  </Button>
                </Tip>
              </div>
            </div>
            <div className={styles.content}>
              <div id={chatPanelId} role="tabpanel" hidden={!isChat} className={styles.content}>
                {active && (
                  <RailAssistant
                    key={epoch}
                    seed={{ ...draft, direction, plannedDate }}
                    links={links}
                    headerActionsTarget={isChat ? actionsTarget : null}
                    onSwitchToProperties={() => openTab('properties')}
                    onImport={locked ? undefined : onImport}
                    onOpen={id => { reset(); onOpen(id) }}
                    onDraft={apply}
                    onBusy={setBusy}
                    draftId={assistantId}
                    onDraftId={setAssistantId}
                    flowMode={flowMode}
                    onFlowModeChange={setFlowMode}
                    onConfirmedChange={setConfirmed}
                  />
                )}
              </div>
              <div id={propsPanelId} role="tabpanel" hidden={isChat} className={styles.properties}>{rail}</div>
            </div>
            {!closed && submitFooter}
          </FloatingInspectorTray>
        </div>
      </>
    )
  }

  return {
    enabled, busy: enabled && busy, locked, submitted, modal, scope, flowMode, setFlowMode, confirmed, tab, closed,
    reopenControl, inspector, onKeyDown, onReady,
    canSubmit: !enabled || !locked,
    snapshot: { assistantId, assistantChecks }, clear, reset,
    showProperties: () => { if (enabled) openTab('properties') },
    showPaper: () => { if (modal) setCollapsed(true) },
  }
}
