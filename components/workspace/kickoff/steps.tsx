'use client'

import { useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, ChevronRight, CircleCheck, FileInput, PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { label as l } from '@/lib/kickoff/draft'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import { Evidence } from './evidence'
import { BusinessFlow } from './business'
import { AssistantAction } from './assistant-action'
import { Review } from './review'
import { acceptanceLines } from '@/lib/kickoff/business'
import styles from './assistant.module.scss'

import { History, Composer, editLabel, type Props } from './thread'

function Confirmed({ w, setEdit, setReview }: Props) {
  const { d, busy } = w
  const anchor = useRef<HTMLDivElement>(null)
  const [picked, select] = useState<string>()
  const clauses = acceptanceLines(d.acceptance)
  const resume = d.phase !== 'clarify'
  const locate = (id: string) => {
    const row = anchor.current?.querySelector<HTMLElement>(`[data-row="${id}"]`)
    if (!row) return
    const more = row.closest('details')
    if (more) more.open = true
    select(id)
    requestAnimationFrame(() => {
      if (!row.isConnected) return
      row.focus({ preventScroll: true })
      row.scrollIntoView({ block: 'nearest' })
    })
  }
  const criteria = <ol className={styles.clauses}>
    {clauses.map((text, i) => (
      <li key={i} tabIndex={-1} data-row={'C' + i} data-picked={picked === 'C' + i}>{text}</li>
    ))}
  </ol>
  return (
    <>
      <div className={styles.scroll} ref={anchor} tabIndex={0}>
        <h3 className={styles.success}>
          <CircleCheck />
          {l('需求已确认', 'Requirement confirmed')}
        </h3>
        <div className={styles.ask}>
          <BotEngineIcon
            engine={w.agent?.provider === 'claude' ? 'claude' : w.agent?.provider === 'codex' ? 'codex' : 'custom'}
            className="size-4"
          />
          <p>
            {resume
              ? l('已保留上次安排，可以继续核对。', 'Resume your saved arrangements.')
              : l('草稿已更新。接下来可以安排负责人和交接人。', 'Draft updated. You can now arrange the handoff.')}
          </p>
        </div>
        <div className={styles.ruleTitle}>
          <strong>
            {d.answers.length
              ? l(`澄清回答 · ${d.answers.length} 条`, `Answers · ${d.answers.length}`)
              : l('已确认的需求', 'Confirmed requirement')}
          </strong>
          <BusinessFlow d={d} auto={w.autoDiagram} scope={w.scope}
            onLocate={i => locate('A' + i)} onLocateCriterion={i => locate('C' + i)} />
        </div>
        {d.answers.map((a, i) => (
          <button
            type="button"
            data-row={'A' + i}
            key={i}
            disabled={busy || !!d.request}
            className={styles.rule}
            data-picked={picked === 'A' + i}
            aria-label={editLabel(i)}
            onClick={() => setEdit({ index: i, text: a.answer })}
          >
            <span title={a.question}>{a.topic || l(`回答 ${i + 1}`, `Answer ${i + 1}`)}</span>
            <span>{a.answer}</span>
            <PencilLine className={styles.pencil} size={14} />
          </button>
        ))}
        {!d.answers.length && <p className={styles.summaryTitle}>{d.title}</p>}
        {d.answers.length ? (
          <details className={styles.more}>
            <summary>{l(`验收条件 · ${clauses.length} 条`, `Acceptance criteria · ${clauses.length}`)}</summary>
            {criteria}
          </details>
        ) : (
          criteria
        )}
      </div>
      {!d.request && (
        <p className={styles.safety}>
          {l('确认开工前，人员和流程都可以调整。', 'You can change people and workflows before kickoff.')}
        </p>
      )}
      <div className={styles.actions}>
        {!d.request && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setReview(false)
              w.amend()
            }}
          >
            {l('继续澄清', 'Continue clarifying')}
          </Button>
        )}
        <Button type="button" size="sm" disabled={busy} onClick={w.start} aria-haspopup="dialog">
          {resume ? l('继续安排', 'Resume setup') : l('安排开工', 'Plan kickoff')}
          <ArrowUpRight />
        </Button>
      </div>
    </>
  )
}

export function KickoffSteps(props: Props) {
  const { w, edit, page, review, show, onImport } = props
  const { d, busy } = w
  if (page === 'proof')
    return (
      <ScrollArea className={styles.scroll}>
        <Evidence draft={d} update={w.set} disabled={busy || d.confirmed} managed={w.managed} />
      </ScrollArea>
    )
  if (d.confirmed && !edit) return <Confirmed {...props} />
  if (page === 'history' && !edit) return <History {...props} />
  if (!d.clarified && !edit)
    return (
      <div className={styles.start}>
        <h3>{l('描述需求', 'Describe a requirement')}</h3>
        <Textarea
          rows={4}
          value={d.original}
          aria-label={l('原始需求', 'Original request')}
          placeholder={l('想解决什么问题？', 'What would you like to solve?')}
          disabled={busy}
          onChange={(e) => w.patch({ original: e.target.value })}
        />
        <div className={styles.actions}>
          {onImport && (
            <Button type="button" size="xs" variant="ghost" onClick={onImport} disabled={busy}>
              <FileInput />
              {l('导入文档', 'Import')}
            </Button>
          )}
          <AssistantAction size="sm" disabled={!d.original.trim() || busy} pending={w.activity === 'clarify'}
            progress={l('正在澄清…', 'Clarifying…')} onClick={w.clarify}>
            {l('开始澄清', 'Clarify')}
            <ArrowRight />
          </AssistantAction>
        </div>
        {!!d.targets.length && (
          <Button type="button" size="xs" variant="ghost" onClick={() => show('proof')}>
            {l('关联项目', 'Projects')} · {d.targets.length}
            <ChevronRight />
          </Button>
        )}
      </div>
    )
  if (!edit && review && !d.question && !d.input?.trim()) return <Review {...props} />
  return (
    <>
      <History {...props} />
      {!!d.lookup && !edit && (
        <Button type="button" variant="ghost" size="xs" onClick={() => show('proof')}>
          {l('项目查证', 'Project evidence')}
          <ChevronRight />
        </Button>
      )}
      <Composer {...props} />
    </>
  )
}
