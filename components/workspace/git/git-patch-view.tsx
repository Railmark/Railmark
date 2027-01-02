import { t } from '@/lib/i18n'
import { type CSSProperties, useEffect, useMemo, useState } from 'react'
import { Decoration, Diff, Hunk, parseDiff } from 'react-diff-view'
import 'react-diff-view/style/index.css'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import styles from './git-patch.module.scss'
import type { GitLineCount } from './git-commit-files'

const RENDER_LIMIT = 800

export default function GitPatchView({ patch, showContext, viewType = 'unified', onCount }: {
  patch: string
  showContext?: boolean
  viewType?: 'split' | 'unified'
  onCount?: (count: GitLineCount) => void
}) {
  const files = useMemo(() => {
    try {
      return parseDiff(patch)
    } catch {
      return []
    }
  }, [patch])
  const file = files[0]
  const [showAll, setShowAll] = useState(false)
  useEffect(() => { setShowAll(false) }, [patch])
  const totalChanges = useMemo(() => file && !file.isBinary
    ? file.hunks.reduce((count, hunk) => count + hunk.changes.length, 0) : 0, [file])
  const visibleHunks = useMemo(() => {
    if (!file || file.isBinary || showAll || totalChanges <= RENDER_LIMIT) return file?.hunks ?? []
    const out = []
    let count = 0
    for (const hunk of file.hunks) {
      out.push(hunk)
      count += hunk.changes.length
      if (count >= RENDER_LIMIT) break
    }
    return out
  }, [file, showAll, totalChanges])
  useEffect(() => {
    if (!onCount || files.length !== 1 || file.isBinary || !file.hunks.length) return
    const count = { added: 0, deleted: 0 }
    for (const hunk of file.hunks) {
      for (const change of hunk.changes) {
        if (change.type === 'insert') count.added++
        else if (change.type === 'delete') count.deleted++
      }
    }
    onCount(count)
  }, [onCount, files, file])

  if (file?.isBinary || /^Binary files .* differ$/m.test(patch)) {
    return <p className="p-2 text-muted-foreground">{t('二进制文件已改动')}</p>
  }
  if (files.length !== 1 || !file?.hunks.length) {
    return <pre className="whitespace-pre-wrap p-2 font-mono wrap-anywhere">{patch}</pre>
  }

  const lastLine = file.hunks.reduce((lastLine, hunk) => Math.max(
    lastLine, hunk.oldStart + hunk.oldLines - 1, hunk.newStart + hunk.newLines - 1,
  ), 0)
  const gutterDigits = Math.max(4, String(lastLine).length)
  const shownChanges = visibleHunks.reduce((count, hunk) => count + hunk.changes.length, 0)
  return (
    <div
      className={viewType === 'split' ? `${styles.patch} ${styles.split}` : styles.patch}
      style={{ '--git-diff-gutter-digits': gutterDigits } as CSSProperties}
    >
      <Diff viewType={viewType} diffType={file.type} hunks={visibleHunks}>
        {hunks => hunks.flatMap(hunk => {
          const changes = <Hunk key={hunk.content} hunk={hunk} />
          return showContext ? [
            <Decoration key={'context-' + hunk.content}>
              <OverflowTip as="code" className={styles.context}>{hunk.content}</OverflowTip>
            </Decoration>,
            changes,
          ] : [changes]
        })}
      </Diff>
      {visibleHunks.length < file.hunks.length && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-2 py-2 text-xs text-muted">
          <span>{t('已显示 {0} / {1} 行变更', shownChanges, totalChanges)}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => setShowAll(true)}>{t('显示全部变更')}</Button>
        </div>
      )}
    </div>
  )
}
