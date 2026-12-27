import { requirementStateLabel } from '@/lib/constants'
import type { CollabDoc } from '@/lib/collab/types'
import type { Comment } from '@/lib/discussion/types'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'

type Issue = Pick<Requirement, 'state' | 'assignee' | 'latestLog' | 'plannedDate' | 'versionId' | 'projects'>

export function issueStage(item: Issue, comments: Comment[], version?: string, report?: CollabDoc, checklist?: string) {
  const { state, assignee, latestLog, plannedDate, projects } = item
  const date = plannedDate ? t('计划日期 {0}', plannedDate) : t('未定日期')
  const progress = projects.length ? t('项目交付 · {0} / {1}', projects.filter(p => p.state === 'done' || p.state === 'merged').length, projects.length) : ''
  const records = t('查看记录')
  switch (state) {
    case 'backlog':
      return { title: version ? t('已安排至 {0}', version) : item.versionId ? t('待核对') : t('尚未安排版本'), note: date, action: records }
    case 'todo':
      return { title: assignee ? t('{0} 负责开发', assignee) : t('待开始'), note: date, action: records }
    case 'in_progress':
      return { title: t('开发中'), note: progress || latestLog || assignee || date, action: t('查看进度') }
    case 'in_review': {
      const roots = comments.filter(row => !row.replyTo && (!row.rootId || row.id === row.rootId))
      const open = roots.filter(row => !row.resolvedAt)
      const selected = open.at(-1) ?? roots.at(-1)
      const title = open.length ? t('有 {0} 条讨论待解决', open.length) : selected ? t('所有讨论已解决') : t('等待评审')
      return { title, note: selected ? [selected.authorName, selected.body].filter(Boolean).join(' · ') : latestLog || assignee || date,
        action: t('查看评审'), comment: selected }
    }
    case 'testing':
      return { title: t('等待验收'), note: checklist || report?.summary || latestLog || assignee || date, action: t('查看验收') }
    case 'done':
      return { title: t('需求已完成'), note: report?.summary || progress || latestLog || t('暂无验收报告'),
        action: report || projects.length ? t('查看交付') : records }
    default:
      return { title: requirementStateLabel(state), note: latestLog || assignee, action: t('查看历史') }
  }
}
