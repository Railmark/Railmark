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

it('C2 回复具体评论，提及选择的同名成员，保留另一份草稿',async()=>{
 const {id}=await seed()
 const {useTeamStore}=await import('../../lib/cloud/team-store')
 await useTeamStore.getState().addPlaceholderMember('小林')
 const last=useTeamStore.getState().actors.filter(a=>a.displayName==='小林').at(-1)!
 await api.postComment(id,{id:crypto.randomUUID(),body:'国内重试次数？'})
 await render(<Detail/>)
 await body().fill('未发送的草稿')
 await button('回复').click()
 await body().fill('同意 @小林')
 await page.getByRole('option',{name:new RegExp('#'+last.id)}).click()
 await button('发送回复').click()
 await expect.element(body()).toHaveValue('未发送的草稿')
 const [first,second]=await api.comments(id)
 expect(second).toMatchObject({replyTo:first.id,rootId:first.id,mentions:[last.id]})
 expect((await api.loadWorkspace()).planning!.handoffs).toEqual([])
})

it('C4 引用两条评论，取消不建待办，正式确认后双向定位',async()=>{
 const {id}=await seed()
 for(const text of ['只处理国内零售','同意，跨境另议']) await api.postComment(id,{id:crypto.randomUUID(),body:text})
 const rows=await api.comments(id)
 await render(<Detail/>)
 const convert=page.getByRole('button',{name:'转为待确认事项'}).first()
 await convert.click()
 await page.getByRole('dialog').getByRole('button',{name:'取消'}).click()
 expect((await api.loadWorkspace()).planning!.handoffs).toEqual([])
 await convert.click()
 await page.getByRole('dialog').getByText(/同意，跨境另议/).click()
 await expect.element(page.getByLabelText('引用第 2 条评论')).toBeChecked()
 await page.getByLabelText('待确认问题').fill('国内零售每笔退款上限')
 await page.getByLabelText('适用范围').fill('国内零售')
 await page.getByLabelText('研发建议',{exact:true}).fill('额外三次')
 await button('提交给产品确认').click()
 await page.getByLabelText('产品结论 1').fill('每笔额外三次，首次不计入')
 await button('暂存结论').click()
 await expect.element(page.getByText('结论已暂存')).toBeVisible()
 await button('最终确认').click()
 await button('继续研发').click()
 await expect.poll(async()=> (await api.loadWorkspace()).planning!.handoffs.at(-1)?.status).toBe('continued')
 const events=(await api.loadWorkspace()).planning!.handoffs
 expect(events.filter(h=>h.action==='confirm')).toHaveLength(1)
 expect(events.at(-1)?.questions[0].sources).toEqual(rows.map(r=>({requirementId:id,commentId:r.id})))
 await page.getByRole('button',{name:/查看正式结论/}).first().click()
 await page.getByRole('button',{name:/引用评论 2/}).first().click()
 await expect.poll(()=>document.activeElement?.id).toBe(rows[1].id)
})
