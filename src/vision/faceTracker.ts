import {
  FilesetResolver,
  FaceLandmarker,
  type FaceLandmarkerResult,
} from '@mediapipe/tasks-vision';

export type EmotionName =
  | 'Happy'
  | 'Surprised'
  | 'Sad'
  | 'Angry'
  | 'Focused'
  | 'Neutral';

export interface EmotionAnalysis {
  emotion: EmotionName;
  emoji: string;
  confidence: number; // 0..1
  moodDescription: string;
  suggestions: string[];
  metrics: {
    smile: number;
    surprise: number;
    frown: number;
    browUp: number;
    focus: number;
  };
  faceBox: { x: number; y: number; w: number; h: number } | null;
}

export interface FaceTrackerInstance {
  landmarker: FaceLandmarker;
  delegate: 'GPU' | 'CPU';
  close: () => void;
}

export const EMOTION_DETAILS: Record<
  EmotionName,
  { emoji: string; description: string; suggestions: string[] }
> = {
  Happy: {
    emoji: '😊',
    description: 'You look upbeat, relaxed, and positive — great energy!',
    suggestions: [
      'Channel this momentum into your most creative or challenging task.',
      'Share a quick win or thank someone you appreciate today.',
      'Take a moment to jot down what went well so you can revisit it later.',
    ],
  },
  Surprised: {
    emoji: '😮',
    description: 'Your eyebrows and eyes indicate heightened alertness or surprise.',
    suggestions: [
      'Pause for one deep breath to ground yourself before reacting.',
      'If you just saw something unexpected, note down the key detail.',
      'Double-check your next step calmly once the initial surprise fades.',
    ],
  },
  Sad: {
    emoji: '😔',
    description: 'Your expression appears somewhat down, tired, or low-energy.',
    suggestions: [
      'Step away from the screen for 5 minutes and get a glass of water.',
      'Open a window or walk briefly for fresh air and light.',
      'Break whatever you are working on into one tiny, low-stress step.',
    ],
  },
  Angry: {
    emoji: '😠',
    description: 'Your brows and jaw show signs of tension or frustration.',
    suggestions: [
      'Try box breathing: inhale 4s, hold 4s, exhale 4s, hold 4s.',
      'Drop your shoulders and unclench your jaw for 10 seconds.',
      'Pause tough decisions for 5 minutes until the tension eases.',
    ],
  },
  Focused: {
    emoji: '🧐',
    description: 'You look deeply concentrated and locked into what you are doing.',
    suggestions: [
      'Keep distractions muted and protect this focus block.',
      'Remember to blink often and look 20 ft away for 20 seconds.',
      'Set a timer for 25–40 minutes so you remember to stretch.',
    ],
  },
  Neutral: {
    emoji: '😐',
    description: 'Your expression is calm, balanced, and steady.',
    suggestions: [
      'Great baseline state for steady reading, planning, or problem-solving.',
      'Do a quick posture check — relax your neck and sit tall.',
      'Pick one clear priority to complete in the next 20 minutes.',
    ],
  },
};

export async function createFaceTracker(): Promise<FaceTrackerInstance> {
  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks('/wasm');
  } catch {
    vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'
    );
  }

  const modelPath =
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

  const opts = {
    runningMode: 'VIDEO' as const,
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: false,
    minFaceDetectionConfidence: 0.45,
    minFacePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  };

  let delegate: 'GPU' | 'CPU' = 'GPU';
  let landmarker: FaceLandmarker;

  try {
    landmarker = await FaceLandmarker.createFromOptions(vision, {
      ...opts,
      baseOptions: { modelAssetPath: modelPath, delegate: 'GPU' },
    });
  } catch {
    delegate = 'CPU';
    landmarker = await FaceLandmarker.createFromOptions(vision, {
      ...opts,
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
        // Ignore close errors
      }
    },
  };
}

function getScore(map: Map<string, number>, name: string): number {
  return map.get(name) ?? 0;
}

export function analyzeFaceEmotion(
  result: FaceLandmarkerResult,
  mirror = true
): EmotionAnalysis | null {
  const landmarks = result.faceLandmarks?.[0];
  const shapes = result.faceBlendshapes?.[0]?.categories;
  if (!landmarks || !shapes || shapes.length === 0) return null;

  const map = new Map<string, number>();
  for (const cat of shapes) {
    map.set(cat.categoryName, cat.score);
  }

  const smile =
    (getScore(map, 'mouthSmileLeft') + getScore(map, 'mouthSmileRight')) / 2;
  const cheekSquint =
    (getScore(map, 'cheekSquintLeft') + getScore(map, 'cheekSquintRight')) / 2;
  const frown =
    (getScore(map, 'mouthFrownLeft') + getScore(map, 'mouthFrownRight')) / 2;
  const browDown =
    (getScore(map, 'browDownLeft') + getScore(map, 'browDownRight')) / 2;
  const browInnerUp = getScore(map, 'browInnerUp');
  const browOuterUp =
    (getScore(map, 'browOuterUpLeft') + getScore(map, 'browOuterUpRight')) / 2;
  const eyeWide =
    (getScore(map, 'eyeWideLeft') + getScore(map, 'eyeWideRight')) / 2;
  const jawOpen = getScore(map, 'jawOpen');
  const lipPress =
    (getScore(map, 'mouthPressLeft') + getScore(map, 'mouthPressRight')) / 2;
  const eyeSquint =
    (getScore(map, 'eyeSquintLeft') + getScore(map, 'eyeSquintRight')) / 2;
  const sneer =
    (getScore(map, 'noseSneerLeft') + getScore(map, 'noseSneerRight')) / 2;

  const happyScore = Math.min(1, smile * 1.2 + cheekSquint * 0.45);
  const surpriseScore = Math.min(
    1,
    browOuterUp * 0.42 + eyeWide * 0.58 + jawOpen * 0.7
  );
  const angryScore = Math.min(
    1,
    browDown * 0.85 + sneer * 0.5 + lipPress * 0.42 - smile * 0.35
  );
  const sadScore = Math.min(
    1,
    frown * 1.05 + browInnerUp * 0.65 - happyScore * 0.6
  );
  const focusScore = Math.min(
    1,
    eyeSquint * 0.6 + browDown * 0.38 + lipPress * 0.35 - smile * 0.3
  );

  // Calibrated thresholds prevent false positives on neutral resting faces
  let emotion: EmotionName = 'Neutral';
  let confidence = 0.72;

  const candidates: Array<{ name: EmotionName; score: number; threshold: number }> = [
    { name: 'Happy', score: happyScore, threshold: 0.28 },
    { name: 'Surprised', score: surpriseScore, threshold: 0.32 },
    { name: 'Angry', score: Math.max(0, angryScore), threshold: 0.34 },
    { name: 'Sad', score: Math.max(0, sadScore), threshold: 0.26 },
    { name: 'Focused', score: Math.max(0, focusScore), threshold: 0.34 },
  ];

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  const runnerUp = candidates[1];

  if (top.score >= top.threshold) {
    emotion = top.name;
    const margin = Math.max(0, top.score - runnerUp.score);
    confidence = Math.min(0.99, Math.max(0.58, 0.55 + top.score * 0.32 + margin * 0.25));
  } else {
    confidence = Math.min(0.96, Math.max(0.62, 1 - top.score * 0.75));
  }

  // Compute bounding box around face landmarks
  let minX = 1,
    minY = 1,
    maxX = 0,
    maxY = 0;
  for (const lm of landmarks) {
    const x = mirror ? 1 - lm.x : lm.x;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (lm.y < minY) minY = lm.y;
    if (lm.y > maxY) maxY = lm.y;
  }

  const info = EMOTION_DETAILS[emotion];
  return {
    emotion,
    emoji: info.emoji,
    confidence,
    moodDescription: info.description,
    suggestions: info.suggestions,
    metrics: {
      smile: Math.min(1, happyScore),
      surprise: Math.min(1, surpriseScore),
      frown: Math.min(1, Math.max(0, sadScore)),
      browUp: Math.min(1, Math.max(browOuterUp, browInnerUp)),
      focus: Math.min(1, focusScore),
    },
    faceBox: {
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      w: Math.max(0.05, maxX - minX),
      h: Math.max(0.05, maxY - minY),
    },
  };
}

/**
 * Exponentially smoothed blendshape tracker + majority vote for high-accuracy,
 * flicker-free emotion detection.
 */
export class EmotionSmoother {
  private buffer: EmotionName[] = [];
  private ema: { smile: number; surprise: number; frown: number; browUp: number; focus: number } | null = null;
  constructor(private windowSize = 12, private alpha = 0.28) {}

  smoothMetrics(m: EmotionAnalysis['metrics']): EmotionAnalysis['metrics'] {
    if (!this.ema) {
      this.ema = { ...m };
      return m;
    }
    this.ema = {
      smile: this.ema.smile + this.alpha * (m.smile - this.ema.smile),
      surprise: this.ema.surprise + this.alpha * (m.surprise - this.ema.surprise),
      frown: this.ema.frown + this.alpha * (m.frown - this.ema.frown),
      browUp: this.ema.browUp + this.alpha * (m.browUp - this.ema.browUp),
      focus: this.ema.focus + this.alpha * (m.focus - this.ema.focus),
    };
    return { ...this.ema };
  }

  push(emotion: EmotionName): EmotionName {
    this.buffer.push(emotion);
    if (this.buffer.length > this.windowSize) this.buffer.shift();
    const counts = new Map<EmotionName, number>();
    for (const e of this.buffer) counts.set(e, (counts.get(e) ?? 0) + 1);
    let best: EmotionName = emotion;
    let bestCount = -1;
    for (const [k, v] of counts) {
      if (v > bestCount) {
        best = k;
        bestCount = v;
      }
    }
    return best;
  }

  reset(): void {
    this.buffer = [];
    this.ema = null;
  }
}

export function drawFaceOverlay(
  canvas: HTMLCanvasElement,
  analysis: EmotionAnalysis | null
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (!analysis || !analysis.faceBox) return;

  const { x, y, w, h } = analysis.faceBox;
  const px = x * width;
  const py = y * height;
  const pw = w * width;
  const ph = h * height;
  const pad = 16;

  ctx.save();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(px - pad, py - pad, pw + pad * 2, ph + pad * 2, 16);
  ctx.stroke();

  // Label pill above face
  const tag = `${analysis.emoji} ${analysis.emotion} · ${Math.round(analysis.confidence * 100)}%`;
  ctx.font = '700 15px Inter, system-ui, sans-serif';
  const tw = ctx.measureText(tag).width + 22;
  const lx = px + pw / 2 - tw / 2;
  const ly = Math.max(10, py - pad - 34);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.roundRect(lx, ly, tw, 28, 999);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, lx + tw / 2, ly + 14);
  ctx.restore();
}
