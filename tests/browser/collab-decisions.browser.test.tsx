import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CollabPage } from '@/components/workspace/collab/collab-page'
import type { CollabSession, CollabView } from '@/lib/collab/types'

const now = '2026-12-26T08:00:00Z'
const session: CollabSession = {
  id: 'decisions', name: '跨仓交付', status: 'blocked', workflowId: 1, stageIndex: 1,
  requirementId: 1, requirementKey: 'RM-3', revision: 1, updatedAt: now,
  stages: [{ title: '测试', slot: 'tester', actorId: 1 }, { title: '人工验收', slot: 'review', actorId: 2 }],
  gate: { id: 'gate', kind: 'acceptance', ownerActorId: 2, reason: '请核对报告' },
  messages: [{ id: 'gate', type: 'question', actorId: 2, text: '请核对报告', createdAt: now }],
  docs: [
    { id: 'req-2', kind: 'requirement', title: '需求页', version: 2, actorId: 1, createdAt: now, summary: '新版', markdown: '新条件' },
    { id: 'report', kind: 'report', title: '验收报告', version: 1, actorId: 1, createdAt: now, summary: '旧版', markdown: '旧条件', requirementDocId: 'req-1' },
  ],
  comments: [], assets: [],
}
const button = (name: string) => page.getByRole('button', { name, exact: true })

async function show(current: CollabSession, props: Partial<CollabView> = {}) {
  const send = vi.fn(async () => {})
  const resolveConflict = vi.fn(async () => {})
  await render(<div className="h-dvh">
    <CollabPage session={current} sessions={[current]} actors={[
      { id: 1, teamId: 1, kind: 'bot', displayName: '测试', enabled: true },
      { id: 2, teamId: 1, kind: 'human', displayName: '产品', enabled: true },
    ]} myActorId={2} branches={['web/main', 'api/main']} busy={false} error="" offline={false}
      events={[]} canOverride={false} send={send} resolveConflict={resolveConflict}
      select={vi.fn()} comment={vi.fn()} rename={vi.fn()} openRequirement={vi.fn()} openPool={vi.fn()} {...props} />
  </div>)
  return { send, resolveConflict }
}

test('验收依据变化时锁住通过操作，责任人可按新版重新测试', async () => {
  const { send } = await show(session)
  await expect.element(button('验收通过')).not.toBeInTheDocument()
  await button('按最新版本重新测试').click()
  expect(send).toHaveBeenCalledWith('按最新版本重新测试', 'retest', undefined, expect.any(Function))
})

test('非责任人只能查看过期报告和重新测试提示', async () => {
  await show(session, { myActorId: 3 })
  await expect.element(button('按最新版本重新测试')).toBeDisabled()
  await expect.element(button('验收通过')).not.toBeInTheDocument()
})

for (const contract of ['shared', 'delivery'] as const) {
  test('产品核对契约并提交原文 ' + contract, async () => {
    await page.viewport(390, 844)
    const title = contract === 'shared' ? '确认共享契约' : '确认各仓实际契约'
    const initial = contract === 'shared' ? 'page:number' : '[1]\npage:number\n[2]\npage:number'
    const edited = initial.replaceAll('page', 'offset')
    const { send } = await show({
      ...session, docs: [], gate: { ...session.gate!, id: contract, kind: 'question', contract },
      messages: [{ ...session.messages[0], id: contract, options: [initial] }],
    })
    const input = page.getByRole('textbox', { name: title })
    await expect.element(input).toHaveValue(initial)
    await expect.element(page.getByText('[1] web/main')).toBeVisible()
    await expect.element(page.getByText('[2] api/main')).toBeVisible()
    await input.fill(edited)
    await button(title).click()
    expect(send).toHaveBeenCalledWith(edited, 'contract', undefined, expect.any(Function))
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
}

test('冲突对照仅允许合并可合并项，采用云端版本须二次确认', async () => {
  const local = { ...session, name: '本机名称' }
  const remote = { ...session, name: '云端名称', revision: 2 }
  const { resolveConflict } = await show(local, {
    readOnly: true, conflict: { local, remote, reason: '版本冲突', canMerge: false },
  })
  await expect.element(button('按最新版本重新测试')).toBeDisabled()
  await button('核对差异').click()
  const review = page.getByRole('dialog', { name: '核对差异' })
  await expect.element(review.getByText(/− 云端名称/)).toBeVisible()
  await expect.element(review.getByText(/\+ 本机名称/)).toBeVisible()
  await expect.element(button('下载本机副本')).toBeVisible()
  await expect.element(button('合并本机改名与批注')).not.toBeInTheDocument()
  await button('采用云端版本').click()
  expect(resolveConflict).not.toHaveBeenCalled()
  await button('确认放弃本机更改').click()
  expect(resolveConflict).toHaveBeenCalledWith(false)
})

test('可合并的改名与批注允许直接合并，失败后可再次操作', async () => {
  const { resolveConflict } = await show(session, {
    readOnly: true, conflict: { local: session, remote: { ...session, revision: 2 }, reason: '版本冲突', canMerge: true },
  })
  resolveConflict.mockRejectedValueOnce(Error('云端再次更新'))
  await button('核对差异').click()
  await button('合并本机改名与批注').click()
  await expect.element(page.getByText('云端再次更新')).toBeVisible()
  await button('合并本机改名与批注').click()
  expect(resolveConflict.mock.calls).toEqual([[true], [true]])
})

test('窄屏下逐仓补证，再由责任人送验', async () => {
  await page.viewport(390, 844)
  const { send } = await show({ ...session, stageIndex: 0,
    docs: [session.docs[0], { ...session.docs[1], requirementDocId: 'req-2' }],
    gate: { ...session.gate!, kind: 'question', verification: 'manual' } }, { staleReport: false })
  const input = page.getByRole('textbox', { name: '人工核验依据' })
  await input.fill('[1] 登录通过')
  await expect.element(button('提交依据并送验')).toBeDisabled()
  await input.fill('[1] 登录通过\n[2] 退款通过')
  await button('提交依据并送验').click()
  expect(send).toHaveBeenCalledWith('[1] 登录通过\n[2] 退款通过', 'manualEvidence', undefined, expect.any(Function))
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
})

test('独立验证失败只能重试或退回，禁止人工补证放行', async () => {
  const { send } = await show({
    ...session, stages: [{ actorId: 3, slot: 'coder', title: '研发' }, ...session.stages],
    gate: { ...session.gate!, kind: 'question', verification: 'failed' },
  })
  await expect.element(button('提交依据并送验')).not.toBeInTheDocument()
  await expect.element(button('验收通过')).not.toBeInTheDocument()
  await button('退回研发').click()
  expect(send).toHaveBeenCalledWith('请修复独立验证失败项', 'returnCode', undefined, expect.any(Function))
})
