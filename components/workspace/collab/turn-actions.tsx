import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import type { Turn } from './use-turn'
import { TurnQueue } from './turn-queue'
import styles from './composer.module.scss'

export function TurnActions({ turn, focus }: { turn: Turn, focus: () => void }) {
  return <div className={styles.actions}>
    {(['follow_up', 'steer'] as const).map(action => <Button key={action} size="xs"
      variant={turn.action === action ? 'secondary' : 'ghost'} aria-pressed={turn.action === action}
      disabled={turn.pending} onClick={() => { turn.select(action); focus() }}>
      {t(action === 'follow_up' ? '追加消息' : '纠偏')}
    </Button>)}
  </div>
}

export function TurnStatus({ turn }: { turn: Turn }) {
  const { active, stale, message } = turn
  const hint = stale || !active ? t('本轮已结束，草稿已保留')
    : !active.ready ? t('等待「{0}」开始回复后即可发送指令', active.bot.displayName)
    : active.pi ? t('实时发送给 {0}', active.bot.displayName)
    : t('原节点完成后暂停，确认后按补充内容重跑，可能产生额外用量。')
  return <div className={styles.status}>
    <span role="status">
      {hint}{!stale && message && <span className="ms-2">{message}</span>}
    </span>
    {active && !active.pi && !stale && <TurnQueue key={active.key} turn={turn} me={active.me} />}
  </div>
}
