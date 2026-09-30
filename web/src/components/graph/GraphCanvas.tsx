'use client';
/**
 * Interactive read-only canvas (React Flow). Loaded lazily via next/dynamic, so only workflow pages that open
 * the Graph view download it. Nodes are not draggable/connectable; content is rendered as escaped React text.
 */
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, MarkerType, useReactFlow, ReactFlowProvider,
  type Node, type Edge, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CLASS_LABEL, NODE_H, NODE_W, type WorkflowGraph } from '../../../../src/graph/parse';
import { focusComponent } from '../../../../src/graph/summary';

type NodeData = { name: string; role: string; cls: keyof typeof CLASS_LABEL; subNode: boolean; disabled: boolean; hasAiIn: boolean; orphan: boolean; dup: boolean };

const WfNode = memo(function WfNode({ data, selected }: NodeProps<Node<NodeData>>) {
  return (
    <div className={`gnode gnode--${data.cls}${data.subNode ? ' gnode--sub' : ''}${selected ? ' gnode--selected' : ''}${data.disabled ? ' gnode--disabled' : ''}${data.orphan ? ' gnode--orphan' : ''}${data.dup ? ' gnode--dup' : ''}`}
      style={{ width: NODE_W, height: NODE_H }} title={`${data.name} · ${data.role}${data.orphan ? ' · not wired to any node' : ''}${data.dup ? ' · name shared with another node' : ''}`}>
      {!data.subNode && <Handle type="target" position={Position.Left} id="in" isConnectable={false} />}
      <span className="gnode__class">{CLASS_LABEL[data.cls]}</span>
      <span className="gnode__name">{data.name}</span>
      <span className="gnode__role">{data.role}{data.disabled ? ' · disabled' : ''}{data.orphan ? ' · not wired' : ''}{data.dup ? ' · duplicate name' : ''}</span>
      {!data.subNode && <Handle type="source" position={Position.Right} id="out" isConnectable={false} />}
      {data.subNode && <Handle type="source" position={Position.Top} id="ai-out" isConnectable={false} />}
      {data.hasAiIn && <Handle type="target" position={Position.Bottom} id="ai-in" isConnectable={false} />}
    </div>
  );
});
const nodeTypes = { wf: WfNode };

export interface GraphCanvasProps {
  graph: WorkflowGraph;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** view command: 'focus' = first trigger's flow at a readable zoom; 'all' = whole graph */
  view: { mode: 'focus' | 'all'; n: number };
  onRendered?: (at: number) => void;
}

function Canvas({ graph, selectedId, onSelect, view, onRendered }: GraphCanvasProps) {
  const flow = useReactFlow();
  const aiTargets = useMemo(() => new Set(graph.edges.filter((e) => e.kind === 'ai').map((e) => e.target)), [graph]);
  const wired = useMemo(() => new Set(graph.edges.flatMap((e) => [e.source, e.target])), [graph]);

  const nodes: Node<NodeData>[] = useMemo(() => graph.nodes.map((n) => ({
    id: n.id, type: 'wf', position: { x: n.x, y: n.y }, selected: n.id === selectedId,
    data: { name: n.name, role: n.role, cls: n.cls, subNode: n.subNode, disabled: n.disabled, hasAiIn: aiTargets.has(n.id), orphan: graph.nodes.length > 1 && !wired.has(n.id), dup: n.duplicateName },
    ariaLabel: `${n.name}, ${n.role}${graph.nodes.length > 1 && !wired.has(n.id) ? ', not wired' : ''}`,
  })), [graph, selectedId, aiTargets, wired]);

  const edges: Edge[] = useMemo(() => graph.edges.map((e) => {
    const srcSub = graph.nodes.find((n) => n.id === e.source)?.subNode;
    const ai = e.kind === 'ai';
    return {
      id: e.id, source: e.source, target: e.target,
      sourceHandle: ai && srcSub ? 'ai-out' : 'out', targetHandle: ai && srcSub ? 'ai-in' : 'in',
      type: ai ? 'straight' : 'smoothstep',
      className: `gedge gedge--${e.kind}`,
      markerEnd: ai ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      selectable: false, focusable: false,
    };
  }), [graph]);

  // phones: open on the trigger and its first steps at a legible zoom; wider screens: the whole first flow
  const [narrow] = useState(() => window.innerWidth < 700);
  const focusOptions = useMemo(() => {
    const focus = focusComponent(graph, narrow ? 3 : Infinity);
    return !narrow && focus.length === graph.nodes.length
      ? { padding: 0.12, minZoom: 0.45, maxZoom: 1.1 }
      : { nodes: focus.map((id) => ({ id })), padding: 0.15, minZoom: narrow ? 0.7 : 0.45, maxZoom: 1.1 };
  }, [graph, narrow]);
  useEffect(() => {
    if (!view.n) return;
    if (view.mode === 'all') flow.fitView({ padding: 0.12, duration: 0, minZoom: 0.05 });
    else flow.fitView({ ...focusOptions, duration: 0 });
  }, [view, flow, focusOptions]);
  // reports the absolute time the canvas finished its first layout (the caller derives durations)
  const onInit = useCallback(() => onRendered?.(performance.now()), [onRendered]);

  return (
    <ReactFlow
      nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={onInit}
      fitView fitViewOptions={focusOptions} minZoom={0.05} maxZoom={2}
      nodesDraggable={false} nodesConnectable={false} elementsSelectable edgesFocusable={false}
      onNodeClick={(_, n) => onSelect(n.id)} onPaneClick={() => onSelect(null)}
      proOptions={{ hideAttribution: false }} onlyRenderVisibleElements={graph.nodes.length > 80}
      panOnScroll={false} zoomOnPinch zoomOnScroll panOnDrag
    >
      <Background gap={22} size={1} />
      <Controls showInteractive={false} position="bottom-left" />
      {graph.nodes.length > 30 && <MiniMap pannable zoomable position="bottom-right" nodeClassName={(n) => `minimap--${(n.data as NodeData).cls}`} />}
    </ReactFlow>
  );
}

export default function GraphCanvas(props: GraphCanvasProps) {
  return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
}
