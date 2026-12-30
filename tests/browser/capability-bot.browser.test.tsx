import { useState } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { BotCapabilities, NodeCapabilities } from '@/components/workspace/team/bot-capabilities'
import { CapabilityControls } from '@/components/workspace/collab/capability-controls'
import type { BotCapability, NodeCapability } from '@/lib/capabilities/policy'

const fixtures = vi.hoisted(() => ({
  desktop: true,
  query: vi.fn(),
  stop: vi.fn(),
  state: { actors: [], teams: [] },
}))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'desktop:demo', generation: () => 1 }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: (f: (state: unknown) => unknown) => f(fixtures.state) }))
vi.mock('@/lib/cloud/runtime', () => ({ useIsDesktopRuntime: () => fixtures.desktop }))
vi.mock('@/lib/capabilities/client', () => ({ capabilityCenter: fixtures.query }))
vi.mock('@/components/workspace/collab/context', () => ({
  useSession: () => ({ session: { runId: 'run1', stageIndex: 0, stages: [{ title: '检查订单', actorId: 3 }] }, send: fixtures.stop }),
}))

function Config() {
  const [bot, setBot] = useState<BotCapability[]>()
  const [node, setNode] = useState<NodeCapability[]>([])
  return <>
    <BotCapabilities value={bot} onChange={setBot} />
    <NodeCapabilities ceiling={bot ?? []} value={node} onChange={setNode} />
    <output>{JSON.stringify({ bot, node })}</output>
  </>
}
beforeEach(() => {
  fixtures.desktop = true
  fixtures.query.mockResolvedValue({ bindings: [
    { id: 'orders-test', label: '订单库', environment: 'test', capability: 'db.read', verified: true },
    { id: 'web-test', label: '订单站点', environment: 'test', capability: 'web.interact', verified: true },
  ] })
})

it('Bot 只保存逻辑声明，节点能收窄范围，交互与依赖的读取一起切换', async () => {
  await render(<Config />)
  expect(fixtures.query).not.toHaveBeenCalled()
  await page.getByText(/可申请的本机能力/).click()
  await page.getByRole('checkbox', { name: /数据库只读/ }).click()
  await page.getByRole('combobox', { name: /数据库只读/ }).selectOptions('required')
  expect(JSON.parse(document.querySelector('output')!.textContent!)).toEqual({
    bot: [{ target: 'orders-test', capability: 'db.read' }],
    node: [{ target: 'orders-test', capability: 'db.read', required: true }],
  })
  await page.getByRole('checkbox', { name: /网页操作/ }).click()
  await expect.element(page.getByRole('checkbox', { name: /网页读取/ })).toBeChecked()
  await page.getByRole('combobox', { name: /网页操作/ }).selectOptions('required')
  await expect.element(page.getByRole('combobox', { name: /网页读取/ })).toHaveValue('required')
  await page.getByRole('checkbox', { name: /网页读取/ }).click()
  await expect.element(page.getByRole('checkbox', { name: /网页操作/ })).not.toBeChecked()
  await page.getByRole('button', { name: /清空后重选/ }).click()
  await page.getByRole('checkbox', { name: /数据库只读/ }).click()
  expect(JSON.parse(document.querySelector('output')!.textContent!)).toEqual({ bot: [], node: [] })
})

it('Web 配置不发起本机检测或授权', async () => {
  fixtures.desktop = false
  await render(<Config />)
  await page.getByText(/可申请的本机能力/).click()
  await expect.element(page.getByText(/请在桌面端绑定目标/)).toBeVisible()
  expect(fixtures.query).not.toHaveBeenCalled()
})

it('操作控制只匹配当前 Bot 的本轮公开授权编号', async () => {
  fixtures.query.mockImplementation(async (request?: {action: string}) => ({ grants: [
    { actorId: '4', runId: 'run1', id: 'other', targets: ['其他目标'] },
    { actorId: '3', runId: 'run1', id: 'public-id', targets: ['订单库'], paused: ['pause', 'takeover'].includes(request?.action ?? '') },
  ] }))
  await render(<CapabilityControls />)
  await page.getByRole('button', { name: '本机操作控制' }).click()
  await expect.element(page.getByText(/本轮已授权 · 订单库/)).toBeVisible()
  await page.getByRole('button', { name: '暂停' }).click()
  await page.getByRole('button', { name: '继续' }).click()
  await page.getByRole('button', { name: '接手' }).click()
  for (const action of ['pause', 'resume', 'takeover']) {
    expect(fixtures.query).toHaveBeenCalledWith({ action, id: 'public-id' })
  }
  await page.getByRole('button', { name: '停止任务' }).click()
  expect(fixtures.stop).toHaveBeenCalledWith('', 'abort')
})
