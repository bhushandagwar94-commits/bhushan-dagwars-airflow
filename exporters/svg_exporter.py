"""Native SVG exporter producing clean, standards-compliant vector diagrams."""

from __future__ import annotations

from html import escape

from graph.graph_models import EdgeModel, GraphModel, NodeModel


def compute_edge_geometry(
    src: NodeModel, tgt: NodeModel
) -> tuple[float, float, float, float, float, float, float, float, float, float]:
    """Return (x1, y1, c1x, c1y, c2x, c2y, x2, y2, mid_x, mid_y) for cubic Bezier edge."""
    scx, scy = src.x + src.width / 2, src.y + src.height / 2
    tcx, tcy = tgt.x + tgt.width / 2, tgt.y + tgt.height / 2
    dx, dy = tcx - scx, tcy - scy

    if abs(dx) >= abs(dy):
        if dx >= 0:
            x1, y1 = src.x + src.width, scy
            x2, y2 = tgt.x, tcy
        else:
            x1, y1 = src.x, scy
            x2, y2 = tgt.x + tgt.width, tcy
        bend = max(40.0, abs(x2 - x1) * 0.45)
        sign = 1.0 if dx >= 0 else -1.0
        c1x, c1y = x1 + sign * bend, y1
        c2x, c2y = x2 - sign * bend, y2
    else:
        if dy >= 0:
            x1, y1 = scx, src.y + src.height
            x2, y2 = tcx, tgt.y
        else:
            x1, y1 = scx, src.y
            x2, y2 = tcx, tgt.y + tgt.height
        bend = max(36.0, abs(y2 - y1) * 0.45)
        sign = 1.0 if dy >= 0 else -1.0
        c1x, c1y = x1, y1 + sign * bend
        c2x, c2y = x2, y2 - sign * bend

    mx = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2
    my = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2
    return x1, y1, c1x, c1y, c2x, c2y, x2, y2, mx, my


def _render_edge(edge: EdgeModel, node_map: dict[str, NodeModel]) -> str:
    src = node_map.get(edge.source)
    tgt = node_map.get(edge.target)
    if not src or not tgt:
        return ""
    x1, y1, c1x, c1y, c2x, c2y, x2, y2, mx, my = compute_edge_geometry(src, tgt)
    path = f'<path d="M {x1:.1f} {y1:.1f} C {c1x:.1f} {c1y:.1f}, {c2x:.1f} {c2y:.1f}, {x2:.1f} {y2:.1f}" stroke="#64748B" stroke-width="1.8" fill="none" marker-end="url(#airflow-arrow)"/>'
    if edge.label:
        pill_w = max(46.0, len(edge.label) * 7.8 + 18.0)
        pill = (
            f'<rect x="{mx - pill_w / 2:.1f}" y="{my - 11:.1f}" width="{pill_w:.1f}" height="22" '
            f'rx="11" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/>'
            f'<text x="{mx:.1f}" y="{my + 4:.1f}" text-anchor="middle" '
            f'font-family="Inter, Arial, sans-serif" font-size="11" font-weight="600" fill="#475569">'
            f"{escape(edge.label)}</text>"
        )
        return f"<g>{path}{pill}</g>"
    return f"<g>{path}</g>"


def _render_node(node: NodeModel) -> str:
    cx = node.x + node.width / 2
    cy = node.y + node.height / 2
    if node.shape == "diamond":
        pts = f"{cx:.1f},{node.y:.1f} {node.x + node.width:.1f},{cy:.1f} {cx:.1f},{node.y + node.height:.1f} {node.x:.1f},{cy:.1f}"
        shape_svg = f'<polygon points="{pts}" fill="#FFFFFF" stroke="#334155" stroke-width="1.6"/>'
    elif node.shape == "circle":
        shape_svg = f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{node.width / 2:.1f}" ry="{node.height / 2:.1f}" fill="#FFFFFF" stroke="#334155" stroke-width="1.6"/>'
    else:
        shape_svg = f'<rect x="{node.x:.1f}" y="{node.y:.1f}" width="{node.width:.1f}" height="{node.height:.1f}" rx="10" fill="#FFFFFF" stroke="#334155" stroke-width="1.6"/>'
    text_svg = (
        f'<text x="{cx:.1f}" y="{cy + 4.5:.1f}" text-anchor="middle" '
        f'font-family="Inter, Arial, sans-serif" font-size="13" font-weight="500" fill="#0F172A">'
        f"{escape(node.label)}</text>"
    )
    return f"<g>{shape_svg}{text_svg}</g>"


def export_svg(graph: GraphModel, padding: int = 64) -> str:
    """Export the current GraphModel as a standalone SVG string."""
    if graph.nodes:
        min_x = min(n.x for n in graph.nodes) - padding
        min_y = min(n.y for n in graph.nodes) - padding
        max_x = max(n.x + n.width for n in graph.nodes) + padding
        max_y = max(n.y + n.height for n in graph.nodes) + padding
    else:
        min_x, min_y, max_x, max_y = 0.0, 0.0, 800.0, 480.0

    width = max(400.0, max_x - min_x)
    height = max(280.0, max_y - min_y)
    node_map = {n.id: n for n in graph.nodes}

    edges_svg = "\n  ".join(e_svg for e in graph.edges if (e_svg := _render_edge(e, node_map)))
    nodes_svg = "\n  ".join(_render_node(n) for n in graph.nodes)

    return (
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:.0f}" height="{height:.0f}" '
        f'viewBox="{min_x:.1f} {min_y:.1f} {width:.1f} {height:.1f}">\n'
        f'  <rect x="{min_x:.1f}" y="{min_y:.1f}" width="{width:.1f}" height="{height:.1f}" fill="#FFFFFF"/>\n'
        f'  <defs>\n'
        f'    <marker id="airflow-arrow" markerWidth="9" markerHeight="9" refX="7.5" refY="3.5" orient="auto" markerUnits="strokeWidth">\n'
        f'      <path d="M0,0 L0,7 L8,3.5 z" fill="#64748B"/>\n'
        f'    </marker>\n'
        f'  </defs>\n'
        f"  {edges_svg}\n"
        f"  {nodes_svg}\n"
        f"</svg>"
    )
