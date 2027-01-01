"""MediaPipe Hand Landmarker tracker with GPU->CPU fallback and normalized metrics."""

from __future__ import annotations

import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np

from config import MEDIAPIPE_MODEL_URL, MODEL_PATH

HAND_CONNECTIONS: tuple[tuple[int, int], ...] = (
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
)

KEY_LANDMARKS = {0, 4, 5, 8, 12, 16, 20}


@dataclass(frozen=True)
class HandDetection:
    """Normalized hand landmarks and geometric gesture features."""

    landmarks: np.ndarray  # shape (21, 3) normalized x,y,z
    pointer: tuple[float, float]
    hand_scale: float
    pinch_distance_ratio: float
    thumb_extended: bool
    index_extended: bool
    middle_extended: bool
    ring_extended: bool
    pinky_extended: bool
    confidence: float


def compute_hand_features(
    landmarks: np.ndarray,
    confidence: float = 0.0,
) -> HandDetection:
    """Compute normalized finger extensions and pinch ratio from 21 landmarks."""
    lm = np.asarray(landmarks, dtype=np.float32)
    wrist = lm[0, :2]
    middle_mcp = lm[9, :2]
    hand_scale = max(0.04, float(np.linalg.norm(middle_mcp - wrist)))

    def dist_to_wrist(idx: int) -> float:
        return float(np.linalg.norm(lm[idx, :2] - wrist))

    def is_extended(tip: int, pip: int) -> bool:
        return dist_to_wrist(tip) > dist_to_wrist(pip) * 1.12

    thumb_ext = float(np.linalg.norm(lm[4, :2] - lm[17, :2])) > (
        float(np.linalg.norm(lm[2, :2] - lm[17, :2])) * 1.15
    )
    index_ext = is_extended(8, 6)
    middle_ext = is_extended(12, 10)
    ring_ext = is_extended(16, 14)
    pinky_ext = is_extended(20, 18)

    pinch_dist = float(np.linalg.norm(lm[4, :2] - lm[8, :2]))
    pinch_ratio = pinch_dist / hand_scale

    return HandDetection(
        landmarks=lm,
        pointer=(float(lm[8, 0]), float(lm[8, 1])),
        hand_scale=hand_scale,
        pinch_distance_ratio=pinch_ratio,
        thumb_extended=thumb_ext,
        index_extended=index_ext,
        middle_extended=middle_ext,
        ring_extended=ring_ext,
        pinky_extended=pinky_ext,
        confidence=float(confidence),
    )


def ensure_model_file(model_path: Path = MODEL_PATH) -> Optional[Path]:
    """Download the official MediaPipe float16 HandLandmarker task model if missing."""
    if model_path.exists() and model_path.stat().st_size > 100_000:
        return model_path
    try:
        model_path.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(MEDIAPIPE_MODEL_URL, str(model_path))
        return model_path if model_path.exists() else None
    except Exception:  # noqa: BLE001
        return None


class HandTracker:
    """Wrapper around MediaPipe Hand Landmarker with GPU->CPU fallback."""

    def __init__(self, model_path: Path = MODEL_PATH) -> None:
        self.model_path = model_path
        self.delegate: str = "UNAVAILABLE"
        self.error: str = ""
        self._landmarker = None
        self._legacy_hands = None
        self._initialize()

    @property
    def ready(self) -> bool:
        return self._landmarker is not None or self._legacy_hands is not None

    def _initialize(self) -> None:
        try:
            import mediapipe as mp  # noqa: PLC0415
        except ImportError as exc:
            self.error = f"MediaPipe is not installed: {exc}"
            return

        # Primary: MediaPipe Tasks HandLandmarker (GPU first, CPU fallback)
        if hasattr(mp, "tasks"):
            resolved = ensure_model_file(self.model_path)
            if resolved is not None:
                from mediapipe.tasks import python as mp_python  # noqa: PLC0415
                from mediapipe.tasks.python import vision as mp_vision  # noqa: PLC0415

                for delegate_name in ("GPU", "CPU"):
                    try:
                        delegate_enum = getattr(
                            mp_python.BaseOptions.Delegate, delegate_name
                        )
                        options = mp_vision.HandLandmarkerOptions(
                            base_options=mp_python.BaseOptions(
                                model_asset_path=str(resolved),
                                delegate=delegate_enum,
                            ),
                            running_mode=mp_vision.RunningMode.VIDEO,
                            num_hands=1,
                            min_hand_detection_confidence=0.55,
                            min_hand_presence_confidence=0.5,
                            min_tracking_confidence=0.5,
                        )
                        self._landmarker = mp_vision.HandLandmarker.create_from_options(
                            options
                        )
                        self.delegate = delegate_name
                        return
                    except Exception:  # noqa: BLE001
                        continue

        # Fallback: legacy mp.solutions.hands if installed
        if hasattr(mp, "solutions") and hasattr(mp.solutions, "hands"):
            try:
                self._legacy_hands = mp.solutions.hands.Hands(
                    static_image_mode=False,
                    max_num_hands=1,
                    min_detection_confidence=0.55,
                    min_tracking_confidence=0.5,
                )
                self.delegate = "CPU (legacy)"
                return
            except Exception as exc:  # noqa: BLE001
                self.error = f"Failed to initialize MediaPipe Hands: {exc}"
                return

        self.error = (
            "MediaPipe HandLandmarker model unavailable. Check internet access once "
            "to download hand_landmarker.task into data/."
        )

    def detect(self, bgr_frame: np.ndarray, timestamp_ms: int) -> Optional[HandDetection]:
        """Run single-hand detection on a BGR OpenCV frame."""
        if not self.ready:
            return None

        import cv2  # noqa: PLC0415
        rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)

        if self._landmarker is not None:
            import mediapipe as mp  # noqa: PLC0415

            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = self._landmarker.detect_for_video(mp_image, int(timestamp_ms))
            if not result.hand_landmarks:
                return None
            pts = np.array(
                [[lm.x, lm.y, lm.z] for lm in result.hand_landmarks[0]],
                dtype=np.float32,
            )
            conf = (
                float(result.handedness[0][0].score)
                if result.handedness and result.handedness[0]
                else 0.0
            )
            return compute_hand_features(pts, confidence=conf)

        if self._legacy_hands is not None:
            result = self._legacy_hands.process(rgb)
            if not result.multi_hand_landmarks:
                return None
            pts = np.array(
                [[lm.x, lm.y, lm.z] for lm in result.multi_hand_landmarks[0].landmark],
                dtype=np.float32,
            )
            conf = (
                float(result.multi_handedness[0].classification[0].score)
                if result.multi_handedness
                else 0.0
            )
            return compute_hand_features(pts, confidence=conf)

        return None

    def draw_landmarks(
        self,
        bgr_frame: np.ndarray,
        detection: Optional[HandDetection],
        is_pinching: bool = False,
        progress: float = 0.0,
    ) -> np.ndarray:
        """Draw hand skeleton, key joints, and optional dwell/countdown ring onto frame."""
        canvas = bgr_frame.copy()
        if detection is None:
            return canvas

        import cv2  # noqa: PLC0415
        h, w = canvas.shape[:2]
        lm = detection.landmarks

        line_color = (235, 99, 37) if is_pinching else (71, 85, 105)
        for a, b in HAND_CONNECTIONS:
            p1 = (int(lm[a, 0] * w), int(lm[a, 1] * h))
            p2 = (int(lm[b, 0] * w), int(lm[b, 1] * h))
            cv2.line(canvas, p1, p2, line_color, 2, cv2.LINE_AA)

        # Thumb-index pinch connector
        t_pt = (int(lm[4, 0] * w), int(lm[4, 1] * h))
        i_pt = (int(lm[8, 0] * w), int(lm[8, 1] * h))
        if is_pinching or detection.pinch_distance_ratio < 0.55:
            cv2.line(canvas, t_pt, i_pt, (235, 99, 37), 3 if is_pinching else 1, cv2.LINE_AA)

        for idx in range(len(lm)):
            pt = (int(lm[idx, 0] * w), int(lm[idx, 1] * h))
            radius = 5 if idx in KEY_LANDMARKS else 2
            color = (235, 99, 37) if idx in (4, 8) and is_pinching else (15, 23, 42)
            cv2.circle(canvas, pt, radius, color, -1, cv2.LINE_AA)

        if progress > 0.02:
            end_angle = int(360 * min(1.0, progress))
            cv2.ellipse(canvas, i_pt, (18, 18), -90, 0, end_angle, (235, 99, 37), 3, cv2.LINE_AA)

        return canvas

    def close(self) -> None:
        if self._landmarker is not None:
            try:
                self._landmarker.close()
            except Exception:  # noqa: BLE001
                pass
            self._landmarker = None
        if self._legacy_hands is not None:
            try:
                self._legacy_hands.close()
            except Exception:  # noqa: BLE001
                pass
            self._legacy_hands = None
