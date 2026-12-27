import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Avatar, Style } from '@dicebear/core'
import micah from '@dicebear/styles/micah.json'
import { expect, it, vi } from 'vitest'
import type { Workspace } from '@/components/workspace/collab/context'
import { GroupAvatar, groupMembers, HumanAvatar, MemberAvatar } from '@/components/workspace/collab/group-avatar'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'

const useWorkspace = vi.hoisted(() => vi.fn())
vi.mock('@/components/workspace/collab/context', async load => ({
  ...await load<typeof import('@/components/workspace/collab/context')>(), useWorkspace,
}))

const actors: TeamActor[] = Array.from({ length: 14 }, (_, index) => ({
  id: index + 1, displayName: String.fromCharCode(65 + index), teamId: 1, kind: 'human', enabled: true,
}))
const style = new Style(micah)
const portrait = (id: number) => new Avatar(style, { seed: 'railmark:' + id }).toDataUri()
const session = {
  id: 'group', stageIndex: 0, stages: [{ actorId: 3, approverId: 2, title: '评审', slot: 'review' }],
  creatorActorId: 1, messages: [], comments: [],
} as unknown as CollabSession

function render(size: number, memberIds: number[], invitedIds: number[] = []) {
  const room = { memberIds, invitedIds }
  useWorkspace.mockReturnValue({ actors, session, room, myActorId: 1 })
  return renderToStaticMarkup(createElement(GroupAvatar, { session, size }))
}

it.each([28, 36, 66])('组合头像 %i px 与成员表同源，临时成员去重并优先显示当前主责', size => {
  const html = render(size, [1, 2, 3, 4, 5, 6, 7, 8, 8, 99], [7, 8, 9])
  expect(groupMembers(useWorkspace(), session).map(actor => actor.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  expect(html).toContain('aria-label="9 位成员"')
  expect(html).toContain('title="9 位成员"')
  expect(Array.from(html.matchAll(/<img[^>]+src="([^"]+)"/g), match => match[1])).toEqual([3, 1, 2].map(portrait))
  expect(html).toContain('>+6</span>')
  const cell = Math.floor((size - 1) / 2)
  expect(html.split('width="' + cell + '" height="' + cell + '"')).toHaveLength(4)
  expect(html).toContain('width:' + cell + 'px;height:' + cell + 'px')
})

it('四人以内全部可见，五人起第四格精确显示余量', () => {
  for (let count = 1; count <= 14; count++) {
    const html = render(28, actors.slice(0, count).map(actor => actor.id))
    expect(html.match(/<img/g)).toHaveLength(count > 4 ? 3 : count)
    expect(html.match(/>\+\d+<\/span>/g)).toEqual(count > 4 ? ['>+' + (count - 3) + '</span>'] : null)
  }
})

it('无房间时从阶段、审批和发起人回退，其他会话不借用当前成员', () => {
  const view = { actors, session, room: { memberIds: [4, 5], invitedIds: [] }, myActorId: 1 } as unknown as Workspace
  expect(groupMembers(view, { ...session, id: 'other' }).map(actor => actor.id)).toEqual([3, 2, 1])
})

it('真人使用本地 Micah 头像，Bot 保留原角色 SVG，二者占用相同尺寸', () => {
  const human = renderToStaticMarkup(createElement(MemberAvatar, { actor: actors[0], size: 30 }))
  const bot = renderToStaticMarkup(createElement(MemberAvatar, { actor: { ...actors[1], kind: 'bot' }, size: 30 }))
  for (const html of [human, bot]) {
    expect(html).not.toContain('rounded-full')
    expect(html).not.toContain('bg-accent-soft')
    expect(html).toContain('width="30" height="30"')
    expect(html).not.toContain('overflow-hidden')
  }
  expect(human).toContain(portrait(1))
  expect(human).not.toContain('<svg')
  expect(human).not.toContain('>A<')
  expect(bot).toContain('<svg')
  expect(bot).toContain('scale-[1.08]')
})

it('成员改名和不同场景尺寸不改变本地头像，重复显示时 SVG 定义相互隔离', () => {
  for (const size of [13, 17, 30, 32]) {
    const html = renderToStaticMarkup(createElement(HumanAvatar, { id: 1, name: '新名字', size }))
    expect(html).toContain('src="' + portrait(1) + '"')
    expect(html).toContain('width="' + size + '" height="' + size + '"')
    expect(html).not.toContain('新名字')
    expect(html).not.toContain('<svg')
  }
})
