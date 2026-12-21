'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'
import styles from './markdown-view.module.scss'
import { ScrollViewport } from './scroll-area'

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
          pre: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0} className={styles.codeBlock}>
            <pre>{children}</pre>
          </ScrollViewport>,
          table: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}>
            <table>{children}</table>
          </ScrollViewport>,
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
