import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface TrackedHand {
  landmarks: LandmarkPoint[];
  pointer: { x: number; y: number };
  wrist: LandmarkPoint;
  thumbTip: LandmarkPoint;
  indexMcp: LandmarkPoint;
  indexTip: LandmarkPoint;
  middleTip: LandmarkPoint;
  ringTip: LandmarkPoint;
  pinkyTip: LandmarkPoint;
  pinchDistanceRatio: number;
  pinchEnter: boolean;
  pinchExit: boolean;
  isPoint: boolean;
  isOpenPalm: boolean;
  isFist: boolean;
  confidence: number;
  handScale: number;
}

const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const TRACKED_KEY_INDICES = new Set([0, 4, 5, 8, 12, 16, 20]);

export interface HandTrackerInstance {
  landmarker: HandLandmarker;
  delegate: 'GPU' | 'CPU';
  close: () => void;
}

export async function createHandTracker(numHands = 2): Promise<HandTrackerInstance> {
  // Prefer locally served WASM in /wasm (instant, no CDN dependency), fallback to jsDelivr
  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks('/wasm');
  } catch {
    vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'
    );
  }

  const modelPath =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

  const commonOptions = {
    runningMode: 'VIDEO' as const,
    numHands,
    // Tuned for fast moving hands: lower tracking drop threshold prevents losing lock during motion blur
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.35,
    minTrackingConfidence: 0.3,
  };

  let delegate: 'GPU' | 'CPU' = 'GPU';
  let landmarker: HandLandmarker;

  try {
    landmarker = await HandLandmarker.createFromOptions(vision, {
      ...commonOptions,
      baseOptions: { modelAssetPath: modelPath, delegate: 'GPU' },
    });
  } catch {
    delegate = 'CPU';
    landmarker = await HandLandmarker.createFromOptions(vision, {
      ...commonOptions,
      baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
    });
  }

  return {
    landmarker,
    delegate,
    close: () => {
      try {
        landmarker.close();
      } catch {
        // Ignore close errors during unmount
      }
    },
  };
}

/**
 * Extracts normalized, mirrored hand features from MediaPipe result.
 * Uses hysteresis-friendly pinch distance ratio scaled by hand size.
 * pinchSensitivity in [0..100]: higher value triggers pinch more easily.
 */
export function extractTrackedHand(
  result: HandLandmarkerResult,
  pinchSensitivity = 55,
  mirror = true
): TrackedHand | null {
  const raw = result.landmarks?.[0];
  if (!raw || raw.length < 21) return null;

  const mapPt = (lm: LandmarkPoint): LandmarkPoint => ({
    x: mirror ? 1 - lm.x : lm.x,
    y: lm.y,
    z: lm.z,
  });

  const landmarks = raw.map(mapPt);
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexTip = landmarks[8];
  const middleTip = landmarks[12];
  const ringTip = landmarks[16];
  const pinkyTip = landmarks[20];

  // Hand scale normalized against palm height (wrist 0 to middle MCP 9)
  const handScale = Math.max(
    0.04,
    Math.hypot(raw[0].x - raw[9].x, raw[0].y - raw[9].y)
  );

  const distToWrist = (idx: number) =>
    Math.hypot(raw[idx].x - raw[0].x, raw[idx].y - raw[0].y);

  const isFingerExtended = (tip: number, pip: number, factor = 1.12) =>
    distToWrist(tip) > distToWrist(pip) * factor;

  const isThumbExtended =
    Math.hypot(raw[4].x - raw[17].x, raw[4].y - raw[17].y) >
    Math.hypot(raw[2].x - raw[17].x, raw[2].y - raw[17].y) * 1.15;

  const indexExt = isFingerExtended(8, 6, 1.08);
  const middleExt = isFingerExtended(12, 10, 1.15);
  const ringExt = isFingerExtended(16, 14, 1.15);
  const pinkyExt = isFingerExtended(20, 18, 1.15);

  const pinchDist = Math.hypot(raw[4].x - raw[8].x, raw[4].y - raw[8].y);
  const pinchDistanceRatio = pinchDist / handScale;

  // Sensitivity 0..100 maps enter threshold between 0.24 (strict) and 0.44 (easy)
  const sensNorm = Math.max(0, Math.min(1, pinchSensitivity / 100));
  const enterThreshold = 0.24 + sensNorm * 0.2;
  const exitThreshold = enterThreshold + 0.14; // Hysteresis gap

  const pinchEnter = pinchDistanceRatio < enterThreshold;
  const pinchExit = pinchDistanceRatio > exitThreshold;

  const extendedOthersCount = (middleExt ? 1 : 0) + (ringExt ? 1 : 0) + (pinkyExt ? 1 : 0);
  const isOpenPalm = indexExt && middleExt && ringExt && pinkyExt && isThumbExtended;
  const isFist = !indexExt && extendedOthersCount === 0 && !pinchEnter;
  // Tolerates brief 1-finger flicker on fast hand motion while staying distinct from Open Palm
  const isPoint = indexExt && extendedOthersCount <= 1 && !isOpenPalm;

  const confidence = result.handednesses?.[0]?.[0]?.score ?? 0;

  return {
    landmarks,
    pointer: { x: indexTip.x, y: indexTip.y },
    wrist,
    thumbTip,
    indexMcp,
    indexTip,
    middleTip,
    ringTip,
    pinkyTip,
    pinchDistanceRatio,
    pinchEnter,
    pinchExit,
    isPoint,
    isOpenPalm,
    isFist,
    confidence,
    handScale,
  };
}

/**
 * Draws the hand skeleton and key landmarks directly on an overlay canvas.
 * Runs outside React render cycle for 24-30 FPS smoothness.
 */
export function drawHandLandmarks(
  canvas: HTMLCanvasElement,
  hand: TrackedHand | null,
  isPinching: boolean
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (!hand) return;

  // Skeleton connections
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = isPinching ? '#2563eb' : 'rgba(15, 23, 42, 0.55)';
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    const p1 = hand.landmarks[a];
    const p2 = hand.landmarks[b];
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
  }
  ctx.stroke();

  // Pinch indicator line between thumb & index
  if (isPinching || hand.pinchDistanceRatio < 0.5) {
    ctx.save();
    ctx.strokeStyle = isPinching ? '#2563eb' : 'rgba(37, 99, 235, 0.4)';
    ctx.lineWidth = isPinching ? 2.5 : 1.2;
    ctx.setLineDash(isPinching ? [] : [3, 3]);
    ctx.beginPath();
    ctx.moveTo(hand.thumbTip.x * width, hand.thumbTip.y * height);
    ctx.lineTo(hand.indexTip.x * width, hand.indexTip.y * height);
    ctx.stroke();
    ctx.restore();
  }

  // Landmarks
  for (let i = 0; i < hand.landmarks.length; i++) {
    const lm = hand.landmarks[i];
    const isKey = TRACKED_KEY_INDICES.has(i);
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, isKey ? 3.5 : 1.8, 0, Math.PI * 2);
    if (i === 8) {
      ctx.fillStyle = isPinching ? '#1d4ed8' : '#2563eb';
    } else if (i === 4 && isPinching) {
      ctx.fillStyle = '#1d4ed8';
    } else {
      ctx.fillStyle = isKey ? '#0f172a' : 'rgba(100, 116, 139, 0.7)';
    }
    ctx.fill();
  }
}

/**
 * Draws skeletons for ALL detected hands (1 or 2) directly on the overlay canvas.
 */
export function drawAllHandsLandmarks(
  canvas: HTMLCanvasElement,
  result: HandLandmarkerResult,
  mirror = true
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  const hands = result.landmarks ?? [];
  const palette = ['#2563eb', '#16a34a'];

  hands.forEach((raw, hIdx) => {
    const color = palette[hIdx % palette.length];
    const pts = raw.map((lm) => ({
      x: (mirror ? 1 - lm.x : lm.x) * width,
      y: lm.y * height,
    }));

    ctx.lineWidth = 2.2;
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();

    for (let i = 0; i < pts.length; i++) {
      const isKey = TRACKED_KEY_INDICES.has(i);
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, isKey ? 4.5 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isKey ? color : '#ffffff';
      ctx.fill();
    }
  });
}
