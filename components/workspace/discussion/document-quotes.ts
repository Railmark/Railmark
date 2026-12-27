import type { Editor } from '@tiptap/react'
import { capture, follow, type Block, type Match } from '@/lib/discussion/anchors'
import type { QuotePart } from '@/lib/discussion/types'

type Passage = Block & { element: HTMLElement }

export function passages(editor: Editor) {
  const blocks: Passage[] = []
  let section = ''
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    if (node.type.name === 'heading' && node.attrs.level === 2) section = node.attrs.section || node.textContent.slice(0, 48)
    const element = editor.view.nodeDOM(pos)
    if (element instanceof HTMLElement) blocks.push({
      blockId: typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '',
      section, text: element.textContent ?? '', element,
    })
    return false
  })
  return blocks
}

function offset(element: HTMLElement, container: Node, position: number) {
  const range = new Range()
  range.selectNodeContents(element)
  range.setEnd(container, position)
  return range.toString().length
}

export function selectedParts(blocks: Passage[], range: Range) {
  const parts: QuotePart[] = []
  for (const block of blocks) {
    const { element } = block
    if (!range.intersectsNode(element)) continue
    const start = element.contains(range.startContainer) ? offset(element, range.startContainer, range.startOffset) : 0
    const end = element.contains(range.endContainer) ? offset(element, range.endContainer, range.endOffset) : block.text.length
    const part = capture(block, start, end)
    if (part.text.trim()) parts.push(part)
  }
  return parts
}

function rangeOf({ block, start, text }: Match<Passage>) {
  if (!block.element.isConnected) return
  const range = new Range()
  const walker = document.createTreeWalker(block.element, NodeFilter.SHOW_TEXT)
  let position = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = position + (node.textContent?.length ?? 0)
    if (position <= start && start < next) range.setStart(node, start - position)
    if (next >= start + text.length) {
      range.setEnd(node, start + text.length - position)
      return range
    }
    position = next
  }
}

export function locateParts(blocks: Passage[], parts: QuotePart[]) {
  return parts.map(part => {
    const hit = follow(blocks, part)
    return { part, current: hit?.text, range: hit && rangeOf(hit) }
  })
}
export type Located = ReturnType<typeof locateParts>
