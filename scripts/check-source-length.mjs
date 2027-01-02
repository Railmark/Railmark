import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const limit = 300
const ignored = new Set(['node_modules', 'out', 'build'])
const sourceFile = /\.(?:go|tsx?|jsx?|mjs|css|scss|sql)$/
const uiTsxFile = /^(?:components|app)[\\/].*\.tsx$/

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.') || ignored.has(e.name)) return []
    const p = join(dir, e.name)
    return e.isDirectory() ? sourceFiles(p) : (e.isFile() && sourceFile.test(e.name) ? [p] : [])
  })
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/.*$/gm, (_, prefix) => prefix)
}

function maskNested(openTag) {
  let out = '', depth = 0, quote = null
  for (let i = 0; i < openTag.length; i += 1) {
    const c = openTag[i]
    if (quote) {
      if (c === '\\') { out += '  '; i += 1 }
      else if (c === quote) { quote = null; out += ' ' }
      else out += c === '\n' ? '\n' : ' '
    } else if (c === '"' || c === "'" || c === '`') { quote = c; out += ' ' }
    else if (c === '{') { depth += 1; out += ' ' }
    else if (c === '}') { depth = Math.max(0, depth - 1); out += ' ' }
    else out += depth === 0 ? c : (c === '\n' ? '\n' : ' ')
  }
  return out
}

function findNativeTitleHits(raw) {
  const src = stripComments(raw)
  const hits = [], tagRe = /<([a-z][A-Za-z0-9_.-]*)(?=[\s/>])/g
  let m
  while ((m = tagRe.exec(src)) !== null) {
    let i = m.index + m[0].length, depth = 0, quote = null
    while (i < src.length) {
      const c = src[i]
      if (quote) { if (c === '\\') i += 1; else if (c === quote) quote = null }
      else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth += 1
      else if (c === '}') depth = Math.max(0, depth - 1)
      else if (depth === 0 && c === '>') break
      i += 1
    }
    const titleHit = /(?:^|\s)title\s*=/.exec(maskNested(src.slice(m.index, i + 1)))
    if (titleHit) hits.push({ line: src.slice(0, m.index + titleHit.index).split('\n').length, tag: m[1] })
  }
  return hits
}

let failed = false, max = 0
for (const path of sourceFiles('.')) {
  const content = readFileSync(path, 'utf8')
  const count = content.replace(/\r?\n$/, '').split(/\r?\n/).length
  max = Math.max(max, count)
  if (count > limit) { console.error(`${path}: ${count} lines (maximum ${limit})`); failed = true }
  if (uiTsxFile.test(path)) {
    for (const h of findNativeTitleHits(content)) {
      console.error(`${path}:${h.line}: <${h.tag} title=...> forbidden (use <Tip> or <OverflowTip>)`)
      failed = true
    }
  }
}

console.log(`Longest source file: ${max}/${limit} lines`)
process.exitCode = failed ? 1 : 0
