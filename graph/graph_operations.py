"""Pure graph transformation operations returning new GraphModel instances."""

from __future__ import annotations

from typing import Optional

from config import DEFAULT_DIMENSIONS
from graph.graph_models import EdgeModel, GraphModel, NodeModel, ShapeType
from utils.helpers import generate_id


def add_node(
    graph: GraphModel,
    label: str,
    shape: ShapeType = "rect",
    x: float = 120.0,
    y: float = 120.0,
    node_id: Optional[str] = None,
) -> tuple[GraphModel, NodeModel]:
    """Return a new graph with the node appended."""
    nid = node_id or generate_id("n")
    if graph.get_node(nid) is not None:
        raise ValueError(f"Node with id '{nid}' already exists.")
    node = NodeModel.create(node_id=nid, label=label, shape=shape, x=x, y=y)
    next_graph = GraphModel(nodes=[*graph.nodes, node], edges=list(graph.edges))
    return next_graph, node


def move_node(graph: GraphModel, node_id: str, x: float, y: float) -> GraphModel:
    """Return a new graph with the target node moved to (x, y)."""
    nodes = [
        n.model_copy(update={"x": float(x), "y": float(y)}) if n.id == node_id else n
        for n in graph.nodes
    ]
    return GraphModel(nodes=nodes, edges=list(graph.edges))


def rename_node(graph: GraphModel, node_id: str, label: str) -> GraphModel:
    """Return a new graph with the target node renamed."""
    clean = label.strip()
    if not clean:
        return graph
    nodes = [
        n.model_copy(update={"label": clean}) if n.id == node_id else n
        for n in graph.nodes
    ]
    return GraphModel(nodes=nodes, edges=list(graph.edges))


def change_shape(graph: GraphModel, node_id: str, shape: ShapeType) -> GraphModel:
    """Return a new graph with the target node shape updated while keeping its center."""
    w, h = DEFAULT_DIMENSIONS.get(shape, (156, 58))
    nodes = []
    for n in graph.nodes:
        if n.id == node_id:
            cx = n.x + n.width / 2
            cy = n.y + n.height / 2
            nodes.append(
                n.model_copy(
                    update={
                        "shape": shape,
                        "width": w,
                        "height": h,
                        "x": round(cx - w / 2),
                        "y": round(cy - h / 2),
                    }
                )
            )
        else:
            nodes.append(n)
    return GraphModel(nodes=nodes, edges=list(graph.edges))


def duplicate_node(
    graph: GraphModel, node_id: str, offset_x: float = 36.0, offset_y: float = 36.0
) -> tuple[GraphModel, Optional[NodeModel]]:
    """Duplicate an existing node slightly offset from the original."""
    orig = graph.get_node(node_id)
    if orig is None:
        return graph, None
    copy = orig.model_copy(
        update={
            "id": generate_id("n"),
            "label": f"{orig.label} (copy)",
            "x": orig.x + offset_x,
            "y": orig.y + offset_y,
        }
    )
    return GraphModel(nodes=[*graph.nodes, copy], edges=list(graph.edges)), copy


def delete_node(graph: GraphModel, node_id: str) -> GraphModel:
    """Delete a node and all incident edges."""
    nodes = [n for n in graph.nodes if n.id != node_id]
    edges = [e for e in graph.edges if e.source != node_id and e.target != node_id]
    return GraphModel(nodes=nodes, edges=edges)


def connect_nodes(
    graph: GraphModel,
    source: str,
    target: str,
    label: Optional[str] = None,
    edge_id: Optional[str] = None,
) -> tuple[GraphModel, Optional[EdgeModel], Optional[str]]:
    """Create a directed edge between two distinct nodes, preventing duplicates & self-loops.

    Returns (graph, new_edge_or_none, error_reason_or_none).
    """
    if source == target:
        return graph, None, "Self-connections are not allowed."
    if graph.get_node(source) is None or graph.get_node(target) is None:
        return graph, None, "Source or target node does not exist."
    if graph.has_edge_between(source, target):
        return graph, None, "Those nodes are already connected."

    edge = EdgeModel(id=edge_id or generate_id("e"), source=source, target=target, label=label)
    next_graph = GraphModel(nodes=list(graph.nodes), edges=[*graph.edges, edge])
    return next_graph, edge, None


def delete_edge(graph: GraphModel, edge_id: str) -> GraphModel:
    """Remove an edge by its ID."""
    return GraphModel(nodes=list(graph.nodes), edges=[e for e in graph.edges if e.id != edge_id])


def update_edge_label(graph: GraphModel, edge_id: str, label: Optional[str]) -> GraphModel:
    """Update or clear the label on an edge."""
    clean = label.strip() if label else None
    edges = [
        e.model_copy(update={"label": clean}) if e.id == edge_id else e
        for e in graph.edges
    ]
    return GraphModel(nodes=list(graph.nodes), edges=edges)
