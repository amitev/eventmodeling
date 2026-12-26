import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Background,
  Controls,
  ControlButton,
  MiniMap,
  NodeChangeset,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useNodesInitialized,
} from '@xyflow/react';
import { pruneScenarios, ScenarioDialog, ScenariosView } from './scenarios/Scenarios.jsx';
import {
  LANES,
  LANE_HEIGHT,
  GRID,
  HOVER_ACTIVATE_DELAY_MS,
  DEFAULT_SLICE_WIDTH,
  SLICE_MIN_WIDTH,
  KINDS,
  padOf,
  snap,
  pruneCopies,
  LANE_TYPES,
  LANE_TYPE_ORDER,
  REQUIRED_LANE_TYPES,
  laneAllows,
  cellIsFull,
  snapUp,
  uniqueId,
  SLICE_MIN_X,
  stickyW,
  stickyH,
  slices,
  lanesOf,
  sliceType,
  setSliceWidth,
  minSliceWidth,
  sliceOf,
  membersOf,
  layoutSlices,
  settleStickies,
  centerStickies,
  adoptStickies,
  layered,
  cellAt,
  makeChapter,
  makeSlice,
  makeLane,
  makeEdge,
  makeEmptyBoard,
  isCopyableKind,
  canCopyToLane,
  DEFAULT_PROCESSOR_ICON,
} from './model/model.js';
import { boardText, compareIds } from './state/io.js';
import { pushBoard, pullBoard, pullRevision, watchRevision, createRevisionSync, StaleError } from './state/sync.js';
import { useConnectedAgents } from './state/agents.js';
import { useBuildQueue } from './state/buildQueue.js';
import { useModelingTasks } from './state/modelingTasks.js';
import { ModelingTaskComposer } from './dialogs/ModelingTasks.jsx';
import { AgentChatPanel } from './dialogs/AgentChatPanel.jsx';
import { clampDockWidth } from './dialogs/DockPanel.jsx';
import { ElementInfoPanel } from './dialogs/ElementInfoPanel.jsx';
import { AgentCockpit } from './dialogs/AgentCockpit.jsx';
import { SettingsDialog } from './dialogs/SettingsDialog.jsx';
import { ToolbarMenu } from './dialogs/ToolbarMenu.jsx';
import { useBoardSettings } from './state/settings.js';
import { cleanName } from './model/names.js';
import { readSketch } from './model/sketch.js';
import { highlightHtml } from '../../cli/board/html-highlights.js';
import { reconcileScreenViews, screenViewHighlights, screenViewMovieStripExclusion, screenViewUsesUrl } from '../../cli/board/screen-views.js';
import { InfoDialog } from './dialogs/InfoDialog.jsx';
import { FieldsDialog } from './dialogs/FieldsDialog.jsx';
import { HtmlDialog } from './dialogs/HtmlDialog.jsx';
import { MovieStrip } from './dialogs/MovieStrip.jsx';
import { TasksDialog } from './dialogs/TasksDialog.jsx';
import { AgentIcons, AgentTaskIcon } from './AgentIcons.jsx';
import { SearchBox } from './Search.jsx';
import { CellMenu } from './CellMenu.jsx';
import {
  hasFields,
  incompleteFieldTargets,
  inheritOnConnect,
  parentFieldConflicts,
  parentFields,
  persistInheritedFieldIds,
  propagateFields,
  removeInheritedFieldsFromElements,
  syncInheritedFieldChanges,
} from './model/fields.js';
import { HistoryContext, useHistory } from './state/history.js';
import { kindOfKey, HotkeysDialog } from './dialogs/Hotkeys.jsx';
import { BoardActions, CopySelection } from './state/BoardActions.js';
import {
  spotInCell,
  autoConnections,
  cellElements,
  cellOfElement,
  selectOnly,
  confirmCopies,
  orient,
  automationLayout,
  createEdgeDisplay,
} from './model/cells.js';
import { nodeTypes } from './nodes/index.js';
import { LOW_ZOOM_THRESHOLD, useBoardStore } from './state/flowStore.js';

function cellBounds(lane, slice) {
  return {
    x: slice.internals.positionAbsolute.x,
    y: lane.internals.positionAbsolute.y,
    width: slice.data.width,
    height: lane.data.height,
  };
}

// Draws the border of the selected Cell above everything else. It is positioned from the
// canvas transform, so it follows panning, zooming and moving the Chapter.
function CellHighlight({ cell }) {
  const host = useBoardStore((s) => s.domNode?.querySelector('.react-flow__renderer'));
  const box = useBoardStore((s) => {
    if (!cell) return null;
    const lane = s.nodeLookup.get(cell.laneId);
    const slice = s.nodeLookup.get(cell.sliceId);
    if (!lane || !slice) return null; // the lane or slice was removed
    const [tx, ty, zoom] = s.transform;
    const { x, y, width, height } = cellBounds(lane, slice);
    return [x * zoom + tx, y * zoom + ty, width * zoom, height * zoom].join(',');
  });
  if (!box || !host) return null;
  const [left, top, width, height] = box.split(',').map(Number);
  // Drawn inside the renderer, so the element toolbar (also there) can sit above it.
  return createPortal(<div className="cell-highlight" style={{ left, top, width, height }} />, host);
}

function ZoomControlButtons({ getSelectionBounds }) {
  const zoom = useBoardStore((s) => s.transform[2]);
  const { getZoom, setCenter, zoomTo } = useReactFlow();
  const percentage = Math.round(zoom * 100);
  const zoomAt = (target) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
    const bounds = getSelectionBounds();
    if (bounds) {
      setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { zoom: next });
    } else {
      zoomTo(next);
    }
  };
  const zoomIn = () => {
    const current = getZoom();
    zoomAt(current < 0.2 ? (current < 0.15 ? 0.15 : 0.2) : current * 1.2);
  };
  const zoomOut = () => {
    const current = getZoom();
    const next = current / 1.2;
    zoomAt(current <= 0.15 ? MIN_ZOOM : (current <= 0.2 || next < 0.2 - 1e-9 ? 0.15 : next));
  };

  return <>
    <ControlButton
      className="board-zoom-in"
      title={`Zoom in (${percentage}%)`}
      aria-label={`Zoom in (${percentage}%)`}
      onClick={zoomIn}
    >
      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M6 1v10M1 6h10" />
      </svg>
    </ControlButton>
    <ControlButton
      className="board-zoom-out"
      title={`Zoom out (${percentage}%)`}
      aria-label={`Zoom out (${percentage}%)`}
      onClick={zoomOut}
    >
      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M1 6h10" />
      </svg>
    </ControlButton>
  </>;
}

const FILTER_KEY = 'event-model-board-context-filter';
const SCREEN_HOVER_ZOOM_KEY = 'event-model-board-screen-hover-zoom';
const ELEMENT_INFO_KEY = 'event-model-board-element-info';
const MINIMAP_SIZE_KEY = 'event-model-board-minimap-size';
const clampMiniMap = (value) => Math.min(800, Math.max(60, Math.round(value)));
const AGENT_CHAT_KEY = 'event-model-board-agent-chat';
const DEFAULT_AGENT_CHAT = { open: false, side: 'right', width: 420 };
const NEW_CONTEXT = '__new-context__';
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2.88;

function loadAgentChat() {
  try {
    const saved = JSON.parse(localStorage.getItem(AGENT_CHAT_KEY) ?? 'null');
    if (!saved) return DEFAULT_AGENT_CHAT;
    return {
      open: saved.open === true,
      side: saved.side === 'left' ? 'left' : 'right',
      width: Number.isFinite(saved.width) ? clampDockWidth(saved.width) : DEFAULT_AGENT_CHAT.width,
    };
  } catch {
    return DEFAULT_AGENT_CHAT;
  }
}
// How far above a Chapter's box Fit view reaches, in px. The title (top -126px, 44px high) and the
// handle (top -74px) stand above the box; 100 shows the handle and the lower part of the title.
const CHAPTER_TITLE_RISE = 100;
// How long after the last change the board is pushed to the server (R10.1), in ms.
const PUSH_DELAY_MS = 1000;
const KEYBOARD_PAN_STEP = 100;

function Board() {
  const startingBoard = useMemo(() => makeEmptyBoard(), []);
  const [nodes, setNodes, onNodesChange] = useNodesState(startingBoard.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(startingBoard.edges);
  const [hoveredElementEdgeId, setHoveredElementEdgeId] = useState(null);
  const arrowsHidden = useBoardStore((s) => s.transform[2] <= LOW_ZOOM_THRESHOLD);
  const edgeHoverTimer = useRef({ edgeId: null, timer: null });
  useEffect(() => {
    if (!arrowsHidden) return;
    clearTimeout(edgeHoverTimer.current.timer);
    edgeHoverTimer.current = { edgeId: null, timer: null };
    setHoveredElementEdgeId(null);
  }, [arrowsHidden]);
  const [selectedCopyOriginalIds, setSelectedCopyOriginalIds] = useState(() => new Set());
  // Contexts are a list of their own; the first one is the Default (it cannot be deleted).
  const [globalInfo, setGlobalInfo] = useState(startingBoard.info);
  const [globalInfoOpen, setGlobalInfoOpen] = useState(false);
  const [contexts, setContexts] = useState(startingBoard.contexts);
  // The overview (R1f): a read-only, high-level view without slice borders, titles and buttons.
  const [overview, setOverview] = useState(false);
  const [screenHoverZoom, setScreenHoverZoom] = useState(() => {
    try {
      return localStorage.getItem(SCREEN_HOVER_ZOOM_KEY) === 'true';
    } catch (error) {
      console.warn('Could not load Screen hover zoom preference', error);
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SCREEN_HOVER_ZOOM_KEY, String(screenHoverZoom));
    } catch (error) {
      console.warn('Could not save Screen hover zoom preference', error);
    }
  }, [screenHoverZoom]);
  const [miniMapSize, setMiniMapSize] = useState(() => {
    try {
      const size = JSON.parse(localStorage.getItem(MINIMAP_SIZE_KEY) ?? 'null');
      if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) {
        return { width: clampMiniMap(size.width), height: clampMiniMap(size.height) };
      }
    } catch (error) {
      console.warn('Could not load minimap size', error);
    }
    return { width: 200, height: 150 };
  });
  useEffect(() => {
    try {
      localStorage.setItem(MINIMAP_SIZE_KEY, JSON.stringify(miniMapSize));
    } catch (error) {
      console.warn('Could not save minimap size', error);
    }
  }, [miniMapSize]);
  const startMiniMapResize = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const start = miniMapSize;
    const move = (e) => setMiniMapSize({
      width: clampMiniMap(start.width + startX - e.clientX),
      height: clampMiniMap(start.height + startY - e.clientY),
    });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, [miniMapSize]);
  // The Context filter (R1b.7): the id of the only Context whose Chapters show, '' for all.
  // Kept in the browser, not in the board.
  const [contextFilter, setContextFilter] = useState(() => {
    try {
      return localStorage.getItem(FILTER_KEY) ?? '';
    } catch {
      return '';
    }
  });
  // "All contexts" is hidden in the select; the first Context is the fallback.
  const filterId = contexts.some((c) => c.id === contextFilter) ? contextFilter : contexts[0]?.id ?? '';
  const openTaskCount = useMemo(() => contexts.reduce((count, context) =>
    filterId && context.id !== filterId ? count : count + (context.tasks ?? []).filter((task) => task.status === 'Open').length,
  0), [contexts, filterId]);
  const fieldSourceNames = useMemo(() => new Map(
    nodes
      .filter((node) => node.type === 'sticky')
      .map((node) => {
        const label = KINDS[node.data.kind]?.label ?? node.data.kind;
        return [node.id, node.data.name ? `${label} — ${node.data.name}` : `${label} (${node.id})`];
      })
  ), [nodes]);
  useEffect(() => () => clearTimeout(edgeHoverTimer.current.timer), []);
  // Saves the chosen id as is: contexts may still be loading from the server, so a missing one is not cleared.
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, contextFilter);
    } catch {
      // ignore unavailable storage
    }
  }, [contextFilter]);
  const { screenToFlowPosition, getNodes, getInternalNode, getEdges, getViewport, setViewport, setCenter, getZoom, fitBounds, getNodesBounds } = useReactFlow();
  // Fit view: the shown Chapters with their title and handle, which stand above a Chapter's own
  // box (R1.20), so they are not cut off.
  const fitChapters = useCallback((chapters, duration) => {
    const b = getNodesBounds(chapters);
    return fitBounds({ x: b.x, y: b.y - CHAPTER_TITLE_RISE, width: b.width, height: b.height + CHAPTER_TITLE_RISE }, { padding: 0.04, duration });
  }, [getNodesBounds, fitBounds]);
  const fitBoard = useCallback(
    (duration = 0) => {
      const shown = getNodes().filter((n) => n.type === 'chapter' && !n.hidden);
      if (!shown.length) return;
      return fitChapters(shown, duration);
    },
    [getNodes, fitChapters]
  );
  // The board opens fitted, once its Chapters are measured (R1.2).
  const nodesInitialized = useNodesInitialized();
  const viewportReady = useBoardStore((s) => s.width > 0 && s.height > 0);
  const openedFitted = useRef(false);
  const [openingFit, setOpeningFit] = useState(true);
  useEffect(() => {
    if (!nodesInitialized || !viewportReady || openedFitted.current) return;
    let active = true;
    const frame = requestAnimationFrame(() => {
      if (openedFitted.current) return;
      openedFitted.current = true;
      Promise.resolve(fitBoard(200)).then(() => {
        if (active) setOpeningFit(false);
      });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [nodesInitialized, nodes, viewportReady, fitBoard]);
  const canvasRef = useRef(null);
  const quickConnection = useRef(null);

  // `count` ids that are unused on the board and different from each other.
  const newIds = (count = 1) => {
    const used = new Set([
      ...getNodes().flatMap((n) => [n.id, ...(n.data.scenarios ?? []).map((s) => s.id)]),
      ...contexts.flatMap((c) => [c.id, ...(c.tasks ?? []).map((task) => task.id)]),
    ]);
    return Array.from({ length: count }, () => uniqueId(used));
  };

  // The active Chapter is the one last clicked or dragged, or the first one.
  const [activeId, setActiveId] = useState(null);
  const chapters = nodes.filter((n) => n.type === 'chapter');
  const chapterContexts = useMemo(() => new Map(nodes.filter((n) => n.type === 'chapter').map((chapter) => [
    chapter.id,
    contexts.some((context) => context.id === chapter.data.context) ? chapter.data.context : contexts[0].id,
  ])), [nodes, contexts]);
  // Chapters of other Contexts than the filter's are hidden with all they hold (R1b.7). A Chapter
  // with an unknown Context counts as the Default's, as its handle shows.
  const hiddenKey = filterId
    ? chapters
        .filter((c) => (contexts.some((x) => x.id === c.data.context) ? c.data.context : contexts[0].id) !== filterId)
        .map((c) => c.id)
        .join('|')
    : '';
  const hiddenChapters = useMemo(() => new Set(hiddenKey ? hiddenKey.split('|') : []), [hiddenKey]);
  const isHidden = useCallback(
    (n) => hiddenChapters.has(n.id) || hiddenChapters.has(n.parentId) ||
      (overview && n.type === 'sticky' && ['specifications', 'notes'].includes(n.data.kind)),
    [hiddenChapters, overview]
  );
  const hoveredElementEdge = edges.find((edge) => edge.id === hoveredElementEdgeId);
  const focusedArrow = useMemo(() => {
    if (arrowsHidden || !hoveredElementEdge) return null;
    const nodesById = new Map(nodes.map((node) => [node.id, node]));
    const source = nodesById.get(hoveredElementEdge.source);
    const target = nodesById.get(hoveredElementEdge.target);
    const chapterId = source?.parentId;
    if (
      source?.type !== 'sticky' ||
      target?.type !== 'sticky' ||
      !chapterId ||
      hiddenChapters.has(source.id) ||
      hiddenChapters.has(source.parentId) ||
      hiddenChapters.has(target.id) ||
      hiddenChapters.has(target.parentId)
    ) {
      return null;
    }
    const belongsToChapter = (node) => node?.type === 'sticky' && node.parentId === chapterId;
    return {
      endpointIds: new Set([source.id, target.id]),
      chapterElementIds: new Set(nodes.filter(belongsToChapter).map((node) => node.id)),
      chapterEdgeIds: new Set(edges
        .filter((edge) => belongsToChapter(nodesById.get(edge.source)) && belongsToChapter(nodesById.get(edge.target)))
        .map((edge) => edge.id)),
    };
  }, [arrowsHidden, hoveredElementEdge, nodes, edges, hiddenChapters]);
  const displayNodes = useMemo(
    () =>
      nodes.map((n) => {
        const hidden = isHidden(n);
        const dimmed = focusedArrow?.chapterElementIds.has(n.id) && !focusedArrow.endpointIds.has(n.id);
        const visibilityChanged = !!n.hidden !== hidden || (hidden && n.selected);
        if (!dimmed && !visibilityChanged) return n;
        return {
          ...n,
          ...(dimmed ? { className: [n.className, 'edge-hover-muted'].filter(Boolean).join(' ') } : {}),
          ...(visibilityChanged ? { hidden, selected: hidden ? false : n.selected } : {}),
        };
      }),
    [nodes, isHidden, focusedArrow]
  );

  // An element arrow leaves the lower point of its source and enters the upper point of its
  // target when the target is below (same height counts as below), and the other way round
  // when the target is above. Chosen on every render, so it follows moving elements. An arrow
  // to a hidden Chapter or element is hidden too.
  const projectEdges = useMemo(() => createEdgeDisplay(), []);
  const displayEdges = useMemo(
    () => arrowsHidden
      ? edges.map((edge) => edge.hidden && !edge.selected ? edge : { ...edge, hidden: true, selected: false })
      : projectEdges(nodes, edges, hiddenChapters, overview),
    [arrowsHidden, projectEdges, nodes, edges, hiddenChapters, overview]
  );
  const hoverDisplayEdges = useMemo(() => {
    if (!focusedArrow) return displayEdges;
    return displayEdges.map((edge) => {
      if (edge.id === hoveredElementEdgeId || !focusedArrow.chapterEdgeIds.has(edge.id)) {
        return edge;
      }
      return { ...edge, className: [edge.className, 'edge-hover-muted'].filter(Boolean).join(' ') };
    });
  }, [displayEdges, focusedArrow, hoveredElementEdgeId]);
  const visibleChapters = chapters.filter((c) => !hiddenChapters.has(c.id));
  const active = visibleChapters.find((c) => c.id === activeId) ?? visibleChapters[0];
  const activeChapterId = active?.id;

  // The selected Cell, if any: { chapterId, laneId, sliceId }. Selection only: it is not
  // saved, exported or recorded for undo.
  const [selectedCell, setSelectedCell] = useState(null);
  const [selectedSliceId, setSelectedSliceId] = useState(null);
  const [cellMenu, setCellMenu] = useState(null);
  const closeCellMenu = useCallback(() => setCellMenu(null), []);
  const [modelingTarget, setModelingTarget] = useState(null);
  // The docked Agent Tasks chat panel (R15.17): kept in the browser, not in the board.
  const [agentChat, setAgentChat] = useState(loadAgentChat);
  const [elementInfoEnabled, setElementInfoEnabled] = useState(() => {
    try {
      return localStorage.getItem(ELEMENT_INFO_KEY) !== 'false';
    } catch (error) {
      console.warn('Could not load Element Info preference', error);
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(ELEMENT_INFO_KEY, String(elementInfoEnabled));
    } catch (error) {
      console.warn('Could not save Element Info preference', error);
    }
  }, [elementInfoEnabled]);
  const selectedInfoNodes = displayNodes.filter((node) => node.selected);
  const selectedVisibleEdges = displayEdges.filter((edge) => edge.selected && !edge.hidden);
  const selectedInfoElement = selectedInfoNodes.length === 1 && selectedInfoNodes[0].type === 'sticky' &&
    !selectedInfoNodes[0].hidden && !selectedVisibleEdges.length
    ? selectedInfoNodes[0] : null;
  // A slice selected by its header (not a Cell): its info shows in the dock.
  const [headerSliceId, setHeaderSliceId] = useState(null);
  useEffect(() => {
    if (selectedCell || selectedInfoNodes.length) setHeaderSliceId(null);
  }, [selectedCell, selectedInfoNodes.length]);
  const headerSlice = headerSliceId
    ? displayNodes.find((node) => node.id === headerSliceId && node.type === 'slice' && !node.hidden) ?? null : null;
  const getSelectionBounds = () => {
    if (selectedInfoNodes.length || selectedVisibleEdges.length) {
      const ids = new Set(selectedInfoNodes.map((node) => node.id));
      for (const { source, target } of selectedVisibleEdges) {
        ids.add(source);
        ids.add(target);
      }
      return getNodesBounds([...ids]);
    }
    if (headerSlice) return getNodesBounds([headerSlice]);
    if (!selectedCell) return null;
    const lane = getInternalNode(selectedCell.laneId);
    const slice = getInternalNode(selectedCell.sliceId);
    return lane && slice && !lane.hidden && !slice.hidden ? cellBounds(lane, slice) : null;
  };
  const dockSource = selectedInfoElement ?? headerSlice;
  const [dismissedInfoId, setDismissedInfoId] = useState(null);
  useEffect(() => setDismissedInfoId(null), [dockSource?.id]);
  const dockInfoElement = elementInfoEnabled && dockSource?.id !== dismissedInfoId ? dockSource : null;
  // The element being edited in the Element Info dock; a pull keeps it selected.
  const dockEditingId = useRef(null);
  useEffect(() => {
    try {
      localStorage.setItem(AGENT_CHAT_KEY, JSON.stringify(agentChat));
    } catch {
      // ignore unavailable storage
    }
  }, [agentChat]);
  // Nothing hidden stays selected: its Cell, or it, could still be acted on by a hotkey.
  useEffect(() => {
    if (!hiddenChapters.size) return;
    const hidden = (n) => hiddenChapters.has(n.id) || hiddenChapters.has(n.parentId);
    setSelectedCell((c) => (c && hiddenChapters.has(c.chapterId) ? null : c));
    setSelectedSliceId((id) => (id && selectedCell && hiddenChapters.has(selectedCell.chapterId) ? null : id));
    setNodes((ns) => (ns.some((n) => n.selected && hidden(n)) ? ns.map((n) => (n.selected && hidden(n) ? { ...n, selected: false } : n)) : ns));
    const byId = new Map(getNodes().map((n) => [n.id, n]));
    const hiddenEdge = (e) => hidden(byId.get(e.source) ?? {}) || hidden(byId.get(e.target) ?? {});
    setEdges((es) => (es.some((e) => e.selected && hiddenEdge(e)) ? es.map((e) => (e.selected && hiddenEdge(e) ? { ...e, selected: false } : e)) : es));
  }, [hiddenChapters, setNodes, setEdges, getNodes]);
  // Changing the filter fits the view to the Chapters that show (R1b.7), not on the first render.
  const filterShown = useRef(filterId);
  useEffect(() => {
    if (filterShown.current === filterId) return;
    filterShown.current = filterId;
    setTimeout(() => fitBoard(300), 50);
  }, [filterId, fitBoard]);
  // The Chapter, lane or slice whose info is being edited.
  const [infoId, setInfoId] = useState(null);
  const [infoReading, setInfoReading] = useState(false); // the info panel opens in read mode
  const [businessRulesId, setBusinessRulesId] = useState(null);
  // The Context whose info is being edited (toolbar button).
  const [contextInfoId, setContextInfoId] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [buildQueueOpen, setBuildQueueOpen] = useState(false);
  const [settings, updateSettings] = useBoardSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toolbarMenu, setToolbarMenu] = useState(null);
  const closeToolbarMenu = useCallback(() => setToolbarMenu(null), []);
  const settingsButtonRef = useRef(null);
  const fieldWarningSlices = useMemo(() => {
    if (!buildQueueOpen) return new Set();
    const incomplete = incompleteFieldTargets(nodes, edges);
    const ss = slices(nodes);
    return new Set(nodes.filter((node) => incomplete.has(node.id))
      .map((node) => sliceOf(ss, node)?.id).filter(Boolean));
  }, [buildQueueOpen, nodes, edges]);
  const { agents, removeAgent } = useConnectedAgents();
  const buildQueue = useBuildQueue(agents);
  const modelingTasks = useModelingTasks();
  const activeModelingTasks = modelingTasks.tasks.filter((task) => ['queued', 'running'].includes(task.status)).length;
  const waitingModelingTasks = modelingTasks.tasks.filter((task) => ['needs-information', 'decision-required'].includes(task.status)).length;
  const activeBuilds = buildQueue.tasks.filter((task) => task.status === 'queued' || task.status === 'running').length;
  const tasksButtonRef = useRef(null);
  const buildQueueButtonRef = useRef(null);
  const headerRef = useRef(null);
  // The element whose title is to be edited (asked for by the Enter hotkey).
  const [titleEditId, setTitleEditId] = useState(null);
  // The scenario being edited: { nodeId, scenarioId } (scenarioId null for a new one).
  const [scenarioEdit, setScenarioEdit] = useState(null);
  // The element whose fields popup is open.
  const [fieldsId, setFieldsId] = useState(null);
  // The Screen whose HTML mockup is being edited.
  const [htmlId, setHtmlId] = useState(null);
  const [htmlReading, setHtmlReading] = useState(false); // the popup opens in preview mode
  // The Specifications element whose scenarios are shown in the read-only view.
  const [scenariosViewId, setScenariosViewId] = useState(null);
  // The Chapter whose movie strip is open.
  const [movieId, setMovieId] = useState(null);
  const scenarioOpen = useRef(false);
  scenarioOpen.current = !!scenarioEdit || !!infoId || !!businessRulesId || !!contextInfoId || globalInfoOpen || !!fieldsId || !!htmlId || !!scenariosViewId || !!movieId;
  // The search box (R1e): whether it is open, and a counter that refocuses it on Ctrl+F.
  const [search, setSearch] = useState({ open: false, tick: 0, copyCell: null });
  const modalOpen = useRef(false);
  modalOpen.current = scenarioOpen.current || helpOpen || !!cellMenu || !!modelingTarget || !!toolbarMenu;
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      if (modalOpen.current) return;
      e.preventDefault(); // not the browser's find
      setSearch((s) => ({ open: true, tick: s.tick + 1, copyCell: null }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.repeat || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey ||
          e.key.toLowerCase() !== 'c' || modalOpen.current) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      e.preventDefault();
      setBuildQueueOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Ctrl+H switches the high level view on and off; Esc switches it off.
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey || modalOpen.current) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        setOverview(false);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'h') return;
      e.preventDefault(); // not the browser's history
      setOverview((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (overview) {
      setSelectedCell(null);
      setSelectedSliceId(null);
    }
  }, [overview]);
  const searchItems = useMemo(() => {
    if (!search.open) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const copyLane = search.copyCell && byId.get(search.copyCell.laneId);
    const abs = (n) => [(byId.get(n.parentId)?.position.x ?? 0) + n.position.x, (byId.get(n.parentId)?.position.y ?? 0) + n.position.y];
    return nodes
      .filter((n) => search.copyCell
        ? canCopyToLane(n, copyLane, chapterContexts)
        : n.type === 'sticky' && !isHidden(n))
      .map((n) => ({
        id: n.id,
        kind: n.data.kind,
        name: (n.data.copyOf ? byId.get(n.data.copyOf)?.data.name : n.data.name)?.trim() ?? '',
        copy: !!n.data.copyOf,
        at: abs(n),
      }))
      .filter((i) => i.name)
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
  }, [nodes, search.open, search.copyCell, isHidden, chapterContexts]);
  const [notice, setNotice] = useState(null);
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  const fullscreenAvailable = !!(document.fullscreenEnabled &&
    document.documentElement.requestFullscreen && document.exitFullscreen);
  const fullscreenPopupOpen = useRef(false);
  fullscreenPopupOpen.current = modalOpen.current || tasksOpen || search.open;
  useEffect(() => {
    const keyboard = navigator.keyboard;
    const canLock = typeof keyboard?.lock === 'function' && typeof keyboard?.unlock === 'function';
    let active = true;
    let request = 0;
    let locked = false;
    const changed = async () => {
      const current = ++request;
      locked = false;
      setFullscreen(!!document.fullscreenElement);
      if (!document.fullscreenElement) {
        if (canLock) keyboard.unlock();
        return;
      }
      if (!canLock) {
        setNotice('This browser cannot keep full screen when Esc closes a popup. Use its Close or Cancel button instead.');
        return;
      }
      try {
        await keyboard.lock(['Escape']);
        if (!active || !document.fullscreenElement) keyboard.unlock();
        else if (current === request) locked = true;
      } catch (err) {
        if (active && current === request && document.fullscreenElement) {
          setNotice(`Could not capture Esc: ${err.message}. Esc may exit full screen; use Close or Cancel instead.`);
        }
      }
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' || !locked || !document.fullscreenElement) return;
      e.preventDefault();
      if (e.repeat) {
        e.stopPropagation();
        return;
      }
      if (fullscreenPopupOpen.current || (e.target instanceof Element && e.target.closest('.cockpit-dock'))) return;
      e.stopPropagation();
      document.exitFullscreen().catch((err) => setNotice(`Could not exit full screen: ${err.message}`));
    };
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('keydown', onKey, true);
    if (document.fullscreenElement) changed();
    return () => {
      active = false;
      document.removeEventListener('fullscreenchange', changed);
      window.removeEventListener('keydown', onKey, true);
      if (canLock) keyboard.unlock();
    };
  }, []);
  const toggleFullscreen = async () => {
    const exiting = !!document.fullscreenElement;
    try {
      if (exiting) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (err) {
      setNotice(`Could not ${exiting ? 'exit' : 'enter'} full screen: ${err.message}`);
    }
  };
  const infoNode = nodes.find((n) => n.id === infoId);
  const businessRulesNode = nodes.find((n) => n.id === businessRulesId && n.data.kind === 'specifications');
  // A Notes element keeps its Markdown in `markdown`; Chapters, lanes and slices in `info`.
  const infoField = infoNode?.data.kind === 'notes' ? 'markdown' : 'info';
  const saveInfo = (text) => {
    const value = text.trim() ? text : '';
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== infoId) return n;
        const { [infoField]: _old, ...rest } = n.data;
        return { ...n, data: value ? { ...rest, [infoField]: value } : rest };
      })
    );
    setInfoId(null);
  };
  // Saves the fields of the open element and copies the new ones it was asked to propagate
  // down the chain, as one undo step.
  const fieldsNode = nodes.find((n) => n.id === fieldsId);
  const screenInfo = infoNode?.data.kind === 'screen' ? infoNode : null;
  const htmlTarget = htmlId ? nodes.find((n) => n.id === htmlId && n.data.kind === 'screen') : screenInfo;
  const htmlCopy = !!htmlTarget?.data.copyOf;
  const htmlNode = htmlCopy ? nodes.find((n) => n.id === htmlTarget.data.copyOf) : htmlTarget;
  const initialHtmlTab = useMemo(() => {
    if (screenInfo) return 'info';
    const view = htmlNode?.data.views?.[0];
    return !htmlCopy && !overview && view && !screenViewUsesUrl(view) && readSketch(view.html ?? '').isSketch ? 'sketch' : 'content';
  }, [screenInfo, htmlCopy, overview, htmlNode]);
  const closeScreen = () => {
    if (screenInfo) setInfoId(null);
    setHtmlId(null);
  };
  const saveHtml = (views, info, viewHighlights, fields, propagate, viewMovieStripExclusions) => {
    const id = htmlTarget.id;
    const es = getEdges();
    setNodes((ns) => {
      let updated = ns.map((n) => n.id === id || n.data.copyOf === id ? { ...n, data: { ...n.data } } : n);
      if (!htmlCopy) {
        const drafts = updated.filter((n) => n.id === id || n.data.copyOf === id).map((n) => ({ ...n.data, id: n.id }));
        const cleared = reconcileScreenViews(drafts, id, htmlNode.data.views ?? [], views);
        const byId = new Map(drafts.map((data) => [data.id, data]));
        for (const n of updated) {
          const data = byId.get(n.id);
          if (!data) continue;
          const { id: _id, ...rest } = data;
          n.data = rest;
        }
        if (cleared.length) setNotice(`Views changed; cleared affected highlights on ${cleared.length} Screen(s).`);
      }
      updated = updated.map((n) => {
        if (n.id !== id) return n;
        const { selectedView: _selection, viewHighlights: _highlights, viewMovieStripExclusions: _exclusions, ...rest } = n.data;
        const own = {
          ...rest,
          ...(Object.keys(viewHighlights).length ? { viewHighlights } : {}),
          ...(Object.keys(viewMovieStripExclusions).length ? { viewMovieStripExclusions } : {}),
        };
        if (htmlCopy) return { ...n, data: own };
        const { views: _views, info: _info, ...content } = own;
        return { ...n, data: { ...content, fields, ...(views.length ? { views } : {}), ...(info.trim() ? { info } : {}) } };
      });
      if (htmlCopy) return updated;
      const withSourceIds = persistInheritedFieldIds(updated, fields);
      return syncInheritedFieldChanges(
        propagateFields(withSourceIds, es, id, propagate),
        id,
        htmlNode.data.fields ?? [],
        fields
      );
    });
    closeScreen();
  };
  const saveFields = (fields, propagate) => {
    const id = fieldsId;
    const es = getEdges();
    setNodes((ns) => {
      const previous = ns.find((n) => n.id === id)?.data.fields ?? [];
      const withSourceIds = persistInheritedFieldIds(ns, fields);
      const updated = propagateFields(
        withSourceIds.map((n) => (n.id === id ? { ...n, data: { ...n.data, fields } } : n)),
        es,
        id,
        propagate
      );
      return syncInheritedFieldChanges(updated, id, previous, fields);
    });
    setFieldsId(null);
  };
  const focusChapter = (node) =>
    setActiveId(node.type === 'chapter' ? node.id : node.parentId ?? null);

  // Selects the Cell of an element, leaving the selected elements as they are (R5a.12).
  const selectCellOf = (id) => {
    const ns = getNodes();
    const n = ns.find((m) => m.id === id);
    setSelectedSliceId(null);
    setSelectedCell((n && cellOfElement(ns, n)) ?? null);
  };

  // Selects a Cell and, when it holds exactly one element, that element too (R5a.12). The
  // element is selected after the event: the canvas clears the selection when a click on it ends.
  const chooseCell = (cell) => {
    setSelectedSliceId(null);
    setSelectedCell(cell);
    setTimeout(() => {
      setNodes((ns) => {
        const inCell = cellElements(ns, cell);
        return selectOnly(ns, inCell.length === 1 ? inCell[0].id : null);
      });
    }, 0);
  };

  // Focuses an element found by the search: selects it and its Cell, makes its Chapter active
  // and moves the view to it, zoomed in to at least 100% (R1e).
  const goToElement = (id) => {
    const ns = getNodes();
    const n = ns.find((m) => m.id === id);
    if (!n) return;
    const parent = ns.find((m) => m.id === n.parentId);
    setSearch((s) => ({ ...s, open: false, copyCell: null }));
    setNodes((cur) => selectOnly(cur, id));
    selectCellOf(id);
    focusChapter(n);
    setCenter((parent?.position.x ?? 0) + n.position.x + stickyW(n) / 2, (parent?.position.y ?? 0) + n.position.y + stickyH(n) / 2, {
      zoom: Math.max(getZoom(), 1),
      duration: 400,
    });
  };

  // Moves the view to the original of a linked copy and selects it (R3.22).
  const goToOriginal = (copyId) => {
    const ns = getNodes();
    const original = ns.find((m) => m.id === ns.find((c) => c.id === copyId)?.data.copyOf);
    if (!original) return;
    const parent = ns.find((m) => m.id === original.parentId);
    setNodes((cur) => selectOnly(cur, original.id));
    selectCellOf(original.id);
    focusChapter(original);
    setCenter(
      (parent?.position.x ?? 0) + original.position.x + stickyW(original) / 2,
      (parent?.position.y ?? 0) + original.position.y + stickyH(original) / 2,
      { duration: 400 }
    );
  };

  // ---- Undo / redo (in memory only) ----
  const restore = useCallback(
    (snap) => {
      setNodes(snap.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)));
      setEdges(snap.edges.map((e) => (e.selected ? { ...e, selected: false } : e)));
      setContexts(snap.contexts);
      setGlobalInfo(snap.info ?? '');
      setSelectedSliceId(null);
    },
    [setNodes, setEdges]
  );
  const historyBlocked = useRef(false); // no undo or redo behind a popup or in the overview
  historyBlocked.current = scenarioOpen.current || overview || !!cellMenu || !!toolbarMenu;
  const { hist, undo, redo, api: historyApi, markSilent, markSession, gesture, settled } = useHistory({
    nodes,
    edges,
    contexts,
    info: globalInfo,
    restore,
    blocked: historyBlocked,
  });
  // Text typed in the Element Info dock: one undo step per editing session.
  const saveDockText = (id, field, text, session) => {
    const value = text.trim() ? text : '';
    if ((nodes.find((n) => n.id === id)?.data[field] ?? '') === value) return;
    markSession(session);
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== id) return n;
        const { [field]: _old, ...rest } = n.data;
        return { ...n, data: value ? { ...rest, [field]: value } : rest };
      })
    );
  };

  // Scenarios whose Events/Commands were deleted (or left the Chapter) are deleted too. The
  // change is folded into the user's operation (see markSilent).
  useEffect(() => {
    if (gesture.current > 0) return;
    const pruned = pruneScenarios(nodes);
    if (!pruned) return;
    markSilent();
    setNodes(pruned.nodes);
    setNotice(
      `Deleted ${pruned.removed.length === 1 ? 'the scenario' : 'the scenarios'} ${pruned.removed
        .map((t) => `"${t}"`)
        .join(', ')}: an element used in ${pruned.removed.length === 1 ? 'it' : 'them'} was deleted or left the Chapter.`
    );
  }, [nodes, setNodes, markSilent, gesture, settled]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Linked copies are deleted with their original, in the same undo step (R3.22).
  useEffect(() => {
    if (gesture.current > 0) return;
    const pruned = pruneCopies(nodes);
    if (!pruned) return;
    markSilent();
    setNodes(pruned.nodes);
    setEdges((es) => es.filter((e) => !pruned.gone.has(e.source) && !pruned.gone.has(e.target)));
  }, [nodes, setNodes, setEdges, markSilent, gesture, settled]);

  // Chapter arrows only join Chapters of one Context (R1b.8): those that no longer do (a Context
  // changed or deleted, a loaded or pulled board) are removed, as part of the user's operation.
  useEffect(() => {
    if (gesture.current > 0) return;
    const context = new Map(nodes.filter((n) => n.type === 'chapter').map((n) => [n.id, n.data.context]));
    const crossing = (e) => context.has(e.source) && context.has(e.target) && context.get(e.source) !== context.get(e.target);
    if (!edges.some(crossing)) return;
    markSilent();
    setEdges((es) => es.filter((e) => !crossing(e)));
  }, [nodes, edges, setEdges, markSilent, gesture, settled]);

  // The original of the linked copies made with Ctrl+C / Ctrl+V; memory only.
  const clipboard = useRef(null);
  const rememberCopy = useCallback((id) => {
    const element = getNodes().find((n) => n.id === id);
    if (element?.type === 'sticky' && isCopyableKind(element.data.kind)) {
      clipboard.current = element.data.copyOf ?? element.id;
    }
  }, [getNodes]);
  // Puts "Context <id> Chapter <id> [Slice <id> [Element <id>]]" in the system clipboard; `{ elementId }`
  // (its slice is worked out), `{ sliceId }` (no element) or `{ chapterId }` (no slice).
  const copyContext = useCallback(
    ({ elementId, sliceId, chapterId }) => {
      const ns = getNodes();
      const element = elementId ? ns.find((n) => n.id === elementId) : null;
      const slice = chapterId ? null : element ? sliceOf(slices(ns), element) : ns.find((n) => n.id === sliceId);
      const chapter = chapterId ? ns.find((n) => n.id === chapterId) : slice && ns.find((n) => n.id === slice.parentId);
      if (!chapter) return;
      const context = contexts.some((c) => c.id === chapter.data.context) ? chapter.data.context : contexts[0].id;
      const text = `Context ${context} Chapter ${chapter.id}${slice ? ` Slice ${slice.id}` : ''}${element ? ` Element ${element.id}` : ''}`;
      navigator.clipboard.writeText(text).then(
        () => setNotice(`Copied: ${text}`),
        () => setNotice('Could not copy to the clipboard.')
      );
    },
    [getNodes, contexts]
  );
  // Hotkeys of a selected Cell (R5a.11). The handler is assigned further down, where the
  // actions it needs are defined; this listener stays registered.
  const cellKeys = useRef(null);
  useEffect(() => {
    const onKey = (e) => cellKeys.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Slices are laid out automatically, so they cannot be dragged.
  const handleNodesChange = useCallback(
    (changes) => {
      const current = getNodes();
      let byId; // built only when a change needs the lookup
      const find = (id) => (byId ??= new Map(current.map((n) => [n.id, n]))).get(id);
      const isSliceId = (id) => find(id)?.type === 'slice';
      const isHiddenId = (id) => !!find(id)?.hidden;
      const kept = changes.toArray().filter(
        (c) => !(c.type === 'position' && isSliceId(c.id)) && !(c.type === 'select' && c.selected && isHiddenId(c.id))
      );
      const removedIds = kept.filter((change) => change.type === 'remove').map((change) => change.id);
      if (removedIds.length) setNodes(removeInheritedFieldsFromElements(current, removedIds));
      onNodesChange(new NodeChangeset(kept));
      // Measured sizes arrive after render (e.g. a Screen widening for its mockup).
      if (kept.some((c) => c.type === 'dimensions')) {
        const stickyIds = new Set(getNodes().filter((n) => n.type === 'sticky').map((n) => n.id));
        if (kept.some((c) => c.type === 'dimensions' && stickyIds.has(c.id))) {
          markSilent();
          setNodes((ns) => centerStickies(settleStickies(ns)));
        }
      }
    },
    [onNodesChange, getNodes, setNodes, markSilent]
  );
  const handleSelectionChange = useCallback(({ nodes: selectedNodes }) => {
    const next = new Set(selectedNodes.flatMap((n) => (n.data.copyOf ? [n.data.copyOf] : [])));
    setSelectedCopyOriginalIds((current) =>
      current.size === next.size && [...current].every((id) => next.has(id)) ? current : next
    );
  }, []);

  // Deleting a slice also deletes its elements (after confirmation) and closes the gap. The
  // last slice of a Chapter cannot be deleted.
  const removeSlice = (sliceId, alwaysAsk = false) => {
    const slice = nodes.find((n) => n.id === sliceId);
    if (!slice || slices(nodes, slice.parentId).length <= 1) return;
    const doomed = membersOf(nodes).get(sliceId) ?? [];
    if (doomed.length || alwaysAsk) {
      const text = doomed.length ? `Delete the slice and its ${doomed.length} element(s)?` : 'Delete this slice?';
      if (!window.confirm(text)) return;
    }
    const gone = new Set([sliceId, ...doomed.map((n) => n.id)]);
    if (!confirmCopies(nodes, gone)) return;
    const ss = slices(nodes, slice.parentId);
    const i = ss.findIndex((s) => s.id === sliceId);
    const neighbour = ss[i - 1] ?? ss[i + 1]; // the previous slice, else the one that becomes first
    const updated = removeInheritedFieldsFromElements(nodes, gone);
    setNodes(layoutSlices(updated.filter((n) => !gone.has(n.id)), nodes));
    setEdges((es) => es.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
    setActiveId(slice.parentId);
    const top = lanesOf(nodes, slice.parentId)[0];
    if (neighbour && top) chooseCell({ chapterId: slice.parentId, laneId: top.id, sliceId: neighbour.id });
    else setSelectedCell((c) => (c?.sliceId === sliceId ? null : c));
  };

  // Selects the top Cell of a slice that was just created.
  const selectTopCellOf = (chapterId, sliceId) => {
    const top = lanesOf(getNodes(), chapterId)[0];
    if (top) chooseCell({ chapterId, laneId: top.id, sliceId });
  };

  // Inserts a slice immediately after `sliceId`. The later slices (and their elements)
  // move right to make room. The new slice starts 1px before the next slice so that the
  // layout, which orders slices by position, puts it between the two.
  const addSliceAfter = (sliceId) => {
    const [id] = newIds();
    setNodes((ns) => {
      const cur = ns.find((n) => n.id === sliceId);
      if (!cur) return ns;
      const added = makeSlice(
        id,
        cur.position.x + cur.data.width - 1,
        DEFAULT_SLICE_WIDTH,
        'New Slice',
        cur.parentId
      );
      return layoutSlices(layered([...ns, added]), ns, cur.parentId);
    });
    setActiveId(nodes.find((n) => n.id === sliceId)?.parentId ?? null);
    const chapterId = nodes.find((n) => n.id === sliceId)?.parentId;
    if (chapterId) selectTopCellOf(chapterId, id);
  };

  // Inserts a lane of `type` (the lane's own type or one of its next types, R2.10). Of the same
  // type it goes right below `laneId`; of another type, below the last lane that comes before
  // that type, so the lane order is kept. The lanes below and their elements move down.
  const addLaneAfter = (laneId, type) => {
    const [id] = newIds();
    setNodes((ns) => {
      const lane = ns.find((n) => n.id === laneId);
      if (!lane) return ns;
      const rank = (l) => LANE_TYPE_ORDER.indexOf(l.data.type);
      const anchor =
        type === lane.data.type
          ? lane
          : lanesOf(ns, lane.parentId).filter((l) => rank(l) < LANE_TYPE_ORDER.indexOf(type)).pop();
      if (!anchor) return ns;
      const below = anchor.position.y + anchor.data.height;
      const shifted = ns.map((n) =>
        n.parentId === lane.parentId &&
        (n.type === 'lane' || n.type === 'sticky') &&
        n.position.y >= below
          ? { ...n, position: { ...n.position, y: n.position.y + LANE_HEIGHT } }
          : n
      );
      return layered([
        ...shifted,
        makeLane(id, lane.parentId, type, LANE_TYPES[type].label, below, 'none', lane.data.width),
      ]);
    });
    setActiveId(nodes.find((n) => n.id === laneId)?.parentId ?? null);
  };

  const removeLane = useCallback(
    (laneId) => {
      const lane = nodes.find((n) => n.id === laneId);
      if (!lane) return;
      const chapterId = lane.parentId;
      const sameType = lanesOf(nodes, chapterId).filter((l) => l.data.type === lane.data.type);
      if (REQUIRED_LANE_TYPES.includes(lane.data.type) && sameType.length <= 1) return;
      const top = lane.position.y;
      const bottom = top + lane.data.height;
      const mine = (n) => n.parentId === chapterId;
      const inLane = (n) =>
        n.type === 'sticky' && mine(n) && n.position.y >= top && n.position.y < bottom;
      const doomed = nodes.filter(inLane);
      if (
        doomed.length &&
        !window.confirm(`Remove this lane and its ${doomed.length} note(s)?`)
      )
        return;
      const gone = new Set([laneId, ...doomed.map((n) => n.id)]);
      if (!confirmCopies(nodes, gone)) return;
      const updated = removeInheritedFieldsFromElements(nodes, gone);
      setNodes(
        updated
          .filter((n) => !gone.has(n.id))
          .map((n) =>
            mine(n) && (n.type === 'sticky' || n.type === 'lane') && n.position.y >= bottom
              ? { ...n, position: { ...n.position, y: n.position.y - lane.data.height } }
              : n
          )
      );
      setEdges((es) => es.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
    },
    [nodes, setNodes, setEdges]
  );

  // A new Chapter starts empty (default lanes, no slices) to the right of the others,
  // and the view pans to it.
  const addChapter = () => {
    const [id, sliceId, ...laneIds] = newIds(2 + LANES.length);
    const width = SLICE_MIN_X + DEFAULT_SLICE_WIDTH;
    // Centre the new Chapter on the middle of what is currently visible.
    const box = canvasRef.current?.getBoundingClientRect();
    const mid = box
      ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
      : { x: width / 2, y: (LANES.length * LANE_HEIGHT) / 2 };
    const x = snap(mid.x - width / 2);
    const y = snap(mid.y - (LANES.length * LANE_HEIGHT) / 2);
    setNodes((ns) =>
      layered([
        ...ns,
        makeChapter(id, x, y, `Chapter ${chapters.length + 1}`, filterId || contexts[0].id),
        ...LANES.map((l, i) => makeLane(laneIds[i], id, l.type, l.label, l.y, 'none', width)),
        makeSlice(sliceId, SLICE_MIN_X, DEFAULT_SLICE_WIDTH, 'New Slice', id),
      ])
    );
    setActiveId(id);
  };

  const removeChapter = useCallback(
    (chapterId) => {
      const kids = nodes.filter((n) => n.parentId === chapterId);
      const sliceCount = kids.filter((n) => n.type === 'slice').length;
      const elementCount = kids.filter((n) => n.type === 'sticky').length;
      if (
        (sliceCount || elementCount) &&
        !window.confirm(
          `Remove this Chapter with its ${sliceCount} slice(s) and ${elementCount} element(s)?`
        )
      )
        return;
      const gone = new Set([chapterId, ...kids.map((n) => n.id)]);
      if (!confirmCopies(nodes, gone)) return;
      const updated = removeInheritedFieldsFromElements(nodes, gone);
      setNodes(updated.filter((n) => !gone.has(n.id)));
      setEdges((es) => es.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
      setContexts((cs) => cs.map((c) => c.tasks?.some((task) => task.chapter === chapterId)
        ? { ...c, tasks: c.tasks.map((task) => task.chapter === chapterId ? { ...task, chapter: null } : task) }
        : c));
    },
    [nodes, setNodes, setEdges]
  );

  // Each slice shrinks (or grows) to its elements plus the minimal margins; empty slices get
  // the default width. Elements are left aligned, not centred. An automation or translation slice
  // (one Read Model, Command and Processor, an Event) gets its own layout (R5.20a). Otherwise, if every Cell of the slice holds
  // at most one element, each starts at the left margin; otherwise all elements keep their layout
  // and move together so that the left-most starts at the left margin.
  // Later slices move left. With `onlySliceId` only that slice is compacted.
  const compactChapter = useCallback(
    (chapterId, onlySliceId) => {
      setNodes((ns) => {
        const members = membersOf(ns);
        const lanes = lanesOf(ns, chapterId);
        const laneIdOf = (n) => {
          const mid = n.position.y + stickyH(n) / 2;
          return lanes.find((l) => mid >= l.position.y && mid < l.position.y + l.data.height)?.id;
        };
        const widths = new Map();
        const shifts = new Map();
        for (const sl of slices(ns, chapterId)) {
          if (onlySliceId && sl.id !== onlySliceId) continue;
          const els = members.get(sl.id) ?? [];
          if (!els.length) {
            widths.set(sl.id, DEFAULT_SLICE_WIDTH);
            continue;
          }
          const w = stickyW;
          const isIntegration = (n) => lanes.find((l) => l.id === laneIdOf(n))?.data.type === 'integration';
          const auto = automationLayout(els, laneIdOf, isIntegration, sl.position.x);
          if (auto) {
            widths.set(sl.id, Math.max(SLICE_MIN_WIDTH, snapUp(auto.width)));
            for (const n of els) shifts.set(n.id, auto.xs.get(n.id) - n.position.x);
            continue;
          }
          const cells = new Map();
          for (const n of els) cells.set(laneIdOf(n), [...(cells.get(laneIdOf(n)) ?? []), n]);
          const crowded = [...cells.values()].some((c) => c.length > 1);
          if (!crowded) {
            // One element per Cell: each starts at the left margin.
            const width = Math.max(
              SLICE_MIN_WIDTH,
              snapUp(Math.max(...els.map((n) => w(n) + 2 * padOf(n.data.kind))))
            );
            widths.set(sl.id, width);
            for (const n of els) {
              shifts.set(n.id, padOf(n.data.kind) - (n.position.x - sl.position.x));
            }
          } else {
            // Some Cell holds several: all elements keep their layout, moved together so that the
            // left-most starts at the left margin.
            const left = Math.min(...els.map((n) => n.position.x - padOf(n.data.kind)));
            const right = Math.max(...els.map((n) => n.position.x + w(n) + padOf(n.data.kind)));
            widths.set(sl.id, Math.max(SLICE_MIN_WIDTH, snapUp(right - left)));
            els.forEach((n) => shifts.set(n.id, sl.position.x - left));
          }
        }
        const moved = ns.map((n) => {
          if (widths.has(n.id)) return { ...n, data: { ...n.data, width: widths.get(n.id) } };
          if (shifts.has(n.id)) return { ...n, position: { ...n.position, x: n.position.x + shifts.get(n.id) } };
          return n;
        });
        return layoutSlices(moved, ns);
      });
      setActiveId(chapterId);
    },
    [setNodes]
  );

  const setChapterContext = (chapterId, contextId) => {
    setNodes((ns) =>
      ns.map((n) => (n.id === chapterId ? { ...n, data: { ...n.data, context: contextId } } : n))
    );
    setContexts((cs) => {
      const moved = cs.filter((c) => c.id !== contextId).flatMap((c) => (c.tasks ?? []).filter((task) => task.chapter === chapterId));
      if (!moved.length) return cs;
      return cs.map((c) => c.id === contextId
        ? { ...c, tasks: [...(c.tasks ?? []), ...moved] }
        : c.tasks?.some((task) => task.chapter === chapterId)
          ? { ...c, tasks: c.tasks.filter((task) => task.chapter !== chapterId) }
          : c);
    });
  };

  // Header creation selects an empty Context; Chapter creation assigns it (R1b.9).
  const addContext = (chapterId) => {
    const name = cleanName(window.prompt('Name of the new context') ?? '');
    if (!name) return;
    const [id] = newIds();
    setContexts((cs) => [...cs, { id, name }]);
    if (chapterId) setChapterContext(chapterId, id);
    else setContextFilter(id);
  };

  // Renames the Context for every Chapter that shares it.
  const renameContext = (contextId) => {
    const current = contexts.find((c) => c.id === contextId);
    const name = cleanName(window.prompt('Rename the context', current?.name) ?? '');
    if (!name) return;
    setContexts((cs) => cs.map((c) => (c.id === contextId ? { ...c, name } : c)));
  };

  // Saves the info of the Context whose info popup is open, as one undo step.
  const saveContextInfo = (text) => {
    setContexts((cs) =>
      cs.map((c) => {
        if (c.id !== contextInfoId) return c;
        const next = { ...c };
        delete next.info;
        if (text.trim()) next.info = text;
        return next;
      })
    );
    setContextInfoId(null);
  };
  const contextInfo = contexts.find((c) => c.id === contextInfoId);
  const saveGlobalInfo = (text) => {
    setGlobalInfo(text.trim() ? text : '');
    setGlobalInfoOpen(false);
  };

  // The Default (first) Context cannot be deleted; its Chapters' Contexts move to it.
  // Deleting the filtered Context clears the filter.
  const removeContext = (contextId) => {
    const fallback = contexts[0];
    if (!contextId || contextId === fallback.id) return;
    const used = chapters.filter((c) => c.data.context === contextId).length;
    if (!window.confirm(`Delete this context? ${used} chapter(s) and its tasks move to "${fallback.name}".`)) return;
    setContexts((cs) => {
      const tasks = cs.find((c) => c.id === contextId)?.tasks ?? [];
      return cs.filter((c) => c.id !== contextId).map((c) => c.id === fallback.id && tasks.length
        ? { ...c, tasks: [...(c.tasks ?? []), ...tasks] }
        : c);
    });
    if (filterId === contextId) setContextFilter('');
    setNodes((ns) =>
      ns.map((n) =>
        n.type === 'chapter' && n.data.context === contextId
          ? { ...n, data: { ...n.data, context: fallback.id } }
          : n
      )
    );
  };

  const saveTask = (contextId, task) => {
    if (!contexts.some((c) => c.id === contextId)) throw new Error('Choose an existing Context.');
    if (!task.title.trim()) throw new Error('Task title must not be empty.');
    if (!['Open', 'Done'].includes(task.status)) throw new Error('Task status must be Open or Done.');
    if (task.chapter !== null && !chapters.some((ch) => ch.id === task.chapter && ch.data.context === contextId)) {
      throw new Error('Choose a Chapter of this Context or Context itself.');
    }
    if (task.id !== null && !contexts.some((c) => c.tasks?.some((t) => t.id === task.id))) {
      throw new Error('This task no longer exists. Cancel and reopen the task list.');
    }
    const saved = { ...task, id: task.id ?? newIds()[0], title: task.title.trim() };
    setContexts((cs) => cs.map((c) => {
      const existing = (c.tasks ?? []).some((t) => t.id === saved.id);
      if (c.id === contextId) {
        return { ...c, tasks: existing ? c.tasks.map((t) => t.id === saved.id ? saved : t) : [...(c.tasks ?? []), saved] };
      }
      return existing ? { ...c, tasks: c.tasks.filter((t) => t.id !== saved.id) } : c;
    }));
  };
  const deleteTask = (id) => {
    setContexts((cs) => cs.map((c) => c.tasks?.some((task) => task.id === id)
      ? { ...c, tasks: c.tasks.filter((task) => task.id !== id) }
      : c));
  };
  const goToTaskChapter = (id) => {
    const chapter = getNodes().find((node) => node.id === id && node.type === 'chapter');
    if (!chapter) {
      setNotice('This Chapter no longer exists.');
      return;
    }
    setTasksOpen(false);
    setSelectedCell(null);
    setActiveId(id);
    fitChapters([chapter], 400);
  };

  // Moves the view to the target of an Agent Chat task (R15.23). Context scope has no board target.
  const goToModelingScope = (scope) => {
    const ns = getNodes();
    if (scope.type === 'element') {
      if (ns.some((n) => n.id === scope.elementId)) goToElement(scope.elementId);
      else setNotice('This element no longer exists.');
      return;
    }
    const node = ns.find((n) => n.id === (scope.type === 'chapter' ? scope.chapterId : scope.sliceId));
    if (!node) {
      setNotice('The target of this task no longer exists.');
      return;
    }
    setActiveId(scope.chapterId);
    if (scope.type === 'cell') chooseCell({ chapterId: scope.chapterId, sliceId: scope.sliceId, laneId: scope.laneId });
    else setSelectedCell(null);
    if (node.type === 'chapter') fitChapters([node], 400);
    else fitBounds(getNodesBounds([node]), { padding: 0.2, duration: 400 });
  };

  // The context hands out these actions through `latest`, so its value does not change with every
  // change of the nodes (which would re-render every node); each call still runs the newest version.
  const latest = useRef({});
  latest.current = {
    goToOriginal,
    newIds,
    setChapterContext,
    addContext,
    addSliceAfter,
    removeSlice,
    chooseCell,
    addLaneAfter,
    removeLane,
    removeChapter,
    openModelingTask: (id) => {
      if (overview) return;
      const ns = getNodes();
      const node = ns.find((item) => item.id === id);
      const cell = node?.type === 'sticky' ? cellOfElement(ns, node) : null;
      if (!node || !['chapter', 'slice', 'sticky'].includes(node.type) || (node.type === 'sticky' && !cell)) {
        setNotice('Could not open Agent Task: target no longer exists on the board.');
        return;
      }
      const chapterId = node.type === 'chapter' ? node.id
        : node.type === 'slice' ? node.parentId : cell.chapterId;
      setActiveId(chapterId);
      openModelingTask(node.type === 'chapter'
        ? { type: 'chapter', chapterId: node.id }
        : node.type === 'slice'
          ? { type: 'slice', chapterId, sliceId: node.id }
          : { type: 'element', ...cell, elementId: node.id });
    },
  };
  const boardActions = useMemo(
    () => ({
      overview,
      screenHoverZoom,
      // The overview is read-only: the actions that edit do nothing there; the views still open.
      editScenario: (nodeId, scenarioId) => !overview && setScenarioEdit({ nodeId, scenarioId }),
      viewScenarios: setScenariosViewId,
      goToOriginal: (...args) => latest.current.goToOriginal(...args),
      newScenarioId: () => latest.current.newIds()[0],
      rememberCopy,
      copyContext,
      contexts,
      setChapterContext: (...args) => latest.current.setChapterContext(...args),
      addContext: (...args) => latest.current.addContext(...args),
      activate: setActiveId,
      openInfo: (id) => {
        if (overview) return;
        setInfoReading(false);
        setInfoId(id);
      },
      readInfo: (id) => {
        setInfoReading(true);
        setInfoId(id);
      },
      openBusinessRules: (id) => !overview && setBusinessRulesId(id),
      openFields: (id) => !overview && setFieldsId(id),
      openModelingTask: (id) => latest.current.openModelingTask(id),
      openHtml: (id) => {
        if (overview) return;
        setHtmlReading(false);
        setHtmlId(id);
      },
      viewHtml: (id) => {
        setHtmlReading(true);
        setHtmlId(id);
      },
      openMovie: setMovieId,
      titleEditId,
      clearTitleEdit: () => setTitleEditId(null),
      clearCell: () => {
        setSelectedSliceId(null);
        setSelectedCell(null);
        setHeaderSliceId(null);
      },
      selectSlice: (id, chapterId) => {
        setSelectedSliceId(null);
        setSelectedCell(null);
        setNodes((ns) => selectOnly(ns, null));
        setHeaderSliceId(id);
        setActiveId(chapterId);
      },
      addSliceAfter: (...args) => latest.current.addSliceAfter(...args),
      removeSlice: (...args) => latest.current.removeSlice(...args),
      selectCell: (cell) => {
        latest.current.chooseCell(cell);
        setSelectedSliceId(cell.sliceId);
        setActiveId(cell.chapterId);
      },
      addLaneAfter: (...args) => latest.current.addLaneAfter(...args),
      removeLane: (...args) => latest.current.removeLane(...args),
      removeChapter: (...args) => latest.current.removeChapter(...args),
      compactChapter,
      activeId: activeChapterId,
      headerSliceId,
    }),
    [compactChapter, activeChapterId, headerSliceId, contexts, rememberCopy, copyContext, titleEditId, overview, screenHoverZoom]
  );

  const scenariosViewNode = scenariosViewId && nodes.find((n) => n.id === scenariosViewId);
  const scenarioViewElements = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return new Map(
      nodes
        .filter((n) => n.type === 'sticky')
        .map((n) => {
          const source = n.data.copyOf ? byId.get(n.data.copyOf) : n;
          return [n.id, { name: source?.data.name ?? '', kind: n.data.kind, isList: source?.data.isList === true }];
        })
    );
  }, [nodes]);
  // The Screens of the movie strip's Chapter in reading order (R11.2); a linked copy shows its original.
  const movieScreens = useMemo(() => {
    if (!movieId) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const all = slices(nodes);
    const order = new Map(slices(nodes, movieId).map((s, i) => [s.id, i]));
    return nodes
      .filter((n) => n.type === 'sticky' && n.parentId === movieId && n.data.kind === 'screen')
      .map((n) => ({ n, slice: order.get(sliceOf(all, n)?.id) ?? 0 }))
      .sort((a, b) => a.slice - b.slice || a.n.position.x - b.n.position.x || a.n.position.y - b.n.position.y || compareIds(a.n.id, b.n.id))
      .flatMap(({ n }) => {
        const shown = n.data.copyOf ? byId.get(n.data.copyOf)?.data ?? {} : n.data;
        return (shown.views?.length ? shown.views : [{}]).filter((view) => screenViewMovieStripExclusion(n.data, view.id) !== true).map((view) => ({
          id: `${n.id}:${view.id ?? ''}`, name: [shown.name?.trim(), view.name].filter(Boolean).join(' — '),
          html: view.html ? highlightHtml(view.html, screenViewHighlights(n.data, view.id)) : undefined, url: view.url, isFigmaDesign: view.isFigmaDesign,
        }));
      });
  }, [nodes, movieId]);
  // The scenario popup: Chapter Events and Commands, plus Read Models in the current slice.
  // State Read Given can use Event copies from the Chapter too.
  const scenarioNode = scenarioEdit ? nodes.find((n) => n.id === scenarioEdit.nodeId) : businessRulesNode;
  const editedScenario = scenarioNode?.data.scenarios?.find((s) => s.id === scenarioEdit?.scenarioId) ?? null;
  const scenarioSliceInfo = useMemo(() => {
    if (!scenarioNode) return { type: null, candidates: [] };
    const ss = slices(nodes, scenarioNode.parentId);
    const scenarioSlice = sliceOf(ss, scenarioNode);
    const members = scenarioSlice ? membersOf(nodes).get(scenarioSlice.id) ?? [] : [];
    const laneTypes = new Map(lanesOf(nodes, scenarioNode.parentId).map((lane) => [lane.id, lane.data.type]));
    const type = sliceType(
      members.map((member) => ({
        kind: member.data.kind,
        lane: laneTypes.get(cellOfElement(nodes, member)?.laneId),
      }))
    );
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const candidates = nodes
      .filter((n) => {
        if (n.type !== 'sticky' || n.parentId !== scenarioNode.parentId) return false;
        if (n.data.kind === 'event') return type === 'STATE_READ' || !n.data.copyOf;
        if (n.data.copyOf) return false;
        return n.data.kind === 'command' || (n.data.kind === 'read_model' && sliceOf(ss, n)?.id === scenarioSlice?.id);
      })
      .map((n) => {
        const source = n.data.copyOf ? byId.get(n.data.copyOf) : n;
        const slice = sliceOf(ss, n);
        return {
          id: n.id,
          kind: n.data.kind,
          name: source?.data.name ?? n.data.name,
          fields: source?.data.fields ?? n.data.fields ?? [],
          isList: source?.data.isList === true,
          where: slice?.data.name ?? '',
          order: [slice?.position.x ?? 0, n.position.x, n.position.y],
        };
      })
      .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2]);
    return { type, candidates };
  }, [nodes, scenarioNode]);
  const scenarioCandidates = scenarioSliceInfo.candidates;

  const saveScenario = (scenarios, businessRules) => {
    const nodeId = scenarioNode.id;
    const updates = new Map(scenarios.filter((s) => s.id).map((s) => [s.id, s]));
    const added = scenarios.filter((s) => !s.id).map((s) => ({ ...s, id: newIds()[0] }));
    if (scenarios.length || businessRules !== undefined) {
      setNodes((ns) =>
        ns.map((n) => {
          if (n.id !== nodeId) return n;
          const list = n.data.scenarios;
          const next = [...list.map((s) => updates.get(s.id) ?? s), ...added];
          const data = { ...n.data, scenarios: next };
          if (businessRules !== undefined) {
            if (businessRules) data.businessRules = businessRules;
            else delete data.businessRules;
          }
          return { ...n, data };
        })
      );
    }
    setScenarioEdit(null);
    setBusinessRulesId(null);
  };

  // Sync with the server (R10.1 to R10.7). `serverText` is the board's file (R6.2) as of the last
  // pull or push, so a board that differs has changes not yet pushed.
  const serverRevision = useRef(null);
  const serverText = useRef(null);
  const ownRevisions = useRef(new Set());
  const latestBoard = useRef(null);
  latestBoard.current = { nodes, edges, contexts, info: globalInfo };
  const [syncTick, setSyncTick] = useState(0);

  const rememberPushes = (revision, pushed) => {
    serverRevision.current = revision;
    pushed.forEach((r) => ownRevisions.current.add(r));
  };

  const pullFromServer = async () => {
    try {
      const opening = serverRevision.current === null;
      const board = latestBoard.current;
      const dropsChanges = !opening && boardText(board.nodes, board.edges, board.contexts, board.info) !== serverText.current;
      const pulled = await pullBoard();
      // Opening is not an undo step: undo must not bring back the pre-pull board (R10.2).
      if (opening) {
        markSilent();
        openedFitted.current = false;
        setOpeningFit(true);
      }
      setSelectedCell(null);
      setActiveId(null);
      const editingId = dockEditingId.current;
      setNodes(pulled.board.nodes.map((n) => (n.id === editingId ? { ...n, selected: true } : n)));
      setEdges(pulled.board.edges);
      setContexts(pulled.board.contexts);
      setGlobalInfo(pulled.board.info ?? '');
      serverRevision.current = pulled.revision;
      serverText.current = boardText(pulled.board.nodes, pulled.board.edges, pulled.board.contexts, pulled.board.info);
      if (!opening) {
        setNotice(
          dropsChanges
            ? "The server model changed: the board's own changes were replaced by it."
            : 'The board was updated with the changes made on the server.'
        );
      }
    } catch (err) {
      setNotice(`Could not pull from the server: ${err.message}`);
    }
  };

  const [revisionSync] = useState(() => createRevisionSync(
    (revision) => serverRevision.current !== null
      && (revision === serverRevision.current || ownRevisions.current.has(revision)),
    pullFromServer
  ));

  const pushToServer = (board) => revisionSync.run(async () => {
    if (serverRevision.current === null) return;
    try {
      const pushed = await pushBoard(board.nodes, board.edges, board.contexts, serverRevision.current, board.info);
      rememberPushes(pushed.revision, pushed.pushed);
      serverText.current = boardText(board.nodes, board.edges, board.contexts, board.info);
      setSyncTick((t) => t + 1);
    } catch (err) {
      if (err.pushed) rememberPushes(err.revision, err.pushed);
      if (err instanceof StaleError) await pullFromServer();
      else setNotice(`Could not push to the server: ${err.message}`);
    }
  });

  // Auto-push (R10.1): 1 s after the last change, the board is pushed. A failure is retried with the
  // next change.
  useEffect(() => {
    if (serverRevision.current === null) return;
    if (boardText(nodes, edges, contexts, globalInfo) === serverText.current) return;
    const timer = setTimeout(() => pushToServer({ nodes, edges, contexts, info: globalInfo }), PUSH_DELAY_MS);
    return () => clearTimeout(timer);
    // pushToServer only uses refs and state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, contexts, globalInfo, syncTick]);

  // Open and auto-pull (R10.2, R10.6): the server model replaces the board when it has no known
  // revision (opening, or after a lost connection that never answered) or a revision of someone else.
  useEffect(() => watchRevision(revisionSync.notify), [revisionSync]);

  const completedModelingTasks = modelingTasks.tasks
    .filter((task) => ['done', 'failed', 'needs-information', 'decision-required'].includes(task.status))
    .map((task) => task.turnId).join(',');
  useEffect(() => {
    if (!completedModelingTasks) return;
    const controller = new AbortController();
    const check = async () => {
      try {
        const revision = await pullRevision(controller.signal);
        if (!controller.signal.aborted) await revisionSync.notify(revision);
      } catch (err) {
        if (!controller.signal.aborted) setNotice(`Could not check the server model after an Agent Task: ${err.message}`);
      }
    };
    check();
    return () => controller.abort();
  }, [completedModelingTasks, revisionSync]);

  const isValidConnection = useCallback(
    (c) => {
      const o = orient(getNodes(), c);
      return !!o && !getEdges().some((e) => e.source === o[0] && e.target === o[1]);
    },
    [getNodes, getEdges]
  );

  const onConnect = useCallback(
    (c) => {
      const o = orient(getNodes(), c);
      if (!o || !isValidConnection(c)) return;
      const chapterLevel = getNodes().find((n) => n.id === o[1])?.type === 'chapter';
      const edge = makeEdge(o[0], o[1], chapterLevel);
      setEdges((es) => [...es, edge]);
      if (!chapterLevel) setNodes((ns) => inheritOnConnect(ns, [...getEdges(), edge], [o]));
    },
    [setEdges, setNodes, getNodes, getEdges, isValidConnection]
  );

  // An element is only created in a Cell. A `drop` ({ cell, x }) puts it in that Cell at
  // x (relative to its Chapter); else the selected Cell is used (see spotInCell); with
  // neither, nothing is added. The arrows of R4.8 are added in the same step. With `copyOf`
  // (the id of an original) the element is a linked copy of it (R3.22).
  const addSticky = (kind, drop, copyOf) => {
    const [id, viewId] = newIds(kind === 'screen' && !copyOf ? 2 : 1);
    const ns = getNodes();
    const find = (i) => ns.find((n) => n.id === i);
    if (copyOf && !find(copyOf)) return;
    const cellRef = drop?.cell ?? selectedCell;
    const lane = cellRef && find(cellRef.laneId);
    const slice = cellRef && find(cellRef.sliceId);
    if (!lane || !slice || !laneAllows(lane, kind) || cellIsFull(ns, lane, slice)) return;
    const x = drop?.x;

    let base = ns;
    let pos;
    const spot = spotInCell(ns, lane, slice, kind);
    if (x === undefined || spot.empty) {
      pos = { x: spot.x, y: spot.y };
      if (spot.sliceWidth > slice.data.width) {
        // Make room: widen the slice; the slices after it (and their elements) move right.
        base = layoutSlices(setSliceWidth(ns, slice.id, spot.sliceWidth), ns);
      }
    } else {
      pos = { x: Math.max(slice.position.x + padOf(kind), x), y: lane.position.y + 40 };
    }
    const only = new Set([id]);
    const next = centerStickies(
      settleStickies(
        [
          ...base,
          {
            id,
            type: 'sticky',
            parentId: slice.parentId,
            position: pos,
            data: { kind, name: '', ...(kind === 'screen' && !copyOf ? { views: [{ id: viewId, name: 'Default' }] } : {}), ...(kind === 'processor' && !copyOf ? { icon: DEFAULT_PROCESSOR_ICON } : {}), ...(copyOf ? { copyOf } : {}), ...(kind === 'specifications' ? { scenarios: [] } : {}) },
          },
        ],
        only
      ),
      only
    );
    const inSelectedCell =
      selectedCell && selectedCell.laneId === lane.id && selectedCell.sliceId === slice.id;
    const have = new Set(getEdges().map((e) => `${e.source}>${e.target}`));
    const added = autoConnections(next, next.find((n) => n.id === id))
      .filter(([s, t]) => !have.has(`${s}>${t}`))
      .map(([s, t]) => makeEdge(s, t, false));
    // The new arrows bring the fields of their sources along (R9.4).
    const result = added.length
      ? inheritOnConnect(next, [...getEdges(), ...added], added.map((e) => [e.source, e.target]))
      : next;
    setNodes(inSelectedCell ? selectOnly(result, id) : result);
    if (added.length) setEdges((es) => [...es, ...added]);
  };

  const pasteCopy = () => {
    const original = clipboard.current && getNodes().find((n) => n.id === clipboard.current);
    if (!original || !isCopyableKind(original.data.kind)) {
      clipboard.current = null;
      return false;
    }
    addSticky(original.data.kind, undefined, original.id);
    return true;
  };

  const addCopyToCell = (id, cell) => {
    const ns = getNodes();
    const byId = new Map(ns.map((n) => [n.id, n]));
    const element = byId.get(id);
    const source = element && byId.get(element.data.copyOf ?? element.id);
    const lane = byId.get(cell.laneId);
    const slice = byId.get(cell.sliceId);
    if (!element || !source || source.data.copyOf || source.data.kind !== element.data.kind) {
      setNotice('Could not add a copy: the selected element is no longer available.');
      return;
    }
    if (!lane || !slice || lane.parentId !== cell.chapterId || slice.parentId !== cell.chapterId ||
        hiddenChapters.has(cell.chapterId) || overview || !canCopyToLane(element, lane, chapterContexts) || cellIsFull(ns, lane, slice)) {
      setNotice('Could not add a copy of this element to this Cell.');
      return;
    }
    addSticky(element.data.kind, { cell }, source.id);
  };

  // Deletes the elements of a Cell, with their arrows, after confirmation.
  const removeCellElements = (cell) => {
    const ns = getNodes();
    const lane = ns.find((n) => n.id === cell.laneId);
    const slice = ns.find((n) => n.id === cell.sliceId);
    if (!lane || !slice) return;
    const inCell = (membersOf(ns).get(slice.id) ?? []).filter((n) => {
      const mid = n.position.y + stickyH(n) / 2;
      return mid >= lane.position.y && mid < lane.position.y + lane.data.height;
    });
    if (!inCell.length) return;
    if (!window.confirm(`Delete the ${inCell.length} element(s) in this Cell?`)) return;
    const gone = new Set(inCell.map((n) => n.id));
    if (!confirmCopies(ns, gone)) return;
    const updated = removeInheritedFieldsFromElements(ns, gone);
    setNodes(updated.filter((n) => !gone.has(n.id)));
    setEdges((es) => es.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
  };

  // Makes a slice wider or narrower by `delta` px, within its limits (one undo step). The
  // slices after it, their elements and a grown Chapter follow.
  const resizeSlice = (sliceId, delta) => {
    const base = getNodes();
    const slice = base.find((n) => n.id === sliceId);
    if (!slice) return;
    const width = Math.max(minSliceWidth(base, slice), snap(slice.data.width + delta));
    if (width === slice.data.width) return;
    setNodes(centerStickies(settleStickies(layoutSlices(setSliceWidth(base, sliceId, width), base))));
  };

  // Moves a slice one place left (-1) or right (1), with its elements, by swapping it with its
  // neighbour (one undo step).
  const moveSlice = (sliceId, dir) => {
    const base = getNodes();
    const slice = base.find((n) => n.id === sliceId);
    if (!slice) return;
    const ss = slices(base, slice.parentId);
    const other = ss[ss.findIndex((s) => s.id === sliceId) + dir];
    if (!other) return;
    // The layout orders slices by position: put this one just inside the neighbour's far edge.
    const x = dir > 0 ? other.position.x + other.data.width - 1 : other.position.x - 1;
    setNodes(
      layoutSlices(
        base.map((n) => (n.id === sliceId ? { ...n, position: { ...n.position, x } } : n)),
        base
      )
    );
  };

  cellKeys.current = (e) => {
    if (toolbarMenu || cellMenu || modelingTarget || infoId || businessRulesId || helpOpen || scenarioEdit || fieldsId || htmlId || scenariosViewId || movieId) return;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step && !selectedCell && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
        !contextInfoId && !globalInfoOpen && !tasksOpen && !search.open &&
        !getNodes().some((n) => n.selected) && !getEdges().some((edge) => edge.selected)) {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      const { x, y, zoom } = getViewport();
      const distance = KEYBOARD_PAN_STEP * Math.max(1, zoom);
      setViewport({ x: x - step[1] * distance, y: y - step[0] * distance, zoom });
      return;
    }
    // Other overview hotkeys: only V (view) and Shift+F (fit).
    if (overview && !(e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') && !(!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'v')) return;
    // '+' needs Shift on most layouts; with Shift, ←/→ resize and Delete/Backspace
    // delete the slice (slice operations use Shift, Cell operations do not).
    const withShift =
      e.key === '+' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'Delete' ||
      e.key === 'Backspace' ||
      e.key.toLowerCase() === 'i' ||
      e.key.toLowerCase() === 'e' ||
      e.key.toLowerCase() === 'a';
    // Ctrl+←/→ moves the slice.
    const moveKey =
      e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
    // 1 ... 9 open the scenario of that place in the selected Specifications element.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
      const el = e.target;
      if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const selected = getNodes().filter((n) => n.selected);
      const scenario = selected.length === 1 && selected[0].data.kind === 'specifications' ? selected[0].data.scenarios[Number(e.key) - 1] : null;
      if (scenario) {
        e.preventDefault();
        setScenarioEdit({ nodeId: selected[0].id, scenarioId: scenario.id });
      }
      return;
    }
    // Ctrl+C remembers the selected element; Ctrl+V pastes a linked copy of it into the selected Cell.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'v')) {
      const el = e.target;
      if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key.toLowerCase() === 'c') {
        const selected = getNodes().filter((n) => n.selected);
        const only = selected.length === 1 && selected[0].type === 'sticky' ? selected[0] : null;
        if (only) rememberCopy(only.id);
      } else if (pasteCopy()) e.preventDefault();
      return;
    }
    // Shift+F fits the whole board in the window, as the Fit view control does (R1.20).
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') {
      const el = e.target;
      if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      fitBoard();
      return;
    }
    if (!moveKey && (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !withShift))) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key.toLowerCase() === 'i' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].type === 'sticky' && selected[0].data.kind !== 'notes' && selected[0].data.kind !== 'specifications' && !selected[0].data.copyOf) {
        e.preventDefault();
        setInfoReading(false);
        setInfoId(selected[0].id);
      }
      return;
    }
    if (e.key.toLowerCase() === 'f' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].type === 'sticky' && hasFields(selected[0].data.kind) && !selected[0].data.copyOf) {
        e.preventDefault();
        setFieldsId(selected[0].id);
      }
      return;
    }
    const hk = e.key.toLowerCase();
    if (hk === 'v' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].data.kind === 'specifications') {
        e.preventDefault();
        setScenariosViewId(selected[0].id);
        return;
      }
      if (selected.length === 1 && selected[0].data.kind === 'screen') {
        const original = selected[0].data.copyOf ? getNodes().find((n) => n.id === selected[0].data.copyOf) : selected[0];
        if (original?.data.views?.some((view) => view.html || view.url)) {
          e.preventDefault();
          setHtmlReading(true);
          setHtmlId(selected[0].id);
          return;
        }
      }
    }
    if (hk === 'e' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].data.kind === 'screen') {
        e.preventDefault();
        setHtmlReading(false);
        setHtmlId(selected[0].id);
        return;
      }
    }
    if ((hk === 'v' || hk === 'r' || hk === 'e') && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].data.kind === 'notes') {
        e.preventDefault();
        setInfoReading(hk !== 'e');
        setInfoId(selected[0].id);
        return;
      }
      if (hk === 'v') return;
    }
    if (e.key.toLowerCase() === 'g' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].data.copyOf) {
        e.preventDefault();
        goToOriginal(selected[0].id);
      }
      return;
    }
    if (e.key.toLowerCase() === 'a' && !e.shiftKey) {
      const selected = getNodes().filter((n) => n.selected);
      if (selected.length === 1 && selected[0].data.kind === 'specifications') {
        e.preventDefault();
        setScenarioEdit({ nodeId: selected[0].id, scenarioId: null });
      }
      return;
    }
    // Shift+A starts a modeling task for the active selection.
    if (e.shiftKey && e.key.toLowerCase() === 'a') {
      if (overview) return;
      const ns = getNodes();
      const selected = ns.filter((n) => n.selected);
      const selectedEdges = getEdges().some((edge) => edge.selected);
      if (selectedSliceId && selectedCell?.sliceId === selectedSliceId) {
        e.preventDefault();
        openModelingTask({ type: 'slice', chapterId: selectedCell.chapterId, sliceId: selectedSliceId });
      } else if (selected.length === 1 && selected[0].type === 'sticky') {
        const cell = cellOfElement(ns, selected[0]);
        if (!cell) return;
        e.preventDefault();
        openModelingTask({ type: 'element', ...cell, elementId: selected[0].id });
      } else if (selected.length === 1 && selected[0].type === 'chapter') {
        e.preventDefault();
        openModelingTask({ type: 'chapter', chapterId: selected[0].id });
      } else if (selected.length === 0 && !selectedEdges && selectedCell && cellElements(ns, selectedCell).length === 0) {
        e.preventDefault();
        openModelingTask({ type: 'cell', ...selectedCell });
      } else if (selected.length === 0 && !selectedEdges && !selectedCell && filterId) {
        e.preventDefault();
        openModelingTask({ type: 'context', contextId: filterId });
      }
      return;
    }
    if (!selectedCell) return;
    if (e.key === '+') {
      e.preventDefault();
      addSliceAfter(selectedCell.sliceId);
      return;
    }
    if (e.shiftKey && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      setNodes((ns) =>
        ns.map((n) => {
          if (n.id !== selectedCell.sliceId) return n;
          const { flowEnd, ...rest } = n.data;
          return { ...n, data: flowEnd ? rest : { ...rest, flowEnd: true } };
        })
      );
      return;
    }
    if (e.shiftKey && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      setInfoReading(false);
      setInfoId(selectedCell.sliceId);
      return;
    }
    if (step) {
      e.preventDefault();
      if (moveKey) {
        moveSlice(selectedCell.sliceId, step[1]);
        return;
      }
      if (e.shiftKey) {
        resizeSlice(selectedCell.sliceId, step[1] * GRID);
        return;
      }
      const ns = getNodes();
      const lanes = lanesOf(ns, selectedCell.chapterId);
      const cols = slices(ns, selectedCell.chapterId);
      const row = lanes.findIndex((l) => l.id === selectedCell.laneId) + step[0];
      const col = cols.findIndex((s) => s.id === selectedCell.sliceId) + step[1];
      if (lanes[row] && cols[col]) {
        chooseCell({ ...selectedCell, laneId: lanes[row].id, sliceId: cols[col].id });
      }
      return;
    }
    const kind = kindOfKey(e.key.toLowerCase(), getNodes().find((n) => n.id === selectedCell.laneId)?.data.type);
    if (kind) {
      e.preventDefault();
      addSticky(kind);
    } else if (e.key === 'Enter' && t.tagName !== 'BUTTON') {
      const ns = getNodes();
      const selectedNodes = ns.filter((n) => n.selected);
      if (selectedNodes.length === 1 && selectedNodes[0].data.kind === 'notes') {
        e.preventDefault();
        setInfoReading(false);
        setInfoId(selectedNodes[0].id);
        return;
      }
      const lane = ns.find((n) => n.id === selectedCell.laneId);
      const first = (membersOf(ns).get(selectedCell.sliceId) ?? [])
        .filter((n) => {
          const mid = n.position.y + stickyH(n) / 2;
          return !n.data.copyOf && !['specifications', 'notes'].includes(n.data.kind) && lane && mid >= lane.position.y && mid < lane.position.y + lane.data.height;
        })
        .sort((a, b) => a.position.x - b.position.x)[0];
      if (first) {
        e.preventDefault();
        setTitleEditId(first.id);
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      // One press does one thing, so deleting the last element never goes on to ask about the slice.
      if (e.repeat) return;
      if (e.shiftKey) {
        removeSlice(selectedCell.sliceId, true);
        return;
      }
      const gone = new Set(getNodes().filter((n) => n.selected && n.type === 'sticky').map((n) => n.id));
      if (gone.size) {
        if (!confirmCopies(getNodes(), gone)) return;
        setNodes((ns) => removeInheritedFieldsFromElements(ns, gone).filter((n) => !gone.has(n.id)));
        setEdges((es) => es.filter((x) => !gone.has(x.source) && !gone.has(x.target)));
        return;
      }
      removeCellElements(selectedCell);
    } else if (e.key === 'Escape') {
      setSelectedCell(null);
      setSelectedSliceId(null);
      setNodes((ns) => selectOnly(ns, null));
    }
  };

  // Selects the Cell under the click, or clears the selection when it is outside every Cell.
  const selectCellAt = (e) => {
    const cell = cellAt(getNodes(), screenToFlowPosition({ x: e.clientX, y: e.clientY }), hiddenChapters);
    if (cell) {
      chooseCell(cell);
      setActiveId(cell.chapterId);
    } else {
      setSelectedCell(null);
      setSelectedSliceId(null);
      setHeaderSliceId(null);
    }
  };

  // R5a.13: an enlarged Screen still targets its own Cell, not the Cell under its preview.
  const openCellMenu = (e, node) => {
    if (overview || scenarioOpen.current || helpOpen || modelingTarget) return;
    if (node && !['sticky', 'lane'].includes(node.type)) return;
    const ns = getNodes();
    const element = node?.type === 'sticky' ? node : null;
    const cell = element
      ? cellOfElement(ns, element)
      : cellAt(ns, screenToFlowPosition({ x: e.clientX, y: e.clientY }), hiddenChapters);
    if (!cell || hiddenChapters.has(cell.chapterId)) return;
    e.preventDefault();
    e.stopPropagation();
    if (element) {
      setSelectedSliceId(null);
      setSelectedCell(cell);
      setNodes((current) => selectOnly(current, element.id));
    } else chooseCell(cell);
    setActiveId(cell.chapterId);
    setCellMenu({ cell, elementId: element?.id, x: e.clientX, y: e.clientY });
  };

  const openModelingTask = (scope) => {
    if (scope.type === 'context') {
      const context = contexts.find((item) => item.id === scope.contextId);
      if (context) setModelingTarget({ scope, label: context.name });
      return;
    }
    const chapter = nodes.find((node) => node.id === scope.chapterId);
    const context = contexts.find((item) => item.id === chapter.data.context);
    const slice = nodes.find((node) => node.id === scope.sliceId);
    const lane = nodes.find((node) => node.id === scope.laneId);
    const element = nodes.find((node) => node.id === scope.elementId);
    const label = [
      context.name, chapter.data.name, slice?.data.name, lane && (lane.data.name || lane.data.type),
      element && (element.data.name || KINDS[element.data.kind].label),
    ].filter(Boolean).join(' / ');
    setModelingTarget({ scope, label });
  };

  // Where the dragged elements were when the drag began, so a drop over no Cell can undo the move.
  const dragOrigin = useRef(new Map());
  const rememberDrag = (dragged) => {
    const current = new Map(getNodes().map((n) => [n.id, n]));
    dragOrigin.current = new Map(
      dragged
        .filter((n) => n.type === 'sticky')
        .map((n) => {
          const { parentId, position } = current.get(n.id) ?? n;
          return [n.id, { parentId, position: { ...position } }];
        })
    );
  };
  const dropDragged = (dragged) => {
    const ids = new Set(dragged.map((n) => n.id));
    setNodes((ns) =>
      centerStickies(settleStickies(adoptStickies(ns, ids, dragOrigin.current, hiddenChapters), ids), ids)
    );
  };

  const menuLane = cellMenu && nodes.find((n) => n.id === cellMenu.cell.laneId);
  const menuSlice = cellMenu && nodes.find((n) => n.id === cellMenu.cell.sliceId);
  const menuElements = cellMenu ? cellElements(nodes, cellMenu.cell) : [];
  const menuPasteElement = clipboard.current && nodes.find((n) => n.id === clipboard.current);
  const menuCellFull = !!(menuLane && menuSlice && cellIsFull(nodes, menuLane, menuSlice));
  const menuAllowsCopy = !!menuLane && Object.keys(KINDS).some((kind) => isCopyableKind(kind) && laneAllows(menuLane, kind));
  const menuCanAddCopy = !!(menuAllowsCopy && menuSlice && !menuCellFull);
  const menuAddCopyDisabledReason = menuLane && menuSlice
    ? !menuAllowsCopy
      ? 'This lane cannot hold a copyable element'
      : menuCellFull
        ? 'This Spec Cell already has an element'
        : undefined
    : undefined;
  const menuCanPaste = !!menuPasteElement;
  const menuPasteEnabled = !!(
    menuPasteElement &&
    menuLane &&
    menuSlice &&
    laneAllows(menuLane, menuPasteElement.data.kind) &&
    !menuCellFull
  );
  const menuPasteDisabledReason = menuPasteElement && menuLane && menuSlice
    ? !laneAllows(menuLane, menuPasteElement.data.kind)
      ? 'This lane cannot hold this element'
      : menuCellFull
        ? 'This Spec Cell already has an element'
        : undefined
    : undefined;
  const menuVisible = !!(cellMenu && menuLane && menuSlice &&
    selectedCell?.laneId === menuLane.id && selectedCell?.sliceId === menuSlice.id &&
    menuLane.parentId === cellMenu.cell.chapterId && menuSlice.parentId === cellMenu.cell.chapterId &&
    !hiddenChapters.has(cellMenu.cell.chapterId) && !overview && !scenarioOpen.current && !helpOpen &&
    (!cellMenu.elementId || nodes.some((n) => n.id === cellMenu.elementId)));
  useEffect(() => {
    if (cellMenu && !menuVisible) closeCellMenu();
  }, [cellMenu, menuVisible, closeCellMenu]);

  return (
    <div className={`app${overview ? ' overview' : ''}`}>
      <header ref={headerRef} className="toolbar">
        <div className="toolbar-context keep" role="group" aria-label="Board and Context">
        <strong className="toolbar-brand" title="Event Modeling Board">Event Modeling Board</strong>
        <select
          className="context-filter"
          value={filterId}
          onChange={(e) =>
            e.target.value === NEW_CONTEXT ? addContext() : setContextFilter(e.target.value)
          }
          title="Show only the Chapters of one Context"
          aria-label="Context filter"
        >
          <option value="" hidden>All contexts</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NEW_CONTEXT}>+ New context...</option>
        </select>
        <ToolbarMenu
          label="Context actions"
          open={toolbarMenu === 'context'}
          onToggle={() => setToolbarMenu((open) => open === 'context' ? null : 'context')}
          onClose={closeToolbarMenu}
        >
        <button
          className="edit-action"
          onClick={() => openModelingTask({ type: 'context', contextId: filterId })}
          disabled={!filterId}
          title={filterId
            ? 'Agent Task for the selected Context (Shift+A)'
            : 'Agent Task for the selected Context (choose a Context first; Shift+A has no Context target for All contexts)'}
          aria-label="Agent Task for the selected Context"
        >
          <AgentTaskIcon />
          Agent Task
        </button>
        <button
          className="edit-action"
          onClick={() => renameContext(filterId)}
          disabled={!filterId}
          title={filterId ? 'Rename the selected context' : 'Rename the selected context (choose a context first)'}
          aria-label="Rename context"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M2 14l.8-3.2L11 2.6l2.4 2.4-8.2 8.2L2 14zM9.6 4l2.4 2.4" />
          </svg>
          Rename context
        </button>
        <button
          className={`context-info${contexts.some((c) => c.id === filterId && c.info) ? ' has-info' : ''}`}
          onClick={() => setContextInfoId(filterId)}
          disabled={!filterId}
          title={filterId ? 'Info of the selected context' : 'Info of the selected context (choose a context first)'}
          aria-label="Context info"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" />
            <path d="M8 7.2V11.5" />
            <circle cx="8" cy="4.8" r="0.4" />
          </svg>
          Context info
        </button>
        <button
          className="edit-action danger"
          onClick={() => removeContext(filterId)}
          disabled={!filterId || filterId === contexts[0]?.id}
          title={
            filterId && filterId !== contexts[0]?.id
              ? 'Delete the selected context (its Chapters move to the Default)'
              : 'Delete the selected context (choose a context other than the Default first)'
          }
          aria-label="Delete context"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" />
          </svg>
          Delete context
        </button>
        </ToolbarMenu>
        </div>
        <div className="toolbar-edit keep" role="group" aria-label="Editing">
        <button className="history-button edit-action" onClick={undo} disabled={!hist.undo} title="Undo (Ctrl+Z)" aria-label="Undo">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3L2 7l4 4M2 7h7a4 4 0 0 1 4 4v2" />
          </svg>
        </button>
        <button className="history-button edit-action" onClick={redo} disabled={!hist.redo} title="Redo (Ctrl+Y)" aria-label="Redo">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 3l4 4-4 4M14 7H7a4 4 0 0 0-4 4v2" />
          </svg>
        </button>
        <button className="chip chapter-btn edit-action" onClick={addChapter} title="Add a new Chapter">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
          Chapter
        </button>
        </div>
        <div className="spacer toolbar-agents keep">
          <AgentIcons agents={agents} onStop={removeAgent} />
        </div>
        <div className="toolbar-workspace keep" role="group" aria-label="Workspace">
        <div className="toolbar-panels" role="group" aria-label="Panels">
        <button
          ref={tasksButtonRef}
          className="tasks-button labeled"
          onClick={() => setTasksOpen((open) => !open)}
          title={`Human Tasks (${openTaskCount} open)`}
          aria-label={`Human Tasks (${openTaskCount} open)`}
          aria-haspopup="dialog"
          aria-expanded={tasksOpen}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M1.5 4l1.5 1.5L5.5 2.5M7 4h7M1.5 10l1.5 1.5L5.5 8.5M7 10h7M7 14h7" />
          </svg>
          Tasks
          {openTaskCount > 0 && <span className="task-count" aria-hidden="true">{openTaskCount}</span>}
        </button>
        <button
          ref={buildQueueButtonRef}
          className="tasks-button labeled"
          onClick={() => setBuildQueueOpen((open) => !open)}
          title={`Agent cockpit (${activeBuilds} active) (Shift+C)`}
          aria-label={`Agent cockpit (${activeBuilds} active)`}
          aria-keyshortcuts="Shift+C"
          aria-expanded={buildQueueOpen}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 1.2v2M6.6 1.2h2.8" />
            <rect x="2" y="3.2" width="12" height="11" rx="2.2" />
            <path d="M2 8.2H.8M14 8.2h1.2" />
            <path d="M4.3 11.5a3.7 3.7 0 0 1 7.4 0" />
            <path d="M8 11.5l2-2.3" />
            <circle cx="8" cy="11.5" r="0.5" fill="currentColor" />
          </svg>
          Cockpit
          {activeBuilds > 0 && <span className="task-count" aria-hidden="true">{activeBuilds}</span>}
        </button>
        <button
          className="tasks-button labeled"
          onClick={() => {
            setBuildQueueOpen(false);
            if (dockInfoElement) {
              setDismissedInfoId(dockInfoElement.id);
            }
            setAgentChat((chat) => ({ ...chat, open: buildQueueOpen || !!dockInfoElement || !chat.open }));
          }}
          title={`Agent Chat (${activeModelingTasks} active${waitingModelingTasks ? `, ${waitingModelingTasks} waiting for you` : ''})`}
          aria-label={`Agent Chat (${activeModelingTasks} active${waitingModelingTasks ? `, ${waitingModelingTasks} waiting for you` : ''})`}
          aria-expanded={agentChat.open && !dockInfoElement && !buildQueueOpen}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 2.5h11v8h-6l-3.5 3v-3H2.5z" />
          </svg>
          Chat
          <span className="task-counts" aria-hidden="true">
            {waitingModelingTasks > 0 && <span className="task-count waiting">{waitingModelingTasks}</span>}
            {activeModelingTasks > 0 && <span className="task-count">{activeModelingTasks}</span>}
          </span>
        </button>
        </div>
        <div className="toolbar-tools" role="group" aria-label="View and options">
        <button
          className={`hotkeys-btn keep${overview ? ' pressed' : ''}`}
          onClick={() => setOverview((v) => !v)}
          aria-pressed={overview}
          title={overview ? 'Leave the high level view (Ctrl+H)' : 'High level view: read-only, without slice borders and buttons (Ctrl+H)'}
          aria-label="High level view"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
            <path d="M1.5 6.5H14.5M1.5 10H14.5" />
          </svg>
        </button>
        <button
          className="hotkeys-btn search-btn keep"
          onClick={() => setSearch((s) => ({ open: true, tick: s.tick + 1, copyCell: null }))}
          title="Search elements by name (Ctrl+F)"
          aria-label="Search"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="6.5" cy="6.5" r="4.5" />
            <path d="M10 10L14.5 14.5" />
          </svg>
        </button>
        <ToolbarMenu
          label="Board menu"
          open={toolbarMenu === 'board'}
          onToggle={() => setToolbarMenu((open) => open === 'board' ? null : 'board')}
          onClose={closeToolbarMenu}
        >
        <button
          className="global-info"
          onClick={() => setGlobalInfoOpen(true)}
          title="Global info"
          aria-label="Global info"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" />
            <ellipse cx="8" cy="8" rx="2.8" ry="6.5" />
            <path d="M1.5 8h13" />
          </svg>
          Global info
        </button>
        <button
          ref={settingsButtonRef}
          className={settingsOpen ? 'pressed' : undefined}
          onClick={() => setSettingsOpen((open) => !open)}
          title="Settings"
          aria-label="Settings"
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
            <path d="M2 4.5h7M12.5 4.5H14M2 11.5h1.5M7 11.5h7" />
            <circle cx="10.75" cy="4.5" r="1.75" />
            <circle cx="5.25" cy="11.5" r="1.75" />
          </svg>
          Settings
        </button>
        <button onClick={() => setHelpOpen(true)} title="Hotkeys" aria-label="Hotkeys">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <rect x="1" y="3" width="14" height="10" rx="1.5" />
            <path d="M4 6h.01M6.7 6h.01M9.3 6h.01M12 6h.01M4 8.5h.01M6.7 8.5h.01M9.3 8.5h.01M12 8.5h.01M5 11h6" />
          </svg>
          Hotkeys
        </button>
        </ToolbarMenu>
        <button
          className={`hotkeys-btn keep${fullscreen ? ' pressed' : ''}`}
          onClick={toggleFullscreen}
          disabled={!fullscreenAvailable}
          title={fullscreenAvailable
            ? fullscreen ? 'Exit full screen' : 'Full screen'
            : 'Full screen is unavailable in this browser'}
          aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
          aria-pressed={fullscreen}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            {fullscreen ? (
              <path d="M6 1.5V6H1.5M10 1.5V6h4.5M6 14.5V10H1.5M10 14.5V10h4.5" />
            ) : (
              <path d="M1.5 6V1.5H6M10 1.5h4.5V6M14.5 10v4.5H10M6 14.5H1.5V10" />
            )}
          </svg>
        </button>
        </div>
        </div>
      </header>
      <div className="app-body">
      <div
        className="canvas"
        ref={canvasRef}
        onPointerDownCapture={(e) => {
          // Capture the source before React Flow changes selection on mouse-down.
          quickConnection.current = null;
          if (overview || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.button !== 0) return;
          const target = e.target;
          if (!(target instanceof Element) ||
              target.closest('button, input, textarea, select, a, [contenteditable], .react-flow__handle')) return;
          const targetId = target.closest('.react-flow__node')?.getAttribute('data-id');
          const ns = getNodes();
          const selected = ns.filter((n) => n.selected && !n.hidden);
          const clicked = ns.find((n) => n.id === targetId);
          if (selected.length === 1 && selected[0].type === 'sticky' &&
              clicked?.type === 'sticky' && !clicked.hidden && selected[0].id !== clicked.id) {
            quickConnection.current = { source: selected[0].id, target: clicked.id };
          }
        }}
      >
        <HistoryContext.Provider value={historyApi}>
        <BoardActions.Provider value={boardActions}>
        <CopySelection.Provider value={selectedCopyOriginalIds}>
        <ReactFlow
          className={openingFit ? 'board-opening-fit' : undefined}
          nodes={displayNodes}
          edges={hoverDisplayEdges}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onSelectionChange={handleSelectionChange}
          onNodeClick={(e, node) => {
            const connection = quickConnection.current;
            quickConnection.current = null;
            if (!overview && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey &&
                connection?.target === node.id) {
              onConnect(connection);
              setNodes((ns) => selectOnly(ns, node.id));
            }
            // Lanes cover the whole Cell area, so a click on the empty part of a Cell is
            // delivered to a lane node, not to the canvas: treat it as a click on the canvas.
            if (node.type === 'lane') selectCellAt(e);
            else if (node.type === 'slice') focusChapter(node); // its header selects a Cell itself
            else {
              if (node.type === 'sticky') selectCellOf(node.id);
              else {
                setSelectedSliceId(null);
                setSelectedCell(null);
                setHeaderSliceId(null);
              }
              focusChapter(node);
            }
          }}
          onEdgeClick={() => {
            setSelectedSliceId(null);
            setSelectedCell(null);
          }}
          onEdgeMouseEnter={(_, edge) => {
            const source = nodes.find((node) => node.id === edge.source);
            const target = nodes.find((node) => node.id === edge.target);
            if (source?.type === 'sticky' && target?.type === 'sticky') {
              clearTimeout(edgeHoverTimer.current.timer);
              edgeHoverTimer.current = {
                edgeId: edge.id,
                timer: setTimeout(() => {
                  if (edgeHoverTimer.current.edgeId !== edge.id) return;
                  edgeHoverTimer.current = { edgeId: null, timer: null };
                  setHoveredElementEdgeId(edge.id);
                }, HOVER_ACTIVATE_DELAY_MS),
              };
            }
          }}
          onEdgeMouseLeave={(_, edge) => {
            if (edgeHoverTimer.current.edgeId === edge.id) {
              clearTimeout(edgeHoverTimer.current.timer);
              edgeHoverTimer.current = { edgeId: null, timer: null };
            }
            setHoveredElementEdgeId((id) => (id === edge.id ? null : id));
          }}
          onPaneClick={selectCellAt}
          onPaneContextMenu={openCellMenu}
          onNodeContextMenu={openCellMenu}
          onEdgeContextMenu={(e) => openCellMenu(e)}
          onMoveStart={closeCellMenu}
          onNodeDragStart={(_, node, dragged) => {
            historyApi.begin();
            rememberDrag(dragged ?? [node]);
            setSelectedSliceId(null);
            setSelectedCell(null);
            focusChapter(node);
          }}
          onSelectionDragStart={(_, dragged) => {
            historyApi.begin();
            rememberDrag(dragged);
          }}
          onSelectionDragStop={(_, dragged) => {
            dropDragged(dragged);
            historyApi.end();
          }}
          onNodeDragStop={(_, node, dragged) => {
            dropDragged(dragged);
            historyApi.end();
            // After the drop has settled, the element's new Cell is selected.
            setTimeout(() => selectCellOf(node.id), 0);
          }}
          onEdgesChange={onEdgesChange}
          isValidConnection={isValidConnection}
          onConnect={onConnect}
          nodesDraggable={!overview}
          nodesConnectable={!overview}
          edgesReconnectable={!overview}
          defaultViewport={{ x: 20, y: 40, zoom: 0.6 }}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          ariaLabelConfig={{ 'controls.fitView.ariaLabel': 'Fit view (Shift+F)' }}
          snapToGrid
          autoPanOnNodeDrag={false}
          disableKeyboardA11y
          snapGrid={[20, 20]}
          deleteKeyCode={overview || scenarioEdit || fieldsId || htmlId || screenInfo || scenariosViewId || businessRulesId || movieId || selectedCell || cellMenu || modelingTarget ? null : ['Backspace', 'Delete']}
          onBeforeDelete={async ({ nodes: doomed }) => confirmCopies(getNodes(), new Set(doomed.map((n) => n.id)))}
        >
          <CellHighlight cell={overview ? null : selectedCell} />
          <Background gap={20} />
          <Controls showZoom={false} onFitView={fitBoard}>
            <ZoomControlButtons getSelectionBounds={getSelectionBounds} />
            <ControlButton
              title="Fit chapter"
              aria-label="Fit chapter"
              disabled={!active}
              onClick={() => fitChapters([active], 200)}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
                <path d="M2 6h12M5.5 6v7M10.5 6v7" />
              </svg>
            </ControlButton>
            <ControlButton
              className="screen-hover-zoom-toggle"
              title={screenHoverZoom ? 'Disable Screen hover zoom' : 'Enable Screen hover zoom'}
              aria-label="Screen hover zoom"
              aria-pressed={screenHoverZoom}
              onClick={() => setScreenHoverZoom((enabled) => !enabled)}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="6.5" cy="6.5" r="4.5" />
                <path d="M10 10l4 4M6.5 4v5M4 6.5h5" />
              </svg>
            </ControlButton>
            <ControlButton
              className="element-info-toggle"
              title="Disable Element Info Panel"
              aria-label="Disable Element Info Panel"
              aria-pressed={!elementInfoEnabled}
              onClick={() => {
                setElementInfoEnabled((enabled) => !enabled);
                setDismissedInfoId(null);
              }}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
                <path d="M9.5 2.5v11M12 9v2M12 6.5v.5" />
              </svg>
            </ControlButton>
          </Controls>
          <div
            className="minimap-resize"
            title="Resize minimap"
            style={{ right: 7 + miniMapSize.width, bottom: 7 + miniMapSize.height }}
            onPointerDown={startMiniMapResize}
          />
          <MiniMap
            style={miniMapSize}
            pannable
            zoomable
            nodeColor={(n) => (n.type === 'chapter' ? '#1a237e' : 'transparent')}
            nodeStrokeColor={(n) => (n.type === 'chapter' ? '#1a237e' : 'transparent')}
            nodeBorderRadius={0}
            maskStrokeColor="#000"
            maskStrokeWidth={1}
          />
        </ReactFlow>
        </CopySelection.Provider>
        </BoardActions.Provider>
        </HistoryContext.Provider>
      </div>
      {agentChat.open && (
        <AgentChatPanel
          hidden={!!dockInfoElement || buildQueueOpen}
          queue={modelingTasks} agents={agents} alwaysMcp={settings.alwaysMcp} side={agentChat.side} width={agentChat.width}
          onGoTo={goToModelingScope}
          onSide={(side) => setAgentChat((chat) => ({ ...chat, side }))}
          onWidth={(width) => setAgentChat((chat) => ({ ...chat, width }))}
          onClose={() => setAgentChat((chat) => ({ ...chat, open: false }))}
        />
      )}
      {dockInfoElement && !buildQueueOpen && (
        <ElementInfoPanel
          key={dockInfoElement.id}
          element={dockInfoElement}
          original={nodes.find((node) => node.id === dockInfoElement.data.copyOf)}
          side={agentChat.side} width={agentChat.width}
          onSide={(side) => setAgentChat((chat) => ({ ...chat, side }))}
          onWidth={(width) => setAgentChat((chat) => ({ ...chat, width }))}
          onClose={() => setDismissedInfoId(dockInfoElement.id)}
          canEdit={!overview && !dockInfoElement.data.copyOf}
          editingId={dockEditingId}
          onChange={saveDockText}
        />
      )}
      {buildQueueOpen && (
        <AgentCockpit
          chapters={contexts
            .filter((context) => !filterId || context.id === filterId)
            .flatMap((context) => chapters
              .filter((chapter) => chapter.data.context === context.id)
              .map((chapter) => ({
                id: chapter.id,
                contextId: context.id,
                title: filterId ? chapter.data.name : `${context.name} / ${chapter.data.name}`,
                slices: slices(nodes, chapter.id).map((slice) => ({
                  id: slice.id, name: slice.data.name, informational: slice.data.informational === true,
                  fieldWarning: fieldWarningSlices.has(slice.id),
                })),
              })))}
          queue={buildQueue}
          alwaysMcp={settings.alwaysMcp}
          side={agentChat.side}
          width={agentChat.width}
          onWidth={(width) => setAgentChat((chat) => ({ ...chat, width }))}
          onClose={() => {
            setBuildQueueOpen(false);
            buildQueueButtonRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
      </div>
      {menuVisible && (
        <CellMenu
          key={`${cellMenu.cell.sliceId}:${cellMenu.cell.laneId}:${cellMenu.elementId ?? ''}:${cellMenu.x}:${cellMenu.y}`}
          x={cellMenu.x}
          y={cellMenu.y}
          kinds={Object.keys(KINDS).filter((kind) => laneAllows(menuLane, kind))}
          full={menuCellFull}
          canRemove={slices(nodes, cellMenu.cell.chapterId).length > 1}
          canPaste={menuCanPaste}
          pasteEnabled={menuPasteEnabled}
          pasteDisabledReason={menuPasteDisabledReason}
          canAddCopy={menuCanAddCopy}
          addCopyDisabledReason={menuAddCopyDisabledReason}
          laneType={menuLane.data.type}
          onAgentTask={!cellMenu.elementId && menuElements.length === 0 ? () => openModelingTask({
            type: 'cell', ...cellMenu.cell,
          }) : undefined}
          onAdd={(kind) => addSticky(kind, { cell: cellMenu.cell })}
          onAddCopy={() => setSearch((s) => ({ open: true, tick: s.tick + 1, copyCell: cellMenu.cell }))}
          onPaste={pasteCopy}
          onCopyContext={() => copyContext(cellMenu.elementId ? { elementId: cellMenu.elementId } : { sliceId: menuSlice.id })}
          onAddSlice={() => addSliceAfter(menuSlice.id)}
          onRemoveSlice={() => removeSlice(menuSlice.id)}
          onAddLane={(type) => addLaneAfter(menuLane.id, type)}
          onClose={closeCellMenu}
        />
      )}
      {modelingTarget && (
        <ModelingTaskComposer
          target={modelingTarget} agents={agents} alwaysMcp={settings.alwaysMcp}
          onSend={async (task) => { await modelingTasks.add(task); }}
          onClose={() => setModelingTarget(null)}
        />
      )}
      {helpOpen && <HotkeysDialog onClose={() => setHelpOpen(false)} />}
      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onChange={updateSettings}
          buttonRef={settingsButtonRef}
          headerRef={headerRef}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {tasksOpen && (
        <TasksDialog
          contexts={contexts}
          chapters={chapters}
          contextId={filterId}
          buttonRef={tasksButtonRef}
          headerRef={headerRef}
          onSave={saveTask}
          onDelete={deleteTask}
          onGoToChapter={goToTaskChapter}
          onClose={() => setTasksOpen(false)}
        />
      )}
      {search.open && (
        <SearchBox
          key={search.copyCell ? `${search.copyCell.chapterId}:${search.copyCell.laneId}:${search.copyCell.sliceId}` : 'search'}
          items={searchItems}
          focusTick={search.tick}
          showDefaults={!!search.copyCell}
          placeholder={search.copyCell ? 'Search copyable elements by name' : undefined}
          onPick={(id) => {
            if (search.copyCell) {
              addCopyToCell(id, search.copyCell);
              setSearch((s) => ({ ...s, open: false, copyCell: null }));
            } else goToElement(id);
          }}
          onClose={() => setSearch((s) => ({ ...s, open: false, copyCell: null }))}
        />
      )}
      {infoNode && !screenInfo && (
        <InfoDialog
          key={infoNode.id}
          initialReading={infoReading}
          readOnly={overview}
          title={
            infoNode.type === 'sticky' && infoNode.data.kind !== 'notes'
              ? `${KINDS[infoNode.data.kind].label}${infoNode.data.name ? ` — ${infoNode.data.name}` : ''}`
              : infoNode.data.kind === 'notes' ? 'Notes' : `${infoNode.type[0].toUpperCase()}${infoNode.type.slice(1)} — ${infoNode.data.name ?? infoNode.data.label}`
          }
          initial={infoNode.data[infoField] ?? ''}
          onSave={saveInfo}
          onCancel={() => setInfoId(null)}
        />
      )}
      {contextInfo && (
        <InfoDialog
          key={contextInfo.id}
          readOnly={overview}
          title={`Context — ${contextInfo.name}`}
          initial={contextInfo.info ?? ''}
          onSave={saveContextInfo}
          onCancel={() => setContextInfoId(null)}
        />
      )}
      {globalInfoOpen && (
        <InfoDialog
          readOnly={overview}
          title="Global info"
          initial={globalInfo}
          onSave={saveGlobalInfo}
          onCancel={() => setGlobalInfoOpen(false)}
        />
      )}
      {htmlNode && (
        <HtmlDialog
          key={htmlTarget.id}
          initialReading={screenInfo ? infoReading : htmlReading}
          previewOnly={overview}
          readOnly={htmlCopy || overview}
          highlightsReadOnly={overview}
          exclusionsReadOnly={overview}
          title={`Screen${htmlNode.data.name ? ` — ${htmlNode.data.name}` : ''}`}
          initialViews={htmlNode.data.views ?? []}
          initialInfo={htmlNode.data.info ?? ''}
          initialFields={htmlNode.data.fields ?? []}
          parent={parentFields(nodes, edges, htmlNode.id)}
          parentConflicts={parentFieldConflicts(nodes, edges, htmlNode.id)}
          sourceNames={fieldSourceNames}
          initialViewHighlights={htmlTarget.data.viewHighlights ?? {}}
          initialViewMovieStripExclusions={htmlTarget.data.viewMovieStripExclusions ?? {}}
          initialTab={initialHtmlTab}
          onSave={saveHtml}
          onCancel={closeScreen}
        />
      )}
      {fieldsNode && (
        <FieldsDialog
          key={fieldsNode.id}
          title={`Fields — ${KINDS[fieldsNode.data.kind].label}${fieldsNode.data.name ? ` — ${fieldsNode.data.name}` : ''}`}
          initial={fieldsNode.data.fields ?? []}
          parent={parentFields(nodes, edges, fieldsNode.id)}
          parentConflicts={parentFieldConflicts(nodes, edges, fieldsNode.id)}
          sourceNames={fieldSourceNames}
          onSave={saveFields}
          onClose={() => setFieldsId(null)}
        />
      )}
      {scenariosViewNode && (
        <ScenariosView
          scenarios={scenariosViewNode.data.scenarios}
          elements={scenarioViewElements}
          onClose={() => setScenariosViewId(null)}
        />
      )}
      {scenarioNode && (businessRulesId || scenarioEdit?.scenarioId === null || editedScenario) && (
        <ScenarioDialog
          key={`${scenarioNode.id}:${businessRulesId ? 'business-rules' : scenarioEdit.scenarioId}`}
          scenario={editedScenario}
          scenarios={scenarioNode.data.scenarios}
          businessRules={scenarioNode.data.businessRules ?? ''}
          initialBusinessRules={!!businessRulesId}
          candidates={scenarioCandidates}
          stateRead={scenarioSliceInfo.type === 'STATE_READ'}
          onSave={saveScenario}
          onClose={() => {
            setScenarioEdit(null);
            setBusinessRulesId(null);
          }}
        />
      )}
      {movieId && (
        <MovieStrip key={movieId} screens={movieScreens} onClose={() => setMovieId(null)} />
      )}
      {notice && (
        <div className="toast" role="status" title="Click to dismiss" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
    </div>
  );
}

export default function EventModelBoard() {
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  );
}
