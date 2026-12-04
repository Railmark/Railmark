import { Dropdown } from '@heroui/react/dropdown'
import { Ellipsis, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Requirement } from '../../lib/mygo'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent } from '../ui/tooltip'
import { DeleteRequirementDialog } from './delete-requirement-dialog'

export function RequirementMoreMenu({ requirement }: { requirement: Requirement }) {
  const [deleting, setDeleting] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  return (
    <>
      <Dropdown>
        <Tooltip>
          <Button ref={trigger} type="button" variant="ghost" size="icon-sm" aria-label="更多操作" className="text-muted-foreground">
            <Ellipsis aria-hidden="true" />
          </Button>
          <TooltipContent side="bottom">更多操作</TooltipContent>
        </Tooltip>
        <Dropdown.Popover placement="bottom end" className="z-50"
          UNSTABLE_portalContainer={typeof document === 'undefined' ? undefined : document.body}>
          <Dropdown.Menu aria-label="需求操作" onAction={key => { if (key === 'delete') setDeleting(true) }}>
            <Dropdown.Item id="delete" textValue="删除需求" variant="danger">
              <Trash2 aria-hidden="true" className="size-4" />删除需求
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {deleting && <DeleteRequirementDialog requirement={requirement} onClose={() => setDeleting(false)}
        restoreFocus={() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }) }} />}
    </>
  )
}
