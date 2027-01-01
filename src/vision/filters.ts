class LowPassFilter {
  private y = 0;
  private initialized = false;

  filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.y = value;
      this.initialized = true;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  lastValue(): number {
    return this.y;
  }

  hasLast(): boolean {
    return this.initialized;
  }

  reset(): void {
    this.initialized = false;
    this.y = 0;
  }
}

function smoothingFactor(te: number, cutoff: number): number {
  const r = 2 * Math.PI * cutoff * te;
  return r / (r + 1);
}

/**
 * One Euro Filter for low-latency, jitter-free hand cursor tracking.
 * Smoothing value in [0, 1]: higher values reduce jitter more aggressively.
 */
export class OneEuroFilter2D {
  private xFilter = new LowPassFilter();
  private yFilter = new LowPassFilter();
  private dxFilter = new LowPassFilter();
  private dyFilter = new LowPassFilter();
  private lastTime: number | null = null;
  private minCutoff = 1.2;
  private beta = 0.04;
  private dCutoff = 1.0;

  constructor(smoothing = 0.55) {
    this.setSmoothing(smoothing);
  }

  setSmoothing(smoothing: number): void {
    const s = Math.max(0.05, Math.min(0.95, smoothing));
    // Higher minCutoff & velocity beta: silky when drawing slowly, zero lag on fast finger sweeps
    this.minCutoff = 3.6 - s * 2.2; // 3.49 .. 1.51
    this.beta = 0.34 - s * 0.18; // 0.33 .. 0.17
  }

  filter(x: number, y: number, timestampMs: number): { x: number; y: number } {
    if (this.lastTime === null) {
      this.lastTime = timestampMs;
      return {
        x: this.xFilter.filter(x, 1),
        y: this.yFilter.filter(y, 1),
      };
    }

    const te = Math.max(0.004, Math.min(0.25, (timestampMs - this.lastTime) / 1000));
    this.lastTime = timestampMs;

    const dx = this.xFilter.hasLast() ? (x - this.xFilter.lastValue()) / te : 0;
    const dy = this.yFilter.hasLast() ? (y - this.yFilter.lastValue()) / te : 0;

    const ad = smoothingFactor(te, this.dCutoff);
    const edx = this.dxFilter.filter(dx, ad);
    const edy = this.dyFilter.filter(dy, ad);

    const cutoffX = this.minCutoff + this.beta * Math.abs(edx);
    const cutoffY = this.minCutoff + this.beta * Math.abs(edy);

    return {
      x: this.xFilter.filter(x, smoothingFactor(te, cutoffX)),
      y: this.yFilter.filter(y, smoothingFactor(te, cutoffY)),
    };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
    this.dxFilter.reset();
    this.dyFilter.reset();
    this.lastTime = null;
  }
}

export const snapToGrid = (value: number, grid = 24): number => Math.round(value / grid) * grid;

export const distance2D = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
