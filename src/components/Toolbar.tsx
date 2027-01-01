import {
  Circle,
  Diamond,
  Download,
  GitBranch,
  LayoutGrid,
  MousePointer2,
  Redo2,
  Settings2,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  SAMPLE_DIAGRAMS,
  type LayoutDirection,
  type SampleKey,
  type Shape,
} from '../state/graphStore';

interface ToolbarProps {
  mode: 'MOVE' | 'CONNECT';
  setMode: (v: 'MOVE' | 'CONNECT') => void;
  shape: Shape;
  setShape: (v: Shape) => void;
  direction: LayoutDirection;
  onToggleDirection: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onAutoLayout: () => void;
  onSelectSample: (key: SampleKey) => void;
  onClear: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
}

export default function Toolbar({
  mode,
  setMode,
  shape,
  setShape,
  direction,
  onToggleDirection,
  undo,
  redo,
  canUndo,
  canRedo,
  onAutoLayout,
  onSelectSample,
  onClear,
  settingsOpen,
  onToggleSettings,
  drawerOpen,
  onToggleDrawer,
}: ToolbarProps) {
  return (
    <header className="toolbar" role="banner">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
            <path d="M10 6.5h4a3.5 3.5 0 0 1 3.5 3.5v4" />
          </svg>
        </div>
        <div className="brand-text">
          <strong>AirFlow</strong>
          <span>DIAGRAMMER</span>
        </div>
      </div>

      <nav className="toolbar-controls" aria-label="Diagram tools">
        <div className="tool-group" role="group" aria-label="Interaction mode">
          <button
            type="button"
            className={mode === 'MOVE' ? 'active' : ''}
            onClick={() => setMode('MOVE')}
            title="Move & select tool (1)"
            aria-pressed={mode === 'MOVE'}
          >
            <MousePointer2 size={15} />
            <span className="btn-label">Move</span>
          </button>
          <button
            type="button"
            className={mode === 'CONNECT' ? 'active' : ''}
            onClick={() => setMode('CONNECT')}
            title="Connect nodes tool (2)"
            aria-pressed={mode === 'CONNECT'}
          >
            <GitBranch size={15} />
            <span className="btn-label">Connect</span>
          </button>
        </div>

        <div className="tool-group shape-group" role="group" aria-label="Default node shape">
          <button
            type="button"
            className={shape === 'rect' ? 'active' : ''}
            onClick={() => setShape('rect')}
            title="Rectangle node"
            aria-label="Rectangle shape"
            aria-pressed={shape === 'rect'}
          >
            <Square size={15} />
          </button>
          <button
            type="button"
            className={shape === 'diamond' ? 'active' : ''}
            onClick={() => setShape('diamond')}
            title="Diamond decision node"
            aria-label="Diamond shape"
            aria-pressed={shape === 'diamond'}
          >
            <Diamond size={15} />
          </button>
          <button
            type="button"
            className={shape === 'circle' ? 'active' : ''}
            onClick={() => setShape('circle')}
            title="Circle start/end node"
            aria-label="Circle shape"
            aria-pressed={shape === 'circle'}
          >
            <Circle size={15} />
          </button>
        </div>

        <div className="tool-group" role="group" aria-label="History">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 size={15} />
            <span className="btn-label">Undo</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
          >
            <Redo2 size={15} />
            <span className="btn-label">Redo</span>
          </button>
        </div>

        <div className="tool-group" role="group" aria-label="Layout and samples">
          <button
            type="button"
            onClick={onAutoLayout}
            title={`Auto Layout (${direction === 'LR' ? 'Left to Right' : 'Top to Bottom'})`}
          >
            <LayoutGrid size={15} />
            <span className="btn-label">Auto Layout</span>
          </button>
          <button
            type="button"
            className="dir-chip"
            onClick={onToggleDirection}
            title="Toggle layout & Mermaid direction"
            aria-label={`Layout direction ${direction}, click to toggle`}
          >
            {direction}
          </button>
          <select
            aria-label="Load sample diagram"
            value=""
            onChange={(e) => {
              if (e.target.value) onSelectSample(e.target.value as SampleKey);
            }}
          >
            <option value="" disabled>
              Samples...
            </option>
            {(Object.keys(SAMPLE_DIAGRAMS) as SampleKey[]).map((key) => (
              <option key={key} value={key}>
                {SAMPLE_DIAGRAMS[key].title}
              </option>
            ))}
          </select>
        </div>

        <div className="tool-group toolbar-right">
          <button
            type="button"
            onClick={onClear}
            title="Clear canvas"
            aria-label="Clear canvas"
            className="subtle-danger"
          >
            <Trash2 size={15} />
          </button>
          <button
            type="button"
            className={settingsOpen ? 'active' : ''}
            onClick={onToggleSettings}
            title="Settings & calibration"
            aria-label="Settings"
            aria-expanded={settingsOpen}
          >
            <Settings2 size={15} />
            <span className="btn-label">Settings</span>
          </button>
          <button
            type="button"
            className={drawerOpen ? 'active' : ''}
            onClick={onToggleDrawer}
            title="Toggle Mermaid & Export drawer"
            aria-expanded={drawerOpen}
          >
            <Download size={15} />
            <span className="btn-label">Export</span>
          </button>
        </div>
      </nav>
    </header>
  );
}
