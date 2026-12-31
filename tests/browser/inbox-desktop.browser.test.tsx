import { afterEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { DesktopNotificationSettings } from '@/components/workspace/shell/desktop-notification-settings'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useDesktopNotifications } from '@/lib/inbox/desktop'
import { notificationScope, saveDesktopSettings } from '@/lib/inbox/desktop-settings'
import type { InboxItem } from '@/lib/inbox/types'

const initial = useTeamStore.getState()
afterEach(() => {
  vi.unstubAllGlobals()
  useTeamStore.setState(initial, true)
})

function account(id: string = crypto.randomUUID()) {
  useTeamStore.setState({
    initialized: true, user: { id, email: '', name: '' }, activeTeamId: 1, actors: [],
    teams: [{ id: 1, name: 'A', role: 'member', source: 'cloud', issuePrefix: 'A' }],
  })
  return notificationScope()
}

// Real generated bindings against a WebView substitute, without sending OS notifications.
function desktop() {
  const listeners = new Map<string, (value: string) => void>()
  const test = vi.fn(async () => 'submitted')
  const sync = vi.fn(async (_scope: string, _rows: string) => 'supported')
  const ready = vi.fn(async () => '')
  const status = vi.fn(async () => 'supported')
  const runtime = {
    platform: 'darwin', windowActive: false,
    on: (key: string, fn: (value: string) => void) => {
      listeners.set(key, fn)
      return () => listeners.delete(key)
    },
    call: async (method: string, ...args: string[]) => {
      if (method === 'Tracker.NotificationReady') return ready()
      if (method === 'Tracker.NotificationStatus') return status()
      if (method === 'Tracker.NotificationTest') return test()
      if (method === 'Tracker.SyncNotifications') return sync(args[0], args[1])
      throw Error(method)
    },
  }
  vi.stubGlobal('mygo', runtime)
  const scope = account()
  return { scope, test, sync, ready, runtime, status,
    latest: () => JSON.parse(sync.mock.calls.at(-1)?.[1] ?? 'null'),
    click: (id?: string, source = scope) => listeners.get('notifications:click')!(JSON.stringify({ scope: source, id })),
    result: (value: string) => listeners.get('notifications:status')!(JSON.stringify({ scope, status: value })),
  }
}

function message(id: string, desktop?: InboxItem['desktop']): InboxItem {
  return {
    id, title: '需求标题', action: '回复了你', createdAt: '', excerpt: '不能外发的正文', source: 'mentions',
    target: { kind: 'comment', requirementId: 1, commentId: id }, desktop, pending: desktop === 'tasks', unread: true,
  }
}

function Inbox({ rows, ready = true, loading, prefs = '', open = vi.fn() }: {
  rows: InboxItem[], ready?: boolean, loading?: boolean, prefs?: string, open?: (id?: string) => void
}) {
  useDesktopNotifications({ items: rows, ready, loading, preferencesKey: prefs, onOpen: open })
  return <DesktopNotificationSettings />
}

const toggle = (name: string) => page.getByRole('switch', { name, exact: true })
async function flip(name: string) {
  const el = toggle(name).element() as HTMLInputElement
  el.focus()
  await userEvent.keyboard(' ')
}

it('Web 不出现原生通知设置', async () => {
  account()
  await render(<Inbox rows={[]} />)
  await expect.element(toggle('允许系统通知')).not.toBeInTheDocument()
})

it('D1 主动申请、拒绝、重试和系统撤权，按本人资料保存选择', async () => {
  const { test, result, sync } = desktop()
  const accountId = useTeamStore.getState().user!.id
  const view = await render(<Inbox rows={[]} />)
  const master = toggle('允许系统通知')
  await expect.element(master).not.toBeChecked()
  expect(test).not.toHaveBeenCalled()
  expect(sync).not.toHaveBeenCalled()
  test.mockResolvedValueOnce('denied')
  await flip('允许系统通知')
  await expect.element(page.getByText(/系统已拒绝通知/)).toBeVisible()
  await expect.element(master).not.toBeChecked()
  await flip('允许系统通知')
  await expect.element(toggle('待我处理')).toBeChecked()
  await expect.element(toggle('提及与回复')).toBeChecked()
  await expect.element(toggle('审核结果')).not.toBeChecked()
  await flip('审核结果')
  await page.getByRole('button', { name: '发送测试通知' }).click()
  expect(test).toHaveBeenCalledTimes(3)
  await expect.element(page.getByText(/已提交给系统/)).toBeVisible()
  await view.unmount()
  account()
  await render(<Inbox rows={[]} />)
  await expect.element(master).not.toBeChecked()
  account(accountId)
  await expect.element(toggle('审核结果')).toBeChecked()
  result('denied')
  await expect.element(master).not.toBeChecked()
  await expect.poll(() => sync.mock.calls.at(-1)).toEqual(['', '[]'])
})

it('D1 不支持通知时不申请权限', async () => {
  const { test, status } = desktop()
  status.mockResolvedValue('unsupported')
  await render(<Inbox rows={[]} />)
  await expect.element(toggle('允许系统通知')).toBeDisabled()
  expect(test).not.toHaveBeenCalled()
})

it('D1 切换账号时忽略迟到的授权和旧投递结果', async () => {
  const { test, result } = desktop()
  const approval = Promise.withResolvers<string>()
  test.mockReturnValueOnce(approval.promise)
  await render(<Inbox rows={[]} />)
  await flip('允许系统通知')
  await expect.element(page.getByText(/正在提交测试通知/)).toBeVisible()
  const next = account()
  approval.resolve('submitted')
  await expect.element(toggle('允许系统通知')).not.toBeChecked()
  await expect.element(page.getByText(/正在提交测试通知/)).not.toBeInTheDocument()
  saveDesktopSettings(next, { enabled: true })
  await expect.element(toggle('待我处理')).toBeChecked()
  result('denied')
  await expect.element(toggle('允许系统通知')).toBeChecked()
  await expect.element(page.getByText(/系统已拒绝通知/)).not.toBeInTheDocument()
})

it('D1 超时和失败保持关闭，手动申请成功后可撤销', async () => {
  const { test, sync } = desktop()
  test.mockResolvedValueOnce('timeout').mockRejectedValueOnce(Error('test error'))
  await render(<Inbox rows={[message('a', 'mentions')]} />)
  await flip('允许系统通知')
  await expect.element(page.getByText(/等待系统响应超时/)).toBeVisible()
  await flip('允许系统通知')
  await expect.element(page.getByText(/无法提交通知/)).toBeVisible()
  expect(sync).not.toHaveBeenCalled()
  await flip('允许系统通知')
  await expect.element(toggle('允许系统通知')).toBeChecked()
  await flip('允许系统通知')
  await expect.poll(() => sync.mock.calls.at(-1)).toEqual(['', '[]'])
})

it('D2–D3 仅提交后台新增的有效条目，恢复、失焦、轮询和旧消息不补弹', async () => {
  const { scope, sync, latest, runtime } = desktop()
  saveDesktopSettings(scope, { enabled: true })
  const one = message('first', 'mentions')
  const view = await render(<Inbox rows={[one]} />)
  await expect.poll(latest).toEqual([{ id: 'first', category: 'mentions', notify: false }])
  runtime.windowActive = true
  await view.rerender(<Inbox rows={[message('front', 'tasks')]} />)
  await expect.poll(latest).toEqual([{ id: 'front', category: 'tasks', notify: false }])
  runtime.windowActive = false
  const rows = [message('front', 'tasks'), message('live', 'mentions'), message('live', 'mentions'),
    message('status'), message('off', 'results'), { ...message('past', 'tasks'), pending: false }]
  await view.rerender(<Inbox rows={rows} />)
  await expect.poll(latest).toEqual([
    { id: 'front', category: 'tasks', notify: false }, { id: 'live', category: 'mentions', notify: true },
  ])
  await view.rerender(<Inbox rows={rows.slice()} />)
  expect(sync).toHaveBeenCalledTimes(3)
  await view.rerender(<Inbox rows={rows} ready={false} />)
  await expect.poll(latest).toEqual([])
  await view.rerender(<Inbox rows={[one]} />)
  await expect.poll(latest).toEqual([{ id: 'first', category: 'mentions', notify: false }])
  await view.rerender(<Inbox prefs="unmute" rows={[message('restored', 'mentions')]} />)
  await expect.poll(latest).toEqual([{ id: 'restored', category: 'mentions', notify: false }])
  saveDesktopSettings(scope, { results: true })
  await expect.element(toggle('审核结果')).toBeChecked()
  await view.rerender(<Inbox prefs="unmute" rows={[message('result', 'results')]} />)
  await expect.poll(latest).toEqual([{ id: 'result', category: 'results', notify: true }])
  await view.rerender(<Inbox prefs="unmute" rows={[{ ...message('result', 'results'), unread: false }]} />)
  await expect.poll(latest).toEqual([])
})

it('D4 就绪后再响应点击，摘要、未知目标及旧账号隔离', async () => {
  const { scope, click, ready } = desktop()
  saveDesktopSettings(scope, { enabled: true })
  ready.mockResolvedValue(JSON.stringify({ scope, id: 'a' }))
  const open = vi.fn()
  const rows = [message('a', 'mentions')]
  const view = await render(<Inbox rows={rows} open={open} ready={false} />)
  expect(open).not.toHaveBeenCalled()
  await view.rerender(<Inbox rows={rows} open={open} />)
  await expect.poll(() => open.mock.calls).toEqual([['a']])
  click()
  click('b')
  click('a', 'old')
  expect(open.mock.calls).toEqual([['a'], [undefined], [''], ['']])
  await view.rerender(<Inbox rows={rows} open={open} ready={false} loading={false} />)
  click('a')
  expect(open).toHaveBeenCalledTimes(5)
  expect(open).toHaveBeenLastCalledWith('')
  await view.rerender(<Inbox rows={rows} open={open} />)
  account()
  await expect.element(toggle('允许系统通知')).not.toBeChecked()
  click('a')
  expect(open).toHaveBeenLastCalledWith('')
})
