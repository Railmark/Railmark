import { expect, it } from 'vitest'
import { capture, follow } from '@/lib/discussion/anchors'

const block = { blockId:'p1', section:'acceptance', text:'退款成功后 5 分钟内通知用户' }
const quote = capture(block,6,10)

it('follows reordered blocks, edits outside the quote and ignores copies', () => {
  const copy = { ...block, blockId:'p2' }
  const moved = { ...block, text:'同一笔' + block.text }
  expect(follow([copy, moved], quote)).toEqual({ block:moved,start:9,text:'5 分钟' })
  expect(follow([copy], quote)).toBeUndefined()
  expect(follow([{ ...block, text:block.text.replace('5 分钟', '30 秒') }], quote)?.text).toBe('30 秒')
  expect(quote.text).toBe('5 分钟')
  expect(follow([{ ...block, text:block.text.replace('5 分钟', '') }], quote)).toBeUndefined()
})

it('retains the original snapshot when only some cells survive', () => {
  const blocks = ['first','second','third'].map((text,i)=>({blockId:'p'+i,text,section:''}))
  const parts = blocks.map(b=>capture(b,0,b.text.length))
  expect(parts.map(p=>follow([blocks[2],blocks[0]],p)?.text)).toEqual(['first',undefined,'third'])
  expect(parts.map(p=>p.text)).toEqual(['first','second','third'])
})

it('only follows a legacy passage when unique to its section', () => {
  const legacy = { ...quote,blockId:'' }
  expect(follow([block, { ...block, section:'other' }], legacy)?.text).toBe(quote.text)
  expect(follow([block, { ...block, blockId:'p2' }], legacy)).toBeUndefined()
})

it('tracks a changed deadline even if another deadline still reads the same', () => {
  const repeated = { ...block, text:'退款成功后 5 分钟内通知，退款失败后 5 分钟内通知。' }
  const selected = capture(repeated, 6, 10)
  const changed = { ...repeated, text:repeated.text.replace('5 分钟','30 秒') }
  expect(follow([changed],selected)).toEqual({block:changed,start:6,text:'30 秒'})
  expect(follow([{...repeated,text:repeated.text.replace('5 分钟','')}], selected)).toBeUndefined()
  expect(follow([{...repeated,text:'今日' + repeated.text}],selected)?.start).toBe(8)
})
