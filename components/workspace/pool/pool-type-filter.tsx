import { Layers } from 'lucide-react'
import { createContext, useContext } from 'react'
import { REQUIREMENT_CATEGORIES, REQUIREMENT_STATES } from '@/lib/constants'
import { t } from '@/lib/i18n'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ChangeFilter } from './pool-toolbar'
import styles from './pool.module.scss'

export const PoolCounts = createContext<ReadonlyMap<string, number>>(new Map())

export function PoolTypeFilter({ category, onFilter, state, compact }: {
  category: string; state?: string; onFilter: ChangeFilter; compact?: boolean
}) {
  const counts = useContext(PoolCounts)
  const options = [{ value: 'all', label: t('全部类型') }, ...REQUIREMENT_CATEGORIES]
    .filter(option => option.value !== 'uncategorized' || counts.has(option.value) || category === option.value)
  const active = options.find(option => option.value === category) ?? options[0]
  const label = t('按需求类型筛选')
  const statuses = [{ id: 'open', label: t('未完成') }, { id: 'all', label: t('全部状态') }, ...REQUIREMENT_STATES]
  return (
    <div className={compact ? styles.quickFilters : ''}>
      {state && <Select value={state} aria-label={t('筛选需求状态')} className={styles.choice} onValueChange={state => onFilter({ state })}>
        <SelectTrigger aria-label={t('筛选需求状态')} className={state === 'open' ? 'text-muted' : 'text-accent-soft-foreground'}>
          <SelectValue>{statuses.find(s => s.id === state)?.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>{statuses.map(s => <SelectItem key={s.id} value={s.id} textValue={s.label}>{s.label}</SelectItem>)}</SelectContent>
      </Select>}
      <Select value={category} aria-label={label} className={styles.choice} onValueChange={value => onFilter({ category: value })}>
        <SelectTrigger aria-label={label} className={category === 'all' ? 'text-muted' : 'text-accent-soft-foreground'}>
          <Layers size={13} aria-hidden />
          <SelectValue>{active.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map(({ value, label }) => (
            <SelectItem key={value} value={value} textValue={label}>
              <span className="flex flex-1 items-center justify-between gap-6">{label}
                <span className="tabular-nums text-muted">{counts.get(value) ?? 0}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {compact && <span className="pe-1 tabular-nums">{t('共 {0} 条', counts.get(category) ?? 0)}</span>}
    </div>
  )
}
