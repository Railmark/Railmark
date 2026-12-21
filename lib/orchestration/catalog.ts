import type { BotRole } from '../cloud/types'
import type { Message } from '../i18n'

function preset(label: Message, botRole: BotRole, defaultPrompt: string, builtinSkillIds: string[] = []) {
  return { label, botRole, defaultPrompt, builtinSkillIds }
}

export const core = {
  clarifier: preset('需求主持', 'planner', '逐条映射原始诉求和验收条款，区分已确认事实、线索、未验证项。按依赖顺序提出真正阻塞的问题，已回答的不要再问。', ['grill-me']),
  spec_reviewer: preset('需求评审', 'verifier', '独立对照原文与草案，列出漏项、擅自新增的约束和冲突。已有答案的遗漏退回主持修订，只把待决策项交给产品。'),
  architect: preset('架构拆解', 'planner', '按已签署条款拆解任务和依赖，先统一跨仓接口字段和失败语义，再分派前后端。列出每个验收编号对应的任务。', ['prd-to-issues']),
  coder: preset('研发工程师', 'coder', '按验收编号处理最小改动、测试和回滚方案。只读阶段仅给建议，改码阶段只修改独立副本。仅报告有文件或执行记录支持的结果。', ['tdd']),
  tester: preset('测试工程师', 'verifier', '独立逐条核验验收编号、交付记录与实测证据。给出反例和缺失证据。没有实测结果的标为未验证。', ['pstack-review']),
  sre: preset('稳定性顾问', 'custom', '检查故障影响、幂等、灰度、监控和回滚条件，区分阻塞风险与建议。语言语义、边界匹配及运行时行为须引用已有验证证据，否则标记为待核实并给出最小复现用例。'),
}

export const experts = {
  contract: preset('接口契约检查', 'custom', '逐字段对照接口双方类型、分页、空值、错误码与版本兼容性，注明来源。'),
  sql_review: preset('SQL 评审', 'custom', '只读检查数据范围、索引、锁、幂等和回滚路径。缺少执行计划时注明未核实。'),
}

export const catalog = { ...core, ...experts }
export type Slot = keyof typeof catalog
export const slots = Object.keys(catalog) as Slot[]
export function isSlot(value: unknown): value is Slot {
  return typeof value === 'string' && Object.hasOwn(catalog, value)
}

const deliveryReturns = { tester: 'coder', review: 'coder' } as const
const clarificationReturns = { spec_reviewer: 'clarifier' } as const

export const templates = {
  full: { returns: { ...clarificationReturns, ...deliveryReturns }, name: '完整交付', steps: ['clarifier', 'spec_reviewer', 'freeze', 'architect', 'sre', 'coder', 'tester', 'review'] },
  light: { returns: deliveryReturns, name: '轻量交付', steps: ['clarifier', 'freeze', 'coder', 'tester', 'review'] },
  clarify: { returns: clarificationReturns, name: '仅澄清', steps: ['clarifier', 'spec_reviewer', 'freeze'] },
  signed: { returns: deliveryReturns, name: '从已确认需求开始', steps: ['freeze', 'architect', 'coder', 'tester', 'review'] },
} as const
export type Template = keyof typeof templates
