import type { Edge, Graph, Node, Shape } from '../state/graphStore';

const VALID_SHAPES: ReadonlySet<string> = new Set(['rect', 'diamond', 'circle']);

export interface ValidationResult {
  valid: boolean;
  graph?: Graph;
  error?: string;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function validateGraphData(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'JSON root must be an object with "nodes" and "edges" arrays.' };
  }

  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) {
    return { valid: false, error: 'Diagram JSON must contain "nodes" and "edges" arrays.' };
  }

  const nodes: Node[] = [];
  const seenNodeIds = new Set<string>();

  for (let i = 0; i < candidate.nodes.length; i++) {
    const item = candidate.nodes[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Node at index ${i} is not a valid object.` };
    }
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    if (!id) {
      return { valid: false, error: `Node at index ${i} is missing a valid string "id".` };
    }
    if (seenNodeIds.has(id)) {
      return { valid: false, error: `Duplicate node id "${id}" found.` };
    }
    const label = typeof item.label === 'string' ? item.label.slice(0, 120) : 'Untitled';
    const shape: Shape =
      typeof item.shape === 'string' && VALID_SHAPES.has(item.shape)
        ? (item.shape as Shape)
        : 'rect';
    const x = typeof item.x === 'number' && Number.isFinite(item.x) ? item.x : 100 + i * 40;
    const y = typeof item.y === 'number' && Number.isFinite(item.y) ? item.y : 100 + i * 24;
    const w =
      typeof item.w === 'number' && Number.isFinite(item.w)
        ? clamp(item.w, 60, 420)
        : shape === 'circle'
          ? 96
          : shape === 'diamond'
            ? 144
            : 148;
    const h =
      typeof item.h === 'number' && Number.isFinite(item.h)
        ? clamp(item.h, 40, 260)
        : shape === 'circle'
          ? 96
          : shape === 'diamond'
            ? 92
            : 58;

    seenNodeIds.add(id);
    nodes.push({ id, label, shape, x, y, w, h });
  }

  const edges: Edge[] = [];
  const seenEdgePairs = new Set<string>();
  const seenEdgeIds = new Set<string>();

  for (let i = 0; i < candidate.edges.length; i++) {
    const item = candidate.edges[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Edge at index ${i} is not a valid object.` };
    }
    const from = typeof item.from === 'string' ? item.from.trim() : '';
    const to = typeof item.to === 'string' ? item.to.trim() : '';
    if (!from || !to) {
      return { valid: false, error: `Edge at index ${i} is missing "from" or "to".` };
    }
    if (!seenNodeIds.has(from) || !seenNodeIds.has(to)) {
      // Skip dangling edges gracefully rather than failing the whole import
      continue;
    }
    if (from === to) {
      continue;
    }
    const pairKey = `${from}->${to}`;
    if (seenEdgePairs.has(pairKey)) {
      continue;
    }
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createId('e');
    while (seenEdgeIds.has(id)) {
      id = createId('e');
    }
    const label =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim().slice(0, 60)
        : undefined;

    seenEdgePairs.add(pairKey);
    seenEdgeIds.add(id);
    edges.push(label ? { id, from, to, label } : { id, from, to });
  }

  return { valid: true, graph: { nodes, edges } };
}
