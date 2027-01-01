import { useEffect, useRef } from 'react';
import {
  Circle,
  Copy,
  Diamond,
  Edit3,
  GitBranch,
  Square,
  Tag,
  Trash2,
} from 'lucide-react';
import type { Shape } from '../state/graphStore';

export type ContextMenuTarget =
  | { kind: 'node'; id: string; x: number; y: number; shape: Shape }
  | { kind: 'edge'; id: string; x: number; y: number };

interface ContextMenuProps {
  target: ContextMenuTarget | null;
  onClose: () => void;
  onRenameNode: (id: string) => void;
  onDuplicateNode: (id: string) => void;
  onChangeShape: (id: string, shape: Shape) => void;
  onStartConnect: (id: string) => void;
  onDeleteNode: (id: string) => void;
  onEditEdgeLabel: (id: string) => void;
  onDeleteEdge: (id: string) => void;
}

export default function ContextMenu({
  target,
  onClose,
  onRenameNode,
  onDuplicateNode,
  onChangeShape,
  onStartConnect,
  onDeleteNode,
  onEditEdgeLabel,
  onDeleteEdge,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!target) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [target, onClose]);

  if (!target) return null;

  const left = Math.min(target.x, window.innerWidth - 210);
  const top = Math.min(target.y, window.innerHeight - 250);

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left, top }}
      role="menu"
      aria-label={target.kind === 'node' ? 'Node actions' : 'Connection actions'}
    >
      {target.kind === 'node' ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onRenameNode(target.id);
              onClose();
            }}
          >
            <Edit3 size={14} /> Rename node
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDuplicateNode(target.id);
              onClose();
            }}
          >
            <Copy size={14} /> Duplicate
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onStartConnect(target.id);
              onClose();
            }}
          >
            <GitBranch size={14} /> Connect from here
          </button>
          <div className="context-sep" />
          <div className="context-label">Shape</div>
          <div className="context-shapes">
            <button
              type="button"
              className={target.shape === 'rect' ? 'active' : ''}
              title="Rectangle"
              onClick={() => {
                onChangeShape(target.id, 'rect');
                onClose();
              }}
            >
              <Square size={13} />
            </button>
            <button
              type="button"
              className={target.shape === 'diamond' ? 'active' : ''}
              title="Diamond"
              onClick={() => {
                onChangeShape(target.id, 'diamond');
                onClose();
              }}
            >
              <Diamond size={13} />
            </button>
            <button
              type="button"
              className={target.shape === 'circle' ? 'active' : ''}
              title="Circle"
              onClick={() => {
                onChangeShape(target.id, 'circle');
                onClose();
              }}
            >
              <Circle size={13} />
            </button>
          </div>
          <div className="context-sep" />
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => {
              onDeleteNode(target.id);
              onClose();
            }}
          >
            <Trash2 size={14} /> Delete node
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onEditEdgeLabel(target.id);
              onClose();
            }}
          >
            <Tag size={14} /> Edit label
          </button>
          <div className="context-sep" />
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => {
              onDeleteEdge(target.id);
              onClose();
            }}
          >
            <Trash2 size={14} /> Delete connection
          </button>
        </>
      )}
    </div>
  );
}
