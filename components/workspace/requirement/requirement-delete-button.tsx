import { t } from '../../../lib/i18n'
import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Requirement } from '../../../lib/mygo'
import { ProjectIconAction } from '../shared/project-icon-action'
import { DeleteRequirementDialog } from './delete-requirement-dialog'

export function RequirementDeleteButton({ requirement }: { requirement: Requirement }) {
  const [deleting, setDeleting] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  return (
    <>
      <ProjectIconAction ref={trigger} label={t('删除需求')} tooltipSide="bottom" className="text-muted-foreground"
        onClick={() => setDeleting(true)}>
        <Trash2 aria-hidden="true" />
      </ProjectIconAction>
      {deleting && <DeleteRequirementDialog requirement={requirement} onClose={() => setDeleting(false)}
        restoreFocus={() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }) }} />}
    </>
  )
}
