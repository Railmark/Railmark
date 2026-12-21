import type { ReactNode } from 'react'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import styles from './shell.module.scss'

export function SettingsIsland({ error, children }: { error: string, children: ReactNode }) {
  return (
    <ScrollArea className="rm-enter min-h-0 flex-1" viewportProps={{ className: '[&>div]:block!' }}>
      <div className={styles.content}>
        <div className='space-y-3'>
          {error && <ErrorLine message={error} />}
          {children}
        </div>
      </div>
    </ScrollArea>
  )
}
