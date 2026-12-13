import { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReactFlow } from '@xyflow/react';
import { LANE_WIDTH, LABEL_ZONE, LANE_TYPES, REQUIRED_LANE_TYPES, nextLaneTypes } from '../model/model.js';
import { BoardActions } from '../state/BoardActions.js';
import { LOW_ZOOM_THRESHOLD, controlVisibilityZoom, useBoardStore } from '../state/flowStore.js';
import { chapterMetadataOf, ColorPicker, InfoButton, useChapterDrag, useDelayedHover } from './parts.jsx';

export function LaneNode({ id, data }) {
  const { setNodes } = useReactFlow();
  const { removeLane, addLaneAfter, overview } = useContext(BoardActions);
  const { hovered, ...hoverHandlers } = useDelayedHover();
  const lowZoom = useBoardStore((s) => s.transform[2] <= LOW_ZOOM_THRESHOLD);
  const showHoverButtons = useBoardStore((s) => s.transform[2] >= controlVisibilityZoom(window.innerWidth));
  // The last lane of a required type (Actor, Interaction, Event) of a Chapter cannot be removed.
  const canRemove = useBoardStore((s) => {
    const count = chapterMetadataOf(s, s.nodeLookup.get(id)?.parentId).laneCounts.get(data.type) ?? 0;
    return !REQUIRED_LANE_TYPES.includes(data.type) || count > 1;
  });
  const sliceColumns = useBoardStore((s) => chapterMetadataOf(s, s.nodeLookup.get(id)?.parentId).sliceColumns);
  // Outline classes: only the top lane draws the Chapter's top edge, the bottom lane its bottom edge.
  const edges = useBoardStore((s) => {
    const me = s.nodeLookup.get(id);
    if (!me) return '';
    const meta = chapterMetadataOf(s, me.parentId);
    const first = me.position.y <= meta.laneTop;
    const last = me.position.y >= meta.laneBottom;
    return `${first ? ' first' : ''}${last ? ' last' : ''}`;
  });
  const [editing, setEditing] = useState(false);
  const [editAt, setEditAt] = useState(null); // where the horizontal name editor goes, in window pixels
  const [picking, setPicking] = useState(false);
  const ref = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!showHoverButtons) setPicking(false);
  }, [showHoverButtons]);

  const setColor = (color) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, color } } : n)));
  };

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const startEditing = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setEditAt({ left: r.left, top: r.top + r.height / 2 });
    setEditing(true);
  };

  const rename = (text) => {
    setEditing(false);
    const label = text.replace(/\s+/g, ' ').trim();
    if (!label) return; // keep the old name rather than leaving the lane unnamed
    setNodes((ns) =>
      ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, label } } : n))
    );
  };

  // Dragging a lane header moves the whole Chapter, like its handle does.
  const startChapterDrag = useChapterDrag(id, () => editing);

  return (
    <div
      className={`lane color-${data.color}${edges}${lowZoom ? ' low-zoom' : ''}`}
      style={{ width: data.width ?? LANE_WIDTH, height: data.height }}
    >
      {sliceColumns.map(({ id: sliceId, left, width }) => (
        <div key={sliceId} className="lane-cell-label" style={{ left, width }}>
          {data.label}
        </div>
      ))}
      <div
        className={`lane-header nodrag nopan${picking ? ' picking' : ''}${hovered ? ' hovered' : ''}`}
        {...hoverHandlers}
        style={{ width: LABEL_ZONE }}
        onPointerDown={startChapterDrag}
      >
        {showHoverButtons && (
          <div className="lane-header-top">
            <InfoButton id={id} info={data.info} />
            <ColorPicker color={data.color} onChange={setColor} open={picking} onOpenChange={setPicking} />
            {canRemove && (
              <button
                className="lane-remove"
                title="Remove lane"
                aria-label="Remove lane"
                onClick={() => removeLane(id)}
              />
            )}
          </div>
        )}
        {/* Edited in a horizontal input floating over the header: the label column is too narrow for it. */}
        <span
          ref={ref}
          className="lane-label"
          title={editing ? undefined : `${data.label === LANE_TYPES[data.type].label ? '' : `${data.label}, `}${LANE_TYPES[data.type].label} lane`}
          onDoubleClick={overview ? undefined : startEditing}
        >
          {data.label}
        </span>
        {editing &&
          createPortal(
            <input
              ref={inputRef}
              className="lane-name-input"
              style={{ left: editAt.left, top: editAt.top }}
              defaultValue={data.label}
              spellCheck={false}
              onBlur={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />,
            document.body
          )}
        {showHoverButtons && (
          <div className="lane-header-bottom">
            <button
              className="lane-add"
              title={`Add lane below: ${LANE_TYPES[data.type].label}`}
              aria-label={`Add lane below: ${LANE_TYPES[data.type].label}`}
              onClick={() => addLaneAfter(id, data.type)}
            />
            {nextLaneTypes(data.type).map((t) => (
              <button
                key={t}
                className="lane-letter"
                title={`Add lane below: ${LANE_TYPES[t].label}`}
                aria-label={`Add lane below: ${LANE_TYPES[t].label}`}
                onClick={() => addLaneAfter(id, t)}
              >
                {LANE_TYPES[t].letter}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
