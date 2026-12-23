'use client'

import { t } from '@/lib/i18n'
import { useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { generation, ensureCurrent, scopeKey, subscribeScope } from '@/lib/cloud/scope'
import { syncCloudExecutionSession } from '@/lib/cloud/workflow-auth'
import { useWorkspace } from '@/lib/workspace-store'
import type { Requirement } from '@/lib/mygo'
import { Automation } from '@/lib/mygo-automation'
import { handoffSnapshot } from '@/lib/planning/handoff'
import { products } from '@/lib/orchestration/delivery'
import { resolvePlan } from '@/lib/orchestration/plan'
import { advance, requestFor, start, type Expert } from '@/lib/orchestration/run'
import { toWireDraftRequest, type DraftRequest } from '@/lib/orchestration/draft'
import { readableError } from '@/lib/utils'
import { draftBatch, runBatch, parallelDrafts, staged, waveSize } from '@/lib/orchestration/batch'
import { emptyPending, type Checkpoint, type Pending } from '@/lib/orchestration/checkpoint'
import {
  buildCloudDraftBinding,
  recheckBeforePass,
  useFlushJournal,
  useLocalWorkflowArtifacts,
  useWorkflowRecord,
  workflowEnvironment,
  workflowStorageKeys,
} from './use-workflow-record'
import { enqueue } from '@/lib/orchestration/queue'
import type { Journal } from '@/lib/orchestration/journal'
import { assess } from '@/lib/orchestration/risk'
import { WorkflowCompleted } from './workflow-evidence'
import { WorkflowHistory } from './workflow-history'
import { WorkflowLaunchSettings } from './workflow-launch'
import { nodeOwner, runStatus, workflowPlanLabel } from './workflow-presentation'
import { Button } from '@/components/ui/button'
import { WorkflowProgress } from './workflow-progress'
import { watchExecutionInputs } from './workflow-execution-watch'
import { WorkflowNotice, WorkflowTask } from './workflow-task'
import styles from './workflow.module.scss'

type Props = { requirement: Requirement, readOnly: boolean }

export function RequirementWorkflow(props: Props) {
  const desktop = useIsDesktopRuntime()
  const scope = useTeamStore(scopeKey)
  const activeTeam = useTeamStore(s => s.teams.find(item => item.id === s.activeTeamId))
  const keys = workflowStorageKeys(props.requirement, scope, activeTeam, desktop)
  return <Load key={keys.storage + keys.business + keys.space + ':' + keys.cloudTeamId} {...props} {...keys} />
}

type Keys = ReturnType<typeof workflowStorageKeys>
function Load(props: Props & Keys) {
  const { journals, error } = useWorkflowRecord(props.storage, props.reqKey, props.business, props.lineKey, props.space, props.cloudTeamId)
  if (error || !journals) return <section className={styles.workflow} aria-label={t('人机编排')}>
    <h2>{t('人机编排')}</h2>
    {error ? <WorkflowNotice error={error} fatal="" busy={false} recovery={t('请重新打开需求，或等待其他窗口结束执行。')} /> :
      <p className={styles.muted} role="status">{t('正在读取编排记录…')}</p>}
  </section>
  return <Workflow {...props} {...journals} />
}

function Workflow({ requirement, readOnly, storage, business, cloudTeamId, req, line }: Props & Keys & { req: Journal, line?: Journal }) {
  const team = useTeamStore()
  const cloud = cloudTeamId > 0
  const ctx = { ...team, teamId: team.activeTeamId, cloud, requirement }
  const [defaults, setDefaults] = useState(() => line?.current().policy ?? {})
  const [record, setRecord] = useState<Checkpoint>(req.current)
  const value = record.pending ?? emptyPending
  const { text, evidence, resolutions } = value
  const [error, setError] = useState('')
  const [fatal, fail] = useState('')
  const risk = assess(requirement)
  const stop = useRef(false)
  const mounted = useFlushJournal(req)
  const [batch, setBatch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [migrationConfirmed, setMigrationConfirmed] = useState(false)
  const [loaded, setLoaded] = useState(req)
  if (loaded !== req) {
    setLoaded(req)
    setRecord(req.current())
    setDefaults(line?.current().policy ?? {})
    setError('')
    setMigrationConfirmed(false)
  }
  const desktop = useIsDesktopRuntime()
  const activeTeam = team.teams.find(item => item.id === team.activeTeamId)
  const spaceKey = desktop && activeTeam?.source === 'local' ? activeTeam.spaceKey : undefined
  const { run, policy } = record
  const { probes: localArtifacts, error: artifactProbeError } = useLocalWorkflowArtifacts(desktop, run)
  const step = run?.plan.steps[run.cursor]
  const sequence = run && desktop && !text ? draftBatch(run, team.actors) : []
  const actor = team.actors.find(a => a.id === step?.actorId)
  const locked = !!fatal || readOnly || req.readOnly || busy || requirement.state === 'canceled'
  const env = () => workflowEnvironment(requirement.id)
  const snapshot = useWorkspace(s => s.data && handoffSnapshot(requirement, s.data.requirements))
  const legacy = !!step && typeof run?.plan.workflow === 'number' && !run.plan.explicitReturns
  const stale = legacy || (!!run && snapshot !== run.snapshot)
  let plan: ReturnType<typeof resolvePlan> | undefined, problem: string | undefined
  try { plan = resolvePlan(ctx, defaults, policy) } catch (e) { problem = readableError(e) }

  function attempt(fn: () => void) {
    setError('')
    try { fn() } catch (e) { setError(readableError(e)) }
  }

  function save(next: Checkpoint, debounceMs = 0) {
    void req.save(record, next, '', debounceMs ? { debounceMs } : undefined).catch(e => {
      if (mounted.current) fail(readableError(e))
    })
    setRecord(next)
  }

  function pending(patch: Partial<Pending>) {
    const origin = patch.text === undefined ? value.origin : value.origin === 'bot' || value.origin === 'edited_bot' ? 'edited_bot' : 'human'
    attempt(() => save({ ...record, pending: { ...value, approvedBy: undefined, ...patch, origin } }, cloud ? 500 : 0))
  }

  function submit(action: Parameters<typeof advance>[2]) {
    if (!run) return
    const next = advance(run, env(), action)
    const draft = staged(next)
    save({ ...record, job: undefined, run: next, pending: draft ? { ...emptyPending, text: draft.text, origin: 'bot' } : undefined })
  }

  async function perform(label: string, execute: Parameters<typeof enqueue>[4], prepareWorker = true) {
    if (locked) return
    const token = generation()
    const cancelScope = cloud ? gitScope() : (spaceKey ?? '')
    const scopeController = new AbortController()
    const stopInputs = watchExecutionInputs(run, scopeController)
    const unsubscribeScope = subscribeScope(() => {
      scopeController.abort(new Error(t('工作区已切换，已取消旧操作')))
    })
    setBusy(true)
    setError('')
    try {
      await enqueue(storage, req, label, next => { if (mounted.current) setRecord(next) }, async (commit, control) => {
        ensureCurrent(token)
        scopeController.signal.throwIfAborted()
        if (prepareWorker && cloud && desktop) await syncCloudExecutionSession(cancelScope, cloudTeamId, token)
        control.signal.throwIfAborted()
        return execute(commit, control)
      }, {
        signal: scopeController.signal,
        onCancel: (_err, jobId) => {
          if (desktop && cancelScope) void Automation.cancelWorkflowJob(cancelScope, jobId).catch(() => {})
        },
      })
    } catch (e) {
      if (mounted.current) setError(readableError(e))
      await req.flush().catch(err => { if (mounted.current) fail(readableError(err)) })
    } finally {
      unsubscribeScope()
      stopInputs()
      if (mounted.current) { setBusy(false); setBatch(false) }
    }
  }

  function batchDraft(parallel = false) {
    if (!run || locked) return
    const token = generation()
    stop.current = false
    setBatch(!parallel)
    return perform(parallel ? t('并行专家起草') : t('连续只读起草'), async (commit, control) => {
      const check = () => { ensureCurrent(token); return env() }
      const persist = async (next: typeof run) => {
        const draft = staged(next)
        await commit({ run: next, pending: draft ? { ...emptyPending, text: draft.text, origin: 'bot' } : undefined })
      }
      const invoke = (_p: string, _m: string, _prompt: string, req?: DraftRequest) => {
        const binding = buildCloudDraftBinding(desktop, cloud, cloudTeamId, run, requirement.projects ?? [])
        return Automation.workflowDraft(toWireDraftRequest(req!, spaceKey, cloud, binding, control))
      }
      if (parallel) await parallelDrafts(run, check, invoke, persist, 6, control.signal)
      else await runBatch(run, check, invoke, persist, () => stop.current, control.signal)
    })
  }

  async function confirmLegacySync() {
    if (!req.confirmMigration || busy) return
    setBusy(true)
    setError('')
    try {
      await req.confirmMigration()
      if (mounted.current) {
        setRecord(req.current())
        setMigrationConfirmed(true)
      }
    } catch (e) { if (mounted.current) setError(readableError(e)) }
    finally { if (mounted.current) setBusy(false) }
  }

  async function pass() {
    if (!run || locked) return
    const token = generation()
    const currentProducts = products(run)
    const needsRecheck = (cloud || currentProducts.size > 0) && (step?.slot === 'tester' || step?.slot === 'review')
    if (!needsRecheck) {
      attempt(() => submit({ kind: 'pass', ...value }))
      return
    }
    await perform(t('提交前复核'), async (_commit, control) => {
      const trustedReceipts = await recheckBeforePass(run, cloud, desktop, cloudTeamId, spaceKey, requirement.projects ?? [], token, control)
      if (control.signal.aborted) throw control.signal.reason ?? Error(t('任务已取消'))
      const next = advance(run, env(), { kind: 'pass', ...value, trustedReceipts })
      const draft = staged(next)
      return { run: next, pending: draft ? { ...emptyPending, text: draft.text, origin: 'bot' } : undefined }
    }, false)
  }

  async function draft(expert?: Expert) {
    if (!run || busy) return
    const token = generation()
    return perform(step!.label + ' · 起草', async (commit, control) => {
      const request = requestFor(run, env(), expert)
      let output
      try {
        const binding = buildCloudDraftBinding(desktop, cloud, cloudTeamId, run, requirement.projects ?? [])
        output = await Automation.workflowDraft(toWireDraftRequest(request, spaceKey, cloud, binding, control))
      }
      catch (e) {
        ensureCurrent(token)
        if (control.signal.aborted) throw e
        await commit({ run: advance(run, env(), { kind: 'error', text: readableError(e), expert }) })
        throw e
      }
      ensureCurrent(token)
      if (control.signal.aborted) throw control.signal.reason ?? Error(t('任务已取消'))
      if (JSON.stringify(requestFor(run, env(), expert)) !== JSON.stringify(request)) throw Error(t('节点配置已变化，已丢弃过期建议'))
      const next = advance(run, env(), { kind: 'draft', text: output.output, expert, findings: output.findings, items: output.items })
      const fill = !expert && !text && step?.slot !== 'coder' && step?.slot !== 'tester'
      await commit({
        run: next, pending: {
          ...value, approvedBy: undefined, text: fill ? output.output : text, origin: fill ? 'bot' : value.origin ?? 'human', evidence,
          resolutions: !expert && step?.slot === 'tester' ? {} : resolutions
        }
      })
    })
  }

  const human = actor?.kind === 'human' || step?.slot === 'review' || step?.slot === 'freeze'
  const status = runStatus(record, busy, human, stale, fatal, error)
  const progress = status.tone === 'danger' || stale ? 'failed' : busy ? 'busy' : human || text.trim() ? 'human' : 'active'
  const owner = step ? nodeOwner(step, actor) : ''

  function launch() {
    attempt(() => {
      if (!plan) return
      const next = { policy, run: start(plan, env().snapshot) }
      if (!req.canRestart) return save({ ...next, previous: run ? [...(record.previous ?? []), run] : record.previous })
      setBusy(true)
      void Promise.resolve().then(() => req.save(record, next)).then(() => { if (mounted.current) setRecord(req.current()) },
        e => { if (mounted.current) setError(readableError(e)) }).finally(() => { if (mounted.current) setBusy(false) })
    })
  }

  return <section className={styles.workflow} aria-label={t('人机编排')}>
    <header className={styles.header}>
      <div><h2>{t('人机编排')}</h2>{run && <p>{workflowPlanLabel(run.plan)}{run.revision ? ' · ' + t('确认版本 v{0}', run.revision) : ''}</p>}</div>
      <span className={styles.status} data-tone={status.tone} role="status">
        {status.label}{run && <span className={styles.count}> · {Math.min(run.cursor + 1, run.plan.steps.length)}/{run.plan.steps.length}</span>}
      </span>
    </header>
    {run && <WorkflowProgress plan={run.plan} run={run} actors={team.actors} current={progress}
      waveRunning={busy && record.job?.status === 'running' &&
        ['并行专家起草', t('并行专家起草')].includes(record.job.label)} />}
    {req.notice && !migrationConfirmed && <div className={styles.notice} data-tone="warning" role="status">
      <p>{req.notice}</p>
      {req.confirmMigration && !readOnly && requirement.state !== 'canceled' && <div className={styles.actions}>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={confirmLegacySync}>确认脱敏并同步到云端</Button>
      </div>}
    </div>}
    {stale && <p className={styles.notice} data-tone="warning">
      {t('{0}。可查看历史记录，在「下次启动配置」中重新编排。', legacy ? t('旧画布未记录退回连线') : t('需求已变化'))}
    </p>}
    {step && run && !stale ? <WorkflowTask key={step.id} {...{ run, record, env, perform, value, pending, desktop, spaceKey, cloud, cloudTeamId, localArtifacts, artifactProbeError, busy,
      locked, readOnly, batch, sequence, error, fatal, owner }} actors={team.actors} projects={requirement.projects ?? []}
      canParallel={desktop && !text && waveSize(run) > 1}
      onError={setError}
      onTransfer={fn => attempt(() => save({ ...record, run: fn(), pending: { ...value, approvedBy: undefined } }))}
      onFreeze={() => attempt(() => submit({ kind: 'freeze' }))} onPass={pass}
      onReject={() => attempt(() => submit({ kind: 'reject', text }))}
      onDraft={draft} onBatch={batchDraft} onPause={() => { stop.current = true }} /> :
      <WorkflowNotice {...{ error, fatal, owner, busy }} job={record.job} />}
    {run && !step && <WorkflowCompleted run={run} />}
    <WorkflowHistory run={run} previous={record.previous} journal={req} />
    <WorkflowLaunchSettings {...{ run, plan, problem, locked, cloud, business, requirement, ctx, risk, policy, defaults }}
      canRestart={req.canRestart && !fatal && !readOnly && !busy && requirement.state !== 'canceled'}
      actors={team.actors}
      onPolicyChange={v => attempt(() => save({ ...record, policy: v }))}
      onDefaultsChange={v => attempt(() => {
        if (line) void line.save(line.current(), { policy: v }).catch(e => { if (mounted.current) fail(readableError(e)) })
        setDefaults(v)
      })}
      onLaunch={launch} />
  </section>
}
