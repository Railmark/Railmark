import type { Comment } from '../../../lib/discussion/types'
import styles from './discussion.module.scss'

// Highlight only structured mentions. The saved spelling survives a rename or departure.
export function CommentText({ row }: { row: Comment }) {
  if (!row.mentions?.length) return row.body
  return row.body.split(/(@[^@\n]+? #\d+\b)/gu).map((part, i) => {
    const match = / #([0-9]+)$/.exec(part)
    return i % 2 && match && row.mentions?.includes(Number(match[1])) ? (
      <span key={i} className={styles.mention}>
        {part}
      </span>
    ) : (
      part
    )
  })
}
