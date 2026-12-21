import { t } from '@/lib/i18n'
import { joinLabels } from '@/lib/i18n/format'
import { CheckCircle2, CircleAlert, CircleDashed } from 'lucide-react'
import { products, type Product } from '@/lib/orchestration/delivery'
import { inputsFor } from '@/lib/orchestration/outputs'
import { clauses, reviewFindings, type Run } from '@/lib/orchestration/run'
import { WorkflowDetails, WorkflowRaw, WorkflowText } from './workflow-parts'
import { nodeTestResults, verdictNames, workflowStepLabel } from './workflow-presentation'
import styles from './workflow.module.scss'

export function verificationLabel(check?: Product['check']) {
  if (!check) return { label: t('待验证'), tone: 'muted' }
  if (check.status === 'passed') {
    const { count } = nodeTestResults(check.report, check.status)
    return { label: count ? t('{0} 通过', count + '/' + count) : t('独立验证通过'), tone: 'success' }
  }
  if (check.status === 'failed') return { label: t('独立验证失败'), tone: 'danger' }
  return { label: check.status === 'manual' ? t('需人工核验') : t('结果待核对'), tone: 'warning' }
}

export function RepositoryReceipt({ product }: { product: Product }) {
  const { check } = product
  if (!check) return null
  return <div className={styles.receipts}>
    <WorkflowDetails title={t('终端输出')} meta={t('本机独立执行器')}>
      <WorkflowRaw text={check.report} label={t('复制终端输出')} />
    </WorkflowDetails>
    <WorkflowDetails title={t('查看变更')}>
      <WorkflowRaw text={check.diff} label={t('复制变更')} />
    </WorkflowDetails>
  </div>
}

export function WorkflowAcceptance({ run }: { run: Run }) {
  const step = run.plan.steps[run.cursor] ?? run.plan.steps.at(-1)
  const conditions = clauses(run.snapshot)
  const known = new Set(conditions.map(item => item.id))
  const current = [...products(run).entries()]
  const verified = current.flatMap(([key, p]) => p.check ? [{
    key, project: p.target.projectName, group: p.target.group, ...nodeTestResults(p.check.report, p.check.status),
  }] : [])
  let handoff: ReturnType<typeof inputsFor> = []
  if (step?.slot === 'review') {
    try { handoff = inputsFor(run, step).filter(input => input.kind === 'tests') } catch { /* The task exposes missing inputs. */ }
  }
  const findings = reviewFindings(run)
  const labels = new Map(run.plan.steps.map(item => [item.id, workflowStepLabel(item)]))
  const extra = handoff.flatMap(input => input.items.filter(item => !known.has(item.id))
    .map(item => ({ ...item, source: labels.get(input.producer) ?? t('测试节点') })))

  return <section className={styles.evidence} aria-label={t('验收证据')}>
    <div className={styles.evidenceHead}><h4>{t('验收证据')}</h4>
      {current.length === 1 && <span className={styles.status} data-tone={verificationLabel(current[0][1].check).tone}>
        {verificationLabel(current[0][1].check).label}
      </span>}
    </div>
    {conditions.length ? <ol className={styles.conditions}>{conditions.map(condition => {
      const actual = verified.flatMap(repo => repo.cases.filter(item => item.id === condition.id).map(item => ({ ...item, repo })))
      const issue = actual.some(item => !item.passed)
      const Icon = issue ? CircleAlert : actual.length ? CheckCircle2 : CircleDashed
      const review = findings.find(item => item.id === condition.id)
      const notes = handoff.flatMap(input => input.items.filter(item => item.id === condition.id).map(item => ({
        ...item, producer: input.producer, round: input.round,
        label: labels.get(input.producer) ?? t('测试节点'),
      })))
      return <li key={condition.id} className={styles.condition}>
        <span className={styles.conditionId} data-tone={issue ? 'danger' : actual.length ? 'success' : 'muted'}>
          <Icon aria-hidden="true" />{condition.id}
        </span>
        <div className={styles.conditionBody}>
          <p>{condition.text}</p>
          {actual.length > 0 && <p className={styles.source} data-tone={issue ? 'danger' : 'success'}>
            {issue ? t('记录含未通过或跳过的用例') : t('实测通过')} · {t('本机独立执行器')} · {joinLabels([...new Set(actual.map(item => item.repo.project))])}
          </p>}
          {actual.length === 0 && <p className={styles.source}>{t('暂无可按此编号对应的独立用例')}</p>}
          {(actual.length > 0 || notes.length > 0 || review) && <WorkflowDetails title={t('测试交接与复核依据')}>
            {actual.map((item, index) => <div key={item.repo.key + ':' + index}>
              <p className={styles.muted}>{t('本机独立执行器')} · {item.repo.project} · {item.repo.group}</p>
              <p className={styles.testCase}>{item.line}</p>
            </div>)}
            {notes.map(note => <div key={note.producer}>
              <p className={styles.muted}>{note.label} · {t('人工提交的实测证据 · 第 {0} 轮', note.round)}</p>
              <WorkflowText text={note.text} />
            </div>)}
            {review && <div>
              <p className={styles.muted}>{t('Bot 复核意见 · {0}', verdictNames[review.verdict])}</p>
              <WorkflowText text={review.reason} />
            </div>}
          </WorkflowDetails>}
        </div>
      </li>
    })}</ol> : <p className={styles.muted}>{t('未记录结构化验收条件。')}</p>}
    {extra.length > 0 && <WorkflowDetails title={t('其他测试交接产物')}>
      {extra.map((item, i) => <div key={i}><p className={styles.muted}>{item.source}</p><WorkflowText text={item.text} /></div>)}
    </WorkflowDetails>}
  </section>
}
