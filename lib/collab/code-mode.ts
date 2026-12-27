import { codeRecords, safeCell } from './code-records'
import { mysqlChecks, passedCases, table, type Outcome } from './documents'
import type { nodeInputs } from './flow-inputs'
import type { CollabStage } from './types'

export interface CodeContract {
  receipt?: import('./delivery-records').DeliveryRecord
  repositories?: string[]
  measured?: Map<string, string>
  stage: CollabStage
  inputs: ReturnType<typeof nodeInputs>
  changes?: unknown[]
  consultTargets?: { id: string }[]
  tags: string[]
  decisions: { cardId: string, answers: { id: string, answer: string }[] }[]
  questions: boolean
  revision: boolean
  consult: boolean
  reports: string[]
  mysql: boolean
  risk?: string
}

function calls({ stage, tags, decisions, questions, revision, consult, mysql, changes, consultTargets }: CodeContract) {
  const allowed = ['reply']
  if (consult) return allowed
  if (revision) return [...allowed, 'replacement']
  if (consultTargets?.length) allowed.push('ask')
  if (questions) allowed.push('question', 'questions')
  if (stage.nodePolicy) allowed.push('output')
  if (stage.nodePolicy && decisions.some(card => card.answers.length)) allowed.push('decision')
  if (stage.nodePolicy?.review || stage.slot === 'spec_reviewer') allowed.push('passed', 'cite')
  if (stage.nodePolicy?.review) allowed.push('finding')
  if (stage.nodePolicy?.review && changes?.length) allowed.push('recheck')
  if (stage.slot === 'clarifier' && allowed.includes('decision')) allowed.push('acceptanceLink')
  if (stage.slot === 'clarifier') allowed.push('requirements', 'correction', 'acceptance', 'scope')
  if (['architect', 'coder'].includes(stage.slot)) {
    allowed.push('scope', 'modules', 'contracts', 'rollback', 'validation')
    if (mysql) allowed.push('mysqlChecks')
  }
  if (stage.slot === 'contract') allowed.push('contracts')
  if (stage.slot === 'tester') allowed.push('environment', 'results', 'defects')
  if (tags.length && ['architect', 'coder', 'custom'].includes(stage.slot)) allowed.push('task')
  if (tags.length && !['clarifier', 'spec_reviewer'].includes(stage.slot)) allowed.push('probe')
  return allowed
}

export function codeInstructions(contract: CodeContract) {
  const allowed = calls(contract)
  const has = (name: string) => allowed.includes(name)
  return [
    '本轮仅可调用 ' + allowed.join('、') + '。按节点职责和 policy.requirements 作答，未核对项写入 reply。实测凭据只由验证器提供。禁止代替真人审批。',
    has('ask') && '有待核对的问题可用 ask(目标节点ID,问题) 咨询 consultTargets 中的一个节点。仅提供问题和 reply，等待答复后再提交结论。',
    has('question') && '只询问阻塞事项，按依赖组织题单，已答或不适用的问题不再问。同义问题沿用 topic，有冲突时设 reconfirm:true。多选用 multiple，条件题用 when 关联前题的精确选项。',
    has('output') && '用 output 提交完整产物正文，满足 policy.outputName 和 policy.requirements。',
    has('decision') && '逐项用 decision 引用 decisions 的 cardId 和回答 id，第三个参数必须是' +
      (has('acceptanceLink') ? '有效需求条款原文。用 acceptanceLink 按相同参数引用对应验收标准原文。' : ' output 中落实该答复的原文。'),
    has('recheck') && '按 changes 的新增、移除和影响逐项复核，含已解决项。用 recheck(findingId,新版原文,状态,依据)，状态为 resolved、open 或 recurred。',
    has('cite') && '逐份核对 inputs。用 cite 引用上游 messageId 和原句。全部输入已核对、无问题和未核对项时才用 passed(true)。',
    has('finding') && '用 finding 记录对应问题及建议。',
    has('requirements') && '保留原编号顺序，提炼新增诉求和修正，给出完整验收标准。',
    has('contracts') && '跨仓共享字段逐行写字段名:类型，例如 page:number。',
    has('validation') && '说明变更边界、涉及模块、接口、回滚与验证计划。未执行的命令标为待验证。',
    has('mysqlChecks') && '按顺序核对 MySQL 红线。' + mysqlChecks.join('、'),
    has('task') && '按 acceptanceTags 拆分任务，任务编号为 T1、T2 等，依赖引用同轮任务编号。',
    has('task') && contract.repositories?.length && '用 task("T1","交付范围",["AC1"],[],["1"]) 指定涉及的仓库序号。省略第 5 个参数时关联全部仓库。',
    has('probe') && '逐项给出场景、输入与预期。验收编号须与 acceptanceTags 完全匹配。没有对应验证器证据时，实际结果只写“未实测”。',
    has('results') && '按 acceptanceTags 顺序提交 results，逐项核对 verifiedTags。仅有对应标签的验证器回执才可写通过。缺少证据写未实测。列出环境和缺陷。',
    contract.revision && '仅按最后一条批注修订指定 docId 和 anchor。replacement 只含该段正文，不含标题、编号或表格。不得修改门禁或宣称新增实测。',
    contract.consult && '仅答复本轮 consultation，结合提问、引用和其他成员意见独立分析。禁止代码变更、实测、正式评审或确认。',
  ].filter(Boolean).join('\n')
}

function prepareFields(value: Record<string, unknown>, contract: CodeContract) {
  const fields = { reply: ['summary', 'unverifiedItems'], question: ['question', 'options'], decision: ['decisions'], recheck: ['rechecks'], acceptanceLink: ['acceptanceLinks'],
    finding: ['findings'], cite: ['citations'], correction: ['corrections'], task: ['tasks'], probe: ['probes'] }
  const allowed = ['codeMode', 'evidence', ...calls(contract).flatMap(name => fields[name as keyof typeof fields] ?? [name])]
  if (value.codeMode !== true) {
    // Legacy JSON may include unrelated fields. Preserve question checks and
    // ignore any program-only fields that lack the bridge's trusted marker.
    if (!contract.consult && !contract.revision) allowed.push('questions', 'question', 'options')
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key) || ['probes', 'tasks'].includes(key)) delete value[key]
    }
  } else if (Object.keys(value).some(key => !allowed.includes(key))) throw Error('当前节点不允许该调用')
}

function checkDecisions(result: Outcome, contract: CodeContract) {
  const expected = contract.decisions.flatMap(card => card.answers.map(answer => JSON.stringify([card.cardId, answer.id])))
  const seen = new Set<string>()
  for (const row of result.decisions ?? []) {
    const key = JSON.stringify([row.cardId, row.questionId])
    if (seen.has(key) || !expected.includes(key) || (contract.stage.slot !== 'clarifier' && !result.output?.includes(row.clause)))
      throw Error('答复引用无效，请核对题单和产物中的落实条款')
    seen.add(key)
  }
  // The existing node-output writer marks unanswered clauses as pending.
  if (result.passed && expected.some(id => !seen.has(id))) result.unverifiedItems.push('仍有已答问题未落实到产物')
}

function checkReview(value: Record<string, unknown>, result: Outcome, contract: CodeContract) {
  const { inputs } = contract
  const cited = new Set<string>()
  const citations: string[][] = []
  const rows = value.citations ?? []
  if (!Array.isArray(rows)) throw Error('评审引用格式无效')
  for (const row of [...rows, ...(result.findings ?? [])]) {
    const input = inputs.find(item => item.messageId === row?.inputId)
    const quote = typeof row?.quote === 'string' && row.quote.trim()
    if (!input || !quote || ![input.text, input.output, input.document].some(text => text?.includes(quote)))
      throw Error('评审必须引用当前上游产物的原文')
    cited.add(input.messageId!)
    citations.push([safeCell(input.title), safeCell(quote), safeCell(row.text || '已引用')])
  }
  const incomplete = !inputs.length || inputs.some(input => !cited.has(input.messageId!))
  if (result.passed && incomplete && value.codeMode === true) throw Error('评审通过须逐份引用原文')
  if (result.passed && (incomplete || contract.risk ||
    (contract.stage.nodePolicy?.outputName && !result.output) ||
    result.findings?.length || result.questions || result.question || result.unverifiedItems.length)) {
    result.passed = false
    if (incomplete) result.unverifiedItems.push('待复核 · 评审须逐份引用上游原文')
  }
  if (!result.passed) {
    const status = '评审意见 · 待复核'
    result.summary = status + ' · ' + result.summary
    if (result.output) result.output = status + '\n\n' + result.output
  }
  if (citations.length) result.codeRecords = [result.codeRecords, table(['上游产物', '核对原文', '评审意见'], citations)].filter(Boolean).join('\n\n')
}

function validateCodeResult(contract: CodeContract, value: Record<string, unknown>, result: Outcome) {
  if (contract.consult) return true
  if (result.advice) return true
  if (contract.revision) {
    if (value.codeMode === true && !result.replacement) throw Error('修订缺少替换正文')
    return
  }
  const cases = contract.measured ?? passedCases(contract.reports)
  const { stage, tags } = contract
  const tasks: import('./delivery-records').DeliveryTask[] = []
  if (value.codeMode === true) result.codeRecords = codeRecords(value, tags, new Set(cases.keys()), stage.slot,
    result.unverifiedItems, contract.repositories?.length, tasks, contract.receipt)
  if (tasks.length) result.delivery = { checks: [], tasks }
  if (stage.slot === 'tester') {
    if (value.codeMode === true && result.results && result.results.length !== tags.length) throw Error('测试结论须按当前验收条件逐项提交')
    result.results = tags.map((tag, index) => cases.has(tag) ? result.results?.[index] || '未实测' : '未实测')
  }
  if (value.codeMode === true && result.mysqlChecks && result.mysqlChecks.length !== mysqlChecks.length) throw Error('MySQL 核对项数量不符')
  checkDecisions(result, contract)
  if (stage.nodePolicy?.review || stage.slot === 'spec_reviewer') {
    checkReview(value, result, contract)
    return true
  }
}

export function codeOutcomePolicy(contract: CodeContract) {
  return {
    prepare: (value: Record<string, unknown>) => prepareFields(value, contract),
    validate: (value: Record<string, unknown>, result: Outcome) => validateCodeResult(contract, value, result),
  }
}
