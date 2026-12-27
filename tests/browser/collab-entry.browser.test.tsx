import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { useCollabSync, useCollab, decisions, send, rename } from '@/lib/collab/store'
import { CollabLaunch } from '@/components/workspace/requirement/collab-launch'
import { RequirementWorkflow } from '@/components/workspace/requirement/requirement-workflow'
import { DecisionInbox } from '@/components/workspace/team/decision-inbox'
import { Detail, seed } from './handoff-fixture'
import { scopeKey } from '@/lib/cloud/scope'
import { isMyGo } from 'mygo-runtime'
import { webLedger } from '@/lib/collab/ledger-web'
import type { TeamActor } from '@/lib/cloud/types'
import { Automation } from '@/lib/mygo-automation'

vi.mock('mygo-runtime', async importOriginal => ({
  ...await importOriginal<typeof import('mygo-runtime')>(),
  isMyGo: vi.fn(() => false),
  Channel: class {
    constructor(public onmessage: (event: unknown) => void) {}
    close() {}
  },
}))

vi.mock('@/lib/bot-assist-client', () => ({
  detectBotRunnersClient: async () => ({ runtime: 'desktop', runners: [{ id: 'pi', available: true }] }),
}))

function Entry() {
  useCollabSync()
  const req = useWorkspace(s => s.data!.requirements[0])
  const rows = useCollab(s => s.sessions)
  return <>
    <CollabLaunch requirement={req} />
    <RequirementWorkflow requirement={req} readOnly={false} />
    <DecisionInbox sessions={decisions(rows, req.productActorId)} />
  </>
}

test('需求详情跳转会话或文档前保留未保存的需求与交接草稿', async ({ onTestFinished }) => {
  const { id, productActorId } = await seed()
  const previous = useCollab.getState()
  onTestFinished(() => useCollab.setState(previous, true))
  useCollab.setState({ key: scopeKey(), sessions: [{
    id: 's', name: '退款协作', requirementId: id, requirementKey: 'RM-1', workflowId: 1, revision: 1,
    status: 'blocked', stageIndex: 0, stages: [{ actorId: productActorId, slot: 'freeze', title: '确认需求' }],
    gate: { id: 'g', kind: 'question', ownerActorId: productActorId, reason: '核对验收条件' },
    messages: [], comments: [], assets: [], updatedAt: '',
    docs: [{ id: 'd', kind: 'requirement', title: '需求页', version: 1, actorId: productActorId, summary: '', markdown: '', createdAt: '' }],
  }] })
  useWorkspace.getState().openRequirement(id, 0)
  await render(<Detail />)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('编辑需求内容').click()
  const draft = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(draft).toHaveFocus()
  await userEvent.keyboard('未提交的需求背景')
  await button('退款协作').click()
  await button('继续编辑').click()
  expect(draft.element().textContent).toContain('未提交的需求背景')
  await page.getByRole('button', { name: /需求页.*v1/ }).click()
  await button('继续编辑').click()
  expect(draft.element().textContent).toContain('未提交的需求背景')
  expect(useWorkspace.getState().view).toBe('requirement')
  await button('取消').click()
  await button('放弃修改').click()
  await page.getByRole('button', { name: /交接详情/ }).click()
  await button('发给产品确认').click()
  await page.getByLabelText('拆分摘要').fill('未提交的交接')
  await page.getByRole('button', { name: /待.*确认 · 查看协作/ }).click()
  await button('继续编辑').click()
  await expect.element(page.getByLabelText('拆分摘要')).toHaveValue('未提交的交接')
})

test('from named launch to five streamed role calls, two decisions, and three documents', async ({ onTestFinished }) => {
  const { productActorId } = await seed()
  // Launch checks for a desktop runtime before probing the local runner.
  // Keep the real session protocol and lease handling, substituting only the native bridge.
  vi.mocked(isMyGo).mockReturnValue(true)
  const key = 'collab-entry-' + crypto.randomUUID()
  onTestFinished(() => {
    vi.mocked(isMyGo).mockReturnValue(false)
    localStorage.removeItem(key)
  })
  const ledger = webLedger(key)
  vi.spyOn(Automation, 'collabLedger').mockImplementation(async (_space, _team, command) =>
    JSON.stringify(await ledger(JSON.parse(command))))
  vi.spyOn(Automation, 'workflowRecord').mockResolvedValue({ revision: 0, locked: false, body: '' })
  vi.spyOn(Automation, 'finishAgentTurn').mockResolvedValue(undefined)
  vi.spyOn(Automation, 'publishAgentMilestone').mockResolvedValue(undefined)
  const { actors, workflows, activeTeamId } = useTeamStore.getState()
  const roles = ['clarifier', 'spec_reviewer', 'sre', 'coder', 'tester'] as const
  const bots = roles.map((slotKey, index): TeamActor => ({
    teamId: activeTeamId, id: 810 + index, kind: 'bot', botEngine: 'pi', enabled: true,
    displayName: ['需求主持', '需求评审', '稳定性顾问', '研发工程师', '测试工程师'][index],
    botConfig: { slotKey },
  }))
  const nodes = [workflows[0].nodes[0], ...bots.map(bot => ({
    id: String(bot.id), position: { x: 0, y: 0 }, data: { kind: 'bot' as const, botActorId: bot.id, title: bot.displayName },
  }))]
  const edges = nodes.slice(1).map((node, i) => ({ source: nodes[i].id, target: node.id, id: 'e' + i }))
  const owner = actors.find(a => a.userId === 'local-owner')!
  useTeamStore.setState({ actors: [...actors, ...bots], workflows: [{ ...workflows[0], nodes, edges }] })
  const data = useWorkspace.getState().data!
  useWorkspace.setState({ data: { ...data, requirements: [{ ...data.requirements[0], productActorId: owner.id, engineerId: owner.id }] } })
  const calls = vi.spyOn(Automation, 'runAgent').mockImplementation(async (req, channel) => {
    channel.onmessage?.({ seq: Number(req.actorId) - 809, sessionId: req.sessionId, runId: req.runId, actorId: req.actorId,
      engine: 'pi', visibility: 'local_only', timestamp: new Date().toISOString(), type: 'stream.delta', payload: { delta: req.stage } })
    const summary = req.stage + '结论'
    if (req.actorId === String(bots[1].id)) {
      const { inputs } = JSON.parse(req.prompt.split('\n').at(-1)!)
      const citations = inputs.map((item: { messageId: string, text: string }) => ({ inputId: item.messageId, quote: item.text }))
      return JSON.stringify({ summary, output: summary, passed: true, citations, unverifiedItems: [] })
    }
    return JSON.stringify({ summary, output: summary, acceptance: ['重试成功'], unverifiedItems: ['模拟执行，未实测'] })
  })
  await render(<Entry />)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: /^启动协作(?:\s*匹配 1 个编排流)?$/ }).click()
  const name = page.getByRole('textbox', { name: '会话名称' })
  await expect.element(name).toHaveValue('退款失败允许重试')
  await name.fill('跨日退款')
  await expect.element(button('开始协作')).toBeEnabled()
  await userEvent.keyboard('{Enter}')
  const current = () => useCollab.getState().sessions[0]
  await expect.poll(() => current()?.gate?.kind).toBe('question')
  expect(useWorkspace.getState().view).toBe('collab')
  expect(decisions([current(), current()], productActorId)).toHaveLength(0)
  expect(decisions([current(), current()], owner.id)).toHaveLength(1)
  await expect.poll(() => useCollab.getState().busy.length).toBe(0)
  await rename(current().id, '跨日退款确认')
  await expect.element(page.getByText('跨日退款确认').first()).toBeVisible()
  await button('前往确认').click()
  expect(useCollab.getState().anchor).toBe(current().gate?.id)
  await send('确认需求', 'accept')
  expect(current().gate?.kind).toBe('acceptance')
  expect(calls.mock.calls.map(([req]) => req.actorId)).toEqual(bots.map(b => String(b.id)))
  const summaries = current().messages.filter(m => m.type === 'summary')
  expect(summaries.map(m => m.actorId)).toEqual(bots.map(bot => bot.id))
  expect(summaries.map(m => m.text)).toEqual([
    '需求主持结论', '需求评审结论', '稳定性顾问结论', '研发工程师结论', '已核对 0 项，仍有验收条件待实测。',
  ])
  expect(useCollab.getState().events[current().id]).toHaveLength(5)
  expect(current().docs.map(d => d.kind)).toEqual(['requirement', 'plan', 'report'])
  await send('验收通过', 'accept')
  expect(current().status).toBe('completed')
  await expect.element(button('已完成 · 查看协作')).toBeVisible()
  await expect.element(button('前往确认')).not.toBeInTheDocument()
})
