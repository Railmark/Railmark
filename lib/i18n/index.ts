import english from './en.json'

export function resolveLocale(preferences: readonly string[], desktop?: string) {
  for (const tag of desktop ? [desktop, ...preferences] : preferences) {
    const language = tag.trim().split(/[-_]/, 1)[0].toLowerCase()
    if (language === 'zh') return 'zh-CN'
    if (language === 'en') return 'en-US'
  }
  return 'en-US'
}

// Take one snapshot per launch. Never reload a workspace with unsaved edits.
function startupLocale() {
  if (typeof window === 'undefined') return 'zh-CN'
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  return resolveLocale(languages, window.mygo?.locale)
}

export const appLocale = startupLocale()

type Message = keyof typeof english
const singular: Partial<Record<Message, string>> = {
  '{0} 个提交未合入': '{0} unmerged commit',
  '{0} 项检查失败（按目录和原因合并）': '{0} check failed (grouped by folder and cause)',
  '{0} 个项目有未提交改动': '{0} project with uncommitted changes',
  '{0} 个项目未合入': '{0} project with unmerged commits',
  '{0} 项检查失败': '{0} check failed',
  '{0} 个项目有 Git 异常': '{0} project with Git issues',
  '已取消暂存 {0} 个文件': 'Unstaged {0} file',
  '已暂存 {0} 个文件': 'Staged {0} file',
  '提交整个暂存区 · {0} 个文件': 'Commit all staged changes · {0} file',
  '{0} 个项目': '{0} project',
  '{0} 个版本': '{0} version',
  '{0} 个进行中版本': '{0} active version',
  '{0} 个目录': '{0} folder',
  '{0} 位成员': '{0} member',
  '{0} 项': '{0} item',
  '{0} 项需求': '{0} issue',
  '{0} 条业务线': '{0} stream',
  '{0} 条主需求': '{0} parent issue',
  '{0} 条子任务': '{0} subtask',
  '{0} 个版本暂无需求，查看版本列表': 'One version has no issues. View versions',
  '当前范围的 {0} 个版本暂无需求，添加需求后会按业务线显示。': 'One version has no issues. Add issues to see it by workstream.',
  '超出 {0} 天': '{0} day late',
  '查看全部 {0} 项需求，{1}': 'View the issue for {1}',
  '还有 {0} 项未完成，查看全部需求': '{0} more open issue, view all',
  '推送 {0} 个提交': 'Push {0} commit',
  '{0} 项未提交改动': '{0} uncommitted change',
}

// Chinese source strings double as checked message keys. Interpolate once so
// user text (even braces and dollar signs) never becomes part of the template.
export function t(key: Message, ...args: unknown[]): string {
  const one = args[0] === 1 ? singular[key] : undefined
  const message = appLocale === 'zh-CN' ? key : one ?? english[key]
  return args.length ? message.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : message
}

// Translate known, complete validation errors from native and cloud adapters.
// Keep diagnostics with paths, command output or identifiers intact.
export function displayError(message: string) {
  if (appLocale === 'zh-CN' || !Object.hasOwn(english, message) || message.includes('{')) return message
  return english[message as Message]
}
