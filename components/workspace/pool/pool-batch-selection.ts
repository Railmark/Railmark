// The table only mounts a page of the results. A row event replaces that page,
// whereas the header and footer operate on every eligible result of the filter.
export function updateBatchSelection(
  checked: ReadonlySet<number> | undefined,
  scope: readonly number[],
  selected: boolean | ReadonlySet<number>,
) {
  const next = new Set(checked)
  for (const id of scope) {
    if (typeof selected === 'boolean' ? selected : selected.has(id)) next.add(id)
    else next.delete(id)
  }
  return next
}
