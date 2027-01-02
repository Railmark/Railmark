import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { KickoffEntry } from '@/components/workspace/kickoff/entry'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Automation } from '@/lib/mygo-automation'
import { kickoffScope, savedFor } from '@/lib/kickoff/storage'
import { makeReq } from './dashboard-fixture'

import { setup } from './kickoff-fixture'
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
const btn = (name: string) => page.getByRole('button', { name, exact: true })
const fill = (name: string, text: string) => page.getByLabelText(name).fill(text)

it('AC1/2/5 resumes batch import in place and creates exactly one manual handoff', async () => {
  const { clean, calls, save, execute } = setup()
  const first = await render(<KickoffEntry />)
  await btn('需求助手').click()
  await fill('原始需求', '批量导入')
  await btn('开始澄清').click()
  await expect.element(page.getByText(/部分导入失败怎么办/)).toBeVisible()
  expect(btn('确认需求').query()).toBeNull()
  const id = savedFor(kickoffScope(), 0)!.id
  await btn('保存退出').click()
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  await first.unmount()
  await render(<KickoffEntry />)
  await btn('需求助手').click()
  await fill('补充回答', '仅重试失败行')
  await btn('发送').click()
  await btn('核对草稿').click()
  await btn('确认需求').click()
  await btn('安排执行').click()
  await expect.element(btn('交付流程')).toBeEnabled()
  expect(savedFor(kickoffScope(), 0)?.owner).toBe(1)
  clean()
  await btn('交付流程').click()
  await btn('人工处理').click()
  await btn('预览开工').click()
  await expect.element(btn('开始执行')).toBeVisible()
  expect(savedFor(kickoffScope(), 0)?.id).toBe(id)
  expect(calls.mock.calls.map((c) => JSON.parse(c[2]).operation)).toEqual(['clarify', 'clarify', 'diagram', 'create'])
  clean()
  await btn('开始执行').click()
  await expect.element(page.getByText('已交给负责人')).toBeVisible()
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][4]).toMatchObject({ assigneeActorId: 1, acceptance: '仅重试失败行' })
  expect(execute).not.toHaveBeenCalled()
})

it('AC4/5/6 reuses an existing workflow and edits one task without mutating the template or launching from preview', async () => {
  await page.viewport(1328, 820)
  const req = makeReq({
    id: 3,
    revision: 1,
    versionId: 0,
    title: '创建成功但被筛选隐藏',
    acceptance: '能定位新增项',
    assigneeActorId: 1,
  })
  const flow: TeamWorkflow = {
    id: 9,
    teamId: 1,
    name: '排查',
    isDefault: true,
    enabled: true,
    description: '',
    nodes: [
      { id: 'start', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: '入口' } },
      { id: 'a', position: { x: 1, y: 1 }, data: { kind: 'bot', title: '定位', botActorId: 2 } },
    ],
    edges: [{ source: 'start', target: 'a', id: 'link' }],
  }
  const before = JSON.stringify(flow)
  const { clean, calls, save, ledger, execute } = setup(req, flow)
  await render(<KickoffEntry issue={req} />)
  await btn('需求助手').click()
  await btn('开始澄清').click()
  await btn('核对草稿').click()
  await btn('确认需求').click()
  await btn('安排执行').click()
  await expect.element(btn('交付流程')).toBeEnabled()
  expect(savedFor(kickoffScope(), 3)?.owner).toBe(1)
  clean()
  await btn('预览开工').click()
  await page.getByRole('button', { name: /^0. .*定位/ }).click()
  await btn('调整任务').click()
  await fill('调整说明', '补充筛选条件')
  await btn('仅调整该节点').click()
  await expect.element(page.getByText('核对筛选条件').first()).toBeVisible()
  expect(JSON.stringify(flow)).toBe(before)
  expect(calls.mock.calls.map((c) => JSON.parse(c[2]).operation)).toEqual(['clarify', 'diagram', 'flows', 'revise'])
  await btn('关闭').click()
  await btn('保存退出').click()
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  clean()
  await btn('需求助手').click()
  await btn('继续安排').click()
  await btn('重新核对方案').click()
  await btn('开始执行').click()
  await expect.poll(() => ledger.save.mock.calls.length).toBeGreaterThan(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(ledger.save.mock.calls[0][0].stages.find((s) => s.id === 'a')?.nodePolicy?.requirements).toBe('核对筛选条件')
  expect(execute).not.toHaveBeenCalled()
})

it('AC4/5/6 auto-drafts missing bots only when arranging kickoff and recovers when the runner disappears', async () => {
  const req = makeReq({ id: 4, revision: 1, versionId: 0, title: '对接超时', acceptance: '可重试', assigneeActorId: 1 })
  const { clean, calls, save, ledger, saveBot, saveWorkflow } = setup(req)
  await render(<KickoffEntry issue={req} />)
  await btn('需求助手').click()
  await btn('开始澄清').click()
  await btn('核对草稿').click()
  await btn('确认需求').click()
  await expect.element(btn('安排执行')).toBeVisible()
  expect(calls.mock.calls.map((c) => JSON.parse(c[2]).operation)).not.toContain('create')
  clean()
  await btn('安排执行').click()
  await btn('预览开工').click()
  await expect.element(page.getByText(/本次将创建的专用 Bot · 1/)).toBeVisible()
  expect(calls.mock.calls.map((c) => JSON.parse(c[2]).operation)).toEqual(['clarify', 'diagram', 'create'])
  clean()
  vi.mocked(Automation.detectBotRunners).mockResolvedValue([])
  await btn('开始执行').click()
  await expect.element(btn('重新核对并重试')).toBeVisible()
  await expect.element(btn('改走人工')).toBeVisible()
  clean()
  vi.mocked(Automation.detectBotRunners).mockResolvedValue([
    { id: 'codex', available: true, canAssist: true, binaryPath: '', detectedModel: '', gatewayHost: '', customGateway: false },
  ])
  await btn('重新核对并重试').click()
  await btn('开始执行').click()
  await expect.poll(() => ledger.save.mock.calls.length).toBeGreaterThan(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(saveBot).not.toHaveBeenCalled()
  expect(saveWorkflow).not.toHaveBeenCalled()
  expect(ledger.save.mock.calls[0][0].workflowSnapshot?.privateRoles?.bots).toHaveLength(1)
  expect(useTeamStore.getState().actors).toHaveLength(1)
  expect(useTeamStore.getState().workflows).toHaveLength(0)
  await btn('另存为团队资产（非默认）').click()
  await expect.poll(() => saveWorkflow.mock.calls.length).toBe(1)
  expect(saveWorkflow.mock.calls[0][0]).toMatchObject({ isDefault: false, id: 0 })
})

it('AC5 serializes concurrent confirmations and refuses changed revisions before writing', async () => {
  const { preview } = await import('@/lib/kickoff/controller')
  const { confirmKickoff } = await import('@/lib/kickoff/confirm')
  const { saveDraft } = await import('@/lib/kickoff/storage')
  const { draftFor } = await import('@/lib/kickoff/draft')
  const req = makeReq({ id: 6, revision: 2, versionId: 0, title: '导入', acceptance: '仅重试失败行', assigneeActorId: 1 })
  const { save } = setup(req)
  const d = await saveDraft(kickoffScope(), {
    ...draftFor('导入', req),
    clarified: true,
    confirmed: true,
    phase: 'preview',
    manual: true,
  })
  const { signature } = await preview(d, useWorkspace.getState().data!)
  req.revision = 3
  await expect(confirmKickoff(kickoffScope(), d, signature)).rejects.toThrow()
  expect(save).not.toHaveBeenCalled()
  req.revision = 2
  const [first, second] = await Promise.all([1, 2].map(() => confirmKickoff(kickoffScope(), d, signature)))
  expect(first.result).toEqual(second.result)
  expect(save).toHaveBeenCalledTimes(1)
})

it('AC3 never forwards local evidence to the Controller and refuses stale reads', async () => {
  const { lookup } = await import('@/lib/kickoff/requirement')
  const { GitOps } = await import('@/lib/mygo-git')
  const { draftFor } = await import('@/lib/kickoff/draft')
  const { ask } = await import('@/lib/kickoff/agent')
  const { calls } = setup()
  const d = draftFor('超时重试')
  const target = { projectId: 7, directoryId: 8, name: 'API', branch: 'main', group: 'frontend' }
  const project = {
    id: 7,
    name: 'API',
    defaultBaseBranch: 'main',
    defaultGroup: 'frontend',
    branchPrefix: '',
    sortOrder: 1,
    verifyCommand: '',
    directories: [{ id: 8, projectId: 7, remote: 'origin', path: '/Users/test/secret' }],
  }
  useWorkspace.setState({ data: { ...useWorkspace.getState().data!, projects: [project] } })
  const read = vi.spyOn(GitOps, 'kickoffEvidence').mockResolvedValue(JSON.stringify({ commit: 'v1', files: ['retry.go'] }))
  await expect(lookup(d, target, 'retry')).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
  d.targets = [target]
  const proof = await lookup(d, target, 'retry')
  expect(proof.files).toEqual(['retry.go'])
  d.references = [proof]
  await ask(kickoffScope(), d, 'clarify')
  expect(calls.mock.calls[0][2]).not.toMatch(/retry\.go|Users|secret|v1/)
  await expect(lookup(d, target, 'retry', 'v2')).rejects.toThrow()
})

it('AC5 recovers a lost save reply with the same payload and reuses only its own receipt', async () => {
  const { preview } = await import('@/lib/kickoff/controller')
  const { confirmKickoff } = await import('@/lib/kickoff/confirm')
  const { saveDraft, readDraft } = await import('@/lib/kickoff/storage')
  const { draftFor } = await import('@/lib/kickoff/draft')
  const req = makeReq({ id: 6, revision: 1, versionId: 0, title: '导入', acceptance: '原规则', assigneeActorId: 1 })
  const { save } = setup(req)
  const underlying = save.getMockImplementation()!
  save.mockImplementationOnce(async (...args) => {
    await underlying(...args)
    throw Error('lost response')
  })
  const scope = kickoffScope()
  const d = await saveDraft(scope, {
    ...draftFor('导入', req),
    acceptance: '仅重试失败行',
    clarified: true,
    confirmed: true,
    phase: 'preview',
    manual: true,
  })
  const { signature } = await preview(d, useWorkspace.getState().data!)
  await expect(confirmKickoff(scope, d, signature)).rejects.toThrow('lost response')
  const saved = readDraft(scope, d.id)!
  expect(saved.intent?.revision).toBe(1)
  expect((await confirmKickoff(scope, saved, signature)).result?.status).toBe('manual')
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(useWorkspace.getState().data?.requirements).toHaveLength(1)
})

it('AC4/6 enforces reviewers, permission and scoped actors without adding them to another issue', async () => {
  const { preview } = await import('@/lib/kickoff/controller')
  const { draftFor } = await import('@/lib/kickoff/draft')
  const { generateArrangement, publishCopy } = await import('@/lib/kickoff/arrangement')
  const { sessionActors } = await import('@/lib/collab/session-actors')
  const req = makeReq({ id: 5, revision: 1, versionId: 0, title: '复核', assigneeActorId: 1, acceptance: '能复核' })
  const { clean, saveWorkflow } = setup(req)
  const base = { ...draftFor('复核', req), clarified: true, confirmed: true, phase: 'flows' as const, rejected: true }
  const reply = { steps: [{ role: 'custom', title: '检查', instructions: '复核' }] }
  expect(() => generateArrangement({ ...base, rejected: false }, reply, 'codex')).toThrow()
  const arrangement = generateArrangement(base, reply, 'codex')
  expect(arrangement.bots).toHaveLength(1)
  const actors = useTeamStore.getState().actors
  const added = { ...arrangement.bots[0], id: 12 }
  useTeamStore.setState({ actors: [...actors, added] })
  expect(generateArrangement(base, reply, 'codex').bots).toHaveLength(0)
  useTeamStore.setState({ actors })
  const privateRoles = { teamId: 1, requirementId: 5, bots: arrangement.bots }
  const s = {
    requirementId: 5,
    creatorActorId: 1,
    workflowSnapshot: { privateRoles },
    stages: [{ actorId: arrangement.bots[0].id }],
  } as import('@/lib/collab/types').CollabSession
  expect(sessionActors(s, actors)).toHaveLength(2)
  expect(sessionActors({ ...s, requirementId: 6 }, actors)).toHaveLength(1)
  expect(sessionActors(s, actors, true)).toHaveLength(1)
  vi.mocked(Automation.workflowRecord).mockResolvedValue({
    revision: 1,
    body: JSON.stringify({ policy: { approvals: { check: 32 } } }),
    locked: false,
  })
  await expect(preview({ ...base, manual: true }, useWorkspace.getState().data!)).rejects.toThrow(/独立审核/)
  useTeamStore.setState({ teams: useTeamStore.getState().teams.map((t) => ({ ...t, role: 'member' })) })
  await expect(
    publishCopy({ ...base, arrangement, savedId: 5, result: { id: 5, status: 'waiting', session: 'test', versionId: 0 } }),
  ).rejects.toThrow()
  expect(saveWorkflow).not.toHaveBeenCalled()
  clean()
})

it('resumes a selected draft without losing changes to the other draft', async () => {
  const { clean } = setup()
  await render(<KickoffEntry />)
  await btn('需求助手').click()
  await fill('原始需求', '首次导入')
  await btn('开始澄清').click()
  await expect.element(page.getByText(/部分导入失败怎么办/)).toBeVisible()
  const first = savedFor(kickoffScope(), 0)!.id
  await fill('补充回答', '仅重试失败行')
  await btn('对话选项').click()
  await page.getByRole('menuitem', { name: '另起草稿' }).click()
  await fill('原始需求', '跟踪超时')
  await btn('对话选项').click()
  await page.getByRole('menuitem', { name: '继续其他草稿' }).click()
  await btn('批量导入').click()
  expect(
    JSON.parse(localStorage.getItem('railmark.kickoff.v1:' + kickoffScope())!).some((d: { id: string }) => d.id === first),
  ).toBe(true)
  await expect.element(page.getByLabelText('补充回答')).toHaveValue('仅重试失败行')
  expect(savedFor(kickoffScope(), 0)?.original).toBe('跟踪超时')
  clean()
})
