import { readFileSync, writeFileSync } from 'node:fs'

const clientPath = 'lib/mygo-automation.ts'
const client = readFileSync(clientPath, 'utf8')
const [header, body] = client.split('// ---- Types ----')
const [types, services] = body.split('// ---- Services ----')
const names = Array.from(types.matchAll(/^export (?:interface|type) (\w+)/gm), match => match[1])
const used = names.filter(name => new RegExp('\\b' + name + '\\b').test(services))

writeFileSync('lib/mygo-automation-types.ts', header.split('\n')[0] + '\n' + types.trimEnd() + '\n')
writeFileSync(clientPath, header + `import type {
  ${used.join(',\n  ')},
} from "./mygo-automation-types";
export type * from "./mygo-automation-types";

// ---- Services ----` + services)
