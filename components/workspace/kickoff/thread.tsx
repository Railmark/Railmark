'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, FileInput, PencilLine } from 'lucide-react'
import { AssistantAction } from './assistant-action'
import { Button } from '@/components/ui/button'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import { ClaudeGlyph, OpenAIGlyph } from '../team/bot-engine-glyphs'
import type { FlowStageMode } from './business-panel'
import type { WizardState } from './use-wizard'
import styles from './assistant.module.scss'
import railStyles from './rail-assistant.module.scss'

type Edit = { index: number; text: string }
export interface Props {
  w: WizardState; edit?: Edit; setEdit: (next?: Edit) => void; page: string
  show: (page: 'chat' | 'history' | 'proof' | 'settings') => void
  review: boolean; setReview: (yes: boolean) => void; inline?: boolean; rail?: boolean
  onImport?: () => void; onSwitchToProperties?: () => void
  flowMode?: FlowStageMode; onFlowModeChange?: (next: FlowStageMode) => void
}

export function EngineLabel({ id }: { id: string }) {
  const name = id === 'codex' ? 'Codex' : id === 'claude' ? 'Claude Code' : id.replace(/^api:/, '')
  return (
    <>
      {id === 'claude' ? <ClaudeGlyph className="size-3.5 shrink-0" /> : <OpenAIGlyph className="size-3.5 shrink-0" />}
      <span className="truncate">{name}</span>
    </>
  )
}

export function Source({ d }: { d: Draft }) {
  if (!d.original.trim()) return null
  return <div className={styles.source}><small>{l('原始描述', 'Original note')}</small><p>{d.original}</p></div>
}

export const editLabel = (i: number) => l(`修改第 ${i + 1} 条`, `Edit rule ${i + 1}`)

function EditAction({ i, onEdit, disabled }: { i: number; onEdit: () => void; disabled: boolean }) {
  return (
    <Button type="button" size="icon-xs" variant="ghost" disabled={disabled} aria-label={editLabel(i)}
      className={styles.pencil} onClick={onEdit}>
      <PencilLine aria-hidden />
    </Button>
  )
}

export function History({ w, inline, rail, edit, setEdit, page }: Props) {
  const { d, busy } = w
  const log = useRef<HTMLDivElement>(null)
  const [above, jump] = useState(false)
  const full = page === 'history'
  useEffect(() => { const el = log.current; if (el && !full) el.scrollTop = el.scrollHeight }, [full, d.answers.length, d.question, edit])
  const offset = inline && !full ? Math.max(0, d.answers.length - 1) : 0
  const current = edit ? d.answers[edit.index]?.question : d.question
  return (
    <div className={styles.chat}>
      <div className={rail ? railStyles.scroll : styles.scroll} ref={log} role="region"
        aria-label={l('需求对话', 'Conversation')} tabIndex={0}
        onScroll={({ currentTarget: el }) => jump(el.scrollHeight - el.scrollTop - el.clientHeight > 60)}>
        {!edit && (
          <>
            {!offset && <Source d={d} />}
            {d.answers.slice(offset).map((a, n) => {
              const i = n + offset
              return (
                <div className={rail ? undefined : styles.turn} key={i}>
                  {a.question && <div className={rail ? railStyles.aiText : styles.ask}><p>{a.question}</p></div>}
                  <div className={rail ? railStyles.userBubble : styles.reply}>
                    <EditAction i={i} disabled={busy} onEdit={() => setEdit({ index: i, text: a.answer })} />
                    <p>{a.answer}</p>
                  </div>
                </div>
              )
            })}
          </>
        )}
        {!full && (
          <div className={rail ? railStyles.aiText : styles.ask}>
            <p>
              {current || (edit ? l('补充说明', 'Additional note')
                : busy ? l('正在整理当前正文…', 'Preparing current draft…')
                  : l('可以核对当前正文，或继续补充验收规则。', 'Review the current draft or add more criteria.'))}
            </p>
          </div>
        )}
        {!edit && !full && d.assumption && (
          <p className={styles.note}>{l('待核实，未纳入当前正文', 'Unverified, not included')} · {d.assumption}</p>
        )}
      </div>
      {above && !full && (
        <Button type="button" variant="secondary" size="xs" className={styles.jump}
          onClick={() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }}>
          {l('回到最新', 'Latest')}
        </Button>
      )}
    </div>
  )
}

export function Composer({ w, edit, setEdit, show, setReview, rail, onImport }: Props) {
  const { d, busy, agent, patch, clarify, reviseAnswer } = w
  const input = useRef<HTMLTextAreaElement>(null)
  const text = edit ? edit.text : d.input || ''
  const canReview = !edit && !d.question && !text.trim()
  const isFollowUp = !edit && !!d.question
  const suggestions = isFollowUp ? (d.suggestions ?? []).slice(0, 3) : []
  const change = (value: string) => (edit ? setEdit({ ...edit, text: value }) : patch({ input: value }))
  const send = (override?: string) => {
    const val = override ?? text
    if (!val.trim() || busy) return
    if (edit) reviseAnswer(edit.index, val, () => { setEdit(); show('chat') })
    else clarify(override)
  }
  useEffect(() => { if (!busy) input.current?.focus({ preventScroll: true }) }, [busy, edit?.index])
  const sections = d.documentContext?.sections ?? 0

  return (
    <>
      {suggestions.length > 0 && (
        <div className={railStyles.suggestionsRow} role="group" aria-label={l('快捷回复', 'Suggested replies')}>
          {suggestions.map((s) => (
            <button key={s} type="button" className={railStyles.sugPill} disabled={busy} onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}
      <div className={rail ? railStyles.composerWell : styles.composer}>
        {rail && !isFollowUp && !edit && sections > 0 && (
          <div className={railStyles.ctxRow}>
            <span className={railStyles.ctxChip}>
              <strong>{l('当前正文', 'Current draft')}</strong> · {sections} {l('节', sections === 1 ? 'section' : 'sections')}
            </span>
          </div>
        )}
        <textarea ref={input} rows={1} aria-label={edit ? l('修改回答', 'Edit answer') : l('补充回答', 'Answer')}
          value={text} placeholder={edit ? l('修改回答…', 'Update your answer…') : l('回复或补充说明…', 'Reply or add details…')}
          readOnly={busy} onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <div className={rail ? railStyles.wellBar : styles.controls}>
          <button type="button" className={railStyles.engineBtn} onClick={() => show('settings')} disabled={busy}
            aria-label={l('打开 Agent 设置', 'Agent settings')}>
            <EngineLabel id={agent!.provider} />
          </button>
          <div className={railStyles.wellRight}>
            {edit ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setEdit()}>{l('取消', 'Cancel')}</Button>
            ) : isFollowUp ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setReview(true)}>{l('跳过并核对', 'Skip & review')}</Button>
            ) : rail && onImport && !d.clarified ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onImport}>
                <FileInput size={13} aria-hidden />{l('导入文档', 'Import')}
              </Button>
            ) : null}
            {canReview ? (
              <AssistantAction size="xs" disabled={busy} pending={w.activity === 'clarify' || w.activity === 'revise'}
                progress={l('正在整理…', 'Updating…')} onClick={() => setReview(true)}>
                {l('核对草稿', 'Review')}<ArrowRight />
              </AssistantAction>
            ) : rail ? (
              <button type="button" className={railStyles.sendCircle} disabled={busy || !text.trim()}
                aria-label={w.activity === 'clarify' ? l('正在澄清…', 'Clarifying…') : w.activity === 'revise' ? l('正在更新…', 'Updating…') : edit ? l('保存修改', 'Save') : l('发送', 'Send')}
                onClick={() => send()}>
                <ArrowUp size={15} aria-hidden />
              </button>
            ) : (
              <AssistantAction size="xs" disabled={busy || !text.trim()}
                pending={w.activity === 'clarify' || w.activity === 'revise'}
                progress={edit ? l('正在更新…', 'Updating…') : l('正在澄清…', 'Clarifying…')}
                onClick={() => send()}>
                {edit ? l('保存修改', 'Save') : l('发送', 'Send')}<ArrowUp />
              </AssistantAction>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
