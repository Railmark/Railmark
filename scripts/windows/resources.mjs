import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Read the numeric, single-language Win32 resources emitted by MyGo 0.9.1.
// Reuse every icon size from the app for NSIS without a second icon pipeline.
export function appIcon(exe, version, publisher) {
  const bytes = readFileSync(exe)
  const pe = bytes.readUInt32LE(60)
  assert.equal(bytes.readUInt32LE(pe), 0x4550)
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664)
  assert.equal(bytes.readUInt16LE(pe + 24 + 68), 2)
  const table = pe + 24 + bytes.readUInt16LE(pe + 20)
  const sections = Array.from({ length: bytes.readUInt16LE(pe + 6) }, (_, i) => table + i * 40)
  const rsrc = sections.find(i => bytes.toString('ascii', i, i + 5) === '.rsrc')
  assert.ok(rsrc, 'Missing resource section')
  const data = bytes.subarray(bytes.readUInt32LE(rsrc + 20))
  const base = bytes.readUInt32LE(rsrc + 12)
  function child(at, id) {
    const n = data.readUInt16LE(at + 14)
    for (let i = at + 16; i < at + 16 + n * 8; i += 8) {
      if (id === undefined || data.readUInt32LE(i) === id) return data.readUInt32LE(i + 4) & 0x7fffffff
    }
    throw Error('Missing PE resource ' + id)
  }
  function read(type, id) {
    const at = child(child(child(0, type), id))
    const start = data.readUInt32LE(at) - base
    return data.subarray(start, start + data.readUInt32LE(at + 4))
  }
  const info = read(16, 1).toString('utf16le').split('\0')
  for (const value of ['Railmark', 'Railmark.exe', version, publisher]) assert.ok(info.includes(value), 'Missing ' + value)
  assert.match(read(24, 1).toString(), /PerMonitorV2/)
  const group = read(14, 1)
  const n = group.readUInt16LE(4)
  assert.ok(n > 1)
  const header = Buffer.alloc(6 + n * 16)
  group.copy(header, 0, 0, 6)
  const images = []
  let offset = header.length
  for (let i = 0; i < n; i++) {
    const entry = 6 + i * 14
    const image = read(3, group.readUInt16LE(entry + 12))
    assert.equal(image.length, group.readUInt32LE(entry + 8))
    group.copy(header, 6 + i * 16, entry, entry + 12)
    header.writeUInt32LE(offset, 18 + i * 16)
    images.push(image)
    offset += image.length
  }
  return Buffer.concat([header, ...images])
}
