'use client'

import { t } from '@/lib/i18n'
import { canEditWorkflow } from '@/lib/orchestration/providers'
import { useState } from 'react'
import { Channel } from 'mygo-runtime'
import type { Delivery } from '@/lib/mygo'
import { Automation } from '@/lib/mygo-automation'
import { generation, ensureCurrent } from '@/lib/cloud/scope'
import { advance, requestFor, type Environment, type Run } from '@/lib/orchestration/run'
import { assignedRun, deliveryId, order, products, targetOf, type Product } from '@/lib/orchestration/delivery'
import type { Pending } from '@/lib/orchestration/checkpoint'
import type { enqueue } from '@/lib/orchestration/queue'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { RepositoryReceipt, verificationLabel } from './workflow-evidence'
import styles from './workflow.module.scss'

type Action = Parameters<typeof advance>[2]
export function deliveryOptions(run: Run, projects: Delivery[], actors: Environment['actors']) {
  const current = products(run)
  const step = run.plan.steps[run.cursor]
  const bound = projects.filter(d => {
    const actorId = step.targetActors?.[deliveryId(d)] ?? step.actorId
    const actor = actors.find(a => a.teamId === run.plan.teamId && a.id === actorId && a.enabled)
    return d.branch && (!actorId || (actor?.kind === 'bot' && canEditWorkflow(actor.botEngine)))
  })
  const unfinished = bound.filter(d => !current.has(deliveryId(d)))
  const unchecked = [...current.values()].filter(p => !p.check)
  return { bound, current, unfinished, unchecked }
}

export function WorkflowDelivery({ run, spaceKey, options, env, perform, value, actors, primary, locked, onError }: {
  run: Run
  spaceKey: string
  options: ReturnType<typeof deliveryOptions>
  env: () => Environment
  perform: (label: string, execute: Parameters<typeof enqueue>[4]) => Promise<void>
  value: Pending
  actors: Environment['actors']
  primary: boolean
  locked: boolean
  onError: (text: string) => void
}) {
  const { current, bound, unfinished, unchecked } = options
  const previous = products(run, true)
  const step = run.plan.steps[run.cursor]
  const [progress, setProgress] = useState('')
  if (!['coder', 'tester', 'review'].includes(step.slot)) return null

  function dispatch(label: string, tasks: (() => Promise<Action>)[]) {
    const token = generation()
    return perform(label, async commit => {
      let next = run
      let pending = { ...value, approvedBy: undefined }
      let serial = Promise.resolve()
      let index = 0
      const errors: string[] = []
      async function worker() {
        while (index < tasks.length) {
          ensureCurrent(token)
          const task = tasks[index++]
          let action: Action
          try { action = await task() }
          catch (e) {
            const text = readableError(e)
            errors.push(text)
            action = { kind: 'error', text }
          }
          serial = serial.then(async () => {
            ensureCurrent(token)
            next = advance(next, env(), action)
            if (action.kind === 'edit') pending = { ...pending, contracts: { ...pending.contracts, [deliveryId(action.product.target)]: '' }, text: [pending.text, action.text].filter(Boolean).join('\n') }
            if (action.kind === 'verify') pending = { ...pending, resolutions: {}, evidence: {} }
            await commit({ run: next, pending })
          })
          await serial
        }
      }
      const results = await Promise.allSettled([worker(), worker()])
      const failure = results.find(r => r.status === 'rejected')
      if (failure) throw failure.reason
      if (errors.length) throw Error(errors.join(' · '))
    }).finally(() => setProgress(''))
  }

  function edit(d: Delivery) {
    return async (): Promise<Action> => {
      const prior = current.get(deliveryId(d))
      const req = order(run, spaceKey, d, prior?.result.artifact)
      const view = assignedRun(run, d)
      const request = requestFor(view, env())
      const { provider, model, prompt } = request
      const { inputs, clauses, advice, instructions, feedback } = JSON.parse(prompt)
      const channel = new Channel<string>(message => setProgress(d.projectName + ' · ' + message))
      try {
        const context = JSON.stringify({
          inputs, clauses, advice, instructions, feedback, target: targetOf(d),
          signedSource: JSON.parse(run.snapshot), previousTest: previous.get(deliveryId(d))?.check?.report
        })
        const result = await Automation.editWorkflow({ ...req, provider, model, context }, channel)
        if (JSON.stringify(requestFor(view, env())) !== JSON.stringify(request)) throw Error(t('节点配置已变更，需重新核对副本'))
        const text = [d.projectName, d.branch, result.baseCommit, result.summary, ...result.changes.map(c => c.status + ' ' + c.path)].join('\n')
        return { kind: 'edit', product: { target: targetOf(d), result }, text }
      } finally { channel.close() }
    }
  }
  function verify(p: Product) {
    return async (): Promise<Action> => {
      setProgress(t('正在独立复核 {0}', p.target.projectName))
      const check = await Automation.verifyWorkflow(order(run, spaceKey, p.target, p.result.artifact), true)
      return { kind: 'verify', check, text: p.target.projectName + ' · ' + check.report }
    }
  }

  if (step.slot !== 'coder' && !current.size) return null
  return <section className={styles.repositories} aria-label={t('仓库交付')}>
    <div className={styles.evidenceHead}>
      <h4>{step.slot === 'coder' ? t('仓库交付') : t('独立验证记录')}</h4>
      {current.size > 1 && <span className={styles.muted}>{t('{0} 个仓库', current.size)}</span>}
    </div>
    {step.slot === 'coder' && <>
      {!bound.length && <p className={styles.muted}>{t('关联分支并分配 Codex 或 Claude Code 后可在独立副本中改码。')}</p>}
      {unfinished.length > 1 && <Button type="button" size="sm" disabled={locked} variant={primary ? 'default' : 'outline'}
        onClick={() => dispatch(t('并行研发'), unfinished.map(edit))}>{t('并行改码 · {0} 个未交付目标', unfinished.length)}</Button>}
      {bound.map(d => {
        const delivered = current.has(deliveryId(d))
        const actor = actors.find(a => a.id === (step.targetActors?.[deliveryId(d)] ?? step.actorId))
        return <div key={deliveryId(d)} className={styles.repoLine}>
          <div><strong>{d.projectName}</strong><p className={styles.muted}>{d.group} · {d.branch} · {actor?.displayName ?? t('内置 Bot')}</p></div>
          <Button type="button" size="sm" disabled={locked} variant={primary && unfinished.length === 1 && !delivered ? 'default' : 'outline'}
            onClick={() => dispatch(t('改码 · {0}', d.projectName), [edit(d)])}>
            {delivered ? t('沿用副本修复') : t('在独立副本改码')}
          </Button>
        </div>
      })}
    </>}
    {progress && <p className={styles.muted} role="status">{progress}</p>}
    {step.slot === 'tester' && unchecked.length > 1 && <Button type="button" size="sm" disabled={locked} variant={primary ? 'default' : 'outline'}
      onClick={() => dispatch(t('并行验证'), unchecked.map(verify))}>{t('验证全部未核验副本')}</Button>}
    {Array.from(current.values(), p => <div key={p.result.artifact} className={styles.repo}>
      <div className={styles.repoLine}>
        <div><strong>{p.target.projectName}</strong>
          <p className={styles.muted}>{p.target.group} · {p.target.branch} · {t('{0} 个文件 · {1}', p.result.changes.length, p.result.baseCommit.slice(0, 10))}</p>
        </div>
        {step.slot !== 'coder' && (step.slot !== 'review' || current.size > 1) && <span className={styles.status} data-tone={verificationLabel(p.check).tone}>{verificationLabel(p.check).label}</span>}
      </div>
      <div className={styles.actions}>
        <Button type="button" size="xs" variant="outline" onClick={() => Automation.openAutomationDirectory(p.result.directory)
          .catch(e => onError(readableError(e)))}>{t('查看独立副本')}</Button>
        {step.slot === 'tester' && <Button type="button" size="sm" disabled={locked} variant={primary &&
          (unchecked.length === 1 && !p.check || !unchecked.length && current.size === 1) ? 'default' : 'outline'}
          onClick={() => dispatch(t('独立验证'), [verify(p)])}>{t('复核变更并离线测试')}</Button>}
      </div>
      <RepositoryReceipt product={p} />
    </div>)}
  </section>
}
