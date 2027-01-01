"""Automated tests for NetworkX automatic layout engine."""

from __future__ import annotations

from graph.graph_models import EdgeModel, GraphModel, NodeModel
from graph.layout_engine import compute_layout


def _rects_overlap(a: NodeModel, b: NodeModel) -> bool:
    return not (
        a.x + a.width <= b.x
        or b.x + b.width <= a.x
        or a.y + a.height <= b.y
        or b.y + b.height <= a.y
    )


def test_lr_layout_respects_direction_and_avoids_overlap():
    graph = GraphModel(
        nodes=[
            NodeModel.create("a", "Start", "circle", 0, 0),
            NodeModel.create("b", "Middle", "rect", 0, 0),
            NodeModel.create("c", "End", "circle", 0, 0),
            NodeModel.create("iso", "Detached", "rect", 0, 0),
        ],
        edges=[
            EdgeModel(id="e1", source="a", target="b"),
            EdgeModel(id="e2", source="b", target="c"),
        ],
    )
    laid_out = compute_layout(graph, direction="LR")
    a, b, c = laid_out.get_node("a"), laid_out.get_node("b"), laid_out.get_node("c")
    assert a.x < b.x < c.x

    nodes = laid_out.nodes
    for i in range(len(nodes)):
        for j in range(i + 1, len(nodes)):
            assert not _rects_overlap(nodes[i], nodes[j])


def test_td_layout_handles_cycles():
    graph = GraphModel(
        nodes=[
            NodeModel.create("a", "A", "rect"),
            NodeModel.create("b", "B", "diamond"),
            NodeModel.create("c", "C", "rect"),
        ],
        edges=[
            EdgeModel(id="e1", source="a", target="b"),
            EdgeModel(id="e2", source="b", target="c"),
            EdgeModel(id="e3", source="c", target="a"),
        ],
    )
    laid_out = compute_layout(graph, direction="TD")
    assert len(laid_out.nodes) == 3
    nodes = laid_out.nodes
    for i in range(len(nodes)):
        for j in range(i + 1, len(nodes)):
            assert not _rects_overlap(nodes[i], nodes[j])
