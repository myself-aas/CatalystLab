import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TaskStatusGlyph, TASK_STATUS_TEXT } from '../../components/ui/chatcn/task';
import { StepTimer } from '../../components/ui/chatcn/step-timer';
import type { RunDetail } from '../../agents/apiTypes';
import { NODE_PORTS, type AgentNode } from '../../agents/manifest';
import {
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  CANVAS_SNAP,
  canvasContentBounds,
  canvasEdgePath,
  layoutCanvasNodes,
  nextEdgeId,
  runNodeStates,
  snapCanvasValue,
  type PlacedCanvasNode,
} from './studioCanvasModel';
import { KIND_LABELS } from './OutlineEditor';
import { mindMapBranches } from './studioProjections';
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

  const [showGroups, setShowGroups] = useState(false);
  // Visual grouping surface (Plan 02 Task 7): one outline per mind-map
  // branch. These outlines are view-only and never written into the
  // manifest. (Item 174 selection groups are separate, data-backed
  // node.groupId memberships targeted by the selection toolbar.)
  const groups = useMemo(() => {
    if (!showGroups) return [];
    return mindMapBranches(manifest).branches.flatMap((branch) => {
      const entries = branch.nodeIds
        .map((id) => placedById.get(id))
        .filter((entry): entry is PlacedCanvasNode => entry !== undefined);
      if (entries.length === 0) return [];
      const pad = 12;
      const left = Math.min(...entries.map((entry) => entry.x)) - pad;
      const top = Math.min(...entries.map((entry) => entry.y)) - pad;
      const right = Math.max(...entries.map((entry) => entry.x + CANVAS_NODE_WIDTH)) + pad;
      const bottom = Math.max(...entries.map((entry) => entry.y + CANVAS_NODE_HEIGHT)) + pad;
      return [{ id: branch.id, title: branch.title, left, top, width: right - left, height: bottom - top }];
    });
  }, [manifest, placedById, showGroups]);

  const [view, setView] = useState<ViewTransform>({ x: 0, y: 0, k: 1 });
  const [snapOn, setSnapOn] = useState(true);
  const [dragPreview, setDragPreview] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [connectFrom, setConnectFrom] = useState<{ nodeId: string; port: string } | null>(null);
  const [connectHoverId, setConnectHoverId] = useState<string | null>(null);
  const [connectDrag, setConnectDrag] = useState<{ fromId: string; x: number; y: number } | null>(null);
  const connectDragRef = useRef<{ fromId: string; port: string; moved: boolean; hoverId: string | null } | null>(null);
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

  // Escape cancels a keyboard-mode connection (drag cancellation is handled
  // by the drag listeners themselves).
  useEffect(() => {
    if (!connectFrom) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setConnectFrom(null);
      setNotice('Connection cancelled.');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connectFrom]);

  const tabStopId = (focusId && placedById.has(focusId) ? focusId : placed[0]?.node.id) as string | undefined;

  const fit = useCallback(() => {
    const el = viewportRef.current;
    if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return;
    const k = Math.max(0.75, Math.min(1, el.clientWidth / bounds.width, el.clientHeight / bounds.height));
    // When the clamped zoom still overflows the viewport, align to the start
    // edge instead of centering: leading steps stay fully visible at target
    // size and trailing steps are one pan away, rather than half-clipped.
    const scaledWidth = bounds.width * k;
    const scaledHeight = bounds.height * k;
    setView({
      k,
      x: scaledWidth <= el.clientWidth ? (el.clientWidth - scaledWidth) / 2 : 0,
      y: scaledHeight <= el.clientHeight ? (el.clientHeight - scaledHeight) / 2 : 0,
    });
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
    if ((event.target as HTMLElement).closest('[data-canvas-port]')) return;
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

  function completeConnect(fromId: string, port: string, targetId: string) {
    const from = placedById.get(fromId)?.node;
    const target = placedById.get(targetId)?.node;
    setConnectFrom(null);
    setConnectHoverId(null);
    if (!from || !target) return;
    if (fromId === targetId) {
      setNotice(`Cannot connect “${from.label}” to itself.`);
      return;
    }
    if (target.kind === 'trigger') {
      setNotice(`Cannot connect into the trigger step “${target.label}”.`);
      return;
    }
    if (!NODE_PORTS[from.kind].includes(port)) {
      setNotice(`“${from.label}” has no “${port}” port.`);
      return;
    }
    draft.dispatch({
      type: 'connect',
      edge: { id: nextEdgeId(manifest, fromId), from: fromId, fromPort: port, to: targetId },
    });
    setNotice(`Connected “${from.label}” (${port}) to “${target.label}”.`);
  }

  function toggleConnectFrom(nodeId: string, port: string) {
    const node = placedById.get(nodeId)?.node;
    if (!node) return;
    draft.select(nodeId);
    if (connectFrom?.nodeId === nodeId && connectFrom.port === port) {
      setConnectFrom(null);
      setNotice('Connection cancelled.');
      return;
    }
    setConnectFrom({ nodeId, port });
    setNotice(`Choose a target step for the ${port} port of “${node.label}”. Press Escape to cancel.`);
  }

  function handleNodeClick(node: AgentNode, event?: React.MouseEvent) {
    if (connectFrom) {
      completeConnect(connectFrom.nodeId, connectFrom.port, node.id);
      draft.select(node.id);
      return;
    }
    // Shift-click builds a multi-selection for selection-aware commands.
    if (event?.shiftKey) {
      draft.toggleSelected(node.id);
      return;
    }
    draft.select(node.id);
  }

  function toCanvasCoords(clientX: number, clientY: number): { x: number; y: number } {
    const el = viewportRef.current;
    if (!el) return { x: clientX, y: clientY };
    const rect = el.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.x) / view.k,
      y: (clientY - rect.top - view.y) / view.k,
    };
  }

  function startPortDrag(event: React.PointerEvent<HTMLButtonElement>, fromId: string, port: string) {
    if (event.button !== 0) return;
    event.stopPropagation();
    draft.select(fromId);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    connectDragRef.current = { fromId, port, moved: false, hoverId: null };
    const from = placedById.get(fromId);
    if (from) {
      const pos = positionOf(from);
      setConnectDrag({ fromId, x: pos.x + CANVAS_NODE_WIDTH, y: pos.y + CANVAS_NODE_HEIGHT / 2 });
    }
    const remove = listenDuringDrag(
      (moveEvent) => {
        const current = connectDragRef.current;
        if (!current) return;
        if (Math.abs(moveEvent.clientX - startClientX) > 3 || Math.abs(moveEvent.clientY - startClientY) > 3) {
          current.moved = true;
        }
        const canvasPos = toCanvasCoords(moveEvent.clientX, moveEvent.clientY);
        setConnectDrag({ fromId: current.fromId, x: canvasPos.x, y: canvasPos.y });
      },
      () => {
        const current = connectDragRef.current;
        remove();
        cleanupRef.current = null;
        connectDragRef.current = null;
        setConnectDrag(null);
        setConnectHoverId(null);
        if (current?.moved) {
          if (current.hoverId) completeConnect(current.fromId, current.port, current.hoverId);
          else setNotice('Connection cancelled — drop on a step to connect it.');
        }
      },
      () => {
        remove();
        cleanupRef.current = null;
        connectDragRef.current = null;
        setConnectDrag(null);
        setConnectHoverId(null);
        setNotice('Connection cancelled.');
      },
    );
  }

  function recenterMinimap(clientX: number, clientY: number, currentTarget: HTMLElement) {
    const el = viewportRef.current;
    const rect = currentTarget.getBoundingClientRect();
    if (!el || rect.width <= 0 || el.clientWidth <= 0) return;
    const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
    const pointX = clamp01((clientX - rect.left) / rect.width) * bounds.width;
    const pointY = clamp01((clientY - rect.top) / rect.height) * bounds.height;
    setView((current) => ({
      k: current.k,
      x: el.clientWidth / 2 - pointX * current.k,
      y: el.clientHeight / 2 - pointY * current.k,
    }));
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
      // Selection-aware: moving one member of a multi-selection moves all.
      if (draft.selectedIds.length > 1 && draft.selectedIds.includes(id)) {
        const positions: Record<string, { x: number; y: number }> = {};
        for (const selectedId of draft.selectedIds) {
          const placedEntry = placedById.get(selectedId);
          if (placedEntry) positions[selectedId] = { x: placedEntry.x + dx, y: placedEntry.y + dy };
        }
        if (Object.keys(positions).length > 1) {
          draft.dispatch({ type: 'moveNodes', positions });
          setNotice(`Moved ${Object.keys(positions).length} selected steps.`);
          return;
        }
      }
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
        <button
          type="button"
          aria-pressed={showGroups}
          onClick={() => setShowGroups((current) => !current)}
        >
          Groups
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
            {connectDrag && placedById.get(connectDrag.fromId) && (() => {
              const from = placedById.get(connectDrag.fromId);
              if (!from) return null;
              const pos = positionOf(from);
              return (
                <path
                  d={`M ${pos.x + CANVAS_NODE_WIDTH} ${pos.y + CANVAS_NODE_HEIGHT / 2} L ${connectDrag.x} ${connectDrag.y}`}
                  className="studio-canvas-edge-preview"
                  fill="none"
                />
              );
            })()}
          </svg>
          {groups.map((group) => (
            <div
              key={group.id}
              className="studio-canvas-group"
              style={{ left: group.left, top: group.top, width: group.width, height: group.height }}
              aria-hidden="true"
            >
              <span className="studio-canvas-group-label">{group.title}</span>
            </div>
          ))}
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
            const selected = draft.selectedIds.includes(node.id);
            const pos = positionOf(entry);
            return (
              <div
                key={node.id}
                data-canvas-node-id={node.id}
                className={`studio-canvas-node${connectHoverId === node.id ? ' is-connect-target' : ''}`}
                style={{ left: pos.x, top: pos.y, width: CANVAS_NODE_WIDTH, height: CANVAS_NODE_HEIGHT }}
                onPointerDown={(event) => startNodeDrag(event, entry)}
                onPointerOver={() => {
                  if (connectDragRef.current) {
                    connectDragRef.current.hoverId = node.id;
                    setConnectHoverId(node.id);
                  }
                }}
                onPointerLeave={() => {
                  if (connectDragRef.current?.hoverId === node.id) {
                    connectDragRef.current.hoverId = null;
                    setConnectHoverId(null);
                  }
                }}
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
                  onClick={(event) => handleNodeClick(node, event)}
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
                <span className="studio-canvas-input-port" aria-hidden="true" />
                {NODE_PORTS[node.kind].map((port, index, ports) => (
                  <button
                    key={port}
                    type="button"
                    data-canvas-port={`${node.id}:${port}`}
                    className="studio-canvas-port"
                    style={{ top: `calc(50% + ${(index - (ports.length - 1) / 2) * 48}px)`, transform: `translateY(-50%) scale(${1 / view.k})` }}
                    aria-label={`Connect from ${node.label} ${port} port`}
                    aria-pressed={connectFrom?.nodeId === node.id && connectFrom.port === port}
                    onPointerDown={(event) => startPortDrag(event, node.id, port)}
                    onClick={() => toggleConnectFrom(node.id, port)}
                  >
                    <span className="studio-canvas-port-dot" aria-hidden="true" />
                    {ports.length > 1 && (
                      <span className="studio-canvas-port-label" aria-hidden="true">{port}</span>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          className="studio-canvas-minimap"
          aria-label="Recenter canvas from minimap"
          onPointerDown={(event) => recenterMinimap(event.clientX, event.clientY, event.currentTarget)}
          onClick={(event) => recenterMinimap(event.clientX, event.clientY, event.currentTarget)}
        >
          <svg
            viewBox={`0 0 ${bounds.width} ${bounds.height}`}
            className="studio-canvas-minimap-svg"
            aria-hidden="true"
            focusable="false"
          >
            {placed.map((entry) => (
              <rect
                key={entry.node.id}
                data-minimap-node={entry.node.id}
                x={entry.x}
                y={entry.y}
                width={CANVAS_NODE_WIDTH}
                height={CANVAS_NODE_HEIGHT}
                rx={12}
              />
            ))}
          </svg>
        </button>
      </div>
      <p className="studio-canvas-status" role="status">{notice}</p>
    </div>
  );
}
