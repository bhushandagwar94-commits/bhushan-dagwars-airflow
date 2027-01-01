import type { Graph, LayoutDirection, Node } from '../state/graphStore';

const GRID = 24;
const snap = (v: number) => Math.round(v / GRID) * GRID;

/**
 * Deterministic layered DAG layout inspired by Sugiyama:
 * 1. Longest-path layer assignment (cycle-safe via Kahn + fallback).
 * 2. Barycenter heuristic to reduce edge crossings across layers.
 * 3. Non-overlapping coordinate placement honoring node dimensions.
 * 4. Separate row/column for disconnected nodes.
 */
export function computeAutoLayout(graph: Graph, direction: LayoutDirection = 'LR'): Graph {
  if (graph.nodes.length === 0) return graph;

  const nodeMap = new Map<string, Node>(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();

  for (const n of graph.nodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of graph.edges) {
    if (nodeMap.has(e.from) && nodeMap.has(e.to) && e.from !== e.to) {
      outgoing.get(e.from)!.push(e.to);
      incoming.get(e.to)!.push(e.from);
    }
  }

  // Separate connected vs isolated nodes
  const isolated: Node[] = [];
  const connectedIds: string[] = [];
  for (const n of graph.nodes) {
    if ((incoming.get(n.id)?.length ?? 0) === 0 && (outgoing.get(n.id)?.length ?? 0) === 0) {
      isolated.push(n);
    } else {
      connectedIds.push(n.id);
    }
  }

  // Layer assignment using Kahn's topological pass + cycle breaker
  const inDegree = new Map<string, number>();
  const layer = new Map<string, number>();
  for (const id of connectedIds) {
    inDegree.set(id, incoming.get(id)!.length);
    layer.set(id, 0);
  }

  const queue: string[] = connectedIds.filter((id) => inDegree.get(id) === 0);
  const visited = new Set<string>();
  const order: string[] = [];

  while (order.length < connectedIds.length) {
    if (queue.length === 0) {
      // Break a cycle deterministically by picking unvisited node with smallest remaining in-degree
      let pick: string | null = null;
      let bestDeg = Infinity;
      for (const id of connectedIds) {
        if (!visited.has(id)) {
          const deg = inDegree.get(id) ?? 0;
          if (deg < bestDeg) {
            bestDeg = deg;
            pick = id;
          }
        }
      }
      if (!pick) break;
      queue.push(pick);
    }

    const u = queue.shift()!;
    if (visited.has(u)) continue;
    visited.add(u);
    order.push(u);

    const uLayer = layer.get(u) ?? 0;
    for (const v of outgoing.get(u) ?? []) {
      if (!visited.has(v)) {
        layer.set(v, Math.max(layer.get(v) ?? 0, uLayer + 1));
        const nextDeg = (inDegree.get(v) ?? 1) - 1;
        inDegree.set(v, nextDeg);
        if (nextDeg <= 0) {
          queue.push(v);
        }
      }
    }
  }

  // Group nodes into layers
  const layers: Node[][] = [];
  for (const id of order) {
    const l = layer.get(id) ?? 0;
    while (layers.length <= l) layers.push([]);
    layers[l].push(nodeMap.get(id)!);
  }

  // Two passes of barycenter sorting to reduce edge crossings
  const indexInLayer = (lIdx: number) => {
    const m = new Map<string, number>();
    layers[lIdx].forEach((n, idx) => m.set(n.id, idx));
    return m;
  };

  for (let pass = 0; pass < 2; pass++) {
    for (let l = 1; l < layers.length; l++) {
      const prevIdx = indexInLayer(l - 1);
      layers[l].sort((a, b) => {
        const aPred = (incoming.get(a.id) ?? []).filter((id) => prevIdx.has(id));
        const bPred = (incoming.get(b.id) ?? []).filter((id) => prevIdx.has(id));
        const aAvg = aPred.length ? aPred.reduce((s, id) => s + prevIdx.get(id)!, 0) / aPred.length : Infinity;
        const bAvg = bPred.length ? bPred.reduce((s, id) => s + prevIdx.get(id)!, 0) / bPred.length : Infinity;
        return aAvg === bAvg ? 0 : aAvg - bAvg;
      });
    }
    for (let l = layers.length - 2; l >= 0; l--) {
      const nextIdx = indexInLayer(l + 1);
      layers[l].sort((a, b) => {
        const aSucc = (outgoing.get(a.id) ?? []).filter((id) => nextIdx.has(id));
        const bSucc = (outgoing.get(b.id) ?? []).filter((id) => nextIdx.has(id));
        const aAvg = aSucc.length ? aSucc.reduce((s, id) => s + nextIdx.get(id)!, 0) / aSucc.length : Infinity;
        const bAvg = bSucc.length ? bSucc.reduce((s, id) => s + nextIdx.get(id)!, 0) / bSucc.length : Infinity;
        return aAvg === bAvg ? 0 : aAvg - bAvg;
      });
    }
  }

  const startX = 72;
  const startY = 84;
  const primaryGap = direction === 'LR' ? 88 : 76;
  const secondaryGap = direction === 'LR' ? 56 : 64;

  const placed = new Map<string, { x: number; y: number }>();

  // Compute maximum cross-axis span so layers center nicely
  const layerCrossSpans = layers.map((group) =>
    group.reduce((sum, n, i) => sum + (direction === 'LR' ? n.h : n.w) + (i > 0 ? secondaryGap : 0), 0)
  );
  const maxCrossSpan = Math.max(240, ...layerCrossSpans);

  let primaryCursor = direction === 'LR' ? startX : startY;

  for (let l = 0; l < layers.length; l++) {
    const group = layers[l];
    const span = layerCrossSpans[l];
    const maxPrimary = Math.max(...group.map((n) => (direction === 'LR' ? n.w : n.h)));
    let crossCursor = (direction === 'LR' ? startY : startX) + (maxCrossSpan - span) / 2;

    for (const n of group) {
      if (direction === 'LR') {
        placed.set(n.id, {
          x: snap(primaryCursor + (maxPrimary - n.w) / 2),
          y: snap(crossCursor),
        });
        crossCursor += n.h + secondaryGap;
      } else {
        placed.set(n.id, {
          x: snap(crossCursor),
          y: snap(primaryCursor + (maxPrimary - n.h) / 2),
        });
        crossCursor += n.w + secondaryGap;
      }
    }
    primaryCursor += maxPrimary + primaryGap;
  }

  // Place isolated nodes cleanly in a separate strip below / beside the connected graph
  if (isolated.length > 0) {
    let isoX = startX;
    let isoY = direction === 'LR' ? startY + maxCrossSpan + 72 : primaryCursor + 48;
    const perRow = Math.max(3, Math.ceil(Math.sqrt(isolated.length * 2)));
    isolated.forEach((n, idx) => {
      if (idx > 0 && idx % perRow === 0) {
        isoX = startX;
        isoY += 120;
      }
      placed.set(n.id, { x: snap(isoX), y: snap(isoY) });
      isoX += n.w + 48;
    });
  }

  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const pos = placed.get(n.id);
      return pos ? { ...n, x: pos.x, y: pos.y } : n;
    }),
  };
}
