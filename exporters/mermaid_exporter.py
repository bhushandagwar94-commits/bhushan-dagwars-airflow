"""Deterministic Mermaid flowchart exporter."""

from __future__ import annotations

import re

from graph.graph_models import GraphModel, LayoutDirection


def _safe_id(raw_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", raw_id)
    if not cleaned:
        return "node"
    return f"n_{cleaned}" if cleaned[0].isdigit() else cleaned


def _safe_label(text: str) -> str:
    cleaned = re.sub(r"[\r\n]+", " ", text)
    cleaned = re.sub(r'["`\[\]{}()|<>]', "", cleaned).strip()
    return cleaned or "Node"


def export_mermaid(graph: GraphModel, direction: LayoutDirection = "TD") -> str:
    """Convert a GraphModel into valid Mermaid flowchart syntax."""
    lines: list[str] = [f"flowchart {direction}"]
    id_map: dict[str, str] = {}
    used: set[str] = set()

    for node in graph.nodes:
        safe = _safe_id(node.id)
        idx = 1
        while safe in used:
            safe = f"{_safe_id(node.id)}_{idx}"
            idx += 1
        used.add(safe)
        id_map[node.id] = safe

        label = _safe_label(node.label)
        if node.shape == "diamond":
            lines.append(f'    {safe}{{"{label}"}}')
        elif node.shape == "circle":
            lines.append(f'    {safe}(("{label}"))')
        else:
            lines.append(f'    {safe}["{label}"]')

    for edge in graph.edges:
        src = id_map.get(edge.source)
        tgt = id_map.get(edge.target)
        if not src or not tgt:
            continue
        if edge.label:
            lines.append(f'    {src} -->|"{_safe_label(edge.label)}"| {tgt}')
        else:
            lines.append(f"    {src} --> {tgt}")

    return "\n".join(lines)
