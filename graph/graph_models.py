"""Pydantic data models for AirFlow Diagrammer graphs."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from config import DEFAULT_DIMENSIONS

ShapeType = Literal["rect", "diamond", "circle"]
LayoutDirection = Literal["LR", "TD"]


class NodeModel(BaseModel):
    """Represents a single flowchart node."""

    id: str = Field(..., min_length=1, max_length=64)
    label: str = Field(default="New step", max_length=120)
    shape: ShapeType = "rect"
    x: float = 120.0
    y: float = 120.0
    width: float = Field(default=156.0, ge=48.0, le=480.0)
    height: float = Field(default=58.0, ge=36.0, le=320.0)

    @field_validator("id")
    @classmethod
    def strip_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean:
            raise ValueError("Node id cannot be empty.")
        return clean

    @field_validator("label")
    @classmethod
    def sanitize_label(cls, value: str) -> str:
        return value.strip() or "Untitled"

    @classmethod
    def create(
        cls,
        node_id: str,
        label: str,
        shape: ShapeType = "rect",
        x: float = 120.0,
        y: float = 120.0,
    ) -> "NodeModel":
        w, h = DEFAULT_DIMENSIONS.get(shape, (156, 58))
        return cls(id=node_id, label=label, shape=shape, x=x, y=y, width=w, height=h)


class EdgeModel(BaseModel):
    """Represents a directed edge between two nodes."""

    id: str = Field(..., min_length=1, max_length=64)
    source: str = Field(..., min_length=1, max_length=64)
    target: str = Field(..., min_length=1, max_length=64)
    label: Optional[str] = Field(default=None, max_length=60)

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None


class GraphModel(BaseModel):
    """Complete flowchart graph containing nodes and directed edges."""

    nodes: list[NodeModel] = Field(default_factory=list)
    edges: list[EdgeModel] = Field(default_factory=list)

    def clone(self) -> "GraphModel":
        return self.model_copy(deep=True)

    def get_node(self, node_id: str) -> Optional[NodeModel]:
        for node in self.nodes:
            if node.id == node_id:
                return node
        return None

    def get_edge(self, edge_id: str) -> Optional[EdgeModel]:
        for edge in self.edges:
            if edge.id == edge_id:
                return edge
        return None

    def has_edge_between(self, source: str, target: str) -> bool:
        return any(e.source == source and e.target == target for e in self.edges)
