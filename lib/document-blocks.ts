import { Extension, Node, type JSONContent } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import { Plugin } from '@tiptap/pm/state'
import { attachment } from './document-attachments'
import { t } from './i18n'

export const callouts = {
  NOTE: () => t('说明'),
  IMPORTANT: () => t('重要'),
  TIP: () => t('建议'),
  WARNING: () => t('警告'),
  CAUTION: () => t('风险'),
}

type Callout = keyof typeof callouts

function calloutKind(value: string): Callout {
  return Object.hasOwn(callouts, value) ? value as Callout : 'NOTE'
}

// Convert an explicit Markdown alert on paste. Leave ordinary quotes and plain text untouched.
export function pastedCallout(value: string): JSONContent | undefined {
  const [first, ...lines] = value.trim().split(/\r?\n/)
  const kind = /^>\s*\[!(\w+)\]\s*$/.exec(first)?.[1]?.toUpperCase()
  if (!kind || !Object.hasOwn(callouts, kind) || lines.some(line => !line.startsWith('>'))) return
  const content = lines.flatMap((line, index) => {
    const text = line.replace(/^> ?/, '')
    return [...(index ? [{ type: 'hardBreak' }] : []), ...(text ? [{ type: 'text', text }] : [])]
  })
  return { type: 'callout', attrs: { kind }, content }
}

const callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes() {
    return { kind: { default: 'NOTE', parseHTML: el => calloutKind(el.dataset.notice || '') } }
  },
  parseHTML: () => [{ tag: 'div[data-notice]' }],
  renderHTML({ node }) {
    const kind = calloutKind(node.attrs.kind)
    return ['div', { 'data-notice': kind, 'data-label': callouts[kind]() }, 0]
  },
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.isActive('callout') && this.editor.chain().splitBlock().setParagraph().run() }
  },
  addProseMirrorPlugins() {
    return [new Plugin({ props: { handlePaste: (_, event) => {
      if (!this.editor.isEditable || this.editor.isActive('codeBlock')) return false
      const node = pastedCallout(event.clipboardData?.getData('text/plain') || '')
      return node ? this.editor.commands.insertContent(node) : false
    } } })]
  },
})

const acceptance = Node.create({
  name: 'acceptance',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return { done: { default: false, keepOnSplit: false, parseHTML: el => el.dataset.checked === 'true' } }
  },
  parseHTML: () => [{ tag: 'div[data-checked]' }],
  renderHTML: ({ node }) => ['div', { 'data-checked': String(node.attrs.done === true) }, 0],
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        if (!this.editor.isActive('acceptance')) return false
        return this.editor.state.selection.$from.parent.content.size
          ? this.editor.chain().splitBlock().setNode('acceptance', { done: false }).run()
          : this.editor.commands.setParagraph()
      },
      Backspace: () => this.editor.isActive('acceptance') && this.editor.state.selection.empty
        && !this.editor.state.selection.$from.parentOffset && this.editor.commands.setParagraph(),
    }
  },
  addNodeView() {
    return ({ editor, node, getPos }) => {
      const dom = document.createElement('div')
      const input = document.createElement('input')
      const contentDOM = document.createElement('span')
      dom.append(input, contentDOM)
      input.type = 'checkbox'
      input.contentEditable = 'false'
      input.disabled = !editor.isEditable
      input.setAttribute('aria-label', t('验收项'))
      const sync = (done: boolean) => {
        input.checked = done
        dom.dataset.checked = String(done)
      }
      sync(node.attrs.done === true)
      input.onmousedown = event => event.preventDefault()
      input.onchange = () => {
        const pos = getPos()
        if (pos == null || !editor.isEditable) return sync(!input.checked)
        editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'done', input.checked))
      }
      return {
        dom, contentDOM,
        stopEvent: event => event.target === input,
        update: next => {
          if (next.type !== node.type) return false
          sync(next.attrs.done === true)
          return true
        },
      }
    }
  },
})

const reference = Node.create({
  name: 'reference',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      kind: { default: 'human', parseHTML: el => el.dataset.reference },
      commentId: { default: null, rendered: false },
      id: { default: 0, parseHTML: el => Number(el.dataset.id) },
      label: { default: '', parseHTML: el => el.dataset.label },
    }
  },
  parseHTML: () => [{ tag: 'span[data-reference][data-id][data-label]' }],
  renderHTML: ({ node }) => ['span', {
    'data-reference': String(node.attrs.kind), 'data-id': String(node.attrs.id), 'data-label': String(node.attrs.label),
  }, '@' + node.attrs.label],
  renderText: ({ node }) => '@' + node.attrs.label,
})

// Assign identifiers only after an edit. Opening a legacy document is side-effect free.
// A split or a copied block can inherit an ID, so retain its first occurrence only.
const blockIds = Extension.create({
  name: 'documentBlockIds',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'blockquote', 'listItem', 'acceptance', 'callout', 'codeBlock',
        'table', 'tableCell', 'tableHeader', 'horizontalRule', 'attachment', 'orderedList', 'bulletList', 'tableRow'],
      attributes: { blockId: { default: null, keepOnSplit: false, rendered: false } },
    }]
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _, state) {
        if (!transactions.some(tr => tr.docChanged)) return
        const seen = new Set<string>()
        const tr = state.tr
        state.doc.descendants((node, pos) => {
          if (!node.isBlock || !Object.hasOwn(node.attrs, 'blockId')) return
          const id = node.attrs.blockId
          if (typeof id === 'string' && id && !seen.has(id)) seen.add(id)
          else tr.setNodeAttribute(pos, 'blockId', crypto.getRandomValues(new Uint32Array(4)).join('-'))
        })
        if (tr.docChanged) return tr.setMeta('addToHistory', false)
      },
    })]
  },
})

export const documentBlocks = [blockIds, attachment, callout, acceptance, reference, TableKit.configure({ table: { renderWrapper: true } })]
