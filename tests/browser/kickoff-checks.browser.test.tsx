import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { setup } from './kickoff-fixture'
import { draftFor } from '@/lib/kickoff/draft'
import { saveDraft, kickoffScope, agentKey } from '@/lib/kickoff/storage'
import { confirmKickoff, receipt } from '@/lib/kickoff/confirm'
import { recommendOwner, preview } from '@/lib/kickoff/controller'
import { compile, existing } from '@/lib/kickoff/arrangement'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollab } from '@/lib/collab/store'
import { useWorkspace } from '@/lib/workspace-store'
import { GitOps } from '@/lib/mygo-git'
import { Evidence } from '@/components/workspace/kickoff/evidence'
import { makeReq, makeProject } from './dashboard-fixture'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamWorkflow } from '@/lib/cloud/types'
vi.mock('mygo-runtime', async (importActual) => ({
  ...(await importActual<typeof import('mygo-runtime')>()),
  Channel: class {
    close() {}
  },
}))
vi.mock('@/lib/cloud/team-repository', { spy: true })
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))

it('filters disabled/unrelated candidates, preserves assigned roles and only recommends for missing roles', async () => {
  const { calls, clean } = setup()
  const { actors, teams } = useTeamStore.getState()
  const [person] = actors
  useTeamStore.setState({
    teams: [{ ...teams[0], source: 'cloud' }],
    user: { id: 'qa', name: 'QA', email: '' },
    actors: [
      { ...person, userId: 'qa' },
      { ...person, id: 2, userId: 'other' },
      { ...person, id: 3, userId: 'disabled', enabled: false },
      { ...person, id: 4, userId: 'another', teamId: 2 },
      { ...person, id: 5, userId: undefined },
    ],
  })
  localStorage.setItem(agentKey(kickoffScope()), JSON.stringify({ provider: 'codex', ref: 'a'.repeat(64) }))
  calls.mockResolvedValueOnce(
    JSON.stringify({
      title: '',
      acceptance: '',
      productId: '2',
      engineerId: '1',
      question: '',
      reason: '负责导入',
      assumption: '',
      lookup: '',
      choice: '2',
      steps: [],
    }),
  )
  const request = { ...draftFor('导入'), owner: 1, engineer: 2, confirmed: true, clarified: true }
  const suggestion = await recommendOwner(kickoffScope(), request)
  expect(suggestion).toMatchObject({ owner: 1, product: 2, engineer: 2 })
  expect(JSON.parse(calls.mock.calls[0][2]).data.options.map((c: { id: string }) => c.id)).toEqual(['1', '2'])
  expect(request.product).toBeUndefined()
  clean()
})

it('rejects stale or inactive assets and existing active sessions, keeping the original graph immutable', async () => {
  const req = makeReq({ id: 7, revision: 1, versionId: 0, title: '验收', acceptance: '核对', assigneeActorId: 1 })
  const flow: TeamWorkflow = {
    teamId: 1,
    id: 8,
    enabled: true,
    isDefault: false,
    name: '审查',
    description: '',
    nodes: [
      { id: 's', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: '开始' } },
      { id: 'a', position: { x: 1, y: 2 }, data: { kind: 'bot', botActorId: 2, title: '核对' } },
    ],
    edges: [{ id: 'x', source: 's', target: 'a' }],
  }
  const { clean, ledger } = setup(req, flow)
  const a = existing(flow)
  const d = await saveDraft(kickoffScope(), {
    ...draftFor(req.title, req),
    confirmed: true,
    clarified: true,
    phase: 'preview',
    arrangement: a,
  })
  const ws = useWorkspace.getState().data!
  const p = await preview(d, ws)
  const { Automation } = await import('@/lib/mygo-automation')
  const read = vi.mocked(Automation.workflowRecord)
  const original = read.getMockImplementation()!
  read.mockImplementation((...args) =>
    args[1] === 'req:7'
      ? Promise.resolve({ revision: 1, locked: false, body: JSON.stringify({ policy: { approvals: { a: 1, other: 1 } } }) })
      : original(...args),
  )
  await expect(preview(d, ws)).rejects.toThrow(/独立审核/)
  read.mockImplementation(original)
  clean()
  const old = { id: 'active', workflowId: 8, requirementId: 7, status: 'blocked', messages: [] } as unknown as CollabSession
  vi.spyOn(ledger, 'list').mockResolvedValueOnce([old])
  await expect(confirmKickoff(kickoffScope(), d, p.signature)).rejects.toThrow(/已有协作/)
  expect(receipt({ ...old, status: 'running' }).status).toBe('pending')
  expect(receipt({ ...old, status: 'failed' }).status).toBe('failed')
  expect(useCollab.getState().busy).toEqual([])
  flow.nodes[1].data.title = 'later'
  expect(p.plan!.stages.find((s) => s.id === 'a')?.title).toBe('核对')
  await expect(confirmKickoff(kickoffScope(), d, p.signature)).rejects.toThrow()
  flow.nodes[1].data.title = '核对'
  useTeamStore.setState({ actors: useTeamStore.getState().actors.map((x) => (x.id === 2 ? { ...x, enabled: false } : x)) })
  expect(() => compile(d, req, a, { defaults: {}, policy: {} })).toThrow()
  clean()
})

it('rechecks evidence on restore and removes prior results after loss of authority', async () => {
  setup()
  const project = makeProject(1, 'checkout')
  useWorkspace.setState({ data: { ...useWorkspace.getState().data!, projects: [project] } })
  const target = { name: 'checkout', projectId: 1, directoryId: 10, branch: 'main', group: 'frontend' }
  const draft = {
    ...draftFor('超时重试'),
    targets: [target],
    lookup: 'timeout',
    references: [{ key: JSON.stringify([1, 10, 'main', 'frontend']), term: 'timeout', commit: 'v1' }],
  }
  const read = vi
    .spyOn(GitOps, 'kickoffEvidence')
    .mockResolvedValueOnce(JSON.stringify({ commit: 'v1', files: ['retry.ts'] }))
    .mockRejectedValue(Error('已撤权'))
  const one = await render(<Evidence draft={draft} update={vi.fn()} disabled={false} />)
  await page.getByText(/未在线上实测/).click()
  await expect.element(page.getByText('retry.ts')).toBeVisible()
  await one.unmount()
  await render(<Evidence draft={draft} update={vi.fn()} disabled={false} />)
  await expect.element(page.getByText('已撤权')).toBeVisible()
  expect(page.getByText('retry.ts').query()).toBeNull()
  expect(read.mock.calls.at(-1)?.at(-1)).toBe('v1')
})

it('queues the confirmed first Bot once, keeping an ambiguous receipt pending until execution replies', async () => {
  const req = makeReq({ id: 7, revision: 1, versionId: 0, title: '对接超时', acceptance: '保留重试记录', assigneeActorId: 1 })
  const { execute, save, ledger, clean } = setup(req)
  const { generateArrangement } = await import('@/lib/kickoff/arrangement')
  const { saveCodeMode } = await import('@/lib/collab/execution-settings')
  const { Automation } = await import('@/lib/mygo-automation')
  vi.spyOn(Automation, 'finishAgentTurn').mockResolvedValue()
  const base = { ...draftFor(req.title, req), confirmed: true, clarified: true, rejected: true, phase: 'flows' as const }
  const arrangement = generateArrangement(
    base,
    { title: '评估', steps: [{ title: '核对规则', role: 'clarifier', instructions: '核对导入' }] },
    'codex',
  )
  saveCodeMode(arrangement.flow.id, false)
  const scope = kickoffScope()
  const draft = await saveDraft(scope, { ...base, phase: 'preview', arrangement })
  const p = await preview(draft, useWorkspace.getState().data!)
  expect(p.mode).toBe('bot')
  clean()
  let release!: (s: string) => void
  execute.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        release = resolve
      }),
  )
  const result = await confirmKickoff(scope, draft, p.signature)
  expect(result.result?.status).toBe('pending')
  await expect
    .poll(
      () => execute.mock.calls.length || useCollab.getState().error || useCollab.getState().sessions[0]?.messages.at(-1)?.text,
    )
    .toBe(1)
  const second = await confirmKickoff(scope, draft, p.signature)
  expect(second.result?.session).toBe(result.result?.session)
  expect(save).toHaveBeenCalledTimes(1)
  expect(execute).toHaveBeenCalledTimes(1)
  const session = useCollab.getState().sessions[0]
  expect(receipt(session).status).toBe('pending')
  expect(execute.mock.calls[0][0].actorId).toBe(String(arrangement.bots[0].id))
  release(
    JSON.stringify({
      summary: '已核对',
      output: '保留重试记录',
      requirements: ['确认重试'],
      acceptance: ['保留重试记录'],
      unverifiedItems: [],
    }),
  )
  await expect.poll(() => useCollab.getState().busy.length).toBe(0)
  const final = (await ledger.list())[0]
  expect(final.messages.some((m) => m.type === 'summary')).toBe(true)
  expect(receipt(final).status).toBe('waiting')
})

it('switches to manual after the runner disappears following save without creating a second issue', async () => {
  const { save, execute } = setup()
  const { Automation } = await import('@/lib/mygo-automation')
  const { generateArrangement } = await import('@/lib/kickoff/arrangement')
  const { KickoffEntry } = await import('@/components/workspace/kickoff/entry')
  const scope = kickoffScope()
  const base = {
    ...draftFor('对接超时'),
    title: '超时重试',
    acceptance: '保留重试记录',
    owner: 1,
    confirmed: true,
    clarified: true,
    rejected: true,
    phase: 'flows' as const,
  }
  const arrangement = generateArrangement(
    base,
    { title: '评估', steps: [{ title: '核对规则', role: 'clarifier', instructions: '核对重试' }] },
    'codex',
  )
  const d = await saveDraft(scope, { ...base, phase: 'preview', arrangement })
  const p = await preview(d, useWorkspace.getState().data!)
  const write = save.getMockImplementation()!
  save.mockImplementationOnce(async (...args) => {
    const id = await write(...args)
    vi.mocked(Automation.detectBotRunners).mockResolvedValue([])
    return id
  })
  const failed = await confirmKickoff(scope, d, p.signature)
  expect(failed.result).toMatchObject({ status: 'failed', id: 41 })
  await render(<KickoffEntry issue={useWorkspace.getState().data!.requirements[0]} />)
  await page.getByRole('button', { name: '需求助手' }).click()
  await page.getByRole('button', { name: '改走人工' }).click()
  await page.getByRole('button', { name: '确认开工' }).click()
  await expect.element(page.getByText('已交给负责人')).toBeVisible()
  expect(save).toHaveBeenCalledTimes(1)
  expect(execute).not.toHaveBeenCalled()
})

it('rechecks membership without seeding defaults and fails closed on replacement', async () => {
  const { clean } = setup()
  const { teams, actors } = useTeamStore.getState()
  const team = { ...teams[0], source: 'cloud' as const, membershipId: 30 }
  useTeamStore.setState({ teams: [team], user: { id: 'local-owner', email: '', name: 'local' } })
  const repo = await import('@/lib/cloud/team-repository')
  const { refreshRoster } = await import('@/lib/kickoff/requirement')
  vi.mocked(repo.loadCloudTeams)
    .mockResolvedValueOnce([team])
    .mockResolvedValue([{ ...team, membershipId: 31 }])
  const details = vi.mocked(repo.loadCloudTeamDetails).mockResolvedValue({ actors, squads: [], workflows: [], invites: [] })
  const d = draftFor('导入')
  await refreshRoster(d)
  expect(details).toHaveBeenCalledWith(team.id, team.role, false)
  await expect(refreshRoster(d)).rejects.toThrow()
  expect(details).toHaveBeenCalledTimes(1)
  clean()
})

it('preserves the existing editor fields across a manual kickoff', async () => {
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const fill = (name: string, text: string) => page.getByLabelText(name).fill(text)
  const { RequirementEditor } = await import('@/components/editors/requirement-editor')
  const { save } = setup()
  const onSaved = vi.fn()
  await render(
    <RequirementEditor
      versionId={0}
      projects={[]}
      versions={[]}
      requirements={[]}
      initialDirection="支付"
      initialPlannedDate="2027-01-11"
      initialState="backlog"
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  )
  await page.getByRole('textbox', { name: /需求标题/ }).fill('批量导入')
  await fill('需求背景', '跨行导入')
  await btn('需求助手').click()
  await btn('开始澄清').click()
  await fill('补充回答', '仅重试失败行')
  await btn('发送').click()
  await btn('核对草稿').click()
  await btn('确认需求').click()
  await btn('安排开工').click()
  await btn('交付流程').click()
  await btn('人工处理').click()
  await btn('预览开工').click()
  await btn('确认开工').click()
  await btn('查看需求').click()
  expect(save.mock.calls[0][4]).toMatchObject({
    title: '批量导入',
    background: '跨行导入',
    plannedDate: '2027-01-11',
    state: 'backlog',
    direction: '支付',
    acceptance: '仅重试失败行',
  })
  expect(onSaved).toHaveBeenCalledWith(41, 0)
})
