"""OpenCV webcam capture wrapper with safe lifecycle and FPS measurement."""

from __future__ import annotations

import time
from typing import Optional, Tuple

import cv2
import numpy as np

from config import CAMERA_HEIGHT, CAMERA_TARGET_FPS, CAMERA_WIDTH


def probe_cameras(max_indices: int = 4) -> list[int]:
    """Return a list of camera indices that can be opened briefly."""
    available: list[int] = []
    for idx in range(max_indices):
        cap = cv2.VideoCapture(idx, cv2.CAP_DSHOW if hasattr(cv2, "CAP_DSHOW") else 0)
        if cap.isOpened():
            available.append(idx)
        cap.release()
    return available


class WebcamCapture:
    """Manages an OpenCV VideoCapture stream safely."""

    def __init__(
        self,
        camera_index: int = 0,
        width: int = CAMERA_WIDTH,
        height: int = CAMERA_HEIGHT,
        target_fps: int = CAMERA_TARGET_FPS,
        mirror: bool = True,
    ) -> None:
        self.camera_index = camera_index
        self.width = width
        self.height = height
        self.target_fps = target_fps
        self.mirror = mirror

        self._cap: Optional[cv2.VideoCapture] = None
        self.paused: bool = False
        self.last_error: str = ""
        self._frame_times: list[float] = []
        self.fps: float = 0.0

    @property
    def is_open(self) -> bool:
        return self._cap is not None and self._cap.isOpened()

    def start(self, camera_index: Optional[int] = None) -> bool:
        """Open the webcam stream at approximately 640x480."""
        self.release()
        if camera_index is not None:
            self.camera_index = camera_index
        self.last_error = ""

        backend = cv2.CAP_DSHOW if hasattr(cv2, "CAP_DSHOW") else cv2.CAP_ANY
        try:
            cap = cv2.VideoCapture(self.camera_index, backend)
            if not cap.isOpened():
                # Retry with default backend
                cap.release()
                cap = cv2.VideoCapture(self.camera_index)
            if not cap.isOpened():
                cap.release()
                self.last_error = (
                    f"Unable to open camera #{self.camera_index}. "
                    "Check permissions or connect a webcam."
                )
                return False

            cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
            cap.set(cv2.CAP_PROP_FPS, self.target_fps)
            self._cap = cap
            self.paused = False
            self._frame_times.clear()
            return True
        except Exception as exc:  # noqa: BLE001
            self.last_error = f"Camera initialization error: {exc}"
            self._cap = None
            return False

    def read_frame(self) -> Tuple[bool, Optional[np.ndarray]]:
        """Read a single BGR frame, optionally mirrored, and update measured FPS."""
        if self.paused or not self.is_open or self._cap is None:
            return False, None

        ok, frame = self._cap.read()
        if not ok or frame is None:
            self.last_error = "Camera frame read failed (device may be disconnected)."
            return False, None

        if self.mirror:
            frame = cv2.flip(frame, 1)

        now = time.perf_counter()
        self._frame_times.append(now)
        # Keep a 1-second rolling window for real measured FPS
        cutoff = now - 1.0
        self._frame_times = [t for t in self._frame_times if t >= cutoff]
        self.fps = float(len(self._frame_times))
        return True, frame

    def pause(self) -> None:
        self.paused = True

    def resume(self) -> None:
        self.paused = False
        self._frame_times.clear()

    def retry(self) -> bool:
        return self.start(self.camera_index)

    def release(self) -> None:
        """Always release the underlying OpenCV capture handle."""
        if self._cap is not None:
            try:
                self._cap.release()
            except Exception:  # noqa: BLE001
                pass
            self._cap = None
        self.fps = 0.0
        self._frame_times.clear()

    def __del__(self) -> None:
        self.release()
