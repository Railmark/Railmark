import { t } from '@/lib/i18n'
import type { Journal } from '@/lib/orchestration/journal'
import { WorkflowArchives } from './workflow-archives'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { displayDate } from '@/lib/workspace-data'
import { clauses, type Entry, type Run } from '@/lib/orchestration/run'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { WorkflowDetails, WorkflowRaw, WorkflowText } from './workflow-parts'
import { eventNames, verdictNames, workflowPlanLabel, workflowStepLabel } from './workflow-presentation'
import styles from './workflow.module.scss'
import history from './workflow-history.module.scss'

const pageSize = 12

function HistoryEntry({ entry, retry }: { entry: Entry, retry: boolean }) {
  const { step, by, kind, at } = entry
  const event = kind === 'pass' && step.slot === 'review' ? t('验收通过') :
    kind === 'verify' ? entry.check?.status === 'passed' ? t('独立验证通过') :
      entry.check?.status === 'failed' ? t('独立验证失败') : t('独立验证已记录') : eventNames[kind]
  const tone = kind === 'error' || entry.check?.status === 'failed' ? 'danger' :
    kind === 'reject' || kind === 'proposal' ? 'warning' :
      kind === 'pass' || kind === 'freeze' || entry.check?.status === 'passed' ? 'success' : 'muted'
  return <li>
    <WorkflowDetails className={history.entry} title={<>
      <Tip content={at}><time dateTime={at}>{displayDate(at, 'time') || at}</time></Tip>
      <span className={history.actorEvent}><strong>{workflowStepLabel(step)}</strong><span data-tone={tone}>{retry ? t('{0} · 重试', event) : event}</span></span>
    </>} meta={<>{by !== step.label && <span>{by} · </span>}{t('第 {0} 轮', entry.round)}</>}>
      {entry.text && (kind === 'verify' || kind === 'error' ?
        <WorkflowRaw text={entry.text} label={kind === 'error' ? t('复制失败信息') : t('复制验证输出')} /> :
        <WorkflowText text={entry.text} label={t('事件内容')} bounded />)}
      {entry.findings?.map(f => <p key={f.id}><strong>{f.id} · {verdictNames[f.verdict]}</strong> · {f.reason}</p>)}
      {Object.entries(entry.resolutions ?? {}).map(([id, result]) => <p key={id}>{id} · {t('人工裁定')} · {result}</p>)}
      {Object.entries(entry.evidence ?? {}).map(([id, result]) => <p key={id}>{id} · {result}</p>)}
      {entry.product && <p className={styles.muted}>{[entry.product.result.directory || entry.product.result.artifact, entry.product.result.digest].filter(Boolean).join(' · ')}</p>}
      {entry.check && <WorkflowDetails title={t('查看验真记录')} meta={entry.check.digest.slice(0, 10)}>
        {entry.check.diff ? <WorkflowRaw text={entry.check.diff} label={t('复制验真变更')} /> :
          <p className={styles.muted}>{t('云端不存储源码 Diff，请在生成副本的桌面设备查看独立副本')}</p>}
      </WorkflowDetails>}
      {(entry.provider || entry.approvedBy || entry.operatorId) && <p className={styles.muted}>
        {[entry.provider, entry.model, entry.approvedBy && t('审批人 #{0}', entry.approvedBy),
          entry.operatorId && t('操作人 #{0}', entry.operatorId)].filter(Boolean).join(' · ')}
      </p>}
      {entry.text && kind !== 'error' && kind !== 'verify' && <WorkflowDetails title={t('原始记录')}>
        <WorkflowRaw text={entry.text} label={t('复制原始记录')} />
      </WorkflowDetails>}
    </WorkflowDetails>
  </li>
}

function HistoryRun({ run, current }: { run: Run, current: boolean }) {
  const [limit, setLimit] = useState(pageSize)
  const id = useId()
  const viewport = useRef<HTMLDivElement>(null)
  const nextFocus = useRef<number>(-1)
  useLayoutEffect(() => {
    const container = viewport.current
    const start = nextFocus.current
    if (start < 0 || !container) return
    const row = container.querySelectorAll<HTMLElement>('ol > li > details > summary')[start]
    if (!row) return
    nextFocus.current = -1
    row.focus({ preventScroll: true })
    container.scrollTop += row.getBoundingClientRect().top - container.getBoundingClientRect().top
  }, [limit])
  const kinds = new Map<string, Entry['kind']>()
  const sorted = run.log.map((entry, i) => {
    const key = JSON.stringify([entry.step.id, entry.round])
    const retry = kinds.get(key) === 'error'
    kinds.set(key, entry.kind)
    return { entry, i, retry }
  }).sort((a, b) => b.entry.at.localeCompare(a.entry.at) || b.i - a.i)
  return <WorkflowDetails title={current ? t('当前运行') : t('历史运行')} meta={workflowPlanLabel(run.plan) + ' · ' + t('{0} 条记录', run.log.length)} defaultOpen={current}>
    <div className={styles.metaRow}>
      <span>{t('最新在前')}</span>
      {run.revision && <span>{t('确认版本 v{0}', run.revision)}</span>}
    </div>
    {!!clauses(run.snapshot).length && <WorkflowDetails title={t('本次验收条件')}>
      {clauses(run.snapshot).map(c => <p key={c.id}><strong>{c.id}</strong> · {c.text}</p>)}
    </WorkflowDetails>}
    {!sorted.length ? <p className={styles.muted}>{t('暂无节点记录')}</p> :
      <ScrollArea scrollbarSize="thin" viewportProps={{ ref: viewport, id, size: 0, className: history.viewport, tabIndex: 0, 'aria-label': t('按时间倒序排列的运行记录') }}>
        <ol className={history.events}>
          {sorted.slice(0, limit).map(({ entry, i, retry }) => <HistoryEntry key={i} entry={entry} retry={retry} />)}
        </ol>
      </ScrollArea>}
    {sorted.length > limit && <Button type="button" size="xs" variant="ghost" aria-controls={id}
      onClick={() => { nextFocus.current = limit; setLimit(n => n + pageSize) }}>{t('显示更早的 {0} 条记录', Math.min(pageSize, sorted.length - limit))}</Button>}
  </WorkflowDetails>
}

export function WorkflowHistory({ run, previous = [], journal }: { run?: Run, previous?: Run[], journal?: Journal }) {
  if (!run && !previous.length && !journal?.archives && !journal?.localHistory) return null
  const count = (run?.log.length ?? 0) + previous.reduce((n, item) => n + item.log.length, 0)
  return <WorkflowDetails title={t('运行记录')} meta={t('{0} 条记录', count)} className={styles.sectionDisclosure}>
    {journal && (journal.archives || journal.localHistory) && <WorkflowArchives journal={journal} render={r =>
      <>{[...(r.previous ?? []), ...(r.run ? [r.run] : [])].map((item,i) => <HistoryRun key={i} run={item} current={false} />)}</>} />}
    {run && <HistoryRun key={previous.length} run={run} current={!journal?.readOnly} />}
    {previous.map((item, i) => ({ item, i })).reverse().map(({ item, i }) =>
      <HistoryRun key={i} run={item} current={false} />)}
  </WorkflowDetails>
}
