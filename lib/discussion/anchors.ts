import type { QuotePart } from './types'

export type Block = { blockId: string; section: string; text: string }
export type Match<T> = { block: T; start: number; text: string }

export function capture(block: Block, start: number, end: number): QuotePart {
  const { blockId, section, text } = block
  return { blockId, section, start, text: text.slice(start, end),
    before: text.slice(Math.max(0, start - 48), start), after: text.slice(end, end + 48) }
}

function occurrences(text: string, part: string) {
  const offsets: number[] = []
  if (part) for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) offsets.push(i)
  return offsets
}

// A persistent ID wins over copied text. Never jump to another block when the ID disappeared.
// On legacy documents, restrict matches to the same section and require a unique passage.
export function follow<T extends Block>(blocks: T[], quote: QuotePart): Match<T> | undefined {
  const { blockId, section, before, after, text } = quote
  const candidates = blocks.filter(block => blockId ? block.blockId === blockId : block.section === (section ?? ''))
  if (blockId && candidates.length !== 1) return
  const hits = candidates.flatMap(block => occurrences(block.text, text).map(start => ({ block, start, text })))
  if (hits.length) {
    const unique = hits.filter(hit => hit.block.text.slice(0, hit.start).endsWith(before)
      && hit.block.text.slice(hit.start + text.length).startsWith(after))
    if (unique.length) return unique.length === 1 ? unique[0] : undefined
  }
  const changed: Match<T>[] = []
  let erased = false
  for (const block of candidates) {
    if (!blockId && !before && !after) continue
    const left = before ? occurrences(block.text, before).map(i => i + before.length) : [0]
    const right = after ? occurrences(block.text, after) : [block.text.length]
    if (left.length !== 1 || right.length !== 1 || left[0] > right[0]) continue
    const current = block.text.slice(left[0], right[0])
    // An insertion on a selection boundary must not widen the highlight.
    // If both boundaries remain, a matching phrase elsewhere is not the quote.
    const inside = hits.filter(hit => hit.block === block && hit.start >= left[0] && hit.start + text.length <= right[0])
    if (inside.length) changed.push(...inside)
    else if (current.trim()) changed.push({ block, start: left[0], text: current })
    else erased = true
  }
  if (erased) return
  if (changed.length) return changed.length === 1 ? changed[0] : undefined
  if (hits.length === 1) return hits[0]
}
