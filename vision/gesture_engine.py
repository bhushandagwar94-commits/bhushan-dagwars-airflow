"""Finite state machine translating MediaPipe hand features into diagram gestures."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

from vision.hand_tracker import HandDetection


class GestureState(str, Enum):
    IDLE = "IDLE"
    POINT = "POINT"
    PINCH_CREATE = "PINCH_CREATE"
    PINCH_DRAG = "PINCH_DRAG"
    PINCH_CONNECT = "PINCH_CONNECT"
    PINCH_HOLD = "PINCH_HOLD"
    OPEN_PALM = "OPEN_PALM"
    CLOSED_FIST = "CLOSED_FIST"
    RELEASE = "RELEASE"


@dataclass(frozen=True)
class GestureAction:
    """Output emitted on every frame update of the GestureEngine."""

    state: GestureState
    event: str = "NONE"  # NONE | CREATE_NODE | DRAG_START | DRAG_MOVE | DRAG_END | CONNECT_START | CONNECT_END | CANCEL | UNDO
    progress: float = 0.0  # 0..1 for dwell / fist countdown indicators
    node_id: Optional[str] = None
    target_id: Optional[str] = None
    is_pinching: bool = False


class GestureEngine:
    """Hysteresis-protected FSM with dwell creation and release-gated undo."""

    def __init__(
        self,
        pinch_sensitivity: float = 0.55,
        dwell_ms: float = 400.0,
        undo_hold_ms: float = 700.0,
    ) -> None:
        self.pinch_sensitivity = pinch_sensitivity
        self.dwell_s = max(0.2, dwell_ms / 1000.0)
        self.undo_hold_s = max(0.3, undo_hold_ms / 1000.0)

        self.state: GestureState = GestureState.IDLE
        self._state_since: float = 0.0
        self._pinch_active: bool = False
        self._pinch_consumed: bool = False
        self._fist_consumed: bool = False
        self._active_node_id: Optional[str] = None

    def configure(self, pinch_sensitivity: float, dwell_ms: float, undo_hold_ms: float = 700.0) -> None:
        self.pinch_sensitivity = max(0.1, min(0.95, float(pinch_sensitivity)))
        self.dwell_s = max(0.2, min(1.5, float(dwell_ms) / 1000.0))
        self.undo_hold_s = max(0.3, min(2.0, float(undo_hold_ms) / 1000.0))

    def _thresholds(self) -> tuple[float, float]:
        # Higher sensitivity -> easier pinch (wider enter threshold)
        enter_t = 0.24 + self.pinch_sensitivity * 0.20
        exit_t = enter_t + 0.14  # hysteresis gap prevents flickering
        return enter_t, exit_t

    def reset(self) -> None:
        self.state = GestureState.IDLE
        self._state_since = 0.0
        self._pinch_active = False
        self._pinch_consumed = False
        self._fist_consumed = False
        self._active_node_id = None

    def _transition(self, next_state: GestureState, now_s: float) -> None:
        if self.state != next_state:
            self.state = next_state
            self._state_since = now_s

    def update(
        self,
        detection: Optional[HandDetection],
        now_s: float,
        mode: str = "MOVE",
        hovered_node_id: Optional[str] = None,
    ) -> GestureAction:
        if detection is None:
            had_active = self.state in (
                GestureState.PINCH_DRAG,
                GestureState.PINCH_CONNECT,
                GestureState.PINCH_CREATE,
            )
            self.reset()
            return GestureAction(
                state=GestureState.IDLE,
                event="CANCEL" if had_active else "NONE",
            )

        enter_t, exit_t = self._thresholds()
        ratio = detection.pinch_distance_ratio
        if not self._pinch_active and ratio < enter_t:
            self._pinch_active = True
            self._pinch_consumed = False
        elif self._pinch_active and ratio > exit_t:
            self._pinch_active = False

        is_open_palm = (
            detection.thumb_extended
            and detection.index_extended
            and detection.middle_extended
            and detection.ring_extended
            and detection.pinky_extended
        )
        is_fist = (
            not detection.index_extended
            and not detection.middle_extended
            and not detection.ring_extended
            and not detection.pinky_extended
            and not self._pinch_active
        )
        is_point = (
            detection.index_extended
            and not detection.middle_extended
            and not detection.ring_extended
            and not detection.pinky_extended
        )

        if not is_fist:
            self._fist_consumed = False

        # 1. OPEN PALM cancels everything immediately
        if is_open_palm:
            had_active = self.state in (
                GestureState.PINCH_DRAG,
                GestureState.PINCH_CONNECT,
                GestureState.PINCH_CREATE,
                GestureState.CLOSED_FIST,
            )
            self._pinch_active = False
            self._pinch_consumed = False
            self._active_node_id = None
            self._transition(GestureState.OPEN_PALM, now_s)
            return GestureAction(
                state=GestureState.OPEN_PALM,
                event="CANCEL" if had_active else "NONE",
            )

        # 2. Pinch release commits active drag or connect
        if not self._pinch_active and self.state == GestureState.PINCH_DRAG and self._active_node_id:
            nid = self._active_node_id
            self._active_node_id = None
            self._transition(GestureState.RELEASE, now_s)
            return GestureAction(state=GestureState.RELEASE, event="DRAG_END", node_id=nid)

        if not self._pinch_active and self.state == GestureState.PINCH_CONNECT and self._active_node_id:
            src = self._active_node_id
            self._active_node_id = None
            self._transition(GestureState.RELEASE, now_s)
            return GestureAction(
                state=GestureState.RELEASE,
                event="CONNECT_END",
                node_id=src,
                target_id=hovered_node_id,
            )

        if not self._pinch_active and self.state in (GestureState.PINCH_CREATE, GestureState.PINCH_HOLD):
            self._pinch_consumed = False
            self._transition(GestureState.IDLE, now_s)

        # 3. Continue active drag / connect
        if self._pinch_active and self.state == GestureState.PINCH_DRAG and self._active_node_id:
            return GestureAction(
                state=GestureState.PINCH_DRAG,
                event="DRAG_MOVE",
                node_id=self._active_node_id,
                progress=1.0,
                is_pinching=True,
            )

        if self._pinch_active and self.state == GestureState.PINCH_CONNECT and self._active_node_id:
            return GestureAction(
                state=GestureState.PINCH_CONNECT,
                event="CONNECT_MOVE",
                node_id=self._active_node_id,
                progress=1.0,
                is_pinching=True,
            )

        # 4. Start or hold PINCH
        if self._pinch_active:
            if hovered_node_id and self.state != GestureState.PINCH_CREATE:
                self._active_node_id = hovered_node_id
                if mode == "CONNECT":
                    self._transition(GestureState.PINCH_CONNECT, now_s)
                    return GestureAction(
                        state=GestureState.PINCH_CONNECT,
                        event="CONNECT_START",
                        node_id=hovered_node_id,
                        progress=1.0,
                        is_pinching=True,
                    )
                self._transition(GestureState.PINCH_DRAG, now_s)
                return GestureAction(
                    state=GestureState.PINCH_DRAG,
                    event="DRAG_START",
                    node_id=hovered_node_id,
                    progress=1.0,
                    is_pinching=True,
                )

            if self.state != GestureState.PINCH_CREATE:
                self._transition(GestureState.PINCH_CREATE, now_s)

            if self._pinch_consumed:
                return GestureAction(
                    state=GestureState.PINCH_HOLD,
                    event="NONE",
                    progress=1.0,
                    is_pinching=True,
                )

            elapsed = max(0.0, now_s - self._state_since)
            progress = min(1.0, elapsed / self.dwell_s)
            if elapsed >= self.dwell_s:
                self._pinch_consumed = True
                return GestureAction(
                    state=GestureState.PINCH_CREATE,
                    event="CREATE_NODE",
                    progress=1.0,
                    is_pinching=True,
                )
            return GestureAction(
                state=GestureState.PINCH_CREATE,
                event="NONE",
                progress=progress,
                is_pinching=True,
            )

        # 5. CLOSED FIST -> 700ms countdown for single Undo
        if is_fist:
            if self.state != GestureState.CLOSED_FIST:
                self._transition(GestureState.CLOSED_FIST, now_s)
            if self._fist_consumed:
                return GestureAction(state=GestureState.CLOSED_FIST, event="NONE", progress=1.0)
            elapsed = max(0.0, now_s - self._state_since)
            progress = min(1.0, elapsed / self.undo_hold_s)
            if elapsed >= self.undo_hold_s:
                self._fist_consumed = True
                return GestureAction(state=GestureState.CLOSED_FIST, event="UNDO", progress=1.0)
            return GestureAction(state=GestureState.CLOSED_FIST, event="NONE", progress=progress)

        # 6. POINT cursor
        if is_point:
            self._transition(GestureState.POINT, now_s)
            return GestureAction(state=GestureState.POINT, event="NONE")

        self._transition(GestureState.IDLE, now_s)
        return GestureAction(state=GestureState.IDLE, event="NONE")
