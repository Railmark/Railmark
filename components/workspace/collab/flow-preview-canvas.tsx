import '@xyflow/react/dist/style.css'
import {
  Background, Handle, MarkerType, Position, ReactFlow, useReactFlow,
  type Edge, type Node, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { GAP_Y, NODE_HEIGHT, NODE_WIDTH, previewLayout, previewViewport } from './flow-preview-layout'
import { PreviewDetail, PreviewNode, type PreviewNodeData } from './flow-preview-node'
import type { RunningFlowData } from './running-flow-data'
import styles from './flow-preview.module.scss'

type StageNode = Node<PreviewNodeData, 'stage'>
type Props = Pick<PreviewNodeData, 'members' | 'stages'> & {
  steps?: PreviewNodeData['step'][]
  runtime?: RunningFlowData
  title?: string
  detail?: (index: number) => ReactNode
  fill?: boolean
}

function Stage({ data, positionAbsoluteX: x, positionAbsoluteY: y }: NodeProps<StageNode>) {
  const flow = useReactFlow()
  return <div className="nodrag nopan size-full" onFocus={event => {
    // Tab must reach nodes outside the visible part of a long or magnified workflow.
    if (!event.target.matches(':focus-visible')) return
    const frame = event.currentTarget.closest('.react-flow')!.getBoundingClientRect()
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.left < frame.left || rect.right > frame.right || rect.top < frame.top || rect.bottom > frame.bottom) {
      void flow.setCenter(x + NODE_WIDTH / 2, y + NODE_HEIGHT / 2, { zoom: flow.getZoom() })
    }
  }}>
    <Handle type="target" position={Position.Top} id="down" />
    <Handle type="target" position={Position.Left} id="right" />
    <Handle type="target" position={Position.Right} id="left" />
    <PreviewNode data={data} />
    <Handle type="source" position={Position.Bottom} id="down" />
    <Handle type="source" position={Position.Right} id="right" />
    <Handle type="source" position={Position.Left} id="left" />
  </div>
}

const nodeTypes = { stage: Stage }
const maxZoom = 1.6

export default function FlowPreviewCanvas({ members, stages, steps, runtime, title, detail, fill }: Props) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [instance, setInstance] = useState<ReactFlowInstance<StageNode>>()
  const focus = runtime?.focus ?? 0
  const [selected, select] = useState(focus)
  const [previousFocus, setPreviousFocus] = useState(focus)
  if (previousFocus !== focus) {
    setPreviousFocus(focus)
    select(focus)
  }
  const [zoom, setZoom] = useState(1)
  const { width, height } = size
  const columns = width >= 475 ? 3 : width >= 278 ? 2 : 1
  const layout = useMemo(() => previewLayout(stages, columns), [stages, columns])
  const nodes = useMemo<StageNode[]>(() => stages.map((stage, index) => ({
    id: String(index), type: 'stage', position: layout.nodes[index], width: NODE_WIDTH, height: NODE_HEIGHT,
    data: { stage, stages, index, members, step: steps?.[index], runtime: runtime?.nodes[index], active: selected === index, select },
  })), [stages, members, steps, runtime, layout, selected])
  const edges = useMemo<Edge[]>(() => layout.edges.map(({ from, to, direction }) => ({
    id: from + '-' + to, source: String(from), target: String(to), sourceHandle: direction, targetHandle: direction,
    type: 'smoothstep', pathOptions: { offset: 8, borderRadius: 8 },
    markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--muted)' },
  })), [layout])

  useLayoutEffect(() => {
    let frame = 0
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setSize(prev => prev.width === width && prev.height === height ? prev : { width, height })
      })
    })
    observer.observe(host.current!)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [])

  const { initial, fit } = previewViewport(layout, width, height, runtime?.focus)
  useLayoutEffect(() => {
    if (instance && width && height) {
      void instance.setViewport(initial)
      setZoom(initial.zoom)
    }
  }, [instance, width, height, initial.x, initial.y, initial.zoom])

  const minZoom = Math.min(0.45, fit.zoom)
  return <section className={styles.graph} data-running={!!runtime} data-fill={fill} aria-label={t('编排步骤')}>
    <div className={styles.toolbar}>
      <OverflowTip as="h3" className="truncate" text={title}>{title || t('编排步骤')} {!title && <span>{stages.length}</span>}</OverflowTip>
      <div className="flex items-center gap-0.5">
        <Button type="button" size="icon-xs" variant="ghost" title={t('缩小画布')}
          disabled={zoom <= minZoom} onClick={() => void instance?.zoomOut()}><Minus /></Button>
        <span className={styles.scale}>{Math.round(zoom * 100)}%</span>
        <Button type="button" size="icon-xs" variant="ghost" title={t('放大画布')}
          disabled={zoom >= maxZoom} onClick={() => void instance?.zoomIn()}><Plus /></Button>
        <Button type="button" size="icon-xs" variant="ghost" title={t('适配画布')}
          onClick={() => void instance?.setViewport(fit)}><Maximize /></Button>
      </div>
    </div>
    <div ref={host} className={styles.canvas} data-rows={Math.round((layout.height + GAP_Y) / (NODE_HEIGHT + GAP_Y))}>
      {/* React Flow sizes itself to 100% of its parent. A flex item with auto height needs a definite inner box. */}
      {width > 0 && height > 0 && <div className="absolute inset-0">
        <ReactFlow<StageNode> id={id} nodes={nodes} edges={edges} nodeTypes={nodeTypes}
          defaultViewport={initial} onInit={setInstance} minZoom={minZoom} maxZoom={maxZoom}
          onMove={(_, view) => setZoom(view.zoom)} deleteKeyCode={null} selectionKeyCode={null}
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false}
          elementsSelectable={false} zoomOnDoubleClick={false} zoomOnScroll={false} preventScrolling={false}
          proOptions={{ hideAttribution: true }}>
          <Background gap={20} size={1.2} color="color-mix(in oklab, var(--foreground) 15%, transparent)" />
        </ReactFlow>
      </div>}
    </div>
    {nodes[selected] && <div className={styles.detail} aria-live="polite" aria-atomic="true">
      {detail ? <ScrollArea key={selected} className={styles.runningDetail} viewportProps={{ tabIndex: 0 }}>
        {detail(selected)}
      </ScrollArea> : <PreviewDetail data={nodes[selected].data} />}
    </div>}
  </section>
}
