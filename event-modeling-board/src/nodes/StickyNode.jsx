import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Handle, NodeToolbar, Position, useReactFlow } from '@xyflow/react';
import { DEFAULT_PROCESSOR_ICON, KINDS, PROCESSOR_ICONS, isCopyableKind, kindW } from '../model/model.js';
import { fieldsOf, hasFields, mergeFields } from '../model/fields.js';
import { ensureFieldIds, trackInheritedFields } from '../../../cli/board/field-inheritance.js';
import { ScenariosCard } from '../scenarios/Scenarios.jsx';
import { NotesCard } from './Notes.jsx';
import { BoardActions, CopySelection } from '../state/BoardActions.js';
import { LOW_ZOOM_THRESHOLD, useBoardStore } from '../state/flowStore.js';
import { AgentTaskButton, chapterStretchWidths, CopyButton, CopyContextButton, FieldList, FieldsButton, InfoButton, ScreenPreview } from './parts.jsx';
import { ProcessorIcon } from '../ProcessorIcon.jsx';
import { defaultScreenView } from '../model/mockup.js';
import { screenViewHighlights } from '../../../cli/board/screen-views.js';

const ZOOM_DELAY_MS = 300;

export function StickyNode({ id, data, selected }) {
  const { getEdges, setNodes } = useReactFlow();
  const [editingTitle, setEditingTitle] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const iconMenuRef = useRef(null);
  const iconButtonRef = useRef(null);
  // A Screen with a mockup grows only after the mouse stayed over it for ZOOM_DELAY_MS (R3.10a).
  const [grown, setGrown] = useState(false);
  const growTimer = useRef(null);
  const stopGrowing = () => {
    clearTimeout(growTimer.current);
    setGrown(false);
  };
  const startGrowing = () => {
    clearTimeout(growTimer.current);
    growTimer.current = setTimeout(() => setGrown(true), ZOOM_DELAY_MS);
  };
  useEffect(() => () => clearTimeout(growTimer.current), []);
  const titleRef = useRef(null);

  useEffect(() => {
    if (editingTitle) titleRef.current?.select();
  }, [editingTitle]);

  const isScreen = data.kind === 'screen';
  const compact = useBoardStore((s) => {
    const shownData = data.copyOf ? s.nodeLookup.get(data.copyOf)?.data : data;
    const compactKind = data.kind === 'command' || data.kind === 'event' || data.kind === 'read_model';
    const view = shownData && defaultScreenView(shownData);
    const emptyScreen = data.kind === 'screen' && !view?.html && !view?.url;
    const compactThreshold = window.innerWidth > 2200 ? 0.7 : 0.6;
    return (compactKind || emptyScreen) && s.transform[2] < compactThreshold;
  });
  const lowZoom = useBoardStore((s) => s.transform[2] <= LOW_ZOOM_THRESHOLD);
  // The shown width: Specifications and Notes stretch to fill the slice when alone in their Cell.
  const width = useBoardStore((s) => {
    const me = s.nodeLookup.get(id);
    return me && KINDS[data.kind]?.stretch ? chapterStretchWidths(s, me.parentId).get(id) ?? kindW(data.kind) : kindW(data.kind);
  });
  const { titleEditId, clearTitleEdit, editScenario, viewScenarios, openBusinessRules, newScenarioId, openInfo, openHtml, viewHtml, readInfo, goToOriginal, overview, screenHoverZoom } = useContext(BoardActions);
  useEffect(() => {
    if (!screenHoverZoom) {
      clearTimeout(growTimer.current);
      setGrown(false);
    }
  }, [screenHoverZoom]);
  const selectedCopyOriginalIds = useContext(CopySelection);
  const isOriginalOfSelectedCopy = selectedCopyOriginalIds.has(id);

  useEffect(() => {
    if (!selected || overview) setPickingIcon(false);
  }, [selected, overview]);

  useEffect(() => {
    if (!pickingIcon) return;
    const close = (e) => {
      if (!iconMenuRef.current?.contains(e.target)) setPickingIcon(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [pickingIcon]);

  // A linked copy shows its original's content, live, and cannot be edited (R3.22).
  const isCopy = !!data.copyOf;
  const original = useBoardStore((s) => (data.copyOf ? s.nodeLookup.get(data.copyOf) : undefined));
  const shown = isCopy ? { ...(original?.data ?? {}), kind: data.kind, copyOf: data.copyOf } : data;
  const screenView = defaultScreenView(shown);
  const fieldSourceKind = isScreen ? 'command' : data.kind === 'command' ? 'event' : null;
  const fieldSourceLabel = fieldSourceKind ? KINDS[fieldSourceKind].label : '';
  const hasConnectedFields = useBoardStore((s) => !!fieldSourceKind && !isCopy && selected && s.edges.some((edge) => {
    const source = edge.source === id ? s.nodeLookup.get(edge.target) : null;
    return source?.data.kind === fieldSourceKind && fieldsOf(s.nodeLookup, source).length > 0;
  }));
  const copyConnectedFields = () => setNodes((ns) => {
    const byId = new Map(ns.map((n) => [n.id, n]));
    const sourceFields = new Map();
    const incoming = getEdges().flatMap((edge) => {
      const source = edge.source === id ? byId.get(edge.target) : null;
      if (source?.data.kind !== fieldSourceKind) return [];
      const sourceId = source.data.copyOf ?? source.id;
      const fields = ensureFieldIds(fieldsOf(byId, source));
      sourceFields.set(sourceId, fields);
      return trackInheritedFields(fields, sourceId);
    });
    if (!incoming.length) return ns;
    return ns.map((n) => {
      if (sourceFields.has(n.id)) return { ...n, data: { ...n.data, fields: sourceFields.get(n.id) } };
      return n.id === id
        ? { ...n, data: { ...n.data, fields: mergeFields(n.data.fields, incoming) } }
        : n;
    });
  });

  // The fields scroll in the fixed-height body (R3.6c). `nowheel` makes the wheel scroll them, not zoom the board,
  // only while the element is selected.
  const bodyRef = useRef(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    setScrolls(!!el && el.scrollHeight > el.clientHeight);
  }, [shown.fields, compact]);

  useEffect(() => {
    if (titleEditId !== id) return;
    if (!lowZoom) setEditingTitle(true);
    clearTitleEdit();
  }, [titleEditId, id, clearTitleEdit, lowZoom]);

  useLayoutEffect(() => {
    if (lowZoom && editingTitle) titleRef.current?.blur();
  }, [lowZoom, editingTitle]);

  const update = (patch) =>
    setNodes((ns) =>
      ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
    );

  const commitTitle = (name) => {
    setEditingTitle(false);
    update({ name: name.trim() });
  };

  // The toolbar starts with Agent Task, Copy Context and Info, then other actions where they
  // apply. It grows with zoom-in, from 24px buttons up to 28px (R1c.1a). A linked copy
  // (R3.22) has Screen content/view buttons; Notes and Specifications have Agent Task and Copy Context.
  const toolbarScale = useBoardStore((s) => Math.min(28 / 24, Math.max(1, s.transform[2])));
  const contentButton = (
    <button
      className="info-btn html-tool"
      title={isCopy ? 'View Screen content (E)' : 'Edit Screen content (E)'}
      aria-label={isCopy ? 'View Screen content' : 'Edit Screen content'}
      onClick={() => openHtml(id)}
    >
      {'</>'}
    </button>
  );
  const eyeButton = (
    <button
      className="info-btn"
      title="View (V)"
      aria-label="View"
      disabled={!shown.views?.some((view) => view.html || view.url)}
      onClick={() => viewHtml(id)}
    >
      <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M1 8C3 4.5 5.5 3 8 3s5 1.5 7 5c-2 3.5-4.5 5-7 5S3 11.5 1 8Z" />
        <circle cx="8" cy="8" r="2" fill="currentColor" />
      </svg>
    </button>
  );
  const copyContextButton = <CopyContextButton elementId={id} />;
  // Screen copies also have content/view buttons.
  const toolbar = (
    <NodeToolbar
      position={Position.Top}
      offset={8 * toolbarScale}
      isVisible={selected && !(screenHoverZoom && grown)}
      className="element-toolbar nodrag nopan"
      style={{ '--tb-scale': toolbarScale, zIndex: 5 }}
    >
      <AgentTaskButton id={id} />
      {copyContextButton}
      {data.kind !== 'notes' && data.kind !== 'specifications' && (isCopy ? (
        <>
          {isScreen && <>{contentButton}{eyeButton}</>}
        </>
      ) : (
        <>
          <InfoButton id={id} info={data.info} hotkey="I" />
          {isCopyableKind(data.kind) && <CopyButton id={id} />}
          {data.kind === 'processor' && (
            <div
              ref={iconMenuRef}
              className="processor-icon-picker"
              onKeyDown={(e) => {
                if (!pickingIcon || e.key !== 'Escape') return;
                e.preventDefault();
                e.stopPropagation();
                setPickingIcon(false);
                iconButtonRef.current?.focus();
              }}
            >
              <button
                ref={iconButtonRef}
                className="info-btn nodrag"
                title="Change Processor icon"
                aria-label="Change Processor icon"
                aria-expanded={pickingIcon}
                onClick={(e) => {
                  e.stopPropagation();
                  setPickingIcon((v) => !v);
                }}
              >
                <ProcessorIcon name={shown.icon ?? DEFAULT_PROCESSOR_ICON} size={14} className="processor-icon-action" />
              </button>
              {pickingIcon && (
                <div className="processor-icon-grid" role="group" aria-label="Processor icons">
                  {PROCESSOR_ICONS.map(({ name, label }) => (
                    <button
                      key={name}
                      type="button"
                      className={`processor-icon-option${(shown.icon ?? DEFAULT_PROCESSOR_ICON) === name ? ' selected' : ''}`}
                      title={label}
                      aria-label={label}
                      aria-pressed={(shown.icon ?? DEFAULT_PROCESSOR_ICON) === name}
                      onClick={(e) => {
                        e.stopPropagation();
                        if ((shown.icon ?? DEFAULT_PROCESSOR_ICON) !== name) update({ icon: name });
                        setPickingIcon(false);
                        iconButtonRef.current?.focus();
                      }}
                    >
                      <ProcessorIcon name={name} size={20} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {hasFields(data.kind) && <FieldsButton id={id} has={!!data.fields?.length} />}
          {fieldSourceKind && (
            <button
              type="button"
              className="info-btn nodrag"
              title={hasConnectedFields ? `Copy fields from connected ${fieldSourceLabel}s` : `No connected ${fieldSourceLabel} has fields`}
              aria-label={`Copy fields from connected ${fieldSourceLabel}s`}
              disabled={!hasConnectedFields}
              onClick={copyConnectedFields}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M8 2v12M3 9l5 5 5-5" />
              </svg>
            </button>
          )}
          {data.kind === 'read_model' && (
            <button
              type="button"
              className={`info-btn nodrag${data.isList ? ' has-info' : ''}`}
              title="Defines whether the Read Model returns a list. Query scenarios show result rows; also used for code generation."
              aria-label="Is list"
              aria-pressed={!!data.isList}
              onClick={() => update({ isList: !data.isList })}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M6 3H3v10h3M10 3h3v10h-3" />
              </svg>
            </button>
          )}
          {isScreen && (
            <>
              {contentButton}
              {eyeButton}
            </>
          )}
        </>
      ))}
    </NodeToolbar>
  );

  if (data.kind === 'specifications') {
    return (
      <>
        <ScenariosCard id={id} data={data} selected={selected} width={width} onEdit={editScenario} onView={viewScenarios} onBusinessRules={openBusinessRules} newId={newScenarioId} lowZoom={lowZoom} />
        {!lowZoom && toolbar}
      </>
    );
  }
  if (data.kind === 'notes') {
    return (
      <>
        <NotesCard id={id} data={data} selected={selected} width={width} onEdit={openInfo} onRead={readInfo} lowZoom={lowZoom} overview={overview} />
        {!lowZoom && toolbar}
      </>
    );
  }

  const hasMockup = !!(screenView?.html || screenView?.url);
  const zoomable = screenHoverZoom && isScreen && hasMockup;
  // The handles are siblings of the scaled `.sticky`: React Flow measures them from their screen position, so
  // inside the hover zoom (R3.10a) they were measured scaled and the arrows ended at wrong points.
  return (
    <>
      {/* Hidden, not unmounted, at low zoom: React Flow keeps their measured positions. */}
      <div style={{ display: 'contents', visibility: lowZoom ? 'hidden' : 'visible' }}>
          <Handle id="top-in" type="target" position={Position.Top} />
          <Handle id="top-out" type="source" position={Position.Top} />
          <Handle id="bottom-out" type="source" position={Position.Bottom} />
          <Handle id="bottom-in" type="target" position={Position.Bottom} />
          {data.kind === 'processor' && (
            <>
              <Handle id="left-in" type="target" position={Position.Left} />
              <Handle id="left-out" type="source" position={Position.Left} />
              <Handle id="right-in" type="target" position={Position.Right} />
              <Handle id="right-out" type="source" position={Position.Right} />
            </>
          )}
      </div>
    <div
      className={`sticky ${data.kind} ${isCopy ? 'copy' : ''} ${selected ? 'selected' : ''}${compact ? ' compact' : ''}${lowZoom && isScreen ? ' low-zoom' : ''}${isOriginalOfSelectedCopy ? ' copy-origin-selected' : ''}${zoomable ? ' zoomable' : ''}${zoomable && grown ? ' grown' : ''}`}
      onPointerEnter={zoomable ? startGrowing : undefined}
      onPointerLeave={zoomable ? stopGrowing : undefined}
      onPointerDown={zoomable ? stopGrowing : undefined}
      onPointerUp={zoomable ? startGrowing : undefined}
    >
      <div
        className="sticky-header"
        title={!lowZoom && shown.name ? `${shown.name}${shown.kind === 'read_model' && shown.isList ? ' []' : ''}` : undefined}
        onDoubleClick={isCopy || overview || lowZoom ? undefined : () => setEditingTitle(true)}
      >
        {isCopy && (
          <button
            type="button"
            className="copy-mark nodrag nopan"
            title="Go to original element (G)"
            aria-label="Go to original element"
            disabled={!original}
            onClick={(e) => {
              e.stopPropagation();
              goToOriginal(id);
            }}
          >
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M6 8L8 6M5.6 5.2L4.4 6.4A2.2 2.2 0 0 0 7.6 9.6L8.4 8.8M8.4 8.8L9.6 7.6A2.2 2.2 0 0 0 6.4 4.4L5.6 5.2" />
            </svg>
          </button>
        )}
        {editingTitle && !isCopy ? (
          <input
            ref={titleRef}
            className="nodrag title-input"
            defaultValue={data.name ?? ''}
            onBlur={(e) => commitTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
            }}
          />
        ) : lowZoom ? null : (
          <span className={`title ${shown.name ? '' : 'empty'}`}>
            <span className="title-name">{shown.name || 'Name'}</span>
            {shown.kind === 'read_model' && shown.isList && <span className="title-list">[]</span>}
          </span>
        )}
      </div>
      {data.kind === 'processor' ? (
        <div className="cogwheel">
          <ProcessorIcon name={shown.icon ?? DEFAULT_PROCESSOR_ICON} />
        </div>
      ) : (
        <div ref={bodyRef} className={`sticky-body${isScreen && hasMockup ? ' has-mockup' : ''}${scrolls && selected ? ' nowheel' : ''}`}>
        {(!isScreen || !hasMockup) && shown.fields?.length > 0 && <FieldList fields={shown.fields} />}
        {isScreen && hasMockup && !lowZoom && <ScreenPreview html={screenView.html} url={screenView.url} isFigmaDesign={screenView.isFigmaDesign} highlights={screenViewHighlights(data, screenView.id)} title={`${shown.name || 'Screen'} — ${screenView.name}`} />}
        </div>
      )}
    </div>
    {toolbar}
    </>
  );
}
