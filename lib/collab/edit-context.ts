import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import type { codingInputs } from './coding-inputs'
import { acceptanceTags } from './documents'
import { riskAdvice } from './delivery-evidence'
import type { CollabSession } from './types'
import type { Requirement } from '../mygo'

type Collaboration = ReturnType<typeof codingInputs>['context']

export function editContext(input: Collaboration, session: CollabSession, req: Requirement,
  workflow: { instructions?: string } & Record<string, unknown> = {}) {
  const collaboration = {
    requirements: input.requirements && sanitizeHumanText(input.requirements),
    plan: input.plan && sanitizeHumanText(input.plan),
    decisions: input.decisions.map(sanitizeHumanText),
  }
  const tags = acceptanceTags(session, req)
  const instructions = [
    workflow.instructions,
    session.workflowSnapshot && '逐项核对验收场景、操作步骤和预期，列出相应测试用例、验证命令和未实测项。返修仅处理当前反馈涉及的范围。',
    session.workflowSnapshot && '已有实现满足全部要求时，保留原分支，列出实现位置、对应测试和待核验项。避免无意义的代码改动。',
    riskAdvice(session, req),
    '请在对应的实测用例名称中标注当前验收编号，按需求页顺序使用 ' + JSON.stringify(tags) + '。',
  ].filter(Boolean).join('\n')
  const raw = JSON.stringify({ ...workflow, instructions, collaboration })
  if (new TextEncoder().encode(raw).length > 64 * 1024)
    throw Error('代码变更资料超过 64 KiB，请精简需求页、实施方案或反馈后重试')
  return raw
}
