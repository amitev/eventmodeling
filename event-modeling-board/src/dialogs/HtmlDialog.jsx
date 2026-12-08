import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropClose, useModalFocus } from './popup.js';
import { URL_SANDBOX, isWebUrl } from '../model/mockup.js';
import { beautifyHtml } from '../model/beautify.js';
import { inspectHtml, retainHighlights, toggleHighlight } from '../../../cli/board/html-highlights.js';
import { MarkdownEditor } from './InfoDialog.jsx';
import { HighlightPreview } from './HtmlHighlight.jsx';
import { ColorPicker } from '../nodes/parts.jsx';
import { FieldsEditor, useFieldsDraft } from './FieldsDialog.jsx';
import { SketchEditor } from './SketchEditor.jsx';
import { sketchHtml } from '../model/sketch.js';
import { randomId } from '../model/model.js';
import { screenViewHighlights, validateViews } from '../../../cli/board/screen-views.js';

// Pasted HTML loses its <script> tags (and their code): the preview is sandboxed anyway, but a
// mockup has no use for scripts (R3.7).
export const stripScripts = (html) =>
  html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<\/?script\b[^>]*>/gi, '');

// Tab panels stay mounted to keep editor state across the Screen's drafts.
export function HtmlDialog({ title, initialViews = [], initialSelectedView, initialInfo = '', initialFields = [], parent = [], parentConflicts = [], sourceNames = new Map(), initialViewHighlights = {}, initialTab = 'content', initialReading = false, previewOnly = false, readOnly = false, highlightsReadOnly = readOnly, onSave, onCancel }) {
  const [views, setViews] = useState(() => initialViews.map((view) => ({
    ...view, html: initialTab === 'content' && view.id === (initialSelectedView ?? initialViews[0]?.id) ? beautifyHtml(view.html ?? '') : view.html ?? '', url: view.url ?? '',
  })));
  const [viewId, setViewId] = useState(initialSelectedView ?? initialViews[0]?.id);
  const [viewHighlights, setViewHighlights] = useState(initialViewHighlights);
  const view = views.find((item) => item.id === viewId);
  const text = view?.html ?? '';
  const url = view?.url ?? '';
  const highlights = screenViewHighlights({ viewHighlights }, viewId);
  const updateView = (patch) => setViews((items) => items.map((item) => item.id === viewId ? { ...item, ...patch } : item));
  const setText = (html) => updateView({ html });
  const setUrl = (url) => updateView({ url });
  const setHighlights = (highlights) => setViewHighlights((previous) => {
    const entries = Object.entries(previous).filter(([id]) => id !== viewId);
    if (highlights.length) entries.push([viewId, highlights]);
    return Object.fromEntries(entries);
  });
  const [viewError, setViewError] = useState('');
  const [structureNotice, setStructureNotice] = useState(false);
  const [info, setInfo] = useState(initialInfo);
  const fieldsDraft = useFieldsDraft(initialFields, parent);
  const [tab, setTab] = useState(initialTab);
  const formatted = useRef(new Set(initialTab === 'content' ? [viewId] : []));
  const tabId = useId();
  const editors = useRef(null);
  const [urlInvalid, setUrlInvalid] = useState(false); // after a refused Save
  const [reading, setReading] = useState(initialReading || previewOnly);
  const [maximized, setMaximized] = useState(false); // the popup fills the whole window
  const [highlighting, setHighlighting] = useState(false);
  const [highlightColor, setHighlightColor] = useState('red');
  const [pickingColor, setPickingColor] = useState(false);
  const [highlightError, setHighlightError] = useState('');
  const backdrop = useBackdropClose(onCancel);
  const modal = useModalFocus();
  const urlInput = useRef(null);
  const focusUrl = useRef(false);
  const usingUrl = url.trim() !== '';
  const pageUrl = usingUrl && isWebUrl(url.trim()) ? url.trim() : null; // what the preview shows
  const highlightModel = useMemo(() => inspectHtml(text, highlights), [text, highlights]);
  const picking = highlighting && !highlightsReadOnly && !reading && tab === 'content' && !usingUrl;
  const canSave = !readOnly || !highlightsReadOnly;
  const selectView = (id) => {
    setViewId(id);
    setUrlInvalid(false);
    setHighlightError('');
    setStructureNotice(false);
    if (tab === 'content' && !formatted.current.has(id)) {
      formatted.current.add(id);
      setViews((items) => items.map((item) => item.id === id ? { ...item, html: beautifyHtml(item.html) } : item));
    }
  };
  const addView = (duplicate = false) => {
    let id;
    do id = randomId();
    while (views.some((item) => item.id === id));
    let name = duplicate ? `${view.name} copy` : 'Default';
    let number = 2;
    const base = name;
    while (views.some((item) => item.name.trim().toLowerCase() === name.toLowerCase())) name = `${base} ${number++}`;
    setViews((items) => [...items, duplicate ? { ...view, id, name } : { id, name, html: '', url: '' }]);
    if (duplicate && highlights.length) setViewHighlights((items) => ({ ...items, [id]: [...highlights] }));
    selectView(id);
  };
  const moveView = (offset) => setViews((items) => {
    const next = [...items];
    const index = next.findIndex((item) => item.id === viewId);
    const [item] = next.splice(index, 1);
    next.splice(index + offset, 0, item);
    return next;
  });
  const deleteView = () => {
    if (!window.confirm(`Delete view "${view.name}" and its highlights, including those on linked copies?`)) return;
    const next = views.filter((item) => item.id !== viewId);
    setViews(next);
    setHighlights([]);
    selectView(next[0]?.id);
  };
  const tabs = readOnly ? ['content'] : ['content', 'sketch', 'info', 'fields'];
  const pickHighlight = (offset, source) => {
    const element = highlightModel.elements.find((item) => item.start === offset && item.path);
    if (!picking || source !== text || !element) {
      setHighlightError('The preview no longer matches the HTML. Wait for it to reload and try again.');
      return false;
    }
    setHighlightError('');
    if (highlightColor === 'none' && !element.selected) return false;
    setHighlights(toggleHighlight(text, offset, highlights, highlightColor, highlightModel));
    return true;
  };
  const changeText = (value) => {
    const kept = retainHighlights(text, value, highlights);
    if (kept.length !== highlights.length) {
      setHighlights(kept);
      setStructureNotice(true);
    }
    setText(value);
  };

  const selectTab = (next) => {
    if (next === 'content' && !formatted.current.has(viewId)) {
      formatted.current.add(viewId);
      setText(beautifyHtml(text));
    }
    setTab(next);
  };
  const onTabKey = (e) => {
    if (readOnly) return;
    const next = {
      ArrowLeft: tabs[(tabs.indexOf(tab) + tabs.length - 1) % tabs.length],
      ArrowRight: tabs[(tabs.indexOf(tab) + 1) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1],
    }[e.key];
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    e.currentTarget.querySelector(`[data-tab="${next}"]`).focus();
  };
  useLayoutEffect(() => {
    if (!reading) {
      const field = tab === 'fields' ? ':is(input, button):not(:disabled)' : tab === 'content' && usingUrl ? 'input' : 'textarea:not(:disabled)';
      editors.current?.querySelector(`[role="tabpanel"]:not([hidden]) ${field}`)
        ?.focus({ preventScroll: true });
    }
  }, [reading]);
  useLayoutEffect(() => {
    if (focusUrl.current && !reading && tab === 'content') {
      focusUrl.current = false;
      urlInput.current?.focus({ preventScroll: true });
    }
  }, [urlInvalid, tab, reading]);

  // Save refuses a URL that is not an http(s) address (its field turns red).
  const save = () => {
    const invalid = views.find((item) => item.url.trim() && !isWebUrl(item.url.trim()));
    if (invalid) {
      selectView(invalid.id);
      focusUrl.current = true;
      setUrlInvalid(true);
      selectTab('content');
      setReading(false);
      urlInput.current?.focus();
      return;
    }
    const fields = readOnly ? null : fieldsDraft.validate();
    if (!readOnly && !fields) {
      selectTab('fields');
      setReading(false);
      return;
    }
    const saved = views.map(({ id, name, html, url }) => ({
      id, name: name.trim(), ...(url.trim() ? { url: url.trim() } : html.trim() ? { html } : {}),
    }));
    let error = '';
    try {
      validateViews(saved, (path, message) => { throw new Error(`${path}: ${message}`); });
    } catch (problem) {
      error = problem.message;
    }
    if (error) {
      setViewError(error);
      return;
    }
    const savedHighlights = Object.fromEntries(saved.filter((item) => item.html && screenViewHighlights({ viewHighlights }, item.id).length)
      .map((item) => [item.id, screenViewHighlights({ viewHighlights }, item.id)]));
    onSave(saved, viewId, info, savedHighlights, fields?.fields, fields?.propagate);
  };
  const saveRef = useRef(save); // the latest save, for the Ctrl+S listener
  saveRef.current = save;

  const onPaste = (e) => {
    const pasted = e.clipboardData.getData('text');
    const clean = stripScripts(pasted);
    if (clean === pasted) return; // nothing to remove: the browser pastes as usual
    e.preventDefault();
    // insertText keeps the browser's own undo; setRangeText is the fallback.
    if (!document.execCommand('insertText', false, clean)) {
      const el = e.target;
      el.setRangeText(clean, el.selectionStart, el.selectionEnd, 'end');
      changeText(el.value);
    }
  };

  const onKey = (e) => {
    if (e.key === 'Escape') onCancel();
    else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      setMaximized((v) => !v);
    } else if (canSave && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault(); // not the browser's Save page
      saveRef.current();
    }
  };
  const keyHandler = useRef(onKey);
  keyHandler.current = onKey;
  useEffect(() => {
    const onKey = (e) => keyHandler.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return createPortal(
    <div className="info-backdrop" {...backdrop}>
      <div
        ref={modal}
        tabIndex={-1}
        className={`info-dialog${maximized ? ' maximized' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="info-title">
          <span>{title}</span>
          {!previewOnly && (
            <button
              className="info-mode"
              title={reading ? (readOnly ? 'Show shared source (read-only)' : 'Edit mode: show the editor') : 'View mode: show only the preview'}
              aria-label={reading ? (readOnly ? 'Show source' : 'Edit mode') : 'View mode'}
              onClick={() => setReading((v) => !v)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                {reading ? (
                  <path d="M2 14l.8-3.2L11 2.6l2.4 2.4-8.2 8.2L2 14zM9.6 4l2.4 2.4" />
                ) : (
                  <>
                    <path d="M1 8C3 4.5 5.5 3 8 3s5 1.5 7 5c-2 3.5-4.5 5-7 5S3 11.5 1 8Z" />
                    <circle cx="8" cy="8" r="2" fill="currentColor" />
                  </>
                )}
              </svg>
            </button>
          )}
          {!reading && (
            <div className="screen-editor-tabs" role="tablist" aria-label="Screen editor" onKeyDown={onTabKey}>
              {tabs.map((name) => (
                <button
                  key={name}
                  id={`${tabId}-${name}-tab`}
                  type="button"
                  role="tab"
                  data-tab={name}
                  aria-selected={tab === name}
                  aria-controls={`${tabId}-${name}-panel`}
                  tabIndex={tab === name ? 0 : -1}
                  onClick={() => selectTab(name)}
                >
                  {{ content: 'Content', sketch: 'Sketch', info: 'Info', fields: 'Fields' }[name]}
                </button>
              ))}
            </div>
          )}
          <button
            className="info-mode info-maximize"
            title={maximized ? 'Restore the size (Alt+Enter)' : 'Full screen (Alt+Enter)'}
            aria-label={maximized ? 'Restore the size' : 'Full screen'}
            aria-pressed={maximized}
            onClick={() => setMaximized((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              {maximized ? (
                <path d="M6 1.5V6H1.5M10 1.5V6h4.5M6 14.5V10H1.5M10 14.5V10h4.5" />
              ) : (
                <path d="M1.5 6V1.5H6M10 1.5h4.5V6M14.5 10v4.5H10M6 14.5H1.5V10" />
              )}
            </svg>
          </button>
        </div>
        <div className="screen-views-bar">
          <label>
            View{' '}
            <select aria-label="Screen view" value={viewId ?? ''} disabled={!views.length} onChange={(e) => selectView(e.target.value)}>
              {!views.length && <option value="">No views</option>}
              {views.map((item) => <option key={item.id} value={item.id}>{item.name || '(Unnamed view)'}</option>)}
            </select>
          </label>
          {!readOnly && <>
            <button type="button" onClick={() => addView()}>Add view</button>
            <button type="button" disabled={!view} onClick={() => addView(true)}>Duplicate</button>
            <input aria-label="View name" disabled={!view} value={view?.name ?? ''} onChange={(e) => { updateView({ name: e.target.value }); setViewError(''); }} />
            <button type="button" aria-label="Move view earlier" disabled={!view || views[0]?.id === viewId} onClick={() => moveView(-1)}>Earlier</button>
            <button type="button" aria-label="Move view later" disabled={!view || views.at(-1)?.id === viewId} onClick={() => moveView(1)}>Later</button>
            <button type="button" disabled={!view} onClick={deleteView}>Delete view</button>
          </>}
          {viewError && <span role="alert" className="html-highlight-error">{viewError}</span>}
        </div>
        <div className={`info-panes${reading ? ' reading' : ''}`}>
          <div ref={editors} className="info-left screen-editors" hidden={reading}>
            <div
              id={`${tabId}-content-panel`}
              role="tabpanel"
              aria-labelledby={`${tabId}-content-tab`}
              className="screen-editor-panel"
              hidden={tab !== 'content'}
            >
              <div className="html-url-row">
                <input
                  ref={urlInput}
                  className={`html-url${urlInvalid ? ' invalid' : ''}`}
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  placeholder="URL of a web page (http:// or https://), instead of the code"
                  aria-label="URL"
                  aria-invalid={urlInvalid}
                  readOnly={readOnly}
                  disabled={!view}
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setUrlInvalid(false);
                  }}
                />
                {pageUrl && (
                  <a className="html-open" href={pageUrl} target="_blank" rel="noopener noreferrer" title="Open the page in a new tab">
                    Open ↗
                  </a>
                )}
              </div>
              {readOnly && (
                <div className="html-blocked-hint">
                  Shared content is read-only.{!highlightsReadOnly && " Save changes only this Screen's highlights."}
                </div>
              )}
              <textarea
                className="info-editor html-code"
                aria-label="Screen HTML"
                spellCheck={false}
                value={usingUrl ? '' : text}
                placeholder={usingUrl ? 'The URL is used; the code editor is disabled' : '<h1>Hello</h1>'}
                disabled={usingUrl || !view}
                readOnly={readOnly}
                onChange={(e) => changeText(e.target.value)}
                onPaste={readOnly ? undefined : onPaste}
              />
            </div>
            {!readOnly && (
              <div
                id={`${tabId}-sketch-panel`}
                role="tabpanel"
                aria-labelledby={`${tabId}-sketch-tab`}
                className="screen-editor-panel"
                hidden={tab !== 'sketch'}
              >
                <SketchEditor
                  key={viewId}
                  html={text}
                  usingUrl={usingUrl}
                  active={!!view && !reading && tab === 'sketch'}
                  onChange={changeText}
                  onStart={() => {
                    if (!view) return false;
                    if ((text.trim() || usingUrl) && !window.confirm('Replace the current Screen HTML and URL with an empty sketch?')) return false;
                    setUrl('');
                    setUrlInvalid(false);
                    changeText(sketchHtml([]));
                    return true;
                  }}
                />
              </div>
            )}
            <div
              id={`${tabId}-info-panel`}
              role="tabpanel"
              aria-labelledby={`${tabId}-info-tab`}
              className="screen-editor-panel"
              hidden={tab !== 'info'}
            >
              <MarkdownEditor text={info} onChange={setInfo} active={!readOnly && !reading && tab === 'info'} autoFocus={false} />
            </div>
            {!readOnly && (
              <div
                id={`${tabId}-fields-panel`}
                role="tabpanel"
                aria-labelledby={`${tabId}-fields-tab`}
                className="screen-editor-panel"
                hidden={tab !== 'fields'}
              >
                <FieldsEditor draft={fieldsDraft} parent={parent} parentConflicts={parentConflicts} sourceNames={sourceNames} />
              </div>
            )}
          </div>
          <div className="html-preview-box">
            {!highlightsReadOnly && (readOnly || !reading && tab === 'content') && (
              <div className="html-highlight-tools">
                <button
                  type="button"
                  disabled={usingUrl || !view}
                  aria-pressed={picking}
                  title={usingUrl ? 'Highlighting is available for HTML only' : 'Click preview elements to toggle highlights'}
                  onClick={() => {
                    setHighlightError('');
                    setHighlighting(!picking);
                    if (!picking) {
                      selectTab('content');
                      setReading(false);
                    }
                  }}
                >
                  Highlight elements
                </button>
                <ColorPicker
                  color={highlightColor}
                  onChange={(color) => {
                    setHighlightColor(color);
                    setHighlightError('');
                    setHighlighting(true);
                    selectTab('content');
                    setReading(false);
                  }}
                  open={pickingColor}
                  onOpenChange={setPickingColor}
                  disabled={usingUrl || !view}
                  label="Highlight colour"
                />
                <button
                  type="button"
                  disabled={usingUrl || !highlightModel.selected.length}
                  onClick={() => {
                    setHighlightError('');
                    setHighlights([]);
                  }}
                >
                  Clear highlights
                </button>
                <span>{usingUrl ? 'HTML only' : `${highlightModel.selected.length} selected`}</span>
                {!usingUrl && <span>Choose colour, then click: recolour or toggle. None removes.</span>}
              </div>
            )}
            {structureNotice && <div className="html-blocked-hint" role="status">HTML changed. Affected draft highlights were cleared; saving checks copies too. Stable ID targets are preserved.</div>}
            {highlightError && <div className="html-highlight-error" role="alert">{highlightError}</div>}
            {usingUrl && (
              <div className="html-blocked-hint">
                Blank page or an error? The site may not allow being shown in a frame.{' '}
                {pageUrl && (
                  <a href={pageUrl} target="_blank" rel="noopener noreferrer">
                    Open it in a new tab ↗
                  </a>
                )}
              </div>
            )}
            {usingUrl && !pageUrl ? (
              <div className="html-preview html-invalid">Enter an http:// or https:// address.</div>
            ) : pageUrl ? (
              <iframe
                key={pageUrl}
                className="html-preview"
                title="Preview"
                sandbox={URL_SANDBOX}
                src={pageUrl}
              />
            ) : (
              <HighlightPreview
                text={text}
                highlights={highlights}
                model={highlightModel}
                picking={picking}
                onPick={pickHighlight}
                onKey={onKey}
                onError={(message) => {
                  setHighlightError(message);
                  setHighlighting(false);
                }}
              />
            )}
          </div>
        </div>
        <div className="info-actions">
          {canSave && (
            <button className="primary" onClick={save} title="Save (Ctrl+S)">
              Save
            </button>
          )}
          <button onClick={onCancel} title={canSave ? 'Cancel (Esc)' : 'Close (Esc)'}>
            {canSave ? 'Cancel' : 'Close'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
