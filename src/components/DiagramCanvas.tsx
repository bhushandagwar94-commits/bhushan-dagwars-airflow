import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  defaultDimensions,
  type Edge,
  type Graph,
  type Node,
  type Shape,
} from '../state/graphStore';
import { createId, clamp } from '../utils/graphValidation';
import { computeEdgeAnchors, edgePathData } from '../utils/mermaidExporter';
import { snapToGrid } from '../vision/filters';
import type { ContextMenuTarget } from './ContextMenu';
import ZoomControls from './ZoomControls';

export interface DiagramCanvasHandle {
  clientToWorld: (clientX: number, clientY: number) => { x: number; y: number } | null;
  worldToClient: (worldX: number, worldY: number) => { x: number; y: number } | null;
  hitTestNode: (worldX: number, worldY: number) => Node | null;
  fitToScreen: () => void;
  getViewportRect: () => DOMRect | null;
}

interface DiagramCanvasProps {
  graph: Graph;
  mode: 'MOVE' | 'CONNECT';
  shape: Shape;
  snapEnabled: boolean;
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  hoveredNodeId: string | null;
  gestureConnector: { fromId: string; x: number; y: number } | null;
  onSelectNodes: (ids: string[]) => void;
  onSelectEdge: (id: string | null) => void;
  onAddNode: (node: Node) => void;
  onMoveNodesCommit: (updates: Array<{ id: string; x: number; y: number }>) => void;
  onResizeNodeCommit: (id: string, w: number, h: number) => void;
  onConnectEdge: (fromId: string, toId: string) => void;
  onEditNode: (node: Node) => void;
  onEditEdge: (edge: Edge) => void;
  onContextMenu: (target: ContextMenuTarget) => void;
}

type DragState =
  | {
      kind: 'nodes';
      startWorld: { x: number; y: number };
      initialPositions: Array<{ id: string; x: number; y: number }>;
      offsets: Record<string, { dx: number; dy: number }>;
    }
  | {
      kind: 'pan';
      startClient: { x: number; y: number };
      startPan: { x: number; y: number };
    }
  | {
      kind: 'connect';
      fromId: string;
      x: number;
      y: number;
    }
  | {
      kind: 'resize';
      id: string;
      startWorld: { x: number; y: number };
      startW: number;
      startH: number;
    }
  | {
      kind: 'marquee';
      startWorld: { x: number; y: number };
      currentWorld: { x: number; y: number };
    };

const DiagramCanvas = forwardRef<DiagramCanvasHandle, DiagramCanvasProps>(
  function DiagramCanvas(
    {
      graph,
      mode,
      shape,
      snapEnabled,
      selectedNodeIds,
      selectedEdgeId,
      hoveredNodeId,
      gestureConnector,
      onSelectNodes,
      onSelectEdge,
      onAddNode,
      onMoveNodesCommit,
      onResizeNodeCommit,
      onConnectEdge,
      onEditNode,
      onEditEdge,
      onContextMenu,
    },
    ref
  ) {
    const svgRef = useRef<SVGSVGElement>(null);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [spaceDown, setSpaceDown] = useState(false);
    const [drag, setDrag] = useState<DragState | null>(null);
    const [liveOffsets, setLiveOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
    const [liveSize, setLiveSize] = useState<{ id: string; w: number; h: number } | null>(null);
    const [canvasSize, setCanvasSize] = useState({ w: 1200, h: 700 });

    const snap = useCallback((v: number) => (snapEnabled ? snapToGrid(v, 24) : Math.round(v)), [snapEnabled]);

    useEffect(() => {
      const el = svgRef.current;
      if (!el) return;
      const update = () => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) setCanvasSize({ w: r.width, h: r.height });
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
      const onDown = (e: KeyboardEvent) => {
        if (e.code === 'Space' && !isTypingTarget(e.target)) {
          setSpaceDown(true);
        }
      };
      const onUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') setSpaceDown(false);
      };
      window.addEventListener('keydown', onDown);
      window.addEventListener('keyup', onUp);
      return () => {
        window.removeEventListener('keydown', onDown);
        window.removeEventListener('keyup', onUp);
      };
    }, []);

    const clientToWorld = useCallback(
      (clientX: number, clientY: number) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return null;
        return {
          x: (clientX - rect.left - pan.x) / zoom,
          y: (clientY - rect.top - pan.y) / zoom,
        };
      },
      [pan.x, pan.y, zoom]
    );

    const worldToClient = useCallback(
      (worldX: number, worldY: number) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return null;
        return {
          x: worldX * zoom + pan.x + rect.left,
          y: worldY * zoom + pan.y + rect.top,
        };
      },
      [pan.x, pan.y, zoom]
    );

    const hitTestNode = useCallback(
      (wx: number, wy: number): Node | null => {
        // Iterate reverse so topmost node wins
        for (let i = graph.nodes.length - 1; i >= 0; i--) {
          const n = graph.nodes[i];
          if (wx >= n.x && wx <= n.x + n.w && wy >= n.y && wy <= n.y + n.h) {
            return n;
          }
        }
        return null;
      },
      [graph.nodes]
    );

    const fitToScreen = useCallback(() => {
      if (graph.nodes.length === 0) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      const pad = 72;
      const minX = Math.min(...graph.nodes.map((n) => n.x)) - pad;
      const minY = Math.min(...graph.nodes.map((n) => n.y)) - pad;
      const maxX = Math.max(...graph.nodes.map((n) => n.x + n.w)) + pad;
      const maxY = Math.max(...graph.nodes.map((n) => n.y + n.h)) + pad;
      const bw = Math.max(200, maxX - minX);
      const bh = Math.max(150, maxY - minY);
      const nextZoom = clamp(Math.min(canvasSize.w / bw, canvasSize.h / bh), 0.3, 1.5);
      setZoom(nextZoom);
      setPan({
        x: (canvasSize.w - bw * nextZoom) / 2 - minX * nextZoom,
        y: (canvasSize.h - bh * nextZoom) / 2 - minY * nextZoom,
      });
    }, [graph.nodes, canvasSize.w, canvasSize.h]);

    useImperativeHandle(
      ref,
      () => ({
        clientToWorld,
        worldToClient,
        hitTestNode,
        fitToScreen,
        getViewportRect: () => svgRef.current?.getBoundingClientRect() ?? null,
      }),
      [clientToWorld, worldToClient, hitTestNode, fitToScreen]
    );

    // Wheel zoom centered on cursor
    const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = clamp(zoom * factor, 0.25, 2.5);
      const wx = (mx - pan.x) / zoom;
      const wy = (my - pan.y) / zoom;
      setZoom(nextZoom);
      setPan({ x: mx - wx * nextZoom, y: my - wy * nextZoom });
    };

    const zoomBy = (factor: number) => {
      const cx = canvasSize.w / 2;
      const cy = canvasSize.h / 2;
      const nextZoom = clamp(zoom * factor, 0.25, 2.5);
      const wx = (cx - pan.x) / zoom;
      const wy = (cy - pan.y) / zoom;
      setZoom(nextZoom);
      setPan({ x: cx - wx * nextZoom, y: cy - wy * nextZoom });
    };

    const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({
          kind: 'pan',
          startClient: { x: e.clientX, y: e.clientY },
          startPan: { ...pan },
        });
        return;
      }

      if (e.button !== 0) return;
      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;

      onSelectEdge(null);
      if (!e.shiftKey) {
        onSelectNodes([]);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'marquee', startWorld: w, currentWorld: w });
    };

    const handleNodePointerDown = (e: React.PointerEvent, node: Node) => {
      if (e.button !== 0) return;
      e.stopPropagation();

      if (spaceDown) {
        svgRef.current?.setPointerCapture(e.pointerId);
        setDrag({
          kind: 'pan',
          startClient: { x: e.clientX, y: e.clientY },
          startPan: { ...pan },
        });
        return;
      }

      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;

      onSelectEdge(null);

      if (mode === 'CONNECT') {
        svgRef.current?.setPointerCapture(e.pointerId);
        setDrag({ kind: 'connect', fromId: node.id, x: w.x, y: w.y });
        return;
      }

      let nextSelection = selectedNodeIds;
      if (e.shiftKey) {
        nextSelection = selectedNodeIds.includes(node.id)
          ? selectedNodeIds.filter((id) => id !== node.id)
          : [...selectedNodeIds, node.id];
        onSelectNodes(nextSelection);
      } else if (!selectedNodeIds.includes(node.id)) {
        nextSelection = [node.id];
        onSelectNodes(nextSelection);
      }

      const initialPositions = graph.nodes
        .filter((n) => nextSelection.includes(n.id))
        .map((n) => ({ id: n.id, x: n.x, y: n.y }));

      svgRef.current?.setPointerCapture(e.pointerId);
      setDrag({
        kind: 'nodes',
        startWorld: w,
        initialPositions,
        offsets: {},
      });
    };

    const handlePortPointerDown = (e: React.PointerEvent, nodeId: string) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;
      svgRef.current?.setPointerCapture(e.pointerId);
      setDrag({ kind: 'connect', fromId: nodeId, x: w.x, y: w.y });
    };

    const handleResizePointerDown = (e: React.PointerEvent, node: Node) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;
      svgRef.current?.setPointerCapture(e.pointerId);
      setDrag({
        kind: 'resize',
        id: node.id,
        startWorld: w,
        startW: node.w,
        startH: node.h,
      });
    };

    const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      if (!drag) return;
      if (drag.kind === 'pan') {
        setPan({
          x: drag.startPan.x + (e.clientX - drag.startClient.x),
          y: drag.startPan.y + (e.clientY - drag.startClient.y),
        });
        return;
      }

      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;

      if (drag.kind === 'nodes') {
        const dx = w.x - drag.startWorld.x;
        const dy = w.y - drag.startWorld.y;
        const nextOffsets: Record<string, { dx: number; dy: number }> = {};
        for (const p of drag.initialPositions) {
          nextOffsets[p.id] = { dx, dy };
        }
        setLiveOffsets(nextOffsets);
      } else if (drag.kind === 'connect') {
        setDrag({ ...drag, x: w.x, y: w.y });
      } else if (drag.kind === 'resize') {
        const nw = clamp(snap(drag.startW + (w.x - drag.startWorld.x)), 64, 420);
        const nh = clamp(snap(drag.startH + (w.y - drag.startWorld.y)), 40, 260);
        setLiveSize({ id: drag.id, w: nw, h: nh });
      } else if (drag.kind === 'marquee') {
        setDrag({ ...drag, currentWorld: w });
      }
    };

    const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
      if (!drag) return;

      if (drag.kind === 'nodes') {
        const updates = drag.initialPositions
          .map((p) => {
            const off = liveOffsets[p.id];
            if (!off) return null;
            return {
              id: p.id,
              x: snap(p.x + off.dx),
              y: snap(p.y + off.dy),
            };
          })
          .filter((u): u is { id: string; x: number; y: number } => u !== null);

        if (updates.length > 0) {
          onMoveNodesCommit(updates);
        }
        setLiveOffsets({});
      } else if (drag.kind === 'connect') {
        const w = clientToWorld(e.clientX, e.clientY);
        if (w) {
          const target = hitTestNode(w.x, w.y);
          if (target && target.id !== drag.fromId) {
            onConnectEdge(drag.fromId, target.id);
          }
        }
      } else if (drag.kind === 'resize') {
        if (liveSize && liveSize.id === drag.id) {
          onResizeNodeCommit(liveSize.id, liveSize.w, liveSize.h);
        }
        setLiveSize(null);
      } else if (drag.kind === 'marquee') {
        const x1 = Math.min(drag.startWorld.x, drag.currentWorld.x);
        const y1 = Math.min(drag.startWorld.y, drag.currentWorld.y);
        const x2 = Math.max(drag.startWorld.x, drag.currentWorld.x);
        const y2 = Math.max(drag.startWorld.y, drag.currentWorld.y);
        if (x2 - x1 > 8 || y2 - y1 > 8) {
          const hits = graph.nodes
            .filter((n) => n.x < x2 && n.x + n.w > x1 && n.y < y2 && n.y + n.h > y1)
            .map((n) => n.id);
          onSelectNodes(hits);
        }
      }

      setDrag(null);
    };

    const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
      const w = clientToWorld(e.clientX, e.clientY);
      if (!w) return;
      const hit = hitTestNode(w.x, w.y);
      if (hit) {
        onEditNode(hit);
        return;
      }
      const dims = defaultDimensions(shape);
      const newNode: Node = {
        id: createId('n'),
        label: shape === 'diamond' ? 'Decision?' : shape === 'circle' ? 'Start' : 'New step',
        shape,
        x: snap(w.x - dims.w / 2),
        y: snap(w.y - dims.h / 2),
        w: dims.w,
        h: dims.h,
      };
      onAddNode(newNode);
      onSelectNodes([newNode.id]);
    };

    // Build displayed nodes map incorporating live drag/resize preview
    const displayedNodes = graph.nodes.map((n) => {
      const off = liveOffsets[n.id];
      const sz = liveSize?.id === n.id ? liveSize : null;
      if (!off && !sz) return n;
      return {
        ...n,
        x: off ? n.x + off.dx : n.x,
        y: off ? n.y + off.dy : n.y,
        w: sz ? sz.w : n.w,
        h: sz ? sz.h : n.h,
      };
    });
    const nodeMap = new Map(displayedNodes.map((n) => [n.id, n]));

    const activeConnector =
      drag?.kind === 'connect'
        ? { fromId: drag.fromId, x: drag.x, y: drag.y }
        : gestureConnector;
    const connectorFromNode = activeConnector ? nodeMap.get(activeConnector.fromId) : null;

    const gridStep = 24 * zoom;
    const gridOffsetX = ((pan.x % gridStep) + gridStep) % gridStep;
    const gridOffsetY = ((pan.y % gridStep) + gridStep) % gridStep;

    return (
      <div className={`canvas-container ${spaceDown ? 'pan-ready' : ''} ${drag?.kind === 'pan' ? 'panning' : ''}`}>
        <svg
          ref={svgRef}
          className="diagram-svg"
          onWheel={handleWheel}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={(e) => e.preventDefault()}
        >
          <defs>
            <pattern
              id="airflow-grid"
              x={gridOffsetX}
              y={gridOffsetY}
              width={gridStep}
              height={gridStep}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
                fill="none"
                stroke="#eef2f6"
                strokeWidth="1"
              />
            </pattern>
            <marker
              id="af-arrow"
              markerWidth="9"
              markerHeight="9"
              refX="7.5"
              refY="3.5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L0,7 L8,3.5 z" fill="#64748b" />
            </marker>
            <marker
              id="af-arrow-active"
              markerWidth="9"
              markerHeight="9"
              refX="7.5"
              refY="3.5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L0,7 L8,3.5 z" fill="#2563eb" />
            </marker>
          </defs>

          <rect width="100%" height="100%" fill="#ffffff" />
          <rect width="100%" height="100%" fill="url(#airflow-grid)" />

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Edges */}
            {graph.edges.map((edge) => {
              const a = nodeMap.get(edge.from);
              const b = nodeMap.get(edge.to);
              if (!a || !b) return null;
              const isSelected = selectedEdgeId === edge.id;
              const d = edgePathData(a, b);
              const anchors = computeEdgeAnchors(a, b);
              return (
                <g
                  key={edge.id}
                  className={`edge-group ${isSelected ? 'selected' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectNodes([]);
                    onSelectEdge(edge.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEditEdge(edge);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectEdge(edge.id);
                    onContextMenu({ kind: 'edge', id: edge.id, x: e.clientX, y: e.clientY });
                  }}
                >
                  {/* Wide invisible hit target */}
                  <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
                  <path
                    d={d}
                    className="edge-line"
                    stroke={isSelected ? '#2563eb' : '#64748b'}
                    strokeWidth={isSelected ? 2.4 : 1.75}
                    fill="none"
                    markerEnd={isSelected ? 'url(#af-arrow-active)' : 'url(#af-arrow)'}
                  />
                  {edge.label && (
                    <g className="edge-label">
                      <rect
                        x={anchors.mx - Math.max(22, edge.label.length * 4.2 + 9)}
                        y={anchors.my - 11}
                        width={Math.max(44, edge.label.length * 8.4 + 18)}
                        height={22}
                        rx={11}
                        fill="#ffffff"
                        stroke={isSelected ? '#2563eb' : '#cbd5e1'}
                        strokeWidth={1.2}
                      />
                      <text
                        x={anchors.mx}
                        y={anchors.my + 4}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill={isSelected ? '#1d4ed8' : '#475569'}
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live Connector Preview */}
            {connectorFromNode && activeConnector && (
              <line
                x1={connectorFromNode.x + connectorFromNode.w / 2}
                y1={connectorFromNode.y + connectorFromNode.h / 2}
                x2={activeConnector.x}
                y2={activeConnector.y}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="6 5"
                markerEnd="url(#af-arrow-active)"
                pointerEvents="none"
              />
            )}

            {/* Nodes */}
            {displayedNodes.map((n) => {
              const cx = n.x + n.w / 2;
              const cy = n.y + n.h / 2;
              const isSelected = selectedNodeIds.includes(n.id);
              const isHovered = hoveredNodeId === n.id;
              const stroke = isSelected || isHovered ? '#2563eb' : '#475569';
              const strokeWidth = isSelected ? 2.2 : isHovered ? 2 : 1.5;

              return (
                <g
                  key={n.id}
                  className={`diagram-node ${isSelected ? 'selected' : ''} ${isHovered ? 'hovered' : ''}`}
                  onPointerDown={(e) => handleNodePointerDown(e, n)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEditNode(n);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selectedNodeIds.includes(n.id)) onSelectNodes([n.id]);
                    onContextMenu({ kind: 'node', id: n.id, x: e.clientX, y: e.clientY, shape: n.shape });
                  }}
                >
                  {/* Selection halo */}
                  {isSelected && (
                    <rect
                      x={n.x - 5}
                      y={n.y - 5}
                      width={n.w + 10}
                      height={n.h + 10}
                      rx={12}
                      fill="none"
                      stroke="#93c5fd"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      pointerEvents="none"
                    />
                  )}

                  {n.shape === 'diamond' ? (
                    <polygon
                      points={`${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}`}
                      fill={isHovered ? '#eff6ff' : '#ffffff'}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="node-shape"
                    />
                  ) : n.shape === 'circle' ? (
                    <ellipse
                      cx={cx}
                      cy={cy}
                      rx={n.w / 2}
                      ry={n.h / 2}
                      fill={isHovered ? '#eff6ff' : '#ffffff'}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="node-shape"
                    />
                  ) : (
                    <rect
                      x={n.x}
                      y={n.y}
                      width={n.w}
                      height={n.h}
                      rx={10}
                      fill={isHovered ? '#eff6ff' : '#ffffff'}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="node-shape"
                    />
                  )}

                  <text
                    x={cx}
                    y={cy + 4.5}
                    textAnchor="middle"
                    fill="#0f172a"
                    fontSize={13}
                    fontWeight={500}
                    pointerEvents="none"
                    className="node-label"
                  >
                    {n.label.length > 22 ? `${n.label.slice(0, 20)}…` : n.label}
                  </text>

                  {/* Connection ports */}
                  <circle
                    className="conn-port"
                    cx={n.x + n.w}
                    cy={cy}
                    r={5}
                    onPointerDown={(e) => handlePortPointerDown(e, n.id)}
                  />
                  <circle
                    className="conn-port"
                    cx={n.x}
                    cy={cy}
                    r={5}
                    onPointerDown={(e) => handlePortPointerDown(e, n.id)}
                  />
                  <circle
                    className="conn-port"
                    cx={cx}
                    cy={n.y + n.h}
                    r={5}
                    onPointerDown={(e) => handlePortPointerDown(e, n.id)}
                  />
                  <circle
                    className="conn-port"
                    cx={cx}
                    cy={n.y}
                    r={5}
                    onPointerDown={(e) => handlePortPointerDown(e, n.id)}
                  />

                  {/* Resize handle for single selected node */}
                  {isSelected && selectedNodeIds.length === 1 && (
                    <rect
                      className="resize-handle"
                      x={n.x + n.w - 4}
                      y={n.y + n.h - 4}
                      width={8}
                      height={8}
                      rx={2}
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                      onPointerDown={(e) => handleResizePointerDown(e, n)}
                    />
                  )}
                </g>
              );
            })}

            {/* Marquee Selection Box */}
            {drag?.kind === 'marquee' && (
              <rect
                x={Math.min(drag.startWorld.x, drag.currentWorld.x)}
                y={Math.min(drag.startWorld.y, drag.currentWorld.y)}
                width={Math.abs(drag.currentWorld.x - drag.startWorld.x)}
                height={Math.abs(drag.currentWorld.y - drag.startWorld.y)}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563eb"
                strokeWidth={1}
                strokeDasharray="4 3"
                pointerEvents="none"
              />
            )}
          </g>
        </svg>

        {graph.nodes.length === 0 && (
          <div className="empty-canvas-hint">
            <strong>Empty canvas</strong>
            <span>Double-click anywhere to add a node, or load a Sample from the toolbar.</span>
          </div>
        )}

        <ZoomControls
          zoom={zoom}
          onZoomIn={() => zoomBy(1.15)}
          onZoomOut={() => zoomBy(0.87)}
          onResetZoom={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          onFitScreen={fitToScreen}
        />
      </div>
    );
  }
);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export default DiagramCanvas;
