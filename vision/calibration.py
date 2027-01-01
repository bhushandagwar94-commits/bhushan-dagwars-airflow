"""Calibration helpers and local settings persistence."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from config import DEFAULT_SETTINGS, SETTINGS_FILE


def load_settings(path: Path = SETTINGS_FILE) -> dict[str, Any]:
    """Load persisted user settings merged onto defaults."""
    settings = dict(DEFAULT_SETTINGS)
    if path.exists():
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                settings.update(raw)
        except (OSError, json.JSONDecodeError):
            pass
    return settings


def save_settings(settings: dict[str, Any], path: Path = SETTINGS_FILE) -> None:
    """Persist settings locally as JSON."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    except OSError:
        pass


def draw_calibration_guide(bgr_frame: np.ndarray, hand_detected: bool) -> np.ndarray:
    """Overlay a clean framing box guiding users where to hold their hand."""
    frame = bgr_frame.copy()
    h, w = frame.shape[:2]
    margin_x = int(w * 0.18)
    margin_y = int(h * 0.16)
    color = (22, 163, 74) if hand_detected else (37, 99, 235)
    # OpenCV uses BGR
    bgr_color = (color[2], color[1], color[0])

    cv2.rectangle(
        frame,
        (margin_x, margin_y),
        (w - margin_x, h - margin_y),
        bgr_color,
        2,
        cv2.LINE_AA,
    )
    text = "Hand detected - hold steady" if hand_detected else "Place one hand inside the frame"
    cv2.putText(
        frame,
        text,
        (margin_x + 12, margin_y - 10),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        bgr_color,
        2,
        cv2.LINE_AA,
    )
    return frame
