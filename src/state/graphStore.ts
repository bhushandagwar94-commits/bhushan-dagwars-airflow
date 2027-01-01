import { useEffect, useReducer, useRef } from 'react';
import { createId, validateGraphData } from '../utils/graphValidation';

export type Shape = 'rect' | 'diamond' | 'circle';
export type LayoutDirection = 'LR' | 'TD';

export interface Node {
  id: string;
  label: string;
  shape: Shape;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Edge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface Graph {
  nodes: Node[];
  edges: Edge[];
}

export type GraphAction =
  | { type: 'ADD_NODE'; node: Node }
  | { type: 'MOVE_NODE'; id: string; x: number; y: number }
  | { type: 'MOVE_NODES'; updates: Array<{ id: string; x: number; y: number }> }
  | { type: 'RESIZE_NODE'; id: string; w: number; h: number }
  | { type: 'CONNECT_EDGE'; edge: Edge }
  | { type: 'DELETE_NODE'; id: string }
  | { type: 'DELETE_NODES'; ids: string[] }
  | { type: 'RENAME_NODE'; id: string; label: string }
  | { type: 'DELETE_EDGE'; id: string }
  | { type: 'UPDATE_EDGE_LABEL'; id: string; label: string }
  | { type: 'DUPLICATE_NODE'; id: string }
  | { type: 'CHANGE_SHAPE'; id: string; shape: Shape }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'CLEAR_ALL' }
  | { type: 'LOAD_GRAPH'; graph: Graph; recordHistory?: boolean };

export interface GraphState {
  graph: Graph;
  past: Graph[];
  future: Graph[];
}

export const MAX_HISTORY = 50;
export const STORAGE_KEY = 'airflow-graph-v1';

export const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

export function defaultDimensions(shape: Shape): { w: number; h: number } {
  switch (shape) {
    case 'circle':
      return { w: 96, h: 96 };
    case 'diamond':
      return { w: 148, h: 92 };
    default:
      return { w: 152, h: 58 };
  }
}

export function cloneGraph(g: Graph): Graph {
  return {
    nodes: g.nodes.map((n) => ({ ...n })),
    edges: g.edges.map((e) => ({ ...e })),
  };
}

function commit(state: GraphState, nextGraph: Graph): GraphState {
  return {
    graph: nextGraph,
    past: [...state.past, cloneGraph(state.graph)].slice(-MAX_HISTORY),
    future: [],
  };
}

export function graphReducer(state: GraphState, action: GraphAction): GraphState {
  switch (action.type) {
    case 'ADD_NODE': {
      if (state.graph.nodes.some((n) => n.id === action.node.id)) return state;
      return commit(state, {
        ...state.graph,
        nodes: [...state.graph.nodes, { ...action.node }],
      });
    }

    case 'MOVE_NODE': {
      const target = state.graph.nodes.find((n) => n.id === action.id);
      if (!target) return state;
      if (Math.round(target.x) === Math.round(action.x) && Math.round(target.y) === Math.round(action.y)) {
        return state;
      }
      return commit(state, {
        ...state.graph,
        nodes: state.graph.nodes.map((n) =>
          n.id === action.id ? { ...n, x: action.x, y: action.y } : n
        ),
      });
    }

    case 'MOVE_NODES': {
      if (action.updates.length === 0) return state;
      const map = new Map(action.updates.map((u) => [u.id, u]));
      let changed = false;
      const nextNodes = state.graph.nodes.map((n) => {
        const u = map.get(n.id);
        if (!u) return n;
        if (Math.round(n.x) !== Math.round(u.x) || Math.round(n.y) !== Math.round(u.y)) {
          changed = true;
          return { ...n, x: u.x, y: u.y };
        }
        return n;
      });
      if (!changed) return state;
      return commit(state, { ...state.graph, nodes: nextNodes });
    }

    case 'RESIZE_NODE': {
      const target = state.graph.nodes.find((n) => n.id === action.id);
      if (!target) return state;
      const w = Math.max(64, Math.min(420, Math.round(action.w)));
      const h = Math.max(40, Math.min(260, Math.round(action.h)));
      if (target.w === w && target.h === h) return state;
      return commit(state, {
        ...state.graph,
        nodes: state.graph.nodes.map((n) => (n.id === action.id ? { ...n, w, h } : n)),
      });
    }

    case 'CONNECT_EDGE': {
      const { from, to } = action.edge;
      if (from === to) return state;
      const fromExists = state.graph.nodes.some((n) => n.id === from);
      const toExists = state.graph.nodes.some((n) => n.id === to);
      if (!fromExists || !toExists) return state;
      const duplicate = state.graph.edges.some((e) => e.from === from && e.to === to);
      if (duplicate) return state;
      return commit(state, {
        ...state.graph,
        edges: [...state.graph.edges, { ...action.edge }],
      });
    }

    case 'DELETE_NODE': {
      if (!state.graph.nodes.some((n) => n.id === action.id)) return state;
      return commit(state, {
        nodes: state.graph.nodes.filter((n) => n.id !== action.id),
        edges: state.graph.edges.filter((e) => e.from !== action.id && e.to !== action.id),
      });
    }

    case 'DELETE_NODES': {
      const toDelete = new Set(action.ids);
      if (toDelete.size === 0) return state;
      const nextNodes = state.graph.nodes.filter((n) => !toDelete.has(n.id));
      if (nextNodes.length === state.graph.nodes.length) return state;
      return commit(state, {
        nodes: nextNodes,
        edges: state.graph.edges.filter((e) => !toDelete.has(e.from) && !toDelete.has(e.to)),
      });
    }

    case 'RENAME_NODE': {
      const clean = action.label.trim();
      if (!clean) return state;
      const target = state.graph.nodes.find((n) => n.id === action.id);
      if (!target || target.label === clean) return state;
      return commit(state, {
        ...state.graph,
        nodes: state.graph.nodes.map((n) => (n.id === action.id ? { ...n, label: clean } : n)),
      });
    }

    case 'DELETE_EDGE': {
      if (!state.graph.edges.some((e) => e.id === action.id)) return state;
      return commit(state, {
        ...state.graph,
        edges: state.graph.edges.filter((e) => e.id !== action.id),
      });
    }

    case 'UPDATE_EDGE_LABEL': {
      const target = state.graph.edges.find((e) => e.id === action.id);
      if (!target) return state;
      const clean = action.label.trim();
      if ((target.label ?? '') === clean) return state;
      return commit(state, {
        ...state.graph,
        edges: state.graph.edges.map((e) =>
          e.id === action.id ? (clean ? { ...e, label: clean } : { id: e.id, from: e.from, to: e.to }) : e
        ),
      });
    }

    case 'DUPLICATE_NODE': {
      const orig = state.graph.nodes.find((n) => n.id === action.id);
      if (!orig) return state;
      const copy: Node = {
        ...orig,
        id: createId('n'),
        label: `${orig.label} (copy)`,
        x: orig.x + 36,
        y: orig.y + 36,
      };
      return commit(state, {
        ...state.graph,
        nodes: [...state.graph.nodes, copy],
      });
    }

    case 'CHANGE_SHAPE': {
      const target = state.graph.nodes.find((n) => n.id === action.id);
      if (!target || target.shape === action.shape) return state;
      const dims = defaultDimensions(action.shape);
      const cx = target.x + target.w / 2;
      const cy = target.y + target.h / 2;
      return commit(state, {
        ...state.graph,
        nodes: state.graph.nodes.map((n) =>
          n.id === action.id
            ? {
                ...n,
                shape: action.shape,
                w: dims.w,
                h: dims.h,
                x: Math.round(cx - dims.w / 2),
                y: Math.round(cy - dims.h / 2),
              }
            : n
        ),
      });
    }

    case 'CLEAR_ALL': {
      if (state.graph.nodes.length === 0 && state.graph.edges.length === 0) return state;
      return commit(state, EMPTY_GRAPH);
    }

    case 'LOAD_GRAPH': {
      if (action.recordHistory === false) {
        return { graph: cloneGraph(action.graph), past: [], future: [] };
      }
      return commit(state, cloneGraph(action.graph));
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        graph: previous,
        past: state.past.slice(0, -1),
        future: [cloneGraph(state.graph), ...state.future].slice(0, MAX_HISTORY),
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        graph: next,
        past: [...state.past, cloneGraph(state.graph)].slice(-MAX_HISTORY),
        future: state.future.slice(1),
      };
    }

    default:
      return state;
  }
}

export type SampleKey = 'login' | 'rag' | 'ecommerce' | 'chatbot';

export const SAMPLE_DIAGRAMS: Record<SampleKey, { title: string; graph: Graph }> = {
  login: {
    title: 'Login Authentication Flow',
    graph: {
      nodes: [
        { id: 'auth_1', label: 'Start', shape: 'circle', x: 72, y: 168, w: 96, h: 96 },
        { id: 'auth_2', label: 'Enter Credentials', shape: 'rect', x: 240, y: 187, w: 156, h: 58 },
        { id: 'auth_3', label: 'Valid?', shape: 'diamond', x: 468, y: 170, w: 144, h: 92 },
        { id: 'auth_4', label: 'Issue JWT Session', shape: 'rect', x: 696, y: 96, w: 160, h: 58 },
        { id: 'auth_5', label: 'Show Error Message', shape: 'rect', x: 696, y: 264, w: 160, h: 58 },
        { id: 'auth_6', label: 'Dashboard', shape: 'circle', x: 936, y: 77, w: 96, h: 96 },
      ],
      edges: [
        { id: 'auth_e1', from: 'auth_1', to: 'auth_2' },
        { id: 'auth_e2', from: 'auth_2', to: 'auth_3' },
        { id: 'auth_e3', from: 'auth_3', to: 'auth_4', label: 'Yes' },
        { id: 'auth_e4', from: 'auth_3', to: 'auth_5', label: 'No' },
        { id: 'auth_e5', from: 'auth_4', to: 'auth_6' },
      ],
    },
  },
  rag: {
    title: 'Simple RAG Pipeline',
    graph: {
      nodes: [
        { id: 'rag_1', label: 'User Query', shape: 'circle', x: 48, y: 168, w: 96, h: 96 },
        { id: 'rag_2', label: 'Embed Query', shape: 'rect', x: 216, y: 187, w: 148, h: 58 },
        { id: 'rag_3', label: 'Vector DB Search', shape: 'rect', x: 432, y: 187, w: 156, h: 58 },
        { id: 'rag_4', label: 'Rerank Chunks', shape: 'diamond', x: 648, y: 170, w: 148, h: 92 },
        { id: 'rag_5', label: 'Prompt + Context', shape: 'rect', x: 864, y: 187, w: 156, h: 58 },
        { id: 'rag_6', label: 'Answer', shape: 'circle', x: 1080, y: 168, w: 96, h: 96 },
      ],
      edges: [
        { id: 'rag_e1', from: 'rag_1', to: 'rag_2' },
        { id: 'rag_e2', from: 'rag_2', to: 'rag_3' },
        { id: 'rag_e3', from: 'rag_3', to: 'rag_4', label: 'Top K' },
        { id: 'rag_e4', from: 'rag_4', to: 'rag_5', label: 'Relevant' },
        { id: 'rag_e5', from: 'rag_5', to: 'rag_6' },
      ],
    },
  },
  ecommerce: {
    title: 'E-commerce Order Process',
    graph: {
      nodes: [
        { id: 'ec_1', label: 'Cart Ready', shape: 'circle', x: 48, y: 192, w: 96, h: 96 },
        { id: 'ec_2', label: 'Checkout Form', shape: 'rect', x: 216, y: 211, w: 152, h: 58 },
        { id: 'ec_3', label: 'Payment OK?', shape: 'diamond', x: 432, y: 194, w: 148, h: 92 },
        { id: 'ec_4', label: 'Retry Payment', shape: 'rect', x: 432, y: 360, w: 148, h: 58 },
        { id: 'ec_5', label: 'Reserve Inventory', shape: 'rect', x: 648, y: 144, w: 160, h: 58 },
        { id: 'ec_6', label: 'Send Receipt', shape: 'rect', x: 648, y: 264, w: 160, h: 58 },
        { id: 'ec_7', label: 'Shipped', shape: 'circle', x: 888, y: 125, w: 96, h: 96 },
      ],
      edges: [
        { id: 'ec_e1', from: 'ec_1', to: 'ec_2' },
        { id: 'ec_e2', from: 'ec_2', to: 'ec_3' },
        { id: 'ec_e3', from: 'ec_3', to: 'ec_4', label: 'Failed' },
        { id: 'ec_e4', from: 'ec_3', to: 'ec_5', label: 'Paid' },
        { id: 'ec_e5', from: 'ec_3', to: 'ec_6', label: 'Notify' },
        { id: 'ec_e6', from: 'ec_5', to: 'ec_7' },
      ],
    },
  },
  chatbot: {
    title: 'AI Chatbot Workflow',
    graph: {
      nodes: [
        { id: 'cb_1', label: 'Message In', shape: 'circle', x: 48, y: 192, w: 96, h: 96 },
        { id: 'cb_2', label: 'Intent Router', shape: 'diamond', x: 216, y: 194, w: 148, h: 92 },
        { id: 'cb_3', label: 'Call Tool / API', shape: 'rect', x: 444, y: 96, w: 156, h: 58 },
        { id: 'cb_4', label: 'Search Knowledge', shape: 'rect', x: 444, y: 211, w: 156, h: 58 },
        { id: 'cb_5', label: 'Direct Reply', shape: 'rect', x: 444, y: 326, w: 156, h: 58 },
        { id: 'cb_6', label: 'Format Response', shape: 'rect', x: 672, y: 211, w: 156, h: 58 },
        { id: 'cb_7', label: 'Stream Out', shape: 'circle', x: 900, y: 192, w: 96, h: 96 },
      ],
      edges: [
        { id: 'cb_e1', from: 'cb_1', to: 'cb_2' },
        { id: 'cb_e2', from: 'cb_2', to: 'cb_3', label: 'Action' },
        { id: 'cb_e3', from: 'cb_2', to: 'cb_4', label: 'Question' },
        { id: 'cb_e4', from: 'cb_2', to: 'cb_5', label: 'Chitchat' },
        { id: 'cb_e5', from: 'cb_3', to: 'cb_6' },
        { id: 'cb_e6', from: 'cb_4', to: 'cb_6' },
        { id: 'cb_e7', from: 'cb_5', to: 'cb_6' },
        { id: 'cb_e8', from: 'cb_6', to: 'cb_7' },
      ],
    },
  },
};

function loadInitialState(): GraphState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const result = validateGraphData(parsed);
      if (result.valid && result.graph && result.graph.nodes.length > 0) {
        return { graph: result.graph, past: [], future: [] };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { graph: cloneGraph(SAMPLE_DIAGRAMS.login.graph), past: [], future: [] };
}

export function useGraphStore() {
  const [state, dispatch] = useReducer(graphReducer, undefined, loadInitialState);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.graph));
      } catch {
        // Ignore quota errors
      }
    }, 150);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [state.graph]);

  return { state, dispatch };
}
