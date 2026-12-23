'use client'

import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TabStage } from '@/components/ui/view-transition'
import board from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { StaffingPanel } from './staffing-panel'
import { TeamMembersPage } from './team-members-panel'
import { TeamSquadsPage } from './team-squads-panel'
import styles from './team-organization.module.scss'

export type OrganizationSection = 'team-squads' | 'team-members' | 'team-staffing'

function parseSection(key: string): OrganizationSection {
  if (key === 'team-members' || key === 'team-staffing') return key
  return 'team-squads'
}

export function TeamOrganization({ section, squadTarget, onSectionChange, onOpenWorkflow, onOpenBots }: {
  section: OrganizationSection
  squadTarget?: { id?: number, visit: number }
  onSectionChange: (section: OrganizationSection) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots: (triggerId: string) => void
}) {
  const teamId = useTeamStore(state => state.activeTeamId)
  const hasHeader = useHasWorkspaceHeader()

  const tabsList = (
    <TabsList aria-label={t('团队与成员')} className={hasHeader ? board.tabs : `${board.tabs} ${styles.navigation}`}>
      <TabsTrigger value="team-squads" className={board.tab}><span className={board.tabLabel}>{t('小团队')}</span></TabsTrigger>
      <TabsTrigger value="team-members" className={board.tab}><span className={board.tabLabel}>{t('成员名册')}</span></TabsTrigger>
      <TabsTrigger value="team-staffing" className={board.tab}><span className={board.tabLabel}>{t('人员与版本')}</span></TabsTrigger>
    </TabsList>
  )

  const staffingBody = (
    <ScrollViewport className={styles.staffingTabBody}>
      <div className="mx-auto max-w-[1040px] px-5 py-4">
        <StaffingPanel />
      </div>
    </ScrollViewport>
  )

  if (hasHeader) {
    return (
      <section className={`${board.workspace} ${styles.fullHeight}`} aria-labelledby="team-organization-title">
        <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
        <WorkspaceHeaderSlot tabs={
          <Tabs value={section} variant="secondary" onValueChange={key => onSectionChange(parseSection(String(key)))}>
            {tabsList}
          </Tabs>
        } />
        <div key={`squads:${teamId}`} role="tabpanel" hidden={section !== 'team-squads'} className={styles.fullTabPanel}>
          <TeamSquadsPage key={squadTarget?.visit} embedded active={section === 'team-squads'} initialSquadId={squadTarget?.id}
            onOpenWorkflow={onOpenWorkflow} onOpenBots={onOpenBots} />
        </div>
        <div key={`members:${teamId}`} role="tabpanel" hidden={section !== 'team-members'} className={styles.fullTabPanel}>
          <TeamMembersPage embedded active={section === 'team-members'} />
        </div>
        <div key={`staffing:${teamId}`} role="tabpanel" hidden={section !== 'team-staffing'} className={styles.fullTabPanel}>
          {section === 'team-staffing' && staffingBody}
        </div>
      </section>
    )
  }

  return (
    <section className={`${board.workspace} ${styles.fullHeight}`} aria-labelledby="team-organization-title">
      <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
      <Tabs value={section} variant="secondary" className={styles.frame} onValueChange={key => onSectionChange(parseSection(String(key)))}>
        {tabsList}
        <TabsContent key={`squads:${teamId}`} value="team-squads" shouldForceMount className={styles.panel}>
          <TabStage tabKey={section === 'team-squads' ? `squads:${teamId}:on` : 'squads:off'}>
            <TeamSquadsPage key={squadTarget?.visit} embedded initialSquadId={squadTarget?.id}
              onOpenWorkflow={onOpenWorkflow} onOpenBots={onOpenBots} />
          </TabStage>
        </TabsContent>
        <TabsContent key={`members:${teamId}`} value="team-members" shouldForceMount className={styles.panel}>
          <TabStage tabKey={section === 'team-members' ? `members:${teamId}:on` : 'members:off'}>
            <TeamMembersPage embedded />
          </TabStage>
        </TabsContent>
        <TabsContent key={`staffing:${teamId}`} value="team-staffing" className={styles.panel}>
          <TabStage tabKey={`staffing:${teamId}`}>
            {staffingBody}
          </TabStage>
        </TabsContent>
      </Tabs>
    </section>
  )
}
