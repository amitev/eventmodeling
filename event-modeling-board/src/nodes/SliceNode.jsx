import { useContext, useEffect, useRef, useState } from 'react';
import { Handle, Position, useReactFlow } from '@xyflow/react';
import {
  SLICE_HEADER,
  SLICE_MIN_X,
  snap,
  slices,
  lanesOf,
  setSliceWidth,
  minSliceWidth,
  layoutSlices,
  settleStickies,
  centerStickies,
  membersOf,
  sliceType,
  stickyH,
} from '../model/model.js';
import { cleanName, filterNameInput } from '../model/names.js';
import { HistoryContext } from '../state/history.js';
import { BoardActions } from '../state/BoardActions.js';
import { LOW_ZOOM_THRESHOLD, controlVisibilityZoom, useBoardStore } from '../state/flowStore.js';
import { AgentTaskButton, chapterMetadataOf, CopyContextButton, InfoButton, useChapterDrag, useDelayedHover, useHorizontalDrag } from './parts.jsx';

// A slice is a vertical band across all lanes: one end-to-end piece of behavior. Clicking its
// header selects it (its info shows in the dock); dragging the header moves the Chapter,
// double-clicking renames it, and the grip reorders it.
export function SliceNode({ id, data }) {
  const { setNodes, getNodes } = useReactFlow();
  const startDrag = useHorizontalDrag();
  const { hovered, ...hoverHandlers } = useDelayedHover();
  const [editing, setEditing] = useState(false);
  const ref = useRef(null);
  const zoom = useBoardStore((s) => s.transform[2]);
  // The last slice of a Chapter cannot be deleted.
  const canRemove = useBoardStore((s) => chapterMetadataOf(s, s.nodeLookup.get(id)?.parentId).sliceCount > 1);
  const lowZoom = zoom <= LOW_ZOOM_THRESHOLD;
  const isFirst = useBoardStore((s) => s.nodeLookup.get(id)?.position.x === SLICE_MIN_X);
  // The last slice of a Chapter has no right border: the Chapter outline is there.
  const isLast = useBoardStore((s) => {
    const me = s.nodeLookup.get(id);
    return !me || me.position.x >= chapterMetadataOf(s, me.parentId).lastSliceX;
  });
  const lanesHeight = useBoardStore((s) => chapterMetadataOf(s, s.nodeLookup.get(id)?.parentId).lanesHeight);
  const showConnections = !lowZoom;

  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);

  const update = (patch) =>
    setNodes((ns) =>
      ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
    );

  // A Flow end slice carries `flowEnd: true`; the field is removed when the mark is removed.
  const toggleFlowEnd = () =>
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== id) return n;
        const { flowEnd, ...rest } = n.data;
        return { ...n, data: flowEnd ? rest : { ...rest, flowEnd: true } };
      })
    );

  const toggleInformational = () =>
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== id) return n;
        const { informational, ...rest } = n.data;
        return { ...n, data: informational ? rest : { ...rest, informational: true } };
      })
    );

  const nameFromElements = () => {
    const ns = getNodes();
    const me = ns.find((n) => n.id === id);
    if (!me) return;
    const laneList = lanesOf(ns, me.parentId);
    const elements = membersOf(ns).get(id) ?? [];
    const type = sliceType(
      elements.map((n) => {
        const mid = n.position.y + stickyH(n) / 2;
        const lane = laneList.find(
          (l) => mid >= l.position.y && mid < l.position.y + l.data.height
        );
        return { kind: n.data.kind, lane: lane?.data.type };
      })
    );
    const sourceKind = {
      STATE_CHANGE: 'command',
      STATE_READ: 'read_model',
      AUTOMATION: 'processor',
      TRANSLATION: 'processor',
    }[type];
    // A slice holding just one Screen takes its name.
    const lone = elements.length === 1 && elements[0].data.kind === 'screen';
    if (!sourceKind && !lone) return;
    const sources = lone ? elements : elements.filter((n) => n.data.kind === sourceKind);
    if (sources.length !== 1) return;
    const source = sources[0];
    const sourceName = source.data.copyOf
      ? ns.find((n) => n.id === source.data.copyOf)?.data.name
      : source.data.name;
    if (!sourceName || sourceName === data.name) return;
    update({ name: sourceName });
  };

  // Dragging a slice header moves the whole Chapter (R1.10); a slice is reordered with the grip
  // at the right end of its header, live (R5.8): the others shift as it passes them, with their
  // elements; the slice and its elements settle in the new place on release.
  const startChapterDrag = useChapterDrag(id, () => editing);
  const history = useContext(HistoryContext);
  const [lift, setLift] = useState(null); // while dragging: how far the header is from its place, in px
  const { addSliceAfter, removeSlice, activate, compactChapter, selectSlice, headerSliceId, overview } = useContext(BoardActions);
  const pressAt = useRef(null);
  const showHoverButtons = zoom >= controlVisibilityZoom(window.innerWidth);

  const startReorder = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const base = getNodes();
    const me = base.find((n) => n.id === id);
    if (!me) return;
    const ss = slices(base, me.parentId);
    if (ss.length < 2) return;
    const others = ss.filter((s) => s.id !== id);
    const centre = (s) => s.position.x + s.data.width / 2;
    const startX = e.clientX;
    let started = false;
    const move = (ev) => {
      if (!started) {
        if (Math.abs(ev.clientX - startX) < 4) return;
        started = true;
        history.begin();
        activate(me.parentId);
      }
      const dx = (ev.clientX - startX) / zoom;
      // Where it goes: after the other slices whose (original) centre is left of its centre.
      const index = others.filter((s) => centre(s) < centre(me) + dx).length;
      const order = [...others];
      order.splice(index, 0, me);
      const rank = new Map(order.map((s, i) => [s.id, i]));
      const placed = order.slice(0, index).reduce((sum, s) => sum + s.data.width, SLICE_MIN_X);
      setLift(dx - (placed - me.position.x));
      // The layout orders slices by position: give them their new ranks, it packs them.
      setNodes(
        layoutSlices(
          base.map((n) => (rank.has(n.id) ? { ...n, position: { ...n.position, x: rank.get(n.id) } } : n)),
          base
        )
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (started) {
        setLift(null);
        history.end();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Each drag is computed from a snapshot taken at pointer-down, so the following
  // slices, their elements and a grown Chapter follow the edge both ways.
  const resizeRight = (e) => {
    const base = getNodes();
    const me = base.find((n) => n.id === id);
    const minWidth = minSliceWidth(base, me);
    const startW = data.width;
    startDrag(
      e,
      (dx) => {
        const width = Math.max(minWidth, snap(startW + dx));
        setNodes(layoutSlices(setSliceWidth(base, id, width), base));
      },
      () => setNodes((ns) => centerStickies(settleStickies(ns)))
    );
  };

  return (
    <div
      className={`slice${isFirst ? ' first' : ''}${isLast ? ' last' : ''}${data.flowEnd ? ' flow-end' : ''}${lowZoom ? ' low-zoom' : ''}${lift !== null ? ' dragging' : ''}`}
      style={{ width: data.width, height: SLICE_HEADER + lanesHeight, ...(lift !== null ? { transform: `translateX(${lift}px)` } : {}) }}
    >
      <div style={{ display: 'contents', visibility: showConnections ? 'visible' : 'hidden' }}>
        <Handle
          type="source"
          position={Position.Bottom}
          className="chapter-port slice-port"
          title="Connect this slice to another Chapter"
        />
      </div>
      <div
        className={`slice-header nodrag nopan${editing ? ' editing' : ''}${hovered ? ' hovered' : ''}${headerSliceId === id ? ' selected' : ''}`}
        {...hoverHandlers}
        title={data.name}
        onPointerDown={(e) => {
          pressAt.current = { x: e.clientX, y: e.clientY };
          startChapterDrag(e);
        }}
        onClick={(e) => {
          const press = pressAt.current;
          if (overview || editing || e.target.closest('button, input')) return;
          if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 4) return; // a Chapter drag
          selectSlice(id, getNodes().find((n) => n.id === id)?.parentId);
        }}
        onDoubleClick={() => setEditing(true)}
      >
        <div className="slice-title">
          {editing ? (
            <input
              ref={ref}
              className="nodrag"
              defaultValue={data.name}
              onChange={(e) => filterNameInput(e.target)}
              onBlur={(e) => {
                setEditing(false);
                const name = cleanName(e.target.value);
                if (name) update({ name }); // an empty or unusable name keeps the old one
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
              }}
            />
          ) : (
            <span className="slice-name">{data.name}</span>
          )}
        </div>
        {showHoverButtons && <div className="slice-actions">
          <AgentTaskButton id={id} className="slice-add" />
          <CopyContextButton sliceId={id} className="slice-add" />
          <InfoButton id={id} info={data.info} hotkey="Shift+I with a Cell of this slice selected" />
          <button
            className="slice-add slice-auto-name nodrag"
            title="Name from slice elements"
            aria-label="Name from slice elements"
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={nameFromElements}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M1.5 8.5L7.2 2.8M6.3 1.7L7.4 2.8M7.7 1.1L8.9 2.3M7.8 3.2L8.9 4.3" />
            </svg>
          </button>
          <button
            type="button"
            className="slice-add nodrag"
            title="Compact this slice"
            aria-label="Compact this slice"
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => compactChapter(getNodes().find((n) => n.id === id).parentId, id)}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M0.5 5H9.5M2.5 3L0.5 5L2.5 7M7.5 3L9.5 5L7.5 7" />
            </svg>
          </button>
          <button
            className={`slice-add nodrag${data.flowEnd ? ' active' : ''}`}
            title={data.flowEnd ? 'Flow end: remove the mark (Shift+E)' : 'Flow end: mark this slice as the end of a flow, e.g. to separate use cases in one Chapter without a new Chapter (Shift+E)'}
            aria-label="Flow end"
            aria-pressed={!!data.flowEnd}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => toggleFlowEnd()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="2.4">
              <path d="M5 1.2V8.8" />
            </svg>
          </button>
          <button
            type="button"
            className={`slice-add nodrag${data.informational ? ' active' : ''}`}
            title={data.informational ? 'Informational: remove the mark' : 'Mark as informational'}
            aria-label="Informational"
            aria-pressed={!!data.informational}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={toggleInformational}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
              <circle cx="5" cy="5" r="4" />
              <path d="M5 4.5v2.8" />
              <circle cx="5" cy="2.8" r="0.5" fill="currentColor" stroke="none" />
            </svg>
          </button>
          <button
            className="slice-add nodrag"
            title="Add a slice right after this one (+)"
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => addSliceAfter(id)}
            aria-label="Add a slice right after this one"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.6">
              <path d="M0 5H10M5 0V10" />
            </svg>
          </button>
          {canRemove && (
            <button
              className="slice-add slice-remove nodrag"
              title="Delete this slice (Shift+Delete with a Cell of it selected)"
              aria-label="Delete this slice"
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => removeSlice(id)}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.6">
                <path d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5" />
              </svg>
            </button>
          )}
          <button
            className="slice-add slice-grip nodrag"
            title="Move the slice"
            aria-label="Move the slice"
            onPointerDown={startReorder}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="2" r="1" />
              <circle cx="7" cy="2" r="1" />
              <circle cx="3" cy="5" r="1" />
              <circle cx="7" cy="5" r="1" />
              <circle cx="3" cy="8" r="1" />
              <circle cx="7" cy="8" r="1" />
            </svg>
          </button>
        </div>}
      </div>
      <div
        className="resize-handle slice-handle right nodrag nopan"
        title="Resize (Shift+← / Shift+→ with a Cell of this slice selected)"
        onPointerDown={resizeRight}
      />
    </div>
  );
}
