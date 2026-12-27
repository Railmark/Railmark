import { Extension, getSchema, type JSONContent } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { validAttachments } from './document-attachments'
import { documentBlocks } from './document-blocks'
import { t } from './i18n'
import type { Requirement } from './mygo'

const fields = ['background', 'implementation', 'scope', 'acceptance'] as const
type Field = typeof fields[number]
export type RequirementBody = Pick<Requirement, Field> & { bodyDocument?: string }
export type Template = 'business' | 'fix' | 'technical' | 'experience' | 'blank'

export function documentTemplate(body: Pick<RequirementBody, 'bodyDocument'>): Exclude<Template, 'blank'> | undefined {
  if (!body.bodyDocument) return
  try {
    const value = JSON.parse(body.bodyDocument)?.attrs?.requirementType
    if (['business', 'fix', 'technical', 'experience'].includes(value)) return value
  } catch { /* Legacy or invalid documents have no template. */ }
}

export function templates(): Record<Template, { name: string, headings: string[], hints: string[] }> {
  return {
    business: {
      name: t('业务需求'),
      headings: [t('需求背景'), t('业务目标'), t('适用范围'), t('验收标准')],
      hints: [t('谁在什么场景遇到了什么问题？'), t('希望用户能完成什么？'), t('涉及哪些用户、端或业务流程？'), t('列出可以逐项核对的结果')],
    },
    fix: {
      name: t('问题修复'),
      headings: [t('复现步骤'), t('实际表现'), t('预期表现'), t('回归验证')],
      hints: [t('从哪个页面进入，依次做了哪些操作？'), t('出现了什么异常？可直接粘贴截图'), t('正确的结果应该是什么？'), t('写下修复后需要复测的场景')],
    },
    technical: {
      name: t('技术项目'),
      headings: [t('技术目标'), t('影响范围'), t('改造方案'), t('验证与回滚')],
      hints: [t('要解决什么技术问题？'), t('涉及哪些服务、接口或数据？'), t('描述关键改动及上线顺序'), t('补充验证方式和回滚条件')],
    },
    experience: {
      name: t('体验优化'),
      headings: [t('当前体验'), t('使用障碍'), t('目标体验'), t('验收标准')],
      hints: [t('描述用户现在的操作路径'), t('用户在哪一步遇到困难？'), t('调整后操作会有哪些变化？'), t('如何验证体验确实得到改善？')],
    },
    blank: { name: t('空白文档'), headings: [], hints: [] },
  }
}

export function validLink(value: string) {
  return typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value)
}

export const documentExtensions = [
  ...documentBlocks,
  StarterKit.configure({
    trailingNode: false,
    heading: { levels: [2, 3] },
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: validLink },
  }),
  Extension.create({
    name: 'requirementSections',
    addGlobalAttributes() {
      return [{
        types: ['doc'], attributes: { requirementType: { default: null, rendered: false } },
      }, {
        types: ['heading'],
        attributes: {
          section: { default: null, rendered: false },
          template: { default: null, rendered: false },
        },
      }]
    },
  }),
]

const schema = getSchema(documentExtensions)

function paragraphs(value: string): JSONContent[] {
  return value.split(/\r\n?|\n/).map(text => ({
    type: 'paragraph',
    content: text ? [{ type: 'text', text }] : [],
  }))
}

function chapter(template: Template, index: number, value?: string): JSONContent[] {
  const caption = value === undefined ? templates()[template].headings[index]
    : [t('需求背景'), t('实现逻辑'), t('交付范围'), t('验收条件')][index]
  return [{
    type: 'heading',
    attrs: { level: 2, section: fields[index], template },
    content: [{ type: 'text', text: caption }],
  }, ...(value === undefined && index === 3 ? [{ type: 'acceptance' }] : paragraphs(value ?? ''))]
}

export function templateDocument(template: Template, missing = new Set<Field>(fields)): JSONContent {
  const content = template === 'blank' ? paragraphs('') : fields.flatMap((field, index) =>
    missing.has(field) ? chapter(template, index) : [])
  return { type: 'doc', attrs: { requirementType: template === 'blank' ? null : template }, content }
}

export function templateBody(template: Template): RequirementBody {
  return documentFields(schema.nodeFromJSON(templateDocument(template)))
}

// Generated block identifiers do not count as user changes, e.g. after undoing a template switch.
function contentSignature(value: unknown) {
  return JSON.stringify(value, (key, value) => key === 'blockId' ? undefined : value)
}

export function documentSignature(doc: JSONContent) {
  return contentSignature(schema.nodeFromJSON(doc).toJSON())
}

function sectionOf(node: Node): Field | undefined {
  if (node.type.name !== 'heading' || node.attrs.level !== 2) return
  if (fields.includes(node.attrs.section)) return node.attrs.section
  const legacy = [t('需求背景'), t('实现逻辑'), t('交付范围'), t('验收条件')]
  return fields.find((_, i) => legacy[i] === node.textContent || Object.values(templates()).some(v => v.headings[i] === node.textContent))
}

export function missingSections(doc: Node, template?: Template) {
  const missing = new Set<Field>(fields)
  doc.forEach(node => {
    const field = template ? node.type.name === 'heading' && fields[templates()[template].headings.indexOf(node.textContent)] : sectionOf(node)
    if (field) missing.delete(field)
  })
  return missing
}

export function sectionHint(node: Node) {
  const field = sectionOf(node)
  if (!field) return ''
  const samples = templates()
  const sample = Object.hasOwn(samples, node.attrs.template) ? samples[node.attrs.template as Template]
    : Object.values(samples).find(v => v.headings.includes(node.textContent))
  return sample?.hints[fields.indexOf(field)] ?? ''
}

function blocks(doc: Node) {
  const sections: Record<Field, Node[]> = { background: [], implementation: [], scope: [], acceptance: [] }
  let field: Field = 'background'
  doc.forEach(node => {
    field = sectionOf(node) ?? field
    sections[field].push(node)
  })
  return sections
}

function plainText(nodes: Node[]) {
  return nodes.filter(node => !sectionOf(node))
    .map(node => node.type.name === 'attachment' ? node.attrs.name :
      node.textBetween(0, node.content.size, '\n', leaf => leaf.type.name === 'reference' ? '@' + leaf.attrs.label : '\n')).join('\n').trim()
}

export function documentLength(doc: Node) {
  let count = 0
  doc.forEach(node => {
    if (!sectionOf(node)) count += [...node.textContent.replace(/[\s\u200b-\u200d\ufeff]/gu, '')].length
  })
  return count
}

export function canSaveDocument(body: RequirementBody) {
  if (!fields.some(key => body[key].replace(/[\s\u200b-\u200d\ufeff]/gu, ''))) return false
  // References and filenames appear in the plain-text projection for old clients,
  // but a reference or a screenshot alone is not a written description.
  if (body.bodyDocument && /"type"\s*:\s*"(attachment|reference)"/.test(body.bodyDocument)) {
    return documentLength(schema.nodeFromJSON(requirementDocument(body))) > 0
  }
  return true
}

export function documentFields(doc: Node): RequirementBody {
  const sections = blocks(doc)
  return {
    background: plainText(sections.background),
    implementation: plainText(sections.implementation),
    scope: plainText(sections.scope),
    acceptance: plainText(sections.acceptance),
    bodyDocument: JSON.stringify(doc.toJSON()),
  }
}

function readDocument(raw: string) {
  const doc = schema.nodeFromJSON(JSON.parse(raw))
  doc.check()
  if (doc.type !== schema.topNodeType || !validAttachments(doc)) throw new Error('Invalid document')
  doc.descendants(node => {
    if (node.marks.some(mark => mark.type.name === 'link' && !validLink(mark.attrs.href))) {
      throw new Error('Invalid link')
    }
  })
  return doc
}

export function requirementDocument(body: RequirementBody, editing = false): JSONContent {
  if (body.bodyDocument) {
    try {
      const doc = readDocument(body.bodyDocument)
      const sections = blocks(doc)
      const changed = fields.filter(field => plainText(sections[field]) !== body[field].trim())
      if (!changed.length) return doc.toJSON()

      // Older clients can still write the four plain-text fields independently.
      const content: JSONContent[] = []
      const replaced = new Set<Field>()
      let field: Field = 'background'
      function replace(key: Field) {
        if (replaced.has(key)) return
        replaced.add(key)
        const heading = sections[key].find(node => sectionOf(node))
        if (heading) content.push(heading.toJSON(), ...paragraphs(body[key]))
        else if (sections[key].length) content.push(...paragraphs(body[key]))
        else if (body[key].trim()) content.push(...chapter('business', fields.indexOf(key), body[key]))
      }
      doc.forEach(node => {
        field = sectionOf(node) ?? field
        if (changed.includes(field)) replace(field)
        else content.push(node.toJSON())
      })
      changed.forEach(replace)
      return { type: 'doc', attrs: doc.attrs, content: content.length ? content : paragraphs('') }
    } catch {
      // Invalid or newer document formats fall back to the persisted plain text.
    }
  }
  const content = fields.flatMap((key, index) =>
    editing || body[key].trim() ? chapter('business', index, body[key]) : [])
  return { type: 'doc', content: content.length ? content : paragraphs('') }
}

// Hide only unused template scaffolding in the reader. The saved document still contains every original block.
export function readingDocument(body: RequirementBody): JSONContent {
  const document = requirementDocument(body)
  const nodes = document.content ?? []
  const emptyLine = (node: JSONContent) => ['paragraph', 'acceptance'].includes(node.type ?? '')
    && !node.content?.some(part => part.type !== 'hardBreak' && (part.type !== 'text' || part.text?.trim()))
  const samples = templates()
  function defaultHeading(node: JSONContent) {
    if (node.type !== 'heading' || node.attrs?.level !== 2 || !node.attrs.section) return false
    const sample = samples[node.attrs.template as Template]
    const caption = node.content?.[0]
    return sample?.headings?.[fields.indexOf(node.attrs.section)] === caption?.text &&
      node.content?.length === 1 && caption?.type === 'text' && !caption.marks?.length
  }
  const result: JSONContent[] = []
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.type === 'acceptance' && emptyLine(node)) continue
    if (defaultHeading(node)) {
      let end = i + 1
      while (end < nodes.length && emptyLine(nodes[end])) end++
      if (end === nodes.length || nodes[end].type === 'heading' && nodes[end].attrs?.section) {
        i = end - 1
        continue
      }
    }
    result.push(node)
  }
  return { ...document, content: result.length ? result : paragraphs('') }
}

export function mergeDocument(before: RequirementBody, draft: RequirementBody, latest: RequirementBody) {
  const original = blocks(schema.nodeFromJSON(requirementDocument(before, true)))
  const localDocument = schema.nodeFromJSON(requirementDocument(draft, true))
  const local = blocks(localDocument)
  const remote = blocks(schema.nodeFromJSON(requirementDocument(latest, true)))
  const changes = new Set(fields.filter(key => contentSignature(original[key]) !== contentSignature(local[key])))
  const content: JSONContent[] = []
  const inserted = new Set<Field>()
  let field: Field = 'background'
  localDocument.forEach(node => {
    field = sectionOf(node) ?? field
    if (changes.has(field)) content.push(node.toJSON())
    else if (!inserted.has(field)) content.push(...remote[field].map(block => block.toJSON()))
    inserted.add(field)
  })
  for (const key of fields) {
    if (!inserted.has(key) && !changes.has(key)) content.push(...remote[key].map(node => node.toJSON()))
  }
  return documentFields(schema.nodeFromJSON({ type: 'doc', attrs: localDocument.attrs, content: content.length ? content : paragraphs('') }))
}
