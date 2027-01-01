import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Download,
  FlipHorizontal2,
  Hand,
  Lightbulb,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Smile,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  AnimatedMeter,
  AnimatedTabs,
  CountUpNumber,
  PulseBadge,
  SpotlightCard,
} from './components/ReactBitsUI';
import { useWebcam } from './hooks/useWebcam';
import {
  EmotionSmoother,
  EMOTION_DETAILS,
  analyzeFaceEmotion,
  createFaceTracker,
  drawFaceOverlay,
  type EmotionAnalysis,
  type FaceTrackerInstance,
} from './vision/faceTracker';
import { OneEuroFilter2D } from './vision/filters';
import {
  FingerCountSmoother,
  countRaisedFingers,
  type FingerCountResult,
} from './vision/fingerCounter';
import {
  createHandTracker,
  drawAllHandsLandmarks,
  drawHandLandmarks,
  extractTrackedHand,
  type HandTrackerInstance,
} from './vision/handTracker';
import {
  predictDrawing,
  type Point2D,
  type RecognitionMode,
  type RecognitionResult,
} from './vision/shapeRecognizer';

type AppTab = 'draw' | 'fingers' | 'emotion';

interface DrawnItem {
  id: string;
  points: Point2D[];
  color: string;
  width: number;
  prediction: RecognitionResult;
  snapped: boolean;
}

const COLORS = ['#0f172a', '#2563eb', '#16a34a', '#d97706', '#dc2626'];

export default function App() {
  const webcam = useWebcam(true);

  const [tab, setTab] = useState<AppTab>('draw');

  // Draw & Predict state
  const [mode, setMode] = useState<RecognitionMode>('both');
  const [autoSnap, setAutoSnap] = useState(true);
  const [strokeColor, setStrokeColor] = useState('#2563eb');
  const [strokeWidth, setStrokeWidth] = useState(5);
  const [items, setItems] = useState<DrawnItem[]>([]);
  const [lastPrediction, setLastPrediction] = useState<RecognitionResult | null>(null);

  // Finger Counter state (separate feature)
  const [fingerResult, setFingerResult] = useState<FingerCountResult | null>(null);

  // Emotion & Mood state (separate feature)
  const [emotionResult, setEmotionResult] = useState<EmotionAnalysis | null>(null);

  // Shared telemetry & model state
  const [fps, setFps] = useState(0);
  const [gestureLabel, setGestureLabel] = useState('READY');
  const [handStatus, setHandStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [faceStatus, setFaceStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [modelError, setModelError] = useState('');

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);

  const handTrackerRef = useRef<HandTrackerInstance | null>(null);
  const faceTrackerRef = useRef<FaceTrackerInstance | null>(null);
  const filterRef = useRef(new OneEuroFilter2D(0.4));
  const fingerSmootherRef = useRef(new FingerCountSmoother(6));
  const emotionSmootherRef = useRef(new EmotionSmoother(10));

  const activeStrokeRef = useRef<Point2D[]>([]);
  const isMouseDrawingRef = useRef(false);
  const isFingerDrawingRef = useRef(false);
  const fistStartRef = useRef<number | null>(null);
  const fistConsumedRef = useRef(false);
  const missedDrawFramesRef = useRef(0);
  const lostHandFramesRef = useRef(0);

  const tabRef = useRef(tab);
  const itemsRef = useRef(items);
  const modeRef = useRef(mode);
  const autoSnapRef = useRef(autoSnap);
  const colorRef = useRef(strokeColor);
  const widthRef = useRef(strokeWidth);
  const mirrorRef = useRef(webcam.mirrored);
  tabRef.current = tab;
  itemsRef.current = items;
  modeRef.current = mode;
  autoSnapRef.current = autoSnap;
  colorRef.current = strokeColor;
  widthRef.current = strokeWidth;
  mirrorRef.current = webcam.mirrored;

  // Render drawing canvas
  const renderCanvas = useCallback(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;

    const drawSmoothPath = (pts: Point2D[]) => {
      if (pts.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (const item of itemsRef.current) {
      ctx.strokeStyle = item.color;
      ctx.fillStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const b = item.snapped ? item.prediction.beautified : undefined;
      if (b?.type === 'line') {
        ctx.beginPath();
        ctx.moveTo(b.from.x, b.from.y);
        ctx.lineTo(b.to.x, b.to.y);
        ctx.stroke();
      } else if (b?.type === 'polygon') {
        ctx.beginPath();
        b.points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        if (b.closed) ctx.closePath();
        ctx.stroke();
      } else if (b?.type === 'circle') {
        ctx.beginPath();
        ctx.ellipse(b.cx, b.cy, b.rx, b.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b?.type === 'text') {
        ctx.font = `700 ${Math.round(b.size)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.char, b.cx, b.cy);
      } else if (item.points.length > 1) {
        drawSmoothPath(item.points);
      }

      if (item.prediction.kind !== 'freehand' && item.points.length > 0) {
        const xs = item.points.map((p) => p.x);
        const ys = item.points.map((p) => p.y);
        const tagX = (Math.min(...xs) + Math.max(...xs)) / 2;
        const tagY = Math.min(...ys) - 10;
        ctx.font = '700 11.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(
          `${item.prediction.label} · ${Math.round(item.prediction.confidence * 100)}%`,
          tagX,
          Math.max(16, tagY)
        );
      }
    }

    const live = activeStrokeRef.current;
    if (live.length > 1) {
      ctx.strokeStyle = colorRef.current;
      ctx.lineWidth = widthRef.current;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawSmoothPath(live);
    }

    ctx.restore();
  }, []);

  const commitActiveStroke = useCallback(() => {
    const pts = activeStrokeRef.current;
    activeStrokeRef.current = [];
    if (pts.length < 3) {
      renderCanvas();
      return;
    }
    const prediction = predictDrawing(pts, modeRef.current);
    const shouldSnap =
      autoSnapRef.current &&
      prediction.kind !== 'freehand' &&
      Boolean(prediction.beautified);

    setItems((prev) => [
      ...prev,
      {
        id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        points: pts,
        color: colorRef.current,
        width: widthRef.current,
        prediction,
        snapped: shouldSnap,
      },
    ]);
    setLastPrediction(prediction);
  }, [renderCanvas]);

  // Resize drawing canvas cleanly
  useEffect(() => {
    if (tab !== 'draw') return;
    const resize = () => {
      const canvas = drawCanvasRef.current;
      if (!canvas || !canvas.parentElement) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      renderCanvas();
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (drawCanvasRef.current?.parentElement) ro.observe(drawCanvasRef.current.parentElement);
    window.addEventListener('resize', resize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [tab, renderCanvas]);

  useEffect(() => {
    if (tab === 'draw') renderCanvas();
  }, [items, tab, renderCanvas]);

  // Initialize HandLandmarker eagerly
  const initHandTracker = useCallback(() => {
    setHandStatus('loading');
    setModelError('');
    handTrackerRef.current?.close();
    handTrackerRef.current = null;
    createHandTracker()
      .then((inst) => {
        handTrackerRef.current = inst;
        setHandStatus('ready');
      })
      .catch((err) => {
        setHandStatus('error');
        setModelError(
          err instanceof Error
            ? `Hand model error: ${err.message}`
            : 'Could not load MediaPipe Hand model.'
        );
      });
  }, []);

  // Lazy-initialize FaceLandmarker when switching to Emotion & Mood tab
  const initFaceTracker = useCallback(() => {
    if (faceTrackerRef.current) return;
    setFaceStatus('loading');
    setModelError('');
    createFaceTracker()
      .then((inst) => {
        faceTrackerRef.current = inst;
        setFaceStatus('ready');
      })
      .catch((err) => {
        setFaceStatus('error');
        setModelError(
          err instanceof Error
            ? `Face model error: ${err.message}`
            : 'Could not load MediaPipe Face Emotion model.'
        );
      });
  }, []);

  useEffect(() => {
    initHandTracker();
    return () => {
      handTrackerRef.current?.close();
      faceTrackerRef.current?.close();
    };
  }, [initHandTracker]);

  useEffect(() => {
    if (tab === 'emotion') {
      initFaceTracker();
      if (cursorRef.current) cursorRef.current.style.opacity = '0';
    } else if (tab === 'fingers') {
      if (cursorRef.current) cursorRef.current.style.opacity = '0';
    }
  }, [tab, initFaceTracker]);

  // Shared rAF loop dispatching strictly to the ACTIVE tab's tracker
  useEffect(() => {
    let active = true;
    let rafId = 0;
    let lastVideoTime = -1;
    let frames = 0;
    let lastFpsStamp = performance.now();
    let lastEmotionUiStamp = 0;
    let lastFingerUiStamp = 0;

    const loop = (now: number) => {
      if (!active) return;

      const video = webcam.videoRef.current;
      const overlay = overlayCanvasRef.current;
      const currentTab = tabRef.current;

      if (
        !document.hidden &&
        video &&
        !video.paused &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTime
      ) {
        lastVideoTime = video.currentTime;

        if (overlay && video.videoWidth > 0 && video.videoHeight > 0) {
          if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
            overlay.width = video.videoWidth;
            overlay.height = video.videoHeight;
          }
        }

        try {
          if (currentTab === 'emotion') {
            const ft = faceTrackerRef.current;
            if (ft) {
              const res = ft.landmarker.detectForVideo(video, now);
              const analysis = analyzeFaceEmotion(res, mirrorRef.current);
              if (analysis) {
                const stableEmotion = emotionSmootherRef.current.push(analysis.emotion);
                const smoothMetrics = emotionSmootherRef.current.smoothMetrics(analysis.metrics);
                const info = EMOTION_DETAILS[stableEmotion];
                const stable: EmotionAnalysis = {
                  ...analysis,
                  emotion: stableEmotion,
                  emoji: info.emoji,
                  metrics: smoothMetrics,
                  moodDescription: info.description,
                  suggestions: info.suggestions,
                };
                if (overlay) drawFaceOverlay(overlay, stable);
                if (now - lastEmotionUiStamp > 180) {
                  lastEmotionUiStamp = now;
                  setEmotionResult(stable);
                }
              } else {
                emotionSmootherRef.current.reset();
                if (overlay) overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
                if (now - lastEmotionUiStamp > 250) {
                  lastEmotionUiStamp = now;
                  setEmotionResult(null);
                }
              }
            }
            frames++;
          } else if (currentTab === 'fingers') {
            const ht = handTrackerRef.current;
            if (ht) {
              const res = ht.landmarker.detectForVideo(video, now);
              const counted = countRaisedFingers(res, mirrorRef.current);
              if (overlay) drawAllHandsLandmarks(overlay, res, mirrorRef.current);
              if (counted) {
                const stableTotal = fingerSmootherRef.current.push(counted.totalCount);
                if (now - lastFingerUiStamp > 80) {
                  lastFingerUiStamp = now;
                  setFingerResult({ ...counted, totalCount: stableTotal });
                }
              } else {
                fingerSmootherRef.current.reset();
                if (now - lastFingerUiStamp > 180) {
                  lastFingerUiStamp = now;
                  setFingerResult(null);
                }
              }
            }
            frames++;
          } else {
            // Draw & Predict tab
            const ht = handTrackerRef.current;
            const canvas = drawCanvasRef.current;
            if (ht && canvas) {
              const res = ht.landmarker.detectForVideo(video, now);
              const hand = extractTrackedHand(res, 55, mirrorRef.current);

              if (hand) {
                lostHandFramesRef.current = 0;
                const rect = canvas.getBoundingClientRect();
                // Map comfortable inner 12%..88% of webcam frame to full 0%..100% of canvas
                const normX = Math.max(0, Math.min(1, (hand.pointer.x - 0.12) / 0.76));
                const normY = Math.max(0, Math.min(1, (hand.pointer.y - 0.12) / 0.76));
                const smoothed = filterRef.current.filter(
                  rect.left + normX * rect.width,
                  rect.top + normY * rect.height,
                  now
                );
                const lx = smoothed.x - rect.left;
                const ly = smoothed.y - rect.top;

                if (overlay) drawHandLandmarks(overlay, hand, hand.pinchEnter || isFingerDrawingRef.current);
                if (cursorRef.current) {
                  cursorRef.current.style.transform = `translate(${smoothed.x}px, ${smoothed.y}px)`;
                  cursorRef.current.style.opacity = '1';
                }

                if (hand.isFist) {
                  missedDrawFramesRef.current = 0;
                  setGestureLabel('FIST (UNDO)');
                  if (isFingerDrawingRef.current) {
                    isFingerDrawingRef.current = false;
                    commitActiveStroke();
                  }
                  if (fistStartRef.current === null) fistStartRef.current = now;
                  if (!fistConsumedRef.current && now - fistStartRef.current >= 650) {
                    fistConsumedRef.current = true;
                    setItems((prev) => prev.slice(0, -1));
                  }
                } else {
                  fistStartRef.current = null;
                  fistConsumedRef.current = false;

                  if (hand.isOpenPalm) {
                    missedDrawFramesRef.current = 0;
                    setGestureLabel('OPEN PALM (LIFT)');
                    if (isFingerDrawingRef.current) {
                      isFingerDrawingRef.current = false;
                      commitActiveStroke();
                    }
                  } else if (hand.isPoint || hand.pinchEnter) {
                    missedDrawFramesRef.current = 0;
                    setGestureLabel(hand.pinchEnter ? 'PINCH DRAW' : 'FINGER DRAW');
                    isFingerDrawingRef.current = true;
                    const pts = activeStrokeRef.current;
                    const last = pts[pts.length - 1];
                    if (!last || Math.hypot(lx - last.x, ly - last.y) > 2.2) {
                      pts.push({ x: lx, y: ly });
                      renderCanvas();
                    }
                  } else {
                    // Grace buffer of 6 frames prevents breaking strokes during fast motion blur
                    if (isFingerDrawingRef.current) {
                      missedDrawFramesRef.current++;
                      const pts = activeStrokeRef.current;
                      const last = pts[pts.length - 1];
                      if (!last || Math.hypot(lx - last.x, ly - last.y) > 2.2) {
                        pts.push({ x: lx, y: ly });
                        renderCanvas();
                      }
                      if (missedDrawFramesRef.current >= 6) {
                        missedDrawFramesRef.current = 0;
                        isFingerDrawingRef.current = false;
                        commitActiveStroke();
                        setGestureLabel('HOVER');
                      }
                    } else {
                      setGestureLabel('HOVER');
                    }
                  }
                }
                if (cursorRef.current) {
                  cursorRef.current.dataset.drawing = isFingerDrawingRef.current ? 'true' : 'false';
                }
              } else {
                // Allow 6 missed frames before ending an active fast stroke
                lostHandFramesRef.current++;
                if (lostHandFramesRef.current >= 6) {
                  filterRef.current.reset();
                  if (overlay) overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
                  if (cursorRef.current) cursorRef.current.style.opacity = '0';
                  if (isFingerDrawingRef.current) {
                    isFingerDrawingRef.current = false;
                    missedDrawFramesRef.current = 0;
                    commitActiveStroke();
                  }
                }
              }
            }
            frames++;
          }
        } catch {
          // Skip transient inference error
        }
      }

      if (now - lastFpsStamp >= 1000) {
        setFps(frames);
        frames = 0;
        lastFpsStamp = now;
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, [webcam.videoRef, commitActiveStroke, renderCanvas]);

  // Mouse drawing handlers (Draw tab)
  const getLocalPt = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isMouseDrawingRef.current = true;
    activeStrokeRef.current = [getLocalPt(e)];
    renderCanvas();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isMouseDrawingRef.current) return;
    const pt = getLocalPt(e);
    const pts = activeStrokeRef.current;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 2.5) {
      pts.push(pt);
      renderCanvas();
    }
  };

  const onPointerUp = () => {
    if (!isMouseDrawingRef.current) return;
    isMouseDrawingRef.current = false;
    commitActiveStroke();
  };

  const handleExportPng = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    const a = document.createElement('a');
    a.download = 'airflow-drawing.png';
    a.href = out.toDataURL('image/png');
    a.click();
  };

  const handleRetryAll = () => {
    webcam.retry();
    if (tab === 'emotion') initFaceTracker();
    else initHandTracker();
  };

  const activeModelStatus = tab === 'emotion' ? faceStatus : handStatus;

  return (
    <main className="studio-shell">
      <header className="studio-bar">
        <div className="brand-wrap">
          <div className="brand-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 17c4-8 8-8 16-10" />
              <circle cx="20" cy="7" r="2.2" fill="#60a5fa" stroke="none" />
              <path d="M4 11c3-4 6-4 10-3" opacity="0.55" />
            </svg>
          </div>
          <div className="brand-text">
            <strong>Bhushan Dagwar&apos;s <span>AirFlow</span></strong>
          </div>
        </div>

        {/* SEPARATE FEATURE TABS */}
        <AnimatedTabs<AppTab>
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'draw', label: 'Draw & Predict', icon: <Pencil size={15} /> },
            { id: 'fingers', label: 'Finger Counter', icon: <Hand size={15} /> },
            { id: 'emotion', label: 'Emotion & Mood', icon: <Smile size={15} /> },
          ]}
        />

        {/* Contextual draw controls only visible on Draw tab */}
        {tab === 'draw' ? (
          <div className="draw-tools">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as RecognitionMode)}
              className="mode-select"
              aria-label="Prediction mode"
            >
              <option value="both">Shapes + A–Z</option>
              <option value="shapes">Shapes Only</option>
              <option value="letters">Letters A–Z</option>
            </select>
            <button
              type="button"
              className={`snap-btn ${autoSnap ? 'active' : ''}`}
              onClick={() => setAutoSnap((v) => !v)}
              title="Auto-snap drawn shapes & letters"
            >
              <Sparkles size={13} /> Snap
            </button>
            <div className="swatches">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`swatch ${strokeColor === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setStrokeColor(c)}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
            <input
              type="range"
              min={2}
              max={12}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
              className="w-slider"
              title={`Stroke width ${strokeWidth}px`}
            />
            <button type="button" className="icon-tool" disabled={!items.length} onClick={() => setItems((p) => p.slice(0, -1))} title="Undo">
              <Undo2 size={15} />
            </button>
            <button type="button" className="icon-tool" disabled={!items.length} onClick={() => { setItems([]); setLastPrediction(null); }} title="Clear">
              <Trash2 size={15} />
            </button>
            <button type="button" className="icon-tool" disabled={!items.length} onClick={handleExportPng} title="Export PNG">
              <Download size={15} />
            </button>
          </div>
        ) : (
          <div className="tab-badge-right">
            {tab === 'fingers' ? 'Real-time 0–10 Two-Hand Counter' : 'Mood Analysis & Suggestions'}
          </div>
        )}
      </header>

      <div className="studio-body">
        {/* LEFT PANEL: Dedicated UI for whichever separate feature tab is active */}
        <section className="feature-pane">
          {tab === 'draw' && (
            <div className="draw-wrap">
              <canvas
                ref={drawCanvasRef}
                className="draw-canvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
              {items.length === 0 && (
                <div className="empty-state">
                  <Pencil size={28} />
                  <h2>Draw a line, triangle, square, circle, or letter (A–Z)</h2>
                  <p>Point your index finger in the webcam to draw — or use your mouse/touch. Show an open palm to lift and predict.</p>
                </div>
              )}
              {lastPrediction && (
                <div className="prediction-card">
                  <div className="pred-main">
                    <span className="pred-dot" />
                    <strong>{lastPrediction.label}</strong>
                    {lastPrediction.confidence > 0 && (
                      <span className="pred-pct">{Math.round(lastPrediction.confidence * 100)}%</span>
                    )}
                    {lastPrediction.beautified && (
                      <button
                        type="button"
                        className="mini-toggle"
                        onClick={() =>
                          setItems((prev) =>
                            prev.length
                              ? [...prev.slice(0, -1), { ...prev[prev.length - 1], snapped: !prev[prev.length - 1].snapped }]
                              : prev
                          )
                        }
                      >
                        {items[items.length - 1]?.snapped ? 'Raw' : 'Snap'}
                      </button>
                    )}
                  </div>
                  {lastPrediction.topCandidates && lastPrediction.topCandidates.length > 1 && (
                    <div className="pred-alts">
                      Top guesses:{' '}
                      {lastPrediction.topCandidates.map((c, i) => (
                        <span key={i}>
                          {c.label} ({Math.round(c.confidence * 100)}%)
                          {i < lastPrediction.topCandidates!.length - 1 ? ' · ' : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="draw-hints">
                <span><b>1 Finger / Pinch:</b> Draw</span>
                <span><b>Open Palm:</b> Lift &amp; Predict</span>
                <span><b>Fist (hold):</b> Undo</span>
              </div>
            </div>
          )}

          {tab === 'fingers' && (
            <div className="counter-pane rb-fade-in">
              <SpotlightCard className="counter-hero-card">
                <div className="big-count">
                  <CountUpNumber value={fingerResult ? fingerResult.totalCount : null} />
                </div>
                <h2>{fingerResult ? fingerResult.label : 'Show 1 or 2 hands to the camera'}</h2>
                <p>
                  {fingerResult
                    ? `Tracking ${fingerResult.hands.length} ${fingerResult.hands.length === 2 ? 'hands' : 'hand'} simultaneously (0–10 total)`
                    : 'Hold one or both hands clearly inside the webcam frame to count up to 10 fingers.'}
                </p>
              </SpotlightCard>

              <div className="hands-grid">
                {fingerResult && fingerResult.hands.length > 0 ? (
                  fingerResult.hands.map((hand, idx) => (
                    <SpotlightCard
                      key={`${hand.handedness}-${idx}`}
                      className="hand-card"
                      spotlightColor={idx === 0 ? 'rgba(37, 99, 235, 0.12)' : 'rgba(22, 163, 74, 0.14)'}
                    >
                      <div className="hand-card-head">
                        <strong className={idx === 0 ? 'hand-blue' : 'hand-green'}>
                          {hand.handedness === 'Unknown' ? `Hand ${idx + 1}` : `${hand.handedness} Hand`}
                        </strong>
                        <span className="hand-card-count">{hand.count} / 5</span>
                      </div>
                      <div className="finger-pills">
                        {(['thumb', 'index', 'middle', 'ring', 'pinky'] as const).map((name) => {
                          const up = hand.fingers[name];
                          return (
                            <div key={name} className={`finger-chip ${up ? 'up' : 'down'}`}>
                              <span className="finger-dot" />
                              <strong>{name.charAt(0).toUpperCase() + name.slice(1)}</strong>
                              <small>{up ? 'UP' : 'DOWN'}</small>
                            </div>
                          );
                        })}
                      </div>
                    </SpotlightCard>
                  ))
                ) : (
                  <div className="hand-card muted-card">
                    <div className="finger-pills">
                      {(['thumb', 'index', 'middle', 'ring', 'pinky'] as const).map((name) => (
                        <div key={name} className="finger-chip down">
                          <span className="finger-dot" />
                          <strong>{name.charAt(0).toUpperCase() + name.slice(1)}</strong>
                          <small>—</small>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'emotion' && (
            <div className="emotion-pane rb-fade-in">
              <SpotlightCard className="emotion-hero" spotlightColor="rgba(37, 99, 235, 0.14)">
                <div className="emotion-emoji rb-bounce-slow">{emotionResult ? emotionResult.emoji : '🙂'}</div>
                <div>
                  <h2>
                    {emotionResult ? emotionResult.emotion : 'Look at the camera to detect mood'}
                    {emotionResult && (
                      <span className="emotion-pct">
                        {Math.round(emotionResult.confidence * 100)}%
                      </span>
                    )}
                  </h2>
                  <p>
                    {emotionResult
                      ? emotionResult.moodDescription
                      : 'Runs locally in your browser using MediaPipe facial expression landmarks. No images leave your device.'}
                  </p>
                </div>
              </SpotlightCard>

              {emotionResult && (
                <>
                  <SpotlightCard className="metrics-card">
                    <h3>Live Expression Signals</h3>
                    <AnimatedMeter label="Happy / Smile" value={emotionResult.metrics.smile} accent="#16a34a" />
                    <AnimatedMeter label="Surprise" value={emotionResult.metrics.surprise} accent="#d97706" />
                    <AnimatedMeter label="Focused" value={emotionResult.metrics.focus} accent="#2563eb" />
                    <AnimatedMeter label="Brow Raised" value={emotionResult.metrics.browUp} accent="#7c3aed" />
                    <AnimatedMeter label="Low / Frown" value={emotionResult.metrics.frown} accent="#dc2626" />
                  </SpotlightCard>

                  <SpotlightCard className="suggestions-card" spotlightColor="rgba(37, 99, 235, 0.18)">
                    <h3><Lightbulb size={16} /> Helpful Suggestions for Your Mood</h3>
                    <ul>
                      {emotionResult.suggestions.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </SpotlightCard>
                </>
              )}
            </div>
          )}
        </section>

        {/* RIGHT PANEL: SHARED BIG LIVE WEBCAM */}
        <aside className="cam-pane" aria-label="Live webcam feed">
          <div className="cam-head">
            <div className="cam-status-group">
              <PulseBadge
                live={webcam.status === 'active'}
                text={webcam.status === 'active' ? 'CAMERA LIVE' : webcam.status.toUpperCase()}
              />
              {activeModelStatus === 'loading' && <span className="cam-chip">LOADING MODEL</span>}
              {activeModelStatus === 'ready' && <span className="cam-chip ok">READY</span>}
              {activeModelStatus === 'error' && <span className="cam-chip err">MODEL ERR</span>}
            </div>
            <div className="cam-btns">
              <button type="button" onClick={webcam.togglePause} title="Pause / Resume">
                {webcam.paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
              <button type="button" onClick={webcam.flipCamera} title="Flip / Switch camera">
                <FlipHorizontal2 size={14} />
              </button>
              <button type="button" onClick={handleRetryAll} title="Retry camera & model">
                <RefreshCw size={14} />
              </button>
            </div>
          </div>

          <div className="cam-view">
            <video
              ref={webcam.attachStream}
              autoPlay
              muted
              playsInline
              className={`cam-video ${webcam.mirrored ? 'mirrored' : ''}`}
            />
            <canvas ref={overlayCanvasRef} width={640} height={480} className="cam-overlay" />

            {(webcam.error || modelError) && (
              <div className="cam-err">
                {webcam.error ? <CameraOff size={26} /> : <Camera size={26} />}
                <p>{webcam.error || modelError}</p>
                <button type="button" onClick={handleRetryAll}>Retry Camera &amp; Model</button>
              </div>
            )}
          </div>

          <div className="cam-foot">
            <span><b>{webcam.status === 'active' ? `${fps} FPS` : '-- FPS'}</b></span>
            <span className="cam-mode-tag">
              {tab === 'draw' ? gestureLabel : tab === 'fingers' ? `TOTAL: ${fingerResult?.totalCount ?? '—'}` : emotionResult ? `${emotionResult.emoji} ${emotionResult.emotion}` : 'SCANNING FACE'}
            </span>
          </div>
        </aside>
      </div>

      {/* Virtual finger cursor (Draw tab only) */}
      <div ref={cursorRef} className="air-cursor" data-drawing="false" aria-hidden="true" />
    </main>
  );
}
