import '@xyflow/react/dist/style.css'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  Background, BaseEdge, Handle, MarkerType, Position, ReactFlow, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react'
import {
  ArrowUpRight, ChevronRight, CircleAlert, CircleCheck, CircleMinus, ClipboardList, FileText,
  GitFork, Maximize, Minus, Plus, Sparkle,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { BusinessEdge, BusinessGraph, BusinessNode, BusinessRule } from '@/lib/kickoff/business'
import { businessLayout, type BusinessLine } from '@/lib/kickoff/business-layout'
import { label as l } from '@/lib/kickoff/draft'
import { SimpleDisclosure } from './criteria-disclosure'
import styles from './business.module.scss'

type Sources = {
  rules: BusinessRule[]
  topics: (string | undefined)[]
  onLocate?: (index: number) => void
  onLocateCriterion?: (index: number) => void
}
type Props = Sources & { graph: BusinessGraph; actions?: ReactNode }
type Card = Node<{ item: BusinessNode; active: boolean; select: (id: string) => void }, 'business'>
type Link = Edge<BusinessLine, 'route'>
const icons = { start: FileText, action: ClipboardList, decision: GitFork, stop: CircleMinus, failure: CircleAlert, success: CircleCheck }
const status = (inferred: boolean) => inferred ? l('AI 推断', 'AI inference') : l('已确认', 'Confirmed')

function CardView({ data: { item, active, select }, positionAbsoluteX: x, positionAbsoluteY: y, width, height }: NodeProps<Card>) {
  const flow = useReactFlow()
  const Icon = icons[item.kind]
  return <>
    <Handle type="target" position={Position.Left} />
    <Tip content={item.title}><button type="button" className={styles.card + ' nodrag nopan'} data-kind={item.kind}
      aria-pressed={active} data-inferred={item.inferred} onClick={() => select(item.id)}
      aria-label={[item.title, item.detail, status(item.inferred)].join(' · ')}
      onFocus={event => {
        if (!event.target.matches(':focus-visible')) return
        const frame = event.target.closest('.react-flow')!.getBoundingClientRect()
        const box = event.target.getBoundingClientRect()
        if (box.left < frame.left || box.top < frame.top || box.right > frame.right || box.bottom > frame.bottom)
          void flow.setCenter(x + width! / 2, y + height! / 2, { zoom: flow.getZoom() })
      }}>
      <strong><Icon aria-hidden /><span>{item.title}</span></strong>
      <small>{item.inferred && <b>{status(true)} · </b>}{item.detail}</small>
    </button></Tip>
    <Handle type="source" position={Position.Right} />
  </>
}

function Route({ markerEnd, data }: EdgeProps<Link>) {
  const { path, label, edge } = data!
  const dash = edge.kind === 'return' ? '5 5' : edge.inferred ? '2 3' : undefined
  return <>
    <BaseEdge path={path} markerEnd={markerEnd} style={{ stroke: 'var(--muted)', strokeWidth: 1.4, strokeDasharray: dash }} />
    {!!edge.label && <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central" className={styles.edge}>
      <title>{edge.label}</title>{label.text}
    </text>}
  </>
}

const nodeTypes = { business: CardView }
const edgeTypes = { route: Route }
const maxZoom = 2

export default function BusinessCanvas({ graph, actions, ...sources }: Props) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [instance, ready] = useState<ReactFlowInstance<Card, Link>>()
  const [zoom, setZoom] = useState(1)
  const previousWidth = useRef(0)
  const interacted = useRef(false)
  const [selected, select] = useState(() => graph.nodes.find(n => n.kind === 'decision')?.id || graph.nodes[0].id)
  const { width, height } = size
  const narrow = width < 650
  const layout = useMemo(() => businessLayout(graph, narrow), [graph, narrow])
  const nodes = useMemo<Card[]>(() => graph.nodes.map(item => ({
    id: item.id, type: 'business', position: layout.positions.get(item.id)!, width: layout.card.x, height: layout.card.y,
    data: { item, active: item.id === selected, select },
  })), [graph, layout, selected])
  const edges = useMemo<Link[]>(() => layout.lines.map(data => ({
    id: data.edge.source + ':' + data.edge.target, source: data.edge.source, target: data.edge.target, data, type: 'route',
    markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--muted)', width: 10, height: 10 },
  })), [layout])
  useLayoutEffect(() => {
    const container = host.current!
    let frame = 0
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // The dialog can cross the mobile breakpoint before the first frame.
        // Commit its latest box and node sizes before React Flow observes either.
        const width = container.clientWidth, height = container.clientHeight
        flushSync(() => setSize(prev => prev.width === width && prev.height === height ? prev : { width, height }))
      })
    })
    resize.observe(container)
    return () => { resize.disconnect(); cancelAnimationFrame(frame) }
  }, [])

  const padding = narrow ? 16 : 54
  const scale = Math.min(1.1, (width - padding) / layout.width, (height - 24) / layout.height)
  const viewport = useMemo(() => {
    const fit = Math.max(0.05, scale)
    const frame = (zoom: number) => ({
      x: Math.max(8, (width - layout.width * zoom) / 2) - layout.left * zoom,
      y: Math.max(8, (height - layout.height * zoom) / 2) - layout.top * zoom,
      zoom,
    })
    return { fit: frame(fit), initial: frame(Math.max(fit, 0.72)) }
  }, [scale, width, height, layout])
  useLayoutEffect(() => {
    if (instance && width && height) {
      // Expanding a source may change the available height. Don't undo a manual zoom or pan.
      if (interacted.current && width === previousWidth.current) return
      previousWidth.current = width
      interacted.current = false
      void instance.setViewport(viewport.initial)
      setZoom(viewport.initial.zoom)
    }
  }, [instance, width, height, viewport])

  const minZoom = Math.min(0.4, viewport.fit.zoom)
  const refs = new Set([...graph.nodes, ...graph.edges].flatMap(item => item.refs))
  const answers = [...refs].filter(ref => ref.startsWith('A')).length
  const criteria = refs.size - answers
  const count = [
    answers && l(`${answers} 条回答`, `${answers} answer${answers > 1 ? 's' : ''}`),
    criteria && l(`${criteria} 条验收条件`, `${criteria} ${criteria === 1 ? 'criterion' : 'criteria'}`),
  ].filter(Boolean).join(l('、', ', '))
  const node = graph.nodes.find(n => n.id === selected)!
  const transitions = layout.lines.filter(({ edge, label }) => edge.source === selected &&
    ((graph.nodes.length > 8 && edge.kind === 'branch') || edge.inferred || edge.kind === 'return' || label.shortened || edge.refs.some(ref => !node.refs.includes(ref))))
  return <>
    <div className={styles.toolbar}>
      <span><Sparkle aria-hidden />{l('引用 ' + count, 'Based on ' + count)}</span>
      <div>
        <Tip content={l('缩小画布', 'Zoom out')}>
          <Button type="button" size="icon-xs" variant="ghost" aria-label={l('缩小画布', 'Zoom out')}
            disabled={zoom <= minZoom} onClick={() => { interacted.current = true; void instance?.zoomOut() }}><Minus /></Button>
        </Tip>
        <span>{Math.round(zoom * 100)}%</span>
        <Tip content={l('放大画布', 'Zoom in')}>
          <Button type="button" size="icon-xs" variant="ghost" aria-label={l('放大画布', 'Zoom in')}
            disabled={zoom >= maxZoom} onClick={() => { interacted.current = true; void instance?.zoomIn() }}><Plus /></Button>
        </Tip>
        <Tip content={l('适配画布', 'Fit diagram')}>
          <Button type="button" size="icon-xs" variant="ghost" aria-label={l('适配画布', 'Fit diagram')}
            onClick={() => { interacted.current = false; void instance?.setViewport(viewport.fit) }}><Maximize /></Button>
        </Tip>
        {actions}
      </div>
    </div>
    <div ref={host} className={styles.canvas}>
      {width > 0 && height > 0 && <div className="absolute left-0 top-0" style={{ width, height }}>
        <ReactFlow<Card, Link> id={id} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          defaultViewport={viewport.initial} onInit={ready} minZoom={minZoom} maxZoom={maxZoom}
          onMove={(event, view) => { if (event) interacted.current = true; setZoom(view.zoom) }}
          deleteKeyCode={null} selectionKeyCode={null}
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false}
          elementsSelectable={false} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}>
          <Background gap={20} size={1} color="color-mix(in oklab, var(--foreground) 13%, transparent)" />
        </ReactFlow>
      </div>}
    </div>
    <ScrollArea key={selected} className={styles.detail} viewportProps={{ tabIndex: 0, size: 0 }}>
      <div className={styles.sources} aria-live="polite">
        <div><strong>{node.title}</strong><span>{status(node.inferred)}</span></div>
        <div>
          <SourceRows item={node} {...sources} />
          {node.detail.length > 20 && <p>{node.detail}</p>}
          {!!transitions.length && <SimpleDisclosure summary={l('分支依据', 'Branch sources')} count={transitions.length} className={styles.transitions}>
            {transitions.map(({ edge }) => <div key={edge.target} className={styles.transition}>
              <button type="button" className={styles.jump} onClick={() => {
                const position = layout.positions.get(edge.target)!
                interacted.current = true
                select(edge.target)
                void instance?.setCenter(position.x + layout.card.x / 2, position.y + layout.card.y / 2, { zoom: Math.max(zoom, 0.95) })
              }}>{edge.label || l('下一步', 'Next')} → {graph.nodes.find(n => n.id === edge.target)?.title}</button>
              <span>{status(edge.inferred)}</span>
              <SourceRows item={edge} {...sources} />
            </div>)}
          </SimpleDisclosure>}
        </div>
      </div>
    </ScrollArea>
  </>
}

function Question({ name, text }: { name: string; text: string }) {
  const [open, toggle] = useState(false)
  const id = useId()
  return <>
    <button className={styles.question} type="button" aria-expanded={open} aria-controls={id}
      onClick={() => toggle(!open)}><ChevronRight aria-hidden />{name}</button>
    <p id={id} hidden={!open}>{text}</p>
  </>
}

function SourceRows({ item, rules, topics, onLocate, onLocateCriterion }: Sources & { item: BusinessNode | BusinessEdge }) {
  if (!item.refs.length) return <span>{l('暂无直接依据', 'No direct source')}</span>
  return item.refs.map(ref => {
    const rule = rules.find(r => r.id === ref)!
    const number = Number(ref.slice(1))
    const answer = ref.startsWith('A')
    const topic = answer && topics[number - 1]?.trim()
    const locate = answer ? onLocate : onLocateCriterion
    const name = topic && topic.length <= 12 ? topic : (answer ? l('回答 ', 'Answer ') : l('验收条件 ', 'Criterion ')) + number
    return <div key={ref} className={styles.rule}>
      {answer && rule.question && rule.question !== name
        ? <Question name={name} text={rule.question} />
        : <span>{name}</span>}
      {locate
        ? <button type="button" onClick={() => locate(number - 1)}>{rule.answer} <ArrowUpRight aria-hidden /></button>
        : <strong>{rule.answer}</strong>}
    </div>
  })
}
