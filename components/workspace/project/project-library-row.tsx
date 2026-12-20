import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { ChevronRight, FolderGit2, Terminal } from 'lucide-react'
import type { Project } from '../../../lib/mygo'
import styles from './project-library.module.scss'

export function ProjectRow({ project, count, current }: { project: Project, count: number, current: boolean }) {
  const configured = !!project.verifyCommand.trim()
  const { name, id, directories } = project
  return (
    <ListBox.Item id={id} textValue={name} data-current={current} className={styles.row}>
      <FolderGit2 aria-hidden size={16} />
      <span id={`project-link-${id}`} className={styles.repository}>
        <Label className="block truncate" title={name}>{name}</Label>
        <span className="block truncate text-muted">
          {directories.length ? `${directories.length} 个目录` : '未绑定目录'} · {count ? `${count} 个进行中版本` : '暂无进行中版本'}
        </span>
      </span>
      {!configured && <Terminal size={14} aria-label="未配置校验命令" className="text-warning-soft-foreground" />}
      {configured && <ChevronRight aria-hidden size={13} className={styles.indicator} />}
    </ListBox.Item>
  )
}
