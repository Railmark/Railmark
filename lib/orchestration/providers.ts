// Execution capabilities differ from the broader list of configurable Bot engines.
export function canEditWorkflow(provider = 'codex') {
  return ['codex', 'claude', 'antigravity'].includes(provider)
}

export function canDraftWorkflow(provider = 'codex') {
  return canEditWorkflow(provider) || provider === 'grok'
}
