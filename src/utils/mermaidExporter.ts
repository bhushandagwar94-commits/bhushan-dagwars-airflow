import type { Edge, Graph, LayoutDirection, Node } from '../state/graphStore';

function sanitizeMermaidText(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/["`[\]{}()|<>]/g, '')
    .trim() || 'Node';
}

function sanitizeMermaidId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[0-9]/.test(cleaned) ? `n_${cleaned}` : cleaned;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function toMermaid(graph: Graph, direction: LayoutDirection = 'TD'): string {
  if (graph.nodes.length === 0) {
    return `flowchart ${direction}`;
  }

  const idMap = new Map<string, string>();
  const used = new Set<string>();
  for (const n of graph.nodes) {
    let safeId = sanitizeMermaidId(n.id);
    let counter = 1;
    while (used.has(safeId)) {
      safeId = `${sanitizeMermaidId(n.id)}_${counter++}`;
    }
    used.add(safeId);
    idMap.set(n.id, safeId);
  }

  const lines: string[] = [`flowchart ${direction}`];

  for (const n of graph.nodes) {
    const id = idMap.get(n.id)!;
    const label = sanitizeMermaidText(n.label);
    if (n.shape === 'diamond') {
      lines.push(`    ${id}{"${label}"}`);
    } else if (n.shape === 'circle') {
      lines.push(`    ${id}(("${label}"))`);
    } else {
      lines.push(`    ${id}["${label}"]`);
    }
  }

  for (const e of graph.edges) {
    const from = idMap.get(e.from);
    const to = idMap.get(e.to);
    if (!from || !to) continue;
    if (e.label && e.label.trim()) {
      lines.push(`    ${from} -->|"${sanitizeMermaidText(e.label)}"| ${to}`);
    } else {
      lines.push(`    ${from} --> ${to}`);
    }
  }

  return lines.join('\n');
}

export function computeEdgeAnchors(a: Node, b: Node): { x1: number; y1: number; x2: number; y2: number; c1x: number; c1y: number; c2x: number; c2y: number; mx: number; my: number } {
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  let x1: number, y1: number, x2: number, y2: number;
  let c1x: number, c1y: number, c2x: number, c2y: number;

  if (Math.abs(dx) >= Math.abs(dy)) {
    // Horizontal connection
    if (dx >= 0) {
      x1 = a.x + a.w;
      y1 = acy;
      x2 = b.x;
      y2 = bcy;
    } else {
      x1 = a.x;
      y1 = acy;
      x2 = b.x + b.w;
      y2 = bcy;
    }
    const bend = Math.max(40, Math.abs(x2 - x1) * 0.45);
    c1x = x1 + (dx >= 0 ? bend : -bend);
    c1y = y1;
    c2x = x2 - (dx >= 0 ? bend : -bend);
    c2y = y2;
  } else {
    // Vertical connection
    if (dy >= 0) {
      x1 = acx;
      y1 = a.y + a.h;
      x2 = bcx;
      y2 = b.y;
    } else {
      x1 = acx;
      y1 = a.y;
      x2 = bcx;
      y2 = b.y + b.h;
    }
    const bend = Math.max(36, Math.abs(y2 - y1) * 0.45);
    c1x = x1;
    c1y = y1 + (dy >= 0 ? bend : -bend);
    c2x = x2;
    c2y = y2 - (dy >= 0 ? bend : -bend);
  }

  // Midpoint of cubic Bezier at t=0.5
  const mx = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
  const my = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;

  return { x1, y1, x2, y2, c1x, c1y, c2x, c2y, mx, my };
}

export function edgePathData(a: Node, b: Node): string {
  const p = computeEdgeAnchors(a, b);
  return `M ${p.x1} ${p.y1} C ${p.c1x} ${p.c1y}, ${p.c2x} ${p.c2y}, ${p.x2} ${p.y2}`;
}

export function exportGraphSvg(graph: Graph): string {
  const pad = 64;
  const minX = graph.nodes.length ? Math.min(...graph.nodes.map((n) => n.x)) - pad : 0;
  const minY = graph.nodes.length ? Math.min(...graph.nodes.map((n) => n.y)) - pad : 0;
  const maxX = graph.nodes.length ? Math.max(...graph.nodes.map((n) => n.x + n.w)) + pad : 800;
  const maxY = graph.nodes.length ? Math.max(...graph.nodes.map((n) => n.y + n.h)) + pad : 500;
  const width = Math.max(400, maxX - minX);
  const height = Math.max(300, maxY - minY);

  const nodeMap = new Map<string, Node>(graph.nodes.map((n) => [n.id, n]));

  const edgesSvg = graph.edges
    .map((e: Edge) => {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) return '';
      const p = computeEdgeAnchors(a, b);
      const d = `M ${p.x1} ${p.y1} C ${p.c1x} ${p.c1y}, ${p.c2x} ${p.c2y}, ${p.x2} ${p.y2}`;
      const labelSvg = e.label
        ? `<g><rect x="${p.mx - Math.max(24, e.label.length * 4.2 + 10)}" y="${p.my - 11}" width="${Math.max(48, e.label.length * 8.4 + 20)}" height="22" rx="11" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/><text x="${p.mx}" y="${p.my + 4}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" font-weight="600" fill="#475569">${escapeXml(e.label)}</text></g>`
        : '';
      return `<path d="${d}" stroke="#64748b" stroke-width="1.8" fill="none" marker-end="url(#airflow-arrow)"/>${labelSvg}`;
    })
    .join('\n  ');

  const nodesSvg = graph.nodes
    .map((n: Node) => {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      let shapeEl: string;
      if (n.shape === 'diamond') {
        shapeEl = `<polygon points="${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}" fill="#ffffff" stroke="#334155" stroke-width="1.6"/>`;
      } else if (n.shape === 'circle') {
        shapeEl = `<ellipse cx="${cx}" cy="${cy}" rx="${n.w / 2}" ry="${n.h / 2}" fill="#ffffff" stroke="#334155" stroke-width="1.6"/>`;
      } else {
        shapeEl = `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="#ffffff" stroke="#334155" stroke-width="1.6"/>`;
      }
      return `<g>${shapeEl}<text x="${cx}" y="${cy + 4.5}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="500" fill="#0f172a">${escapeXml(n.label)}</text></g>`;
    })
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">
  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#ffffff"/>
  <defs>
    <marker id="airflow-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3.5" orient="auto" markerUnits="strokeWidth">
      <path d="M0,0 L0,7 L8,3.5 z" fill="#64748b"/>
    </marker>
  </defs>
  ${edgesSvg}
  ${nodesSvg}
</svg>`;
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
