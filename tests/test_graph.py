"""Automated tests for GraphStore, graph operations, and bounded undo/redo history."""

from __future__ import annotations

from graph.graph_store import GraphStore


def test_node_crud_and_shape_change():
    store = GraphStore(persist_path=None)
    n1 = store.add_node("Start", shape="circle", x=100, y=100)
    assert len(store.graph.nodes) == 1

    assert store.move_node(n1.id, 240, 180)
    assert store.graph.get_node(n1.id).x == 240

    assert store.rename_node(n1.id, "Begin")
    assert store.graph.get_node(n1.id).label == "Begin"

    assert store.change_shape(n1.id, "diamond")
    assert store.graph.get_node(n1.id).shape == "diamond"

    copy = store.duplicate_node(n1.id)
    assert copy is not None
    assert len(store.graph.nodes) == 2

    assert store.delete_node(copy.id)
    assert len(store.graph.nodes) == 1


def test_edge_creation_and_duplicate_prevention():
    store = GraphStore(persist_path=None)
    a = store.add_node("A")
    b = store.add_node("B")

    # Self-connection rejected
    edge, err = store.connect_nodes(a.id, a.id)
    assert edge is None and err is not None

    # First valid edge succeeds
    edge, err = store.connect_nodes(a.id, b.id, label="Next")
    assert edge is not None and err is None
    assert len(store.graph.edges) == 1

    # Duplicate edge rejected
    dup, err = store.connect_nodes(a.id, b.id)
    assert dup is None and err is not None

    # Deleting source node removes incident edge
    store.delete_node(a.id)
    assert len(store.graph.edges) == 0


def test_undo_redo_and_history_cap():
    store = GraphStore(persist_path=None, max_history=50)
    for i in range(60):
        store.add_node(f"Node {i}")

    assert store.history.undo_count == 50
    assert len(store.graph.nodes) == 60

    assert store.undo()
    assert len(store.graph.nodes) == 59
    assert store.redo()
    assert len(store.graph.nodes) == 60
