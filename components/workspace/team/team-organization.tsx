'use client'

import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TabStage } from '@/components/ui/view-transition'
import board from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { TeamMembersPage } from './team-members-panel'
import { TeamSquadsPage } from './team-squads-panel'
import styles from './team-organization.module.scss'

type OrganizationSection = 'team-squads' | 'team-members'

export function TeamOrganization({ section, squadTarget, onSectionChange, onOpenWorkflow, onOpenBots }: {
  section: OrganizationSection
  squadTarget?: { id?: number, visit: number }
  onSectionChange: (section: OrganizationSection) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots: (triggerId: string) => void
}) {
  const teamId = useTeamStore(state => state.activeTeamId)
  const hasHeader = useHasWorkspaceHeader()

  if (hasHeader) {
    return (
      <section className={board.workspace} aria-labelledby="team-organization-title">
        <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
        <WorkspaceHeaderSlot tabs={
          <Tabs value={section} variant="secondary" onValueChange={key => onSectionChange(key === 'team-members' ? 'team-members' : 'team-squads')}>
            <TabsList aria-label={t('团队与成员')} className={board.tabs}>
              <TabsTrigger value="team-squads" className={board.tab}><span className={board.tabLabel}>{t('小团队')}</span></TabsTrigger>
              <TabsTrigger value="team-members" className={board.tab}><span className={board.tabLabel}>{t('成员名册')}</span></TabsTrigger>
            </TabsList>
          </Tabs>
        } />
        <div key={`squads:${teamId}`} role="tabpanel" hidden={section !== 'team-squads'}>
          <TeamSquadsPage key={squadTarget?.visit} embedded active={section === 'team-squads'} initialSquadId={squadTarget?.id}
            onOpenWorkflow={onOpenWorkflow} onOpenBots={onOpenBots} />
        </div>
        <div key={`members:${teamId}`} role="tabpanel" hidden={section !== 'team-members'}>
          <TeamMembersPage embedded active={section === 'team-members'} />
        </div>
      </section>
    )
  }

  return (
    <section className={board.workspace} aria-labelledby="team-organization-title">
      <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
      <Tabs value={section} variant="secondary" className={styles.frame} onValueChange={key => onSectionChange(key === 'team-members' ? 'team-members' : 'team-squads')}>
        <TabsList aria-label={t('团队与成员')} className={`${board.tabs} ${styles.navigation}`}>
          <TabsTrigger value="team-squads" className={board.tab}><span className={board.tabLabel}>{t('小团队')}</span></TabsTrigger>
          <TabsTrigger value="team-members" className={board.tab}><span className={board.tabLabel}>{t('成员名册')}</span></TabsTrigger>
        </TabsList>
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
      </Tabs>
    </section>
  )
}
