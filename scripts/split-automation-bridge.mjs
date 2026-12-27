import { readFileSync, writeFileSync } from 'node:fs'

const clientPath = 'lib/mygo-automation.ts'
const client = readFileSync(clientPath, 'utf8')
const [header, body] = client.split('// ---- Types ----')
const [types, services] = body.split('// ---- Services ----')
const names = Array.from(types.matchAll(/^export (?:interface|type) (\w+)/gm), match => match[1])
const used = names.filter(name => new RegExp('\\b' + name + '\\b').test(services))

const workflowStart = types.indexOf('export interface WorkflowDeliveryRef {')
if (workflowStart < 0) throw Error('Missing workflow declarations in generated automation bridge')
const common = types.slice(0, workflowStart)
const workflow = types.slice(workflowStart)
const imports = (from, into) => names.filter(name => from.includes('export interface ' + name + ' {') &&
  new RegExp('\\b' + name + '\\b').test(into))
const generated = header.split('\n')[0] + '\n'
writeFileSync('lib/mygo-automation-workflow.ts', generated +
  'import type { ' + imports(common, workflow).join(', ') + ' } from "./mygo-automation-types";\n\n' + workflow.trimEnd() + '\n')
writeFileSync('lib/mygo-automation-types.ts', generated +
  'import type { ' + imports(workflow, common).join(', ') + ' } from "./mygo-automation-workflow";\n' +
  'export type * from "./mygo-automation-workflow";\n' + common.trimEnd() + '\n')
writeFileSync(clientPath, header + `import type {
  ${used.join(',\n  ')},
} from "./mygo-automation-types";
export type * from "./mygo-automation-types";

// ---- Services ----` + services)
