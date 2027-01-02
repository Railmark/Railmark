'use client'
import { Ellipsis, FileInput, History, Maximize2, PanelTopOpen, SlidersHorizontal, Sparkles } from 'lucide-react'
import { Dropdown } from '@heroui/react/dropdown'
import { Button } from '@/components/ui/button'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import type { WizardState } from './use-wizard'
import { t } from '@/lib/i18n'
export type DockOptions = {
  target: HTMLElement | null
  placement: 'inline' | 'floating'
  rail?: boolean
  onMove: () => void
  onProperties?: () => void
  onCollapse: () => void
  onImport?: () => void
}

export type Page = 'chat' | 'history' | 'settings' | 'drafts' | 'proof'
export function Options({
  w,
  dock,
  show,
  expand,
  reset,
}: {
  w: WizardState
  dock?: DockOptions
  show: (page: Page) => void
  expand?: () => void
  reset: () => void
}) {
  const label = t('对话选项')
  const choices = [
    ...(dock && !dock.rail && dock.placement === 'floating'
      ? [{ name: t('移入正文'), Icon: PanelTopOpen, run: dock.onMove }]
      : []),
    ...(dock && !dock.rail && expand ? [{ name: t('展开对话'), Icon: Maximize2, run: expand }] : []),
    ...(dock?.onImport && !w.d.confirmed && !w.d.clarified
      ? [{ name: t('导入文档'), Icon: FileInput, run: dock.onImport }]
      : []),
    ...(!w.d.request
      ? [
          { name: t('项目查证'), Icon: SlidersHorizontal, run: () => show('proof') },
          { name: t('Agent 设置'), Icon: Sparkles, run: () => show('settings') },
        ]
      : []),
    ...(w.drafts.length ? [{ name: t('继续其他草稿'), Icon: History, run: () => show('drafts') }] : []),
    ...(!w.issue && w.d.version && !w.d.request
      ? [{ name: t('另起草稿'), Icon: FileInput, run: reset }]
      : []),
  ]
  if (!choices.length) return null
  return (
    <Dropdown>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={label} disabled={w.busy}>
        <Ellipsis />
      </Button>
      <Dropdown.Popover placement="bottom end" className="z-50">
        <Dropdown.Menu aria-label={label} render={renderScrollViewport} onAction={(key) => choices[Number(key)]?.run()}>
          {choices.map(({ name, Icon }, index) => (
            <Dropdown.Item key={index} id={String(index)} textValue={name}>
              <Icon size={15} aria-hidden />
              {name}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
