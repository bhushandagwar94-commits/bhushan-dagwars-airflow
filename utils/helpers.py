"""Shared helper utilities for AirFlow Diagrammer."""

from __future__ import annotations

import uuid
from typing import Tuple


def generate_id(prefix: str = "n") -> str:
    """Return a short deterministic-format unique identifier."""
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def clamp(value: float, low: float, high: float) -> float:
    """Clamp numeric value into [low, high]."""
    return max(low, min(high, value))


def snap_value(value: float, grid: int = 24, enabled: bool = True) -> float:
    """Snap coordinate to the nearest grid increment when enabled."""
    if not enabled or grid <= 0:
        return float(round(value))
    return float(round(value / grid) * grid)


def distance_2d(p1: Tuple[float, float], p2: Tuple[float, float]) -> float:
    """Euclidean distance between two 2D points."""
    dx = p1[0] - p2[0]
    dy = p1[1] - p2[1]
    return (dx * dx + dy * dy) ** 0.5
