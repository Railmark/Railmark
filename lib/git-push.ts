// Strip one namespace only. A local branch named origin/main stays literal.
export function mergeBaseName(raw: string) {
  const value = raw.trim()
  if (value.startsWith('refs/heads/')) return value.slice(11)
  if (value.startsWith('refs/remotes/origin/')) return value.slice(20)
  return value.startsWith('refs/') ? '' : value.replace(/^origin\//, '')
}

// Display and editing hints only. The confirmed refspec comes exclusively from GitOps.PreparePush.
export function plannedTarget(source: string, raw: string) {
  const value = raw.trim()
  if (!value) return source.replace(/^refs\/heads\//, '')
  if (value.startsWith('refs/heads/')) return value.slice(11)
  if (value.startsWith('refs/remotes/origin/')) return value.slice(20)
  if (/^(origin\/|refs\/|[+-])|[:*?\s]/.test(value)) return ''
  return value
}

export function compareBranch(source: string, target: string, refs: { ref: string; oid?: string }[]) {
  const name = plannedTarget(source, target)
  if (!source || !name) return ''
  const oid = refs.find(row => row.ref === 'refs/heads/' + source.replace(/^refs\/heads\//, ''))?.oid
  if (!oid || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) return ''
  return refs.some(row => row.ref === 'refs/remotes/origin/' + name && row.oid === oid) ? name : ''
}
