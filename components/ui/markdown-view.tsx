'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '../../lib/utils'
import styles from './markdown-view.module.scss'

export function MarkdownView({
  content,
  className,
  compact = false,
}: {
  content: string
  className?: string
  compact?: boolean
}) {
  return (
    <div className={cn(styles.markdown, compact && styles.compact, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
