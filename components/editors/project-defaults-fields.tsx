'use client'

import { Card } from '../ui/card'
import { Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { OptionSelect } from '../ui/option-select'
import { PresetComboBox, type PresetOption } from '../ui/preset-combo-box'

const groupOptions = [
  { value: 'none', label: '不指定' },
  { value: 'frontend', label: '前端' },
  { value: 'backend', label: '后端' },
] as const

const prefixOptions: PresetOption[] = [
  { id: 'feat/', label: 'feat/', hint: '新功能开发分支' },
  { id: 'fix/', label: 'fix/', hint: '缺陷修复分支' },
  { id: 'feat/RM-', label: 'feat/RM-', hint: '带需求编号前缀' },
]

export function ProjectDefaultsFields({
  defaultGroup,
  defaultBaseBranch,
  branchPrefix,
  verifyCommand,
  verifyCandidates,
  onGroupChange,
  onBaseBranchChange,
  onPrefixChange,
  onVerifyCommandChange,
}: {
  defaultGroup: string
  defaultBaseBranch: string
  branchPrefix: string
  verifyCommand: string
  verifyCandidates: string[]
  onGroupChange: (value: string) => void
  onBaseBranchChange: (value: string) => void
  onPrefixChange: (value: string) => void
  onVerifyCommandChange: (value: string) => void
}) {
  const trimmedPrefix = branchPrefix.trim()
  const prefixDescription = trimmedPrefix
    ? <>新建分支时自动预填，如 <code className="font-mono text-foreground">{trimmedPrefix}login</code>；确认导入不会创建分支。</>
    : '仅在需求里点「新建分支」时自动预填前缀，确认导入不会立刻创建分支。'

  const verifyOptions: PresetOption[] = verifyCandidates.map(cmd => ({
    id: cmd,
    label: cmd,
    hint: cmd.startsWith('go ') ? '探测自 Go 模块' : '探测自 package.json',
  }))

  return (
    <Card variant="default" aria-label="默认交付约定" className="gap-3.5 border border-border/70 p-4 shadow-none">
      <div className="space-y-0.5">
        <h3 className="text-sm font-semibold">默认交付约定</h3>
        <p className="text-xs text-muted">仅保存为项目默认配置，确认导入不会修改或创建本地 Git 分支。</p>
      </div>
      <Field
        id="project-default-group"
        label="默认归属分组"
        description="新建需求关联前端或后端目录时，会优先推荐对应分组的项目。">
        <OptionSelect
          id="project-default-group"
          className="w-full"
          value={defaultGroup || 'none'}
          options={groupOptions}
          onChange={value => onGroupChange(value === 'none' ? '' : value)}
        />
      </Field>
      <Field
        id="project-base-branch"
        label="默认基准分支"
        description="切新分支的起点与合入主干（如 master / main），用于冲突预检和未合并统计。">
        <Input id="project-base-branch" aria-describedby="project-base-branch-description"
          placeholder="如 main / master" className="font-mono"
          value={defaultBaseBranch} onChange={event => onBaseBranchChange(event.target.value)} />
      </Field>
      <PresetComboBox
        id="project-branch-prefix"
        label="默认分支前缀"
        description={prefixDescription}
        placeholder="如 feat/（可自由输入或点右侧选择）"
        value={branchPrefix}
        options={prefixOptions}
        inputClassName="font-mono"
        onChange={onPrefixChange}
      />
      {verifyOptions.length > 0 ? (
        <PresetComboBox
          id="project-verify-command"
          label="默认校验命令"
          description={`用于提测前一键自检或自动化校验；已探测到 ${verifyOptions.length} 条脚本，点右侧可切换。`}
          placeholder="如 npm run ci 或 go test ./..."
          value={verifyCommand}
          options={verifyOptions}
          inputClassName="font-mono"
          onChange={onVerifyCommandChange}
        />
      ) : (
        <Field
          id="project-verify-command"
          label="默认校验命令"
          description="用于提测前一键自检或后续自动化校验。">
          <Input id="project-verify-command" aria-describedby="project-verify-command-description"
            placeholder="如 npm run ci 或 go test ./..." className="font-mono"
            value={verifyCommand} onChange={event => onVerifyCommandChange(event.target.value)} />
        </Field>
      )}
    </Card>
  )
}
