const PENDING_INVITE_KEY = 'railmark.pending_invite.v1'

export function capturePendingInviteFromUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    const url = new URL(window.location.href)
    const token = url.searchParams.get('invite')?.trim() ?? ''
    if (token) {
      window.sessionStorage.setItem(PENDING_INVITE_KEY, token)
      url.searchParams.delete('invite')
      const next = `${url.pathname}${url.search}${url.hash}`
      window.history.replaceState(null, '', next)
      return token
    }
    return window.sessionStorage.getItem(PENDING_INVITE_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function clearPendingInvite(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_KEY)
  } catch {
    // ignore storage errors in restricted contexts
  }
}
