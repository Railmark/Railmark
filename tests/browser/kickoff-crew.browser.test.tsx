import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CrewDialog } from '@/components/workspace/kickoff/crew'
import { useWizard } from '@/components/workspace/kickoff/use-wizard'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { setAppLocale } from '@/lib/i18n'
import { GitOps, type GitReview, type GitHistory } from '@/lib/mygo-git'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import { digest, existing, generateArrangement } from '@/lib/kickoff/arrangement'
import { draftFor, type Draft } from '@/lib/kickoff/draft'
import { agentKey, kickoffScope, saveDraft, savedFor } from '@/lib/kickoff/storage'
import { setup } from './kickoff-fixture'
import { makeProject } from './dashboard-fixture'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
vi.mock('@/lib/collab/plan', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/collab/plan')>(),
  readPreviewPolicies: async () => ({ defaults: {}, policy: {} }),
}))

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const dialog = () => page.getByRole('dialog').element() as HTMLElement
const screenshot = async (name: string) => {
  await document.fonts.ready
  await Promise.all(dialog().parentElement!.getAnimations().map(a => a.finished.catch(() => {})))
  await page.screenshot({ path: '../../.vitest/review/crew-' + name + '-' + innerWidth + '.png' })
  expect(dialog().scrollWidth).toBeLessThanOrEqual(dialog().clientWidth + 1)
  expect(dialog().scrollHeight).toBeLessThanOrEqual(dialog().clientHeight + 1)
  expect(dialog().querySelector('footer')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight)
}

const flow: TeamWorkflow = {
  id: 9, teamId: 1, name: '接口开发与回归', enabled: true, isDefault: true, description: '',
  nodes: [
    { id: 'start', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: '入口' } },
    { id: 'task', position: { x: 1, y: 0 }, data: { kind: 'bot', title: '核对重试规则', botActorId: 2 } },
  ],
  edges: [{ source: 'start', target: 'task', id: 'link' }],
}
const title = '支持手动重试失败的 Webhook 投递'
const fresh = (): Draft => ({
  ...draftFor(title), title, acceptance: '每条记录最多重试 3 次', confirmed: true, clarified: true, rejected: true,
  owner: 1, phase: 'flows', reason: '建议独立验证重试上限和重复投递。',
})

function Open() {
  const wizard = useWizard({ scope: kickoffScope(), close: () => {} })
  return wizard && <CrewDialog wizard={wizard} onPause={wizard.pause} />
}

async function withTeam() {
  const fixture = setup(undefined, flow)
  const { data } = useWorkspace.getState()
  const { actors, teams } = useTeamStore.getState()
  const more: TeamActor[] = Array.from({ length: 60 }, (_, i) => ({
    kind: 'human', id: 10 + i, teamId: 1, enabled: true, userId: 'member-' + i,
    displayName: ['周予安', '陈蔚', '许言', '乔楠'][i] || '同事 ' + i, jobs: [i ? '研发工程师' : '产品经理'],
  }))
  useTeamStore.setState({
    user: { id: 'local-owner', email: '', name: '林川' }, teams: [{ ...teams[0], source: 'cloud', membershipId: 1 }],
    actors: [
      { ...actors[0], displayName: '林川', jobs: ['后端研发'] },
      { ...actors[1], displayName: '核对 Bot' },
      ...more,
      { ...more[0], id: 999, enabled: false, displayName: '停用成员' },
    ],
    squads: [{ teamId: 1, id: 1, name: '平台小队', actorIds: [1, 10, 11, 12, 13], issuePrefix: 'P', description: '' }],
  })
  useWorkspace.setState({ data })
  localStorage.setItem(agentKey(kickoffScope()), JSON.stringify({ provider: 'codex', ref: 'a'.repeat(64) }))
  await saveDraft(kickoffScope(), { ...fresh(), arrangement: existing(flow), product: 10, recommended: flow.id,
    choices: [{ id: flow.id, name: flow.name, version: digest(flow) }] })
  await render(<Open />)
  return fixture
}

it('keeps roster, search and footer independent, previews the actual human assignment and blocks private cloud runs', async () => {
  await page.viewport(1328, 820)
  const { clean } = await withTeam()
  await button(/产品确认人.*周予安/).click()
  const input = page.getByLabelText('搜索姓名、岗位或小队')
  await expect.element(input).toBeVisible()
  await screenshot('product')
  const top = input.element().getBoundingClientRect().top
  const candidates = page.getByRole('region', { name: '选择产品确认人' }).element()
  candidates.scrollTop = 500
  expect(candidates.scrollTop).toBeGreaterThan(100)
  expect(input.element().getBoundingClientRect().top).toBe(top)
  expect(dialog().scrollTop).toBe(0)
  expect(button(/停用成员/).query()).toBeNull()
  await input.fill('产品经理')
  await expect.element(button(/周予安.*产品经理/)).toBeVisible()
  expect(button(/林川.*后端研发/).query()).toBeNull()
  await input.fill('平台小队')
  await button(/陈蔚.*平台小队/).click()
  await button(/^核对重试规则.*核对 Bot/).click()
  await screenshot('picker')
  await button(/许言.*平台小队/).click()
  await button('预览开工').click()
  await expect.element(button(/02.*核对重试规则.*许言/)).toBeVisible()
  await screenshot('preview')
  expect(savedFor(kickoffScope(), 0)).toMatchObject({ product: 11, arrangement: { assignments: { task: 12 } } })
  await button('调整安排').click()
  await button(/^核对重试规则.*许言/).click()
  await button('手动新建 Bot').click()
  await page.getByLabelText('Bot 名称').fill('回归助手')
  await page.getByLabelText('任务说明').fill('检查重试边界')
  await button('填入此角色').click()
  await button('预览开工').click()
  await expect.element(button('人工开工预览')).toBeVisible()
  expect(button('确认开工').query()).toBeNull()
  await button('人工开工预览').click()
  await expect.element(button('确认开工')).toBeVisible()
  expect(savedFor(kickoffScope(), 0)?.manual).toBe(true)
  clean()
})

it('shows a scoped bot draft without team bots, supports per-node adjustments and manual workflow creation', async () => {
  await page.viewport(1328, 820)
  const { clean, calls } = setup()
  const d = fresh()
  const arrangement = generateArrangement(d, { title: 'Webhook 重试交付', steps: [
    { title: '梳理接口契约', role: 'custom', instructions: '核对重试次数' },
  ] }, 'codex')
  await saveDraft(kickoffScope(), { ...d, arrangement })
  await render(<Open />)
  await expect.element(button(/02.*梳理接口契约/)).toBeVisible()
  await screenshot('draft')
  await button('预览开工').click()
  await expect.element(button('确认开工')).toBeVisible()
  await button(/02.*梳理接口契约/).click()
  await button('调整任务').click()
  await page.getByLabelText('调整说明').fill('补充筛选条件')
  await button('仅调整该节点').click()
  await expect.element(page.getByText('核对筛选条件').first()).toBeVisible()
  expect(savedFor(kickoffScope(), 0)?.diff).toMatchObject({ before: '核对重试次数', after: '核对筛选条件' })
  expect(calls).toHaveBeenCalledTimes(1)
  await button('调整安排').click()
  await button('新建流程').click()
  await screenshot('create')
  await button('手动新建').click()
  await button('添加任务').click()
  await page.getByLabelText('流程名称').fill('自主检查')
  await button('保存草稿').click()
  await expect.element(page.getByText('自主检查')).toBeVisible()
  expect(savedFor(kickoffScope(), 0)?.arrangement?.flow.name).toBe('自主检查')
  expect(savedFor(kickoffScope(), 0)?.request).toBeUndefined()
  expect(useTeamStore.getState().actors).toHaveLength(1)
  expect(useTeamStore.getState().workflows).toHaveLength(0)
  clean()
})

it('keeps the mobile detail pane navigable and the dark workflow controls visible', async ({ onTestFinished }) => {
  const warnings: string[] = []
  const record = (event: ErrorEvent) => {
    if (event.message.includes('ResizeObserver')) warnings.push(event.message)
  }
  window.addEventListener('error', record)
  onTestFinished(() => window.removeEventListener('error', record))
  const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  await page.viewport(390, 844)
  const { clean } = await withTeam()
  expect(dialog().querySelector('.react-flow')).toBeNull()
  await button(/产品确认人.*周予安/).click()
  await screenshot('product')
  await button('返回').click()
  await button(/^核对重试规则.*核对 Bot/).click()
  await screenshot('picker')
  await button('返回').click()
  await button('预览开工').click()
  await expect.element(button('确认开工')).toBeVisible()
  await screenshot('preview')
  await button('查看流程画布').click()
  await expect.element(button(/02.*核对重试规则/)).toBeVisible()
  const prior = document.documentElement.dataset.palette
  try {
    document.documentElement.dataset.palette = 'linear-dark'
    await page.viewport(320, 700)
    await settle()
    await screenshot('graph-dark')
    for (const width of [390, 768, 767, 320]) {
      await page.viewport(width, 700)
      await settle()
      await expect.element(button(/02.*核对重试规则/)).toBeVisible()
      expect(dialog().scrollWidth).toBeLessThanOrEqual(dialog().clientWidth + 1)
    }
    await button('返回').click()
    await settle()
    expect(dialog().querySelector('.react-flow')).toBeNull()
    await button('调整安排').click()
    await button('交付流程').click()
    await button('人工处理').click()
    await screenshot('manual-dark')
    await settle()
    expect(warnings).toEqual([])
  } finally {
    if (prior) document.documentElement.dataset.palette = prior
    else delete document.documentElement.dataset.palette
  }
  clean()
})

it('previews the selected bot, verified target, return path and draft-only engine before confirmation', async () => {
  await page.viewport(1328, 820)
  const { clean, calls } = setup()
  const branch = 'feat/webhook-retry'
  const name = 'webhook-service'
  useWorkspace.setState({ data: { ...useWorkspace.getState().data!, projects: [makeProject(1, name)] } })
  const review = vi.spyOn(GitOps, 'reviewGit').mockResolvedValue({
    snapshot: { branches: [{ ref: 'refs/heads/' + branch }], remote: 'origin' },
  } as GitReview)
  vi.spyOn(GitOps, 'gitHistory').mockResolvedValue({ head: 'approved-head' } as GitHistory)
  const d = { ...fresh(), targets: [{ projectId: 1, directoryId: 10, group: 'backend', name, branch }] }
  const arrangement = generateArrangement(d, { title: 'Webhook 接口开发', steps: [
    { title: '实现手动重试', role: 'coder', instructions: '校验权限和重试上限' },
  ] }, 'codex')
  await saveDraft(kickoffScope(), { ...d, arrangement })
  await render(<Open />)
  await button(/^研发实现.*实现手动重试 Bot/).click()
  await expect.element(button('改走人工')).toBeVisible()
  expect(button(/独立测试 Bot.*草稿.*Codex/).query()).toBeNull()
  calls.mockResolvedValueOnce(JSON.stringify({
    title: '实现', question: '', assumption: '', reason: '', acceptance: '', lookup: '', choice: '',
    steps: [{ title: 'Webhook 专用实现 Bot', instructions: '校验重试次数', role: 'coder' }],
  }))
  await button('AI 起草 Bot').click()
  await expect.element(page.getByLabelText('Bot 名称')).toHaveValue('Webhook 专用实现 Bot')
  await screenshot('bot-editor')
  await button('填入此角色').click()
  expect(review).not.toHaveBeenCalled()
  await button('预览开工').click()
  await expect.element(button('确认开工')).toBeVisible()
  await button(/^03.*独立测试/).click()
  await expect.element(page.getByText(/退回 → 实现手动重试/)).toBeVisible()
  await expect.element(page.getByText(branch)).toBeVisible()
  await screenshot('target')
  expect(savedFor(kickoffScope(), 0)?.arrangement?.bots.map(b => b.displayName)).toContain('Webhook 专用实现 Bot')
  expect(review).toHaveBeenCalledTimes(1)
  clean()
})

it('allows independent scrolling of many assignments and avoids horizontal overflow with English labels', async () => {
  const { clean } = setup()
  await page.viewport(1328, 820)
  const d = fresh()
  const arrangement = generateArrangement(d, { title: 'Webhook 多步骤检查', steps: Array.from({ length: 12 }, (_, i) => ({
    title: '核对条款 ' + i, role: 'custom', instructions: '检查第 ' + i + ' 项',
  })) }, 'codex')
  try {
    setAppLocale('en-US')
    await saveDraft(kickoffScope(), { ...d, arrangement })
    await render(<Open />)
    const scroll = page.getByRole('region', { name: 'People and bots' }).element()
    const top = button('Workflow').element().getBoundingClientRect().top
    scroll.scrollTop = 200
    expect(scroll.scrollTop).toBeGreaterThan(100)
    expect(button('Workflow').element().getBoundingClientRect().top).toBe(top)
    await button(/^核对条款 5.*Bot/).click()
    await screenshot('long-en')
    await page.viewport(320, 700)
    await screenshot('picker-en')
    await button('Back').click()
    await screenshot('long-en')
    clean()
  } finally {
    setAppLocale('zh-CN')
  }
})

it('recovers incomplete suggestions, keeps the owner and refuses to confirm after a team flow changes', async () => {
  await page.viewport(1328, 820)
  const { clean, calls } = setup(undefined, flow)
  await saveDraft(kickoffScope(), { ...fresh(), unavailable: ['未完成推荐'], reason: '可重新推荐' })
  await render(<Open />)
  await expect.element(button('预览开工')).toBeDisabled()
  await button('重新推荐').click()
  await expect.element(button('预览开工')).toBeEnabled()
  expect(savedFor(kickoffScope(), 0)?.owner).toBe(1)
  expect(calls.mock.calls.map(c => JSON.parse(c[2]).operation)).toEqual(['flows'])
  useTeamStore.setState({ workflows: [{ ...flow, enabled: false }] })
  await button('预览开工').click()
  await expect.element(page.getByRole('alert')).toBeVisible()
  expect(button('确认开工').query()).toBeNull()
  await button('交付流程').click()
  await button('人工处理').click()
  await button('预览开工').click()
  await expect.element(button('确认开工')).toBeVisible()
  clean()
})
