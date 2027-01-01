import { useState, type RefObject } from 'react';
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { CameraStatus } from '../hooks/useWebcam';

interface WebcamPiPProps {
  visible: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: RefObject<HTMLCanvasElement | null>;
  status: CameraStatus;
  error: string;
  paused: boolean;
  mirrored: boolean;
  visionStatus: 'loading' | 'ready' | 'error';
  delegate: 'GPU' | 'CPU' | null;
  fps: number;
  gesture: string;
  confidence: number;
  onTogglePause: () => void;
  onFlipCamera: () => void;
  onRetry: () => void;
}

const STATUS_LABEL: Record<CameraStatus, string> = {
  idle: 'OFF',
  requesting: 'ASKING',
  active: 'LIVE',
  paused: 'PAUSED',
  denied: 'DENIED',
  'not-found': 'NO CAM',
  disconnected: 'LOST',
  error: 'ERROR',
};

export default function WebcamPiP({
  visible,
  videoRef,
  overlayCanvasRef,
  status,
  error,
  paused,
  mirrored,
  visionStatus,
  delegate,
  fps,
  gesture,
  confidence,
  onTogglePause,
  onFlipCamera,
  onRetry,
}: WebcamPiPProps) {
  const [minimized, setMinimized] = useState(false);

  if (!visible) return null;

  const isLive = status === 'active';

  return (
    <aside
      className={`webcam-pip ${minimized ? 'minimized' : ''}`}
      aria-label="Hand tracking camera panel"
    >
      <div className="webcam-head">
        <div className="webcam-title">
          <span className={`cam-dot ${isLive ? 'live' : status === 'paused' ? 'paused' : 'off'}`} />
          <span>{STATUS_LABEL[status]}</span>
          {delegate && visionStatus === 'ready' && (
            <span className="delegate-badge" title={`MediaPipe running on ${delegate}`}>
              {delegate}
            </span>
          )}
        </div>
        <div className="webcam-actions">
          <button
            type="button"
            title={paused ? 'Resume camera' : 'Pause camera'}
            aria-label={paused ? 'Resume camera' : 'Pause camera'}
            onClick={onTogglePause}
            disabled={!isLive && !paused}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
          </button>
          <button
            type="button"
            title="Flip / switch camera"
            aria-label="Flip camera"
            onClick={onFlipCamera}
          >
            <FlipHorizontal2 size={12} />
          </button>
          <button
            type="button"
            title="Retry camera"
            aria-label="Retry camera"
            onClick={onRetry}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            title={minimized ? 'Expand camera panel' : 'Minimize camera panel'}
            aria-label={minimized ? 'Expand camera panel' : 'Minimize camera panel'}
            onClick={() => setMinimized((m) => !m)}
          >
            {minimized ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
          </button>
        </div>
      </div>

      {/* Keep video element mounted even when minimized so tracking stays alive */}
      <div className={`webcam-viewport ${minimized ? 'hidden' : ''}`}>
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`webcam-video ${mirrored ? 'mirrored' : ''}`}
        />
        <canvas
          ref={overlayCanvasRef}
          width={260}
          height={146}
          className="webcam-overlay"
        />

        {error && (
          <div className="camera-error">
            <CameraOff size={18} />
            <p>{error}</p>
            <button type="button" onClick={onRetry}>
              <Camera size={12} /> Retry
            </button>
          </div>
        )}

        {!error && visionStatus === 'loading' && isLive && (
          <div className="vision-loading-pill">Loading hand model...</div>
        )}
      </div>

      <div className="telemetry">
        <span>{isLive ? `${fps} FPS` : '-- FPS'}</span>
        <span>{isLive ? `${Math.round(confidence * 100)}%` : '--%'}</span>
        <span className="gesture-badge">{gesture}</span>
      </div>
    </aside>
  );
}
