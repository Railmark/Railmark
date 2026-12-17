import { build } from 'vite'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwind from '@tailwindcss/postcss'
import { fileURLToPath } from 'node:url'
const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(here, '../../..')

const bundle = await build({
  root,
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  css: { postcss: { plugins: [tailwind({ base: root })] } },
  build: {
    write: false,
    minify: true,
    cssMinify: true,
    cssCodeSplit: false,
    lib: { entry: resolve(here, 'preview.tsx'), formats: ['iife'], name: 'DiscussionPreview' },
  },
})
const files = (Array.isArray(bundle) ? bundle[0] : bundle).output
const code = files.find((f) => f.type === 'chunk').code
const css = files.find((f) => f.fileName.endsWith('.css')).source
const page = `<!DOCTYPE html><html lang="zh-CN" data-theme="light">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Railmark · 需求讨论与产品确认 · 本地交互稿</title><style>${css}</style></head>
<body><div id="root"></div><script>${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`
writeFileSync(resolve(here, 'index.html'), page)
console.log('Offline preview', page.length, 'bytes')
