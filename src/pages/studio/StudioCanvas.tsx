import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TaskStatusGlyph, TASK_STATUS_TEXT } from '../../components/ui/chatcn/task';
import { StepTimer } from '../../components/ui/chatcn/step-timer';
import type { RunDetail } from '../../agents/apiTypes';
import type { AgentNode } from '../../agents/manifest';
import {
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  CANVAS_SNAP,
  canvasContentBounds,
  canvasEdgePath,
  layoutCanvasNodes,
  runNodeStates,
  snapCanvasValue,
  type PlacedCanvasNode,
} from './studioCanvasModel';
import { KIND_LABELS } from './OutlineEditor';
import type { AgentDraft } from './useAgentDraft';

interface ViewTransform { x: number; y: number; k: number }

interface NodeDrag {
  nodeId: string;
  label: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
}

function detailFor(manifest: AgentDraft['manifest'], node: AgentNode): string {
  if (node.kind === 'tool') return node.config.toolId;
  if (node.kind === 'llm') return `${manifest.model.provider} · ${manifest.model.modelId}`;
  return KIND_LABELS[node.kind];
}

interface StudioCanvasProps {
  draft: AgentDraft;
  run: RunDetail | null;
}

/**
 * Editable studio canvas (Plan 02 Tasks 4–5): pan/zoom viewport, node
 * dragging with optional 8 px snap (one `moveNode` op on drop, Escape
 * cancels), and keyboard movement (`Alt`+arrows) as the non-drag path.
 * Every edit dispatches through the draft, so undo/redo and autosave behave
 * exactly as they do from the outline.
 */
export function StudioCanvas({ draft, run }: StudioCanvasProps) {
  const { manifest } = draft;
  const placed = useMemo(() => layoutCanvasNodes(manifest), [manifest]);
  const states = useMemo(() => runNodeStates(manifest, run), [manifest, run]);
  const bounds = useMemo(() => canvasContentBounds(placed), [placed]);
  const placedById = useMemo(() => new Map(placed.map((entry) => [entry.node.id, entry])), [placed]);

  const [view, setView] = useState<ViewTransform>({ x: 0, y: 0, k: 1 });
  const [snapOn, setSnapOn] = useState(true);
  const [dragPreview, setDragPreview] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [focusId, setFocusId] = useState<string | undefined>(
    () => manifest.workflow.nodes.find((node) => states.get(node.id)?.status === 'in-progress')?.id
      ?? manifest.workflow.nodes[0]?.id,
  );
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const dragRef = useRef<NodeDrag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { cleanupRef.current?.(); }, []);

  useEffect(() => {
    if (draft.selectedId) setFocusId(draft.selectedId);
  }, [draft.selectedId]);

  const tabStopId = (focusId && placedById.has(focusId) ? focusId : placed[0]?.node.id) as string | undefined;

  const fit = useCallback(() => {
    const el = viewportRef.current;
    if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return;
    const k = Math.min(1, el.clientWidth / bounds.width, el.clientHeight / bounds.height);
    setView({ k, x: (el.clientWidth - bounds.width * k) / 2, y: (el.clientHeight - bounds.height * k) / 2 });
  }, [bounds]);

  const fittedCount = useRef(-1);
  useEffect(() => {
    if (fittedCount.current !== placed.length) {
      fittedCount.current = placed.length;
      fit();
    }
  }, [placed.length, fit]);

  const zoomTo = useCallback((nextK: number) => {
    const k = Math.max(0.4, Math.min(2, nextK));
    const el = viewportRef.current;
    if (!el || el.clientWidth <= 0) {
      setView((current) => ({ ...current, k }));
      return;
    }
    const ox = el.clientWidth / 2;
    const oy = el.clientHeight / 2;
    setView((current) => ({
      k,
      x: ox - ((ox - current.x) / current.k) * k,
      y: oy - ((oy - current.y) / current.k) * k,
    }));
  }, []);

  // Ctrl or Cmd plus wheel zooms (trackpad pinch arrives this way). A plain wheel scrolls the page.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      setView((current) => {
        const k = Math.max(0.4, Math.min(2, current.k * Math.exp(-event.deltaY * 0.01)));
        const ox = event.clientX - rect.left;
        const oy = event.clientY - rect.top;
        return { k, x: ox - ((ox - current.x) / current.k) * k, y: oy - ((oy - current.y) / current.k) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const positionOf = useCallback((entry: PlacedCanvasNode) => (
    dragPreview?.nodeId === entry.node.id
      ? { x: dragPreview.x, y: dragPreview.y }
      : { x: entry.x, y: entry.y }
  ), [dragPreview]);

  function listenDuringDrag(onMove: (event: PointerEvent) => void, onUp: () => void, onEscape: () => void) {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onEscape();
    };
    const remove = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKeyDown);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKeyDown);
    cleanupRef.current = remove;
    return remove;
  }

  function startNodeDrag(event: React.PointerEvent<HTMLDivElement>, entry: PlacedCanvasNode) {
    if (event.button !== 0) return;
    draft.select(entry.node.id);
    const k = view.k;
    const snap = snapOn;
    dragRef.current = {
      nodeId: entry.node.id,
      label: entry.node.label,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: entry.x,
      startY: entry.y,
      currentX: entry.x,
      currentY: entry.y,
      moved: false,
    };
    const remove = listenDuringDrag(
      (moveEvent) => {
        const current = dragRef.current;
        if (!current) return;
        if (Math.abs(moveEvent.clientX - current.startClientX) > 2 || Math.abs(moveEvent.clientY - current.startClientY) > 2) {
          current.moved = true;
        }
        const rawX = current.startX + (moveEvent.clientX - current.startClientX) / k;
        const rawY = current.startY + (moveEvent.clientY - current.startClientY) / k;
        current.currentX = snap ? snapCanvasValue(rawX, CANVAS_SNAP) : rawX;
        current.currentY = snap ? snapCanvasValue(rawY, CANVAS_SNAP) : rawY;
        setDragPreview({ nodeId: current.nodeId, x: current.currentX, y: current.currentY });
      },
      () => {
        const current = dragRef.current;
        remove();
        cleanupRef.current = null;
        dragRef.current = null;
        setDragPreview(null);
        if (current?.moved) {
          const position = { x: current.currentX, y: current.currentY };
          draft.dispatch({ type: 'moveNode', nodeId: current.nodeId, position });
          setNotice(`Moved “${current.label}” to ${position.x}, ${position.y}.`);
        }
      },
      () => {
        remove();
        cleanupRef.current = null;
        dragRef.current = null;
        setDragPreview(null);
        setNotice('Move cancelled.');
      },
    );
  }

  function focusNode(id: string) {
    setFocusId(id);
    nodeRefs.current.get(id)?.focus({ preventScroll: true });
  }

  function neighborId(entry: PlacedCanvasNode, key: string): string | undefined {
    const id = entry.node.id;
    const byManhattan = (candidates: PlacedCanvasNode[]) => candidates.sort(
      (a, b) => (Math.abs(a.x - entry.x) + Math.abs(a.y - entry.y) * 2)
        - (Math.abs(b.x - entry.x) + Math.abs(b.y - entry.y) * 2),
    )[0]?.node.id;
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const forward = key === 'ArrowRight';
      const linked = manifest.workflow.edges
        .filter((edge) => (forward ? edge.from === id : edge.to === id))
        .map((edge) => placedById.get(forward ? edge.to : edge.from))
        .filter((item): item is PlacedCanvasNode => item !== undefined);
      if (linked.length > 0) return byManhattan(linked);
      return byManhattan(placed.filter((item) => (forward ? item.x > entry.x : item.x < entry.x)));
    }
    const down = key === 'ArrowDown';
    const column = placed
      .filter((item) => Math.abs(item.x - entry.x) < CANVAS_NODE_WIDTH / 2 && (down ? item.y > entry.y : item.y < entry.y))
      .sort((a, b) => (down ? a.y - b.y : b.y - a.y));
    return column[0]?.node.id;
  }

  function handleNodeKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, entry: PlacedCanvasNode) {
    const id = entry.node.id;
    if (event.altKey && event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 1 : CANVAS_SNAP;
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
      const next = { x: entry.x + dx, y: entry.y + dy };
      draft.dispatch({ type: 'moveNode', nodeId: id, position: next });
      setNotice(`Moved “${entry.node.label}” to ${next.x}, ${next.y}.`);
      return;
    }
    let nextId: string | undefined;
    if (event.key.startsWith('Arrow')) nextId = neighborId(entry, event.key);
    else if (event.key === 'Home') nextId = placed[0]?.node.id;
    else if (event.key === 'End') nextId = placed[placed.length - 1]?.node.id;
    else return;
    event.preventDefault();
    if (nextId) focusNode(nextId);
  }

  function startPan(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-canvas-node-id], [data-canvas-port]')) return;
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startView = view;
    const onMove = (moveEvent: PointerEvent) => {
      setView({
        ...startView,
        x: startView.x + moveEvent.clientX - startClientX,
        y: startView.y + moveEvent.clientY - startClientY,
      });
    };
    const remove = listenDuringDrag(onMove, () => { remove(); cleanupRef.current = null; }, () => { remove(); cleanupRef.current = null; });
  }

  const edges = manifest.workflow.edges.flatMap((edge, index) => {
    const from = placedById.get(edge.from);
    const to = placedById.get(edge.to);
    if (!from || !to) return [];
    const fromPos = positionOf(from);
    const toPos = positionOf(to);
    const x1 = fromPos.x + CANVAS_NODE_WIDTH;
    const y1 = fromPos.y + CANVAS_NODE_HEIGHT / 2;
    const x2 = toPos.x;
    const y2 = toPos.y + CANVAS_NODE_HEIGHT / 2;
    return [{
      key: `${edge.id}-${index}`,
      d: canvasEdgePath(x1, y1, x2, y2),
      label: edge.fromPort === 'next' ? null : edge.fromPort,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2,
    }];
  });

  return (
    <div className="studio-canvas-shell">
      <div className="studio-canvas-toolbar">
        <button type="button" aria-label="Zoom out" onClick={() => zoomTo(view.k / 1.2)}>−</button>
        <span className="studio-canvas-zoom-value" aria-hidden="true">{Math.round(view.k * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => zoomTo(view.k * 1.2)}>+</button>
        <button type="button" aria-label="Fit to view" onClick={fit}>Fit</button>
        <button
          type="button"
          aria-pressed={snapOn}
          onClick={() => setSnapOn((current) => !current)}
        >
          Snap
        </button>
      </div>
      <div
        ref={viewportRef}
        role="group"
        aria-roledescription="studio canvas"
        aria-label="Workflow graph"
        className="studio-canvas-viewport"
        onPointerDown={startPan}
      >
        <div
          className="studio-canvas-content"
          style={{
            width: bounds.width,
            height: bounds.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          }}
        >
          <svg
            aria-hidden="true"
            width={bounds.width}
            height={bounds.height}
            className="studio-canvas-edges"
          >
            {edges.map((edge) => (
              <path key={edge.key} d={edge.d} className="studio-canvas-edge" fill="none" />
            ))}
          </svg>
          {edges.filter((edge) => edge.label).map((edge) => (
            <span
              key={`label-${edge.key}`}
              aria-hidden="true"
              className="studio-canvas-edge-label"
              style={{ left: edge.labelX, top: edge.labelY }}
            >
              {edge.label}
            </span>
          ))}
          {placed.map((entry) => {
            const node = entry.node;
            const state = states.get(node.id) ?? { status: 'pending' as const };
            const selected = draft.selectedId === node.id;
            const pos = positionOf(entry);
            return (
              <div
                key={node.id}
                data-canvas-node-id={node.id}
                className="studio-canvas-node"
                style={{ left: pos.x, top: pos.y, width: CANVAS_NODE_WIDTH, height: CANVAS_NODE_HEIGHT }}
                onPointerDown={(event) => startNodeDrag(event, entry)}
              >
                <button
                  ref={(element) => {
                    if (element) nodeRefs.current.set(node.id, element);
                    else nodeRefs.current.delete(node.id);
                  }}
                  type="button"
                  data-selected={selected ? '' : undefined}
                  aria-pressed={selected}
                  tabIndex={node.id === tabStopId ? 0 : -1}
                  className={`studio-canvas-node-button${selected ? ' is-selected' : ''}`}
                  onFocus={() => setFocusId(node.id)}
                  onClick={() => draft.select(node.id)}
                  onKeyDown={(event) => handleNodeKeyDown(event, entry)}
                >
                  <TaskStatusGlyph status={state.status} />
                  <span className="studio-canvas-node-text">
                    <span className="studio-canvas-node-label">
                      {node.label}
                      <span className="sr-only">, {TASK_STATUS_TEXT[state.status].toLowerCase()}</span>
                    </span>
                    <span className="studio-canvas-node-detail">{detailFor(manifest, node)}</span>
                  </span>
                  {state.status === 'failed' ? (
                    <span className="studio-canvas-node-failed">Failed</span>
                  ) : (state.status === 'in-progress' && state.startedAt !== undefined)
                    || (state.status === 'done' && state.durationMs !== undefined) ? (
                    <StepTimer
                      running={state.status === 'in-progress'}
                      startedAt={state.startedAt ?? 0}
                      durationMs={state.durationMs}
                      className="shrink-0"
                    />
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <p className="studio-canvas-status" role="status">{notice}</p>
    </div>
  );
}
