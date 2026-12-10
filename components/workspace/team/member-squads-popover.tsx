'use client'

import { Checkbox } from '@heroui/react/checkbox'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamActor } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'

export function MemberSquadsPopover({ member, disabled = false }: {
  member: TeamActor
  disabled?: boolean
}) {
  const { squads, toggleSquadActor } = useTeamStore()
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState<number>()
  const [error, setError] = useState('')

  if (!squads.length) return null

  async function toggle(squadId: number): Promise<void> {
    if (busyId !== undefined) return
    setBusyId(squadId)
    setError('')
    try {
      await toggleSquadActor(squadId, member.id)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusyId(undefined)
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setError('') }}>
      <PopoverTrigger>
        <Button type="button" size="xs" variant="ghost" disabled={disabled}
          aria-label={`调整 ${member.displayName} 所属小团队`}
          className="h-6 px-1.5 text-[11px] text-muted hover:text-foreground">
          <Plus aria-hidden="true" className="size-3" />编入团队
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" sideOffset={6} collisionPadding={8} className="w-64 p-3">
        <div className="space-y-2">
          <PopoverTitle className="text-xs font-semibold">{member.displayName} 的小团队</PopoverTitle>
          <div className="space-y-1">
            {squads.map(sq => (
              <Checkbox
                key={sq.id}
                isSelected={sq.actorIds.includes(member.id)}
                isDisabled={busyId === sq.id}
                onChange={() => void toggle(sq.id)}
                className="w-full"
              >
                <Checkbox.Content className="w-full gap-2 rounded-lg px-1.5 py-1 hover:bg-default/50">
                  <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                  <span className="font-mono text-[11px] text-accent">{sq.issuePrefix}</span>
                  <span className="truncate text-xs">{sq.name}</span>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
          <ErrorLine message={error} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
