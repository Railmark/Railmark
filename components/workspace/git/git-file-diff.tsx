import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { GitOps, type GitFilePatch } from '../../../lib/mygo-git'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'
import { GitScrollArea } from './git-scroll-area'
import type { GitLineCount } from './git-commit-files'

const GitPatchView = lazy(() => import('./git-patch-view'))

function PatchLoading() {
  return (
    <p role="status" className="flex items-center gap-1.5 p-2 text-muted-foreground">
      <Spinner aria-hidden="true" />正在读取文件差异…
    </p>
  )
}

export function GitFileDiff({ directoryId, hash, index, path, header, onCount }: {
  directoryId: number
  hash: string
  index: number
  path: string
  header?: ReactNode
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
    <section aria-label={`${path} 的差异`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header ?? <h4 className="hidden shrink-0 truncate border-b bg-default/25 px-2.5 py-1.5 font-mono font-medium @min-[32rem]/git-details:block" title={path}>{path}</h4>}
      <GitScrollArea horizontal className="flex-1 select-text"
        viewportProps={{ tabIndex: 0, role: 'region', 'aria-label': '文件差异内容' }}>
        {error && (
          <div className="space-y-2 p-2">
            <ErrorLine message={error} />
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(value => value + 1)}>重试</Button>
          </div>
        )}
        {!data && !error && <PatchLoading />}
        {data?.issue && <p className="p-2 text-muted-foreground">{data.issue}</p>}
        {data && !data.issue && (
          data.patch ? (
            <Suspense fallback={<PatchLoading />}>
              <GitPatchView patch={data.patch} showContext={!!header} onCount={onCount} />
            </Suspense>
          ) : <p className="p-2 text-muted-foreground">此文件没有文本差异</p>
        )}
      </GitScrollArea>
    </section>
  )
}
