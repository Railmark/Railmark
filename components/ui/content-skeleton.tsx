import { Skeleton } from '@heroui/react/skeleton'
import styles from './content-skeleton.module.scss'

const widths = [72, 91, 58, 80, 63, 45]

/** A data placeholder. Keep the status available to assistive technology. */
export function ContentSkeleton({ label, rows = 4 }: { label: string, rows?: number }) {
  return <span role="status" className={styles.placeholder} data-inline={rows === 1}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} render={props => <span {...props} />} animationType="none" aria-hidden="true" className={styles.line}
        style={{ width: rows === 1 ? '100%' : widths[i % widths.length] + '%' }} />
    ))}
  </span>
}
