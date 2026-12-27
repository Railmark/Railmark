import { beforeEach, expect, it, onTestFinished } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceAdapter as api } from '@/lib/workspace-adapter'
import { Detail, seed } from './handoff-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = () => page.getByLabelText('评论内容', { exact: true })
const passage = (text: string) => page.getByText(text, { exact: true }).first()
const first = '退款失败允许再次提交'
const second = '重试入口与重复提交保护'

beforeEach(() => {
  sessionStorage.clear()
  onTestFinished(() => sessionStorage.clear())
})

async function quote(text: string, action = '评论') {
  const source = passage(text)
  await expect.element(source).toBeVisible()
  source.element().scrollIntoView({ block: 'center' })
  const range = new Range()
  range.selectNodeContents(source.element())
  const selection = document.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
  await button(action).click()
}

it('切换引用、刷新及发送回复后，仍能回到各段自己的草稿和提及对象', async () => {
  const { id, engineerId } = await seed()
  const view = await render(<Detail />)
  await input().fill('普通草稿')
  await quote(first)
  await expect.element(input()).toHaveValue('')
  await input().fill('请确认 @小林')
  await page.getByRole('option', { name: new RegExp('#' + engineerId) }).click()
  await quote(second)
  await expect.element(input()).toHaveValue('')
  await input().fill('第二段的问题')
  await view.unmount()
  await render(<Detail />)
  await expect.element(input()).toHaveValue('第二段的问题')
  await quote(first)
  await expect.element(input()).toHaveValue('请确认 @小林 #' + engineerId + ' ')
  await button('发送评论').click()
  await expect.element(input()).toHaveValue('普通草稿')
  await quote(second)
  await button('回复').click()
  await input().fill('第一段的回复')
  await button('发送回复').click()
  await expect.element(input()).toHaveValue('第二段的问题')
  await button('发送评论').click()
  await expect.element(input()).toHaveValue('普通草稿')
  const [a, reply, b] = await api.comments(id)
  expect(a).toMatchObject({ body: '请确认 @小林 #' + engineerId, mentions: [engineerId], anchor: [{ text: first }] })
  expect(reply).toMatchObject({ replyTo: a.id, body: '第一段的回复' })
  expect(reply.anchor).toBeUndefined()
  expect(b).toMatchObject({ body: '第二段的问题', mentions: [], anchor: [{ text: second }] })
})

it('明确更换引用后，点击高亮返回当前讨论，并可切到同段的另一条', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await quote(first)
  await input().fill('早先的讨论')
  await button('发送评论').click()
  await expect.element(input()).toHaveValue('')
  await quote(second)
  await input().fill('后来的讨论')
  await quote(first, '更换引用')
  await expect.element(input()).toHaveValue('后来的讨论')
  await button('发送评论').click()
  await expect.element(input()).toHaveValue('')
  const [a, b] = await api.comments(id)
  expect(a.anchor).toEqual(b.anchor)
  await button('定位原文').last().click()
  await passage(first).click({ position: { x: 8, y: 8 } })
  await expect.poll(() => document.activeElement?.id).toBe(b.id)
  await page.getByRole('button', { name: /同段讨论.*2/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /早先的讨论/ }).click()
  await expect.poll(() => document.activeElement?.id).toBe(a.id)
})
