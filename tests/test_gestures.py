"""Automated tests for GestureEngine, hand feature extraction, and One Euro smoothing."""

from __future__ import annotations

import numpy as np

from vision.filters import OneEuroFilter2D
from vision.gesture_engine import GestureEngine, GestureState
from vision.hand_tracker import HandDetection, compute_hand_features


def _make_hand(
    pinch_ratio: float = 0.8,
    thumb: bool = True,
    index: bool = True,
    middle: bool = False,
    ring: bool = False,
    pinky: bool = False,
    pointer: tuple[float, float] = (0.5, 0.5),
) -> HandDetection:
    return HandDetection(
        landmarks=np.zeros((21, 3), dtype=np.float32),
        pointer=pointer,
        hand_scale=0.2,
        pinch_distance_ratio=pinch_ratio,
        thumb_extended=thumb,
        index_extended=index,
        middle_extended=middle,
        ring_extended=ring,
        pinky_extended=pinky,
        confidence=0.92,
    )


def test_point_gesture_classification():
    engine = GestureEngine()
    hand = _make_hand(pinch_ratio=0.9, thumb=False, index=True)
    out = engine.update(hand, now_s=1.0)
    assert out.state == GestureState.POINT
    assert out.event == "NONE"


def test_pinch_dwell_creates_single_node_only():
    engine = GestureEngine(pinch_sensitivity=0.55, dwell_ms=400)
    pinch = _make_hand(pinch_ratio=0.15, thumb=False, index=True)

    a1 = engine.update(pinch, now_s=1.0)
    assert a1.state == GestureState.PINCH_CREATE
    assert a1.event == "NONE"

    a2 = engine.update(pinch, now_s=1.25)
    assert a2.event == "NONE"
    assert 0.5 < a2.progress < 0.7

    a3 = engine.update(pinch, now_s=1.45)
    assert a3.event == "CREATE_NODE"

    # Holding continuously must NOT create a second node
    a4 = engine.update(pinch, now_s=2.0)
    assert a4.event == "NONE"
    assert a4.state == GestureState.PINCH_HOLD


def test_pinch_hysteresis_and_connect_mode():
    engine = GestureEngine(pinch_sensitivity=0.55, dwell_ms=400)
    pinch = _make_hand(pinch_ratio=0.15, thumb=False, index=True)

    start = engine.update(pinch, now_s=1.0, mode="CONNECT", hovered_node_id="n1")
    assert start.event == "CONNECT_START"
    assert start.node_id == "n1"

    # Ratio inside hysteresis band (0.40) stays latched
    mid = _make_hand(pinch_ratio=0.40, thumb=False, index=True)
    keep = engine.update(mid, now_s=1.2, mode="CONNECT", hovered_node_id="n2")
    assert keep.event == "CONNECT_MOVE"

    # Wide release exceeds exit threshold
    release = _make_hand(pinch_ratio=0.80, thumb=False, index=True)
    end = engine.update(release, now_s=1.4, mode="CONNECT", hovered_node_id="n2")
    assert end.event == "CONNECT_END"
    assert end.node_id == "n1"
    assert end.target_id == "n2"


def test_open_palm_cancels_active_drag():
    engine = GestureEngine()
    pinch = _make_hand(pinch_ratio=0.15)
    engine.update(pinch, now_s=1.0, mode="MOVE", hovered_node_id="n1")

    palm = _make_hand(pinch_ratio=1.0, thumb=True, index=True, middle=True, ring=True, pinky=True)
    out = engine.update(palm, now_s=1.2)
    assert out.state == GestureState.OPEN_PALM
    assert out.event == "CANCEL"


def test_closed_fist_triggers_single_undo_after_700ms():
    engine = GestureEngine(undo_hold_ms=700)
    fist = _make_hand(pinch_ratio=0.8, thumb=False, index=False, middle=False, ring=False, pinky=False)

    assert engine.update(fist, now_s=1.0).event == "NONE"
    assert engine.update(fist, now_s=1.5).event == "NONE"
    assert engine.update(fist, now_s=1.75).event == "UNDO"
    # Continuous fist must not trigger a second undo until released
    assert engine.update(fist, now_s=2.6).event == "NONE"

    # Release and re-fist triggers undo again
    engine.update(_make_hand(pinch_ratio=0.9, index=True), now_s=2.8)
    engine.update(fist, now_s=3.0)
    assert engine.update(fist, now_s=3.75).event == "UNDO"


def test_compute_hand_features_pinch_ratio():
    lm = np.zeros((21, 3), dtype=np.float32)
    lm[0] = [0.5, 0.8, 0.0]  # wrist
    lm[9] = [0.5, 0.5, 0.0]  # middle MCP -> hand_scale = 0.3
    lm[4] = [0.48, 0.4, 0.0]  # thumb tip
    lm[8] = [0.50, 0.4, 0.0]  # index tip -> dist = 0.02, ratio ~= 0.067
    lm[6] = [0.50, 0.55, 0.0]  # index PIP
    det = compute_hand_features(lm, confidence=0.88)
    assert det.hand_scale > 0.29
    assert det.pinch_distance_ratio < 0.1
    assert det.index_extended is True


def test_one_euro_filter_smooths_jitter():
    flt = OneEuroFilter2D(smoothing=0.8)
    x0, _ = flt.filter(100.0, 100.0, 0.0)
    x1, _ = flt.filter(120.0, 100.0, 0.033)
    assert x0 == 100.0
    assert 100.0 < x1 < 120.0
