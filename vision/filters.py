"""Smoothing filters (One Euro Filter and Adaptive EMA) for hand cursor tracking."""

from __future__ import annotations

import math
from typing import Optional, Tuple


class _LowPassFilter:
    def __init__(self) -> None:
        self._value: float = 0.0
        self._initialized: bool = False

    def filter(self, value: float, alpha: float) -> float:
        if not self._initialized:
            self._value = value
            self._initialized = True
            return value
        self._value = alpha * value + (1.0 - alpha) * self._value
        return self._value

    @property
    def last_value(self) -> float:
        return self._value

    @property
    def has_last(self) -> bool:
        return self._initialized

    def reset(self) -> None:
        self._initialized = False
        self._value = 0.0


def _smoothing_factor(te: float, cutoff: float) -> float:
    r = 2.0 * math.pi * cutoff * te
    return r / (r + 1.0)


class OneEuroFilter2D:
    """Velocity-adaptive One Euro filter for low-latency, jitter-free 2D pointers.

    smoothing in [0.0, 1.0]: higher values smooth more aggressively when stationary.
    """

    def __init__(self, smoothing: float = 0.55) -> None:
        self._x_filter = _LowPassFilter()
        self._y_filter = _LowPassFilter()
        self._dx_filter = _LowPassFilter()
        self._dy_filter = _LowPassFilter()
        self._last_time: Optional[float] = None
        self._d_cutoff: float = 1.0
        self._min_cutoff: float = 1.2
        self._beta: float = 0.04
        self.set_smoothing(smoothing)

    def set_smoothing(self, smoothing: float) -> None:
        s = max(0.05, min(0.95, float(smoothing)))
        self._min_cutoff = 3.2 - s * 2.7
        self._beta = 0.09 - s * 0.07

    def filter(self, x: float, y: float, timestamp_s: float) -> Tuple[float, float]:
        if self._last_time is None:
            self._last_time = timestamp_s
            return (
                self._x_filter.filter(x, 1.0),
                self._y_filter.filter(y, 1.0),
            )

        te = max(0.004, min(0.25, timestamp_s - self._last_time))
        self._last_time = timestamp_s

        dx = (x - self._x_filter.last_value) / te if self._x_filter.has_last else 0.0
        dy = (y - self._y_filter.last_value) / te if self._y_filter.has_last else 0.0

        ad = _smoothing_factor(te, self._d_cutoff)
        edx = self._dx_filter.filter(dx, ad)
        edy = self._dy_filter.filter(dy, ad)

        cutoff_x = self._min_cutoff + self._beta * abs(edx)
        cutoff_y = self._min_cutoff + self._beta * abs(edy)

        return (
            self._x_filter.filter(x, _smoothing_factor(te, cutoff_x)),
            self._y_filter.filter(y, _smoothing_factor(te, cutoff_y)),
        )

    def reset(self) -> None:
        self._x_filter.reset()
        self._y_filter.reset()
        self._dx_filter.reset()
        self._dy_filter.reset()
        self._last_time = None
