import type { Comment } from '@/lib/discussion/types'
import styles from './discussion.module.scss'

// Highlight only structured mentions. The saved spelling survives a rename or departure.
export function CommentText({ row }: { row: Comment }) {
  const mentions = [...(row.mentions ?? []), ...(row.botMentions ?? [])]
  if (!mentions.length) return row.body
  return row.body.split(/(@[^@\n]+? #\d+\b)/gu).map((part, i) => {
    const match = / #([0-9]+)$/.exec(part)
    return i % 2 && match && mentions.includes(Number(match[1])) ? (
      <span key={i} className={styles.mention}>
        {part}
      </span>
    ) : (
      part
    )
  })
}
