export const GROUPS = [
  { id: 'frontend', label: '前端' },
  { id: 'backend', label: '后端' },
] as const

export const STATES = [
  { id: 'todo', label: '待开始' },
  { id: 'in_progress', label: '开发中' },
  { id: 'testing', label: '待联调' },
  { id: 'done', label: '已完成' },
] as const

export const REQUIREMENT_STATES = [
  { id: 'backlog', label: '待规划' },
  { id: 'todo', label: '待开始' },
  { id: 'in_progress', label: '开发中' },
  { id: 'in_review', label: '待评审' },
  { id: 'testing', label: '测试中' },
  { id: 'done', label: '已完成' },
  { id: 'canceled', label: '已取消' },
] as const

export const PRIORITIES = [
  { id: 'urgent', label: '紧急', rank: 0 },
  { id: 'high', label: '高', rank: 1 },
  { id: 'medium', label: '中', rank: 2 },
  { id: 'low', label: '低', rank: 3 },
  { id: 'none', label: '无优先级', rank: 4 },
] as const

export const VERSION_HEALTHS = [
  { id: 'on_track', label: '正常' },
  { id: 'at_risk', label: '有风险' },
  { id: 'off_track', label: '延期' },
] as const

export const REQUIREMENT_CATEGORIES = [
  { value: 'business', label: '业务需求' },
  { value: 'technical', label: '技术项目' },
  { value: 'uncategorized', label: '未分类' },
] as const

export const REQUIREMENT_DIRECTIONS = [
  { id: 'frontend', label: '前端' },
  { id: 'backend', label: '后端' },
  { id: 'fullstack', label: '全栈' },
  { id: 'design', label: '设计' },
  { id: 'mobile', label: '移动端' },
  { id: 'infra', label: '基础设施' },
  { id: 'docs', label: '文档' },
  { id: 'up', label: '上游' },
  { id: 'down', label: '下游' },
] as const

export const DIRECTION_LABELS: Record<string, string> = Object.fromEntries(
  REQUIREMENT_DIRECTIONS.map(item => [item.id, item.label]),
)

export const SUGGESTED_BUSINESS_LINES = [
  '核心交易',
  '支付结算',
  '用户增长',
  'AI 与自动化',
  '开放平台',
  '基础架构',
] as const

export function requirementDirectionLabel(direction: string) {
  const clean = direction.trim()
  if (!clean) return ''
  return DIRECTION_LABELS[clean.toLowerCase()] ?? clean
}

export function requirementCategoryLabel(category: string) {
  return REQUIREMENT_CATEGORIES.find(option => option.value === category)?.label ?? '未分类'
}

export function requirementStateLabel(state: string) {
  return REQUIREMENT_STATES.find(item => item.id === state)?.label
    ?? STATES.find(item => item.id === state)?.label
    ?? state
}

export function priorityLabel(priority: string) {
  return PRIORITIES.find(item => item.id === priority)?.label ?? '无优先级'
}

export function priorityRank(priority: string) {
  return PRIORITIES.find(item => item.id === priority)?.rank ?? 4
}
