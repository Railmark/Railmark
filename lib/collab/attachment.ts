import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'

export const maxFileSize = 2 * 1024 * 1024
export const maxTextSize = 100_000
export const maxExcerpt = 8_000
const languages = new Map<string, string>([
  ['md', 'Markdown'], ['markdown', 'Markdown'], ['mdx', 'MDX'],
  ['js', 'JavaScript'], ['mjs', 'JavaScript'], ['cjs', 'JavaScript'], ['jsx', 'JSX'],
  ['ts', 'TypeScript'], ['mts', 'TypeScript'], ['cts', 'TypeScript'], ['tsx', 'TSX'],
  ['vue', 'Vue'], ['svelte', 'Svelte'], ['html', 'HTML'], ['htm', 'HTML'],
  ['css', 'CSS'], ['scss', 'SCSS'], ['sass', 'Sass'], ['less', 'Less'],
  ['json', 'JSON'], ['jsonc', 'JSONC'], ['yaml', 'YAML'], ['yml', 'YAML'],
  ['toml', 'TOML'], ['xml', 'XML'], ['sql', 'SQL'], ['graphql', 'GraphQL'], ['gql', 'GraphQL'],
  ['ini', 'INI'], ['conf', 'Configuration'], ['properties', 'Properties'],
  ['gradle', 'Gradle'], ['proto', 'Protocol Buffers'],
  ['py', 'Python'], ['go', 'Go'], ['java', 'Java'], ['kt', 'Kotlin'], ['kts', 'Kotlin'],
  ['rs', 'Rust'], ['c', 'C'], ['h', 'C'], ['cpp', 'C++'], ['hpp', 'C++'], ['cs', 'C#'],
  ['swift', 'Swift'], ['rb', 'Ruby'], ['php', 'PHP'], ['sh', 'Shell'], ['bash', 'Bash'],
  ['zsh', 'Zsh'], ['ps1', 'PowerShell'], ['lua', 'Lua'], ['dart', 'Dart'], ['scala', 'Scala'],
  ['groovy', 'Groovy'], ['r', 'R'], ['pl', 'Perl'], ['ex', 'Elixir'], ['exs', 'Elixir'],
  ['erl', 'Erlang'], ['hs', 'Haskell'], ['zig', 'Zig'], ['fs', 'F#'], ['fsx', 'F#'],
  ['clj', 'Clojure'], ['sol', 'Solidity'], ['rst', 'reStructuredText'], ['tex', 'LaTeX'],
])

export function attachmentLanguage(format: string): string | undefined {
  return languages.get(format.toLowerCase())
}

export const imageFormats = ['png', 'jpg', 'jpeg', 'webp']
const officeFormats = ['docx', 'xlsx', 'pptx']
const textFormats = ['txt', 'csv', 'tsv', 'log', ...languages.keys()]
export const acceptedTextFiles = textFormats.map(value => '.' + value).join(',')
export const formats = [...imageFormats, 'pdf', ...officeFormats, ...textFormats]
export const acceptedFiles = formats.map(value => '.' + value).join(',')
export type Attachment = { name: string, size: number, format: string }
export type Preview = { text?: string, image?: Blob }

function invalid(): never {
  throw Error('附件格式不支持或内容超出限制')
}

function extension(name: string) {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function metadata(file: File): Attachment {
  const { name, size } = file
  const format = extension(name)
  if (!formats.includes(format) || name.length > 120 || name.includes('/') || name.includes('\\') ||
      /[\x00-\x1f\x7f]/.test(name) || !size || size > maxFileSize || detectMachineLeakReason(name))
    invalid()
  return { name, size, format }
}

export function excerpt(value: string) {
  const text = value.trim()
  if (!text || text.length > maxExcerpt || detectMachineLeakReason(text) || /\0|\x60\x60\x60|~~~|data:/i.test(text))
    throw Error('选段含敏感信息、源码或超出长度限制')
  return text
}

async function parsePDF(data: Uint8Array) {
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') invalid()
  const pdf = await import('pdfjs-dist')
  // Each preview owns a local worker. Supplying a port avoids PDF.js's
  // main-thread fallback and keeps simultaneous previews independent.
  const port = new Worker(new URL('./pdf-preview.worker.ts', import.meta.url), { type: 'module' })
  let worker: InstanceType<typeof pdf.PDFWorker> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  const failure = new Promise<never>((_, reject) => {
    const fail = () => reject(Error('无法处理附件'))
    port.onerror = fail
    port.onmessageerror = fail
    timeout = setTimeout(fail, 30_000)
  })
  try {
    worker = pdf.PDFWorker.create({ port })
    const task = pdf.getDocument({ worker, data, disableFontFace: true, isEvalSupported: false, useWasm: false,
      useWorkerFetch: false, stopAtErrors: true, maxImageSize: 4_000_000 })
    try {
      return await Promise.race([readPDF(task.promise), failure])
    } finally {
      await Promise.race([task.destroy(), failure])
    }
  } finally {
    clearTimeout(timeout)
    worker?.destroy()
    port.terminate()
  }
}

async function readPDF(document: Promise<import('pdfjs-dist').PDFDocumentProxy>) {
  const doc = await document
  if (doc.numPages > 50) invalid()
  let text = ''
  for (let pos = 1; pos <= doc.numPages; pos++) {
    const page = await doc.getPage(pos)
    const content = await page.getTextContent()
    for (const row of content.items) {
      if ('str' in row) text += row.str + (row.hasEOL ? '\n' : ' ')
      if (text.length > maxTextSize) invalid()
    }
    page.cleanup()
    text += '\n'
  }
  return text
}

function decodeText(data: Uint8Array, legacy = false) {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw Error('请使用 UTF-8 编码的文本文件')
  }
  // Text attachments may contain tabs and line breaks, but no binary control bytes.
  if (!legacy && /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) invalid()
  return text
}

export async function readConsultText(file: File) {
  const format = extension(file.name)
  if (file.size > 1024 * 1024 || !textFormats.includes(format)) invalid()
  const text = decodeText(new Uint8Array(await file.arrayBuffer()))
  if (!text.trim()) invalid()
  return { text, language: attachmentLanguage(format) }
}

export async function previewAttachment(file: File, source: 'upload' | 'stored' = 'upload'): Promise<Preview> {
  const { format } = metadata(file)
  if (imageFormats.includes(format)) {
    const bitmap = await createImageBitmap(file)
    try {
      if (bitmap.width * bitmap.height > 16_000_000) invalid()
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      if (!context) invalid()
      context.drawImage(bitmap, 0, 0)
      const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!image || image.size > maxFileSize) invalid()
      return { image }
    } finally { bitmap.close() }
  }
  const data = new Uint8Array(await file.arrayBuffer())
  // Older rooms allowed non-NUL control characters in these four formats.
  const legacy = source === 'stored' && ['txt', 'md', 'csv', 'tsv'].includes(format)
  const text = format === 'pdf' ? await parsePDF(data)
    : officeFormats.includes(format) ? await (await import('./office-preview')).officeText(data, format)
      : decodeText(data, legacy)
  if (text.length > maxTextSize || !text.trim() || text.includes('\0')) invalid()
  return { text }
}
