import type { Editor } from '@tiptap/core'
import { ChevronUp, MessagesSquare, PanelRightOpen, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { useCommentOnly } from '@/lib/discussion/permission'
import { t } from '@/lib/i18n'
import { label as l } from '@/lib/kickoff/draft'
import { discardDraft, readDraft, useKickoffScope } from '@/lib/kickoff/storage'
import type { RequirementType } from '@/lib/requirement-type'
import { KickoffDock } from '../kickoff/entry'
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
  const [inline, setInline] = useState(false)
  const [folded, setFolded] = useState(false)
  const [properties, setProperties] = useState(false)
  const [collapsed, setCollapsed] = useState<boolean>()
  const [floatingNode, setFloating] = useState<HTMLDivElement | null>(null)
  const [inlineNode, setInlineNode] = useState<HTMLDivElement | null>(null)
  const station = useRef<HTMLDivElement>(null)
  const editor = useRef<Editor | null>(null)
  const region = useId()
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

  function focus(inBody = false) {
    requestAnimationFrame(() => {
      const host = inBody ? inlineNode?.parentElement : station.current
      if (inBody) host?.scrollIntoView({ block: 'nearest' })
      host?.querySelector<HTMLElement>('[data-panel-focus]:not([hidden]), [data-assistant-host]:not([hidden])')
        ?.focus({ preventScroll: true })
    })
  }
  function toggle(open: boolean, props = properties) {
    setProperties(props)
    setCollapsed(!open)
    focus()
  }
  function move() {
    setInline(!inline)
    setFolded(false)
    setProperties(!inline)
    setCollapsed(!inline && compact)
    focus(!inline)
  }
  function collapse() {
    if (!inline) toggle(false)
    else {
      setFolded(true)
      focus(true)
    }
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
      document.querySelector('[role=dialog],[role=listbox],[role=menu]')) return
    if (inline && !folded && inlineNode?.contains(event.target as Node)) {
      event.preventDefault()
      collapse()
    } else if (modal || (!closed && station.current?.contains(event.target as Node))) {
      event.preventDefault()
      toggle(false)
    }
  }

  const dock = enabled && <KickoffDock key={epoch} seed={{ ...draft, direction, plannedDate }} links={links}
    target={active ? (inline ? inlineNode : floatingNode) : null} placement={inline ? 'inline' : 'floating'}
    onMove={move} onCollapse={collapse} onProperties={inline ? undefined : () => toggle(true, true)}
    onImport={locked ? undefined : onImport} onOpen={id => { reset(); onOpen(id) }}
    onDraft={apply} onBusy={setBusy} draftId={assistantId} onDraftId={setAssistantId} />

  const slot = enabled && <div className={styles.inline} hidden={!inline} inert={blocked}>
    <div data-assistant-host="" tabIndex={-1} hidden={folded} ref={setInlineNode} />
    {folded && <div className={styles.folded}>
      <Button type="button" data-panel-focus="" size="xs" variant="ghost" aria-expanded={false}
        onClick={() => { setFolded(false); focus(true) }}>
        <Sparkles aria-hidden />{l('需求澄清', 'Clarification')}<ChevronUp aria-hidden />
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={move}>
        <PanelRightOpen aria-hidden />{l('移至浮窗', 'Move to panel')}
      </Button>
    </div>}
  </div>

  function inspector(rail: ReactNode) {
    if (!enabled) return rail
    const title = properties ? t('需求属性') : l('需求助手', 'Requirements assistant')
    const Icon = properties ? SlidersHorizontal : Sparkles
    const chat = !closed && !properties
    const showRail = properties && !closed
    return <>
      {modal && <div className={styles.scrim} aria-hidden onClick={() => toggle(false)} />}
      <div ref={station} className={styles.station} data-tool={properties ? 'properties' : 'chat'}
        data-closed={closed} inert={blocked}>
        <FloatingInspectorTray ariaLabel={title} fillHeight={chat || modal} flush className={styles.tray}>
          {!chat && <div className={styles.bar}>
            {closed ? <Button data-panel-focus="" type="button" variant="ghost" size="xs" aria-expanded={false}
              aria-controls={region} onClick={() => toggle(true)}><Icon aria-hidden />{title}</Button>
              : <h3 data-panel-focus="" tabIndex={-1}><Icon size={16} aria-hidden />{title}</h3>}
            {!inline && (properties ?
              <Button type="button" variant="ghost" size="xs" onClick={() => toggle(true, false)}>
                <MessagesSquare aria-hidden />{l('返回对话', 'Back to chat')}
              </Button> :
              <Button type="button" variant="ghost" size="xs" aria-label={t('属性与创建')} onClick={() => toggle(true, true)}>
                <SlidersHorizontal aria-hidden />{l('属性', 'Properties')}
              </Button>)}
            <Button type="button" variant="ghost" size="icon-sm" aria-controls={region} aria-expanded={!closed}
              title={(closed ? l('展开', 'Expand ') : l('收起', 'Collapse ')) + title} onClick={() => toggle(closed)}>
              <ChevronUp aria-hidden />
            </Button>
          </div>}
          <div id={region} hidden={closed} className={styles.content}>
            <div data-assistant-host="" ref={setFloating} hidden={!chat} tabIndex={-1} />
            <div hidden={!showRail} className={styles.properties}>{rail}</div>
          </div>
        </FloatingInspectorTray>
      </div>
    </>
  }
  return {
    enabled, busy: enabled && busy, locked, submitted, modal, dock, slot, inspector, onKeyDown, onReady,
    canSubmit: !enabled || (properties && !closed),
    snapshot: { assistantId, assistantChecks }, clear, reset,
    showProperties: () => { if (enabled) toggle(true, true) },
    showPaper: () => { if (modal) setCollapsed(true) },
  }
}
