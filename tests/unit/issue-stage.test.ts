import { expect, test } from 'vitest'
import { issueStage } from '@/components/workspace/requirement/issue-stage'
import type { CollabDoc } from '@/lib/collab/types'
import type { Comment } from '@/lib/discussion/types'
import { t } from '@/lib/i18n'

const issue = { state: 'backlog', assignee: 'Lee', versionId: 0, latestLog: '', plannedDate: '2026-12-29', projects: [] }

test('未入版不等于没有计划日期', () => {
  expect(issueStage(issue, [])).toMatchObject({ title: t('尚未安排版本'), note: t('计划日期 {0}', '2026-12-29') })
  expect(issueStage({ ...issue, plannedDate: '', versionId: 1 }, [], 'V2')).toMatchObject({
    title: t('已安排至 {0}', 'V2'), note: t('未定日期'),
  })
})

test('评审按讨论主题计数，回复不重复计数，定位到未解决主题', () => {
  const root: Comment = { id: 'r', rootId: 'r', authorId: 1, authorName: 'Lee', body: 'Retry?', createdAt: '', requirementId: 12 }
  const rows = [root, { ...root, id: 'reply', replyTo: 'r' }, { ...root, id: 'r2', rootId: 'r2', resolvedAt: '2026-12-27' }]
  const review = { ...issue, state: 'in_review' }
  expect(issueStage(review, rows)).toMatchObject({ title: t('有 {0} 条讨论待解决', 1), comment: root })
  expect(issueStage(review, rows.map(row => ({ ...row, resolvedAt: '2026-12-27' }))).title).toBe(t('所有讨论已解决'))
  expect(issueStage(review, []).title).toBe(t('等待评审'))
})

test('完成状态不代表有报告，存在真实验收报告时才展示交付入口', () => {
  const done = { ...issue, state: 'done' }
  expect(issueStage(done, [])).toMatchObject({ action: t('查看记录'), note: t('暂无验收报告') })
  const report: CollabDoc = { id: 'r', actorId: 1, kind: 'report', version: 1, title: 'Report', summary: '2/3', markdown: '', createdAt: '' }
  expect(issueStage(done, [], undefined, report)).toMatchObject({ action: t('查看交付'), note: '2/3' })
  expect(issueStage({ ...done, state: 'canceled' }, [], undefined, report).action).toBe(t('查看历史'))
})

test('研发和验收入口与所属阶段对应', () => {
  expect(issueStage({ ...issue, state: 'in_progress' }, []).action).toBe(t('查看进度'))
  expect(issueStage({ ...issue, state: 'testing' }, [], undefined, undefined, '1/2')).toMatchObject({
    action: t('查看验收'), note: '1/2',
  })
})

test('已合入的分支计入交付进度，待评审分支不计入', () => {
  const projects = ['done', 'merged', 'in_review'].map((state, projectId) => ({
    projectId, state, directoryId: 0, projectName: '', path: '', group: '', branch: '', baseBranch: '', pushTarget: '', conflicts: [],
  }))
  expect(issueStage({ ...issue, state: 'in_progress', projects }, []).note).toBe(t('项目交付 · {0} / {1}', 2, 3))
})
