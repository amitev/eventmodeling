// Pieces shared by the node components.
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { highlightHtml } from '../../../cli/board/html-highlights.js';
import { useReactFlow } from '@xyflow/react';
import { chapterMetadata, HOVER_ACTIVATE_DELAY_MS, LANE_COLORS, snap, stickyH, stickyW, stretchWidths } from '../model/model.js';
import { HistoryContext } from '../state/history.js';
import { ScreenFrame } from './ScreenFrame.jsx';
import { BoardActions } from '../state/BoardActions.js';
import { AgentTaskIcon } from '../AgentIcons.jsx';
import { useBoardStore } from '../state/flowStore.js';

export function useDelayedHover() {
  const [hovered, setHovered] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    hovered,
    onMouseEnter: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setHovered(true), HOVER_ACTIVATE_DELAY_MS);
    },
    onMouseLeave: () => {
      clearTimeout(timer.current);
      setHovered(false);
    },
  };
}

// Wheel events reach the board except over the vertical scrollbar (R1.2).
export function useScrollbarWheel() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const barWidth = el.offsetWidth - el.clientWidth;
      if (barWidth <= 0) return;
      const rect = el.getBoundingClientRect();
      // Match the scrollbar's layout width to the pointer's zoomed screen coordinates.
      const scaledBarWidth = barWidth * rect.width / el.offsetWidth;
      if (e.clientX >= rect.right - scaledBarWidth) e.stopPropagation();
    };
    el.addEventListener('wheel', onWheel);
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  return ref;
}

export function ColorPicker({ color, onChange, open, onOpenChange, disabled = false, label = 'Lane colour', allowNone = true, floating = false, swatchStyle }) {
  const ref = useRef(null);
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    if (!open || !floating || disabled) return;
    const rect = ref.current.getBoundingClientRect();
    setPosition({ left: Math.max(0, Math.min(rect.left, window.innerWidth - 52)), top: rect.bottom + 6 });
    const close = () => onOpenChange(false);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open, floating, disabled, onOpenChange]);
  useEffect(() => {
    if (!open || disabled) return;
    const close = (event) => {
      if (!ref.current?.contains(event.target)) onOpenChange(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open, disabled, onOpenChange]);
  return (
    <div className="lane-color" ref={ref}>
      <button
        type="button"
        className={`lane-color-btn swatch color-${color}`}
        style={swatchStyle}
        title={label}
        aria-label={`${label}: ${color}`}
        aria-expanded={open && !disabled}
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
      />
      {open && !disabled && (
        <div className={`lane-palette${floating ? ' floating' : ''}`} style={floating ? position : undefined} role="group" aria-label={label}>
          {LANE_COLORS.filter((value) => allowNone || value !== 'none').map((value) => (
            <button
              type="button"
              key={value}
              className={`swatch color-${value}${value === color ? ' current' : ''}`}
              title={value}
              aria-label={value}
              aria-pressed={value === color}
              onClick={() => {
                onChange(value);
                onOpenChange(false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// The nodes inside one parent (a Chapter), straight from the store's parent index. Use it in
// board-store selectors instead of scanning `nodeLookup`.
export const childrenOf = (s, parentId) => s.parentLookup.get(parentId)?.values() ?? [];

const metadataByState = new WeakMap();
export function chapterMetadataOf(state, chapterId) {
  let chapters = metadataByState.get(state);
  if (!chapters) {
    chapters = new Map();
    metadataByState.set(state, chapters);
  }
  if (!chapters.has(chapterId)) chapters.set(chapterId, chapterMetadata(childrenOf(state, chapterId)));
  return chapters.get(chapterId);
}

const widthsByState = new WeakMap();
const widthsByStore = new WeakMap();
export function chapterStretchWidths(state, chapterId) {
  let chapters = widthsByState.get(state);
  if (!chapters) {
    chapters = new Map();
    widthsByState.set(state, chapters);
  }
  if (!chapters.has(chapterId)) {
    let cache = widthsByStore.get(state.nodeLookup);
    if (!cache) {
      cache = new Map();
      widthsByStore.set(state.nodeLookup, cache);
    }
    for (const id of cache.keys()) if (!state.parentLookup.has(id)) cache.delete(id);
    const nodes = Array.from(childrenOf(state, chapterId));
    const geometry = nodes.flatMap((n) => [
      n.id, n.type, n.position.x, n.position.y,
      n.type === 'sticky' ? n.data.kind : undefined,
      n.type === 'sticky' ? stickyW(n) : n.data.width,
      n.type === 'sticky' ? stickyH(n) : n.data.height,
    ]);
    let cached = cache.get(chapterId);
    if (!cached || geometry.length !== cached.geometry.length || geometry.some((value, i) => value !== cached.geometry[i])) {
      cached = { geometry, widths: stretchWidths(nodes) };
      cache.set(chapterId, cached);
    }
    chapters.set(chapterId, cached.widths);
  }
  return chapters.get(chapterId);
}

// Starts a horizontal pointer drag; onMove receives the total delta in flow units.
export function useHorizontalDrag() {
  const zoom = useBoardStore((s) => s.transform[2]);
  const history = useContext(HistoryContext);
  return (e, onMove, onEnd) => {
    history.begin();
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const move = (ev) => onMove((ev.clientX - startX) / zoom);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      onEnd?.();
      history.end();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
}

// Lanes and slices are children of a Chapter, so React Flow cannot drag the Chapter
// from them. This returns a pointer-down handler that moves the Chapter that owns the
// node `nodeId`: snapped to the grid, one undo step, and the Chapter becomes the active
// one. A press that does not move (a click or double-click) is left alone, so renaming
// still works. `skip` lets the caller veto a press (e.g. while editing).
export function useChapterDrag(nodeId, skip) {
  const { setNodes, getNodes } = useReactFlow();
  const zoom = useBoardStore((s) => s.transform[2]);
  const history = useContext(HistoryContext);
  const { activate, clearCell, overview } = useContext(BoardActions);
  return (e) => {
    if (e.button !== 0 || overview) return; // the overview is read-only
    clearCell(); // pressing a header selects something else
    if (e.target.closest('button, input') || skip?.()) return;
    const chapterId = getNodes().find((n) => n.id === nodeId)?.parentId;
    const chapter = getNodes().find((n) => n.id === chapterId);
    if (!chapter) return;
    const start = { ...chapter.position };
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const move = (ev) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        started = true;
        history.begin();
        activate(chapterId);
      }
      const x = snap(start.x + (ev.clientX - sx) / zoom);
      const y = snap(start.y + (ev.clientY - sy) / zoom);
      setNodes((ns) =>
        ns.map((n) => (n.id === chapterId ? { ...n, position: { x, y } } : n))
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (started) history.end();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
}

// The "i" button of a Chapter, lane or slice; filled when the item has info.
export function InfoButton({ id, info, hotkey }) {
  const { openInfo } = useContext(BoardActions);
  return (
    <button
      className={`info-btn nodrag${info ? ' has-info' : ''}`}
      title={`${info ? 'Edit info' : 'Add info'}${hotkey ? ` (${hotkey})` : ''}`}
      aria-label="Info"
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => openInfo(id)}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M5 4.2V9" />
        <circle cx="5" cy="1.6" r="0.3" />
      </svg>
    </button>
  );
}

export function AgentTaskButton({ id, className = 'info-btn' }) {
  const { openModelingTask } = useContext(BoardActions);
  return (
    <button
      type="button"
      className={`${className} nodrag`}
      title="Agent Task (Shift+A)"
      aria-label="Agent Task"
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        openModelingTask(id);
      }}
    >
      <AgentTaskIcon size={10} />
    </button>
  );
}

// The "Fields" button of the element toolbar; filled when the element has fields (R9.2).
export function FieldsButton({ id, has }) {
  const { openFields } = useContext(BoardActions);
  return (
    <button
      className={`info-btn nodrag${has ? ' has-info' : ''}`}
      title="Edit fields (F)"
      aria-label="Fields"
      onClick={(e) => {
        e.stopPropagation();
        openFields(id);
      }}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <path d="M1 2H9M1 5H9M1 8H6" />
      </svg>
    </button>
  );
}

// The field names of an element as a compact list (R9.5); objects show their own fields indented.
export function FieldList({ fields }) {
  return (
    <ul className="field-list">
      {fields.map((f) => (
        <li key={f.name}>
          {f.name}
          {f.fields?.length > 0 && <FieldList fields={f.fields} />}
        </li>
      ))}
    </ul>
  );
}

export function CopyButton({ id }) {
  const { rememberCopy } = useContext(BoardActions);
  return (
    <button
      className="info-btn copy-btn nodrag"
      title="Copy (Ctrl+C)"
      aria-label="Copy"
      onClick={(e) => {
        e.stopPropagation();
        rememberCopy(id);
      }}
    >
      <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="5" y="1" width="8" height="8" rx="1.5" />
        <rect x="1" y="5" width="8" height="8" rx="1.5" />
      </svg>
    </button>
  );
}

// "Copy Context": puts the ids of the Context, Chapter, Slice (and the element, when `elementId` is
// given) in the clipboard; with `chapterId` only the Context and Chapter. `className` is the button style
// of its place (element toolbar, slice header or Chapter handle).
export function CopyContextButton({ elementId, sliceId, chapterId, className = 'info-btn' }) {
  const { copyContext } = useContext(BoardActions);
  return (
    <button
      className={`${className} nodrag`}
      title="Copy Context"
      aria-label="Copy Context"
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        copyContext({ elementId, sliceId, chapterId });
      }}
    >
      <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="2" y="2.5" width="10" height="10" rx="1.5" />
        <rect x="4.5" y="0.8" width="5" height="3" rx="1" fill="currentColor" />
        <path d="M4.5 7.5H9.5M4.5 10H8" />
      </svg>
    </button>
  );
}

// HTML previews fit content; URL previews retain the full-page viewport (R3.8).
export function ScreenPreview({ html, url, isFigmaDesign, title, highlights }) {
  const content = useMemo(() => html ? highlightHtml(html, highlights) : html, [html, highlights]);
  const box = useRef(null);
  const [size, setSize] = useState({ width: 158, height: 118 });
  // The mockup loads when its box first comes near the view, and then stays loaded.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: '300px' }
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    const update = () => el.clientWidth && setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="screen-frame-box">
      {near && (
        <ScreenFrame
          className="screen-frame"
          title={title}
          html={content}
          url={url}
          isFigmaDesign={isFigmaDesign}
          width={size.width}
          height={size.height}
        />
      )}
    </div>
  );
}
