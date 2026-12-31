import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CapabilityCenter } from '@/components/automation/capability-center'
import { capabilityCenter, type CenterRequest, type CenterSnapshot } from '@/lib/capabilities/client'
import { useTeamStore } from '@/lib/cloud/team-store'

const bridge = vi.hoisted(() => vi.fn<(scope: string, raw: string) => Promise<string>>())
const compare = vi.hoisted(() => vi.fn<() => Promise<string>>())
vi.mock('@/lib/mygo-automation', async orig => ({
  ...await orig<typeof import('@/lib/mygo-automation')>(),
  Automation: { capabilityCenter: bridge, compareCapabilityStatus: compare },
}))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))

const initial = useTeamStore.getState()
const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = (name: string) => page.getByRole('textbox', { name })
const calls = () => bridge.mock.calls.map(call => JSON.parse(call[1]) as CenterRequest)
const target = {
  id: 'orders-test', label: '订单测试库', verified: true, revision: 2,
  capability: 'db.read', provider: 'postgres', environment: 'test',
}
const team = { id: 8, source: 'local', role: 'owner', spaceKey: 'spaceA', name: '测试空间', issuePrefix: 'TEST' } as const
const state = (): CenterSnapshot => ({
  providers: [{ id: 'sqlite', available: true, capabilities: ['db.read'] }],
  bindings: [], grants: [], activity: [],
})

beforeEach(async () => {
  await page.viewport(1100, 850)
  useTeamStore.setState({ teams: [team], activeTeamId: team.id })
  bridge.mockReset()
  compare.mockReset()
})
afterEach(() => useTeamStore.setState(initial))

it('checks one explicit order in the same environment and clears stale conclusions', async () => {
  const data = state()
  data.bindings = [
    { ...target, id: 'order-page', label: '订单页', capability: 'web.read', provider: 'ego' },
    { ...target }, { ...target, id: 'other', environment: 'production' },
  ]
  bridge.mockResolvedValue(JSON.stringify(data))
  compare.mockResolvedValue('mismatch')
  await render(<CapabilityCenter onBrowser={vi.fn()} />)
  const check = button('允许本次只读核对')
  await expect.element(check).toBeDisabled()
  await page.getByRole('combobox', { name: '订单网页' }).selectOptions('order-page')
  const db = page.getByRole('combobox', { name: '只读订单库' })
  expect(db.element().querySelector('option[value="other"]')).toBeNull()
  await db.selectOptions(target.id)
  const order = input('订单号')
  await order.fill('O-42')
  expect(compare).not.toHaveBeenCalled()
  await check.click()
  await expect.element(page.getByText('支付状态不一致', { exact: true })).toBeVisible()
  expect(compare.mock.calls).toEqual([['desktop:spaceA','order-page',2,target.id,2,'O-42']])
  await order.fill('O-43')
  await expect.element(page.getByText('支付状态不一致', { exact: true })).not.toBeInTheDocument()
})

it('manages a scoped data source, verifies explicitly, renames and unbinds without reading rows', async () => {
  const data = state()
  bridge.mockImplementation(async (scope, raw) => {
    expect(scope).toBe('desktop:spaceA')
    const req = JSON.parse(raw) as CenterRequest
    switch (req.action) {
      case 'bind':
        data.bindings = [{ ...target, label: req.binding.label, provider: 'sqlite', verified: false, revision: 1 }]
        break
      case 'verify':
        data.bindings[0].verified = true
        data.bindings[0].revision++
        break
      case 'rename':
        data.bindings[0].label = req.label
        break
      case 'unbind':
        data.bindings = []
        break
    }
    return JSON.stringify(data)
  })
  await render(<CapabilityCenter onBrowser={vi.fn()} />)
  await expect.element(button('添加目标')).toBeEnabled()
  expect(calls()).toEqual([{ action: 'list' }])
  await button('添加目标').click()
  await input('目标标识').fill('orders-test')
  await input('显示名称').fill('订单测试库')
  await input('SQLite 文件绝对路径').fill('/data/orders.sqlite')
  await input('数据表').fill('orders')
  await input('查询条件列').fill('id')
  await input('结果列').fill('status')
  await button('保存').click()
  await expect.element(page.getByText('订单测试库 · 待验证')).toBeVisible()
  expect(calls()[1]).toEqual({ action: 'bind', binding: {
    id: 'orders-test', label: '订单测试库', provider: 'sqlite', capability: 'db.read',
    environment: 'test', endpoint: '/data/orders.sqlite', config: JSON.stringify({
      template: 'order-status', parameter: 'orderId', table: 'orders', keyColumn: 'id', valueColumn: 'status',
    }),
  } })
  await button('验证目标').click()
  expect(calls().length).toBe(2)
  await button('开始验证').click()
  await expect.element(page.getByText('订单测试库 · 已验证')).toBeVisible()
  await button('重命名').click()
  await input('显示名称').fill('订单库')
  await button('保存').click()
  await expect.element(page.getByText('订单库 · 已验证')).toBeVisible()
  await button('解除绑定').click()
  await button('确认解除').click()
  await expect.element(page.getByText('当前空间尚未绑定目标。')).toBeVisible()
  expect(calls().slice(2)).toEqual([
    { action: 'verify', id: target.id, revision: 1 },
    { action: 'rename', id: target.id, revision: 2, label: '订单库' },
    { action: 'unbind', id: target.id, revision: 2 },
  ])
})

it('displays local activity, revokes permissions, and clears stale verification after a failed password check', async () => {
  const data = state()
  data.bindings = [{ ...target }]
  data.grants = [{ id: 'g1', runId: 'r1', actorId: '44', targets: [target.id], expiresAt: '2026-12-31T15:01:00Z', paused: false }]
  data.activity = [{ target: target.id, capability: 'db.read', status: 'denied', at: '2026-12-31T14:59:00Z' }]
  bridge.mockImplementation(async (_, raw) => {
    const req = JSON.parse(raw) as CenterRequest
    if (req.action === 'revoke') data.grants = []
    if (req.action === 'verify') {
      data.bindings[0].verified = false
      data.bindings[0].revision++
      throw Error('Do not display test-password')
    }
    return JSON.stringify(data)
  })
  await render(<CapabilityCenter onBrowser={vi.fn()} />)
  await expect.element(page.getByText(/已拒绝 · /)).toBeVisible()
  await button('撤销授权').click()
  await expect.element(page.getByText('当前空间没有运行中的本机授权。')).toBeVisible()
  expect(calls()[1]).toEqual({ action: 'revoke', id: 'g1' })
  await button('验证目标').click()
  await page.getByLabelText(/连接密码/).fill('test-password')
  await button('开始验证').click()
  await expect.element(page.getByText('订单测试库 · 待验证')).toBeVisible()
  await expect.element(page.getByText('未通过验证，请核对连接和权限。')).toBeVisible()
  expect(document.body.textContent).not.toContain('test-password')
  expect(JSON.stringify(localStorage)).not.toContain('test-password')
  expect(calls()[2]).toEqual({ action: 'verify', id: target.id, revision: 2, secret: 'test-password' })
})

it('rejects a stale response after switching space and omits connection details in the client snapshot', async () => {
  const data = state()
  data.bindings = [{ ...target, ...{ endpoint: '/private/test', secret: 'sample', config: 'private' } }]
  bridge.mockResolvedValueOnce(JSON.stringify(data))
  expect((await capabilityCenter()).bindings).toEqual([target])
  let resolve!: (raw: string) => void
  bridge.mockImplementationOnce(() => new Promise<string>(done => { resolve = done }))
  const pending = capabilityCenter()
  await vi.waitFor(() => expect(bridge).toHaveBeenCalledTimes(2))
  useTeamStore.setState({ teams: [{ ...team, spaceKey: 'spaceB' }] })
  resolve(JSON.stringify(data))
  await expect(pending).rejects.toThrow()
})
