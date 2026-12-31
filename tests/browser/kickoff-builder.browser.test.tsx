import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { BotBuilder, WorkflowBuilder } from '@/components/workspace/kickoff/builder'
import type { WizardState } from '@/components/workspace/kickoff/use-wizard'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { useTeamStore } from '@/lib/cloud/team-store'
import { scopeKey } from '@/lib/cloud/scope'
import { assignmentKey, saveAssignment } from '@/lib/collab/node-assignments'
import { compile, existing } from '@/lib/kickoff/arrangement'
import { actorChoices, assignActor, assignBot, draftBot, manualWorkflow, workflowTasks } from '@/lib/kickoff/builder'
import { preview } from '@/lib/kickoff/controller'
import { draftFor, type Draft, type Arrangement } from '@/lib/kickoff/draft'
import { kickoffScope } from '@/lib/kickoff/storage'
import { useWorkspace } from '@/lib/workspace-store'
import { makeReq } from './dashboard-fixture'
import { setup } from './kickoff-fixture'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))

const req = makeReq({ id: 7, revision: 1, versionId: 0, title: '重试', acceptance: '保留记录', assigneeActorId: 1 })
const draft = (): Draft => ({ ...draftFor(req.title, req), phase: 'flows', confirmed: true, clarified: true })
const policies = { defaults: {}, policy: {} }
const custom = { id: 'a', title: '核对', role: 'custom' as const }
const coding = { id: 'b', title: '实现', role: 'coder' as const }
const test = { id: 'c', title: '测试', role: 'tester' as const }
const bot = { name: '核对 Bot', instructions: '对照历史记录检查重复项', engine: 'codex' as const }
const workflow = (): TeamWorkflow => ({
  id: 9, teamId: 1, name: '排查', isDefault: true, enabled: true, description: '',
  nodes: [
    { id: 'start', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: '入口' } },
    { id: 'a', position: { x: 1, y: 1 }, data: { kind: 'bot', title: '核对', botActorId: 2 } },
  ],
  edges: [{ source: 'start', target: 'a', id: 'link' }],
})

function props() {
  const w = {
    d: draft(), busy: false, scope: kickoffScope(), agent: { provider: 'codex', ref: 'a'.repeat(64) },
    setError: vi.fn(),
    action: async (work) => { await work(() => {}) },
  } satisfies Pick<WizardState, 'd' | 'scope' | 'action' | 'setError' | 'busy' | 'agent'>
  return { w, onSave: vi.fn<(a: Arrangement) => void>(), onBack: vi.fn() }
}
const btn = (name: string) => page.getByRole('button', { name, exact: true })

it('saves ordered manual tasks through the footer, retaining only their private roles without invoking an agent', async () => {
  const { clean, calls } = setup(req)
  const p = props()
  const footer = document.createElement('div')
  document.body.append(footer)
  try {
    await render(<WorkflowBuilder {...p} footer={footer} />)
    await expect.element(btn('保存草稿')).toBeDisabled()
    await page.getByLabelText('流程名称').fill('核对流程')
    await btn('添加任务').click()
    await page.getByRole('textbox', { name: /任务 01/ }).fill('第一项')
    await btn('添加任务').click()
    await page.getByRole('textbox', { name: /任务 02/ }).fill('第二项')
    await btn('上移任务 02').click()
    await expect.element(page.getByRole('textbox', { name: /任务 01/ })).toHaveValue('第二项')
    await btn('添加任务').click()
    await btn('删除任务 03').click()
    await btn('保存草稿').click()
    const flow = p.onSave.mock.calls[0][0]
    expect(flow.flow.name).toBe('核对流程')
    expect(flow.bots).toHaveLength(1)
    const result = await preview({ ...p.w.d, arrangement: flow }, useWorkspace.getState().data!)
    expect(result.plan!.stages.filter(s => s.slot === 'custom').map(s => s.title)).toEqual(['第二项', '第一项'])
    expect(calls).not.toHaveBeenCalled()
    clean()
  } finally { footer.remove() }
})

it('binds an eligible human or matching team bot at runtime without changing the source template', async () => {
  const flow = workflow()
  const { clean } = setup(req, flow)
  const { actors } = useTeamStore.getState()
  useTeamStore.setState({ actors: [
    ...actors, { ...actors[1], id: 3, displayName: '替补' },
    { ...actors[0], id: 4, userId: 'other' }, { ...actors[1], id: 5, enabled: false },
    { ...actors[1], id: 6, botRole: 'coder' }, { ...actors[1], id: 7, teamId: 10 },
  ] })
  const d = draft()
  const original = existing(flow)
  expect(actorChoices(d, original, 'a').map(a => a.id)).toEqual([1, 2, 3])
  const human = assignActor(d, original, 'a', 1)
  const plan = await preview({ ...d, arrangement: human }, useWorkspace.getState().data!)
  expect(plan.plan!.stages.find(s => s.id === 'a')?.actorId).toBe(1)
  const reassigned = assignActor(d, human, 'a', 3)
  const next = await preview({ ...d, arrangement: reassigned }, useWorkspace.getState().data!)
  expect(next.plan!.stages.find(s => s.id === 'a')?.actorId).toBe(3)
  expect(next.signature).not.toBe(plan.signature)
  expect(reassigned.flow).toEqual(flow)
  expect(original.assignments).toBeUndefined()
  expect(() => compile(d, req, human, { ...policies, policy: { approvals: { a: 1 } } })).toThrow(/独立/)
  expect(() => compile(d, req, human, { ...policies, policy: { bindings: { a: 2 } } })).toThrow()
  expect(() => compile(d, req, human, { ...policies, policy: { actorIds: [2, 3] } })).toThrow()
  const invalid: Record<string, number>[] = [{ a: 4 }, { a: 6 }, { freeze: 1 }, { start: 1 }]
  for (const assignments of invalid)
    expect(() => compile(d, req, { ...original, assignments }, policies)).toThrow()
  clean()
})

it('keeps local approvals and template freshness on a private bot copy and rejects deleted review stages', async () => {
  const flow = workflow()
  const { clean } = setup(req, flow)
  const d = draft()
  const original = existing(flow)
  saveAssignment(assignmentKey(scopeKey(), flow.id, 'a'), { approverId: 1 })
  expect(() => assignActor(d, original, 'a', 1)).toThrow()
  const next = assignBot(d, original, 'a', bot)
  expect(next.flow.id).not.toBe(flow.id)
  expect(next.source).toBeUndefined()
  expect(next.bots[0].botPrompt).toBe(bot.instructions)
  const plan = await preview({ ...d, arrangement: next }, useWorkspace.getState().data!)
  expect(plan.plan!.stages.find(s => s.id === 'a')).toMatchObject({ approverId: 1, actorId: next.bots[0].id })
  const edited = manualWorkflow(d, '复核', [{ ...custom, id: 'replacement' }], next)
  expect(() => compile(d, req, edited, policies)).toThrow(/审核/)
  expect(() => compile(d, req, next, { ...policies, policy: { actorIds: [1, 2] } })).toThrow()
  expect(flow).toEqual(workflow())
  flow.name = '已变更'
  expect(() => compile(d, req, next, policies)).toThrow()
  clean()
})

it('guards task order, coder/tester isolation, stale assignments and unsupported bot fields', () => {
  const { clean } = setup(req)
  const d = draft()
  for (const tasks of [[], [coding], [test, coding], [coding, { ...coding, id: 'dup' }, test], [{ ...custom, title: ' ' }]])
    expect(() => manualWorkflow(d, '开发', tasks)).toThrow()
  const flow = manualWorkflow(d, '开发', [custom, coding, test])
  const stages = compile(d, req, flow, policies).stages
  expect(stages.map(s => s.slot)).toEqual(['freeze', 'custom', 'coder', 'tester', 'review'])
  expect(stages.find(s => s.id === test.id)?.rejectTo).toBe(coding.id)
  expect(() => assignActor(d, flow, 'b', 1)).toThrow()
  expect(() => assignActor(d, flow, 'b', flow.bots.find(b => b.botRole === 'verifier')!.id)).toThrow()
  expect(() => compile(d, req, { ...flow, assignments: { c: 1 } }, policies)).toThrow()
  expect(() => assignBot(d, flow, 'a', { ...bot, instructions: 'password=secret' })).toThrow()
  expect(() => assignBot(d, flow, 'a', { ...bot, engine: 'cursor' })).toThrow()
  const changed = assignActor(d, flow, 'a', 1)
  const edit = manualWorkflow(d, '重排', [coding, test, { ...custom, title: '检查' }], changed)
  expect(workflowTasks(d, edit).tasks.map(t => t.id)).toEqual(['b', 'c', 'a'])
  expect(compile(d, req, edit, policies).stages.find(s => s.id === 'a')).toMatchObject({ title: '检查', actorId: 1 })
  clean()
})

it('creates a manually configured bot and restricts the bound agent to one requested role with editable output', async () => {
  const flow = workflow()
  const { clean, calls } = setup(req, flow)
  const p = { ...props(), arrangement: existing(flow), nodeId: 'a' }
  const editor = await render(<BotBuilder {...p} />)
  await expect.element(btn('填入此角色')).toBeDisabled()
  await page.getByLabelText('Bot 名称').fill(bot.name)
  await page.getByLabelText('任务说明').fill(bot.instructions)
  await btn('填入此角色').click()
  expect(calls).not.toHaveBeenCalled()
  expect(p.onSave.mock.calls[0][0].bots[0]).toMatchObject({ displayName: bot.name, botPrompt: bot.instructions })
  await editor.unmount()
  const answer = (role: string) => JSON.stringify({
    title: '', question: '', assumption: '', acceptance: '', lookup: '', choice: '', reason: '',
    steps: [{ title: '生成的 Bot', role, instructions: '检查重试记录' }],
  })
  calls.mockResolvedValueOnce(answer('custom')).mockResolvedValueOnce(answer('coder'))
  await render(<BotBuilder {...p} ai />)
  await expect.element(page.getByLabelText('Bot 名称')).toHaveValue('生成的 Bot')
  expect(calls).toHaveBeenCalledTimes(1)
  expect(JSON.parse(calls.mock.calls[0][2])).toMatchObject({ operation: 'bot', data: { options: [{ role: 'custom' }] } })
  await page.getByLabelText('任务说明').fill('修订后的说明')
  await btn('填入此角色').click()
  expect(p.onSave.mock.calls[1][0].bots[0].botPrompt).toBe('修订后的说明')
  await expect(draftBot(p.w.scope, p.w.d, p.arrangement, 'a', 'codex')).rejects.toThrow(/不匹配/)
  expect(flow).toEqual(workflow())
  clean()
})
