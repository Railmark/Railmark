'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Dropdown } from '@heroui/react/dropdown'
import { VERSION_HEALTHS } from '@/lib/constants'
import type { Version } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { useAsyncAction } from '../shared/use-async-action'

const healthColors: Record<string, 'success' | 'warning' | 'danger'> = {
  on_track: 'success',
  at_risk: 'warning',
  off_track: 'danger',
}

export function VersionHealthPicker({ version }: { version: Version }) {
  const updateHealth = useWorkspace(state => state.updateVersionHealth)
  const { busy, error, run } = useAsyncAction()
  const current = version.health || 'on_track'
  const label = VERSION_HEALTHS.find(item => item.id === current)?.label ?? t('正常')
  const color = healthColors[current] ?? 'success'

  function save(next: string): void {
    if (next === current) return
    void run(() => updateHealth(version.id, next, version.revision))
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <Dropdown>
        <Button type="button" variant="ghost" size="xs" disabled={busy} isPending={busy} aria-label={t('版本健康度：{0}', label)}
          className="h-auto px-0 py-0">
          <Chip size="sm" variant="soft" color={color}>
            <Chip.Label>{label}</Chip.Label>
          </Chip>
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu render={renderScrollViewport} aria-label={t('版本健康度')} selectionMode="single" selectedKeys={[current]}
            onAction={key => save(String(key))}>
            {VERSION_HEALTHS.map(item => (
              <Dropdown.Item id={item.id} key={item.id} textValue={item.label}>
                <Chip size="sm" variant="soft" color={healthColors[item.id]}>
                  <Chip.Label>{item.label}</Chip.Label>
                </Chip>
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  )
}
