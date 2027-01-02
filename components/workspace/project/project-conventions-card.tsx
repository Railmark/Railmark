'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import { ProjectConventionsEditor } from './project-conventions-editor'
import { projectGroup } from './project-summary'
import styles from './project-detail-island.module.scss'

export function ProjectConventionsCard({ project, onSaved }: {
  project: Project
  onSaved?: (projectId: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [focusVerify, setFocusVerify] = useState(false)
  const editTriggerRef = useRef<HTMLButtonElement>(null)
  const cells = [
    { key: 'group', label: t('默认分组'), value: project.defaultGroup && projectGroup(project.defaultGroup), plain: true },
    { key: 'base', label: t('基准分支'), value: project.defaultBaseBranch },
    { key: 'prefix', label: t('分支前缀'), value: project.branchPrefix },
    { key: 'verify', label: t('校验命令'), value: project.verifyCommand, isVerify: true },
  ]

  function closeEditor() {
    setEditing(false)
    setFocusVerify(false)
    requestAnimationFrame(() => editTriggerRef.current?.focus({ preventScroll: true }))
  }

  return (
    <div>
      <div className={styles.convHead}>
        <h2>{t('交付约定')}</h2>
        {!editing && (
          <Button
            ref={editTriggerRef}
            type="button"
            size="xs"
            variant="ghost"
            className={styles.convEditBtn}
            aria-label={t('编辑交付约定')}
            onClick={() => { setFocusVerify(false); setEditing(true) }}
          >
            {t('编辑')}
          </Button>
        )}
      </div>
      {editing ? (
        <ProjectConventionsEditor
          key={project.id}
          project={project}
          focusVerify={focusVerify}
          onCancel={closeEditor}
          onSaved={onSaved}
        />
      ) : (
        <dl className={styles.conventions} aria-label={t('默认交付约定')}>
          {cells.map(({ key, label, value, plain, isVerify }) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {value ? (
                  <span className={plain ? '' : 'font-mono'}>{value}</span>
                ) : isVerify ? (
                  <button
                    type="button"
                    className={styles.setupBtn}
                    onClick={() => { setFocusVerify(true); setEditing(true) }}
                  >
                    {t('未设置 · 去配置')}
                  </button>
                ) : (
                  <span className="text-muted">{plain ? t('不指定') : t('未设置')}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
