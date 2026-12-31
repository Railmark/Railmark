import { it, expect, vi } from 'vitest'
import { controllerInput, applyAnswer, confirmDraft, draftFor } from '@/lib/kickoff/draft'
import { readDraft, saveDraft } from '@/lib/kickoff/storage'

it('retains one issue and the original question across partial import, resume and an answer', async () => {
  const map = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
  })
  try {
    const draft = draftFor('支持批量导入')
    const first = await saveDraft(
      'a',
      applyAnswer(draft, '', { question: '部分导入失败怎么办？', assumption: '可能全部重试', acceptance: '导入成功行' }),
    )
    expect(() => confirmDraft(first)).toThrow()
    expect(readDraft('b', first.id)).toBeUndefined()
    const restored = readDraft('a', first.id)!
    const answered = await saveDraft(
      'a',
      applyAnswer(restored, '仅重试失败行', { acceptance: '部分失败时仅重试失败行', question: '部分导入失败怎么办？' }),
    )
    expect(answered.original).toBe('支持批量导入')
    expect(answered.version).toBe(2)
    expect(answered.question).toBe('')
    expect(confirmDraft(answered).confirmed).toBe(true)
    expect(controllerInput(answered, 'people', '')).toContain('仅重试失败行')
    await expect(saveDraft('a', first)).rejects.toThrow()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('does not send repository content, local paths or credentials to the model', () => {
  const draft = {
    ...draftFor('修复问题'),
    evidence: { files: ['secret.ts'], snippet: 'private source', path: '/Users/test/app' },
  }
  expect(controllerInput(draft, 'clarify', '')).not.toMatch(/secret.ts|private source|Users/)
  expect(() => controllerInput(draft, 'clarify', 'password=secret')).toThrow()
  expect(() => controllerInput(draft, 'clarify', '/Users/qa/repo')).toThrow()
})

it('does not authorize a write for links rejected by the native source validator', async () => {
  const { validSource } = await import('@/lib/kickoff/requirement')
  for (const url of [
    'abc', 'https:///example.org', 'https://example.org/%', 'https://a@example.org', 'https://example.org/%E',
    'https://example.org/?a=1#%', 'https://%65xample.org',
  ]) {
    expect(validSource(url), url).toBe(false)
  }
  expect(validSource('https://example.org/a%20b')).toBe(true)
  expect(validSource('')).toBe(true)
})
