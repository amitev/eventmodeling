import { useEffect, useRef, useState } from 'react';
import { RobotIcon } from '../AgentIcons.jsx';
import { useModalFocus } from './popup.js';
import { CloseButton } from './CloseButton.jsx';
import { DockPanel } from './DockPanel.jsx';
import { McpCheckbox, useMcpFlag } from './ModelingTasks.jsx';

const STATUS = { queued: 'Queued', running: 'In progress', done: 'Done', failed: 'Failed', blocked: 'Blocked', changed: 'Changed' };
const buildable = (task) => !task || ['done', 'failed', 'changed'].includes(task.status);
const removable = (task) => task?.status === 'queued' || (task?.buildStatus ?? task?.status) === 'failed';

function formatDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt) return 'N/A';
  const start = new Date(startedAt);
  const end = new Date(completedAt);
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return `${minutes}m`;
}

function formatCost(cost, currency) {
  if (!cost && cost !== 0) return 'N/A';
  const prefix = currency === 'USD' ? '$' : '';
  return `${prefix}${cost.toFixed(3)}`;
}

// Fixed position keeps the builder menu anchored to viewport coordinates.
function BuilderMenu({ builders, label, text, disabled, onBuild }) {
  const [at, setAt] = useState(null);
  const root = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!at) return undefined;
    const close = (e) => {
      if (!root.current?.contains(e.target)) setAt(null);
    };
    document.addEventListener('pointerdown', close, true);
    const onScroll = () => setAt(null);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [at]);
  return (
    <span
      ref={root}
      className="cockpit-menu"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && at) {
          e.stopPropagation();
          setAt(null);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        disabled={disabled}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt((open) => (open ? null : { left: box.left, top: box.bottom + 2 }));
        }}
      >
        {`${text} with...`}
      </button>
      {at && (
        <ul className="cockpit-menu-list" role="menu" style={at}>
          {builders.map((name) => (
            <li key={name}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAt(null);
                  onBuild(name);
                }}
              >
                <span className="cockpit-agent"><RobotIcon name={name} /></span>
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// Build for the only builder, or pick one of several; disabled without builders.
function BuildControl({ builders, label, count, onBuild }) {
  const text = `Build (${count})`;
  if (builders.length > 1) {
    return <BuilderMenu builders={builders} label={label} text={text} disabled={count === 0} onBuild={onBuild} />;
  }
  return (
    <button
      type="button"
      aria-label={label}
      disabled={!builders.length || count === 0}
      title={builders.length ? `Build with ${builders[0]}` : 'No builder agent connected'}
      onClick={() => onBuild(builders[0])}
    >
      {text}
    </button>
  );
}

const LOG_STATUSES = ['done', 'failed', 'blocked', 'changed'];

function SliceTile({ slice, task, selected, logOpen, onSelect, onToggleLog }) {
  const status = task?.status ?? 'none';
  const informational = slice.informational === true;
  const hasLog = LOG_STATUSES.includes(status);
  return (
    <li
      className={`cockpit-slice ${status}${informational ? ' informational' : ''}${selected && !informational ? ' selected' : ''}${slice.fieldWarning ? ' has-warning' : ''}${hasLog ? ' has-log' : ''}`}
      aria-disabled={informational}
      aria-selected={selected && !informational}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault(); // no text selection on Shift+click
      }}
      onClick={(e) => {
        if (!informational && !e.target.closest('button, select')) onSelect(e);
      }}
    >
      <div className="cockpit-slice-name">
        {task && <span className="cockpit-agent" title={task.builder}><RobotIcon name={task.builder} /></span>}
        <strong>{slice.name}</strong>
      </div>
      <div className="cockpit-slice-status">
        {informational ? `Informational${task ? ` (${STATUS[status]})` : ''}` : task ? STATUS[status] : 'Not queued'}
      </div>
      {hasLog && (
        <button
          type="button"
          className={`cockpit-slice-log${logOpen ? ' active' : ''}`}
          title="Build log"
          aria-label="Build log"
          aria-pressed={logOpen}
          onClick={onToggleLog}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <rect x="2.5" y="1.5" width="11" height="13" rx="1" />
            <path d="M5 5h6M5 8h6M5 11h4" />
          </svg>
        </button>
      )}
      {slice.fieldWarning && (
        <span
          className="cockpit-slice-warning"
          role="img"
          aria-label="Field consistency check failed"
          title="Field consistency check failed"
          tabIndex={0}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 2 19 18H1Z" fill="#ffca28" stroke="currentColor" strokeLinejoin="round" />
            <path d="M10 7v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <circle cx="10" cy="15" r="1" fill="currentColor" />
          </svg>
        </span>
      )}
    </li>
  );
}

// chapters: [{ id, contextId, title, slices: [{ id, name, fieldWarning }] }] in board order.
export function AgentCockpit({ chapters, queue, alwaysMcp, side, width, onWidth, onClose }) {
  const heading = useModalFocus();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [mcp, setMcp] = useMcpFlag(alwaysMcp);
  const [logSliceId, setLogSliceId] = useState(null);
  const anchor = useRef(null); // { chapterId, sliceId } of the last click without Shift
  const tasks = new Map(queue.tasks.map((task) => [task.sliceId, task]));
  const allSlices = chapters.flatMap(({ id: chapterId, contextId, slices }) =>
    slices.map((slice) => ({ ...slice, chapterId, contextId }))); // cockpit order = build order (R14.9)
  const selection = allSlices.filter((slice) => picked.has(slice.id) && slice.informational !== true);
  const toBuild = selection.filter((slice) => buildable(tasks.get(slice.id)));
  const toRemove = selection.filter((slice) => removable(tasks.get(slice.id)));

  // Build log: opened only by the icon on a slice card, independent of the selection
  const logTask = logSliceId ? tasks.get(logSliceId) : null;
  const selectedCompletedTask = logTask && LOG_STATUSES.includes(logTask.status) ? logTask : null;
  const buildLogText = (selectedCompletedTask?.buildStatus ?? selectedCompletedTask?.status) === 'done'
    ? selectedCompletedTask.response : selectedCompletedTask?.error;

  const copyBuildLog = async () => {
    setError('');
    try {
      await navigator.clipboard.writeText(buildLogText);
    } catch (err) {
      setError(`Could not copy build response: ${err.message}`);
    }
  };

  const select = (chapter, slice, e) => {
    if (slice.informational === true) return;
    const ids = chapter.slices.filter((s) => s.informational !== true).map((s) => s.id);
    if (e.shiftKey && anchor.current?.chapterId === chapter.id && ids.includes(anchor.current.sliceId)) {
      const [from, to] = [ids.indexOf(anchor.current.sliceId), ids.indexOf(slice.id)].sort((a, b) => a - b);
      setPicked((current) => new Set([...current, ...ids.slice(from, to + 1)]));
      return;
    }
    anchor.current = { chapterId: chapter.id, sliceId: slice.id };
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(slice.id)) next.add(slice.id);
      return next;
    });
  };

  // Runs one request per slice; reports the failed ones together.
  const each = async (verb, list, action) => {
    setError('');
    const failures = [];
    for (const slice of list) {
      try {
        await action(slice);
      } catch (err) {
        failures.push(`"${slice.name}": ${err.message}`);
      }
    }
    if (failures.length) setError(`Could not ${verb} ${failures.join('; ')}`);
  };
  const build = async (list, builder) => {
    await each('build', list, ({ contextId, chapterId, id, name }) =>
      queue.add({ contextId, chapterId, sliceId: id, sliceName: name, builder, mcp }));
    setPicked(new Set());
  };
  const remove = (list) => each('remove', list, (slice) => queue.remove(tasks.get(slice.id).id));

  return (
    <DockPanel
      label="Agent cockpit"
      className={`cockpit-dock${expanded ? ' expanded' : ''}`}
      side={side}
      width={expanded ? undefined : width}
      onWidth={expanded ? undefined : onWidth}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div ref={heading} tabIndex={-1} className="info-title cockpit-heading">
        <span>Agent cockpit</span>
        <button type="button" className="info-maximize" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Dock' : 'Expand'}
        </button>
        <CloseButton onClose={onClose} />
      </div>
      <div className="cockpit-wrapper">
        <div className="cockpit-main">
          <div className="cockpit-bulk">
            <BuildControl builders={queue.builders} label="Build selected slices" count={toBuild.length} onBuild={(builder) => build(toBuild, builder)} />
            <McpCheckbox checked={mcp} onChange={setMcp} />
            <button type="button" disabled={!toRemove.length} onClick={() => remove(toRemove)}>{`Unqueue (${toRemove.length})`}</button>
            <button type="button" disabled={!selection.length} onClick={() => setPicked(new Set())}>Clear</button>
            <span className="cockpit-count">{selection.length} selected</span>
          </div>
          {error && <div className="tasks-error" role="alert">{error}</div>}
          <div className="tasks-body">
            {chapters.length ? chapters.map((chapter) => (
              <section key={chapter.id} className="cockpit-chapter">
                <h3>{chapter.title}</h3>
                <ul className="cockpit-slices" aria-multiselectable="true">
                  {chapter.slices.map((slice) => (
                    <SliceTile
                      key={slice.id}
                      slice={slice}
                      task={tasks.get(slice.id)}
                      selected={picked.has(slice.id) && slice.informational !== true}
                      logOpen={logSliceId === slice.id}
                      onSelect={(e) => select(chapter, slice, e)}
                      onToggleLog={() => setLogSliceId((id) => (id === slice.id ? null : slice.id))}
                    />
                  ))}
                </ul>
              </section>
            )) : <p>No Chapters.</p>}
          </div>
        </div>
        {selectedCompletedTask && (
          <div className="cockpit-build-log">
            <h3>Build log</h3>
            <div className="build-log-info">
              <div>Duration: {formatDuration(selectedCompletedTask.startedAt, selectedCompletedTask.completedAt)}</div>
              <div>Cost: {formatCost(selectedCompletedTask.cost, selectedCompletedTask.currency)}</div>
            </div>
            {buildLogText && (
              <div className="build-log-response">
                <div className="build-log-content">{buildLogText}</div>
                <button
                  type="button"
                  className="build-log-copy"
                  title="Copy response"
                  aria-label="Copy response"
                  onClick={copyBuildLog}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
                    <path d="M10.5 3.5v-1h-8v8h1" />
                  </svg>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </DockPanel>
  );
}
