// Use the same token boundary in the composer, history and dispatch path.
export function matchesToken(afterAt: string, token: string) {
  return !!token && afterAt.startsWith(token) && !/[\w/-]/.test(afterAt[token.length] ?? '')
}
