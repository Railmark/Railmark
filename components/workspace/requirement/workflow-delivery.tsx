'use client'

import { t } from '@/lib/i18n'
import { canEditWorkflow } from '@/lib/orchestration/providers'
import { useState } from 'react'
import { Channel } from 'mygo-runtime'
import type { Delivery } from '@/lib/mygo'
import { Automation } from '@/lib/mygo-automation'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { sanitizeCloudRunResult } from '@/lib/cloud/workflow-record-schema'
import { generation, ensureCurrent } from '@/lib/cloud/scope'
import { assessDeliveries, type DeliveryAssessment } from '@/lib/orchestration/delivery-assessment'
import { advance, requestFor, type Environment, type Run } from '@/lib/orchestration/run'
import {
  assignedRun,
  cloudOrder,
  deliveryId,
  isLocalBoundDelivery,
  order,
  products,
  resolveEditArtifact,
  targetOf,
  type ArtifactProbeMap,
  type EditIntent,
  type Product,
} from '@/lib/orchestration/delivery'
import type { Pending } from '@/lib/orchestration/checkpoint'
import type { enqueue, JobControl } from '@/lib/orchestration/queue'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { WorkflowConfirm } from './workflow-parts'
import { RepositoryReceipt, verificationLabel } from './workflow-evidence'
import styles from './workflow.module.scss'

type Action = Parameters<typeof advance>[2]

function deviceHint(state: DeliveryAssessment['deviceState']) {
  switch (state) {
    case 'local_present': return { text: t('副本位于本机'), tone: 'success' }
    case 'remote_missing': return { text: t('副本由团队其他设备生成'), tone: 'muted' }
    case 'local_unbound': return { text: t('本机有副本但绑定失效'), tone: 'danger' }
    case 'local_invalid': return { text: t('本机副本凭据丢失或无效'), tone: 'danger' }
    case 'target_changed': return { text: t('基准分支或仓库目标已变化'), tone: 'danger' }
    case 'local_unavailable': return { text: t('本机副本探测异常'), tone: 'danger' }
    case 'web': return { text: t('Web 端无本机副本'), tone: 'muted' }
    default: return { text: t('纯人工交付'), tone: 'warning' }
  }
}

export function deliveryOptions(
  run: Run,
  projects: Delivery[],
  actors: Environment['actors'],
  cloud = false,
  desktop = true,
  localArtifacts: ArtifactProbeMap = new Map(),
  artifactProbeError?: string,
) {
  const current = products(run)
  const step = run.plan.steps[run.cursor]
  const eligible = projects.filter(d => {
    const actorId = step.targetActors?.[deliveryId(d, cloud)] ?? step.actorId
    const actor = actors.find(a => a.teamId === run.plan.teamId && a.id === actorId && a.enabled)
    return d.branch && (!actorId || (actor?.kind === 'bot' && canEditWorkflow(actor.botEngine)))
  })
  const bound = eligible.filter(d => desktop && isLocalBoundDelivery(d, cloud))
  const unbound = cloud ? eligible.filter(d => !desktop || !isLocalBoundDelivery(d, true)) : []
  const unfinished = bound.filter(d => !current.has(deliveryId(d, cloud)))
  const unchecked = [...current.values()].filter(p => !p.check)
  const assessed = assessDeliveries(run, projects, cloud, desktop, localArtifacts, artifactProbeError)
  const byId = new Map(assessed.items.map(item => [item.id, item]))
  const verifiable = [...current.values()].filter(p => byId.get(deliveryId(p.target, cloud))?.canVerifyHere)
  return { bound, unbound, current, unfinished, unchecked, verifiable, assessed: assessed.items, byId }
}

export function WorkflowDelivery({ run, spaceKey, cloud, cloudTeamId, desktop, localArtifacts, artifactProbeError, projects, options, env, perform, value, actors, primary, locked, onError }: {
  run: Run
  spaceKey: string
  cloud: boolean
  cloudTeamId: number
  desktop: boolean
  localArtifacts: ArtifactProbeMap
  artifactProbeError?: string
  projects: Delivery[]
  options: ReturnType<typeof deliveryOptions>
  env: () => Environment
  perform: (label: string, execute: Parameters<typeof enqueue>[4]) => Promise<void>
  value: Pending
  actors: Environment['actors']
  primary: boolean
  locked: boolean
  onError: (text: string) => void
}) {
  const { current, bound, unbound, unfinished, unchecked, verifiable, byId } = options
  const previous = products(run, true)
  const step = run.plan.steps[run.cursor]
  const [progress, setProgress] = useState('')
  const [failedReuse, setFailedReuse] = useState<Record<string, string>>({})
  if (!['coder', 'tester', 'review'].includes(step.slot)) return null

  function dispatch(label: string, tasks: ((control: JobControl) => Promise<Action>)[]) {
    const token = generation()
    return perform(label, async (commit, control) => {
      let next = run
      let pending = { ...value, approvedBy: undefined }
      let serial = Promise.resolve()
      let index = 0
      const errors: string[] = []
      async function worker() {
        while (index < tasks.length) {
          ensureCurrent(token)
          if (control.signal.aborted) break
          const task = tasks[index++]
          let action: Action
          try { action = await task(control) }
          catch (e) {
            if (control.signal.aborted) throw e
            const text = readableError(e)
            errors.push(text)
            action = { kind: 'error', text }
          }
          serial = serial.then(async () => {
            ensureCurrent(token)
            if (control.signal.aborted) throw control.signal.reason ?? Error(t('任务已取消'))
            next = advance(next, env(), action)
            if (action.kind === 'edit') pending = { ...pending, contracts: { ...pending.contracts, [deliveryId(action.product.target, cloud)]: '' }, text: [pending.text, action.text].filter(Boolean).join('\n') }
            if (action.kind === 'verify') pending = { ...pending, resolutions: {}, evidence: {} }
            await commit({ run: next, pending })
          })
          await serial
        }
      }
      const results = await Promise.allSettled([worker(), worker()])
      const failure = results.find(r => r.status === 'rejected')
      if (failure) throw failure.reason
      control.signal.throwIfAborted()
      if (errors.length) throw Error(errors.join(' · '))
    }).finally(() => setProgress(''))
  }

  function edit(d: Delivery, intent: EditIntent, confirmedRegenerate = false) {
    return async (control: JobControl): Promise<Action> => {
      const id = deliveryId(d, cloud)
      const prior = current.get(id)
      const probe = prior ? localArtifacts.get(prior.result.artifact) : undefined
      const artifact = resolveEditArtifact(intent, prior, probe, confirmedRegenerate)
      const req = cloud
        ? cloudOrder(run, { gitScope: gitScope(), cloudTeamId, control }, d, artifact)
        : { ...order(run, spaceKey, d, artifact), jobId: control.jobId }
      const view = assignedRun(run, d)
      const request = requestFor(view, env())
      const { provider, model, prompt } = request
      const { inputs, advice, instructions, feedback } = JSON.parse(prompt)
      const channel = new Channel<string>(message => setProgress(d.projectName + ' · ' + message))
      try {
        const context = JSON.stringify({
          inputs, advice, instructions, feedback, target: targetOf(d, cloud),
          previousTest: previous.get(id)?.check?.report,
          intent,
          ...(intent === 'regenerate' && prior ? { regeneratedFrom: prior.result.artifact } : {}),
        })
        const result = await Automation.editWorkflow({ ...req, provider, model, context }, channel)
        if (control.signal.aborted) throw control.signal.reason ?? Error(t('任务已取消'))
        if (JSON.stringify(requestFor(view, env())) !== JSON.stringify(request)) throw Error(t('节点配置已变更，需重新核对副本'))
        const cleanResult = cloud ? sanitizeCloudRunResult(result) : result
        const prefix = intent === 'regenerate' && prior ? t('已重新生成独立副本（原副本 {0}）', prior.result.artifact) + '\n' : ''
        const text = prefix + [d.projectName, d.branch, cleanResult.baseCommit, cleanResult.summary, ...cleanResult.changes.map(c => c.status + ' ' + c.path)].join('\n')
        return { kind: 'edit', product: { target: targetOf(d, cloud), result: cleanResult }, text }
      } catch (e) {
        const error = readableError(e)
        if (prior && intent === 'reuse' && !control.signal.aborted && /^\[ARTIFACT_(INVALID|TARGET_CHANGED)\]/.test(error))
          setFailedReuse(previous => ({ ...previous, [prior.result.artifact]: error }))
        throw e
      } finally { channel.close() }
    }
  }

  function verify(p: Product) {
    return async (control: JobControl): Promise<Action> => {
      setProgress(t('正在独立复核 {0}', p.target.projectName))
      const req = cloud ? (() => {
        const live = projects.find(d => deliveryId(d, true) === deliveryId(p.target, true))
        if (!live || !isLocalBoundDelivery(live, true)) throw Error(t('请先在项目详情绑定本机仓库目录'))
        return cloudOrder(run, { gitScope: gitScope(), cloudTeamId, control }, live, p.result.artifact)
      })() : { ...order(run, spaceKey, p.target, p.result.artifact), jobId: control.jobId }
      const check = await Automation.verifyWorkflow(req, true)
      if (control.signal.aborted) throw control.signal.reason ?? Error(t('任务已取消'))
      return { kind: 'verify', check, text: p.target.projectName + ' · ' + check.report }
    }
  }
  const uncheckedVerifiable = unchecked.filter(p => verifiable.includes(p))

  if (step.slot !== 'coder' && !current.size) return null
  return <section className={styles.repositories} aria-label={t('仓库交付')}>
    <div className={styles.evidenceHead}>
      <h4>{step.slot === 'coder' ? t('仓库交付') : t('独立验证记录')}</h4>
      {current.size > 1 && <span className={styles.muted}>{t('{0} 个仓库', current.size)}</span>}
    </div>
    {artifactProbeError && <p className={styles.notice} data-tone="danger">{t('本机副本探测失败：{0}', artifactProbeError)}</p>}
    {step.slot === 'coder' && <>
      {!bound.length && !unbound.length && <p className={styles.muted}>{t('关联分支并分配 Codex 或 Claude Code 后可在独立副本中改码。')}</p>}
      {unfinished.length > 1 && <Button type="button" size="sm" disabled={locked} variant={primary ? 'default' : 'outline'}
        onClick={() => dispatch(t('并行研发'), unfinished.map(d => edit(d, 'fresh')))}>{t('并行改码 · {0} 个未交付目标', unfinished.length)}</Button>}
      {bound.map(d => {
        const id = deliveryId(d, cloud)
        const prior = current.get(id)
        const info = byId.get(id)
        const failure = prior && info?.canReuseHere && failedReuse[prior.result.artifact]
        const actor = actors.find(a => a.id === (step.targetActors?.[id] ?? step.actorId))
        return <div key={id} className={styles.repoLine}>
          <div><strong>{d.projectName}</strong><p className={styles.muted}>{d.group} · {d.branch} · {actor?.displayName ?? t('内置 Bot')}</p></div>
          {!prior && <Button type="button" size="sm" disabled={locked} variant={primary && unfinished.length === 1 ? 'default' : 'outline'}
            onClick={() => dispatch(t('改码 · {0}', d.projectName), [edit(d, 'fresh')])}>{t('在独立副本改码')}</Button>}
          {failure && <p className={styles.notice} data-tone="danger">{failure.replace(/^\[[A-Z_]+\] /, '')}</p>}
          {prior && info?.canReuseHere && !failure && <Button type="button" size="sm" disabled={locked} variant="outline"
            onClick={() => dispatch(t('改码 · {0}', d.projectName), [edit(d, 'reuse')])}>{t('沿用副本修复')}</Button>}
          {prior && (info?.canRegenerateHere || failure) && <WorkflowConfirm
            label={t('重新生成独立副本')}
            title={t('从当前分支重新生成独立副本？')}
            consequence={t('原副本未提交的修改不会自动传递到本机。本次将从当前受授权分支重新生成独立副本，保留旧交付历史、退回原因与失败记录，旧测试回执将失效。')}
            variant="outline"
            disabled={locked}
            onConfirm={() => dispatch(t('重建副本 · {0}', d.projectName), [edit(d, 'regenerate', true)])} />}
          {prior && !info?.canReuseHere && !info?.canRegenerateHere && <span className={styles.muted} data-tone="danger">
            {info?.reason ?? t('本机副本状态异常，请核对后重试')}
          </span>}
        </div>
      })}
      {unbound.map(d => <div key={deliveryId(d, true)} className={styles.repoLine}>
        <div><strong>{d.projectName}</strong><p className={styles.muted}>{d.group} · {d.branch}</p></div>
        <span className={styles.muted}>{desktop ? t('尚未绑定本机仓库目录，请先在项目详情绑定本机仓库目录') : t('请在桌面端绑定本机仓库目录后执行独立副本改码')}</span>
      </div>)}
    </>}
    {progress && <p className={styles.muted} role="status">{progress}</p>}
    {step.slot === 'tester' && uncheckedVerifiable.length > 1 && <Button type="button" size="sm" disabled={locked} variant={primary ? 'default' : 'outline'}
      onClick={() => dispatch(t('并行验证'), uncheckedVerifiable.map(verify))}>{t('验证全部未核验副本')}</Button>}
    {Array.from(current.values(), p => {
      const id = deliveryId(p.target, cloud)
      const info = byId.get(id)
      const hint = deviceHint(info?.deviceState ?? 'web')
      const canVerifyHere = Boolean(info?.canVerifyHere)
      const canOpenHere = Boolean(info?.canOpenHere)
      return <div key={p.result.artifact} className={styles.repo}>
        <div className={styles.repoLine}>
          <div><strong>{p.target.projectName}</strong>
            <p className={styles.muted}>{p.target.group} · {p.target.branch} · {t('{0} 个文件 · {1}', p.result.changes.length, p.result.baseCommit.slice(0, 10))}</p>
          </div>
          {step.slot !== 'coder' && (step.slot !== 'review' || current.size > 1) && <span className={styles.status} data-tone={verificationLabel(p.check).tone}>{verificationLabel(p.check).label}</span>}
        </div>
        {info?.deviceState === 'local_unbound' && <p className={styles.notice} data-tone="danger">{t('本机存在副本但仓库绑定已清除或失效，请先在项目详情恢复绑定后复验。')}</p>}
        {(info?.deviceState === 'local_invalid' || info?.deviceState === 'local_unavailable') && <p className={styles.notice} data-tone="danger">
          {info.reason ? t('本机副本不可用：{0}', info.reason) : t('本机副本状态异常，请回到原设备核对或重新生成副本。')}
        </p>}
        {info?.invalidated && step.slot !== 'coder' && <p className={styles.muted}>{t('退回或重新交付后，旧测试回执已失效。')}</p>}
        {step.slot === 'tester' && info?.deviceState === 'remote_missing' && <p className={styles.notice} data-tone="warning">{t('独立副本位于生成该变更的桌面设备，请在对应设备执行离线测试或退回重跑')}</p>}
        <div className={styles.actions}>
          {desktop && <Button type="button" size="xs" variant="outline" disabled={!canOpenHere}
            onClick={() => Automation.openAutomationDirectory(p.result.artifact).catch(e => onError(readableError(e)))}>{t('查看独立副本')}</Button>}
          <span className={styles.muted} data-tone={hint.tone}>{hint.text}</span>
          {step.slot === 'tester' && <Button type="button" size="sm" disabled={locked || !canVerifyHere} variant={primary && canVerifyHere &&
            (uncheckedVerifiable.length === 1 && !p.check || !uncheckedVerifiable.length && verifiable.length === 1) ? 'default' : 'outline'}
            onClick={() => dispatch(t('独立验证'), [verify(p)])}>{t('复核变更并离线测试')}</Button>}
        </div>
        <RepositoryReceipt product={p} />
      </div>
    })}
  </section>
}
