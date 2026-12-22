'use client'

import { t } from '@/lib/i18n'
import { joinLabels } from '@/lib/i18n/format'
import { useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { generation, ensureCurrent, scopeKey } from '@/lib/cloud/scope'
import { useWorkspace } from '@/lib/workspace-store'
import type { Requirement } from '@/lib/mygo'
import { Automation } from '@/lib/mygo-automation'
import { handoffSnapshot } from '@/lib/planning/handoff'
import { resolvePlan } from '@/lib/orchestration/plan'
import { advance, requestFor, start, type Expert } from '@/lib/orchestration/run'
import { toWireDraftRequest, type DraftRequest } from '@/lib/orchestration/draft'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { draftBatch, runBatch, parallelDrafts, staged, waveSize } from '@/lib/orchestration/batch'
import { emptyPending, type Checkpoint, type Pending } from '@/lib/orchestration/checkpoint'
import { products, recheck } from '@/lib/orchestration/delivery'
import { useWorkflowRecord } from './use-workflow-record'
import { enqueue } from '@/lib/orchestration/queue'
import type { Journal } from '@/lib/orchestration/journal'
import { assess } from '@/lib/orchestration/risk'
import { PolicyEditor } from './workflow-policy'

import { WorkflowAcceptance, RepositoryReceipt, verificationLabel } from './workflow-evidence'
import { WorkflowHistory } from './workflow-history'
import { WorkflowConfirm, WorkflowDetails, WorkflowText } from './workflow-parts'
import { nodeOwner, runStatus, workflowPlanLabel } from './workflow-presentation'
import { WorkflowProgress } from './workflow-progress'
import { WorkflowNotice, WorkflowTask } from './workflow-task'
import styles from './workflow.module.scss'

type Props = { requirement: Requirement, readOnly: boolean }

function environment(id: number) {
  const data = useWorkspace.getState().data
  const req = data?.requirements.find(r => r.id === id)
  if (!data || !req || req.state === 'canceled' || data.versions.some(v => v.id === req.versionId && v.state === 'released'))
    throw Error(t('需求已冻结或不存在'))
  const team = useTeamStore.getState()
  return {
    projects: req.projects, snapshot: handoffSnapshot(req, data.requirements), history: data.planning?.handoffs ?? [],
    actors: team.actors, userId: team.user?.id, cloud: team.teams.find(t => t.id === team.activeTeamId)?.source === 'cloud',
  }
}

export function RequirementWorkflow(props: Props) {
  const scope = useTeamStore(scopeKey)
  const { id, businessLineId, direction } = props.requirement
  const prefix = 'railmark.workflow.v1:' + scope
  const line = businessLineId || direction
  const business = line ? prefix + ':line:' + (businessLineId ? 'id:' : 'name:') + line : ''
  const storage = prefix + ':req:' + id
  const space = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId && t.source === 'local')?.spaceKey) ?? ''
  return <Load key={storage + business} {...props} storage={storage} business={business} space={space} />
}

type Keys = { storage: string, business: string, space: string }
function Load(props: Props & Keys) {
  const { journals, error } = useWorkflowRecord(props.storage, props.business, props.space)
  if (error || !journals) return <section className={styles.workflow} aria-label={t('人机编排')}>
    <h2>{t('人机编排')}</h2>
    {error ? <WorkflowNotice error={error} fatal="" busy={false} recovery={t('请重新打开需求，或等待其他窗口结束执行。')} /> :
      <p className={styles.muted} role="status">{t('正在读取编排记录…')}</p>}
  </section>
  return <Workflow {...props} {...journals} />
}

function Workflow({ requirement, readOnly, storage, business, req, line }: Props & Keys & { req: Journal, line?: Journal }) {
  const team = useTeamStore()
  const ctx = { ...team, teamId: team.activeTeamId, requirement }
  const [defaults, setDefaults] = useState(() => line?.current().policy ?? {})
  const [record, setRecord] = useState<Checkpoint>(req.current)
  const value = record.pending ?? emptyPending
  const { text, evidence, resolutions } = value
  const [error, setError] = useState('')
  const [fatal, fail] = useState('')
  const risk = assess(requirement)
  const stop = useRef(false)
  const [batch, setBatch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(req)
  if (loaded !== req) {
    setLoaded(req)
    setRecord(req.current())
    setDefaults(line?.current().policy ?? {})
    setError('')
  }
  const desktop = useIsDesktopRuntime()
  const activeTeam = team.teams.find(t => t.id === team.activeTeamId)
  const spaceKey = desktop && activeTeam?.source === 'local' ? activeTeam.spaceKey : undefined
  const { run, policy } = record
  const step = run?.plan.steps[run.cursor]
  const sequence = run && desktop && !text ? draftBatch(run, team.actors) : []
  const actor = team.actors.find(a => a.id === step?.actorId)
  const locked = !!fatal || readOnly || busy || requirement.state === 'canceled'
  const env = () => environment(requirement.id)
  const snapshot = useWorkspace(s => s.data && handoffSnapshot(requirement, s.data.requirements))
  const legacy = !!step && typeof run?.plan.workflow === 'number' && !run.plan.explicitReturns
  const stale = legacy || (!!run && snapshot !== run.snapshot)
  let plan: ReturnType<typeof resolvePlan> | undefined, problem: string | undefined
  try { plan = resolvePlan(ctx, defaults, policy) } catch (e) { problem = readableError(e) }

  function attempt(fn: () => void) {
    setError('')
    try { fn() } catch (e) { setError(readableError(e)) }
  }

  function save(next: Checkpoint) {
    void req.save(record, next).catch(e => fail(readableError(e)))
    setRecord(next)
  }

  function pending(patch: Partial<Pending>) {
    attempt(() => save({ ...record, pending: { ...value, approvedBy: undefined, ...patch } }))
  }

  function submit(action: Parameters<typeof advance>[2]) {
    if (!run) return
    const next = advance(run, env(), action)
    const draft = staged(next)
    save({ ...record, job: undefined, run: next, pending: draft ? { ...emptyPending, text: draft.text } : undefined })
  }

  async function perform(label: string, execute: Parameters<typeof enqueue>[4]) {
    if (locked) return
    const token = generation()
    const roster = JSON.stringify(team.actors)
    setBusy(true)
    setError('')
    try {
      await enqueue(storage, req, label, setRecord, async commit => {
        ensureCurrent(token)
        if (JSON.stringify(env().actors) !== roster) throw Error(t('排队期间成员配置已变化，请重新核对'))
        await execute(commit)
      })
    } catch (e) {
      setError(readableError(e))
      await req.flush().catch(err => fail(readableError(err)))
    } finally { setBusy(false); setBatch(false) }
  }

  function batchDraft(parallel = false) {
    if (!run || locked) return
    const token = generation()
    stop.current = false
    setBatch(!parallel)
    return perform(parallel ? t('并行专家起草') : t('连续只读起草'), async commit => {
      const check = () => { ensureCurrent(token); return env() }
      const persist = async (next: typeof run) => {
        const draft = staged(next)
        await commit({ run: next, pending: draft ? { ...emptyPending, text: draft.text } : undefined })
      }
      const invoke = (_p: string, _m: string, _prompt: string, req?: DraftRequest) =>
        Automation.workflowDraft(toWireDraftRequest(req!, spaceKey, activeTeam?.source === 'cloud'))
      if (parallel) await parallelDrafts(run, check, invoke, persist)
      else await runBatch(run, check, invoke, persist, () => stop.current)
    })
  }

  async function pass() {
    if (!run || locked) return
    const token = generation()
    setBusy(true)
    setError('')
    try {
      if (products(run).size && (step?.slot === 'tester' || step?.slot === 'review')) {
        await recheck(run, spaceKey ?? '', Automation.verifyWorkflow)
        ensureCurrent(token)
      }
      submit({ kind: 'pass', ...value })
    } catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }

  async function draft(expert?: Expert) {
    if (!run || busy) return
    const token = generation()
    return perform(step!.label + ' · 起草', async commit => {
      const request = requestFor(run, env(), expert)
      let output
      try { output = await Automation.workflowDraft(toWireDraftRequest(request, spaceKey, activeTeam?.source === 'cloud')) }
      catch (e) {
        ensureCurrent(token)
        await commit({ run: advance(run, env(), { kind: 'error', text: readableError(e), expert }) })
        throw e
      }
      ensureCurrent(token)
      if (JSON.stringify(requestFor(run, env(), expert)) !== JSON.stringify(request)) throw Error(t('节点配置已变化，已丢弃过期建议'))
      const next = advance(run, env(), { kind: 'draft', text: output.output, expert, findings: output.findings, items: output.items })
      const fill = !expert && !text && step?.slot !== 'coder' && step?.slot !== 'tester'
      await commit({
        run: next, pending: {
          ...value, approvedBy: undefined, text: fill ? output.output : text, evidence,
          resolutions: !expert && step?.slot === 'tester' ? {} : resolutions
        }
      })
    })
  }

  const human = actor?.kind === 'human' || step?.slot === 'review' || step?.slot === 'freeze'
  const status = runStatus(record, busy, human, stale, fatal, error)
  const progress = status.tone === 'danger' || stale ? 'failed' : busy ? 'busy' : human || text.trim() ? 'human' : 'active'
  const owner = step ? nodeOwner(step, actor) : ''
  const last = run?.log.findLast(e => e.kind === 'pass' || e.kind === 'freeze')

  function launch() {
    attempt(() => {
      if (!plan) return
      save({ policy, run: start(plan, env().snapshot), previous: run ? [...(record.previous ?? []), run] : record.previous })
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
    {stale && <p className={styles.notice} data-tone="warning">
      {t('{0}。可查看历史记录，在「下次启动配置」中重新编排。', legacy ? t('旧画布未记录退回连线') : t('需求已变化'))}
    </p>}
    {step && run && !stale ? <WorkflowTask key={step.id} {...{ run, record, env, perform, value, pending, desktop, spaceKey, busy,
      locked, readOnly, batch, sequence, error, fatal, owner }} actors={team.actors} projects={requirement.projects ?? []}
      canParallel={desktop && !text && waveSize(run) > 1}
      onError={setError}
      onTransfer={fn => attempt(() => save({ ...record, run: fn(), pending: { ...value, approvedBy: undefined } }))}
      onFreeze={() => attempt(() => submit({ kind: 'freeze' }))} onPass={pass}
      onReject={() => attempt(() => submit({ kind: 'reject', text }))}
      onDraft={draft} onBatch={batchDraft} onPause={() => { stop.current = true }} /> :
      <WorkflowNotice {...{ error, fatal, owner, busy }} job={record.job} />}
    {run && !step && <section className={styles.task} aria-label={t('交付结果')}>
      <div className={styles.taskHead}><div><p className={styles.eyebrow}>{t('交付结果')}</p><h3>{last?.step.slot === 'review' ? t('人工验收已通过') : t('编排已完成')}</h3></div>
        {last?.by && <span className={styles.owner}>{last.by}</span>}</div>
      {last?.text && <WorkflowText text={last.text} label={t('最终确认结论')} bounded />}
      <WorkflowAcceptance run={run} />
      {[...products(run).values()].map(p => <div key={p.result.artifact} className={styles.repo}>
        <div className={styles.repoLine}><strong>{p.target.projectName} · {p.target.branch}</strong>
          <span className={styles.status} data-tone={verificationLabel(p.check).tone}>{verificationLabel(p.check).label}</span></div>
        <RepositoryReceipt product={p} />
      </div>)}
    </section>}
    <WorkflowHistory run={run} previous={record.previous} />
    <WorkflowDetails title={run ? t('下次启动配置') : t('启动配置')} meta={run && plan && workflowPlanLabel(plan)}
      className={styles.sectionDisclosure} defaultOpen={false}>
      <fieldset disabled={locked} className={styles.taskFields}>
        <div className={styles.repoLine}>
          <p className={styles.muted}>{t('风险建议 · L{0} · {1} · {2}', risk.level, joinLabels(risk.reasons.map(reason => t(reason))),
            risk.policy.workflow === 'full' ? t('完整交付') : t('轻量交付'))}</p>
          <Button type="button" size="xs" variant="outline" onClick={() => attempt(() => save({ ...record, policy: { ...policy, ...risk.policy } }))}>{t('采用建议')}</Button>
        </div>
        <PolicyEditor ctx={ctx} inherited={defaults} value={policy} onChange={v => attempt(() => save({ ...record, policy: v }))} />
        {business && <WorkflowDetails title={t('业务默认配置')} meta={requirement.direction}>
          <PolicyEditor ctx={ctx} value={defaults} onChange={v => attempt(() => {
            if (line) void line.save(line.current(), { policy: v }).catch(e => fail(readableError(e)))
            setDefaults(v)
          })} />
        </WorkflowDetails>}
        {plan ? <WorkflowDetails title={t('启动预览')} meta={t('{0} 个节点', plan.steps.length)}>
          <WorkflowProgress plan={plan} actors={team.actors} />
        </WorkflowDetails> : problem && <p className={styles.notice} data-tone="warning">{problem}</p>}
        <div className={styles.taskFooter}>
          <p>{t('配置、草稿和运行记录保存在本机。调用 Bot 时会向所选引擎发送对应资料。')}</p>
          {run ? <WorkflowConfirm label={t('保留记录并重新开始')} title={t('重新开始整条编排？')} disabled={locked || !plan}
            consequence={t('本次运行记录将归入历史，当前未提交的草稿将清除。新运行从首个节点开始，使用这里的启动配置。')} onConfirm={launch} /> :
            <Button type="button" size="sm" disabled={locked || !plan} onClick={launch}>{t('开始编排')}</Button>}
        </div>
      </fieldset>
    </WorkflowDetails>
  </section>
}
