'use client'

import { t } from '../../../lib/i18n'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { useAsyncAction } from '../shared/use-async-action'

export function ReloadPlanning() {
  const { busy, run, error } = useAsyncAction()
  const reload = useWorkspace(state => state.reload)
  return (
    <>
      <Button type="button" size="xs" variant="outline" disabled={busy} isPending={busy} onClick={() => void run(reload)}>
        {t('读取最新规划')}
      </Button>
      <ErrorLine message={error} />
    </>
  )
}
