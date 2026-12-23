import { t } from '@/lib/i18n'
import { useEffect, useId, useRef } from 'react'
import { catalog } from '@/lib/orchestration/catalog'
import type { Checkpoint, Pending } from '@/lib/orchestration/checkpoint'
import { validateDeliveryAndAcceptance } from '@/lib/orchestration/acceptance'
import type { ArtifactProbeMap } from '@/lib/orchestration/delivery'
import { feedbackFor } from '@/lib/orchestration/outputs'
import { clauses, reviewFindings, type Entry, type Environment, type Expert, type Run } from '@/lib/orchestration/run'
import { Button } from '@/components/ui/button'
import { deliveryOptions, WorkflowDelivery } from './workflow-delivery'
import { WorkflowControls } from './workflow-controls'
import { WorkflowAcceptance } from './workflow-evidence'
import { WorkflowConfirm, WorkflowDetails, WorkflowEditor, WorkflowRaw, WorkflowText } from './workflow-parts'
import { currentFailure, verdictNames, workflowStepLabel } from './workflow-presentation'
import styles from './workflow.module.scss'

type DeliveryProps = Parameters<typeof WorkflowDelivery>[0]

export function WorkflowNotice({ error, fatal, job, failure, owner, node, busy, recovery }: {
  error: string, fatal: string, job?: Checkpoint['job'], failure?: Entry,
  owner?: string, node?: string, busy: boolean, recovery?: string,
}) {
  const live = useRef<HTMLDivElement>(null)
  const source = [fatal, error, job?.reason, failure?.text].filter((item): item is string => !!item)
    .filter((item, index, items) => items.indexOf(item) === index &&
      !items.some(other => other !== item && other.includes(item)))
  const text = busy && !fatal ? '' : source.join('\n\n')
  const reason = text.split('\n').map(line => line.trim())
    .find(line => line && !/^(-{3} FAIL|FAIL$|exit status \d)/.test(line)) ?? ''
  const short = reason.length > 160 ? reason.slice(0, 157) + '…' : reason
  const executor = failure?.by || owner
  const showExecutor = executor && (!node || failure?.expert || executor !== owner && executor !== node)
  useEffect(() => {
    if (error || fatal) live.current?.focus()
  }, [error, fatal])

  if (!text && (!job || busy)) return null
  return <div ref={live} tabIndex={-1} className={styles.notice} data-tone={text ? 'danger' : 'warning'}>
    <div role={text ? 'alert' : 'status'}>
      <strong>{fatal ? t('未能保存编排') : failure ? failure.expert ? t('专家咨询失败') : t('节点执行失败') : text ? t('操作未完成') : t('上次执行中断')}</strong>
      {showExecutor && <p className={styles.muted}>{executor}</p>}
      {short && <p>{short}</p>}
      <p className={styles.muted}>{fatal ? t('请重新打开需求，核对最后一次已保存的记录。') :
        recovery ?? t('核对本节点已保存的记录后，可重新执行当前操作。')}</p>
    </div>
    {text && <WorkflowDetails title={t('技术详情')}>
      <WorkflowRaw text={text} label={t('复制错误详情')} />
    </WorkflowDetails>}
  </div>
}

export function WorkflowTask({ run, record, actors, projects, env, perform, value, pending, desktop, spaceKey, cloud, cloudTeamId, localArtifacts, artifactProbeError, busy,
  locked, readOnly, batch, canParallel, sequence, error, fatal, onError, onTransfer, onFreeze, onPass, onReject,
  onDraft, onBatch, onPause, owner,
}: {
  run: Run, record: Checkpoint, actors: Environment['actors'], projects: Parameters<typeof deliveryOptions>[1],
  env: () => Environment, perform: DeliveryProps['perform'], value: Pending, pending: (patch: Partial<Pending>) => void,
  desktop: boolean, spaceKey?: string, cloud: boolean, cloudTeamId: number, localArtifacts: ArtifactProbeMap, artifactProbeError?: string,
  busy: boolean, locked: boolean, readOnly: boolean, batch: boolean, canParallel: boolean,
  sequence: { label: string, provider: string }[], error: string, fatal: string, owner: string,
  onError: (text: string) => void, onTransfer: Parameters<typeof WorkflowControls>[0]['onTransfer'],
  onFreeze: () => void, onPass: () => void, onReject: () => void, onDraft: (expert?: Expert) => void,
  onBatch: (parallel?: boolean) => void, onPause: () => void,
}) {
  const id = useId()
  const step = run.plan.steps[run.cursor]
  const actor = actors.find(a => a.id === step.actorId && a.teamId === run.plan.teamId)
  const { text, evidence, resolutions } = value
  const review = step.slot === 'review'
  const tester = step.slot === 'tester'
  const failure = currentFailure(run)
  const feedback = feedbackFor(run, step)
  const hasDraft = desktop && actor?.kind !== 'human' && !review && step.slot !== 'freeze'
  const drafting = record.job?.label === step.label + ' · 起草'
  const retryDraft = hasDraft && !busy && !failure?.expert &&
    (drafting || !record.job && !!failure && !tester && step.slot !== 'coder')
  const latest = run.log.at(-1)
  const suggestion = latest?.step.id === step.id && latest.kind === 'draft' && latest.text !== text ? latest : undefined
  const proposal = latest?.kind === 'proposal' ? latest : undefined
  const options = deliveryOptions(run, projects, actors, cloud, desktop, localArtifacts, artifactProbeError)
  const blockedCheck = [...options.current.values()].some(p => p.check?.status === 'failed')
  const missingCheck = [...options.current.values()].some(p => !p.check)
  const hasVerifiableHere = options.verifiable.length > 0
  const reviewIssues = review
    ? validateDeliveryAndAcceptance(run, undefined, { stage: 'review', desktop, projects, localProbes: artifactProbeError ? undefined : localArtifacts }).issues
    : []
  const canDeliver = desktop && (!!spaceKey || cloud) && (step.slot === 'coder' && options.unfinished.length > 0 ||
    tester && hasVerifiableHere && (missingCheck || blockedCheck && options.current.size === 1))
  const promoteDelivery = canDeliver && !retryDraft && (!text || tester)
  const promoteDraft = hasDraft && (retryDraft || !text && !promoteDelivery && !canParallel)
  const promoteParallel = canParallel && !retryDraft && !promoteDelivery
  const promotePass = !promoteDraft && !promoteParallel && !promoteDelivery
  const targetStep = run.plan.steps.find(item => item.id === step.rejectTo)
  const target = targetStep && workflowStepLabel(targetStep)
  const draftLabel = retryDraft ? t('重试当前节点') : t('生成建议')
  const dataHint = t(tester ? '将需求、变更与测试记录发送给 {0}' : '将需求与上游记录发送给 {0}', actor?.botEngine ?? 'codex')
  const editorLabel = review ? t('验收意见') : t('节点产物')
  const tests = tester ? clauses(run.snapshot) : []
  const findings = tester ? reviewFindings(run) : []
  const controls = { run, actors, env, value, pending, onTransfer }

  function reject() {
    if (!text.trim()) {
      onError(t('请先填写退回原因。'))
      return
    }
    onReject()
  }

  return <section className={styles.task} aria-label={t('当前任务')}>
    <div className={styles.taskHead}>
      <div><p className={styles.eyebrow}>{t('当前任务')}</p><h3>{workflowStepLabel(step)}</h3></div>
      {step.label !== owner && <span className={styles.owner}><span>{t('负责人')}</span> {owner}</span>}
    </div>
    <p className={styles.taskGoal}>{review ? t('核对交付与测试证据，记录验收意见。') : step.slot === 'freeze'
      ? t('请先在交接时间线确认需求，再同步已确认版本。') : tester
        ? t('逐条核对验收条件，补充实测证据和人工裁定。') : actor?.kind === 'human'
          ? t('核对上游产物，补充本节点结果后继续。')
          : t('核对上游交接与本节点产出，确认后推进编排。')}</p>
    <WorkflowNotice {...{ error, fatal, busy, owner }} job={record.job} failure={failure} node={workflowStepLabel(step)}
      recovery={retryDraft ? t('可在当前任务内重试，已保存的产出会保留。') :
        failure?.expert ? t('可在「只读咨询」中重新选择该专家。') : undefined} />
    {readOnly && <p className={styles.muted}>{t('当前需求为只读，仍可查看交付与运行记录。')}</p>}
    {busy && <div className={styles.repoLine} role="status">
      <p className={styles.muted}>{drafting ? t('{0} · 起草', workflowStepLabel(step)) : record.job?.label ?? t('正在核对当前节点')} · {record.job?.status === 'queued' ? t('排队中') : t('执行中')}</p>
      {batch && <Button type="button" variant="outline" size="xs" onClick={onPause}>{t('当前调用结束后暂停')}</Button>}
    </div>}
    {feedback && <div className={styles.notice} data-tone="warning"><strong>{t('退回意见')}</strong>
      <WorkflowText text={feedback} label={t('退回意见')} bounded />
    </div>}
    {blockedCheck && <p className={styles.notice} data-tone="danger">{t('有仓库验证失败。')}{tester ? t('修复后可重新执行验证。') : target ? t('请退回修改后重新验证。') : t('请核对失败记录。')}</p>}
    {!blockedCheck && review && missingCheck && <p className={styles.notice} data-tone="warning">{t('有仓库尚未完成独立验证。')}</p>}
    {review && reviewIssues.length > 0 && <div className={styles.notice} data-tone="warning">
      <strong>{t('当前存在验收阻断项')}</strong>
      {reviewIssues.slice(0, 4).map((issue, idx) => <p key={issue.code + ':' + idx}>{issue.message}</p>)}
    </div>}
    <WorkflowControls {...controls} part="inputs" />
    {step.slot === 'freeze' ? <div className={styles.actions}>
      <Button type="button" size="sm" disabled={locked} onClick={onFreeze}>{t('读取交接中的已确认版本')}</Button>
    </div> : <>
      {review && <WorkflowAcceptance run={run} />}
      {suggestion && <WorkflowDetails title={t('查看 Bot 建议')} meta={suggestion.by !== step.label ? suggestion.by : undefined}>
        <WorkflowText text={suggestion.text} label={t('Bot 建议')} bounded />
      </WorkflowDetails>}
      {proposal && <WorkflowDetails title={t('上一步自动起草')} meta={workflowStepLabel(proposal.step)}>
        <WorkflowText text={proposal.text} label={t('上一步自动起草')} bounded />
      </WorkflowDetails>}
      {(desktop && (!!spaceKey || cloud) || options.current.size > 0 || options.unbound.length > 0) &&
        <WorkflowDelivery {...{ run, spaceKey: spaceKey ?? '', cloud, cloudTeamId, desktop, localArtifacts, artifactProbeError, projects, env, perform, value, actors, options, locked, onError }}
          primary={promoteDelivery} />}
      <fieldset disabled={locked} className={styles.taskFields} aria-label={t('当前节点操作')}>
        {(hasDraft || canParallel || sequence.length >= 2) && <div className={styles.toolSection}>
          <div className={styles.actions}>
            {hasDraft && <Button type="button" size="sm" variant={promoteDraft ? 'default' : 'outline'} onClick={() => onDraft()}
              aria-describedby={id + '-engine'}>{draftLabel}</Button>}
            {canParallel && <Button type="button" size="sm" variant={promoteParallel ? 'default' : 'outline'}
              onClick={() => onBatch(true)}>{t('并行起草，逐项人工确认')}</Button>}
          </div>
          {hasDraft && <p id={id + '-engine'} className={styles.muted}>{dataHint}</p>}
          {sequence.length >= 2 && <WorkflowDetails title={t('连续只读起草')} meta={t('{0} 个节点', sequence.length)}>
            <p className={styles.muted}>{sequence.map(item => item.label + '（' + item.provider + '）').join('、')}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => onBatch()}>{t('开始连续只读起草')}</Button>
          </WorkflowDetails>}
          {hasDraft && <WorkflowDetails title={t('只读咨询')} meta={t('每轮至多两次')}>
            <p className={styles.muted}>{t('使用当前引擎发送需求与上游记录。')}</p>
            <div className={styles.actions}>
              {(['contract', 'sql_review', 'sre'] as Expert[]).filter(k => k !== step.slot).map(k =>
                <Button key={k} type="button" size="sm" variant="outline" onClick={() => onDraft(k)}>{t(catalog[k].label)}</Button>)}
            </div>
          </WorkflowDetails>}
        </div>}
        <div className={styles.editSection}>
          <label htmlFor={id} className={styles.fieldLabel}>{editorLabel}</label>
          <WorkflowEditor id={id} placeholder={review ? t('填写验收结论或退回原因') :
            step.slot === 'coder' ? t('填写实际变更、提交或 Diff 位置') : t('填写核对后的产出或退回原因')}
            value={text} onChange={e => pending({ text: e.target.value })} className={review ? styles.acceptanceEditor : undefined} />
        </div>
        {tester && !tests.length && <p className={styles.notice} data-tone="warning">{t('缺少验收条款，请补充需求并重新确认。')}</p>}
        {findings.map(f => <div key={f.id} className={styles.repo}>
          <p><strong>{f.id} · {t('Bot 复核意见 · {0}', verdictNames[f.verdict])}</strong></p>
          <WorkflowText text={f.reason} />
          {f.verdict !== 'supported' && <label className={styles.field}>{t('人工裁定依据')}{" "}<WorkflowEditor aria-label={t('{0} 人工裁定依据', f.id)} placeholder={t('填写补测结论和裁定依据，或退回修改')}
              value={resolutions[f.id] ?? ''} onChange={e => pending({ resolutions: { ...resolutions, [f.id]: e.target.value } })} />
          </label>}
        </div>)}
        {tests.map(c => <div key={c.id} className={styles.repo}>
          <label className={styles.field}><span><strong>{c.id}</strong> · {c.text}</span>
            <WorkflowEditor aria-label={t('{0} 实测证据', c.id)} value={evidence[c.id] ?? ''}
              onChange={e => pending({ evidence: { ...evidence, [c.id]: e.target.value } })} />
          </label>
        </div>)}
        <WorkflowControls {...controls} part="controls" />
        <div className={styles.taskFooter}>
          <p>{review ? t('通过后结束本次编排。') : t('确认后将本节点产出交给后续节点。')}
            {target && t('退回将回到「{0}」', target)}</p>
          <div className={styles.actions}>
            {step.rejectTo && (text.trim() ?
              <WorkflowConfirm label={t('退回修改')} title={target ? t('退回至「{0}」？', target) : t('退回当前节点？')}
                consequence={t('当前填写内容将作为退回意见，目标节点及其下游产物需重新提交。')} variant="outline"
                disabled={locked} onConfirm={reject} /> :
              <Button type="button" size="sm" variant="outline" onClick={reject}>{t('退回修改')}</Button>)}
            <Button type="button" size="sm" variant={promotePass ? 'default' : 'outline'} disabled={locked}
              onClick={() => text.trim() ? onPass() : onError(t('请完成本节点所需的确认或记录'))}>{review ? t('人工验收通过') : t('人工核对并继续')}</Button>
          </div>
        </div>
      </fieldset>
    </>}
  </section>
}
