'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { FolderGit2, GitBranch, Link2, RefreshCw, Unlink } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  beginBindingReview,
  changeBinding,
  discardBindingReview,
  isBindingReviewCurrent,
  listLocalDirectoriesForBinding,
  type LocalDirectoryOption,
} from '@/lib/cloud/local-git-bridge'
import { gitBindingKey } from '@/lib/cloud/git-remote'
import { bindingLabels, bindingReviewReason } from '@/lib/cloud/git-resolution'
import { generation, subscribeScope } from '@/lib/cloud/scope'
import type { Project } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ErrorLine } from '@/components/ui/form-parts'

type Choice = LocalDirectoryOption | 'off' | 'auto'
export function CloudLocalBindCard({ project }: { project: Project }) {
  const scope = useSyncExternalStore(subscribeScope, generation, () => 0)
  const reload = useWorkspace((s) => s.reload)
  const [options, setOptions] = useState<LocalDirectoryOption[]>([])
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [other, setOther] = useState<ReturnType<typeof beginBindingReview>>()
  const info = project.gitBinding
  const state = info?.state ?? 'unmatched'
  const prev = info?.previous
  const remote = project.canonicalRemote ?? ''
  const target = gitBindingKey(remote)
  const same = (row: LocalDirectoryOption) => !!target && gitBindingKey(row.directory.remote) === target
  const matching = options.filter(same)
  const others = options.filter((r) => !same(r))
  useEffect(() => () => {
    if (other) discardBindingReview(other)
  }, [other])

  function clearReview() {
    if (other) discardBindingReview(other)
    setOther(undefined)
  }

  useEffect(() => {
    let active = true
    setOther(undefined)
    listLocalDirectoriesForBinding()
      .then((rows) => {
        if (active) {
          setOptions(rows)
          setLoaded(true)
        }
      })
      .catch((e) => {
        if (active) setError(readableError(e))
      })
    return () => {
      active = false
    }
  }, [project, scope])
  async function update(choice?: Choice, review?: typeof other) {
    if (busy) return
    const token = generation()
    setBusy(true)
    if (review) setOther(undefined)
    else clearReview()
    setError('')
    try {
      if (choice) await changeBinding(project, choice, review)
      else await listLocalDirectoriesForBinding(true)
      if (token === generation()) await reload()
    } catch (e) {
      if (token === generation()) setError(readableError(e))
    } finally {
      setBusy(false)
    }
  }
  function candidate(row: LocalDirectoryOption) {
    const { directory: d, branch, projectName, identity, issue } = row
    const selected = !!identity && identity === info?.match?.identity
    const reason = bindingReviewReason(remote, d.remote)
    const reviewing = other && isBindingReviewCurrent(other, project, row)
    return (
      <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-2">
        <div className="min-w-0 flex-1 basis-48 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <FolderGit2 aria-hidden className="size-4 shrink-0 text-muted" />
            <strong className="font-medium">{projectName}</strong>
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-muted">
              <GitBranch aria-hidden className="size-3 shrink-0" />
              {branch || t('未检出分支')}
            </span>
          </div>
          <p className="select-text font-mono text-xs">{d.path}</p>
          {(issue || reason || d.remote !== project.canonicalRemote) && (
            <p className="select-text font-mono text-xs text-muted">{issue || d.remote || t('未配置 origin')}</p>
          )}
        </div>
        {selected && state === 'manual' ? (
          <span className="text-xs text-success-soft-foreground">{t('当前目录')}</span>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !!issue || !identity}
            aria-label={t('绑定 ') + d.path}
            onClick={() => {
              if (!reason) {
                void update(row)
                return
              }
              clearReview()
              setError('')
              setOther(beginBindingReview(project, row))
            }}
          >
            <Link2 />
            {selected ? t('固定此目录') : t('绑定此目录')}
          </Button>
        )}
        {reviewing && (
          <div className="basis-full space-y-2">
            <p className="text-warning-soft-foreground">{reason === 'scp' ? t('请核对百分号是否为实际路径的一部分。绑定后，Git 操作将作用于此目录。') : t('远端与团队项目不同。绑定后，Git 操作将作用于此目录。')}</p>
            <Button size="sm" disabled={busy} onClick={() => void update(row, other)}>
              {t('确认使用此目录')}
            </Button>
            <Button size="sm" variant="ghost" onClick={clearReview}>
              {t('取消')}
            </Button>
          </div>
        )}
      </li>
    )
  }
  return (
    <Card className="min-w-0 gap-2 rounded-xl border border-border p-3.5 text-xs wrap-anywhere shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{t('本机仓库')}</h3>
        <span role="status" className={state === 'stale' ? 'text-danger' : info?.match ? 'text-success' : 'text-muted'}>
          {info?.needsConfirmation && state !== 'off' ? t('远端地址待核对') : bindingLabels[state]}
        </span>
        <Button type="button" className="ms-auto" variant="ghost" size="xs" disabled={busy} onClick={() => void update()}>
          <RefreshCw />
          {t('重新检查')}
        </Button>
      </div>
      {state === 'stale' && prev?.mode === 'manual' && (
        <div className="space-y-1 rounded-lg bg-danger-soft p-2 text-danger-soft-foreground">
          <p>{prev.id?t('原目录') + ' '+(prev.path||'#'+prev.id):t('旧绑定缺少本机资料标识，请重新选择')}</p>
          {prev.remote && prev.remote !== project.canonicalRemote && <p className="font-mono">{prev.remote}</p>}
          <p>{t('目录或仓库身份已变化。重新选择前，Git 写操作已停用。')}</p>
        </div>
      )}
      {state === 'ambiguous' && <p>{t('以下目录指向同一远端。请选择要操作的副本。')}</p>}
      {state === 'off' && <p>{t('已停止自动匹配。团队项目和本机文件均保留。')}</p>}
      {state === 'unmatched' && !info?.needsConfirmation && <p>{t('未找到匹配的仓库。可从个人空间导入，或选择已有目录。')}</p>}
      {project.canonicalRemote && <p className="select-text text-muted">{t('团队远端')}　{project.canonicalRemote}</p>}
      <ErrorLine message={error || info?.issue || ''} />
      {matching.length > 0 && (
        <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-80' }}>
          <ul className="divide-y divide-separator">{matching.map(candidate)}</ul>
        </ScrollArea>
      )}
      {others.length > 0 && (
        <details open={info?.needsConfirmation || !matching.length || !!others.find((r) => r.identity === info?.match?.identity)}>
          <summary className="cursor-pointer py-1 text-muted">{t('其他本机目录 ·')} {others.length}</summary>
          <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-72' }}>
            <ul className="divide-y divide-separator">{others.map(candidate)}</ul>
          </ScrollArea>
        </details>
      )}
      {loaded && !options.length && <p className="text-muted">{t('个人空间尚未导入仓库。')}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-2">
        {state !== 'off' && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void update('off')}>
            <Unlink />
            {t('不绑定本机目录')}
          </Button>
        )}
        {['off', 'manual', 'stale'].includes(state) && (
          <Button size="xs" variant="outline" disabled={busy} onClick={() => void update('auto')}>
            {t('恢复自动匹配')}
          </Button>
        )}
        <span className="text-muted">{t('仅对当前账号、团队和设备生效')}</span>
      </div>
    </Card>
  )
}
