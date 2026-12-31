// 仅验证设计样例。运行需 Node.js 22+ 和可供 require 加载的 Ajv 8。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Ajv = require('ajv')
assert.equal(require('ajv/package.json').version.split('.')[0], '8')
const json = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const schema = json('v1.schema.json')
const cases = json('cases.json')
const ajv = new Ajv({ strict: true, allErrors: true })
const any = ajv.compile(schema)
const checks = new Map(['request', 'result', 'receipt'].map(kind => [
  kind, ajv.compile({ definitions: schema.definitions, $ref: '#/definitions/' + kind }),
]))
const seen = new Set()
for (const { name, kind, value, valid, validAs } of cases) {
  assert(!seen.has(name), name)
  seen.add(name)
  assert(checks.has(kind), kind)
  const expectedKind = valid ? kind : validAs
  if (validAs) assert(!valid && checks.has(validAs) && validAs !== kind)
  // 分别核对各入口，避免只通过最外层 oneOf 就接受了错误方向的消息。
  for (const [entry, validate] of checks) {
    const ok = validate(value)
    assert.equal(ok, entry === expectedKind, name + ' / ' + entry + ' / ' + ajv.errorsText(validate.errors))
  }
  assert.equal(any(value), Boolean(expectedKind), name)
}
for (const kind of checks.keys()) {
  const group = cases.filter(item => item.kind === kind)
  const good = group.filter(item => item.valid).length
  assert(good > 0 && good < group.length)
  console.log(kind, '通过正例', good, '拒绝反例', group.length - good)
}
