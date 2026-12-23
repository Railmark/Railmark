import { encodeHandoffSource } from '../planning/handoff'

// Formatting and the storage order of children are not signing inputs. Never
// fill absent legacy fields from live requirements when comparing a signature.
export function sameSignedSnapshot(a: string, b: string): boolean {
  if (a === b) return true
  const normalize = (raw: string) => {
    const src = JSON.parse(raw) as Parameters<typeof encodeHandoffSource>[0]
    const fields = ['title', 'implementation', 'scope', 'acceptance']
    if (!src || !Array.isArray(src.children) || Object.keys(src).some(k => !fields.includes(k) && k !== 'children') ||
      src.children.some(c => !Number.isSafeInteger(c?.id) || Object.keys(c).some(k => !fields.includes(k) && k !== 'id'))) return undefined
    return encodeHandoffSource(src)
  }
  try { const source = normalize(a); return source !== undefined && source === normalize(b) } catch { return false }
}
