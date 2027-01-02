import type { BotRole } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { DemoStage } from './cold-start-store'

export interface DemoDiffItem {
  id: string
  path: string
  summary: string
  additions: number
  deletions: number
}

export interface DemoCollabStage {
  index: DemoStage
  title: string
  roleLabel: string
  botName: string
  botRole: BotRole
  botId: number
  summary: string
  outputNote: string
  diffs: DemoDiffItem[]
}

export interface DemoRequirementItem {
  id: string
  key: string
  title: string
  state: 'in_progress' | 'todo' | 'done'
  assignee: string
  primaryAction: 'collab' | 'schedule'
}

export interface DemoMetrics {
  completed: number
  total: number
  inProgress: number
  stageNumber: number
  stageTotal: number
}

export interface DemoWorkspaceFixture {
  repoName: string
  versionName: string
  branchName: string
  metrics: DemoMetrics
  requirements: DemoRequirementItem[]
  stages: DemoCollabStage[]
}

export const DEMO_REPO_NAME = 'demo-notes-app'
export const DEMO_BRANCH_NAME = 'feat/weekly-markdown-export'

export function buildDemoMetrics(stage: DemoStage): DemoMetrics {
  const isFinal = stage === 2
  return {
    completed: isFinal ? 1 : 0,
    total: 2,
    inProgress: isFinal ? 0 : 1,
    stageNumber: stage + 1,
    stageTotal: 3,
  }
}

export function getDemoFixture(stage: DemoStage): DemoWorkspaceFixture {
  const isFinal = stage === 2
  return {
    repoName: DEMO_REPO_NAME,
    versionName: t('v1.2 周报与导出'),
    branchName: DEMO_BRANCH_NAME,
    metrics: buildDemoMetrics(stage),
    requirements: [
      {
        id: 'demo-req-1',
        key: 'DEMO-01',
        title: t('支持导出周报 Markdown'),
        state: isFinal ? 'done' : 'in_progress',
        assignee: t('编码助手'),
        primaryAction: 'collab',
      },
      {
        id: 'demo-req-2',
        key: 'DEMO-02',
        title: t('导出前支持筛选日期范围'),
        state: 'todo',
        assignee: t('待安排'),
        primaryAction: 'schedule',
      },
    ],
    stages: [
      {
        index: 0,
        title: t('拆解方案'),
        roleLabel: t('规划助手'),
        botName: t('方案规划'),
        botRole: 'planner',
        botId: 901,
        summary: t('已确认按自然周聚合笔记标题与摘要，并保持导出文件与本地编辑内容一致。'),
        outputNote: t('产物：导出字段清单与日期边界说明'),
        diffs: [
          {
            id: 'd-spec-1',
            path: 'docs/export-weekly-plan.md',
            summary: t('明确标题分组、空周文案与时间戳格式'),
            additions: 46,
            deletions: 0,
          },
          {
            id: 'd-spec-2',
            path: 'src/export/types.ts',
            summary: t('补充周报导出参数与返回结构定义'),
            additions: 24,
            deletions: 3,
          },
        ],
      },
      {
        index: 1,
        title: t('编码开发'),
        roleLabel: t('开发助手'),
        botName: t('代码实现'),
        botRole: 'coder',
        botId: 902,
        summary: t('已在隔离分支实现 Markdown 序列化与下载按钮，尚未修改主分支代码。'),
        outputNote: t('产物：可预览的周报导出实现与单元测试'),
        diffs: [
          {
            id: 'd-code-1',
            path: 'src/export/format-markdown.ts',
            summary: t('按日期倒序输出章节与待办勾选列表'),
            additions: 78,
            deletions: 6,
          },
          {
            id: 'd-code-2',
            path: 'src/components/export-menu.tsx',
            summary: t('新增导出 Markdown 菜单项与空数据提示'),
            additions: 39,
            deletions: 8,
          },
        ],
      },
      {
        index: 2,
        title: t('测试验收'),
        roleLabel: t('验收助手'),
        botName: t('质量核验'),
        botRole: 'verifier',
        botId: 903,
        summary: t('已完成多语言字符、空周导出与超长标题换行的校验，结果已汇总待确认。'),
        outputNote: t('产物：校验报告与可回溯改动清单'),
        diffs: [
          {
            id: 'd-test-1',
            path: 'tests/export-markdown.test.ts',
            summary: t('覆盖空周、跨月日期与特殊符号转义用例'),
            additions: 64,
            deletions: 0,
          },
          {
            id: 'd-test-2',
            path: 'docs/export-check-summary.md',
            summary: t('记录验收检查结果与回滚说明'),
            additions: 19,
            deletions: 0,
          },
        ],
      },
    ],
  }
}
