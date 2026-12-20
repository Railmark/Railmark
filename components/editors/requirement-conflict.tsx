import { t } from '../../lib/i18n'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '../../lib/constants'
import type { ProjectLink, Requirement } from '../../lib/mygo'
import { useWorkspace } from '../../lib/workspace-store'
import { Button } from '../ui/button'
import { ErrorLine } from '../ui/form-parts'
import { useAsyncAction } from '../workspace/shared/use-async-action'
import type { LinkDraft } from './link-draft'
import type { RequirementFieldsDraft } from './use-requirement-draft'

const fields: Partial<Record<keyof RequirementFieldsDraft, string>> = {
  title: t('需求标题'), category: t('类型'), direction: t('业务线'), versionId: t('版本'), state: t('状态'),
  priority: t('优先级'), assignee: t('负责人'), assigneeActorId: t('负责人编号'), productActorId: t('产品确认人'),
  engineerId: t('研发接收人'), labels: t('标签'), squadId: t('小队'), plannedDate: t('计划日'), background: t('需求背景'),
  implementation: t('实现逻辑'), scope: t('交付范围'), acceptance: t('验收条件'), sourceUrl: t('原始需求链接'),
}

function format(key: keyof RequirementFieldsDraft, value: RequirementFieldsDraft[typeof key]): string {
  if (!value) return t('未指定')
  if (Array.isArray(value)) return value.join('、') || t('未指定')
  if (typeof value === 'number') return '#' + value
  if (key === 'state') return requirementStateLabel(value)
  if (key === 'priority') return priorityLabel(value)
  if (key === 'category') return requirementCategoryLabel(value)
  return value
}

function describeLinks(links: ProjectLink[]) {
  return links.map(link => [
    link.projectName, link.group === 'frontend' ? t('前端') : t('后端'), requirementStateLabel(link.state),
    link.branch, link.baseBranch, link.pushTarget,
  ].filter(Boolean).join(' · ')).join('\n') || t('未关联')
}

export function RequirementConflict({ before, links, current }: {
  before: RequirementFieldsDraft
  links: LinkDraft[]
  current: Requirement
}) {
  const changes = (Object.keys(fields) as Array<keyof RequirementFieldsDraft>).map(key => ({
    field: fields[key], value: format(key, current[key]), previous: format(key, before[key]),
  }))
  changes.push({ field: t('关联项目'), value: describeLinks(current.projects), previous: describeLinks(links) })
  return (
    <dl aria-label={t('需求更新内容')} className="space-y-1.5 whitespace-pre-wrap wrap-anywhere">
      {changes.filter(change => change.value !== change.previous).map(change => (
        <div key={change.field} className="border-s-2 border-warning ps-2">
          <dt className="font-medium">{change.field}</dt>
          <dd className="text-muted">{t('编辑时：')}{change.previous}</dd>
          <dd>{t('最新内容：')}{change.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function RequirementSaveError({ message, onRefresh }: { message: string, onRefresh?: () => void }) {
  const reload = useWorkspace(s => s.reload)
  const { busy, run } = useAsyncAction()
  if (!message) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ErrorLine message={message} className="flex-1" />
      <Button type="button" size="xs" variant="outline" disabled={busy} onClick={async () => {
        if (await run(reload)) onRefresh?.()
      }}>{t('核对最新内容')}</Button>
    </div>
  )
}
