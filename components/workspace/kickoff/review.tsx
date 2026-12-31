'use client'

import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Check, PencilLine, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { acceptanceLines } from '@/lib/kickoff/business'
import { label as l } from '@/lib/kickoff/draft'
import { AssistantAction } from './assistant-action'
import { Source, editLabel, type Props } from './thread'
import styles from './assistant.module.scss'
import review from './review.module.scss'

// The hidden text mirror wraps at the same width, including on older WebKit.
// Only the review pane scrolls, even with a multi-line title or a long clause.
function Field({ value, ...props }: ComponentProps<'textarea'> & { value: string }) {
  return (
    <div className={review.field} data-value={value}>
      <textarea {...props} rows={1} value={value} />
      <PencilLine aria-hidden size={14} />
    </div>
  )
}

function Criteria({ w }: Pick<Props, 'w'>) {
  const { d, patch, busy } = w
  const lines = d.acceptance.split(/\r?\n/)
  const container = useRef<HTMLDivElement>(null)
  const focus = useRef<{ row: number; column: number } | null>(null)
  useLayoutEffect(() => {
    if (!focus.current) return
    const { row, column } = focus.current
    focus.current = null
    const field = container.current?.querySelectorAll('textarea')[row]
    field?.focus()
    field?.setSelectionRange(column, column)
  }, [d.acceptance])

  const name = l('验收条件', 'Acceptance criteria')
  const add = () => {
    if (!lines.at(-1)?.trim()) {
      container.current?.querySelectorAll('textarea')[lines.length - 1]?.focus()
      return
    }
    focus.current = { row: lines.length, column: 0 }
    patch({ acceptance: d.acceptance + '\n' })
  }
  return (
    <div ref={container}>
      <div className={review.section}>
        <h4>{name} <span>· {acceptanceLines(d.acceptance).length}</span></h4>
        <Button type="button" size="icon-xs" variant="ghost" disabled={busy} onClick={add}
          title={l('添加验收条件', 'Add criterion')}><Plus /></Button>
      </div>
      {lines.map((line, i) => (
        <Field key={i} disabled={busy} aria-label={lines.length === 1 ? name : name + ' ' + (i + 1)}
          placeholder={l('填写验收条件', 'Enter a criterion')} value={line}
          onChange={({ currentTarget: input }) => {
            const pieces = input.value.split('\n')
            if (pieces.length > 1) {
              const prefix = input.value.slice(0, input.selectionStart).split('\n')
              focus.current = { row: i + prefix.length - 1, column: prefix.at(-1)!.length }
            }
            lines.splice(i, 1, ...pieces)
            patch({ acceptance: lines.join('\n') })
          }}
          onKeyDown={e => {
            const el = e.currentTarget
            if (i === 0 || e.key !== 'Backspace' || e.nativeEvent.isComposing || el.selectionStart || el.selectionEnd) return
            e.preventDefault()
            focus.current = { row: i - 1, column: lines[i - 1].length }
            lines.splice(i - 1, 2, lines[i - 1] + line)
            patch({ acceptance: lines.join('\n') })
          }}
        />
      ))}
    </div>
  )
}

export function Review({ w, setEdit }: Props) {
  const { d, busy, patch } = w
  const blocked = !!d.question || !!d.input?.trim() || !d.title.trim() || !d.acceptance.trim()
  const clauses = acceptanceLines(d.acceptance)
  const same = !!clauses.length && clauses.length === d.answers.length &&
    clauses.every((line, i) => line === d.answers[i].answer.trim())
  const [expanded, expand] = useState(!same)
  const extra = [...new Set(acceptanceLines(d.assumption))].filter(line => !clauses.includes(line))
  const include = () => {
    patch({ assumption: '', acceptance: [d.acceptance.trimEnd(), ...extra].filter(Boolean).join('\n') })
    expand(true)
  }
  return <>
    <ScrollArea className={review.body} viewportProps={{ className: styles.scroll, tabIndex: 0, size: 18 }}>
      <Source d={d} />
      <div className={review.title}>
        <Field aria-label={l('标题', 'Title')} placeholder={l('填写需求标题', 'Enter a title')}
          disabled={busy} value={d.title} onChange={e => patch({ title: e.target.value })} />
      </div>
      {d.answers.map((a, i) => (
        <button key={i} type="button" aria-label={editLabel(i)} disabled={busy}
          className={styles.answer} onClick={() => setEdit({ index: i, text: a.answer })}>
          <span>{a.answer}</span>
          <PencilLine className={styles.pencil} size={14} />
        </button>
      ))}
      {same && !expanded ? (
        <button type="button" className={review.match} onClick={() => expand(true)}>
          {l('验收条件与以上回答一致，单独编辑', 'Criteria match the answers. Edit separately')}
        </button>
      ) : <Criteria w={w} />}
      {!!extra.length && <section className={review.assumption}>
        <h4>{l('待核实 · 不在本次确认范围内', 'Unverified · excluded from confirmation')}</h4>
        <p>{extra.join('\n')}</p>
        <div>
          <Button type="button" size="xs" variant="ghost" disabled={busy}
            onClick={() => patch({ assumption: '' })}>{l('忽略', 'Dismiss')}</Button>
          <Button type="button" size="xs" variant="secondary" disabled={busy}
            onClick={include}><Plus />{l('加入验收条件', 'Add to criteria')}</Button>
        </div>
      </section>}
    </ScrollArea>
    <div className={styles.actions + ' ' + review.footer}>
      <small>{l('确认后生成业务流程图', 'Generate a diagram after confirmation')}</small>
      <AssistantAction size="sm" disabled={blocked || busy} pending={w.activity === 'approve'}
        progress={l('正在确认…', 'Confirming…')} onClick={w.approve}>
        <Check />{l('确认需求', 'Confirm issue')}
      </AssistantAction>
    </div>
  </>
}
