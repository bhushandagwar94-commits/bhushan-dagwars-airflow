import { useEffect, useId, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Eye,
  FileJson,
  Upload,
} from 'lucide-react';
import mermaid from 'mermaid';
import type { Graph, LayoutDirection } from '../state/graphStore';
import { validateGraphData } from '../utils/graphValidation';
import { downloadFile, exportGraphSvg, toMermaid } from '../utils/mermaidExporter';

mermaid.initialize({
  startOnLoad: false,
  theme: 'base',
  securityLevel: 'strict',
  themeVariables: {
    primaryColor: '#eff6ff',
    primaryBorderColor: '#2563eb',
    primaryTextColor: '#0f172a',
    lineColor: '#64748b',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
});

interface ExportDrawerProps {
  open: boolean;
  onToggleOpen: () => void;
  graph: Graph;
  direction: LayoutDirection;
  onChangeDirection: (dir: LayoutDirection) => void;
  onImport: (graph: Graph) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export default function ExportDrawer({
  open,
  onToggleOpen,
  graph,
  direction,
  onChangeDirection,
  onImport,
  onNotify,
}: ExportDrawerProps) {
  const [tab, setTab] = useState<'code' | 'preview'>('code');
  const [copied, setCopied] = useState(false);
  const [renderedSvg, setRenderedSvg] = useState('');
  const [renderError, setRenderError] = useState('');
  const renderId = useId().replace(/:/g, '_');

  const mermaidCode = toMermaid(graph, direction);

  useEffect(() => {
    if (!open || tab !== 'preview') return;
    if (graph.nodes.length === 0) {
      setRenderedSvg('');
      setRenderError('');
      return;
    }

    let cancelled = false;
    const render = async () => {
      try {
        const { svg } = await mermaid.render(`af_mmd_${renderId}_${Date.now()}`, mermaidCode);
        if (!cancelled) {
          setRenderedSvg(svg);
          setRenderError('');
        }
      } catch (err) {
        if (!cancelled) {
          setRenderedSvg('');
          setRenderError(err instanceof Error ? err.message : 'Unable to render Mermaid preview.');
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [open, tab, mermaidCode, graph.nodes.length, renderId]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(mermaidCode);
      setCopied(true);
      onNotify('Mermaid code copied to clipboard.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Could not access clipboard. Select and copy manually.', 'error');
    }
  };

  const handleExportSvg = () => {
    try {
      const svg = exportGraphSvg(graph);
      downloadFile('airflow-diagram.svg', svg, 'image/svg+xml;charset=utf-8');
      onNotify('Downloaded airflow-diagram.svg');
    } catch {
      onNotify('Failed to export SVG.', 'error');
    }
  };

  const handleExportJson = () => {
    try {
      const payload = JSON.stringify(graph, null, 2);
      downloadFile('airflow-diagram.json', payload, 'application/json;charset=utf-8');
      onNotify('Downloaded airflow-diagram.json');
    } catch {
      onNotify('Failed to export JSON.', 'error');
    }
  };

  const handleImportJson = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const validation = validateGraphData(parsed);
        if (!validation.valid || !validation.graph) {
          onNotify(validation.error || 'Invalid diagram JSON file.', 'error');
          return;
        }
        onImport(validation.graph);
        onNotify(`Imported ${validation.graph.nodes.length} nodes and ${validation.graph.edges.length} edges.`);
      } catch {
        onNotify('Could not parse JSON file. Ensure it is valid UTF-8 JSON.', 'error');
      }
    };
    input.click();
  };

  return (
    <section
      className={`export-drawer ${open ? 'open' : 'collapsed'}`}
      aria-label="Mermaid code and export drawer"
    >
      <div className="drawer-bar">
        <button
          type="button"
          className="drawer-toggle"
          onClick={onToggleOpen}
          aria-expanded={open}
        >
          <Code2 size={15} />
          <span>Mermaid &amp; Export</span>
          <small>
            {graph.nodes.length} nodes · {graph.edges.length} edges
          </small>
          <ChevronDown size={15} className={`chevron ${open ? 'up' : ''}`} />
        </button>

        <div className="drawer-quick-actions">
          <div className="tab-pills" role="tablist" aria-label="Export view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'code'}
              className={tab === 'code' ? 'active' : ''}
              onClick={() => {
                setTab('code');
                if (!open) onToggleOpen();
              }}
            >
              <Code2 size={12} /> Code
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preview'}
              className={tab === 'preview' ? 'active' : ''}
              onClick={() => {
                setTab('preview');
                if (!open) onToggleOpen();
              }}
            >
              <Eye size={12} /> Render
            </button>
          </div>
          <button
            type="button"
            className="dir-mini"
            onClick={() => onChangeDirection(direction === 'TD' ? 'LR' : 'TD')}
            title="Toggle Mermaid flowchart direction"
          >
            {direction}
          </button>
        </div>
      </div>

      {open && (
        <div className="drawer-body">
          {tab === 'code' ? (
            <pre className="code-preview" aria-label="Generated Mermaid code">
              {mermaidCode}
            </pre>
          ) : (
            <div className="mermaid-render-box">
              {graph.nodes.length === 0 ? (
                <p className="muted-center">Add nodes to preview rendered Mermaid diagram.</p>
              ) : renderError ? (
                <p className="render-error">Preview error: {renderError}</p>
              ) : (
                <div
                  className="mermaid-svg-host"
                  dangerouslySetInnerHTML={{ __html: renderedSvg }}
                />
              )}
            </div>
          )}

          <div className="drawer-actions">
            <button type="button" onClick={handleCopy}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy Mermaid'}
            </button>
            <button type="button" onClick={handleExportSvg}>
              <Download size={13} /> Export SVG
            </button>
            <button type="button" onClick={handleExportJson}>
              <FileJson size={13} /> Export JSON
            </button>
            <button type="button" onClick={handleImportJson}>
              <Upload size={13} /> Import JSON
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
