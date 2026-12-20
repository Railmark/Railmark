import { t } from '../../../lib/i18n'
import { createContext, useContext } from 'react'
import { goToSource } from '../../../lib/discussion/inbox'
import type { Requirement } from '../../../lib/mygo'
import type { Question } from '../../../lib/planning/types'
import { useWorkspace } from '../../../lib/workspace-store'
import { OptionSelect } from '../../ui/option-select'
import styles from './discussion.module.scss'

// A narrow history drawer must release its focus trap before following a citation.
export const FollowCitation = createContext<(follow: () => void) => void>(follow => follow())
export const SourceNavigation = createContext<(r: Requirement) => void>(() => {})

export function Sources({ item }: { item: Question }) {
  const follow = useContext(FollowCitation)
  const open = useContext(SourceNavigation)
  const requirements = useWorkspace((s) => s.data?.requirements)
  if (!item.sources?.length) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
      {item.sources.map((source, i) => {
        const req = requirements?.find((r) => r.id === source.requirementId)
        if (!req) return <span key={source.commentId}>{t('原评论不可用')}</span>
        return (
          <button
            type="button"
            key={source.commentId}
            className={styles.link}
            onClick={() => follow(() => {
              goToSource(source)
              open(req)
            })}
          >
            {t('引用评论')} {i + 1} · {req.key}
          </button>
        )
      })}
      {item.clause && <p className="basis-full">{t('关联验收条款')}　{item.clause}</p>}
    </div>
  )
}

export function Clause({ text, value, onChange }: { text: string; value?: string; onChange: (line: string) => void }) {
  const lines = [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ]
  return (
    <div className="space-y-1 text-xs">
      <span>{t('关联验收条款（选填）')}</span>
      <OptionSelect
        aria-label={t('关联验收条款')}
        className="w-full"
        value={value || '-'}
        options={[{ label: t('暂不关联'), value: '-' }, ...lines.map((line) => ({ value: line, label: line }))]}
        onChange={(v) => onChange(v === '-' ? '' : v)}
      />
    </div>
  )
}
