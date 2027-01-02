import type { Requirement, SaveRequirementInput } from '../mygo'
import type { TeamWorkflow, TeamActor } from '../cloud/types'
import { BUILTIN_BOT_SKILLS } from '../cloud/bot-skills-catalog'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { appLocale } from '../i18n'

export const label = (cn: string, en: string) => (appLocale === 'zh-CN' ? cn : en)
export type Turn = 'clarify' | 'people' | 'flows' | 'create' | 'revise' | 'bot'
export type StepIdea = { title: string; role: string; instructions: string }
export type Reply = Partial<
  Record<
    'title' | 'question' | 'assumption' | 'acceptance' | 'lookup' | 'choice' | 'reason' | 'productId' | 'engineerId' | 'topic',
    string
  >
> & { steps?: StepIdea[] }
export type Target = {
  projectId: number
  directoryId: number
  group: string
  branch: string
  name: string
  state?: string
  baseBranch?: string
  pushTarget?: string
}
export type Arrangement = {
  flow: TeamWorkflow
  bots: TeamActor[]
  source?: string
  edits: Record<string, string>
  assignments?: Record<string, number>
  base?: TeamWorkflow
}
export type Outcome = {
  id: number
  versionId: number
  session?: string
  status: 'manual' | 'waiting' | 'started' | 'pending' | 'failed'
  reason?: string
}
export type DocumentContext = { background?: string; scope?: string; implementation?: string; sections?: number }
export const hasDocumentContext = (d: Pick<Draft, 'documentContext'>) => (d.documentContext?.sections ?? 0) > 0
export interface Draft {
  id: string
  version: number
  issueId: number
  revision?: number
  saveRequestId?: string
  documentContext?: DocumentContext
  versionId?: number
  squadId?: number
  direction?: string
  category?: string
  seed?: Omit<SaveRequirementInput, 'projects'>
  diff?: { name: string; before: string; after: string }
  proposalHash?: string
  previewRequest?: string
  recommended?: number
  sourceVersion?: number
  references?: { key: string; term: string; commit: string }[]
  botEngine?: TeamActor['botEngine']
  original: string
  title: string
  acceptance: string
  question: string
  assumption: string
  answers: { question: string; answer: string; topic?: string }[]
  suggestions?: string[]
  ownerReason?: string
  confirmed: boolean
  phase: 'clarify' | 'people' | 'flows' | 'preview'
  lookup?: string
  input?: string
  owner?: number
  product?: number
  engineer?: number
  previousOwner?: string
  reason?: string
  targets: Target[]
  arrangement?: Arrangement
  rejected?: boolean
  manual?: boolean
  result?: Outcome
  request?: string
  digest?: string
  savedId?: number
  approvedAt?: string
  intent?: import('../mygo').SaveRequirementInput
  clarified?: boolean
  topic?: string
  choices?: { id: number; name: string; version: string }[]
  unavailable?: string[]
  published?: boolean
}
export function draftFor(original: string, req?: Requirement): Draft {
  return {
    id: req ? 'issue-' + req.id : crypto.randomUUID(),
    version: 0,
    issueId: req?.id ?? 0,
    revision: req?.revision,
    versionId: req?.versionId,
    squadId: req?.squadId,
    direction: req?.direction,
    category: req?.category,
    original,
    title: req?.title ?? '',
    acceptance: req?.acceptance ?? '',
    answers: [],
    question: '',
    assumption: '',
    confirmed: false,
    phase: 'clarify',
    owner: req?.assigneeActorId || undefined,
    previousOwner: req?.assignee,
    product: req?.productActorId || undefined,
    engineer: req?.engineerId || undefined,
    targets: (req?.projects ?? []).map((p) => ({
      projectId: p.projectId,
      directoryId: p.directoryId,
      name: p.projectName,
      group: p.group,
      branch: p.branch,
    })),
  }
}

const instructions: Record<Turn, string> = {
  clarify:
    '仅提出一个会改变业务规则、范围或验收的阻塞问题 question。可选回答写入 steps，最多 3 项，每项 role=custom，title 为可直接采用的简短回答，instructions 为空，不在问题中重复列选项。给出简短 title 和更新后的完整可验证 acceptance，保留已确认条款。无阻塞时 question 为空且 steps 为空。推断只放 assumption。仅当代码现状会影响决策时用 lookup 给单个代码检索词。不得重复已答问题。用 topic 为 question 返回简短可读的主题名，同义问题沿用历史 topic。修改历史回答时，以最新回答为准，替换已过时的验收条款。',
  people:
    '仅在提供的人选中推荐缺位负责人，choice 为 ID 字符串，reason 为匹配理由。保留已有负责人。若未指定产品确认人或研发接收人，按成员职责分别在 productId 和 engineerId 字段提供相应成员 ID，无依据留空。',
  flows: '根据已确认条款、人员和项目从候选流程中选一条，choice 为 ID 字符串，reason 解释选择。无合适项则 choice 为空。不要创建。',
  create:
    '仅为当前需求设计串行交付。title 为流程名，steps 为必要的 Bot 步骤，每步写职责 role、任务 title、明确的 instructions。需要代码改动时使用 coder、tester 各一次并按此顺序。无需重复澄清，人工关卡由系统处理。',
  revise: '仅修改指定节点的任务说明，返回唯一一个 step，title 是新的任务说明。不要改变其他节点、身份、审批或上下游关系。',
  bot: '仅针对指定角色起草一个需求专用 Bot。steps 只能返回一项，role 必须沿用 options 提供的角色，title 是简短 Bot 名称，instructions 说明该角色的职责、输入、产出及本需求约束。不得改变审批或自行授权。',
}
export function controllerInput(d: Draft, op: Turn, text: string, options: unknown = []) {
  const data = {
    original: d.original,
    documentContext: d.documentContext,
    title: d.title,
    answers: d.answers,
    pending: d.question,
    acceptance: d.acceptance,
    input: text,
    owner: d.owner,
    product: d.product,
    engineer: d.engineer,
    projects: d.targets.map((p) => p.name),
    options,
  }
  const serialized = JSON.stringify(data)
  const ctx = d.documentContext
  if (
    detectMachineLeakReason(serialized) ||
    [text, d.original, d.acceptance, ctx?.background || '', ctx?.scope || '', ctx?.implementation || ''].some((v) =>
      detectMachineLeakReason(v),
    )
  )
    throw Error(label('请移除源码、凭据或本机路径', 'Remove source, credentials and local paths.'))
  return JSON.stringify({
    operation: op,
    language: appLocale,
    instruction: instructions[op],
    skill: op === 'clarify' ? BUILTIN_BOT_SKILLS.find((s) => s.id === 'grill-me')?.instructions : undefined,
    data,
  })
}
export function parseReply(raw: string): Reply {
  const reply = JSON.parse(raw)
  if (
    !reply ||
    typeof reply !== 'object' ||
    Array.isArray(reply) ||
    ['title', 'question', 'assumption', 'acceptance', 'lookup', 'choice', 'reason'].some((k) => typeof reply[k] !== 'string') ||
    ['topic', 'productId', 'engineerId'].some((k) => reply[k] !== undefined && typeof reply[k] !== 'string') ||
    !Array.isArray(reply.steps) ||
    reply.steps.length > 16 ||
    reply.steps.some(
      (s: StepIdea) =>
        !s || typeof s.title !== 'string' || !s.title.trim() || typeof s.role !== 'string' || typeof s.instructions !== 'string',
    ) ||
    detectMachineLeakReason(raw)
  )
    throw Error(label('Agent 返回无效，请重试', 'Invalid Agent response. Try again.'))
  return reply
}

const normalized = (s: string) => s.replace(/[\s\p{P}]/gu, '').toLowerCase()
export function applyAnswer(d: Draft, text: string, reply: Reply): Draft {
  const answers = [...d.answers]
  if (text.trim()) answers.push({ question: d.question, answer: text.trim(), topic: d.topic })
  const question = reply.question?.trim() || ''
  const topic = reply.topic?.trim()
  const repeated =
    question && answers.some((a) => normalized(a.question) === normalized(question) || (!!topic && a.topic === topic))
  return {
    ...d,
    clarified: true,
    topic: repeated ? undefined : topic,
    suggestions:
      question && !repeated
        ? [
            ...new Set(
              reply.steps
                ?.filter((s) => s.role === 'custom')
                .map((s) => s.title.trim())
                .filter((t) => t.length <= 120),
            ),
          ].slice(0, 3)
        : [],
    input: '',
    answers,
    question: repeated ? '' : question,
    assumption: reply.assumption?.trim() || '',
    original: d.original,
    title: d.title || reply.title?.trim() || d.original.slice(0, 80) || d.documentContext?.background?.slice(0, 80) || '',
    acceptance: reply.acceptance?.trim() || d.acceptance,
    lookup: reply.lookup?.trim() || undefined,
    confirmed: false,
  }
}
export function confirmDraft(d: Draft): Draft {
  if (
    !d.clarified || (!d.original.trim() && !hasDocumentContext(d) && !d.issueId && !d.title.trim()) || !d.title.trim() ||
    d.question.trim() || !d.acceptance.trim() || d.input?.trim()
  )
    throw Error(label('请完成待确认事项并核对验收条件', 'Resolve pending decisions and review acceptance criteria.'))
  return { ...d, title: d.title.trim(), acceptance: d.acceptance.trim(), confirmed: true }
}
