import { expect, it } from 'vitest'
import { fromDelivery, fromPreview } from '../../components/editors/link-draft'

it('removing unbound project 7 keeps project 8 in the same group before and after reopening', () => {
  const links = [7, 8].map(projectId => fromPreview({
    projectId, name: '支付', path: '', directoryId: 0, remote: '', branch: '',
  }, 'frontend'))
  for (const rows of [links, links.map(link => fromDelivery({ ...link, conflicts: [] }))]) {
    expect(rows.filter(row => row.draftId !== rows[0].draftId).map(row => row.projectId)).toEqual([8])
  }
})
