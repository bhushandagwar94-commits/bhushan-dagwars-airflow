"""JSON export and validated import helpers for AirFlow Diagrammer."""

from __future__ import annotations

import json
from typing import Tuple

from graph.graph_models import GraphModel
from utils.validators import parse_and_validate_graph_json


def export_json(graph: GraphModel) -> str:
    """Serialize GraphModel to formatted UTF-8 JSON."""
    return json.dumps(graph.model_dump(), indent=2)


def import_json(raw_text: str) -> Tuple[GraphModel | None, str | None]:
    """Parse and validate an imported JSON diagram string."""
    return parse_and_validate_graph_json(raw_text)
