import assert from 'node:assert/strict'

// Comments, handoffs and planning links deliberately prevent cascading business deletes.
// Only remove rows for the exact team id and randomized name returned by this run.
export async function cleanTeam(admin, id, name, owner) {
  assert.match(name, /^rm-e2e-[a-f0-9-]{36}-[ab]$/)
  const team = () => admin.from('teams')
  const {data} = await team().select('id').eq('id',id).eq('name',name).single().throwOnError()
  assert.equal(data.id,id)
  for(const table of ['discussion_notifications','requirement_comments','handoff_events','business_line_versions']) {
    await admin.from(table).delete().eq('team_id',id).throwOnError()
  }
  const rows = async table => (await admin.from(table).select('*').eq('team_id', id).throwOnError()).data
  const [issues, logs, deliveries] = await Promise.all(['requirements', 'requirement_logs', 'deliveries'].map(rows))
  for (const issue of issues) {
    const count = items => items.filter(x => x.requirement_id === issue.id).length
    const input = {id: issue.id, revision: issue.revision, logs: count(logs), deliveries: count(deliveries)}
    await owner.rpc('workspace_command', {p_team_id: id, p_expected: null, p_key: crypto.randomUUID(),
      p_cmd: {kind: 'deleteIssue', input}}).throwOnError()
  }
  const deleted = await team().delete().eq('id',id).eq('name',name).select('id').throwOnError()
  assert.equal(deleted.data.length,1)
}
