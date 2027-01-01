export type RecognitionMode = 'both' | 'shapes' | 'letters';

export type PredictedKind =
  | 'line'
  | 'triangle'
  | 'square'
  | 'rectangle'
  | 'circle'
  | 'arrow'
  | 'letter'
  | 'freehand';

export interface Point2D {
  x: number;
  y: number;
}

export interface CandidateGuess {
  label: string;
  confidence: number;
}

export interface RecognitionResult {
  kind: PredictedKind;
  label: string;
  confidence: number; // 0..1
  topCandidates?: CandidateGuess[];
  beautified?:
    | { type: 'line'; from: Point2D; to: Point2D }
    | { type: 'polygon'; points: Point2D[]; closed: boolean }
    | { type: 'circle'; cx: number; cy: number; rx: number; ry: number }
    | { type: 'text'; char: string; cx: number; cy: number; size: number };
}

const RESAMPLE_N = 40;

function pathLength(pts: Point2D[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return d;
}

/** Trim tiny slow-down drift points at stroke start/end caused by lifting a finger */
function trimStrokeEnds(pts: Point2D[]): Point2D[] {
  if (pts.length < 12) return pts;
  const trim = Math.max(1, Math.floor(pts.length * 0.04));
  return pts.slice(trim, pts.length - trim);
}

/** Light Gaussian-like smoothing to remove webcam hand jitter before matching */
function smoothStroke(pts: Point2D[], passes = 2): Point2D[] {
  if (pts.length < 4) return pts;
  let cur = pts.map((p) => ({ ...p }));
  for (let pass = 0; pass < passes; pass++) {
    const next: Point2D[] = [{ ...cur[0] }];
    for (let i = 1; i < cur.length - 1; i++) {
      next.push({
        x: cur[i - 1].x * 0.25 + cur[i].x * 0.5 + cur[i + 1].x * 0.25,
        y: cur[i - 1].y * 0.25 + cur[i].y * 0.5 + cur[i + 1].y * 0.25,
      });
    }
    next.push({ ...cur[cur.length - 1] });
    cur = next;
  }
  return cur;
}

function resample(points: Point2D[], n = RESAMPLE_N): Point2D[] {
  if (points.length === 0) return [];
  if (points.length === 1) return Array.from({ length: n }, () => ({ ...points[0] }));
  const total = pathLength(points);
  if (total < 1e-4) return Array.from({ length: n }, () => ({ ...points[0] }));
  const interval = total / (n - 1);
  const src = points.map((p) => ({ ...p }));
  const out: Point2D[] = [{ ...src[0] }];
  let acc = 0;

  for (let i = 1; i < src.length; i++) {
    const d = Math.hypot(src[i].x - src[i - 1].x, src[i].y - src[i - 1].y);
    if (acc + d >= interval) {
      const t = (interval - acc) / d;
      const q = {
        x: src[i - 1].x + t * (src[i].x - src[i - 1].x),
        y: src[i - 1].y + t * (src[i].y - src[i - 1].y),
      };
      out.push(q);
      src.splice(i, 0, q);
      acc = 0;
    } else {
      acc += d;
    }
  }
  while (out.length < n) out.push({ ...points[points.length - 1] });
  return out.slice(0, n);
}

function boundingBox(pts: Point2D[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function normalizeToBox(pts: Point2D[]): Point2D[] {
  const resampled = resample(pts, RESAMPLE_N);
  const bb = boundingBox(resampled);
  const scale = Math.max(bb.w, bb.h, 1);
  return resampled.map((p) => ({
    x: (p.x - bb.cx) / scale,
    y: (p.y - bb.cy) / scale,
  }));
}

function rdpSimplify(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 2) return pts;
  const start = pts[0];
  const end = pts[pts.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);

  let maxDist = -1;
  let maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist =
      len < 1e-4
        ? Math.hypot(p.x - start.x, p.y - start.y)
        : Math.abs(dy * p.x - dx * p.y + end.x * start.y - end.y * start.x) / len;
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

/** Merge near-duplicate vertices and remove nearly-collinear false corners */
function cleanPolygonCorners(rawCorners: Point2D[], diag: number): Point2D[] {
  let pts = rawCorners.slice();
  // Remove closing duplicate if it matches first corner
  if (
    pts.length > 2 &&
    Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <
      Math.max(22, diag * 0.16)
  ) {
    pts = pts.slice(0, -1);
  }

  // Merge consecutive corners that sit too close together
  const merged: Point2D[] = [];
  for (const p of pts) {
    if (
      merged.length === 0 ||
      Math.hypot(p.x - merged[merged.length - 1].x, p.y - merged[merged.length - 1].y) >=
        Math.max(18, diag * 0.14)
    ) {
      merged.push(p);
    }
  }

  // Remove collinear corners (turn angle < 28 deg)
  if (merged.length >= 4) {
    const pruned: Point2D[] = [];
    for (let i = 0; i < merged.length; i++) {
      const prev = merged[(i - 1 + merged.length) % merged.length];
      const curr = merged[i];
      const next = merged[(i + 1) % merged.length];
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y) || 1;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const turnDeg = (Math.acos(cos) * 180) / Math.PI;
      if (turnDeg >= 28) pruned.push(curr);
    }
    return pruned.length >= 3 ? pruned : merged;
  }

  return merged;
}

function avgPointDistance(a: Point2D[], b: Point2D[]): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    sum += Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
  }
  return sum / Math.max(1, n);
}

function directionDistance(a: Point2D[], b: Point2D[]): number {
  let sum = 0;
  const n = Math.min(a.length, b.length) - 1;
  for (let i = 0; i < n; i++) {
    const ax = a[i + 1].x - a[i].x;
    const ay = a[i + 1].y - a[i].y;
    const al = Math.hypot(ax, ay) || 1;
    const bx = b[i + 1].x - b[i].x;
    const by = b[i + 1].y - b[i].y;
    const bl = Math.hypot(bx, by) || 1;
    const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (al * bl)));
    sum += 1 - cos;
  }
  return sum / Math.max(1, n);
}

/** Multiple natural stroke variants improve A–Z accuracy significantly */
const LETTER_VARIANTS: Array<{ char: string; pts: Array<[number, number]> }> = [
  { char: 'A', pts: [[0.1, 0.95], [0.5, 0.05], [0.9, 0.95], [0.7, 0.58], [0.25, 0.58]] },
  { char: 'A', pts: [[0.15, 0.95], [0.5, 0.08], [0.85, 0.95]] }, // quick caret A
  { char: 'B', pts: [[0.2, 0.95], [0.2, 0.05], [0.68, 0.08], [0.78, 0.27], [0.62, 0.48], [0.22, 0.5], [0.72, 0.55], [0.85, 0.78], [0.68, 0.95], [0.2, 0.95]] },
  { char: 'C', pts: [[0.85, 0.22], [0.65, 0.06], [0.35, 0.08], [0.15, 0.3], [0.15, 0.7], [0.35, 0.92], [0.68, 0.94], [0.88, 0.78]] },
  { char: 'D', pts: [[0.2, 0.05], [0.2, 0.95], [0.58, 0.92], [0.84, 0.72], [0.84, 0.28], [0.58, 0.08], [0.2, 0.05]] },
  { char: 'E', pts: [[0.82, 0.08], [0.2, 0.08], [0.2, 0.5], [0.7, 0.5], [0.2, 0.5], [0.2, 0.92], [0.85, 0.92]] },
  { char: 'E', pts: [[0.82, 0.12], [0.3, 0.08], [0.18, 0.3], [0.35, 0.5], [0.7, 0.5], [0.2, 0.55], [0.22, 0.88], [0.85, 0.9]] },
  { char: 'F', pts: [[0.82, 0.08], [0.2, 0.08], [0.2, 0.95], [0.2, 0.5], [0.72, 0.5]] },
  { char: 'G', pts: [[0.85, 0.22], [0.62, 0.06], [0.32, 0.1], [0.15, 0.35], [0.15, 0.72], [0.36, 0.94], [0.72, 0.9], [0.85, 0.55], [0.52, 0.55]] },
  { char: 'H', pts: [[0.2, 0.05], [0.2, 0.95], [0.2, 0.5], [0.8, 0.5], [0.8, 0.05], [0.8, 0.95]] },
  { char: 'I', pts: [[0.3, 0.08], [0.7, 0.08], [0.5, 0.08], [0.5, 0.92], [0.3, 0.92], [0.7, 0.92]] },
  { char: 'I', pts: [[0.5, 0.06], [0.5, 0.94]] },
  { char: 'J', pts: [[0.72, 0.08], [0.72, 0.72], [0.56, 0.94], [0.3, 0.9], [0.18, 0.72]] },
  { char: 'K', pts: [[0.22, 0.05], [0.22, 0.95], [0.22, 0.52], [0.82, 0.08], [0.26, 0.52], [0.85, 0.95]] },
  { char: 'L', pts: [[0.22, 0.05], [0.22, 0.92], [0.85, 0.92]] },
  { char: 'M', pts: [[0.1, 0.95], [0.12, 0.08], [0.5, 0.6], [0.88, 0.08], [0.9, 0.95]] },
  { char: 'N', pts: [[0.18, 0.95], [0.18, 0.06], [0.82, 0.94], [0.82, 0.06]] },
  { char: 'O', pts: [[0.5, 0.06], [0.18, 0.28], [0.16, 0.7], [0.5, 0.94], [0.84, 0.7], [0.82, 0.28], [0.5, 0.06]] },
  { char: 'P', pts: [[0.22, 0.95], [0.22, 0.06], [0.7, 0.08], [0.84, 0.28], [0.7, 0.48], [0.22, 0.5]] },
  { char: 'Q', pts: [[0.5, 0.06], [0.18, 0.28], [0.16, 0.68], [0.5, 0.9], [0.82, 0.68], [0.8, 0.28], [0.5, 0.06], [0.58, 0.68], [0.92, 0.96]] },
  { char: 'R', pts: [[0.2, 0.95], [0.2, 0.06], [0.68, 0.08], [0.8, 0.26], [0.65, 0.46], [0.22, 0.48], [0.85, 0.95]] },
  { char: 'S', pts: [[0.82, 0.18], [0.56, 0.06], [0.25, 0.16], [0.22, 0.36], [0.5, 0.5], [0.78, 0.64], [0.76, 0.86], [0.46, 0.95], [0.16, 0.82]] },
  { char: 'T', pts: [[0.12, 0.08], [0.88, 0.08], [0.5, 0.08], [0.5, 0.95]] },
  { char: 'U', pts: [[0.18, 0.08], [0.18, 0.7], [0.35, 0.93], [0.65, 0.93], [0.82, 0.7], [0.82, 0.08]] },
  { char: 'V', pts: [[0.12, 0.08], [0.5, 0.94], [0.88, 0.08]] },
  { char: 'W', pts: [[0.08, 0.08], [0.28, 0.94], [0.5, 0.42], [0.72, 0.94], [0.92, 0.08]] },
  { char: 'X', pts: [[0.14, 0.08], [0.86, 0.94], [0.5, 0.5], [0.86, 0.08], [0.14, 0.94]] },
  { char: 'Y', pts: [[0.15, 0.08], [0.5, 0.5], [0.85, 0.08], [0.5, 0.5], [0.5, 0.95]] },
  { char: 'Z', pts: [[0.16, 0.1], [0.84, 0.1], [0.16, 0.9], [0.84, 0.9]] },
];

const NORMALIZED_TEMPLATES = LETTER_VARIANTS.map(({ char, pts }) => {
  const mapped = pts.map(([x, y]) => ({ x, y }));
  return {
    char,
    forward: normalizeToBox(mapped),
    reverse: normalizeToBox([...mapped].reverse()),
  };
});

function resampledRadiiStats(pts: Point2D[], cx: number, cy: number) {
  const sample = resample(pts, 44);
  const radii = sample.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
  const variance = radii.reduce((a, r) => a + (r - mean) ** 2, 0) / radii.length;
  return { mean, cv: Math.sqrt(variance) / Math.max(1, mean) };
}

function recognizeShape(raw: Point2D[]): RecognitionResult | null {
  const pts = smoothStroke(trimStrokeEnds(raw), 2);
  const len = pathLength(pts);
  if (pts.length < 4 || len < 26) return null;

  const bb = boundingBox(pts);
  const diag = Math.hypot(bb.w, bb.h);
  const start = pts[0];
  const end = pts[pts.length - 1];
  const endDist = Math.hypot(end.x - start.x, end.y - start.y);
  const straightness = endDist / len;
  const closed = endDist < Math.max(36, diag * 0.34);

  // 1. Straight LINE
  if (straightness > 0.85) {
    const conf = Math.min(0.99, straightness);
    return {
      kind: 'line',
      label: 'Line',
      confidence: conf,
      topCandidates: [{ label: 'Line', confidence: conf }],
      beautified: { type: 'line', from: raw[0], to: raw[raw.length - 1] },
    };
  }

  // 2. Closed geometric shapes
  if (closed) {
    const loop = [...pts, start];
    const r = resampledRadiiStats(loop, bb.cx, bb.cy);
    const circularity = Math.max(0, 1 - r.cv * 2.05);
    const aspect = Math.min(bb.w, bb.h) / Math.max(bb.w, bb.h);

    const simplified = rdpSimplify(loop, Math.max(13, diag * 0.085));
    const corners = cleanPolygonCorners(simplified, diag);

    if (corners.length === 3) {
      return {
        kind: 'triangle',
        label: 'Triangle',
        confidence: 0.95,
        topCandidates: [{ label: 'Triangle', confidence: 0.95 }],
        beautified: { type: 'polygon', points: corners, closed: true },
      };
    }

    if (corners.length === 4 && circularity < 0.84) {
      const isSquare = aspect > 0.78;
      return {
        kind: isSquare ? 'square' : 'rectangle',
        label: isSquare ? 'Square' : 'Rectangle',
        confidence: 0.94,
        topCandidates: [
          { label: isSquare ? 'Square' : 'Rectangle', confidence: 0.94 },
          { label: isSquare ? 'Rectangle' : 'Square', confidence: 0.58 },
        ],
        beautified: {
          type: 'polygon',
          points: [
            { x: bb.minX, y: bb.minY },
            { x: bb.maxX, y: bb.minY },
            { x: bb.maxX, y: bb.maxY },
            { x: bb.minX, y: bb.maxY },
          ],
          closed: true,
        },
      };
    }

    if (circularity >= 0.72) {
      const rx = bb.w / 2;
      const ry = bb.h / 2;
      const eq = (rx + ry) / 2;
      const snapCircle = aspect > 0.78;
      const conf = Math.min(0.98, 0.74 + circularity * 0.24);
      return {
        kind: 'circle',
        label: 'Circle',
        confidence: conf,
        topCandidates: [{ label: 'Circle', confidence: conf }],
        beautified: {
          type: 'circle',
          cx: bb.cx,
          cy: bb.cy,
          rx: snapCircle ? eq : rx,
          ry: snapCircle ? eq : ry,
        },
      };
    }

    if (corners.length >= 3 && corners.length <= 5) {
      const isTri = corners.length === 3;
      const label = isTri ? 'Triangle' : aspect > 0.78 ? 'Square' : 'Rectangle';
      return {
        kind: isTri ? 'triangle' : aspect > 0.78 ? 'square' : 'rectangle',
        label,
        confidence: 0.82,
        topCandidates: [{ label, confidence: 0.82 }],
        beautified: { type: 'polygon', points: corners, closed: true },
      };
    }
  }

  return null;
}

function recognizeLetter(raw: Point2D[]): RecognitionResult | null {
  const pts = smoothStroke(trimStrokeEnds(raw), 2);
  if (pts.length < 4 || pathLength(pts) < 28) return null;
  const bb = boundingBox(pts);
  const candidate = normalizeToBox(pts);

  // Track best score per distinct character across all stroke variants
  const bestByChar = new Map<string, number>();

  for (const tpl of NORMALIZED_TEMPLATES) {
    const fwdScore =
      avgPointDistance(candidate, tpl.forward) * 0.62 +
      directionDistance(candidate, tpl.forward) * 0.38;
    const revScore =
      avgPointDistance(candidate, tpl.reverse) * 0.62 +
      directionDistance(candidate, tpl.reverse) * 0.38;
    const dist = Math.min(fwdScore, revScore);
    const conf = Math.max(0, Math.min(0.99, 1 - dist / 0.72));
    const prev = bestByChar.get(tpl.char) ?? -1;
    if (conf > prev) bestByChar.set(tpl.char, conf);
  }

  const ranked = [...bestByChar.entries()]
    .map(([char, score]) => ({ char, score }))
    .sort((a, b) => b.score - a.score);

  const top = ranked[0];
  if (!top || top.score < 0.45) return null;

  return {
    kind: 'letter',
    label: `Letter "${top.char}"`,
    confidence: top.score,
    topCandidates: ranked.slice(0, 3).map((s) => ({
      label: `"${s.char}"`,
      confidence: s.score,
    })),
    beautified: {
      type: 'text',
      char: top.char,
      cx: bb.cx,
      cy: bb.cy,
      size: Math.max(52, Math.min(180, Math.max(bb.w, bb.h) * 1.05)),
    },
  };
}

export function predictDrawing(
  points: Point2D[],
  mode: RecognitionMode = 'both'
): RecognitionResult {
  if (mode === 'shapes') {
    return recognizeShape(points) ?? { kind: 'freehand', label: 'Freehand stroke', confidence: 0 };
  }
  if (mode === 'letters') {
    return recognizeLetter(points) ?? { kind: 'freehand', label: 'Freehand stroke', confidence: 0 };
  }

  const shapeHit = recognizeShape(points);
  if (shapeHit && shapeHit.confidence >= 0.8) return shapeHit;

  const letterHit = recognizeLetter(points);
  if (letterHit && (!shapeHit || letterHit.confidence > shapeHit.confidence + 0.03)) {
    return letterHit;
  }

  return shapeHit ?? letterHit ?? { kind: 'freehand', label: 'Freehand stroke', confidence: 0 };
}
