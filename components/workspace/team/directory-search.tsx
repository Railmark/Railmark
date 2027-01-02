'use client'

import { RotateCcw, Search, X } from 'lucide-react'
import { useRef, type RefObject } from 'react'
import { OptionSelect } from '@/components/ui/option-select'
import { Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import styles from './team-island.module.scss'
import field from './directory-search.module.scss'
import type { MembersViewProps } from './member-types'

interface DirectorySearchProps {
  label: string
  placeholder: string
  clearLabel: string
  query: string
  onQueryChange: (query: string) => void
  inputRef?: RefObject<HTMLInputElement | null>
  compact?: boolean
  type?: 'text' | 'search'
  filter?: {
    label: string
    value: string
    options: readonly { value: string; label: string }[]
    onChange: (value: string) => void
  }
  onReset?: () => void
}

export function DirectorySearch({
  label, placeholder, clearLabel, query, onQueryChange, inputRef, compact, type = 'search', filter, onReset,
}: DirectorySearchProps) {
  const localRef = useRef<HTMLInputElement>(null)
  const ref = inputRef ?? localRef
  return (
    <div className={field.group} data-compact={compact || undefined}>
      <div className={styles.searchCapsule}>
        <Search className="size-3.5 shrink-0" aria-hidden />
        <input ref={ref} type={type} aria-label={label} placeholder={placeholder}
          value={query} onChange={event => onQueryChange(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return
            event.preventDefault()
            event.stopPropagation()
            onQueryChange('')
          }} />
        {query && (
          <Tip content={clearLabel}><button type="button" className={styles.clearBtn} aria-label={clearLabel}
            onClick={() => { onQueryChange(''); ref.current?.focus() }}>
            <X className="size-3" aria-hidden />
          </button></Tip>
        )}
        {filter && (
          <div className={field.facet} data-active={filter.value !== filter.options[0]?.value || undefined}>
            <OptionSelect aria-label={filter.label} className={styles.filterPill}
              value={filter.value} options={filter.options} onChange={filter.onChange} />
          </div>
        )}
        {onReset && (
          <Tip content={t('重置全部筛选')}><button type="button" className={styles.clearBtn} aria-label={t('重置全部筛选')}
            onClick={() => { onReset(); ref.current?.focus() }}>
            <RotateCcw className="size-3" aria-hidden />
          </button></Tip>
        )}
      </div>
    </div>
  )
}

export function MemberSearch({ members, compact }: { members: MembersViewProps; compact?: boolean }) {
  return <DirectorySearch label={t('搜索成员')} placeholder={t('姓名、岗位、邮箱或编号')} clearLabel={t('清空成员搜索')}
    inputRef={members.searchRef} compact={compact} type={compact ? 'search' : 'text'}
    query={members.query} onQueryChange={members.onQueryChange}
    filter={members.squads.length >= 2 ? {
      label: t('按小团队筛选'), value: members.squadFilter, options: members.squadOptions, onChange: members.onSquadFilterChange,
    } : undefined}
    onReset={members.filter !== 'all' || members.squadFilter !== 'all' ? members.onClearFilters : undefined} />
}
