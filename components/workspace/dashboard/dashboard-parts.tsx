import { t } from '@/lib/i18n'
import { ArrowRight, CircleAlert, CircleCheck, TriangleAlert, ChevronRight } from 'lucide-react'
import { requirementStateLabel } from '@/lib/constants'
import type { Requirement, Version } from '@/lib/mygo'
import { useTeamStore } from '@/lib/cloud/team-store'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph } from '../shared/status'
import { directionOf, directionTitle, type Preview, type Row } from './dashboard-data'
import styles from './dashboard.module.scss'

export function Health({ version }: { version: Version }) {
  const published = version.state === 'released'
  const [Icon, color, text] = published ? [CircleCheck, 'success', t('已发布')] as const
    : version.health === 'off_track' ? [CircleAlert, 'danger', t('延期')] as const
    : version.health === 'at_risk' ? [TriangleAlert, 'warning', t('有风险')] as const
    : [CircleCheck, 'normal', t('正常')] as const
  return <span className={styles.status} data-tone={color}><Icon size={13} aria-hidden />{text}</span>
}

export function IssueState({ item }: { item: Requirement }) {
  return <span className={styles.status} data-tone={item.state}>
    <StateGlyph state={item.state} className="size-3.5 text-current" />{requirementStateLabel(item.state)}
  </span>
}

export function useOwner(version: Version) {
  return useTeamStore(s => s.actors.find(a => a.teamId === s.activeTeamId && a.kind === 'human' && a.id === version.ownerId)?.displayName)
}

export function Person({ name, compact = false }: { name?: string, compact?: boolean }) {
  const label = name?.trim() || t('未指派')
  return <span className={styles.person} title={label}>
    <span aria-hidden className={styles.avatar} data-tone={name ? (name.codePointAt(0) ?? 0) % 4 : undefined}>
      {name ? Array.from(label)[0] : '–'}
    </span>
    <span className={compact ? `truncate ${styles.compact}` : 'truncate'}>{label}</span>
  </span>
}

export function Direction({ name, showTitle = true }: { name: string, showTitle?: boolean }) {
  return <span className={styles.direction} title={showTitle ? directionTitle(name) : undefined}>
    <DirectionDot direction={name} className="size-1.5" /><span className="truncate">{directionTitle(name)}</span>
  </span>
}

export function Directions({ row }: { row: Row }) {
  if (!row.directions.length) return null
  return <Tooltip delayDuration={220}>
    <TooltipTrigger asChild>
      <span className={styles.directions}>
        {row.directions.slice(0, 2).map(name => <Direction key={name} name={name} showTitle={false} />)}
        {row.directions.length > 2 && <span className="shrink-0 font-mono">+{row.directions.length - 2}</span>}
      </span>
    </TooltipTrigger>
    <TooltipContent side="bottom" align="start" sideOffset={6} collisionPadding={12} showArrow={false} className="max-w-72">
      <div className="space-y-1 py-0.5 text-xs">
        <p className="text-[11px] font-medium text-muted-foreground">{t('业务线')} · {row.directions.length}</p>
        <ul className="space-y-1">
          {row.directions.map(name => (
            <li key={name} className="flex items-center gap-1.5">
              <DirectionDot direction={name} className="size-1.5" />
              <span>{directionTitle(name)}</span>
            </li>
          ))}
        </ul>
      </div>
    </TooltipContent>
  </Tooltip>
}

export function Meter({ done, total }: { done: number, total: number }) {
  return <span className={styles.meter} role="img" aria-label={total ? t('完成 {0} / {1}', done, total) : t('暂无需求')}>
    <span style={{ width: total ? 100 * done / total + '%' : '0%' }} />
  </span>
}

export const previewLimit = 4

export function IssueSummary({ row, preview, risk = false }: {
  row: Row, preview: (target: Preview) => void, risk?: boolean
}) {
  const pending = row.pending.length
  const count = risk ? pending : row.items.length
  const canceled = risk ? 0 : Math.max(0, row.items.length - row.total)
  const more = risk ? pending > previewLimit : count > 0
  const label = !risk && canceled > 0
    ? t('查看全部 {0} 项（含 {1} 已取消）', count, canceled)
    : pending > 0 && count > pending ? t('查看全部 {0} 项', count) : t('查看全部')
  return <span className={styles.issueSummary}>
    <span>{risk || pending > 0 ? t('未完成需求 {0}', pending) : t('需求 {0}', count)}</span>
    {more && <button type="button" aria-haspopup="dialog"
      aria-label={t(risk ? '查看全部 {0} 项未完成需求，{1}' : '查看全部 {0} 项需求，{1}', count, row.version.name)}
      onClick={() => preview({ versionId: row.version.id, list: risk ? 'pending' : 'all' })}>
      {label}<ArrowRight size={13} aria-hidden />
    </button>}
  </span>
}

export function IssueColumns({ row, preview }: { row: Row, preview: (target: Preview) => void }) {
  return <div className={styles.issue}>
    <IssueSummary row={row} preview={preview} />
    <span className={styles.direction}>{t('业务线')}</span><span>{t('状态')}</span><span>{t('经办人')}</span>
  </div>
}

export function IssueRow({ item, onClick, source }: { item: Requirement, source: string, onClick: () => void }) {
  return <button type="button" id={`dashboard-${source}-${item.id}`} className={styles.issue} onClick={onClick}>
    <span className="truncate font-mono text-muted">{item.key}</span>
    <span title={item.title} className="truncate text-foreground">{item.title}</span>
    <Direction name={directionOf(item)} />
    <IssueState item={item} />
    <Person name={item.assignee} />
    <ChevronRight aria-hidden size={13} />
  </button>
}

export function Fold({ open, children, id }: { open: boolean, children: React.ReactNode, id?: string }) {
  return <div id={id} className={styles.fold} data-open={open} inert={!open} aria-hidden={!open}>
    <div>{children}</div>
  </div>
}
