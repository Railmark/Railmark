import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Reader } from '@/components/workspace/collab/reader'
import { WorkspaceContext, type Workspace } from '@/components/workspace/collab/context'
import type { CollabDoc, CollabMessage } from '@/lib/collab/types'

const doc: CollabDoc = {
  id: 'doc', kind: 'requirement', title: '退款同步规则', actorId: 1, createdAt: '2026-12-20T01:00:00Z',
  version: 2, summary: '补充重试边界',
  markdown: '首段\n\n- R1 补偿\n\n| 编号 | 原文 |\n| --- | --- |\n| R2 | 计数 |',
}
const gate: CollabMessage = {
  id: 'gate', type: 'question', actorId: 1, stageIndex: 0, text: '', createdAt: '', questionDocId: doc.id,
  questions: [{ id: 'first', question: '首次失败是否计入上限？' },
    { id: 'next', question: '第二轮问题', dependsOn: ['first'] }],
}
const comments = ['1', 'R1', 'R2'].map(anchor => ({
  docId: doc.id, anchor, text: '批注' + anchor, actorId: 2, createdAt: doc.createdAt,
}))
const view = {
  session: {
    requirementKey: 'PAY-2', status: 'blocked', stageIndex: 0, docs: [doc], messages: [gate],
    gate: { id: gate.id, ownerActorId: 2, kind: 'question' },
    comments: [...comments, { ...comments[0], docId: 'prior', text: '旧版批注' }],
  },
  myActorId: 2, actors: [{ id: 1, displayName: '需求评审' }, { id: 2, displayName: 'Maya' }],
  answerQuestions: vi.fn(), back: vi.fn(),
} as unknown as Workspace

function render(overrides: Partial<Workspace> = {}) {
  return renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value: { ...view, ...overrides } },
    createElement(Reader, { doc, annotate: false, commentCount: comments.length, review: vi.fn() })))
}

it('文档只展示当前可答的题数和首题，过期题单及只读场景无入口', () => {
  const html = render()
  expect(html).toContain('1 项待你回答')
  expect(html).toContain(gate.questions![0].question)
  expect(html).not.toContain('第二轮问题')
  expect(render({ staleQuestions: true })).not.toContain('查看题单')
  expect(render({ readOnly: true })).not.toContain('查看题单')
})

it('按原文锚点展示本版本批注，保留行内添加入口，差异页不展示正文批注', () => {
  const html = render()
  expect(html).toContain('3 条批注')
  expect(html).not.toContain('旧版批注')
  for (const { anchor, text } of comments) {
    expect(html.indexOf('data-anchor="' + anchor + '"')).toBeLessThan(html.indexOf(text))
    expect(html.split(text)).toHaveLength(2)
  }
  expect(html.match(/aria-label="添加批注"/g)).toHaveLength(3)
  expect(html.match(/data-inline-comments/g)).toHaveLength(3)
  expect(render({ comparison: { ...doc, id: 'prior', version: 1 } })).not.toContain('批注R1')
})
