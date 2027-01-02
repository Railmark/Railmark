import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ThemeSync } from '@/components/ui/theme-sync'
import { AppearanceSettingsPanel } from '@/components/workspace/shell/appearance-settings-panel'
import { ACCENTS, ACCENT_KEY, APP_ICON_KEY, CUSTOM_ACCENT_KEY } from '@/lib/appearance-catalog'
import { applyThemeToDocument, readThemePreference } from '@/lib/themes'

const root = document.documentElement
const radio = (name: string) => page.getByRole('radio', { name, exact: true })
const color = () => getComputedStyle(document.getElementById('sample')!).backgroundColor
const choose = async (name: string) => {
  const choice = radio(name).element()
  await page.elementLocator(choice.closest('label')!).click()
  await expect.element(radio(name)).toBeChecked()
}

function Settings() {
  return <ThemeSync>
    <span id="sample" style={{ background: 'var(--accent)' }} />
    <AppearanceSettingsPanel onError={vi.fn()} />
  </ThemeSync>
}

afterEach(() => {
  window.localStorage.clear()
  delete root.dataset.accent
  delete root.dataset.appIcon
  root.style.removeProperty('--custom-accent')
  applyThemeToDocument(readThemePreference())
})

test('dark, light, and appearance-following app icons switch live and survive remount', async () => {
  await page.viewport(1120, 960)
  const app = await render(<Settings />)
  await expect.element(radio('暗色图标')).toBeChecked()
  expect(root.dataset.appIcon).toBe('dark')
  expect(document.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe('/icon-dark.svg')

  const iconPills = ['暗色图标', '亮色图标', '跟随外观'].map(name => radio(name).element().closest('label')!)
  const thumbWidths: number[] = []
  for (const pill of iconPills) {
    const pillRect = pill.getBoundingClientRect()
    const thumb = pill.querySelector('[aria-hidden="true"]')!
    const thumbRect = thumb.getBoundingClientRect()
    expect(thumbRect.width).toBeLessThanOrEqual(20)
    expect(thumbRect.height).toBeLessThanOrEqual(20)
    thumbWidths.push(thumbRect.width)
    for (const svg of pill.querySelectorAll('svg')) {
      const rect = svg.getBoundingClientRect()
      expect(rect.width).toBeLessThanOrEqual(20)
      expect(rect.height).toBeLessThanOrEqual(20)
      expect(rect.left).toBeGreaterThanOrEqual(pillRect.left - 1)
      expect(rect.right).toBeLessThanOrEqual(pillRect.right + 1)
    }
  }
  expect(Math.abs(thumbWidths[2]! - thumbWidths[0]!)).toBeLessThanOrEqual(1)
  expect(iconPills[0].getBoundingClientRect().right).toBeLessThanOrEqual(iconPills[1].getBoundingClientRect().left + 0.5)
  expect(iconPills[1].getBoundingClientRect().right).toBeLessThanOrEqual(iconPills[2].getBoundingClientRect().left + 0.5)

  await choose('亮色图标')
  expect(root.dataset.appIcon).toBe('light')
  expect(window.localStorage.getItem(APP_ICON_KEY)).toBe('light')
  expect(document.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe('/icon-light.svg')

  await app.unmount()
  await render(<Settings />)
  await expect.element(radio('亮色图标')).toBeChecked()
  expect(root.dataset.appIcon).toBe('light')

  await choose('跟随外观')
  await page.getByRole('radio', { name: '雾白亮色', exact: true }).click()
  expect(root.dataset.appIcon).toBe('light')
  await page.getByRole('radio', { name: '雾黑暗色', exact: true }).click()
  expect(root.dataset.appIcon).toBe('dark')
})

test('all independent accents work in both polarities and survive remount without sidebar layout toggles', async () => {
  await page.viewport(1120, 960)
  const app = await render(<Settings />)
  expect(page.getByText('侧栏布局').elements().length).toBe(0)
  expect(page.getByText('页面布局').elements().length).toBe(0)
  expect(page.getByText('页面视图母版').elements().length).toBe(0)
  await expect.element(radio('主题默认')).toBeChecked()
  const palettes = new Set<string>()
  for (const base of ['雾白亮色', '雾黑暗色']) {
    await page.getByRole('radio', { name: base }).click()
    for (const accent of ACCENTS) {
      await choose(accent.label)
      expect(window.localStorage.getItem(ACCENT_KEY)).toBe(accent.id)
      expect(root.dataset.accent).toBe(accent.id)
      palettes.add(color())
    }
  }
  expect(palettes.size).toBe(ACCENTS.length * 2)
  await app.unmount()
  await render(<Settings />)
  await expect.element(radio(ACCENTS[ACCENTS.length - 1]!.label)).toBeChecked()
  await choose('主题默认')
  expect(root.dataset.accent).toBeUndefined()
}, 30000)

test('自定义主色在纸白、墨黑缩略图中分别适配，错误输入保留原值，切换后可找回', async () => {
  await page.viewport(390, 844)
  const app = await render(<Settings />)
  const preview = (name: string) => getComputedStyle(radio(name).element().querySelector('[aria-hidden=true]')!).color
  await choose('自定义')
  const field = page.getByRole('textbox', { name: '主色 HEX' })
  await field.fill('fa9200')
  expect(localStorage.getItem(CUSTOM_ACCENT_KEY)).toBe('#FA9200')
  await radio('纸白亮色').click()
  expect(root.dataset.palette).toBe('paper-light')
  expect(preview('纸白亮色')).toBe(color())
  const light = color()
  await radio('墨黑暗色').click()
  expect(root.dataset.palette).toBe('ink-dark')
  expect(preview('墨黑暗色')).toBe(color())
  expect(color()).not.toBe(light)
  await field.fill('#XYZ')
  await field.element().blur()
  await expect.element(field).toHaveAttribute('aria-invalid', 'true')
  expect(localStorage.getItem(CUSTOM_ACCENT_KEY)).toBe('#FA9200')
  await choose('松石')
  expect(root.style.getPropertyValue('--custom-accent')).toBe('')
  await choose('自定义')
  await app.unmount()
  await render(<Settings />)
  await expect.element(field).toHaveValue('#FA9200')
  expect(root.dataset.accent).toBe('custom')
  expect(document.body.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})

test('invalid old preferences fall back without modifying the original theme pair', async () => {
  localStorage.setItem(ACCENT_KEY, 'unknown')
  localStorage.setItem('railmark.theme-collection.v1', '{"lightThemeId":"mist-light","darkThemeId":"mist-dark"}')
  await page.viewport(390, 844)
  await render(<Settings />)
  await expect.element(radio('主题默认')).toBeChecked()
  await choose('青柠')
  expect(readThemePreference()).toEqual({ mode: 'system', lightThemeId: 'mist-light', darkThemeId: 'mist-dark' })
  expect(document.body.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})
