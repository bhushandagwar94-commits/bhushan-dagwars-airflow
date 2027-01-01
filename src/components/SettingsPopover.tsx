import { Crosshair, X } from 'lucide-react';

export interface AppSettings {
  smoothing: number; // 10..90
  pinchSensitivity: number; // 10..90
  dwellMs: number; // 250..800
  snapToGrid: boolean;
  showCamera: boolean;
  gestureSound: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  smoothing: 55,
  pinchSensitivity: 55,
  dwellMs: 400,
  snapToGrid: true,
  showCamera: true,
  gestureSound: false,
};

interface SettingsPopoverProps {
  open: boolean;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
  onOpenCalibration: () => void;
}

export default function SettingsPopover({
  open,
  settings,
  onChange,
  onClose,
  onOpenCalibration,
}: SettingsPopoverProps) {
  if (!open) return null;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="settings-popover" role="dialog" aria-label="Application settings">
      <div className="settings-header">
        <strong>Settings &amp; Tracking</strong>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
          <X size={14} />
        </button>
      </div>

      <div className="settings-group">
        <label className="slider-label" htmlFor="set-smoothing">
          <span>Pointer smoothing</span>
          <strong>{settings.smoothing}%</strong>
        </label>
        <input
          id="set-smoothing"
          type="range"
          min={10}
          max={90}
          step={5}
          value={settings.smoothing}
          onChange={(e) => update('smoothing', Number(e.target.value))}
        />
      </div>

      <div className="settings-group">
        <label className="slider-label" htmlFor="set-pinch">
          <span>Pinch sensitivity</span>
          <strong>{settings.pinchSensitivity}%</strong>
        </label>
        <input
          id="set-pinch"
          type="range"
          min={10}
          max={90}
          step={5}
          value={settings.pinchSensitivity}
          onChange={(e) => update('pinchSensitivity', Number(e.target.value))}
        />
      </div>

      <div className="settings-group">
        <label className="slider-label" htmlFor="set-dwell">
          <span>Create-node dwell</span>
          <strong>{settings.dwellMs} ms</strong>
        </label>
        <input
          id="set-dwell"
          type="range"
          min={250}
          max={800}
          step={50}
          value={settings.dwellMs}
          onChange={(e) => update('dwellMs', Number(e.target.value))}
        />
      </div>

      <div className="settings-toggles">
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.snapToGrid}
            onChange={(e) => update('snapToGrid', e.target.checked)}
          />
          <span>Snap to 24px grid</span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.showCamera}
            onChange={(e) => update('showCamera', e.target.checked)}
          />
          <span>Show camera preview</span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.gestureSound}
            onChange={(e) => update('gestureSound', e.target.checked)}
          />
          <span>Gesture audio cues</span>
        </label>
      </div>

      <div className="settings-footer">
        <button
          type="button"
          className="btn-secondary full"
          onClick={() => {
            onClose();
            onOpenCalibration();
          }}
        >
          <Crosshair size={14} /> Calibrate hand frame
        </button>
      </div>
    </div>
  );
}
