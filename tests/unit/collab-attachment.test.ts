import { describe, expect, it, vi } from 'vitest'
import {
  acceptedFiles, acceptedTextFiles, attachmentLanguage, excerpt, maxTextSize, metadata, previewAttachment, readConsultText,
} from '@/lib/collab/attachment'
import { fileRpc, readFile, uploadFile } from '@/lib/collab/room-files'
import type { RoomMessage } from '@/lib/collab/room-model'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/cloud/scope', () => ({ ensureCurrent: vi.fn() }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc }) }))

describe('协作群文本附件', () => {
  it.each([
    ['md', 'Markdown'], ['markdown', 'Markdown'], ['mdx', 'MDX'], ['js', 'JavaScript'],
    ['ts', 'TypeScript'], ['tsx', 'TSX'], ['kt', 'Kotlin'], ['gradle', 'Gradle'], ['proto', 'Protocol Buffers'],
    ['vue', 'Vue'], ['yaml', 'YAML'], ['rs', 'Rust'], ['go', 'Go'],
  ])('识别 .%s 并在群聊和本机咨询中使用相同的语言名称', async (format, language) => {
    const file = new File(['测试'], 'notes.' + format.toUpperCase())
    expect(metadata(file).format).toBe(format)
    expect(acceptedFiles.split(',')).toContain('.' + format)
    expect(acceptedTextFiles.split(',')).toContain('.' + format)
    expect(attachmentLanguage(format)).toBe(language)
    expect(await readConsultText(file)).toEqual({ text: '测试', language })
  })

  it.each([
    ['run.js', 'throw new Error("执行了脚本")'],
    ['page.html', '<script>throw new Error("执行了脚本")</script>'],
    ['component.mdx', 'import Demo from "./demo"\n<Demo />'],
    ['readme.markdown', '# 标题\r\n\t正文\n'],
  ])('按 UTF-8 读取 %s 并保留原文', async (name, text) => {
    const file = new File(['\uFEFF', text], name, { type: 'application/octet-stream' })
    expect(await previewAttachment(file)).toEqual({ text })
  })

  it('拒绝空白、无效编码和伪装为文本的二进制数据', async () => {
    for (const bytes of [' \t\n', '\0x', 'PK\x03\x04', 'x\x1b']) {
      const file = new File([bytes], 'main.ts')
      await expect(previewAttachment(file)).rejects.toThrow()
      await expect(readConsultText(file)).rejects.toThrow()
    }
  })

  it('无效编码返回可翻译的 UTF-8 提示', async () => {
    const file = new File([new Uint8Array([0xff, 0xfe])], 'main.ts')
    await expect(previewAttachment(file)).rejects.toThrow('请使用 UTF-8 编码的文本文件')
    await expect(readConsultText(file)).rejects.toThrow('请使用 UTF-8 编码的文本文件')
  })

  it('允许读取旧版本已保存的含控制字符的文本，但限制新上传', async () => {
    const text = '第一部分\f第二部分'
    for (const format of ['txt', 'md', 'csv', 'tsv']) {
      const file = new File([text], 'old.' + format)
      await expect(previewAttachment(file)).rejects.toThrow()
      expect(await previewAttachment(file, 'stored')).toEqual({ text })
    }
    await expect(previewAttachment(new File(['a\0b'], 'old.md'), 'stored')).rejects.toThrow()
    await expect(previewAttachment(new File([text], 'new.js'), 'stored')).rejects.toThrow()
  })

  it('群聊限制预览字符数，本机咨询限制文件字节数', async () => {
    const file = new File(['a'.repeat(maxTextSize + 1)], 'code.py')
    await expect(previewAttachment(file)).rejects.toThrow()
    expect((await readConsultText(file)).text.length).toBe(maxTextSize + 1)
    const full = new File(['a'.repeat(1024 * 1024)], 'notes.log')
    expect((await readConsultText(full)).text.length).toBe(1024 * 1024)
    await expect(readConsultText(new File([full, 'a'], 'notes.log'))).rejects.toThrow()
  })

  it('本机咨询仅接受文本扩展名', async () => {
    for (const name of ['notes', 'notes.md.exe', 'notes.pdf', 'image.png', 'notes.docx']) {
      await expect(readConsultText(new File(['内容'], name))).rejects.toThrow()
    }
  })

  it('上传源码不改变文件名和节点授权选段的安全限制', () => {
    expect(() => metadata(new File(['内容'], '../main.ts'))).toThrow()
    expect(() => excerpt('const value = 1')).toThrow()
    expect(() => excerpt('password=example')).toThrow()
    expect(excerpt('  说明  ')).toBe('说明')
  })

  it('群聊保留源码的原始字节，并拒绝与文件名不匹配的格式', async () => {
    const file = new File(['\uFEFFexport const 标题 = "附件"\r\n'], 'Main.TS')
    const commit = vi.fn()
    await uploadFile('scope', 'room', file, true, 0, commit)
    const { id, attachment, content } = commit.mock.calls[0][1].data
    expect(attachment).toEqual({ name: file.name, format: 'ts', size: file.size })
    rpc.mockResolvedValue({ data: content })
    const message: RoomMessage = {
      id, attachment, kind: 'file', text: file.name, seq: 1, actorId: 1, createdAt: '', mentions: [], received: false,
    }
    const read = () => readFile('scope', 'room', message, true, 0, 1, 1)
    const restored = await read()
    expect(await restored.arrayBuffer()).toEqual(await file.arrayBuffer())
    message.attachment = { ...attachment, format: 'md' }
    await expect(read()).rejects.toThrow()
  })

  it.each([
    ['send', '[INVALID_FILE] 附件格式不支持或内容超出限制', '附件格式不支持或内容超出限制'],
    ['read', '[FILE_NOT_FOUND] 附件不存在', '附件不存在'],
    ['send', '[INVALID_FILE] 消息编号已使用', '[INVALID_FILE] 消息编号已使用'],
    ['read', '[ROOM_DENIED] 仅群成员可访问附件', '[ROOM_DENIED] 仅群成员可访问附件'],
  ] as const)('群附件 RPC %s 返回 %s 时保留对应错误信息', async (action, message, expected) => {
    rpc.mockResolvedValueOnce({ error: { message } })
    await expect(fileRpc(1, 1, 'room', action, { id: 'file' })).rejects.toThrow(new Error(expected))
  })
})
