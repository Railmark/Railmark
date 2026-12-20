import { t } from '../../../lib/i18n'
import { ExternalLink, FileText } from 'lucide-react'
import { useState } from 'react'
import { openExternalUrl } from '../../../lib/cloud/runtime'
import type { Requirement } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { EmptyPanel } from '../shared/empty-panel'

export function RequirementContent({ requirement, onEdit }: { requirement: Requirement, onEdit?: () => void }) {
  const [error, setError] = useState('')
  const content = [
    [t('需求背景'), requirement.background],
    [t('实现逻辑'), requirement.implementation],
    [t('交付范围'), requirement.scope],
    [t('验收条件'), requirement.acceptance],
  ]
  const hasContent = content.some(([, value]) => value.trim())

  return (
    <>
      {hasContent ? (
        <dl className="space-y-3">
          {content.filter(([, value]) => value.trim()).map(([label, value]) => (
            <div key={label}>
              <dt className="mb-0.5 text-xs font-medium text-muted">{label}</dt>
              <dd className="rm-prose max-w-[82ch] text-sm leading-relaxed whitespace-pre-wrap text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <EmptyPanel
          variant="inline"
          icon={<FileText aria-hidden="true" className="size-4" />}
          title={t('暂无需求说明')}
          body={t('可补充需求背景、实现逻辑、交付范围与验收条件。')}
          action={onEdit && (
            <Button type="button" size="sm" variant="outline" onClick={onEdit}>{t('补充需求内容')}</Button>
          )}
        />
      )}
      {requirement.sourceUrl && (
        <div className="pt-2">
          <Button type="button" variant="outline" size="sm"
            onClick={() => { setError(''); void openExternalUrl(requirement.sourceUrl).catch(problem => setError(readableError(problem))) }}>
            <ExternalLink />{t('打开原始需求')}
          </Button>
        </div>
      )}
      <ErrorLine message={error} />
    </>
  )
}
