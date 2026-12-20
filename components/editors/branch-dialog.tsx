import { ContentSkeleton } from '../ui/content-skeleton'
import { t } from '../../lib/i18n'
import { useEffect, useId, useRef, useState } from 'react'
import type { GitBranch } from '../../lib/mygo-tracker'
import { reviewGit,applyGit,type Review } from '../../lib/git-operations'
import { readableError } from '../../lib/utils'
import { localBranchName } from '../../lib/workspace-data'
import { Button } from '../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { ErrorLine } from '../ui/form-parts'
import { Spinner } from '../ui/spinner'
import { BranchChooser } from './branch-chooser'
import { BranchNameField } from './branch-name-field'
import type { LinkDraft } from './link-draft'

export function BranchDialog({ link, mode, onSelect, onClose }: {
  link: LinkDraft
  mode: 'select' | 'create'
  onSelect: (name: string) => void
  onClose: () => void
}) {
  const id = useId()
  const { directoryId, path, baseBranch } = link
  const creating = mode === 'create'
  const [review,setReview]=useState<Review>()
  const [branches, setBranches] = useState<GitBranch[]>()
  const [error, setError] = useState('')
  const [startRef, setStartRef] = useState('')
  const [name, setName] = useState(() => (creating ? (link.branchPrefix ?? '') : ''))
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef(false)

  useEffect(() => {
    let active = true
    setError('')
    setReview(undefined)
    setBranches(undefined)
    reviewGit({directoryId,projectId:link.projectId,path},baseBranch).then(value=>{
      const items=value.snapshot.branches
      if (!active) return
      setReview(value)
      setBranches(items)
      const matches = baseBranch ? items.filter(branch => branch.ref === baseBranch || branch.name === baseBranch) : []
      if (matches.length === 1) setStartRef(matches[0].ref)
    }).catch(error => {
      if (active) setError(readableError(error))
    })
    return () => { active = false }
  }, [directoryId, path, baseBranch, attempt])

  const start = branches?.find(branch => branch.ref === startRef)
  const trimmedName = name.trim()
  const canCreate = Boolean(trimmedName && !trimmedName.endsWith('/') && start && !busy)
  const projectContext = path.replace(/\/+$/, '').endsWith(`/${link.projectName}`)
    ? path : [link.projectName, path].filter(Boolean).join(' · ')

  async function create(): Promise<void> {
    if (!canCreate || pending.current || !start) return
    const branchName = trimmedName
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await applyGit(review,'create',start.ref,branchName)
      onSelect(branchName)
      onClose()
    } catch (error) {
      setError(readableError(error))
      setReview(undefined)
      setBranches(undefined)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
      <DialogContent size="lg" scroll="inside" showCloseButton={!busy}>
        <DialogHeader className="min-w-0 shrink-0 pe-8">
          <DialogTitle>{creating ? t('新建本地分支') : t('选择已有开发分支')}</DialogTitle>
          <DialogDescription className="line-clamp-2 wrap-anywhere" title={projectContext}>{projectContext}</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-3">
          {creating && (
            <BranchNameField id={id} label={t('新分支名称')} value={name} onChange={setName} disabled={busy}
              description={link.branchPrefix
                ? t('已按项目默认前缀「{0}」预填，补全具体分支名即可。', link.branchPrefix)
                : t('输入项目约定的分支名，创建后会立即在本地仓库生成该分支。')}
              placeholder={t('输入项目约定的分支名')} />
          )}
          {creating && (
            <p className="text-xs text-muted wrap-anywhere">
              {t('起点')} {start ? <code className="font-mono text-foreground">{start.name}</code> : t('待选择')}
            </p>
          )}
          {branches && (
            <BranchChooser label={creating ? t('搜索起点分支') : t('搜索本地开发分支')} disabled={busy} autoFocus={!creating}
              branches={creating ? branches : branches.filter(branch => !branch.remote)}
              currentBranch={link.currentBranch}
              selectedRef={creating ? startRef : `refs/heads/${localBranchName(link.branch)}`}
              onSelect={branch => {
                if (creating) {
                  setStartRef(branch.ref)
                } else {
                  onSelect(branch.name)
                  onClose()
                }
              }} />
          )}
          {!branches && !error && <ContentSkeleton rows={3} label={t('正在读取分支…')} />}
          <ErrorLine message={error} />
          {error && !branches && (
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>
          )}
          {creating && <p className="text-xs text-muted">{t('立即创建本地分支。保存后才会关联到需求。')}</p>}
        </DialogBody>
        {creating && (
          <DialogFooter className="shrink-0 flex-wrap">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('取消')}</Button>
            <Button type="button" onClick={() => void create()} disabled={!canCreate}>
              {busy && <Spinner aria-hidden="true" />}
              {busy ? t('创建中…') : t('创建并填入')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
