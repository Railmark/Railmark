import { ArrowUp, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { Routing } from './composer-routing'
import { TurnActions } from './turn-actions'
import type { Turn } from './use-turn'
import styles from './composer.module.scss'

export function BatchConsult({ routing, clear }: { routing: Routing, clear: () => void }) {
  const { everyone, botCount, target, targets } = routing
  const label = everyone ? t('咨询全部 {0} 位流程 Bot', botCount) : t('咨询 {0} 位 Bot', botCount)
  return <div className={styles.batch}>
    <Tip content={targets.map(actor => actor.displayName).join('、')}><strong className="wrap-anywhere">
      {botCount ? label : target}
    </strong></Tip>
    {botCount > 0 && <span>{t('可能产生模型费用')}</span>}
    <Button size="icon-xs" variant="ghost" title={t('清除咨询对象')} onClick={clear}><X /></Button>
  </div>
}

export function ComposerTarget({ routing, turn, instruct, roomOnly, canSwitch, switchMode, focus, attached }: {
  routing: Routing, turn: Turn, instruct: boolean, roomOnly: boolean, canSwitch: boolean, attached: boolean,
  switchMode: (discussion: boolean) => void, focus: () => void
}) {
  const { target } = routing
  return <>
    {!attached && <OverflowTip className={styles.owner} text={target}><span className="truncate">{target}</span></OverflowTip>}
    {canSwitch && <Button size="xs" variant="ghost" data-discussion-entry={!roomOnly ? '' : undefined}
      onClick={() => switchMode(!roomOnly)}>
      {!roomOnly ? t('群讨论') : turn.active ? t('本轮追加指令') : t('返回流程')}
    </Button>}
    {instruct && turn.stale && <Button size="xs" variant="ghost" onClick={() => switchMode(false)}>
      {turn.active ? t('本轮追加指令') : t('返回流程')}
    </Button>}
    {!attached && instruct && !turn.stale && <TurnActions turn={turn} focus={focus} />}
  </>
}

export function ComposerSubmit({ routing, open, canSelect, disabled, send }: {
  routing: Routing, open: boolean, canSelect: boolean, disabled: boolean, send: (ask?: boolean) => void
}) {
  const { action, batch, botCount, canConsult, consultOnly, discussion, blocked } = routing
  const label = open ? t('确认选择') : action
  return <>
    {canConsult && !discussion && !consultOnly && !open && <Button size="xs" variant="secondary" disabled={disabled}
      onClick={() => send(true)} title={t('只征求意见，不推进流程')} aria-label={t('仅咨询')}>{t('仅咨询')}</Button>}
    <Button size={batch && !open ? 'sm' : 'icon-sm'} className={batch && !open ? 'ms-auto' : styles.send}
      onClick={() => send()} aria-label={label}
      title={!open && !discussion && consultOnly ? t('只征求意见，不推进流程') : label}
      disabled={disabled || (open ? !canSelect : blocked)}>
      {open ? <Check /> : batch ? t('咨询 {0} 位 Bot', botCount) : <ArrowUp />}
    </Button>
  </>
}
