"""Validation utilities for imported graph JSON and settings."""

from __future__ import annotations

import json
from typing import Any, Tuple

from pydantic import ValidationError

from graph.graph_models import GraphModel


def validate_graph_payload(raw: Any) -> Tuple[GraphModel | None, str | None]:
    """Validate arbitrary parsed JSON data into a clean GraphModel.

    Returns (graph, error_message). Automatically removes dangling edges,
    self-loops, and duplicate source->target edges while reporting structural errors.
    """
    if not isinstance(raw, dict):
        return None, "Diagram JSON must be an object containing 'nodes' and 'edges' lists."
    if "nodes" not in raw or "edges" not in raw:
        return None, "Diagram JSON must include both 'nodes' and 'edges' keys."
    if not isinstance(raw["nodes"], list) or not isinstance(raw["edges"], list):
        return None, "'nodes' and 'edges' must both be JSON arrays."

    try:
        graph = GraphModel.model_validate(raw)
    except ValidationError as exc:
        first = exc.errors()[0]
        loc = ".".join(str(part) for part in first.get("loc", ()))
        return None, f"Invalid field '{loc}': {first.get('msg', 'validation failed')}"

    # Check unique node IDs
    node_ids: set[str] = set()
    for node in graph.nodes:
        if node.id in node_ids:
            return None, f"Duplicate node id '{node.id}' found."
        node_ids.add(node.id)

    # Filter out self-loops, dangling references, and duplicate edge pairs
    clean_edges = []
    seen_pairs: set[tuple[str, str]] = set()
    seen_edge_ids: set[str] = set()
    for edge in graph.edges:
        if edge.source == edge.target:
            continue
        if edge.source not in node_ids or edge.target not in node_ids:
            continue
        pair = (edge.source, edge.target)
        if pair in seen_pairs:
            continue
        if edge.id in seen_edge_ids:
            continue
        seen_pairs.add(pair)
        seen_edge_ids.add(edge.id)
        clean_edges.append(edge)

    return GraphModel(nodes=graph.nodes, edges=clean_edges), None


def parse_and_validate_graph_json(text: str) -> Tuple[GraphModel | None, str | None]:
    """Parse raw JSON string and validate as a GraphModel."""
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        return None, f"Invalid JSON syntax at line {exc.lineno}, column {exc.colno}."
    return validate_graph_payload(payload)
