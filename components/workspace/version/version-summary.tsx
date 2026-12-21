import { t } from '@/lib/i18n'
import { AlertTriangle } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { Toggle } from '@/components/ui/toggle'

interface VersionSummaryProps {
  total: number
  done: number
  subTotal: number
  subDone: number
  issues: number
  affectedRequirements: number
  unmerged: number
  showIssues: boolean
  onIssues: (value: boolean) => void
}

export function VersionSummary({ total, done, subTotal, subDone, issues, affectedRequirements, unmerged, showIssues, onIssues }: VersionSummaryProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      <span className="whitespace-nowrap">
        <span className="font-medium tabular-nums text-foreground">{total}</span> {t('条需求')}
      </span>
      {total > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            {t('已完成')} <span className="font-medium tabular-nums text-foreground">{done}</span>
          </span>
          <Progress aria-label={t('版本完成进度')} className="w-16" value={done * 100 / total} />
        </>
      )}
      {subTotal > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            {t('子任务')} <span className="font-medium tabular-nums text-foreground">{subDone}/{subTotal}</span>
          </span>
        </>
      )}
      {(issues > 0 || showIssues) && (
        <Toggle size="sm" pressed={showIssues} onPressedChange={onIssues} title={t('仅看 Git 异常')}
          className="text-danger hover:text-danger">
          <AlertTriangle aria-hidden="true" className="size-3.5" />{issues} {t('个异常项目')}
          {affectedRequirements > 0 && <span className="text-muted">{t('· 影响')} {affectedRequirements} {t('条需求')}</span>}
        </Toggle>
      )}
      {unmerged > 0 && (
        <span className="whitespace-nowrap">
          <span className="font-medium tabular-nums text-foreground">{unmerged}</span> {t('个项目未合并')}
        </span>
      )}
    </div>
  )
}
