export function completeEvidence(value: string, count: number) {
  if (count <= 1) return !!value.trim()
  const blocks = value.trim().split(/^\[(\d+)\][ \t]*/m)
  return !blocks[0] && blocks.length === count * 2 + 1 &&
    Array.from({ length: count }, (_, i) =>
      blocks[i * 2 + 1] === String(i + 1) && !!blocks[i * 2 + 2].trim()).every(Boolean)
}
