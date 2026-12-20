'use client'

import { t } from '../../lib/i18n'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { DirectoryPreview, Project } from '../../lib/mygo'
import type { ProjectImportPreview } from '../../lib/mygo-tracker'
import { Tracker } from '../../lib/mygo-tracker'
import { readableError } from '../../lib/utils'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { Button } from '../ui/button'
import { Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { EditorSheet } from './editor-sheet'
import { ProjectBatchImport } from './project-batch-import'
import { ProjectDefaultsFields } from './project-defaults-fields'
import { ProjectProbeCard } from './project-probe-card'

export type ProjectEditorInput = { kind: 'rename', project: Project }
  | { kind: 'import', preview: DirectoryPreview, project?: Project }
  | { kind: 'create-remote' }

export function ProjectEditor({ input, onClose, onSaved }: {
  input: ProjectEditorInput
  onClose: () => void
  onSaved: (projectId?: number) => void
}) {
  const targetProject = input.kind === 'create-remote' ? undefined : input.project
  const initialName = targetProject?.name ?? (input.kind === 'import' ? input.preview.name : '')
  const [name, setName] = useState(initialName)
  const [remote, setRemote] = useState('')
  const [defaultGroup, setDefaultGroup] = useState(targetProject?.defaultGroup ?? '')
  const [defaultBaseBranch, setDefaultBaseBranch] = useState(targetProject?.defaultBaseBranch ?? '')
  const [branchPrefix, setBranchPrefix] = useState(targetProject?.branchPrefix ?? '')
  const [verifyCommand, setVerifyCommand] = useState(targetProject?.verifyCommand ?? '')
  const [probe, setProbe] = useState<ProjectImportPreview>()
  const [probing, setProbing] = useState(input.kind === 'import')
  const [probeError, setProbeError] = useState('')
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [forceParentImport, setForceParentImport] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (input.kind !== 'import') return
    let ignore = false
    setProbing(true)
    setProbeError('')
    Tracker.inspectProjectDirectory(input.preview.path).then(result => {
      if (ignore) return
      setProbe(result)
      if (!input.project && result.matchedProjectId === 0) {
        if (result.suggestedGroup) setDefaultGroup(result.suggestedGroup)
        if (result.defaultBaseBranch) setDefaultBaseBranch(result.defaultBaseBranch)
        if (result.suggestedPrefix) setBranchPrefix(result.suggestedPrefix)
        if (result.verifyCandidates.length > 0) setVerifyCommand(result.verifyCandidates[0])
      }
      if (!result.isGit && result.childRepos.length > 0 && !input.project) {
        setSelectedPaths(new Set(result.childRepos.filter(r => !r.alreadyImported).map(r => r.path)))
      }
    }).catch(problem => {
      if (!ignore) setProbeError(readableError(problem))
    }).finally(() => {
      if (!ignore) setProbing(false)
    })
    return () => { ignore = true }
  }, [input])

  const isBatchMode = input.kind === 'import' && !input.project && !!probe && !probe.isGit && probe.childRepos.length > 0 && !forceParentImport
  const fixed = input.kind === 'import' && !!(input.project || input.preview.projectId || probe?.matchedProjectId)
  const title = input.kind === 'rename' ? t('项目设置')
    : input.kind === 'create-remote' ? t('新建云端项目')
      : input.project ? t('添加项目目录') : t('导入本地项目')
  const dirty = name !== initialName
    || remote !== ''
    || defaultGroup !== (targetProject?.defaultGroup ?? '')
    || defaultBaseBranch !== (targetProject?.defaultBaseBranch ?? '')
    || branchPrefix !== (targetProject?.branchPrefix ?? '')
    || verifyCommand !== (targetProject?.verifyCommand ?? '')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (input.kind === 'rename') {
        await WorkspaceAdapter.saveProjectSettings(input.project.id, {
          name, defaultGroup, defaultBaseBranch, branchPrefix, verifyCommand,
        })
        return () => onSaved(input.project.id)
      }
      if (input.kind === 'create-remote') {
        const id = await WorkspaceAdapter.createProject({
          name, remote, defaultGroup, defaultBaseBranch, branchPrefix, verifyCommand,
        })
        return () => onSaved(id)
      }
      if (isBatchMode && probe) {
        const items = probe.childRepos.filter(r => !r.alreadyImported && selectedPaths.has(r.path)).map(r => ({
          path: r.path,
          projectId: r.matchedProjectId,
          name: r.name,
          defaultGroup: r.suggestedGroup,
          defaultBaseBranch: r.defaultBaseBranch,
          branchPrefix: 'feat/',
          verifyCommand: r.verifyCommand,
        }))
        const dirs = await Tracker.batchImportProjects(items)
        return () => onSaved(dirs.length === 1 ? dirs[0].projectId : undefined)
      }
      const dir = await Tracker.importProjectWithSettings({
        path: input.preview.path,
        projectId: input.project?.id ?? probe?.matchedProjectId ?? input.preview.projectId,
        name, defaultGroup, defaultBaseBranch, branchPrefix, verifyCommand,
      })
      return () => onSaved(dir.projectId)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorSheet
      title={title}
      description={input.kind === 'import' ? input.preview.path
        : input.kind === 'create-remote' ? t('创建团队共享仓库记录，关联需求与开发分支规范。') : undefined}
      submitLabel={input.kind === 'rename' ? t('保存设置') : input.kind === 'create-remote' ? t('创建项目')
        : isBatchMode ? t('导入所选 ({0})', selectedPaths.size) : t('确认导入')}
      submitDisabled={probing || (isBatchMode && selectedPaths.size === 0) || (input.kind === 'create-remote' && !name.trim())}
      busy={busy} dirty={dirty} error={error} onClose={onClose} onSubmit={save}>
      {input.kind === 'import' && <ProjectProbeCard probe={probe} loading={probing} error={probeError} />}
      {isBatchMode && probe ? (
        <ProjectBatchImport
          repos={probe.childRepos}
          selectedPaths={selectedPaths}
          onTogglePath={path => setSelectedPaths(prev => {
            const next = new Set(prev)
            if (next.has(path)) next.delete(path)
            else next.add(path)
            return next
          })}
          onToggleAll={() => {
            const importable = probe.childRepos.filter(r => !r.alreadyImported).map(r => r.path)
            const allChecked = importable.every(p => selectedPaths.has(p))
            setSelectedPaths(allChecked ? new Set() : new Set(importable))
          }}
          onUseParent={() => setForceParentImport(true)}
        />
      ) : (
        <>
          {forceParentImport && (
            <div className="flex items-center justify-end">
              <Button type="button" size="xs" variant="ghost" onClick={() => setForceParentImport(false)}>
                {t('返回子仓库批量导入')}
              </Button>
            </div>
          )}
          <Field
            id="project-display-name"
            label={t('项目显示名')}
            required={!fixed}
            description={fixed ? t('已归入已有项目，如需改名可在「项目设置」中修改。')
              : input.kind === 'create-remote' ? t('团队工作区中展示的仓库名称。')
                : t('仅用于 Railmark 展示，不会重命名本地文件夹。')}>
            <Input id="project-display-name" aria-describedby="project-display-name-description"
              required readOnly={fixed} placeholder={t('例如 railmark-web')} value={name}
              onChange={event => setName(event.target.value)} />
          </Field>
          {input.kind === 'create-remote' && (
            <Field
              id="project-remote-url"
              label={t('Git 远端地址')}
              description={t('选填，便于团队成员桌面端按仓库地址自动匹配本地目录。')}>
              <Input id="project-remote-url" className="font-mono text-xs"
                placeholder={t('例如 git@github.com:org/repo.git')}
                value={remote} onChange={event => setRemote(event.target.value)} />
            </Field>
          )}
          {!fixed && (
            <ProjectDefaultsFields
              defaultGroup={defaultGroup}
              defaultBaseBranch={defaultBaseBranch}
              branchPrefix={branchPrefix}
              verifyCommand={verifyCommand}
              verifyCandidates={probe?.verifyCandidates ?? []}
              onGroupChange={setDefaultGroup}
              onBaseBranchChange={setDefaultBaseBranch}
              onPrefixChange={setBranchPrefix}
              onVerifyCommandChange={setVerifyCommand}
            />
          )}
        </>
      )}
    </EditorSheet>
  )
}
