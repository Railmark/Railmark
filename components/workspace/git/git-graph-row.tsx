import { t } from '@/lib/i18n'
import { Cloud, GitBranch } from 'lucide-react'
import type { CSSProperties } from 'react'
import { displayDate } from '@/lib/workspace-data'
import { OverflowTip, Tip } from '@/components/ui/tip'
import type { GraphRow } from './git-graph'
import styles from './git-graph.module.scss'

export interface GraphLabels {
  branch: string
  head?: string
  remote?: boolean
  base: string
  baseHash?: string
}

const colors = ['var(--git-highlight)', 'var(--success-soft-foreground)', 'var(--warning-soft-foreground)', 'var(--muted)']
const color = (lane: number) => colors[lane % colors.length]

function GraphLines({ row, width, selected, height = 36, compact = false }: {
  row: GraphRow, width: number, selected: boolean, height?: number, compact?: boolean,
}) {
  const step = compact ? Math.min(14, 56 / Math.max(width - 1, 1)) : Math.min(21, 104 / Math.max(width - 1, 1))
  const pad = compact ? 8 : 10
  const x = (lane: number) => pad + lane * step
  const mid = height / 2
  const center = x(row.lane)
  const ink = color(row.lane)
  const svgWidth = x(width - 1) + pad
  return (
    <svg aria-hidden="true" width={svgWidth} height={height} viewBox={`0 0 ${svgWidth} ${height}`}
      preserveAspectRatio="none" className={compact ? styles.compactGraph : styles.graph}>
      <g strokeWidth={1.75} fill="none">
        {row.through.map(lane => <path key={lane} d={`M${x(lane)} 0 V${height}`} stroke={color(lane)} />)}
        {row.incoming && <path d={`M${center} 0 V${mid}`} stroke={ink} />}
        {row.parents.map((lane, i) => (
          <path key={i} d={`M${center} ${mid} C${center} ${mid + (compact ? 6 : 10)} ${x(lane)} ${mid + (compact ? 5 : 8)} ${x(lane)} ${height}`}
            stroke={row.through.includes(lane) ? ink : color(lane)} />
        ))}
      </g>
      {selected && <circle cx={center} cy={mid} r={compact ? 7 : 8} fill="none" stroke={ink} strokeWidth={1.5} />}
      <circle cx={center} cy={mid} r={selected ? 4.5 : 3.75} fill={row.parents.length > 1 ? 'var(--surface)' : ink}
        stroke={row.parents.length > 1 ? ink : 'var(--surface)'} strokeWidth={row.parents.length > 1 ? 2 : 1} />
    </svg>
  )
}

export const graphStyle = (width: number) =>
  ({ '--graph-width': Math.max(4.75, Math.min(9, (width * 21 + 20) / 16)) + 'rem' } as CSSProperties)

export function GraphHeader() {
  return <div className={styles.header} aria-hidden="true">
    <span>{t('提交图')}</span><span>{t('提交说明')}</span><span className={styles.ref}>{t('分支')}</span>
    <span className={styles.author}>{t('作者')}</span><span className={styles.date}>{t('提交时间')}</span><span>{t('短哈希')}</span>
  </div>
}

export function GraphCells({ row, labels, selected, width }: {
  row: GraphRow, labels: GraphLabels, selected: boolean, width: number,
}) {
  const { commit } = row
  const tip = commit.fullHash === labels.head
  const branch = tip ? labels.branch : commit.fullHash === labels.baseHash ? labels.base : ''
  const Icon = (tip ? labels.remote : branch.startsWith('origin/')) ? Cloud : GitBranch
  const author = commit.author
  return <>
    <GraphLines row={row} selected={selected} width={width} />
    <OverflowTip className={styles.subject} text={commit.subject}>
      {commit.subject || t('无提交说明')}
      {commit.parents.includes(' ') && <span className="sr-only">{t('，合并提交')}</span>}
    </OverflowTip>
    <span className={styles.ref} style={{ color: color(row.lane) }}>
      {branch && <><Icon size={13} aria-hidden="true" /><OverflowTip as="code" className="truncate">{branch}</OverflowTip></>}
    </span>
    <span className={styles.author}>
      {author && <span aria-hidden="true" className={styles.initial}>{Array.from(author)[0]}</span>}
      <OverflowTip className="truncate">{author}</OverflowTip>
    </span>
    <Tip content={commit.date}><time className={styles.date} dateTime={commit.date}>{displayDate(commit.date, 'time')}</time></Tip>
    <Tip content={commit.fullHash}><code className="truncate">{commit.hash}</code></Tip>
  </>
}

export function CompactGraphCells({ row, labels, selected, width }: {
  row: GraphRow, labels: GraphLabels, selected: boolean, width: number,
}) {
  const { commit } = row
  const tip = commit.fullHash === labels.head
  const branch = tip ? labels.branch : commit.fullHash === labels.baseHash ? labels.base : ''
  const Icon = (tip ? labels.remote : branch.startsWith('origin/')) ? Cloud : GitBranch
  return <>
    <GraphLines row={row} selected={selected} width={width} height={32} compact />
    <OverflowTip className={styles.compactSubject} text={commit.subject}>
      {commit.subject || t('无提交说明')}
      {commit.parents.includes(' ') && <span className="sr-only">{t('，合并提交')}</span>}
    </OverflowTip>
    {branch && (
      <span className={styles.compactRef} style={{ color: color(row.lane) }}>
        <Icon size={11} aria-hidden="true" />
        <OverflowTip as="code" className="truncate">{branch}</OverflowTip>
      </span>
    )}
    <Tip content={commit.fullHash}><code className={styles.compactHash}>{commit.hash}</code></Tip>
    {commit.author && <OverflowTip className={styles.compactAuthor}>{commit.author}</OverflowTip>}
    <Tip content={commit.date}><time className={styles.compactDate} dateTime={commit.date}>{displayDate(commit.date, 'time')}</time></Tip>
  </>
}
