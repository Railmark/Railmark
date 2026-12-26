import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import type { codingInputs } from './coding-inputs'
import { acceptanceTags } from './documents'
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
    '请在对应的实测用例名称中标注当前验收编号，按需求页顺序使用 ' + JSON.stringify(tags) + '。',
  ].filter(Boolean).join('\n')
  const raw = JSON.stringify({ ...workflow, instructions, collaboration })
  if (new TextEncoder().encode(raw).length > 64 * 1024)
    throw Error('改码资料超过 64 KiB，请精简需求页、实施方案或反馈后重试')
  return raw
}
