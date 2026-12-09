import { Table } from '@heroui/react/table'
import { VERSION_HEALTHS } from '../../../lib/constants'
import type { Requirement, Version } from '../../../lib/mygo'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Badge } from '../../ui/badge'
import { Progress } from '../../ui/progress'
import { VersionStatus } from '../shared/status'

export function DashboardVersions({ versions, requirements, onVersion }: {
  versions: Version[]
  requirements: Requirement[]
  onVersion: (id: number) => void
}) {
  const byVersion = Map.groupBy(topLevelRequirements(requirements), item => item.versionId)
  return (
    <section aria-labelledby="dashboard-versions" className="min-w-0">
      <h2 id="dashboard-versions" className="mb-2 text-sm font-medium">版本进度</h2>
      <Table>
        <Table.ScrollContainer>
          <Table.Content aria-label="版本进度" className="min-w-[33rem] table-fixed">
            <Table.Header>
              <Table.Column isRowHeader>版本</Table.Column>
              <Table.Column className="w-24">状态</Table.Column>
              <Table.Column className="w-1/5">关联项目</Table.Column>
              <Table.Column className="w-1/5">需求进度</Table.Column>
              <Table.Column className="w-28">发布日期</Table.Column>
            </Table.Header>
            <Table.Body renderEmptyState={() => '新建版本后，即可添加需求和关联本地项目。'}>
              {versions.map(version => {
                const items = byVersion.get(version.id) ?? []
                const total = items.length
                const done = items.filter(item => item.state === 'done').length
                const projects = [...new Map(items.flatMap(item =>
                  item.projects.map(project => [project.projectId, project.projectName] as const),
                )).values()].join('、')
                return (
                  <Table.Row id={version.id} key={version.id} textValue={version.name}
                    className="cursor-pointer" onAction={() => onVersion(version.id)}>
                    <Table.Cell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium wrap-anywhere">{version.name}</span>
                        {version.health && version.health !== 'on_track' && (
                          <Badge variant={version.health === 'off_track' ? 'destructive' : 'outline'} className="text-xs">
                            {VERSION_HEALTHS.find(item => item.id === version.health)?.label}
                          </Badge>
                        )}
                      </div>
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap"><VersionStatus state={version.state} /></Table.Cell>
                    <Table.Cell>
                      {projects ? <span className="line-clamp-2 wrap-anywhere" title={projects}>{projects}</span>
                        : <span className="text-muted">未关联</span>}
                    </Table.Cell>
                    <Table.Cell className="text-xs text-muted">
                      {total > 0 ? (
                        <div className="flex items-center gap-2">
                          <span aria-hidden="true" className="whitespace-nowrap tabular-nums">{done} / {total}</span>
                          <Progress size="sm" className="min-w-0 max-w-16 flex-1 gap-0"
                            aria-label={`${version.name} 需求完成进度`} valueLabel={`${done} / ${total} 已完成`}
                            value={done} maxValue={total} />
                        </div>
                      ) : '暂无需求'}
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap tabular-nums">{version.releaseDate || '未安排'}</Table.Cell>
                  </Table.Row>
                )
              })}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </section>
  )
}
