import { FolderGit2 } from 'lucide-react'
import { t } from '@/lib/i18n'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar-items'
import styles from './sidebar.module.scss'

export function SidebarProjects({ count, active, onProjects }: {
  count: number
  active: boolean
  onProjects: () => void
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={t('本地项目')}
        isActive={active}
        aria-current={active ? 'page' : undefined}
        aria-label={t('本地项目')}
        onClick={onProjects}
      >
        <FolderGit2 /><span>{t('本地项目')}</span>
        <span className={styles.counter} title={t('{0} 个项目', count)}>{count}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
