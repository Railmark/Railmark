import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Detail, seed } from './handoff-fixture'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const body = () => page.getByLabelText('评论内容', {exact: true})

it('C1 刷新恢复草稿，丢失响应后只保存一条，不影响日志和签署依据', async () => {
  const {id} = await seed()
  const before = await api.loadWorkspace()
  const doc = await render(<Detail />)
  await body().fill('跨境订单也允许重试吗？')
  await doc.unmount()
  await render(<Detail />)
  await expect.element(body()).toHaveValue('跨境订单也允许重试吗？')
  const save = api.postComment
  vi.spyOn(api,'postComment').mockImplementationOnce(async (...args) => {
    await save(...args)
    throw new Error('连接已断开')
  })
  await button('发送评论').click()
  await button('重试发送').click()
  await expect.element(body()).toHaveValue('')
  const rows = await api.comments(id)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({authorName:'本地记录',body:'跨境订单也允许重试吗？',requirementId:id})
  expect((await api.loadWorkspace()).requirements).toEqual(before.requirements)
  expect((await api.loadWorkspace()).planning).toEqual(before.planning)
  expect((await api.loadLogs(id)).some(log=>log.text===rows[0].body)).toBe(false)
})
