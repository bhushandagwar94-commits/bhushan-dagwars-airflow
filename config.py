"""Central configuration for AirFlow Diagrammer."""

from __future__ import annotations

from pathlib import Path

APP_NAME = "AirFlow Diagrammer"
APP_VERSION = "2.0.0"

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SAMPLES_DIR = DATA_DIR / "samples"
ASSETS_DIR = BASE_DIR / "assets"
LOCAL_STATE_FILE = DATA_DIR / "current_diagram.json"
SETTINGS_FILE = DATA_DIR / "settings.json"
MODEL_PATH = DATA_DIR / "hand_landmarker.task"

MEDIAPIPE_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)

# Graph defaults
GRID_SIZE = 24
MAX_HISTORY_SNAPSHOTS = 50
DEFAULT_LAYOUT_DIRECTION = "LR"

DEFAULT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "rect": (156, 58),
    "diamond": (152, 92),
    "circle": (96, 96),
}

# Vision defaults
CAMERA_WIDTH = 640
CAMERA_HEIGHT = 480
CAMERA_TARGET_FPS = 30
DEFAULT_SETTINGS: dict[str, object] = {
    "smoothing": 0.55,
    "pinch_sensitivity": 0.55,
    "dwell_ms": 400,
    "undo_hold_ms": 700,
    "snap_to_grid": True,
    "camera_index": 0,
    "show_camera": True,
    "mirror_camera": True,
    "layout_direction": "LR",
}

# Palette (clean productivity light theme)
COLORS = {
    "bg": "#FFFFFF",
    "surface": "#F8FAFC",
    "ink": "#0F172A",
    "ink_secondary": "#475569",
    "ink_muted": "#94A3B8",
    "border": "#E2E8F0",
    "border_strong": "#CBD5E1",
    "accent": "#2563EB",
    "accent_hover": "#1D4ED8",
    "accent_soft": "#EFF6FF",
    "success": "#16A34A",
    "danger": "#DC2626",
}
