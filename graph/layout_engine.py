"""NetworkX-based automatic layered DAG layout engine."""

from __future__ import annotations

import networkx as nx

from config import GRID_SIZE
from graph.graph_models import GraphModel, LayoutDirection, NodeModel
from utils.helpers import snap_value


def compute_layout(
    graph: GraphModel,
    direction: LayoutDirection = "LR",
    snap: bool = True,
) -> GraphModel:
    """Arrange nodes without overlap using NetworkX directed layering.

    - Respects edge direction via longest-path topological ranks.
    - Gracefully breaks cycles in cyclic graphs.
    - Places disconnected/isolated nodes in a clean separate strip.
    - Supports 'LR' (left-to-right) and 'TD' (top-to-bottom).
    """
    if not graph.nodes:
        return graph

    node_map: dict[str, NodeModel] = {n.id: n for n in graph.nodes}
    di_graph = nx.DiGraph()
    for node in graph.nodes:
        di_graph.add_node(node.id)
    for edge in graph.edges:
        if edge.source in node_map and edge.target in node_map and edge.source != edge.target:
            di_graph.add_edge(edge.source, edge.target)

    # Separate isolated nodes from connected subgraph
    isolated_ids = [nid for nid in di_graph.nodes if di_graph.degree(nid) == 0]
    connected_ids = [nid for nid in di_graph.nodes if di_graph.degree(nid) > 0]

    layers: list[list[NodeModel]] = []
    if connected_ids:
        sub = di_graph.subgraph(connected_ids).copy()

        # Assign topological layer (breaks cycles by keeping shortest spanning DAG ranks)
        ranks: dict[str, int] = {nid: 0 for nid in sub.nodes}
        if nx.is_directed_acyclic_graph(sub):
            for nid in nx.topological_sort(sub):
                preds = list(sub.predecessors(nid))
                if preds:
                    ranks[nid] = max(ranks[p] + 1 for p in preds)
        else:
            # BFS layering starting from minimum in-degree roots
            roots = [n for n in sub.nodes if sub.in_degree(n) == 0]
            if not roots:
                roots = [min(sub.nodes, key=lambda n: sub.in_degree(n))]
            visited = set(roots)
            frontier = list(roots)
            depth = 0
            while frontier:
                next_frontier = []
                for nid in frontier:
                    ranks[nid] = depth
                    for succ in sub.successors(nid):
                        if succ not in visited:
                            visited.add(succ)
                            next_frontier.append(succ)
                frontier = next_frontier
                depth += 1
            for nid in sub.nodes:
                if nid not in visited:
                    ranks[nid] = depth

        max_rank = max(ranks.values())
        layers = [[] for _ in range(max_rank + 1)]
        for nid in connected_ids:
            layers[ranks[nid]].append(node_map[nid])

        # Barycenter ordering to reduce edge crossings
        for _ in range(2):
            for r in range(1, len(layers)):
                prev_pos = {n.id: i for i, n in enumerate(layers[r - 1])}

                def pred_score(node: NodeModel) -> float:
                    ps = [prev_pos[p] for p in sub.predecessors(node.id) if p in prev_pos]
                    return sum(ps) / len(ps) if ps else float("inf")

                layers[r].sort(key=pred_score)

            for r in range(len(layers) - 2, -1, -1):
                next_pos = {n.id: i for i, n in enumerate(layers[r + 1])}

                def succ_score(node: NodeModel) -> float:
                    ss = [next_pos[s] for s in sub.successors(node.id) if s in next_pos]
                    return sum(ss) / len(ss) if ss else float("inf")

                layers[r].sort(key=succ_score)

    start_x = 72.0
    start_y = 72.0
    primary_gap = 88.0 if direction == "LR" else 76.0
    secondary_gap = 56.0 if direction == "LR" else 64.0

    placed: dict[str, tuple[float, float]] = {}

    spans = [
        sum((n.height if direction == "LR" else n.width) for n in group)
        + secondary_gap * max(0, len(group) - 1)
        for group in layers
    ]
    max_span = max([240.0, *spans])

    primary_cursor = start_x if direction == "LR" else start_y
    for group, span in zip(layers, spans):
        max_primary = max((n.width if direction == "LR" else n.height) for n in group)
        cross_cursor = (start_y if direction == "LR" else start_x) + (max_span - span) / 2.0
        for node in group:
            if direction == "LR":
                px = primary_cursor + (max_primary - node.width) / 2.0
                py = cross_cursor
                cross_cursor += node.height + secondary_gap
            else:
                px = cross_cursor
                py = primary_cursor + (max_primary - node.height) / 2.0
                cross_cursor += node.width + secondary_gap
            placed[node.id] = (
                snap_value(px, GRID_SIZE, snap),
                snap_value(py, GRID_SIZE, snap),
            )
        primary_cursor += max_primary + primary_gap

    # Place isolated nodes neatly in a row below the connected graph
    if isolated_ids:
        iso_x = start_x
        iso_y = (start_y + max_span + 72.0) if direction == "LR" else (primary_cursor + 48.0)
        per_row = max(3, int((len(isolated_ids) * 2) ** 0.5))
        for idx, nid in enumerate(isolated_ids):
            node = node_map[nid]
            if idx > 0 and idx % per_row == 0:
                iso_x = start_x
                iso_y += 120.0
            placed[nid] = (
                snap_value(iso_x, GRID_SIZE, snap),
                snap_value(iso_y, GRID_SIZE, snap),
            )
            iso_x += node.width + 48.0

    new_nodes = [
        node.model_copy(update={"x": placed[node.id][0], "y": placed[node.id][1]})
        for node in graph.nodes
    ]
    return GraphModel(nodes=new_nodes, edges=list(graph.edges))
