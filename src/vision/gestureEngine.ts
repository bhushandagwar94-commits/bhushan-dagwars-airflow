import type { TrackedHand } from './handTracker';

export type GestureName =
  | 'IDLE'
  | 'POINT'
  | 'PINCH'
  | 'PINCH_CREATE'
  | 'PINCH_DRAG'
  | 'PINCH_CONNECT'
  | 'OPEN_PALM'
  | 'CLOSED_FIST'
  | 'RELEASE';

export type EditorMode = 'MOVE' | 'CONNECT';

export interface GestureOutput {
  gesture: GestureName;
  label: string;
  progress: number; // 0..1 for dwell/countdown rings
  cursorVisible: boolean;
  isPinching: boolean;
  event:
    | { type: 'NONE' }
    | { type: 'CREATE_NODE' }
    | { type: 'DRAG_START'; nodeId: string }
    | { type: 'DRAG_MOVE'; nodeId: string }
    | { type: 'DRAG_END'; nodeId: string }
    | { type: 'CONNECT_START'; fromId: string }
    | { type: 'CONNECT_MOVE'; fromId: string }
    | { type: 'CONNECT_END'; fromId: string; targetId: string | null }
    | { type: 'CANCEL' }
    | { type: 'UNDO' };
}

/**
 * Deterministic finite state machine for hand gesture -> diagram operations.
 * Uses hysteresis for pinch/release and release-gating for one-shot actions
 * (Create Node, Undo) so continuous holds never trigger duplicate actions.
 */
export class GestureEngine {
  private state: GestureName = 'IDLE';
  private pinchActive = false;
  private pinchConsumed = false; // prevents repeated create-node during one pinch
  private fistConsumed = false; // prevents repeated undo while fist stays closed
  private stateSince = 0;
  private activeNodeId: string | null = null;
  private dwellMs = 400;
  private readonly undoHoldMs = 700;

  setDwellDuration(ms: number): void {
    this.dwellMs = Math.max(200, Math.min(1200, ms));
  }

  reset(): void {
    this.state = 'IDLE';
    this.pinchActive = false;
    this.pinchConsumed = false;
    this.fistConsumed = false;
    this.stateSince = 0;
    this.activeNodeId = null;
  }

  private transition(next: GestureName, now: number): void {
    if (this.state !== next) {
      this.state = next;
      this.stateSince = now;
    }
  }

  update(
    hand: TrackedHand | null,
    now: number,
    mode: EditorMode,
    hoveredNodeId: string | null
  ): GestureOutput {
    if (!hand) {
      const wasActive =
        this.state === 'PINCH_DRAG' ||
        this.state === 'PINCH_CONNECT' ||
        this.state === 'PINCH_CREATE';
      this.reset();
      return {
        gesture: 'IDLE',
        label: 'NO HAND',
        progress: 0,
        cursorVisible: false,
        isPinching: false,
        event: wasActive ? { type: 'CANCEL' } : { type: 'NONE' },
      };
    }

    // Hysteresis pinch latching
    if (!this.pinchActive && hand.pinchEnter) {
      this.pinchActive = true;
      this.pinchConsumed = false;
    } else if (this.pinchActive && hand.pinchExit) {
      this.pinchActive = false;
    }

    // Reset fist latch once hand opens
    if (!hand.isFist) {
      this.fistConsumed = false;
    }

    // 1. OPEN PALM cancels everything immediately
    if (hand.isOpenPalm) {
      const hadActive =
        this.state === 'PINCH_DRAG' ||
        this.state === 'PINCH_CONNECT' ||
        this.state === 'PINCH_CREATE' ||
        this.state === 'CLOSED_FIST';
      this.pinchActive = false;
      this.pinchConsumed = false;
      this.activeNodeId = null;
      this.transition('OPEN_PALM', now);
      return {
        gesture: 'OPEN_PALM',
        label: 'OPEN PALM',
        progress: 0,
        cursorVisible: false,
        isPinching: false,
        event: hadActive ? { type: 'CANCEL' } : { type: 'NONE' },
      };
    }

    // 2. Active drag or connect release detection
    if (!this.pinchActive && this.state === 'PINCH_DRAG' && this.activeNodeId) {
      const id = this.activeNodeId;
      this.activeNodeId = null;
      this.transition('RELEASE', now);
      return {
        gesture: 'RELEASE',
        label: 'RELEASED',
        progress: 0,
        cursorVisible: true,
        isPinching: false,
        event: { type: 'DRAG_END', nodeId: id },
      };
    }

    if (!this.pinchActive && this.state === 'PINCH_CONNECT' && this.activeNodeId) {
      const fromId = this.activeNodeId;
      this.activeNodeId = null;
      this.transition('RELEASE', now);
      return {
        gesture: 'RELEASE',
        label: 'CONNECTED',
        progress: 0,
        cursorVisible: true,
        isPinching: false,
        event: { type: 'CONNECT_END', fromId, targetId: hoveredNodeId },
      };
    }

    if (!this.pinchActive && (this.state === 'PINCH_CREATE' || this.state === 'PINCH')) {
      this.pinchConsumed = false;
      this.transition('IDLE', now);
    }

    // 3. Continuing active drag or connect
    if (this.pinchActive && this.state === 'PINCH_DRAG' && this.activeNodeId) {
      return {
        gesture: 'PINCH_DRAG',
        label: 'DRAGGING',
        progress: 1,
        cursorVisible: true,
        isPinching: true,
        event: { type: 'DRAG_MOVE', nodeId: this.activeNodeId },
      };
    }

    if (this.pinchActive && this.state === 'PINCH_CONNECT' && this.activeNodeId) {
      return {
        gesture: 'PINCH_CONNECT',
        label: 'CONNECTING',
        progress: 1,
        cursorVisible: true,
        isPinching: true,
        event: { type: 'CONNECT_MOVE', fromId: this.activeNodeId },
      };
    }

    // 4. Starting or holding a PINCH
    if (this.pinchActive) {
      if (hoveredNodeId && this.state !== 'PINCH_CREATE') {
        this.activeNodeId = hoveredNodeId;
        if (mode === 'CONNECT') {
          this.transition('PINCH_CONNECT', now);
          return {
            gesture: 'PINCH_CONNECT',
            label: 'CONNECTING',
            progress: 1,
            cursorVisible: true,
            isPinching: true,
            event: { type: 'CONNECT_START', fromId: hoveredNodeId },
          };
        } else {
          this.transition('PINCH_DRAG', now);
          return {
            gesture: 'PINCH_DRAG',
            label: 'DRAGGING',
            progress: 1,
            cursorVisible: true,
            isPinching: true,
            event: { type: 'DRAG_START', nodeId: hoveredNodeId },
          };
        }
      }

      // Empty canvas pinch -> dwell to create node
      if (this.state !== 'PINCH_CREATE') {
        this.transition('PINCH_CREATE', now);
      }

      if (this.pinchConsumed) {
        return {
          gesture: 'PINCH',
          label: 'PINCH HOLD',
          progress: 1,
          cursorVisible: true,
          isPinching: true,
          event: { type: 'NONE' },
        };
      }

      const elapsed = now - this.stateSince;
      const progress = Math.min(1, elapsed / this.dwellMs);
      if (elapsed >= this.dwellMs) {
        this.pinchConsumed = true;
        return {
          gesture: 'PINCH_CREATE',
          label: 'CREATE NODE',
          progress: 1,
          cursorVisible: true,
          isPinching: true,
          event: { type: 'CREATE_NODE' },
        };
      }

      return {
        gesture: 'PINCH_CREATE',
        label: 'HOLD TO ADD',
        progress,
        cursorVisible: true,
        isPinching: true,
        event: { type: 'NONE' },
      };
    }

    // 5. CLOSED FIST -> 700ms countdown for one Undo
    if (hand.isFist) {
      if (this.state !== 'CLOSED_FIST') {
        this.transition('CLOSED_FIST', now);
      }
      if (this.fistConsumed) {
        return {
          gesture: 'CLOSED_FIST',
          label: 'FIST (RELEASE)',
          progress: 1,
          cursorVisible: false,
          isPinching: false,
          event: { type: 'NONE' },
        };
      }
      const elapsed = now - this.stateSince;
      const progress = Math.min(1, elapsed / this.undoHoldMs);
      if (elapsed >= this.undoHoldMs) {
        this.fistConsumed = true;
        return {
          gesture: 'CLOSED_FIST',
          label: 'UNDO!',
          progress: 1,
          cursorVisible: false,
          isPinching: false,
          event: { type: 'UNDO' },
        };
      }
      return {
        gesture: 'CLOSED_FIST',
        label: 'UNDO HOLD',
        progress,
        cursorVisible: false,
        isPinching: false,
        event: { type: 'NONE' },
      };
    }

    // 6. POINT cursor
    if (hand.isPoint) {
      this.transition('POINT', now);
      return {
        gesture: 'POINT',
        label: 'POINT',
        progress: 0,
        cursorVisible: true,
        isPinching: false,
        event: { type: 'NONE' },
      };
    }

    this.transition('IDLE', now);
    return {
      gesture: 'IDLE',
      label: 'READY',
      progress: 0,
      cursorVisible: false,
      isPinching: false,
      event: { type: 'NONE' },
    };
  }
}
