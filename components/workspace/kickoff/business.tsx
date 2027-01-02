'use client'

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, CircleAlert, GitFork, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useAgent } from '@/lib/kickoff/agent'
import { businessRequest, loadBusinessGraph } from '@/lib/kickoff/business-agent'
import type { BusinessGraph } from '@/lib/kickoff/business'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import styles from './business.module.scss'
import panelStyles from './business-panel.module.scss'
import type { FlowStageMode } from './business-panel'

const Canvas = lazy(() => import('./business-canvas'))
type Props = {
  d: Draft; scope: string; auto?: boolean
  onLocate?: (answerIndex: number) => void
  onLocateCriterion?: (index: number) => void
  flowMode?: FlowStageMode
  onFlowModeChange?: (next: FlowStageMode) => void
}
type Request = ReturnType<typeof businessRequest>
type Result = { graph?: BusinessGraph; error?: string }

export function BusinessFlow({ d, scope, auto, onLocate, onLocateCriterion, flowMode, onFlowModeChange }: Props) {
  const agent = useAgent()
  const provider = agent?.provider, ref = agent?.ref
  const prepared = useMemo(() => {
    if (!provider || !ref) return { error: l('请先绑定需求 Agent。', 'Link a requirements Agent first.') }
    try {
      return { request: businessRequest(d, scope, { provider, ref }) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : l('请先核对需求。', 'Review the requirement first.') }
    }
  }, [d, scope, provider, ref])
  const fingerprint = prepared.request?.fingerprint
  // Consent belongs to the snapshot that was just confirmed. A subsequent Agent
  // switch, or an edit while the summary stays mounted, cannot inherit it.
  const [approval, setApproval] = useState({ auto, fingerprint })
  if (auto !== approval.auto) setApproval({ auto, fingerprint })
  if (!d.confirmed) return null
  return <Diagram key={fingerprint || d.id} {...prepared} title={d.title} onLocate={onLocate}
    topics={d.answers.map(answer => answer.topic)} onLocateCriterion={onLocateCriterion}
    flowMode={flowMode} onFlowModeChange={onFlowModeChange}
    auto={!!auto && fingerprint === approval.fingerprint && !d.result && !d.request} />
}

function Diagram({ title, request, error, onLocate, onLocateCriterion, topics, auto, flowMode, onFlowModeChange }: {
  title: string; request?: Request; error?: string; auto: boolean
  topics: (string | undefined)[]; onLocate?: Props['onLocate']; onLocateCriterion?: Props['onLocateCriterion']
  flowMode?: FlowStageMode; onFlowModeChange?: (next: FlowStageMode) => void
}) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<Result>()
  const [attempt, retry] = useState(0)
  // Diagram remounts on a new fingerprint. Staffing edits can recreate the
  // enclosing draft object but must not resubmit an earlier manual retry.
  const [snapshot] = useState(request)
  useEffect(() => {
    if (!snapshot) return
    let current = true
    const mode = attempt ? 'retry' : auto ? 'auto' : 'read'
    loadBusinessGraph(snapshot, mode).then(
      graph => { if (current) setResult({ graph }) },
      error => { if (current) setResult({ error: error.message }) },
    )
    return () => { current = false }
  }, [snapshot, attempt, auto])
  const name = l('业务流程图', 'Business flow')
  const loading = request && !result
  const failure = error || result?.error
  const locate = (callback: Props['onLocate']) => callback && ((index: number) => {
    setOpen(false)
    callback(index)
  })
  const label = loading ? l('正在生成业务流程图', 'Generating business flow')
    : failure ? request ? l('业务流程图生成失败，查看并重试', 'Business flow failed. View and retry')
      : l('业务流程图不可用', 'Business flow unavailable')
    : result?.graph ? l('查看业务流程图', 'View business flow') : name
  const isStageOpen = flowMode && flowMode !== 'closed'
  if (onFlowModeChange) {
    const count = result?.graph?.nodes.length ?? 0
    return (
      <button
        type="button"
        className={panelStyles.linkCard}
        data-active={!!isStageOpen}
        onClick={() => onFlowModeChange(isStageOpen ? 'closed' : 'inline')}
      >
        {loading ? <Spinner color="current" aria-hidden /> : failure ? <CircleAlert aria-hidden /> : <GitFork aria-hidden />}
        <span>
          {loading
            ? l('正在生成业务流程图…', 'Generating business flow…')
            : failure
              ? l('生成失败 · 重试', 'Flow failed · Retry')
              : count
                ? l(`业务流程图 · ${count} 节点`, `Business flow · ${count} ${count === 1 ? 'node' : 'nodes'}`)
                : l('展开业务流程图', 'Open business flow')}
        </span>
        <span className={panelStyles.linkGo}>
          {isStageOpen ? l('收起', 'Hide') : l('展开', 'Open')}
        </span>
      </button>
    )
  }
  return <>
    <Button type="button" variant="ghost" size="xs" className={styles.trigger} aria-haspopup="dialog"
      data-failed={!!failure} aria-label={label} onClick={() => setOpen(true)}>
      {loading ? <Spinner color="current" aria-hidden /> : failure ? <CircleAlert aria-hidden /> : <GitFork aria-hidden />}
      <span aria-live="polite">{failure && request ? l('流程图生成失败 · 重试', 'Diagram failed · Retry') : label}</span>
      {result?.graph && <ArrowUpRight aria-hidden />}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent scroll="inside" className={styles.dialog}>
        <DialogHeader className={styles.header}>
          <DialogTitle>{name}</DialogTitle>
          <OverflowTip className="truncate">{title}</OverflowTip>
        </DialogHeader>
        <section className={styles.graph} aria-label={name}>
          {result?.graph && request ? <Suspense fallback={<Loading />}>
            <Canvas graph={result.graph} rules={request.rules} topics={topics}
              onLocate={locate(onLocate)} onLocateCriterion={locate(onLocateCriterion)} />
          </Suspense> : loading ? <Loading /> :
            <div className={styles.notice}>
              <p role={failure ? 'alert' : 'status'}>{failure || l(
                '将已确认的标题、回答和验收条款发送给已绑定的 Agent，生成业务流程图。',
                'Send the confirmed title, answers and acceptance criteria to your linked Agent to generate the diagram.',
              )}</p>
              {request && <Button type="button" size="sm" onClick={() => {
                setResult(undefined)
                retry(value => value + 1)
              }}>
                {failure && <RotateCw aria-hidden />}
                {failure ? l('重试', 'Retry') : l('生成业务流程图', 'Generate diagram')}
              </Button>}
            </div>}
        </section>
      </DialogContent>
    </Dialog>
  </>
}

function Loading() {
  return <div role="status" className={styles.notice}>
    <Spinner color="current" />{l('正在整理业务流程…', 'Preparing the business flow…')}
  </div>
}
