import { t } from '@/lib/i18n'
import { catalog, templates } from '@/lib/orchestration/catalog'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'
import type { Plan, Step } from '@/lib/orchestration/plan'
import type { Entry, Run } from '@/lib/orchestration/run'

export const eventNames: Record<Entry['kind'], string> = {
  get transfer() { return t('转交') }, get proposal() { return t('自动起草') }, get edit() { return t('副本改码') }, get verify() { return t('独立验证') },
  get draft() { return t('生成建议') }, get error() { return t('执行失败') }, get pass() { return t('人工确认') }, get reject() { return t('退回修改') }, get freeze() { return t('产品确认') },
}

export const outputNames: Record<string, string> = {
  get questions() { return t('需求澄清') }, get review() { return t('需求评审结论') }, get tasks() { return t('研发拆解') }, get changes() { return t('变更说明') },
  get contract() { return t('共享契约') }, get data_review() { return t('数据评审') }, get tests() { return t('测试交接') }, get risks() { return t('稳定性建议') },
  get advice() { return t('专家建议') }, get acceptance() { return t('验收结果') }, get decision() { return t('产品确认结论') },
}

export const verdictNames: Record<string, string> = { get supported() { return t('证据支持') }, get failed() { return t('存在反例') }, get unverified() { return t('未验证') } }

export function workflowPlanLabel(plan: Plan) {
  const template = typeof plan.workflow === 'string' ? templates[plan.workflow] : undefined
  return template ? t(template.name) : plan.name
}

export function workflowStepLabel(step: Step) {
  if (step.id !== step.slot || step.slot === 'custom') return step.label
  if (step.slot === 'freeze') return t('人工确认需求')
  if (step.slot === 'review') return t('人工验收')
  return t(catalog[step.slot].label)
}

export function nodeOwner(step: Step, actor?: { displayName: string }) {
  if (actor?.displayName) return actor.displayName
  if (step.slot === 'freeze') return t('产品确认人')
  if (step.slot === 'review') return t('待分配')
  return step.actorId ? t('待核对成员') : t('内置 Bot')
}

export function currentFailure(run?: Run) {
  const step = run?.plan.steps[run.cursor]
  const entry = run?.log.at(-1)
  return entry?.kind === 'error' && entry.step.id === step?.id ? entry : undefined
}

export function runStatus(record: Checkpoint, busy: boolean, human: boolean, stale: boolean, fatal: string, error: string) {
  const { run, job } = record
  if (fatal) return { label: t('保存失败'), tone: 'danger' }
  if (stale) return { label: t('需要重新编排'), tone: 'warning' }
  if (busy) return { label: job?.status === 'queued' ? t('排队中') : t('执行中'), tone: 'active' }
  if (!run) return { label: t('尚未启动'), tone: 'muted' }
  if (run.cursor >= run.plan.steps.length) return { label: t('已完成'), tone: 'success' }
  if (error || job?.reason || currentFailure(run)) return { label: t('操作遇阻'), tone: 'danger' }
  if (job) return { label: t('运行中断'), tone: 'warning' }
  if (run.log.at(-1)?.kind === 'reject') return { label: t('退回待修改'), tone: 'warning' }
  if (run.plan.steps[run.cursor]?.slot === 'review') return { label: t('等待人工验收'), tone: 'warning' }
  if (human || record.pending?.text.trim()) return { label: t('等待人工确认'), tone: 'warning' }
  return { label: t('等待执行'), tone: 'active' }
}

// Only read the executor's recorded TAP summary. Reports can be truncated or
// contain nested TAP suites, so leave counts out when the receipt is incomplete.
export function nodeTestResults(report: string, status: string) {
  if (!report.startsWith('隔离 node --test\n')) return { cases: [], count: undefined }
  const cases: { line: string, id?: string, passed: boolean }[] = []
  const summaries: number[] = []
  for (const line of report.split('\n').slice(1)) {
    const summary = /^# pass (\d+)\s*$/.exec(line)
    if (summary) summaries.push(Number(summary[1]))
    const test = /^(?:[^·\n]+ · )?(ok|not ok) \d+ - (.+)$/.exec(line)
    if (test) {
      const id = /^((?:\d+-)?AC\d+)\b/.exec(test[2])?.[1]
      cases.push({ line: test[2], id, passed: test[1] === 'ok' && !/\s+#\s+(?:SKIP|TODO)\b/i.test(test[2]) })
    }
  }
  const passed = summaries.reduce((total, count) => total + count, 0)
  const count = status === 'passed' && passed > 0 && passed === cases.length && cases.every(item => item.passed) ? passed : undefined
  return { cases, count }
}
