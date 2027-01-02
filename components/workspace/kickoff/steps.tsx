'use client'

import { useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, ChevronRight, CircleCheck, FileInput, PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { acceptanceLines } from '@/lib/kickoff/business'
import { hasDocumentContext } from '@/lib/kickoff/draft'
import { AssistantAction } from './assistant-action'
import { BusinessFlow } from './business'
import { CriteriaDisclosure } from './criteria-disclosure'
import { Evidence } from './evidence'
import { Review } from './review'
import { Composer, editLabel, EngineLabel, History, type Props } from './thread'
import styles from './assistant.module.scss'
import railStyles from './rail-assistant.module.scss'
import { t } from '@/lib/i18n'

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
        <h3 className={styles.success}><CircleCheck />{t('需求已确认')}</h3>
        <div className={rail ? railStyles.aiText : styles.ask}>
          <p>{resume ? t('已保留上次安排，可以继续核对。')
            : t('当前正文已同步更新，可以保存修改或安排执行。')}</p>
        </div>
        {rail && onFlowModeChange ? (
          <BusinessFlow d={d} auto={w.autoDiagram} scope={w.scope} flowMode={flowMode} onFlowModeChange={onFlowModeChange}
            onLocate={(i) => locate('A' + i)} onLocateCriterion={(i) => locate('C' + i)} />
        ) : (
          <div className={styles.ruleTitle}>
            <strong>{d.answers.length ? t('澄清回答 · {0} 条', d.answers.length) : t('已确认的需求')}</strong>
            <BusinessFlow d={d} auto={w.autoDiagram} scope={w.scope} onLocate={(i) => locate('A' + i)} onLocateCriterion={(i) => locate('C' + i)} />
          </div>
        )}
        {d.answers.map((a, i) => (
          <button type="button" data-row={'A' + i} key={i} disabled={busy || !!d.request} className={styles.rule}
            data-picked={picked === 'A' + i} aria-label={editLabel(i)} onClick={() => setEdit({ index: i, text: a.answer })}>
            <Tip content={a.question}><span>{a.topic || t('回答 {0}', i + 1)}</span></Tip>
            <span>{a.answer}</span>
            <PencilLine className={styles.pencil} size={14} />
          </button>
        ))}
        {!d.answers.length && <p className={styles.summaryTitle}>{d.title}</p>}
        <CriteriaDisclosure items={clauses} picked={picked} defaultOpen={d.answers.length === 0 || clauses.length <= 4}
          onSelect={(i) => locate('C' + i)} />
      </div>
      {!d.request && <p className={rail ? railStyles.safety : styles.safety}>{t('开始执行前，人员和流程都可以调整。')}</p>}
      <div className={rail ? railStyles.footerActions : styles.actions}>
        {!d.request && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setReview(false); w.amend() }}>
            {t('继续补充')}
          </Button>
        )}
        {rail && !d.request && (
          w.issue ? (
            <Button type="button" variant="outline" size="sm" isPending={w.activity === 'save'} disabled={busy} onClick={w.saveOnly}>
              {t('保存修改')}
            </Button>
          ) : onSwitchToProperties ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSwitchToProperties}>
              {t('转去创建需求')}
            </Button>
          ) : null
        )}
        <Button type="button" size="sm" className={rail ? railStyles.footerPush : undefined} disabled={busy} onClick={w.start} aria-haspopup="dialog">
          {resume ? t('继续安排') : t('安排执行')}<ArrowUpRight size={14} aria-hidden />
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
      const quickPrompts = [t('梳理异常与边界'), t('补全验收条件'), t('检查规则冲突')]
      return (
        <>
          <div className={railStyles.scroll}>
            <div className={railStyles.starter}>
              <h3>{t('补充需求澄清')}</h3>
              <p>{t('根据当前正文梳理规则与边界条件，确认后可生成业务流程图。')}</p>
              <div className={railStyles.quickWrap}>
                {quickPrompts.map((prompt) => (
                  <button key={prompt} type="button" className={railStyles.quickPill} disabled={busy} onClick={() => w.clarify(prompt)}>{prompt}</button>
                ))}
              </div>
              {!!d.targets.length && (
                <Button type="button" size="xs" variant="ghost" className="self-start" onClick={() => show('proof')}>
                  {t('关联项目')} · {d.targets.length}<ChevronRight size={13} aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <div className={railStyles.composerWell}>
            {sections > 0 && (
              <div className={railStyles.ctxRow}>
                <span className={railStyles.ctxChip}><strong>{t('当前正文')}</strong> · {sections === 1 ? t('1 节') : t('{0} 节', sections)}</span>
              </div>
            )}
            <textarea rows={2} value={d.original} aria-label={t('需求补充说明')}
              placeholder={t('想先确认哪部分规则？留空将读取当前正文…')}
              readOnly={busy} onChange={(e) => w.patch({ original: e.target.value })}
              onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey && canStart && !busy) { e.preventDefault(); w.clarify() } }} />
            <div className={railStyles.wellBar}>
              <button type="button" className={railStyles.engineBtn} onClick={() => show('settings')} disabled={busy} aria-label={t('打开 Agent 设置')}>
                <EngineLabel id={agent!.provider} />
              </button>
              <div className={railStyles.wellRight}>
                {onImport && <Button type="button" size="xs" variant="ghost" onClick={onImport} disabled={busy}><FileInput size={13} aria-hidden />{t('导入文档')}</Button>}
                <button type="button" data-initial="true" className={railStyles.sendCircle} disabled={!canStart || busy}
                  aria-label={t('开始澄清')} onClick={() => w.clarify()}>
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
        <h3>{t('描述需求')}</h3>
        <Textarea rows={4} value={d.original} aria-label={t('原始需求')}
          placeholder={t('想解决什么问题？')} disabled={busy} onChange={(e) => w.patch({ original: e.target.value })} />
        <div className={styles.actions}>
          {onImport && <Button type="button" size="xs" variant="ghost" onClick={onImport} disabled={busy}><FileInput />{t('导入文档')}</Button>}
          <AssistantAction size="sm" disabled={!canStart || busy} pending={w.activity === 'clarify'}
            progress={t('正在澄清…')} onClick={() => w.clarify()}>{t('开始澄清')}</AssistantAction>
        </div>
      </div>
    )
  }
  if (!edit && review && !d.question && !d.input?.trim()) return <Review {...props} />
  return (
    <>
      <History {...props} />
      {!!d.lookup && !edit && <Button type="button" variant="ghost" size="xs" onClick={() => show('proof')}>{t('项目查证')}<ChevronRight /></Button>}
      <Composer {...props} />
    </>
  )
}
