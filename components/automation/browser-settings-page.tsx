'use client'

import { Alert } from '@heroui/react/alert'
import { ArrowLeft, Globe, RefreshCw } from 'lucide-react'
import { ProjectIconAction } from '../workspace/shared/project-icon-action'
import { browserSettingsHeadingId } from '../workspace/shell/use-ai-settings-route'
import { Button } from '../ui/button'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { useAutomationConfiguration } from './automation-settings-state'
import { EgoStatus, egoState } from './ego-status'

const installSteps = [
  '在这台 Mac 上安装 Ego Lite 应用。',
  '打开 Ego Lite 并完成首次引导，它会安装 ego-browser 命令。',
  '在 Ego Lite 里登录需要读取的网站，例如云效。',
  '回到这里点「重新检测」。',
]

export function BrowserSettingsPage({ onBack }: { onBack: () => void }) {
  const { capabilities, detecting, detectionError, detect, providerLabel } = useAutomationConfiguration()
  const state = egoState({ ego: capabilities?.ego, detecting, error: detectionError })
  const cli = providerLabel || '默认 CLI'

  return (
    <section aria-labelledby={browserSettingsHeadingId} className="max-w-176 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
      <header className="mb-6 flex items-start gap-2">
        <ProjectIconAction label="返回工作区" onClick={onBack} className="mt-0.5 text-muted-foreground">
          <ArrowLeft aria-hidden="true" />
        </ProjectIconAction>
        <div className="min-w-0 space-y-1">
          <h1 id={browserSettingsHeadingId} tabIndex={-1} className="text-base font-semibold tracking-tight outline-none">网页读取</h1>
          <p className="text-sm text-muted-foreground [text-wrap:pretty]">导入钉钉以外的链接时，用这里的浏览器读取页面正文。</p>
        </div>
      </header>
      <section aria-labelledby="browser-tools-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="browser-tools-heading" className="text-sm font-semibold">浏览器</h2>
          <Button type="button" variant="ghost" size="sm" isPending={detecting} disabled={detecting}
            onClick={() => { if (!detecting) void detect() }}>
            {detecting ? '正在检测…' : <><RefreshCw aria-hidden="true" />重新检测</>}
          </Button>
        </div>
        <ItemGroup className="overflow-hidden rounded-lg border">
          <Item role="listitem" size="sm" className="gap-2.5 rounded-none border-0 px-3 py-2.5">
            <ItemMedia className="self-start pt-0.5 text-muted-foreground"><Globe aria-hidden="true" className="size-4" /></ItemMedia>
            <ItemContent className="min-w-36 gap-0.5">
              <ItemTitle>Ego Lite</ItemTitle>
              <ItemDescription className="line-clamp-none [text-wrap:pretty]">
                {state === 'ready'
                  ? <>使用 Ego Lite 里的登录状态读取页面。每次读取新开一个临时任务空间，读完<span className="whitespace-nowrap">自动关闭</span>，不影响你正在用的窗口。</>
                  : '用来读取需要登录的页面，比如云效需求。Railmark 不保存任何网站令牌。'}
              </ItemDescription>
            </ItemContent>
            <ItemActions className="ms-auto self-start">
              <EgoStatus state={state} />
            </ItemActions>
          </Item>
        </ItemGroup>
        {state === 'error' && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>无法检测 Ego Lite</Alert.Title>
              <Alert.Description className="wrap-anywhere">{detectionError}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        {state === 'missing' && (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>未检测到 Ego Lite，需要登录的页面会读不到</Alert.Title>
              <Alert.Description>
                <ol className="mt-1 list-decimal space-y-0.5 ps-5">
                  {installSteps.map(step => <li key={step}>{step}</li>)}
                </ol>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
      </section>
      <section aria-labelledby="browser-order-heading" className="mt-8 space-y-2">
        <h2 id="browser-order-heading" className="text-sm font-semibold">读取顺序</h2>
        <ol className="list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
          <li>Ego Lite 打开链接读取正文；页面要求登录或显示为错误页时直接提示，不再往下尝试。</li>
          <li>Ego Lite 不可用或没读到时，交给 {cli}，只能读公开网页。</li>
          <li>都读不到时，复制正文改用「粘贴正文」。</li>
        </ol>
      </section>
      <p role="status" className="sr-only">{state === 'ready' ? 'Ego Lite 已就绪' : state === 'missing' ? '未检测到 Ego Lite' : ''}</p>
    </section>
  )
}
