import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ThemeSync } from '@/components/ui/theme-sync'
import { AppearanceSettingsPanel } from '@/components/workspace/shell/appearance-settings-panel'
import { ACCENTS, ACCENT_KEY, APP_ICON_KEY, CUSTOM_ACCENT_KEY, LAYOUT_KEY, SIDEBAR_LAYOUTS } from '@/lib/appearance-catalog'
import { useSidebarLayout } from '@/lib/appearance-options'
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
  const layout = useSidebarLayout()
  return <ThemeSync>
    <span id="sample" data-layout={layout} style={{ background: 'var(--accent)' }} />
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

test('three sidebar layouts and all independent accents work in both polarities and survive remount', async () => {
  await page.viewport(1120, 960)
  const app = await render(<Settings />)
  await expect.element(radio('主题默认')).toBeChecked()
  const palettes = new Set<string>()
  for (const base of ['雾白亮色', '雾黑暗色']) {
    await page.getByRole('radio', { name: base }).click()
    for (const accent of ACCENTS) {
      const previousLayout = window.localStorage.getItem(LAYOUT_KEY)
      await choose(accent.label)
      expect(window.localStorage.getItem(LAYOUT_KEY)).toBe(previousLayout)
      expect(root.dataset.accent).toBe(accent.id)
      const expected = color()
      palettes.add(expected)
      for (const layout of SIDEBAR_LAYOUTS) {
        await choose(layout.label)
        expect(document.getElementById('sample')?.dataset.layout).toBe(layout.id)
        expect(window.localStorage.getItem(ACCENT_KEY)).toBe(accent.id)
        expect(color()).toBe(expected)
      }
    }
  }
  expect(palettes.size).toBe(ACCENTS.length * 2)
  await choose('进度速览')
  await app.unmount()
  await render(<Settings />)
  await expect.element(radio('进度速览')).toBeChecked()
  await expect.element(radio('松石')).toBeChecked()
  await choose('主题默认')
  expect(root.dataset.accent).toBeUndefined()
  expect(window.localStorage.getItem(LAYOUT_KEY)).toBe('accord')
})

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
  localStorage.setItem(LAYOUT_KEY, 'obsolete')
  localStorage.setItem('railmark.theme-collection.v1', '{"lightThemeId":"mist-light","darkThemeId":"mist-dark"}')
  await page.viewport(390, 844)
  await render(<Settings />)
  await expect.element(radio('项目层级')).toBeChecked()
  await expect.element(radio('主题默认')).toBeChecked()
  await choose('青柠')
  await choose('研发动态')
  expect(readThemePreference()).toEqual({ mode: 'system', lightThemeId: 'mist-light', darkThemeId: 'mist-dark' })
  expect(document.body.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})
