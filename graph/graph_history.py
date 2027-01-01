"""Bounded snapshot history manager for Undo/Redo."""

from __future__ import annotations

from collections import deque
from typing import Optional

from config import MAX_HISTORY_SNAPSHOTS
from graph.graph_models import GraphModel


class GraphHistory:
    """Stores up to `max_snapshots` immutable deep copies for deterministic undo/redo."""

    def __init__(self, max_snapshots: int = MAX_HISTORY_SNAPSHOTS) -> None:
        self.max_snapshots = max(1, max_snapshots)
        self._past: deque[GraphModel] = deque(maxlen=self.max_snapshots)
        self._future: deque[GraphModel] = deque(maxlen=self.max_snapshots)

    @property
    def can_undo(self) -> bool:
        return len(self._past) > 0

    @property
    def can_redo(self) -> bool:
        return len(self._future) > 0

    @property
    def undo_count(self) -> int:
        return len(self._past)

    @property
    def redo_count(self) -> int:
        return len(self._future)

    def record(self, snapshot: GraphModel) -> None:
        """Push the pre-change snapshot and clear the redo stack."""
        self._past.append(snapshot.clone())
        self._future.clear()

    def undo(self, current: GraphModel) -> Optional[GraphModel]:
        """Pop the most recent past state and push `current` onto redo stack."""
        if not self._past:
            return None
        previous = self._past.pop()
        self._future.appendleft(current.clone())
        return previous.clone()

    def redo(self, current: GraphModel) -> Optional[GraphModel]:
        """Pop the next future state and push `current` onto undo stack."""
        if not self._future:
            return None
        nxt = self._future.popleft()
        self._past.append(current.clone())
        return nxt.clone()

    def clear(self) -> None:
        self._past.clear()
        self._future.clear()
