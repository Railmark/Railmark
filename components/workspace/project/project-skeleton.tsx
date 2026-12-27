'use client'

import { Skeleton } from '@heroui/react/skeleton'
import board from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader } from '../shell/workspace-header-layout'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import stage from '../team/my-work-stage.module.scss'
import work from '../team/my-work.module.scss'
import detail from './project-detail.module.scss'
import library from './project-library.module.scss'
import styles from './project-skeleton.module.scss'
import strip from './project-version-strip.module.scss'

function Bar({ width, height = 10 }: { width: string | number, height?: number }) {
  return <Skeleton animationType="none" className={styles.bar} style={{ width, height }} />
}

function Directory() {
  return <div className={library.directory}>
    {[58, 72, 47, 54, 68, 61, 42].map((width, i) => (
      <div key={width} className={library.row} style={{ minHeight: 52, marginBottom: 6 }} data-current={i === 0}>
        <Bar width={15} height={15} />
        <div className={styles.lines}>
          <Bar width={width + '%'} height={12} />
          <Bar width="42%" height={9} />
        </div>
        <Bar width={36} height={18} />
      </div>
    ))}
  </div>
}

function Requirements() {
  return <div className={detail.stream}>
    <div className={strip.strip}>
      <div className={strip.stripHead}><Bar width={80} /><Bar width={58} height={22} /></div>
      <div className={strip.grid}>
        {[64, 50].map(width => <div key={width} className={strip.card}>
          <div className={strip.cardMain}>
            <div className={strip.cardTop} style={{ height: 19 }}><Bar width={width + '%'} height={12} /><Bar width={22} /></div>
            <Bar width="100%" height={4} />
            <div className={strip.cardMeta} style={{ height: 16 }}><Bar width="51%" /></div>
          </div>
          <div className={strip.jumpBtn}><Bar width={38} /></div>
        </div>)}
      </div>
    </div>
    <div className={detail.sectionHeading}><Bar width={72} height={13} /><Bar width={114} height={30} /></div>
    {[0, 1].map(group => <div key={group} className={detail.group}>
      <div className={detail.version}><Bar width="32%" /><div className={detail.progress}><Bar width={78} /></div></div>
      {[82, 63, 73].map(width => <div key={width} className={detail.issue}>
        <div className={detail.issueTitle}><Bar width="85%" /><Bar width={width + '%'} /></div>
        <div className={detail.branches}><Bar width="73%" /></div>
        <div className={detail.assignee}><Bar width={46} /></div>
        <div className={detail.state}><Bar width={52} height={17} /></div>
      </div>)}
    </div>)}
  </div>
}

function ProjectDetail({ desktop }: { desktop: boolean }) {
  return <div className={library.detailShell}>
    {!desktop && <div className={library.back}><Bar width={104} height={26} /></div>}
    <div className={detail.detail}>
      <div className={detail.heading}>
        <div className={detail.headingLeft}>
          <div className={detail.repoBadge}><Bar width={28} height={28} /></div>
          <div className={styles.lines}><Bar width="min(64%, 192px)" height={16} /></div>
        </div>
        <div className={styles.actions}><Bar width={106} height={28} /><Bar width={68} /><Bar width={19} height={19} /></div>
      </div>
      <div className={detail.studioBody}>
        <Requirements />
        <div className={detail.island}>
          <div className={detail.islandSec}>
            <div className={detail.sectionHeading}><Bar width={72} /><Bar width={66} height={22} /></div>
            <div className={detail.convSurface}>
              <div className={styles.lines}><Bar width="64%" height={13} /><Bar width="44%" /></div>
            </div>
          </div>
          <div className={detail.islandSec}>
            <div className={detail.sectionHeading}><Bar width={60} /></div>
            <div className={detail.convSurface}>
              <div className={detail.conventions}>
                {[48, 65, 56, 76].map(w => <div key={w} className={styles.convention}><Bar width={60} /><Bar width={w + '%'} /></div>)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
}

function WorkQueue({ desktop }: { desktop: boolean }) {
  return <div className={work.queuePane}>
    <div className={work.queueHead}><Bar width="100%" height={30} />{desktop && <Bar width={24} height={24} />}</div>
    <div className={work.queueScroll}>
      <div className={work.queueGroups}>
        {[0, 1].map(i => <div key={i} className={work.queueGroup}>
          <div className={work.groupHead}><Bar width={60} /><Bar width={12} /></div>
          <div className={work.groupList}>
            {[68, 81, 56].map((w, j) => <div key={w} className={work.queueRow} aria-current={i + j === 0}>
              <div className={work.queueRowTop}><Bar width="38%" height={19} /><Bar width="19%" /></div>
              <Bar width={w + '%'} height={13} />
            </div>)}
          </div>
        </div>)}
      </div>
    </div>
  </div>
}

function WorkDetail() {
  return <div className={stage.stageShell}>
    <div className={stage.stageHeader}>
      <div className={stage.headerMetaWrap}><Bar width="min(31%, 175px)" height={19} /><Bar width="min(58%, 320px)" height={16} /></div>
      <Bar width="min(26%, 178px)" height={28} />
    </div>
    <div className={stage.bodyScroll} style={{ flex: 1, overflow: 'hidden' }}>
      <div className={stage.twoZoneGrid} style={{ animation: 'none' }}>
        <div className={stage.contextWell}>
          {[74, 61, 88].map(w => <div className={stage.wellSection} key={w}>
            <Bar width={84} height={13} /><Bar width="96%" /><Bar width={w + '%'} />
          </div>)}
        </div>
        <div className={stage.contextTray}>
          <div className={stage.trayHead}><Bar width={62} /></div>
          {[76, 56, 82].map(w => <div className={stage.trayTile} key={w}>
            <Bar width="38%" /><Bar width={w + '%'} /><Bar width="62%" />
          </div>)}
        </div>
      </div>
    </div>
    <div className={stage.actionBar}><Bar width={78} /><Bar width={96} height={28} /></div>
  </div>
}

export function ProjectSkeleton({ page }: { page: 'projects' | 'project' | 'my-work' }) {
  const hasHeader = useHasWorkspaceHeader()
  const personal = page === 'my-work'
  const pane = useListPane(personal ? 'myWork' : 'projects', true)
  return <div className={personal ? work.pageRoot : `${board.workspace} ${library.library}`} data-skeleton-view={page} aria-hidden inert>
    {!hasHeader && (personal
      ? <div className={work.standaloneBar}><Bar width={320} height={32} /><Bar width={224} height={28} /></div>
      : <div className={board.tools} style={{ flexShrink: 0 }}>
        <div className={board.tabs} style={{ height: 36 }}><Bar width={65} /><Bar width={70} /></div>
        <div className={library.controls} style={{ justifyContent: 'end' }}><Bar width={92} height={28} /></div>
      </div>)}

    <div className={personal ? work.splitStage : library.splitStage}>
      <ListDetailSplit pane={pane} seamless mobileDetail={page === 'project'}
        className={personal ? undefined : library.split}
        listHeader={personal ? undefined : <div className={library.seamlessListHead}>
          <Bar width="100%" height={28} /><Bar width={26} height={24} />
        </div>}
        list={personal ? <WorkQueue desktop={pane.desktop} /> : <Directory />}>
        {personal ? <WorkDetail /> : <ProjectDetail desktop={pane.desktop} />}
      </ListDetailSplit>
    </div>
  </div>
}
