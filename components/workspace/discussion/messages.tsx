import { Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { usePersonalMessages } from '../inbox/provider'

export function Messages() {
  const inbox = usePersonalMessages()
  if (!inbox) return null
  const count = inbox.counts.unread
  return <Button variant="ghost" size="xs" onClick={inbox.open}
    aria-label={inbox.loading || inbox.problems.length ? t('收件箱，计数同步中') : t('收件箱，{0} 条未读', count)}>
    <Bell />
    {count > 0 && <span className="text-accent-soft-foreground">{count}</span>}
  </Button>
}
