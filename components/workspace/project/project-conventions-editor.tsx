'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import styles from './project-detail-island.module.scss'

const groupOptions = [
  { value: '', get label() { return t('不指定') } },
  { value: 'frontend', get label() { return t('前端') } },
  { value: 'backend', get label() { return t('后端') } },
] as const

export function ProjectConventionsEditor({
  project,
  focusVerify,
  onCancel,
  onSaved,
}: {
  project: Project
  focusVerify?: boolean
  onCancel: () => void
  onSaved?: (projectId: number) => void
}) {
  const id = useId()
  const verifyRef = useRef<HTMLInputElement>(null)
  const firstGroupRef = useRef<HTMLButtonElement>(null)
  const [defaultGroup, setDefaultGroup] = useState(project.defaultGroup)
  const [defaultBaseBranch, setDefaultBaseBranch] = useState(project.defaultBaseBranch)
  const [branchPrefix, setBranchPrefix] = useState(project.branchPrefix)
  const [verifyCommand, setVerifyCommand] = useState(project.verifyCommand)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isCustomGroup = !!defaultGroup && !groupOptions.some(opt => opt.value === defaultGroup)

  useEffect(() => {
    requestAnimationFrame(() => {
      if (focusVerify) verifyRef.current?.focus()
      else firstGroupRef.current?.focus()
    })
  }, [focusVerify])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await WorkspaceAdapter.saveProjectSettings(project.id, {
        name: project.name,
        defaultGroup: defaultGroup.trim(),
        defaultBaseBranch: defaultBaseBranch.trim(),
        branchPrefix: branchPrefix.trim(),
        verifyCommand: verifyCommand.trim(),
      })
      await useWorkspace.getState().reload()
      onSaved?.(project.id)
      onCancel()
    } catch (reason) {
      setError(t('保存失败。{0}', readableError(reason)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className={styles.editorForm}
      onSubmit={event => void submit(event)}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) {
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <div className={styles.editorField}>
        <span id={`${id}-group-label`} className={styles.editorLabel}>{t('默认分组')}</span>
        <div className={styles.groupSeg} role="group" aria-labelledby={`${id}-group-label`}>
          {groupOptions.map((opt, idx) => (
            <button
              key={opt.value || 'none'}
              ref={idx === 0 ? firstGroupRef : undefined}
              type="button"
              className={styles.groupSegBtn}
              aria-pressed={defaultGroup === opt.value}
              disabled={busy}
              onClick={() => setDefaultGroup(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {isCustomGroup && (
          <span className={styles.legacyHint}>{t('当前值')}：{defaultGroup}</span>
        )}
      </div>
      <div className={styles.editorField}>
        <label htmlFor={`${id}-base`}>{t('基准分支')}</label>
        <input
          id={`${id}-base`}
          className={`${styles.editorInput} font-mono`}
          value={defaultBaseBranch}
          disabled={busy}
          onChange={e => setDefaultBaseBranch(e.target.value)}
        />
      </div>
      <div className={styles.editorField}>
        <label htmlFor={`${id}-prefix`}>{t('分支前缀')}</label>
        <input
          id={`${id}-prefix`}
          className={`${styles.editorInput} font-mono`}
          value={branchPrefix}
          disabled={busy}
          onChange={e => setBranchPrefix(e.target.value)}
        />
      </div>
      <div className={styles.editorField}>
        <label htmlFor={`${id}-verify`}>{t('校验命令')}</label>
        <input
          ref={verifyRef}
          id={`${id}-verify`}
          className={`${styles.editorInput} font-mono`}
          placeholder="npm run typecheck"
          value={verifyCommand}
          disabled={busy}
          onChange={e => setVerifyCommand(e.target.value)}
        />
      </div>
      <ErrorLine message={error} />
      <div className={styles.editorActions}>
        <Button type="button" size="xs" variant="ghost" className="rounded-full" disabled={busy} onClick={onCancel}>
          {t('取消')}
        </Button>
        <Button type="submit" size="xs" className="rounded-full" isPending={busy} disabled={busy}>
          {t('保存')}
        </Button>
      </div>
    </form>
  )
}
