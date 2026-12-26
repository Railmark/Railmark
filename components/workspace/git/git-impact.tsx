import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import type { GitRequest } from '@/lib/types'

export function GitImpact({ request, branch }: { request: GitRequest; branch: string }) {
  const data = useWorkspace((s) => s.data)
  const versions = new Map(data?.versions.map((v) => [v.id, v.name]))
  const affected =
    data?.requirements.filter((r) =>
      r.projects.some((link) => link.directoryId === request.directoryId && link.path === request.path),
    ) ?? []
  return (
    <div className="min-w-0 space-y-1 border-b px-3 py-2 text-xs wrap-anywhere">
      <p className="select-text">
        <strong>{request.name}</strong> · <code>{branch || t('分离 HEAD')}</code>　
        <span className="text-muted">{request.path}</span>
      </p>
      {!!affected.length && (
        <details>
          <summary className="cursor-pointer text-muted">
            {t('此目录关联')} {affected.length} {t('条需求 ·')}{' '}
            {affected
              .slice(0, 2)
              .map((r) => [versions.get(r.versionId) || t('待排期'), r.key].join(' / '))
              .join('、')}
          </summary>
          <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-28' }}>
            <ul className="py-1">
              {affected.map((r) => (
                <li key={r.id}>
                  {versions.get(r.versionId) || t('待排期')} · {r.key} {r.title} ·{' '}
                  {r.projects
                    .filter((link) => link.directoryId === request.directoryId)
                    .map((p) => p.branch || t('未绑定分支'))
                    .join('、')}
                </li>
              ))}
            </ul>
          </ScrollArea>
        </details>
      )}
    </div>
  )
}
