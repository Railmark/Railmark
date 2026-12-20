'use client'

import { ListBox } from '@heroui/react/list-box'
import type { Key } from 'react-aria-components'
import type { ReactNode } from 'react'
import { DropIndicator, useDragAndDrop } from 'react-aria-components'
import type { Project } from '../../../lib/mygo'
import { reorderWithinGroup } from '../../../lib/project-order'
import { cn, readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'

// 每个目录分组用自己的拖拽类型，别的分组拖过来的项目不会被接收。
export function ProjectSortableList({ label, projects, groupProjects, canDrag, onOpen, selectedId, children }: {
  label: string
  projects: Project[]
  groupProjects: Project[]
  selectedId?: number
  canDrag: boolean
  onOpen: (id: number) => void
  children: (project: Project) => ReactNode
}) {
  const reorderProjects = useWorkspace(state => state.reorderProjects)
  const dragType = `railmark/project/${label}`

  async function move(keys: Set<Key>, target?: { id: number, position: 'before' | 'after' }): Promise<void> {
    const moved = [...keys].map(key => Number(key)).filter(id => id > 0)
    const next = reorderWithinGroup(projects, groupProjects.map(project => project.id), moved, target)
    if (next.join() === projects.map(project => project.id).join()) return
    try {
      await reorderProjects(next)
    } catch (error) {
      useWorkspace.setState({ error: readableError(error) })
    }
  }

  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: !canDrag,
    acceptedDragTypes: [dragType],
    getItems: keys => [...keys].map(key => ({ [dragType]: String(key) })),
    onReorder(event) {
      void move(event.keys, {
        id: Number(event.target.key),
        position: event.target.dropPosition === 'after' ? 'after' : 'before',
      })
    },
    renderDropIndicator: target => (
      <DropIndicator target={target} className={({ isDropTarget }) => cn('mx-2 h-0.5 rounded-full', isDropTarget && 'bg-foreground')} />
    ),
  })

  return (
    <ListBox
      aria-label={label}
      selectionMode="single"
      selectionBehavior="replace"
      disallowEmptySelection
      selectedKeys={selectedId && groupProjects.some(p => p.id === selectedId) ? [selectedId] : []}
      onSelectionChange={keys => {
        if (keys === 'all') return
        const id = Number(keys.values().next().value)
        if (id > 0) onOpen(id)
      }}
      dragAndDropHooks={dragAndDropHooks}
      className="workspace-list"
      onAction={key => {
        const id = Number(key)
        if (id > 0) onOpen(id)
      }}
    >
      {groupProjects.map(project => children(project))}
    </ListBox>
  )
}
