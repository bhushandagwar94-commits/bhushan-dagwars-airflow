import { Maximize2, Minus, Plus } from 'lucide-react';

interface ZoomControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitScreen: () => void;
}

export default function ZoomControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitScreen,
}: ZoomControlsProps) {
  return (
    <div className="zoom-controls" role="group" aria-label="Canvas zoom controls">
      <button type="button" onClick={onZoomOut} title="Zoom out (-)" aria-label="Zoom out">
        <Minus size={14} />
      </button>
      <button
        type="button"
        className="zoom-pct"
        onClick={onResetZoom}
        title="Reset zoom to 100%"
        aria-label={`Zoom level ${Math.round(zoom * 100)} percent, click to reset`}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" onClick={onZoomIn} title="Zoom in (+)" aria-label="Zoom in">
        <Plus size={14} />
      </button>
      <div className="zoom-divider" />
      <button
        type="button"
        onClick={onFitScreen}
        title="Fit diagram to screen"
        aria-label="Fit diagram to screen"
      >
        <Maximize2 size={14} />
      </button>
    </div>
  );
}
