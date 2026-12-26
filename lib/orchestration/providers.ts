// Execution capabilities differ from the broader list of configurable Bot engines.
export function canEditWorkflow(provider = 'codex') {
  return ['codex', 'claude', 'antigravity', 'pi', 'api:openai', 'api:anthropic', 'api:gemini', 'api:grok', 'api:custom'].includes(provider)
}

export function canDraftWorkflow(provider = 'codex') {
  return canEditWorkflow(provider) || provider === 'grok'
}
