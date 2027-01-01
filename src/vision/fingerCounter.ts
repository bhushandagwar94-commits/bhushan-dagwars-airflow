import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';

export interface FingerState {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export interface SingleHandCount {
  count: number;
  fingers: FingerState;
  handedness: 'Left' | 'Right' | 'Unknown';
  confidence: number;
}

export interface FingerCountResult {
  totalCount: number; // 0..10 across both hands
  hands: SingleHandCount[];
  label: string;
}

const COUNT_WORDS: Record<number, string> = {
  0: 'Zero — Closed Fists',
  1: 'One',
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten — Both Hands Open!',
};

function jointAngleDeg(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number }
): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = (a.z - b.z) * 0.5;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = (c.z - b.z) * 0.5;
  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const m1 = Math.hypot(v1x, v1y, v1z) || 1e-6;
  const m2 = Math.hypot(v2x, v2y, v2z) || 1e-6;
  const cos = Math.max(-1, Math.min(1, dot / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function countSingleHand(
  lm: Array<{ x: number; y: number; z: number }>,
  rawHandedness: string | undefined,
  confidence: number,
  mirrored: boolean
): SingleHandCount {
  // MediaPipe reports handedness assuming unmirrored selfie image; swap label for mirrored UX
  let handedness: 'Left' | 'Right' | 'Unknown' = 'Unknown';
  if (rawHandedness === 'Left') handedness = mirrored ? 'Right' : 'Left';
  else if (rawHandedness === 'Right') handedness = mirrored ? 'Left' : 'Right';

  const dist = (a: number, b: number) =>
    Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);

  const handScale = Math.max(0.05, dist(0, 9));

  // Hybrid check: PIP + DIP straightness angles AND wrist distance ratio
  const isFingerUp = (tip: number, dip: number, pip: number, mcp: number): boolean => {
    const pipAngle = jointAngleDeg(lm[mcp], lm[pip], lm[dip]);
    const dipAngle = jointAngleDeg(lm[pip], lm[dip], lm[tip]);
    const tipWrist = dist(tip, 0);
    const pipWrist = dist(pip, 0);
    const mcpWrist = dist(mcp, 0);
    const farFromWrist = tipWrist > pipWrist * 1.12 && tipWrist > mcpWrist * 1.32;
    const straightJoints = pipAngle > 136 && dipAngle > 130;
    return (farFromWrist && straightJoints) || (tipWrist > pipWrist * 1.26 && pipAngle > 122);
  };

  // Multi-cue voting for THUMB (3 of 4 cues must agree -> accurate for tilted & thumbs-up!)
  const thumbIpAngle = jointAngleDeg(lm[2], lm[3], lm[4]);
  const thumbMcpAngle = jointAngleDeg(lm[1], lm[2], lm[3]);
  const thumbToPinky = dist(4, 17);
  const ipToPinky = dist(3, 17);
  const thumbToIndexMcp = dist(4, 5);

  const cues = [
    thumbToPinky > ipToPinky * 1.09,
    thumbToIndexMcp > handScale * 0.36,
    thumbIpAngle > 128,
    thumbMcpAngle > 124,
  ];
  const thumbVotes = cues.filter(Boolean).length;
  const thumb = thumbVotes >= 3;

  const index = isFingerUp(8, 7, 6, 5);
  const middle = isFingerUp(12, 11, 10, 9);
  const ring = isFingerUp(16, 15, 14, 13);
  const pinky = isFingerUp(20, 19, 18, 17);

  const count = [thumb, index, middle, ring, pinky].filter(Boolean).length;

  return {
    count,
    fingers: { thumb, index, middle, ring, pinky },
    handedness,
    confidence,
  };
}

/**
 * Counts raised fingers across 1 or 2 hands simultaneously (0..10 total).
 */
export function countRaisedFingers(
  result: HandLandmarkerResult,
  mirrored = true
): FingerCountResult | null {
  const allLandmarks = result.landmarks ?? [];
  if (allLandmarks.length === 0) return null;

  const hands: SingleHandCount[] = allLandmarks.map((lm, i) => {
    const rawHandedness = result.handednesses?.[i]?.[0]?.categoryName;
    const confidence = result.handednesses?.[i]?.[0]?.score ?? 0;
    return countSingleHand(lm, rawHandedness, confidence, mirrored);
  });

  hands.sort((a, b) => a.handedness.localeCompare(b.handedness));

  const totalCount = hands.reduce((sum, h) => sum + h.count, 0);
  const handsWord = hands.length === 2 ? '2 Hands' : '1 Hand';

  return {
    totalCount,
    hands,
    label: `${COUNT_WORDS[totalCount] ?? totalCount} (${handsWord})`,
  };
}

/**
 * Rolling majority-vote smoother to keep total finger count rock steady.
 */
export class FingerCountSmoother {
  private history: number[] = [];
  constructor(private windowSize = 8) {}

  push(count: number): number {
    this.history.push(count);
    if (this.history.length > this.windowSize) this.history.shift();
    const freq = new Map<number, number>();
    for (const c of this.history) freq.set(c, (freq.get(c) ?? 0) + 1);
    let best = count;
    let max = -1;
    for (const [k, v] of freq) {
      if (v > max) {
        best = k;
        max = v;
      }
    }
    return best;
  }

  reset(): void {
    this.history = [];
  }
}
