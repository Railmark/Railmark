'use client'

import { FolderOpen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { t } from '@/lib/i18n'
import { Desk, type Directory, type Project } from '@/lib/mygo'
import { usePlatform } from '@/lib/platform'
import { readableError } from '@/lib/utils'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import styles from './project-detail.module.scss'

function canOpen(project: Project, directory: Directory) {
  if (directory.id <= 0 || !directory.path || !hasBoundLocalGit([directory])) return false
  if (isLocalGitAvailable()) return !project.gitBinding
  const binding = project.gitBinding
  const local = binding?.match?.directory
  return (binding?.state === 'manual' || binding?.state === 'auto') &&
    local?.id === directory.id && local.path === directory.path
}

export function useDirectoryOpener(project: Project, directory: Directory) {
  const { native, openFolder } = usePlatform()
  const label = native === 'darwin' ? t('在访达中打开') : openFolder
  const scope = gitScope()
  const [error, setError] = useState('')
  const [opening, setOpening] = useState(false)
  async function open() {
    if (opening || scope !== gitScope() || !canOpen(project, directory)) return
    setOpening(true)
    setError('')
    try {
      await Desk.openDirectory(directory.id)
    } catch (reason) {
      setError(t('无法打开目录。{0}', readableError(reason)))
    } finally {
      setOpening(false)
    }
  }

  return { allowed: canOpen(project, directory), label, opening, open, error }
}

export function ProjectDirectoryPath({ project, directory, children }: {
  project: Project, directory: Directory, children: ReactNode
}) {
  const { allowed, label, opening, open, error } = useDirectoryOpener(project, directory)
  return (
    <div className={styles.directoryPath}>
      <div className={styles.pathRow}>
        {children}
        {allowed && (
          <Button type="button" variant="ghost" size="xs" tooltip={label} isPending={opening}
            className={styles.openFolder} onClick={() => void open()}>
            <FolderOpen aria-hidden /><span className={styles.openLabel}>{label}</span>
          </Button>
        )}
      </div>
      <ErrorLine message={error} />
    </div>
  )
}
