import { Node, type Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { t } from './i18n'

const types = {
  'image/png': { ext: 'png', signature: '\x89PNG\r\n\x1a\n' },
  'image/jpeg': { ext: 'jpg', signature: '\xff\xd8\xff' },
  'image/webp': { ext: 'webp', signature: 'RIFF' },
  'application/pdf': { ext: 'pdf', signature: '%PDF-' },
  'text/plain': { ext: 'txt', signature: '' },
}
const fileLimit = 512 * 1024
const totalLimit = 2 * fileLimit
type Asset = { name: string, url: string }

export function attachmentBytes(url: string): number {
  if (typeof url !== 'string' || url.length > Math.ceil(fileLimit / 3) * 4 + 40) return 0
  const match = /^data:([\w/]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!match || !Object.hasOwn(types, match[1]) || match[2].length % 4 !== 0) return 0
  const mime = match[1] as keyof typeof types
  const first = atob(match[2].slice(0, 16))
  if (!first.startsWith(types[mime].signature) || (mime === 'image/webp' && first.slice(8) !== 'WEBP')) return 0
  const bytes = match[2].length / 4 * 3 - (match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0)
  return bytes <= fileLimit ? bytes : 0
}

export function totalAttachments(doc: ProseMirrorNode) {
  let total = 0
  doc.descendants(node => {
    if (node.type.name !== 'attachment') return
    const size = attachmentBytes(node.attrs.url)
    if (!size || typeof node.attrs.name !== 'string') total = Infinity
    else total += size
  })
  return total
}

function safeName(name: string, mime: string) {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_ -]/gu, '_').slice(0, 100)
  return (base || 'attachment') + '.' + types[mime as keyof typeof types].ext
}

export const attachment = Node.create({
  name: 'attachment',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({ name: { default: '' }, url: { default: '' } }),
  renderHTML({ node }) {
    const { url, name } = node.attrs as Asset
    if (!attachmentBytes(url) || typeof name !== 'string') return ['span', {}, t('附件不可用')]
    const mime = url.slice(5, url.indexOf(';'))
    const title = safeName(name, mime)
    return ['div', { 'data-attachment': '' },
      ...(mime.startsWith('image/') ? [['img', { src: url, alt: title }]] as const : []),
      ['a', { href: url, download: title, 'data-download': 'true' }, t('下载 {0}', title)]]
  },
})

export function validAttachments(doc: ProseMirrorNode) {
  return totalAttachments(doc) <= totalLimit
}

export async function insertAttachment(editor: Editor, file: File, onError: (error: string) => void) {
  const current = editor.state.doc
  if (!Object.hasOwn(types, file.type)) return onError(t('请选择 PNG、JPEG、WebP、PDF 或 TXT 文件。'))
  if (!file.size || file.size > fileLimit) return onError(t('附件不能为空，单个文件最大 512 KB。'))
  if (totalAttachments(current) + file.size > totalLimit) return onError(t('每份需求的附件总计最多 1 MB。'))
  const reader = new FileReader()
  reader.onerror = () => onError(t('读取附件失败，请重试。'))
  reader.onload = () => {
    if (editor.isDestroyed) return
    const url = String(reader.result)
    if (!attachmentBytes(url)) return onError(t('附件格式与内容不匹配。'))
    if (!editor.isEditable || current !== editor.state.doc) return onError(t('正文已更新，请重新插入附件。'))
    onError('')
    editor.chain().focus().insertContent({ type: 'attachment', attrs: { url, name: safeName(file.name, file.type) } })
      .scrollIntoView().run()
  }
  reader.readAsDataURL(file)
}

export function chooseFile(editor: Editor, image: boolean, onError: (error: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = Object.keys(types).filter(key => !image || key.startsWith('image/')).join(',')
  input.onchange = () => {
    if (input.files?.[0] && !editor.isDestroyed) void insertAttachment(editor, input.files[0], onError)
  }
  input.click()
}
