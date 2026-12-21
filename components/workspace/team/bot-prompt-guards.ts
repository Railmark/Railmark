import { t } from '@/lib/i18n'
export interface PromptGuardPreset {
  id: string
  label: string
  matchKey: string
  text: string
}

export const PROMPT_GUARD_PRESETS: readonly PromptGuardPreset[] = [
  {
    id: 'in-own-words',
    get label() { return t('先复述再动手') },
    matchKey: '复述',
    text: '动手前先用自己的话复述目标、影响范围与非目标边界，确认无歧义后再执行。',
  },
  {
    id: 'prove-it-works',
    get label() { return t('实跑校验再交付') },
    matchKey: '实跑校验',
    text: '交付前必须实际运行类型检查、测试与构建并贴出关键输出，严禁凭印象断言通过。',
  },
  {
    id: 'grill-code-first',
    get label() { return t('先查代码再追问') },
    matchKey: '先查代码',
    text: '凡仓库可查证的事实先直接读代码核实，仅对产品取舍沿决策树追问并给出推荐默认项。',
  },
  {
    id: 'vertical-slices',
    get label() { return t('纵向切片 HITL/AFK') },
    matchKey: '纵向切片',
    text: '按端到端可独立验收的纵向切片拆解任务，并标明人工确认（HITL）与自动执行（AFK）边界。',
  },
  {
    id: 'tdd-cycle',
    get label() { return t('TDD 红绿重构') },
    matchKey: '红绿重构',
    text: '严格按红绿重构（RED → GREEN → REFACTOR）推进，先写失败测试锁定契约再写最小实现。',
  },
  {
    id: 'dual-axis-verdict',
    get label() { return t('双轴严审 + 裁决') },
    matchKey: 'PASS / CONTESTED / REJECT',
    text: '按规格契合与工程规范双轴审查，输出 PASS / CONTESTED / REJECT 裁决，打回必附文件路径与定位信息。',
  },
  {
    id: 'minimal-diff-300',
    get label() { return t('300 行红线 & 禁改测试') },
    matchKey: '300 行',
    text: '严守单文件 300 行上限与最小化修改，严禁删改或跳过现有测试、放宽 lint 来掩盖失败。',
  },
  {
    id: 'git-safety-rails',
    get label() { return t('禁止越权 & 输出清单') },
    matchKey: 'git push',
    text: '未经确认禁止执行 git push、git reset --hard 或越权改无关代码，结束后输出改动文件清单。',
  },
]

const GUARD_SECTION_HEADING = '## 硬性红线'

export function isGuardIncluded(prompt: string, guard: PromptGuardPreset): boolean {
  return prompt.includes(guard.text) || prompt.includes(guard.matchKey)
}

export function toggleGuardInPrompt(prompt: string, guard: PromptGuardPreset): string {
  const normalized = prompt.replace(/\r\n/g, '\n')
  if (isGuardIncluded(normalized, guard)) {
    const bulletLine = `- ${guard.text}`
    let lines = normalized.split('\n')
    const hadExactLine = lines.some(line => line.trim() === bulletLine || line.trim() === guard.text)
    if (hadExactLine) {
      lines = lines.filter(line => line.trim() !== bulletLine && line.trim() !== guard.text)
      lines = removeEmptyGuardSection(lines)
      return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
    }
    const replaced = normalized
      .replace(guard.text, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    return removeEmptyGuardSection(replaced.split('\n')).join('\n').trim()
  }

  const bulletLine = `- ${guard.text}`
  const trimmed = normalized.trim()
  if (!trimmed) {
    return `${GUARD_SECTION_HEADING}\n${bulletLine}`
  }

  const lines = trimmed.split('\n')
  const headingIdx = lines.findIndex(line => line.trim() === GUARD_SECTION_HEADING)
  if (headingIdx >= 0) {
    let insertIdx = headingIdx + 1
    while (insertIdx < lines.length && !/^##\s+/.test(lines[insertIdx].trim())) {
      insertIdx += 1
    }
    while (insertIdx > headingIdx + 1 && lines[insertIdx - 1].trim() === '') {
      insertIdx -= 1
    }
    lines.splice(insertIdx, 0, bulletLine)
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  }

  return `${trimmed}\n\n${GUARD_SECTION_HEADING}\n${bulletLine}`
}

function removeEmptyGuardSection(lines: string[]): string[] {
  const headingIdx = lines.findIndex(line => line.trim() === GUARD_SECTION_HEADING)
  if (headingIdx < 0) return lines
  let endIdx = headingIdx + 1
  let hasContent = false
  while (endIdx < lines.length && !/^##\s+/.test(lines[endIdx].trim())) {
    if (lines[endIdx].trim()) hasContent = true
    endIdx += 1
  }
  if (hasContent) return lines
  const next = [...lines]
  next.splice(headingIdx, endIdx - headingIdx)
  return next
}
