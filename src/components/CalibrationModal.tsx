import { CheckCircle2, Hand, X } from 'lucide-react';

interface CalibrationModalProps {
  open: boolean;
  cameraActive: boolean;
  handDetected: boolean;
  confidence: number;
  pinchRatio: number;
  onClose: () => void;
  onRetryCamera: () => void;
}

export default function CalibrationModal({
  open,
  cameraActive,
  handDetected,
  confidence,
  pinchRatio,
  onClose,
  onRetryCamera,
}: CalibrationModalProps) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Hand tracking calibration"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card wide">
        <div className="modal-header">
          <h3>Hand Tracking Calibration</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body calibration-body">
          <div className={`calibration-stage ${handDetected ? 'ready' : ''}`}>
            <div className="calibration-frame-guide">
              <span className="corner tl" />
              <span className="corner tr" />
              <span className="corner bl" />
              <span className="corner br" />
              {handDetected ? (
                <div className="calibration-status ok">
                  <CheckCircle2 size={28} />
                  <strong>Hand detected ({Math.round(confidence * 100)}%)</strong>
                  <span>Pinch distance ratio: {pinchRatio.toFixed(2)}</span>
                </div>
              ) : (
                <div className="calibration-status">
                  <Hand size={28} />
                  <strong>{cameraActive ? 'Raise one hand inside the frame' : 'Camera is not active'}</strong>
                  <span>
                    {cameraActive
                      ? 'Keep your palm 40–70 cm from the lens with good front lighting.'
                      : 'Enable camera permission to test live tracking.'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="calibration-guide-grid">
            <div className="guide-step">
              <strong>1. Point</strong>
              <p>Extend only your index finger to move the virtual cursor across the canvas.</p>
            </div>
            <div className="guide-step">
              <strong>2. Pinch</strong>
              <p>Touch thumb &amp; index tip to drag nodes, connect nodes, or hold 400 ms on empty canvas to add a node.</p>
            </div>
            <div className="guide-step">
              <strong>3. Open Palm</strong>
              <p>Spread all five fingers to cancel the current drag or unfinished connector.</p>
            </div>
            <div className="guide-step">
              <strong>4. Closed Fist</strong>
              <p>Hold a fist for 700 ms to trigger one Undo. Release before repeating.</p>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          {!cameraActive && (
            <button type="button" className="btn-secondary" onClick={onRetryCamera}>
              Enable / Retry Camera
            </button>
          )}
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
