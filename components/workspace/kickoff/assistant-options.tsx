'use client'
import { Ellipsis, FileInput, History, Maximize2, PanelTopOpen, SlidersHorizontal, Sparkles } from 'lucide-react'
import { Dropdown } from '@heroui/react/dropdown'
import { Button } from '@/components/ui/button'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import { label as l } from '@/lib/kickoff/draft'
import type { WizardState } from './use-wizard'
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
  const label = l('对话选项', 'Conversation options')
  const choices = [
    ...(dock && !dock.rail && dock.placement === 'floating'
      ? [{ name: l('移入正文', 'Move inline'), Icon: PanelTopOpen, run: dock.onMove }]
      : []),
    ...(dock && !dock.rail && expand ? [{ name: l('展开对话', 'Expand'), Icon: Maximize2, run: expand }] : []),
    ...(dock?.onImport && !w.d.confirmed && !w.d.clarified
      ? [{ name: l('导入文档', 'Import document'), Icon: FileInput, run: dock.onImport }]
      : []),
    ...(!w.d.request
      ? [
          { name: l('项目查证', 'Project evidence'), Icon: SlidersHorizontal, run: () => show('proof') },
          { name: l('Agent 设置', 'Agent settings'), Icon: Sparkles, run: () => show('settings') },
        ]
      : []),
    ...(w.drafts.length ? [{ name: l('继续其他草稿', 'Other drafts'), Icon: History, run: () => show('drafts') }] : []),
    ...(!w.issue && w.d.version && !w.d.request
      ? [{ name: l('另起草稿', 'New draft'), Icon: FileInput, run: reset }]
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
