import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { fileConsultTarget, useFileScope, type FileScope } from '@/components/workspace/collab/composer-file-scope'
import { FileConsultHint, FileExcerpt } from '@/components/workspace/collab/composer-file-options'
import type { useSession } from '@/components/workspace/collab/context'
import type { ComposerFiles } from '@/components/workspace/collab/use-composer-files'
import { maxExcerpt } from '@/lib/collab/attachment'
import { startConsultation } from '@/lib/collab/consultation'
import type { CollabSession, CollabView } from '@/lib/collab/types'

vi.mock('@/lib/cloud/runtime', () => ({ useIsDesktopRuntime: () => true }))
vi.mock('react', async load => ({
  ...await load<typeof import('react')>(),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))
afterEach(() => vi.unstubAllGlobals())

function fixture(text = '核对 @评审 的意见') {
  const session: CollabSession = {
    id: 'room', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, creatorActorId: 1,
    status: 'blocked', revision: 1, stageIndex: 0, updatedAt: '', docs: [], comments: [], assets: [], messages: [],
    stages: [{ id: 'first', slot: 'clarifier', actorId: 2, title: '主持' }, { id: 'next', slot: 'review', actorId: 3, title: '评审' }],
  }
  const consult = vi.fn<NonNullable<CollabView['consult']>>().mockResolvedValue(undefined)
  const view = {
    session, myActorId: 1, busy: false, consult,
    room: { isMember: true, readOnly: false, memberIds: [1, 2, 3], invitedIds: [], messages: [] },
    actors: [
      { id: 1, teamId: 1, kind: 'human', enabled: true, displayName: '产品' },
      { id: 2, teamId: 1, kind: 'bot', enabled: true, displayName: '主持' },
      { id: 3, teamId: 1, kind: 'bot', enabled: true, displayName: '评审' },
    ],
  } as unknown as ReturnType<typeof useSession>
  const files: ComposerFiles = {
    allowed: true, busy: false, ready: true, error: '',
    items: [{ id: 'file', file: new File([text], 'notes.md'), preview: { text } }],
    add: vi.fn(), remove: vi.fn(), send: vi.fn(async () => true),
  }
  function scope() {
    let value!: FileScope
    function Probe() {
      value = useFileScope(view, files, false)
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    return value
  }
  return { view, files, scope, consult }
}

it('选择全文只保留内存草稿，显式发送只询问当前节点，不上传附件或展开正文中的提及', async () => {
  const { view, files, scope, consult } = fixture()
  const storage = { setItem: vi.fn() }
  vi.stubGlobal('localStorage', storage)
  scope().choose('full')
  scope().update({ question: '请核对' })
  expect(scope().message).toBe('@主持 请核对\n\n核对 @评审 的意见')
  expect(consult).not.toHaveBeenCalled()
  const selected = scope()
  await Promise.all([selected.send(), selected.send()])
  expect(consult).toHaveBeenCalledTimes(1)
  expect(files.send).not.toHaveBeenCalled()
  expect(storage.setItem).not.toHaveBeenCalled()
  expect(files.remove).toHaveBeenCalledWith('file')
  const [, text, , , stageId, target] = consult.mock.calls[0]
  expect(target).toMatchObject({ actorId: 2 })
  expect(stageId).toBe('first')
  expect(startConsultation(view.session, 1, view.actors, { text, stageId, target }).opening.recipients).toEqual([0])
})

it('选段和全文都校验长度、源码和敏感内容，选段只发送选中的文字', async () => {
  const { scope, consult } = fixture('前文\n核对退款\n后文')
  scope().choose('excerpt')
  expect(scope().ready).toBe(false)
  for (const content of ['const value = 1', 'password=example', 'a'.repeat(maxExcerpt)]) {
    scope().update({ content })
    expect(scope().ready).toBe(false)
  }
  scope().update({ content: '核对退款' })
  await scope().send()
  expect(consult).toHaveBeenCalledWith('room', '@主持 核对退款', undefined, undefined, 'first', expect.anything())
  for (const text of ['password=example', 'const value = 1', 'a'.repeat(maxExcerpt)]) {
    const blocked = fixture(text)
    expect(blocked.scope().fullReason).toBeTruthy()
    blocked.scope().choose('full')
    expect(blocked.scope().selection).toBeUndefined()
  }
})

it('选段预览只显示一次普通提示，切换范围保留临时问题，已选文字可核对', () => {
  const text = '# 退款\n**规则**'
  const { scope } = fixture(text)
  function preview() {
    return renderToStaticMarkup(createElement(FileConsultHint, { scope: scope() })) +
      renderToStaticMarkup(createElement(FileExcerpt, { scope: scope(), text, language: 'Markdown', close: vi.fn() }))
  }
  scope().choose('full')
  scope().update({ question: '请核对' })
  scope().choose('excerpt')
  const empty = preview()
  expect(empty.match(/请在预览中选择文字/g)).toHaveLength(1)
  expect(empty).not.toContain('role="alert"')
  expect(empty).toContain('查看原文')
  expect(empty).toContain('<strong>规则</strong>')
  scope().update({ content: '规则' })
  expect(preview()).not.toContain('请在预览中选择文字')
  expect(scope().message).toBe('@主持 请核对\n\n规则')
  scope().choose('room')
  expect(scope().selection).toBeUndefined()
  scope().choose('full')
  expect(scope().message).toBe('@主持 请核对\n\n' + text)
})

it('切换节点、撤销权限或提交失败后保留原范围，阻止再次提交及自动群发', async () => {
  const { view, scope, files, consult } = fixture()
  scope().choose('full')
  view.session.stageIndex = 1
  expect(scope().ready).toBe(false)
  expect(scope().selection?.target.actorId).toBe(2)
  view.session.stageIndex = 0
  view.readOnly = true
  await scope().send()
  expect(consult).not.toHaveBeenCalled()
  expect(scope().selection?.mode).toBe('full')
  view.readOnly = false
  consult.mockRejectedValueOnce(Error('超时'))
  await scope().send()
  scope().choose('room')
  expect(scope().selection?.mode).toBe('full')
  await scope().send()
  expect(consult).toHaveBeenCalledTimes(1)
  expect(files.send).not.toHaveBeenCalled()
  expect(files.remove).not.toHaveBeenCalled()
})

it('图片、多文件、非桌面端和没有可咨询对象时只提供群发', () => {
  const { view, files } = fixture()
  expect(fileConsultTarget(view, files, false).target).toBeUndefined()
  view.actors[1].enabled = false
  expect(fileConsultTarget(view, files, true).target).toBeUndefined()
  view.actors[1].enabled = true
  files.items.push({ id: 'image', file: new File(['image'], 'x.png'), preview: { image: new Blob(['image']) } })
  expect(fileConsultTarget(view, files, true).target).toBeUndefined()
  files.items.shift()
  expect(fileConsultTarget(view, files, true).target).toBeUndefined()
})
