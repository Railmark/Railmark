import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { CircleAlert, CircleCheck, CircleDashed, CircleX } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Spinner } from '../ui/spinner'

export type EgoState = 'detecting' | 'ready' | 'missing' | 'error' | 'unknown'

const treatments: Record<Exclude<EgoState, 'detecting'>, { Icon: LucideIcon, color: 'success' | 'warning' | 'danger' | 'default', label: string }> = {
  ready: { Icon: CircleCheck, color: 'success', get label() { return t('已就绪') } },
  missing: { Icon: CircleAlert, color: 'warning', get label() { return t('未安装') } },
  error: { Icon: CircleX, color: 'danger', get label() { return t('检测失败') } },
  unknown: { Icon: CircleDashed, color: 'default', get label() { return t('待检测') } },
}

export function egoState({ ego, detecting, error }: { ego?: boolean, detecting: boolean, error?: string }): EgoState {
  if (detecting) return 'detecting'
  if (error) return 'error'
  if (ego === undefined) return 'unknown'
  return ego ? 'ready' : 'missing'
}

// Ego Lite 的状态标签，颜色用 HeroUI Chip 的语义色。
export function EgoStatus({ state, prefix = '' }: { state: EgoState, prefix?: string }) {
  if (state === 'detecting') {
    return (
      <Chip size="sm" variant="soft">
        <Spinner aria-hidden="true" className="size-3" />
        <Chip.Label>{prefix}{t('检测中')}</Chip.Label>
      </Chip>
    )
  }
  const { Icon, color, label } = treatments[state]
  return (
    <Chip size="sm" variant="soft" color={color}>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <Chip.Label>{prefix}{label}</Chip.Label>
    </Chip>
  )
}
