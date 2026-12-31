import '@fontsource-variable/geist'
import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { Sidebar } from '@/components/workspace/sidebar/sidebar'
import { appLocale, setAppLocale, t } from '@/lib/i18n'
import { makeReq, makeVersion } from './dashboard-fixture'

test.each(['en-US', 'zh-CN'] as const)('侧栏保留延期版本的原定日期，圆点和日期间距一致 (%s)', async locale => {
  await page.viewport(1280, 820)
  const versions = [
    makeVersion({ id: 1, name: 'v2.4.0 Usage Billing', releaseDate: '2027-01-08', pinned: true }),
    makeVersion({ id: 2, name: 'v3.0.0 Enterprise SSO', releaseDate: '2027-02-06', sortOrder: 1 }),
    makeVersion({ id: 3, name: 'v2.5.0 Webhooks & Subscriptions', releaseDate: '2027-01-22', sortOrder: 2 }),
    makeVersion({ id: 4, name: 'v2.3.2 Sync Reliability', releaseDate: '2026-12-20', health: 'off_track', sortOrder: 3 }),
    makeVersion({ id: 5, name: 'v3.1.0 Reports', releaseDate: '', sortOrder: 4 }),
    makeVersion({ id: 6, name: 'v3.2.0 Exports', releaseDate: '', health: 'off_track', pinned: true }),
  ]
  const requirements = versions.map(({ id, name }) => makeReq({ id, versionId: id, title: name, direction: 'Team ' + id }))
  const previous = appLocale
  setAppLocale(locale)
  try {
    const onVersion = vi.fn()
    await render(<SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={2} view="version"
        onDashboard={vi.fn()} onDirection={vi.fn()} onNewDirection={vi.fn()} onVersion={onVersion}
        onNewVersion={vi.fn()} onEditVersion={vi.fn()} onProjects={vi.fn()} onTeamSection={vi.fn()} />
    </SidebarProvider>)
    await document.fonts.ready
    const list = page.getByRole('listbox', { name: t('进行中') })
    const dots = versions.map(({ id }) => {
      const dot = list.getByLabelText(t('关联业务线：{0}', `Team ${id} (1)`)).element()
      return dot.getBoundingClientRect().right
    })
    expect(Math.max(...dots) - Math.min(...dots)).toBeLessThan(0.5)
    const gaps = ['01/08', '02/06', '01/22', '12/20'].map((text, index) => {
      const label = list.getByText(text, { exact: true }).element()
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
      const range = document.createRange()
      range.selectNodeContents(label)
      return range.getBoundingClientRect().left - dots[index]
    })
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.5)

    const undated = list.getByRole('option', { name: /Exports/ })
    await expect.element(undated).toHaveAccessibleName(/Delayed · No release date|延期 · 未定发布日期/)
    await expect.element(undated.getByText(locale === 'en-US' ? 'TBD' : '未排期', { exact: true })).toBeVisible()
    const delayed = list.getByText('12/20', { exact: true })
    await list.getByText('01/08').hover()
    await delayed.hover()
    await expect.element(page.getByRole('tooltip')).toHaveTextContent(t('延期 · 原定 {0}', '2026-12-20'))
    await delayed.click()
    expect(onVersion).toHaveBeenCalledWith(4)
  } finally {
    setAppLocale(previous)
  }
})
