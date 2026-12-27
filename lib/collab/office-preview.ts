import { maxTextSize } from './attachment'

const limit = 8 * 1024 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })

// Only read the required XML parts. Central-directory lengths are untrusted,
// so actual decompression also stops at the declared size and the total cap.
function directory(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const short = (offset: number) => view.getUint16(offset, true)
  const long = (offset: number) => view.getUint32(offset, true)
  let end = data.length - 22
  while (end >= 0 && (long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== data.length)) end--
  if (end < 0 || short(end + 4) || short(end + 6) || short(end + 10) > 512) throw Error()
  let offset = long(end + 16)
  let total = 0
  const parts = new Map<string, { size: number, bytes: Uint8Array, method: number }>()
  for (let index = 0; index < short(end + 10); index++) {
    if (long(offset) !== 0x02014b50 || (short(offset + 8) & 1)) throw Error()
    const size = long(offset + 24)
    const method = short(offset + 10)
    const name = decoder.decode(data.subarray(offset + 46, offset + 46 + short(offset + 28)))
    const start = long(offset + 42)
    if (parts.has(name) || long(start) !== 0x04034b50 || ![0, 8].includes(method)) throw Error()
    const body = start + 30 + short(start + 26) + short(start + 28)
    const finish = body + long(offset + 20)
    total += size
    if (total > limit || finish > data.length) throw Error()
    parts.set(name, { size, bytes: data.slice(body, finish), method })
    offset += 46 + short(offset + 28) + short(offset + 30) + short(offset + 32)
  }
  return parts
}

async function xml(entry: ReturnType<typeof directory> extends Map<string, infer T> ? T : never) {
  let bytes = entry.bytes
  if (entry.method === 8) {
    const reader = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    bytes = new Uint8Array(entry.size)
    let written = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (written + value.length > bytes.length) throw Error()
        bytes.set(value, written)
        written += value.length
      }
    } finally { await reader.cancel() }
    if (written !== entry.size) throw Error()
  }
  if (bytes.length !== entry.size) throw Error()
  const text = decoder.decode(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error()
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error()
  return doc
}

function nodes(parent: Document | Element, name: string) {
  return Array.from(parent.getElementsByTagNameNS('*', name))
}

function content(parent: Element) {
  return nodes(parent, 't').map(node => node.textContent).join('')
}

export async function officeText(data: Uint8Array, format: string) {
  const parts = directory(data)
  const pattern = format === 'docx' ? /^word\/document\.xml$/ : format === 'pptx'
    ? /^ppt\/slides\/slide\d+\.xml$/ : /^xl\/worksheets\/sheet\d+\.xml$/
  const names = [...parts.keys()].filter(name => pattern.test(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (!names.length || names.length > 100 || !parts.has('[Content_Types].xml')) throw Error()
  const shared = parts.get('xl/sharedStrings.xml')
  const strings = shared && format === 'xlsx' ? nodes(await xml(shared), 'si').map(content) : []
  let text = ''
  for (const name of names) {
    const doc = await xml(parts.get(name)!)
    for (const row of nodes(doc, format === 'xlsx' ? 'row' : 'p')) {
      if (format === 'xlsx') {
        text += nodes(row, 'c').map(cell => {
          const value = nodes(cell, 'v')[0]?.textContent ?? ''
          return cell.getAttribute('t') === 's' ? strings[Number(value)] ?? '' : value || content(cell)
        }).join('\t')
      } else text += content(row)
      text += '\n'
      if (text.length > maxTextSize) throw Error()
    }
  }
  return text
}
