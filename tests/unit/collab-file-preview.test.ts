import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { RoomFileText } from '@/components/workspace/collab/room-file-text'
import { ComposerFileTray, UploadFile, composerFileEvents } from '@/components/workspace/collab/composer-files'
import type { ComposerFiles } from '@/components/workspace/collab/use-composer-files'
import { attachmentLanguage } from '@/lib/collab/attachment'
import { setAppLocale } from '@/lib/i18n'
import { readableError } from '@/lib/utils'

function composerFiles(): ComposerFiles {
  return {
    allowed: true, busy: false, ready: false, items: [], error: '',
    add: vi.fn(), remove: vi.fn(), send: async () => true,
  }
}

function render(format: string, text: string) {
  return renderToStaticMarkup(createElement(RoomFileText, { language: attachmentLanguage(format), text }))
}

afterEach(() => setAppLocale('zh-CN'))

it.each(['md', 'markdown'])('renders %s as GFM without external resources or active HTML', format => {
  const html = render(format, [
    '# 方案',
    '| 任务 | 状态 |', '| --- | --- |', '| 测试 | 通过 |',
    '', '```ts', 'const value = 1', '```', '',
    '![截图](https://example.com/test.png) [文档](https://example.com/) [脚本](javascript:alert)',
    '<script>alert(1)</script>', '<iframe src="https://example.com/"></iframe>',
  ].join('\n'))
  expect(html).toContain('<h1>方案</h1>')
  expect(html).toContain('<table>')
  expect(html).toContain('<pre><code class="language-ts">')
  expect(html).toContain('截图')
  expect(html).toContain('文档')
  expect(html).not.toMatch(/<(?:a\b|img|script|iframe|link)|(?:href|src)=|example\.com|javascript:/)
  expect(html).toContain('查看原文')
})

it.each(['mdx', 'html', 'tsx', 'py', 'txt'])('keeps %s literal and preserves whitespace', format => {
  const html = render(format, '# Heading\n\t  <script>run()</script>')
  expect(html).toContain('# Heading\n\t  &lt;script&gt;run()&lt;/script&gt;')
  expect(html).not.toMatch(/<h1>|<script>|查看原文/)
  if (format !== 'txt') expect(html).toContain(attachmentLanguage(format))
})

it('localizes upload, source toggle and selection errors', () => {
  const error = Error('选段含敏感信息、源码或超出长度限制')
  const upload = createElement(UploadFile, { files: composerFiles() })
  expect(renderToStaticMarkup(upload)).toContain('aria-label="上传附件"')
  expect(renderToStaticMarkup(upload)).toContain('multiple=""')
  expect(readableError(error)).toBe(error.message)
  setAppLocale('en-US')
  expect(renderToStaticMarkup(upload)).toContain('aria-label="Upload attachment"')
  expect(render('md', '# Title')).toContain('View source')
  expect(readableError(error)).toBe('Selection contains sensitive data, code or exceeds the length limit')
})

it('offers preview and removal for pending files without sending them', () => {
  const files = composerFiles()
  files.items.push({ id: '1', file: new File(['# Title'], 'plan.md'), preview: { text: '# Title' } })
  const html = renderToStaticMarkup(createElement(ComposerFileTray, { files }))
  expect(html).toContain('aria-label="预览附件 plan.md"')
  expect(html).toContain('aria-label="移除附件 plan.md"')
  expect(html).toContain('待发送')
  expect(html).toContain('发到群聊')
  expect(html).toContain('群成员可下载原文件。不会自动交给 Bot 读取。')
  expect(html).not.toContain('授权本节点')
  const allowed = renderToStaticMarkup(createElement(ComposerFileTray, { files, canAuthorize: true }))
  expect(allowed).toContain('发送后可在附件预览中授权本节点读取选段')
  expect(allowed).not.toContain('授权本节点读取图片说明')
  files.items.push({ id: '2', file: new File(['image'], 'notes.jpg'), preview: { image: new Blob(['data']) } })
  const mixed = renderToStaticMarkup(createElement(ComposerFileTray, { files, canAuthorize: true }))
  expect(mixed).toContain('图片会转换为 PNG')
  expect(mixed).toContain('发送后可在附件预览中授权本节点读取图片说明')
  expect(mixed).not.toContain('群成员可下载原文件')
})

it('keeps text paste native and collects clipboard images and dropped files once', () => {
  const files = composerFiles()
  const events = composerFileEvents(files)
  const preventDefault = vi.fn()
  events.onPaste({ clipboardData: { files: [], items: [], types: ['text/plain'] }, preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()
  expect(files.add).not.toHaveBeenCalled()
  const image = new File(['image'], 'image.png')
  events.onPaste({
    clipboardData: { files: [], items: [{ kind: 'file', getAsFile: () => image }], types: ['Files'] },
    preventDefault,
  })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(files.add).toHaveBeenCalledWith([image])
  const dropped = [image, new File(['# Title'], 'plan.md')]
  events.onDrop({ dataTransfer: { files: dropped, items: [], types: ['Files'] }, preventDefault })
  expect(preventDefault).toHaveBeenCalledTimes(2)
  expect(files.add).toHaveBeenCalledTimes(2)
  expect(files.add).toHaveBeenLastCalledWith(dropped)
})
