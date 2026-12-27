import { Skeleton } from '@heroui/react/skeleton'
import rail from './git-branch-rail.module.scss'
import styles from './git-workspace.module.scss'

function Bar({ width, height = 10 }: { width: number | string, height?: number }) {
  return <Skeleton animationType="none" className={styles.placeholder} style={{ width, height }} />
}

function BranchSkeleton({ directories }: { directories: number }) {
  return <div className={rail.branchRail}>
    <div className={rail.railCompoundCard}>
      <div className={rail.projectSwitcherCompound}><Bar width={16} height={16} /><Bar width="64%" /></div>
      {directories > 1 && <div className={rail.wtCompoundList}>
        {Array.from({ length: directories }, (_, i) => <div key={i} className={rail.wtItem}>
          <Bar width={13} height={13} /><Bar width="72%" />
        </div>)}
      </div>}
      <div className={rail.railFilterRow}><Bar width="64%" /><Bar width={20} height={20} /></div>
    </div>
    <div className={rail.railInner}>
      {[0, 1].map(group => <div key={group} className={rail.railGroup}>
        <div className={rail.railLabel}><Bar width={78} /><Bar width={15} /></div>
        {[43, 62, 51, 75].map(width => <div key={width} className={rail.railItem}>
          <Bar width={12} height={12} /><Bar width={width + '%'} />
        </div>)}
      </div>)}
    </div>
  </div>
}

export function GitWorkspaceSkeleton({ directories }: { directories: number }) {
  return <div className={styles.loadingGrid} data-skeleton-view="git-workspace" aria-hidden inert>
    <div className={styles.railPanel}><BranchSkeleton directories={directories} /></div>
    <div className={styles.studioShell}>
      <div className={styles.studioHeader}>
        <div className={styles.headerLeft}><Bar width={125} height={28} /><Bar width={90} height={24} /></div>
        <div className={styles.headerRight}>
          <Bar width={70} height={24} /><Bar width={58} height={24} /><Bar width={55} height={24} />
          <Bar width={22} height={22} /><Bar width={22} height={22} /><Bar width={22} height={22} />
        </div>
      </div>
      <div className={styles.masterDetail}>
        <div className={styles.topDeck}>
          <div className={styles.midSubHeader}><Bar width={162} height={26} /><Bar width={98} height={24} /></div>
          {[55, 44, 62, 49, 52, 46].map(width => <div className={styles.commitLine} key={width}>
            <Bar width={18} height={12} /><Bar width={width + '%'} /><Bar width="11%" /><Bar width="9%" />
          </div>)}
        </div>
        <div className={styles.diffStage}>
          <div className={styles.diffBar}>
            <Bar width={68} height={24} /><Bar width={118} height={24} /><Bar width={96} height={24} />
          </div>
          <div className={styles.codeLines}>
            {[49, 31, 48, 68, 54, 27, 46, 52, 34, 37, 51, 25, 42].map(w => (
              <div key={w} className={styles.commitLine}><Bar width={26} height={8} /><Bar width={w + '%'} /></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
}
