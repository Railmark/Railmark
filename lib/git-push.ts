// Display and editing hints only. The confirmed refspec comes exclusively from GitOps.PreparePush.
export function plannedTarget(source: string, raw: string) {
  const value = raw.trim()
  if (!value) return source.replace(/^refs\/heads\//, '')
  if (value.startsWith('refs/heads/')) return value.slice(11)
  if (value.startsWith('refs/remotes/origin/')) return value.slice(20)
  if (/^(origin\/|refs\/|[+-])|[:*?\s]/.test(value)) return ''
  return value
}

export function compareBranch(source: string, target: string, refs: { ref: string }[]) {
  const name = plannedTarget(source, target)
  return source && name && refs.some((row) => row.ref === 'refs/remotes/origin/' + name) ? name : ''
}
