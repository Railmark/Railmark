import type { ReactNode } from 'react'
import { ErrorLine } from '../ui/form-parts'
import { ScrollArea } from '../ui/scroll-area'
import styles from './workspace.module.scss'

export function SettingsIsland({ error, children }: { error: string, children: ReactNode }) {
  return (
    <ScrollArea className={`${styles.island} flex-1`} viewportProps={{ className: '[&>div]:block!' }}>
      <div className={styles.content}>
        <div className='space-y-3'>
          {error && <ErrorLine message={error} />}
          {children}
        </div>
      </div>
    </ScrollArea>
  )
}
