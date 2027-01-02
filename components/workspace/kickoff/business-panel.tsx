'use client'

import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, GitFork, Maximize2, RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Tip } from '@/components/ui/tip'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { useCommentOnly } from '@/lib/discussion/permission'
import type { Requirement } from '@/lib/mygo'
import { useAgent } from '@/lib/kickoff/agent'
import { DIAGRAM_EVENT, type BusinessGraph, type BusinessRule } from '@/lib/kickoff/business'
import {
  businessRequest, issueBusinessRequest, loadBusinessGraph, loadIssueBusinessGraph,
  peekCachedBusinessGraph, type DraftBusinessRequest, type IssueBusinessRequest,
} from '@/lib/kickoff/business-agent'
import { label as l } from '@/lib/kickoff/draft'
import { readDraft, savedFor, useKickoffScope } from '@/lib/kickoff/storage'
import styles from './business-panel.module.scss'

const Canvas = lazy(() => import('./business-canvas'))
export type FlowStageMode = 'closed' | 'inline' | 'full'

type Prepared =
  | { request: DraftBusinessRequest | IssueBusinessRequest; topics: (string | undefined)[]; error?: undefined }
  | { request?: undefined; topics: (string | undefined)[]; error: string }

let diagramTick = 0
function subscribeDiagram(cb: () => void) {
  const onUpdate = () => {
    diagramTick += 1
    cb()
  }
  window.addEventListener('storage', onUpdate)
  window.addEventListener(DIAGRAM_EVENT, onUpdate)
  return () => {
    window.removeEventListener('storage', onUpdate)
    window.removeEventListener(DIAGRAM_EVENT, onUpdate)
  }
}

const useDiagramVersion = () => useSyncExternalStore(subscribeDiagram, () => diagramTick, () => 0)

function usePreparedFlow(issue?: Requirement, draftId?: string): Prepared & { cached?: BusinessGraph; scope: string } {
  const scope = useKickoffScope()
  const agent = useAgent()
  const version = useDiagramVersion()
  const provider = agent?.provider, ref = agent?.ref

  return useMemo(() => {
    void version
    if (!scope) return { scope, topics: [], error: l('工作区加载中。', 'Workspace loading.') }
    const draft = (draftId ? readDraft(scope, draftId) : undefined) ?? (issue ? savedFor(scope, issue.id) : undefined)
    if (!provider || !ref) return { scope, topics: [], error: l('请先在「需求助手」中绑定桌面端 Agent。', 'Link a desktop Agent in the assistant first.') }
    const binding = { provider, ref }
    if (draft?.confirmed && draft.clarified) {
      try {
        const request = businessRequest(draft, scope, binding)
        return { scope, request, cached: peekCachedBusinessGraph(request.key, request.fingerprint, request.rules), topics: draft.answers.map((a) => a.topic) }
      } catch { /* Fall back to existing issue representation when draft is incomplete. */ }
    }
    if (issue) {
      try {
        const request = issueBusinessRequest(issue, scope, binding)
        return { scope, request, cached: peekCachedBusinessGraph(request.key, request.fingerprint, request.rules), topics: [] }
      } catch (err) {
        return { scope, topics: [], error: err instanceof Error ? err.message : l('请先补充验收条件或正文要点。', 'Add acceptance criteria or body notes first.') }
      }
    }
    return { scope, topics: [], error: l('在「需求助手」确认需求后，即可生成业务流程图。', 'Confirm the requirement in the assistant to generate its flow.') }
  }, [scope, issue, draftId, provider, ref, version])
}

export function useFlowSummary(issue?: Requirement, draftId?: string) {
  const { cached, error, request } = usePreparedFlow(issue, draftId)
  return { nodeCount: cached?.nodes.length ?? 0, hasGraph: !!cached, ready: !!request, error }
}

export function BusinessFlowTrigger({ issue, draftId, mode, onModeChange }: {
  issue?: Requirement; draftId?: string; mode: FlowStageMode; onModeChange: (next: FlowStageMode) => void
}) {
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  const { cached } = usePreparedFlow(issue, draftId)
  if (!desktop || restricted) return null
  const nodes = cached?.nodes.length ?? 0
  const next: FlowStageMode = mode === 'closed' ? 'inline' : mode === 'full' ? 'inline' : 'closed'
  return (
    <button type="button" className={styles.trigger} aria-expanded={mode !== 'closed'} data-empty={!nodes} onClick={() => onModeChange(next)}>
      <GitFork aria-hidden />
      <span>{l('业务流程图', 'Business flow')}</span>
      {nodes > 0 && <span className={styles.nodeCount}>· {nodes} {l('节点', nodes === 1 ? 'node' : 'nodes')}</span>}
    </button>
  )
}

export function BusinessFlowStage({ issue, draftId, mode, onModeChange, onSelectCriterion, onSelectAnswer }: {
  issue?: Requirement; draftId?: string; mode: FlowStageMode; onModeChange: (next: FlowStageMode) => void
  onSelectCriterion?: (index: number) => void; onSelectAnswer?: (index: number) => void
}) {
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  const prepared = usePreparedFlow(issue, draftId)
  const fingerprint = prepared.request?.fingerprint
  const [loaded, setLoaded] = useState<{ fp: string; graph?: BusinessGraph; error?: string; loading?: boolean }>()

  useEffect(() => {
    if (mode === 'closed' || !prepared.request || prepared.cached) return
    const req = prepared.request
    let active = true
    const run = req.kind === 'draft' ? loadBusinessGraph(req, 'read') : loadIssueBusinessGraph(req, 'read')
    void run.then(
      (graph) => { if (active && graph) setLoaded({ fp: req.fingerprint, graph }) },
      (err: Error) => { if (active) setLoaded({ fp: req.fingerprint, error: err.message }) },
    )
    return () => { active = false }
  }, [mode, prepared.request, prepared.cached])

  if (!desktop || restricted || mode === 'closed') return null

  const activeLoaded = loaded?.fp === fingerprint ? loaded : undefined
  const graph = prepared.cached ?? activeLoaded?.graph
  const loading = !!activeLoaded?.loading
  const errMsg = activeLoaded?.error ?? (!prepared.request ? prepared.error : undefined)

  function triggerGenerate(retryMode: 'auto' | 'retry') {
    const req = prepared.request
    if (!req) return
    setLoaded({ fp: req.fingerprint, loading: true })
    const run = req.kind === 'draft' ? loadBusinessGraph(req, retryMode) : loadIssueBusinessGraph(req, retryMode)
    void run.then(
      (nextGraph) => setLoaded({ fp: req.fingerprint, graph: nextGraph }),
      (err: Error) => setLoaded({ fp: req.fingerprint, error: err.message }),
    )
  }

  const actions = (
    <>
      {mode !== 'full' && (
        <Tip content={l('独占画布', 'Expand canvas')}>
          <Button type="button" size="xs" variant="ghost" onClick={() => onModeChange('full')}>
            <Maximize2 size={13} aria-hidden />
            <span>{l('独占画布', 'Full canvas')}</span>
          </Button>
        </Tip>
      )}
      <Tip content={l('收起流程图', 'Collapse diagram')}>
        <Button type="button" size="icon-xs" variant="ghost" aria-label={l('收起流程图', 'Collapse diagram')} onClick={() => onModeChange('closed')}>
          <X size={14} aria-hidden />
        </Button>
      </Tip>
    </>
  )

  return (
    <section className={styles.stage} data-mode={mode} data-flow-full={mode === 'full' ? 'true' : undefined} aria-label={l('业务流程图', 'Business flow')}>
      {mode === 'full' && (
        <div className={styles.fullHead}>
          <Button type="button" size="xs" variant="ghost" onClick={() => onModeChange('inline')}>
            <ArrowLeft size={14} aria-hidden />
            {l('返回正文对照', 'Back to draft')}
          </Button>
          <span className={styles.fullHint}>{l('桌面端本地缓存，不写入服务端', 'Cached locally on desktop · not saved to server')}</span>
        </div>
      )}
      <div className={styles.pod}>
        {graph && prepared.request ? (
          <Suspense fallback={<div className={styles.notice} role="status"><Spinner color="current" />{l('加载画布…', 'Loading canvas…')}</div>}>
            <Canvas graph={graph} rules={prepared.request.rules as BusinessRule[]} topics={prepared.topics}
              onLocate={onSelectAnswer} onLocateCriterion={onSelectCriterion} actions={actions} />
          </Suspense>
        ) : loading ? (
          <div className={styles.notice} role="status">
            <Spinner color="current" />
            <strong>{l('正在生成业务流程图…', 'Generating business flow…')}</strong>
            <small>{l('桌面端本地缓存，不写入服务端', 'Cached locally on desktop · not saved to server')}</small>
          </div>
        ) : (
          <div className={styles.notice}>
            <GitFork size={20} aria-hidden />
            <strong>{l('按需生成业务流程图', 'Generate business flow on demand')}</strong>
            <p className={errMsg ? styles.errorText : undefined}>
              {errMsg || l('根据标题和验收条件或正文要点生成业务流程图。', 'Build a flow from the title and criteria or body notes.')}
            </p>
            <span className={styles.localTag}>{l('桌面端本地缓存，不写入服务端', 'Cached locally on desktop · not saved to server')}</span>
            {prepared.request && (
              <Button type="button" size="sm" onClick={() => triggerGenerate(activeLoaded?.error ? 'retry' : 'auto')}>
                {activeLoaded?.error && <RotateCw size={13} aria-hidden />}
                {activeLoaded?.error ? l('重新生成', 'Retry') : l('生成业务流程图', 'Generate flow')}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
