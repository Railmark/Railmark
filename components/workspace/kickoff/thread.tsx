'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, FileInput, PencilLine } from 'lucide-react'
import { AssistantAction } from './assistant-action'
import { Button } from '@/components/ui/button'
import { type Draft } from '@/lib/kickoff/draft'
import { ClaudeGlyph, OpenAIGlyph } from '../team/bot-engine-glyphs'
import type { FlowStageMode } from './business-panel'
import type { WizardState } from './use-wizard'
import styles from './assistant.module.scss'
import railStyles from './rail-assistant.module.scss'
import { t } from '@/lib/i18n'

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
  return <div className={styles.source}><small>{t('原始描述')}</small><p>{d.original}</p></div>
}

export const editLabel = (i: number) => t('修改第 {0} 条', i + 1)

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
        aria-label={t('需求对话')} tabIndex={0}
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
              {current || (edit ? t('补充说明')
                : busy ? t('正在整理当前正文…')
                  : t('可以核对当前正文，或继续补充验收规则。'))}
            </p>
          </div>
        )}
        {!edit && !full && d.assumption && (
          <p className={styles.note}>{t('待核实，未纳入当前正文')} · {d.assumption}</p>
        )}
      </div>
      {above && !full && (
        <Button type="button" variant="secondary" size="xs" className={styles.jump}
          onClick={() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }}>
          {t('回到最新')}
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
        <div className={railStyles.suggestionsRow} role="group" aria-label={t('快捷回复')}>
          {suggestions.map((s) => (
            <button key={s} type="button" className={railStyles.sugPill} disabled={busy} onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}
      <div className={rail ? railStyles.composerWell : styles.composer}>
        {rail && !isFollowUp && !edit && sections > 0 && (
          <div className={railStyles.ctxRow}>
            <span className={railStyles.ctxChip}>
              <strong>{t('当前正文')}</strong> · {sections === 1 ? t('1 节') : t('{0} 节', sections)}
            </span>
          </div>
        )}
        <textarea ref={input} rows={1} aria-label={edit ? t('修改回答') : t('补充回答')}
          value={text} placeholder={edit ? t('修改回答…') : t('回复或补充说明…')}
          readOnly={busy} onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <div className={rail ? railStyles.wellBar : styles.controls}>
          <button type="button" className={railStyles.engineBtn} onClick={() => show('settings')} disabled={busy}
            aria-label={t('打开 Agent 设置')}>
            <EngineLabel id={agent!.provider} />
          </button>
          <div className={railStyles.wellRight}>
            {edit ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setEdit()}>{t('取消')}</Button>
            ) : isFollowUp ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setReview(true)}>{t('跳过并核对')}</Button>
            ) : rail && onImport && !d.clarified ? (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onImport}>
                <FileInput size={13} aria-hidden />{t('导入文档')}
              </Button>
            ) : null}
            {canReview ? (
              <AssistantAction size="xs" disabled={busy} pending={w.activity === 'clarify' || w.activity === 'revise'}
                progress={t('正在整理…')} onClick={() => setReview(true)}>
                {t('核对草稿')}<ArrowRight />
              </AssistantAction>
            ) : rail ? (
              <button type="button" className={railStyles.sendCircle} disabled={busy || !text.trim()}
                aria-label={w.activity === 'clarify' ? t('正在澄清…') : w.activity === 'revise' ? t('正在更新…') : edit ? t('保存修改') : t('发送')}
                onClick={() => send()}>
                <ArrowUp size={15} aria-hidden />
              </button>
            ) : (
              <AssistantAction size="xs" disabled={busy || !text.trim()}
                pending={w.activity === 'clarify' || w.activity === 'revise'}
                progress={edit ? t('正在更新…') : t('正在澄清…')}
                onClick={() => send()}>
                {edit ? t('保存修改') : t('发送')}<ArrowUp />
              </AssistantAction>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
