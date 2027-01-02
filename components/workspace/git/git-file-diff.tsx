import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { GitOps, type GitFilePatch } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { OverflowTip } from '@/components/ui/tip'
import { GitScrollArea } from './git-scroll-area'
import type { GitLineCount } from './git-commit-files'

const GitPatchView = lazy(() => import('./git-patch-view'))

function PatchLoading() {
  return (
    <ContentSkeleton rows={8} label={t('正在读取文件差异…')} />
  )
}

export function GitFileDiff({ directoryId, hash, index, path, header, showContext, viewType = 'unified', onCount }: {
  directoryId: number
  hash: string
  index: number
  path: string
  header?: ReactNode
  showContext?: boolean
  viewType?: 'split' | 'unified'
  onCount?: (count: GitLineCount) => void
}) {
  const [data, setData] = useState<GitFilePatch>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setError('')
    GitOps.gitFilePatch(directoryId, hash, index).then(result => {
      if (active) setData(result)
    }).catch(error => {
      if (active) setError(readableError(error))
    })
    return () => { active = false }
  }, [directoryId, hash, index, attempt])

  return (
    <section aria-label={t('{0} 的差异', path)} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header !== undefined ? header : <OverflowTip as="h4" className="hidden shrink-0 truncate border-b bg-default/25 px-2.5 py-1.5 font-mono font-medium @min-[32rem]/git-details:block">{path}</OverflowTip>}
      <GitScrollArea horizontal className="flex-1 select-text"
        viewportProps={{ tabIndex: 0, role: 'region', 'aria-label': t('文件差异内容') }}>
        {error && (
          <div className="space-y-2 p-2">
            <ErrorLine message={error} />
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>
          </div>
        )}
        {!data && !error && <PatchLoading />}
        {data?.issue && <p className="p-2 text-muted-foreground">{data.issue}</p>}
        {data && !data.issue && (
          data.patch ? (
            <Suspense fallback={<PatchLoading />}>
              <GitPatchView patch={data.patch} showContext={showContext ?? Boolean(header)} viewType={viewType} onCount={onCount} />
            </Suspense>
          ) : <p className="p-2 text-muted-foreground">{t('此文件没有文本差异')}</p>
        )}
      </GitScrollArea>
    </section>
  )
}
