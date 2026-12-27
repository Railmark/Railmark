'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Checkbox } from '@heroui/react/checkbox'
import { Radio } from '@heroui/react/radio'
import { RadioGroup } from '@heroui/react/radio-group'
import { PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { progress, type Question } from '@/lib/collab/questions'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { DecisionHistory, PriorAnswer } from './decision-history'
import { useSession } from './context'
import { readDraft, writeDraft } from './drafts'
import styles from './question-sheet.module.scss'

type Props = { message: CollabMessage, disabled: boolean, readOnly?: boolean }
type Draft = { value: string, previous?: string }

export function QuestionSheet({ message, disabled, readOnly }: Props) {
  const { session, myActorId, answerQuestions } = useSession()
  const { visible, answers, skipped, done } = progress(session, message)
  const active = session.gate?.id === message.id && !done
  const answered = new Map(answers.map(item => [item.id, item.answer]))
  const excluded = new Set(skipped.map(item => item.id))
  const draftKey = JSON.stringify([myActorId, session.id, message.id])
  return <div className={styles.sheet}>
    {!done && !visible.length && <p role="alert">{t('题单格式或依赖关系无效')}</p>}
    {(done || visible.length > 0) && message.questions?.map(row => {
      const answer = answered.get(row.id)
      if (!answer && !excluded.has(row.id) && active) return null
      return <div key={row.id} className={styles.row}>
        <Prompt row={row} />
        <p className={styles.answer}>{answer ?? (excluded.has(row.id) ? t('不适用') : t('未回答'))}</p>
        {answer && <DecisionHistory card={message} row={row} />}
      </div>
    })}
    {active && visible.length > 0 && (readOnly || !answerQuestions
      ? visible.map(row => <div className={styles.row} key={row.id}>
        <Prompt row={row} />
        {row.options && <ul className={styles.options}>
          {row.options.map(option => <li key={option}>{option}</li>)}
        </ul>}
      </div>)
      : <Batch key={draftKey + '.' + answers.length} draftKey={draftKey} rows={visible}
        message={message} disabled={disabled} />)}
  </div>
}

function Prompt({ row }: { row: Question }) {
  return <>
    <div className={styles.title}>
      <strong>{row.question}</strong>
      {row.options && <span>{row.multiple ? t('多选') : t('单选')}</span>}
    </div>
    {row.why && <p className={styles.reason}>{row.why}</p>}
    {row.prior && <div className={styles.prior}><PriorAnswer row={row} /></div>}
  </>
}

function readAnswerDraft(key: string, legacyKey: string, row: Question): Draft {
  const saved = readDraft(key)
  if (!saved) return { value: readDraft(legacyKey) }
  try {
    const draft: Draft = JSON.parse(saved)
    if (typeof draft.value !== 'string') return { value: '' }
    if (row.options && !row.multiple && typeof draft.previous === 'string')
      return { value: draft.value, previous: row.options.includes(draft.previous) ? draft.previous : '' }
    return { value: draft.value }
  } catch { return { value: '' } }
}

function Batch({ draftKey, rows, message, disabled }: Props & { draftKey: string, rows: Question[] }) {
  const { session, answerQuestions, myActorId } = useSession()
  const keyFor = (id: string) => 'railmark.collab.question-draft.' + draftKey + '.' + id
  const legacyKey = (id: string) => 'railmark.collab.questions.' + myActorId + '.' + message.id + '.' + id
  const [drafts, setDrafts] = useState(() => new Map(rows.map(row => [
    row.id, readAnswerDraft(keyFor(row.id), legacyKey(row.id), row),
  ])))
  const answers = rows.map(row => ({ id: row.id, answer: drafts.get(row.id)?.value ?? '' }))
  const incomplete = answers.some(item => !item.answer.trim())

  function save(id: string, draft: Draft) {
    const saved = draft.value || draft.previous !== undefined ? JSON.stringify(draft) : ''
    writeDraft(keyFor(id), saved)
    if (readDraft(keyFor(id)) === saved && readDraft(legacyKey(id))) writeDraft(legacyKey(id), '')
  }

  function update(id: string, draft: Draft) {
    save(id, draft)
    setDrafts(previous => new Map(previous).set(id, draft))
  }

  async function submit() {
    if (!answerQuestions || incomplete || disabled) return
    try {
      await answerQuestions(session.id, message.id, answers)
      for (const row of rows) save(row.id, { value: '' })
    } catch { /* Keep the draft for a retry. */ }
  }

  return <>
    {rows.map((row, index) => <QuestionField key={row.id} row={row} draft={drafts.get(row.id) ?? { value: '' }}
      disabled={disabled} onChange={draft => update(row.id, draft)}>
      {index === rows.length - 1 && <Button size="sm" className={styles.submit}
        disabled={disabled || incomplete || !answerQuestions} onClick={submit}>{t('提交本轮回答')}</Button>}
    </QuestionField>)}
  </>
}

function QuestionField({ row, draft, disabled, onChange, children }: {
  row: Question, draft: Draft, disabled: boolean, onChange: (draft: Draft) => void, children: ReactNode
}) {
  const { value, previous } = draft
  const options = row.options ?? []
  const choicesIn = (text: string) => text.split('\n').map(item => item.trim()).filter(item => options.includes(item))
  const otherAnswers = (text: string) => text.split('\n').filter(item => !options.includes(item.trim())).join('\n')
  const [choices, setChoices] = useState(() => [...new Set(choicesIn(value))])
  const selected = [...new Set(choicesIn(value))]
  const [custom, setCustom] = useState(() => row.multiple ? otherAnswers(value)
    : previous === undefined && options.includes(value.trim()) ? '' : value)
  const [open, setOpen] = useState(!row.options || previous !== undefined || !!custom)
  const trigger = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  function select(option: string) {
    setOpen(false)
    setCustom('')
    onChange({ value: option })
  }

  function editText(text: string) {
    setCustom(text)
    if (!row.multiple) return onChange({ value: text, previous })
    const next = [...new Set([...choices, ...choicesIn(text)])]
    onChange({ value: [...next, otherAnswers(text)].filter(Boolean).join('\n') })
  }

  function toggle(option: string, checked: boolean) {
    const next = checked ? [...selected, option] : selected.filter(item => item !== option)
    const other = otherAnswers(custom)
    setChoices(next)
    setCustom(other)
    onChange({ value: [...next, other].filter(Boolean).join('\n') })
  }

  function edit() {
    if (!row.multiple) onChange({ value: '', previous: value.trim() })
    setOpen(true)
    requestAnimationFrame(() => input.current?.focus())
  }

  function cancel() {
    setOpen(false)
    setCustom('')
    onChange({ value: row.multiple ? choices.join('\n') : previous ?? '' })
    requestAnimationFrame(() => trigger.current?.querySelector('button')?.focus())
  }

  return <div role="group" aria-label={row.question} className={styles.row} data-question-field>
    <Prompt row={row} />
    {row.multiple ? <div className={styles.choices}>
      {options.map(option => <Checkbox key={option} isSelected={selected.includes(option)}
        isDisabled={disabled} onChange={checked => toggle(option, checked)}>
        <Checkbox.Content className={styles.choice}>
          <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
          <span>{option}</span>
        </Checkbox.Content>
      </Checkbox>)}
    </div> : row.options && <RadioGroup className={styles.choices} aria-label={row.question}
      value={!open && options.includes(value.trim()) ? value.trim() : ''} isDisabled={disabled} onChange={select}>
      {options.map(option => <Radio key={option} value={option}>
        <Radio.Content className={styles.choice}>
          <Radio.Control><Radio.Indicator /></Radio.Control>
          <span>{option}</span>
        </Radio.Content>
      </Radio>)}
    </RadioGroup>}
    {open && <Textarea ref={input} rows={2} maxLength={8000} readOnly={disabled} aria-label={row.question}
      value={custom} placeholder={row.multiple ? t('每项一行') : t('填写回答')}
      onChange={event => editText(event.target.value)} />}
    {(row.options || children) && <div className={styles.actions} ref={trigger}>
      {row.options && <Button size="sm" variant="ghost" disabled={disabled} onClick={open ? cancel : edit}>
        {!open && <PencilLine size={14} />}
        {open ? t('取消') : row.multiple ? t('补充其他答案') : t('自行填写')}
      </Button>}
      {children}
    </div>}
  </div>
}
