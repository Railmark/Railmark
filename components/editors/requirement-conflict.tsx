import { t } from '@/lib/i18n'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import type { ProjectLink, Requirement } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '../ui/button'
import { ErrorLine } from '../ui/form-parts'
import { useAsyncAction } from '../workspace/shared/use-async-action'
import type { LinkDraft } from './link-draft'
import type { RequirementFieldsDraft } from './use-requirement-draft'

const fields: Partial<Record<keyof RequirementFieldsDraft, string>> = {
  get title() { return t('需求标题') }, get category() { return t('类型') }, get direction() { return t('业务线') }, get versionId() { return t('版本') }, get state() { return t('状态') },
  get priority() { return t('优先级') }, get assignee() { return t('负责人') }, get assigneeActorId() { return t('负责人编号') }, get productActorId() { return t('产品确认人') },
  get engineerId() { return t('研发接收人') }, get labels() { return t('标签') }, get squadId() { return t('小队') }, get plannedDate() { return t('计划日') }, get background() { return t('需求背景') },
  get implementation() { return t('实现逻辑') }, get scope() { return t('交付范围') }, get acceptance() { return t('验收条件') }, get sourceUrl() { return t('原始需求链接') },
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
