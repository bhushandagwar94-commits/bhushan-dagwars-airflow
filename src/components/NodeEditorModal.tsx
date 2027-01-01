import { useEffect, useRef, useState } from 'react';
import { Circle, Diamond, Square, X } from 'lucide-react';
import type { Shape } from '../state/graphStore';

export type EditorModalState =
  | { kind: 'node'; id: string; label: string; shape: Shape }
  | { kind: 'edge'; id: string; label: string }
  | null;

interface NodeEditorModalProps {
  modal: EditorModalState;
  onClose: () => void;
  onSaveNode: (id: string, label: string, shape: Shape) => void;
  onSaveEdge: (id: string, label: string) => void;
}

export default function NodeEditorModal({
  modal,
  onClose,
  onSaveNode,
  onSaveEdge,
}: NodeEditorModalProps) {
  const [label, setLabel] = useState('');
  const [shape, setShape] = useState<Shape>('rect');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (modal) {
      setLabel(modal.label);
      if (modal.kind === 'node') setShape(modal.shape);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [modal]);

  if (!modal) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (modal.kind === 'node') {
      onSaveNode(modal.id, label.trim() || 'Untitled', shape);
    } else {
      onSaveEdge(modal.id, label.trim());
    }
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={modal.kind === 'node' ? 'Edit node' : 'Edit connection label'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h3>{modal.kind === 'node' ? 'Edit node' : 'Edit connection label'}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <label className="field-label" htmlFor="editor-label-input">
            {modal.kind === 'node' ? 'Node label' : 'Edge label (optional)'}
          </label>
          <input
            id="editor-label-input"
            ref={inputRef}
            type="text"
            value={label}
            maxLength={modal.kind === 'node' ? 80 : 40}
            placeholder={modal.kind === 'node' ? 'Step description...' : 'e.g. Yes, No, Retry'}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
          />

          {modal.kind === 'node' && (
            <div className="field-group">
              <span className="field-label">Shape</span>
              <div className="shape-selector-row">
                <button
                  type="button"
                  className={shape === 'rect' ? 'active' : ''}
                  onClick={() => setShape('rect')}
                >
                  <Square size={14} /> Rectangle
                </button>
                <button
                  type="button"
                  className={shape === 'diamond' ? 'active' : ''}
                  onClick={() => setShape('diamond')}
                >
                  <Diamond size={14} /> Diamond
                </button>
                <button
                  type="button"
                  className={shape === 'circle' ? 'active' : ''}
                  onClick={() => setShape('circle')}
                >
                  <Circle size={14} /> Circle
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
