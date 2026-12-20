import { afterEach, expect, it, vi } from 'vitest'
import { resolveLocale } from '../../lib/i18n'
import english from '../../lib/i18n/en.json'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('matches the first supported preference and prioritizes the desktop over the webview', () => {
  expect(resolveLocale(['zh-Hans-CN'])).toBe('zh-CN')
  expect(resolveLocale(['en-GB'], 'zh-Hant')).toBe('zh-CN')
  expect(resolveLocale(['zh-TW'], 'en')).toBe('en-US')
  expect(resolveLocale(['ja', 'ZH_hk', 'en'])).toBe('zh-CN')
  expect(resolveLocale(['de', 'en-AU', 'zh'])).toBe('en-US')
  expect(resolveLocale(['ko'])).toBe('en-US')
  expect(resolveLocale([])).toBe('en-US')
})

it('keeps all substitutions available in the English catalog', () => {
  const slots = (value: string) => (value.match(/\{\d+\}/g) ?? []).sort()
  for (const [key, value] of Object.entries(english)) {
    expect(slots(value), key).toEqual(slots(key))
  }
})

it('localizes built-in labels without rewriting user data or business line keys', async () => {
  vi.stubGlobal('window', { mygo: { locale: 'en' } })
  vi.stubGlobal('navigator', { languages: ['zh-CN'] })
  const { t, appLocale } = await import('../../lib/i18n')
  const { requirementDirectionLabel, requirementStateLabel } = await import('../../lib/constants')
  const { displayError } = await import('../../lib/i18n')
  expect(displayError('任务目录不可用')).toBe('Task folder unavailable')
  expect(displayError('diagnostic: 任务目录不可用')).toBe('diagnostic: 任务目录不可用')
  expect(appLocale).toBe('en-US')
  expect(t('{0} 个项目', 1)).toBe('1 project')
  expect(t('{0} 个项目', 2)).toBe('2 projects')
  expect(t('返回 {0}', '支付 {0} $&')).toBe('Back to 支付 {0} $&')
  expect(requirementStateLabel('in_progress')).toBe('In progress')
  expect(requirementDirectionLabel('frontend')).toBe('前端')
  expect(requirementDirectionLabel('已发布')).toBe('已发布')
})
