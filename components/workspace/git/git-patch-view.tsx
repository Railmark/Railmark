import { t } from '../../../lib/i18n'
import { type CSSProperties, useEffect, useMemo } from 'react'
import { Decoration, Diff, Hunk, parseDiff } from 'react-diff-view'
import 'react-diff-view/style/index.css'
import styles from './git-patch.module.scss'
import type { GitLineCount } from './git-commit-files'

export default function GitPatchView({ patch, showContext, onCount }: {
  patch: string
  showContext?: boolean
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
  return (
    <div className={styles.patch} style={{ '--git-diff-gutter-digits': gutterDigits } as CSSProperties}>
      <Diff viewType="unified" diffType={file.type} hunks={file.hunks}>
        {hunks => hunks.flatMap(hunk => {
          const changes = <Hunk key={hunk.content} hunk={hunk} />
          return showContext ? [
            <Decoration key={'context-' + hunk.content}>
              <code className={styles.context} title={hunk.content}>{hunk.content}</code>
            </Decoration>,
            changes,
          ] : [changes]
        })}
      </Diff>
    </div>
  )
}
