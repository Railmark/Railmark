import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Tip } from '@/components/ui/tip'
import { ListChecks } from 'lucide-react'
import type { Requirement } from '@/lib/mygo'

export function SubIssueProgress({ subIssues }: { subIssues: Requirement[] }) {
  if (!subIssues.length) return null
  const done = subIssues.filter(item => item.state === 'done').length
  return (
    <Tip content={t('子任务完成 {0} / {1}', done, subIssues.length)}>
      <Chip size="sm" variant="soft">
        <ListChecks aria-hidden="true" className="size-3 shrink-0" />
        <Chip.Label className="tabular-nums">{done} / {subIssues.length}</Chip.Label>
      </Chip>
    </Tip>
  )
}
