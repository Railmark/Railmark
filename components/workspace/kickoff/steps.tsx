'use client'

import { useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, ChevronRight, CircleCheck, FileInput, PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { acceptanceLines } from '@/lib/kickoff/business'
import { hasDocumentContext, label as l } from '@/lib/kickoff/draft'
import { AssistantAction } from './assistant-action'
import { BusinessFlow } from './business'
import { CriteriaDisclosure } from './criteria-disclosure'
import { Evidence } from './evidence'
import { Review } from './review'
import { Composer, editLabel, EngineLabel, History, type Props } from './thread'
import styles from './assistant.module.scss'
import railStyles from './rail-assistant.module.scss'

function Confirmed({ w, setEdit, setReview, rail, onSwitchToProperties, flowMode, onFlowModeChange }: Props) {
  const { d, busy } = w
  const anchor = useRef<HTMLDivElement>(null)
  const [picked, select] = useState<string>()
  const clauses = acceptanceLines(d.acceptance)
  const resume = d.phase !== 'clarify'
  const locate = (id: string) => {
    select(id)
    requestAnimationFrame(() => {
      const row = anchor.current?.querySelector<HTMLElement>(`[data-row="${id}"]`)
      if (row?.isConnected) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }) }
    })
  }
  return (
    <>
      <div className={rail ? railStyles.scroll : styles.scroll} ref={anchor} tabIndex={0}>
        <h3 className={styles.success}><CircleCheck />{l('需求已确认', 'Requirement confirmed')}</h3>
        <div className={rail ? railStyles.aiText : styles.ask}>
          <p>{resume ? l('已保留上次安排，可以继续核对。', 'Resume your saved arrangements.')
            : l('当前正文已同步更新，可以保存修改或安排开工。', 'Current draft updated. Save changes or plan kickoff.')}</p>
        </div>
        {rail && onFlowModeChange ? (
          <BusinessFlow d={d} auto={w.autoDiagram} scope={w.scope} flowMode={flowMode} onFlowModeChange={onFlowModeChange}
            onLocate={(i) => locate('A' + i)} onLocateCriterion={(i) => locate('C' + i)} />
        ) : (
          <div className={styles.ruleTitle}>
            <strong>{d.answers.length ? l(`澄清回答 · ${d.answers.length} 条`, `Answers · ${d.answers.length}`) : l('已确认的需求', 'Confirmed requirement')}</strong>
            <BusinessFlow d={d} auto={w.autoDiagram} scope={w.scope} onLocate={(i) => locate('A' + i)} onLocateCriterion={(i) => locate('C' + i)} />
          </div>
        )}
        {d.answers.map((a, i) => (
          <button type="button" data-row={'A' + i} key={i} disabled={busy || !!d.request} className={styles.rule}
            data-picked={picked === 'A' + i} aria-label={editLabel(i)} onClick={() => setEdit({ index: i, text: a.answer })}>
            <Tip content={a.question}><span>{a.topic || l(`回答 ${i + 1}`, `Answer ${i + 1}`)}</span></Tip>
            <span>{a.answer}</span>
            <PencilLine className={styles.pencil} size={14} />
          </button>
        ))}
        {!d.answers.length && <p className={styles.summaryTitle}>{d.title}</p>}
        <CriteriaDisclosure items={clauses} picked={picked} defaultOpen={d.answers.length === 0 || clauses.length <= 4}
          onSelect={(i) => locate('C' + i)} />
      </div>
      {!d.request && <p className={rail ? railStyles.safety : styles.safety}>{l('确认开工前，人员和流程都可以调整。', 'You can change people and workflows before kickoff.')}</p>}
      <div className={rail ? railStyles.footerActions : styles.actions}>
        {!d.request && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setReview(false); w.amend() }}>
            {l('继续补充', 'Continue')}
          </Button>
        )}
        {rail && !d.request && (
          w.issue ? (
            <Button type="button" variant="outline" size="sm" isPending={w.activity === 'save'} disabled={busy} onClick={w.saveOnly}>
              {l('保存修改', 'Save')}
            </Button>
          ) : onSwitchToProperties ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSwitchToProperties}>
              {l('转去创建需求', 'Create')}
            </Button>
          ) : null
        )}
        <Button type="button" size="sm" className={rail ? railStyles.footerPush : undefined} disabled={busy} onClick={w.start} aria-haspopup="dialog">
          {resume ? l('继续安排', 'Resume') : l('安排开工', 'Kickoff')}<ArrowUpRight size={14} aria-hidden />
        </Button>
      </div>
    </>
  )
}

export function KickoffSteps(props: Props) {
  const { w, edit, page, review, show, onImport, rail } = props
  const { d, busy, agent } = w
  const sections = d.documentContext?.sections ?? 0
  const canStart = !!(d.original.trim() || hasDocumentContext(d) || d.issueId || d.title.trim())
  if (page === 'proof') {
    return (
      <ScrollArea className={rail ? railStyles.scroll : styles.scroll}>
        <Evidence draft={d} update={w.set} disabled={busy || d.confirmed} managed={w.managed} />
      </ScrollArea>
    )
  }
  if (d.confirmed && !edit) return <Confirmed {...props} />
  if (page === 'history' && !edit) return <History {...props} />
  if (!d.clarified && !edit) {
    if (rail) {
      const quickPrompts = [l('梳理异常与边界', 'Check edge cases'), l('补全验收条件', 'Draft acceptance criteria'), l('检查规则冲突', 'Check rule conflicts')]
      return (
        <>
          <div className={railStyles.scroll}>
            <div className={railStyles.starter}>
              <h3>{l('补充需求澄清', 'Clarify the current draft')}</h3>
              <p>{l('根据当前正文梳理规则与边界条件，确认后可生成业务流程图。',
                'Review rules and edge cases from the current draft, then generate a business flow.')}</p>
              <div className={railStyles.quickWrap}>
                {quickPrompts.map((prompt) => (
                  <button key={prompt} type="button" className={railStyles.quickPill} disabled={busy} onClick={() => w.clarify(prompt)}>{prompt}</button>
                ))}
              </div>
              {!!d.targets.length && (
                <Button type="button" size="xs" variant="ghost" className="self-start" onClick={() => show('proof')}>
                  {l('关联项目', 'Projects')} · {d.targets.length}<ChevronRight size={13} aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <div className={railStyles.composerWell}>
            {sections > 0 && (
              <div className={railStyles.ctxRow}>
                <span className={railStyles.ctxChip}><strong>{l('当前正文', 'Current draft')}</strong> · {sections} {l('节', sections === 1 ? 'section' : 'sections')}</span>
              </div>
            )}
            <textarea rows={2} value={d.original} aria-label={l('需求补充说明', 'Additional note')}
              placeholder={l('想先确认哪部分规则？留空将读取当前正文…', 'What should we clarify? Leave blank to use the current draft…')}
              readOnly={busy} onChange={(e) => w.patch({ original: e.target.value })}
              onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey && canStart && !busy) { e.preventDefault(); w.clarify() } }} />
            <div className={railStyles.wellBar}>
              <button type="button" className={railStyles.engineBtn} onClick={() => show('settings')} disabled={busy} aria-label={l('打开 Agent 设置', 'Agent settings')}>
                <EngineLabel id={agent!.provider} />
              </button>
              <div className={railStyles.wellRight}>
                {onImport && <Button type="button" size="xs" variant="ghost" onClick={onImport} disabled={busy}><FileInput size={13} aria-hidden />{l('导入文档', 'Import')}</Button>}
                <button type="button" data-initial="true" className={railStyles.sendCircle} disabled={!canStart || busy}
                  aria-label={l('开始澄清', 'Clarify')} onClick={() => w.clarify()}>
                  <ArrowUp size={15} aria-hidden />
                </button>
              </div>
            </div>
          </div>
        </>
      )
    }
    return (
      <div className={styles.start}>
        <h3>{l('描述需求', 'Describe a requirement')}</h3>
        <Textarea rows={4} value={d.original} aria-label={l('原始需求', 'Original request')}
          placeholder={l('想解决什么问题？', 'What would you like to solve?')} disabled={busy} onChange={(e) => w.patch({ original: e.target.value })} />
        <div className={styles.actions}>
          {onImport && <Button type="button" size="xs" variant="ghost" onClick={onImport} disabled={busy}><FileInput />{l('导入文档', 'Import')}</Button>}
          <AssistantAction size="sm" disabled={!canStart || busy} pending={w.activity === 'clarify'}
            progress={l('正在澄清…', 'Clarifying…')} onClick={() => w.clarify()}>{l('开始澄清', 'Clarify')}</AssistantAction>
        </div>
      </div>
    )
  }
  if (!edit && review && !d.question && !d.input?.trim()) return <Review {...props} />
  return (
    <>
      <History {...props} />
      {!!d.lookup && !edit && <Button type="button" variant="ghost" size="xs" onClick={() => show('proof')}>{l('项目查证', 'Project evidence')}<ChevronRight /></Button>}
      <Composer {...props} />
    </>
  )
}
