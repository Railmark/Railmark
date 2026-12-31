'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, MessageSquareText, PencilLine } from 'lucide-react'
import { AssistantAction } from './assistant-action'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import type { WizardState } from './use-wizard'
import styles from './assistant.module.scss'

type Edit = { index: number; text: string }
export interface Props {
  w: WizardState
  edit?: Edit
  setEdit: (next?: Edit) => void
  page: string
  show: (page: 'chat' | 'history' | 'proof' | 'settings') => void
  review: boolean
  setReview: (yes: boolean) => void
  inline?: boolean
  onImport?: () => void
}

function Provider({ id }: { id: string }) {
  const engine = id === 'codex' || id === 'claude' ? id : 'custom'
  return (
    <>
      <BotEngineIcon engine={engine} className="size-4" />
      {id === 'codex' ? 'Codex' : id === 'claude' ? 'Claude Code' : id.replace(/^api:/, '')}
    </>
  )
}

export function Source({ d }: { d: Draft }) {
  return (
    <div className={styles.source}>
      <small>{l('原始需求', 'Original request')}</small>
      <p>{d.original}</p>
    </div>
  )
}

export function editLabel(i: number) {
  return l(`修改第 ${i + 1} 条`, `Edit rule ${i + 1}`)
}
function EditAction({ i, onEdit, disabled }: { i: number; onEdit: () => void; disabled: boolean }) {
  return (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      disabled={disabled}
      aria-label={editLabel(i)}
      className={styles.pencil}
      onClick={onEdit}
    >
      <PencilLine aria-hidden />
    </Button>
  )
}

export function History({ w, inline, edit, setEdit, page }: Props) {
  const { d, busy, agent } = w
  const log = useRef<HTMLDivElement>(null)
  const [above, jump] = useState(false)
  const full = page === 'history'
  useEffect(() => {
    const el = log.current
    if (el && !full) el.scrollTop = el.scrollHeight
  }, [full, d.answers.length, d.question, edit])
  const offset = inline && !full ? Math.max(0, d.answers.length - 1) : 0
  const current = edit ? d.answers[edit.index]?.question : d.question
  const icon = (
    <BotEngineIcon
      engine={agent?.provider === 'claude' ? 'claude' : agent?.provider === 'codex' ? 'codex' : 'custom'}
      className="size-4"
    />
  )
  return (
    <div className={styles.chat}>
      <div
        className={styles.scroll}
        ref={log}
        role="region"
        aria-label={l('需求对话', 'Conversation')}
        tabIndex={0}
        onScroll={({ currentTarget: el }) => jump(el.scrollHeight - el.scrollTop - el.clientHeight > 60)}
      >
        {!edit && (
          <>
            {!offset && <Source d={d} />}
            {d.answers.slice(offset).map((a, n) => {
              const i = n + offset
              return (
                <div className={styles.turn} key={i}>
                  {a.question && (
                    <div className={styles.ask}>
                      {icon}
                      <p>{a.question}</p>
                    </div>
                  )}
                  <div className={styles.reply}>
                    <EditAction i={i} disabled={busy} onEdit={() => setEdit({ index: i, text: a.answer })} />
                    <p>{a.answer}</p>
                  </div>
                </div>
              )
            })}
          </>
        )}
        {!full && (
          <div className={styles.ask}>
            {icon}
            <p>
              {current ||
                (edit
                  ? l('补充说明', 'Additional note')
                  : busy
                    ? l('正在整理需求…', 'Preparing the draft…')
                    : l('可以核对需求，或继续补充验收规则。', 'Review the draft or add more criteria.'))}
            </p>
          </div>
        )}
        {!edit && !full && d.assumption && (
          <p className={styles.note}>
            {l('待核实，未纳入需求', 'Unverified, not included')} · {d.assumption}
          </p>
        )}
      </div>
      {above && !full && (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          className={styles.jump}
          onClick={() => {
            const el = log.current
            if (el) el.scrollTop = el.scrollHeight
          }}
        >
          {l('回到最新', 'Latest')}
        </Button>
      )}
    </div>
  )
}

export function Composer({ w, edit, setEdit, show, setReview }: Props) {
  const { d, busy, agent, patch, clarify, reviseAnswer } = w
  const [suggest, offer] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const text = edit ? edit.text : d.input || ''
  const canReview = !edit && !d.question && !text.trim()
  const change = (value: string) => (edit ? setEdit({ ...edit, text: value }) : patch({ input: value }))
  const send = () => {
    if (!text.trim() || busy) return
    if (edit)
      reviseAnswer(edit.index, text, () => {
        setEdit()
        show('chat')
      })
    else clarify()
  }
  useEffect(() => {
    if (!busy) input.current?.focus({ preventScroll: true })
  }, [busy, edit?.index])
  return (
    <div className={styles.composer}>
      <textarea
        ref={input}
        rows={2}
        aria-label={edit ? l('修改回答', 'Edit answer') : l('补充回答', 'Answer')}
        value={text}
        placeholder={edit ? l('修改回答…', 'Update your answer…') : l('回复或补充说明…', 'Reply or add details…')}
        readOnly={busy}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            send()
          }
        }}
      />
      <div className={styles.controls}>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => show('settings')}
          disabled={busy}
          aria-label={l('打开 Agent 设置', 'Agent settings')}
        >
          <Provider id={agent!.provider} />
        </Button>
        <div className={styles.tools}>
          {edit ? (
            <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setEdit()}>
              {l('取消', 'Cancel')}
            </Button>
          ) : d.question ? (
            !!d.suggestions?.length && (
              <Popover open={suggest} onOpenChange={offer}>
                <Button type="button" size="xs" variant="ghost" disabled={busy}>
                  <MessageSquareText />
                  {l('建议回复', 'Suggestions')}
                </Button>
                <PopoverContent side="top" align="end" className="z-50 max-w-xs">
                  <div className={styles.suggestions}>
                    {d.suggestions.map((s) => (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        key={s}
                        onClick={() => {
                          change(text + (text ? ' ' : '') + s)
                          offer(false)
                          requestAnimationFrame(() => input.current?.focus())
                        }}
                      >
                        {s}
                      </Button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            )
          ) : null}
          <AssistantAction
            size="xs"
            disabled={busy || (!canReview && !text.trim())}
            pending={w.activity === 'clarify' || w.activity === 'revise'}
            progress={edit ? l('正在更新…', 'Updating…') : l('正在澄清…', 'Clarifying…')}
            onClick={canReview ? () => setReview(true) : send}
          >
            {canReview ? <>{l('核对草稿', 'Review')}<ArrowRight /></> : (
              <>{edit ? l('保存修改', 'Save') : l('发送', 'Send')}<ArrowUp /></>
            )}
          </AssistantAction>
        </div>
      </div>
    </div>
  )
}
