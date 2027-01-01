"""Stateful GraphStore managing the active diagram, undo/redo history, and JSON persistence."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

from config import LOCAL_STATE_FILE, MAX_HISTORY_SNAPSHOTS
from graph import graph_operations as ops
from graph.graph_history import GraphHistory
from graph.graph_models import EdgeModel, GraphModel, LayoutDirection, NodeModel, ShapeType
from graph.layout_engine import compute_layout
from utils.validators import parse_and_validate_graph_json


class GraphStore:
    """Single source of truth for the flowchart graph and history."""

    def __init__(
        self,
        initial_graph: Optional[GraphModel] = None,
        persist_path: Optional[Path] = LOCAL_STATE_FILE,
        max_history: int = MAX_HISTORY_SNAPSHOTS,
    ) -> None:
        self.persist_path = persist_path
        self.history = GraphHistory(max_snapshots=max_history)
        self.graph: GraphModel = initial_graph.clone() if initial_graph else GraphModel()
        self.selected_node_id: Optional[str] = None
        self.selected_edge_id: Optional[str] = None

    def _commit(self, next_graph: GraphModel) -> None:
        self.history.record(self.graph)
        self.graph = next_graph
        self.save()

    def add_node(
        self,
        label: str,
        shape: ShapeType = "rect",
        x: float = 120.0,
        y: float = 120.0,
        node_id: Optional[str] = None,
    ) -> NodeModel:
        next_graph, node = ops.add_node(self.graph, label=label, shape=shape, x=x, y=y, node_id=node_id)
        self._commit(next_graph)
        self.selected_node_id = node.id
        self.selected_edge_id = None
        return node

    def move_node(self, node_id: str, x: float, y: float, record_history: bool = True) -> bool:
        target = self.graph.get_node(node_id)
        if target is None:
            return False
        if round(target.x) == round(x) and round(target.y) == round(y):
            return False
        next_graph = ops.move_node(self.graph, node_id, x, y)
        if record_history:
            self._commit(next_graph)
        else:
            self.graph = next_graph
            self.save()
        return True

    def rename_node(self, node_id: str, label: str) -> bool:
        target = self.graph.get_node(node_id)
        clean = label.strip()
        if target is None or not clean or target.label == clean:
            return False
        self._commit(ops.rename_node(self.graph, node_id, clean))
        return True

    def change_shape(self, node_id: str, shape: ShapeType) -> bool:
        target = self.graph.get_node(node_id)
        if target is None or target.shape == shape:
            return False
        self._commit(ops.change_shape(self.graph, node_id, shape))
        return True

    def duplicate_node(self, node_id: str) -> Optional[NodeModel]:
        next_graph, copy = ops.duplicate_node(self.graph, node_id)
        if copy is None:
            return None
        self._commit(next_graph)
        self.selected_node_id = copy.id
        return copy

    def delete_node(self, node_id: str) -> bool:
        if self.graph.get_node(node_id) is None:
            return False
        self._commit(ops.delete_node(self.graph, node_id))
        if self.selected_node_id == node_id:
            self.selected_node_id = None
        return True

    def connect_nodes(
        self, source: str, target: str, label: Optional[str] = None
    ) -> tuple[Optional[EdgeModel], Optional[str]]:
        next_graph, edge, error = ops.connect_nodes(self.graph, source, target, label=label)
        if error or edge is None:
            return None, error
        self._commit(next_graph)
        self.selected_edge_id = edge.id
        return edge, None

    def delete_edge(self, edge_id: str) -> bool:
        if self.graph.get_edge(edge_id) is None:
            return False
        self._commit(ops.delete_edge(self.graph, edge_id))
        if self.selected_edge_id == edge_id:
            self.selected_edge_id = None
        return True

    def update_edge_label(self, edge_id: str, label: Optional[str]) -> bool:
        target = self.graph.get_edge(edge_id)
        if target is None:
            return False
        clean = label.strip() if label else None
        if target.label == clean:
            return False
        self._commit(ops.update_edge_label(self.graph, edge_id, clean))
        return True

    def auto_layout(self, direction: LayoutDirection = "LR") -> None:
        if not self.graph.nodes:
            return
        self._commit(compute_layout(self.graph, direction=direction))

    def clear(self) -> bool:
        if not self.graph.nodes and not self.graph.edges:
            return False
        self._commit(GraphModel())
        self.selected_node_id = None
        self.selected_edge_id = None
        return True

    def load_graph(self, graph: GraphModel, record_history: bool = True) -> None:
        if record_history:
            self._commit(graph.clone())
        else:
            self.graph = graph.clone()
            self.history.clear()
            self.save()
        self.selected_node_id = None
        self.selected_edge_id = None

    def undo(self) -> bool:
        prev = self.history.undo(self.graph)
        if prev is None:
            return False
        self.graph = prev
        self.save()
        return True

    def redo(self) -> bool:
        nxt = self.history.redo(self.graph)
        if nxt is None:
            return False
        self.graph = nxt
        self.save()
        return True

    def save(self) -> None:
        if self.persist_path is None:
            return
        try:
            self.persist_path.parent.mkdir(parents=True, exist_ok=True)
            self.persist_path.write_text(
                self.graph.model_dump_json(indent=2),
                encoding="utf-8",
            )
        except OSError:
            pass

    @classmethod
    def load_from_disk(cls, path: Path = LOCAL_STATE_FILE) -> Optional["GraphStore"]:
        if not path.exists():
            return None
        try:
            text = path.read_text(encoding="utf-8")
            graph, err = parse_and_validate_graph_json(text)
            if err or graph is None or not graph.nodes:
                return None
            return cls(initial_graph=graph, persist_path=path)
        except OSError:
            return None

    def to_json(self) -> str:
        return json.dumps(self.graph.model_dump(), indent=2)
