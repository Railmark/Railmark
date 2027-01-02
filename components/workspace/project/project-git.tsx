'use client'

import { t } from '@/lib/i18n'
import { FolderGit2 } from 'lucide-react'
import { bindingLabels } from '@/lib/cloud/git-resolution'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import type { Project, Requirement } from '@/lib/mygo'
import { isCloudWorkspaceActive } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { GitPanelContent } from '../git/git-panel-content'
import { EmptyPanel } from '../shared/empty-panel'
import styles from './project-git.module.scss'

interface ProjectGitProps {
  island?: boolean
  project: Project
  projects?: Project[]
  onSelectProject?: (projectId: number) => void
  directoryId?: number
  onDirectory: (id: number) => void
  onEdit: () => void
  onRequirement: (item: Requirement) => void
  onClose: () => void
  onBind?: () => void
}

export function ProjectGit({
  island, project, projects, onSelectProject, directoryId, onClose, onBind = onClose, onDirectory, onEdit, onRequirement,
}: ProjectGitProps) {
  const desktop = isDesktopRuntime()
  const cloud = isCloudWorkspaceActive()
  const binding = project.gitBinding?.match
  const directories = project.directories.filter(dir => dir.id > 0 && dir.path &&
    (!cloud || (dir.id === binding?.directory.id && dir.path === binding.directory.path)))
  const directory = directoryId === undefined ? directories[0] : directories.find(dir => dir.id === directoryId)
  if (!desktop || !directory) {
    const issue = !desktop ? t('网页端无法读取本机仓库')
      : directories.length ? t('原目录已断开') : cloud ? bindingLabels[project.gitBinding?.state ?? 'unmatched'] : t('尚未添加本地目录')
    const body = !desktop ? t('请在 Railmark 桌面端打开此项目，连接本地目录后查看提交与文件差异。')
      : directories.length ? t('请重新选择要查看的本地目录。')
      : cloud ? t('请在项目目录中选择并绑定这台设备上的仓库。') : t('请先在项目目录中添加本机的 Git 仓库。')
    return <EmptyPanel icon={<FolderGit2 />} title={issue} body={body} action={
      <div className="flex flex-wrap justify-center gap-2" onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        event.stopPropagation()
        onClose()
      }}>
        <Button size="sm" variant="outline" autoFocus onClick={onBind}>{t('返回项目目录')}</Button>
        {desktop && directories.map(dir => <Button size="sm" className="max-w-full" key={dir.id}
          onClick={() => onDirectory(dir.id)}><span className="truncate">{dir.path}</span></Button>)}
      </div>
    } />
  }
  const { id, path } = directory
  return (
    <section aria-label={t('Git 工作区')} className={styles.workspace}>
      <GitPanelContent key={JSON.stringify([project.id, id, path, binding?.identity, project.defaultBaseBranch])}
        island={island}
        request={{ projectId: project.id, directoryId: id, path, name: project.name }}
        workspace={{ directories, onDirectory, onEdit, onRequirement, onBind, projects, onSelectProject }}
        onClose={onClose} onConflict={onRequirement} />
    </section>
  )
}
