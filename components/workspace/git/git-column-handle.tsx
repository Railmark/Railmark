import { cn } from '@/lib/utils'
import { ResizableHandle } from '@/components/ui/resizable'
import styles from './git-column-handle.module.scss'

export function GitColumnHandle({ label, className }: { label: string, className?: string }) {
  return (
    <ResizableHandle aria-label={label} className={cn(styles.handle, className)}>
      <span aria-hidden="true" className={styles.pill} />
    </ResizableHandle>
  )
}

export function GitRowHandle({ label, className }: { label: string, className?: string }) {
  return (
    <ResizableHandle aria-label={label} className={cn(styles.rowHandle, className)}>
      <span aria-hidden="true" className={styles.rowPill} />
    </ResizableHandle>
  )
}
