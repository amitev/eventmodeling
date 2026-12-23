import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropClose, useModalFocus, useOutsideClose } from './popup.js';
import { CloseButton } from './CloseButton.jsx';
import { URL_SANDBOX, isWebUrl } from '../model/mockup.js';
import { beautifyHtml } from '../model/beautify.js';
import { inspectHtml, retainHighlights, toggleHighlight } from '../../../cli/board/html-highlights.js';
import { InfoDialog, MarkdownEditor } from './InfoDialog.jsx';
import { HighlightPreview } from './HtmlHighlight.jsx';
import { ColorPicker } from '../nodes/parts.jsx';
import { FieldsEditor, useFieldsDraft } from './FieldsDialog.jsx';
import { SketchEditor } from './SketchEditor.jsx';
import { sketchHtml } from '../model/sketch.js';
import { randomId } from '../model/model.js';
import { isFigmaDesignUrl, screenViewHighlights, screenViewMovieStripExclusion, screenViewUsesUrl, validateViews } from '../../../cli/board/screen-views.js';

// Pasted HTML loses its <script> tags (and their code): the preview is sandboxed anyway, but a
// mockup has no use for scripts (R3.7).
export const stripScripts = (html) =>
  html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<\/?script\b[^>]*>/gi, '');

// Tab panels stay mounted to keep editor state across the Screen's drafts.
export function HtmlDialog({ title, initialViews = [], initialInfo = '', initialFields = [], parent = [], parentConflicts = [], sourceNames = new Map(), initialViewHighlights = {}, initialViewMovieStripExclusions = {}, initialTab = 'content', initialReading = false, previewOnly = false, readOnly = false, highlightsReadOnly = readOnly, exclusionsReadOnly = readOnly, onSave, onCancel }) {
  const firstViewId = initialViews[0]?.id;
  const [views, setViews] = useState(() => initialViews.map((view) => ({
    ...view, html: initialTab === 'content' && view.id === firstViewId ? beautifyHtml(view.html ?? '') : view.html ?? '', url: view.url ?? '',
  })));
  const [viewId, setViewId] = useState(firstViewId);
  const [viewListOpen, setViewListOpen] = useState(false);
  const [activeViewId, setActiveViewId] = useState(viewId);
  const viewCombo = useRef(null);
  const viewInput = useRef(null);
  const viewInfoButton = useRef(null);
  const [viewInfoOpen, setViewInfoOpen] = useState(false);
  const closeViewInfo = () => {
    setViewInfoOpen(false);
    viewInfoButton.current?.focus({ preventScroll: true });
  };
  useOutsideClose(viewCombo, () => setViewListOpen(false));
  useEffect(() => {
    if (viewListOpen) viewCombo.current?.querySelector('[role="option"].active')?.scrollIntoView({ block: 'nearest' });
  }, [viewListOpen, activeViewId]);
  const [viewHighlights, setViewHighlights] = useState(initialViewHighlights);
  const [viewMovieStripExclusions, setViewMovieStripExclusions] = useState(initialViewMovieStripExclusions);
  const view = views.find((item) => item.id === viewId);
  const text = view?.html ?? '';
  const url = view?.url ?? '';
  const usingUrl = screenViewUsesUrl(view);
  const highlights = screenViewHighlights({ viewHighlights }, viewId);
  const excludedFromMovieStrip = screenViewMovieStripExclusion({ viewMovieStripExclusions }, viewId) === true;
  const updateView = (patch) => setViews((items) => items.map((item) => item.id === viewId ? { ...item, ...patch } : item));
  const setText = (html) => updateView({ html });
  const setUrl = (url) => updateView({ url, isFigmaDesign: isFigmaDesignUrl(url) });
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
  const pageUrl = usingUrl && isWebUrl(url.trim()) ? url.trim() : null; // what the preview shows
  const validUrl = isWebUrl(url.trim()) ? url.trim() : null;
  const highlightModel = useMemo(() => inspectHtml(text, highlights), [text, highlights]);
  const picking = highlighting && !highlightsReadOnly && !reading && tab === 'content' && !usingUrl;
  const canSave = !readOnly || !highlightsReadOnly || !exclusionsReadOnly;
  const selectView = (id) => {
    setViewId(id);
    setViewListOpen(false);
    setActiveViewId(id);
    setUrlInvalid(false);
    setHighlightError('');
    setStructureNotice(false);
    if (tab === 'content' && !formatted.current.has(id)) {
      formatted.current.add(id);
      setViews((items) => items.map((item) => item.id === id ? { ...item, html: beautifyHtml(item.html) } : item));
    }
  };
  const chooseView = (id) => {
    selectView(id);
    viewInput.current?.focus({ preventScroll: true });
  };
  const stepView = (offset) => {
    const next = views[views.findIndex((item) => item.id === viewId) + offset];
    if (next) selectView(next.id);
  };
  const onViewKey = (e) => {
    if (!views.length || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const index = Math.max(0, views.findIndex((item) => item.id === activeViewId));
      const next = viewListOpen ? Math.max(0, Math.min(views.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))
        : Math.max(0, views.findIndex((item) => item.id === viewId));
      setActiveViewId(views[next].id);
      setViewListOpen(true);
    } else if (viewListOpen && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      setActiveViewId(views[e.key === 'Home' ? 0 : views.length - 1].id);
    } else if (viewListOpen && e.key === 'Enter') {
      e.preventDefault();
      chooseView(activeViewId);
    } else if (viewListOpen && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setViewListOpen(false);
    } else if (e.key === 'Tab') setViewListOpen(false);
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
    if (duplicate && Object.hasOwn(viewMovieStripExclusions, viewId)) {
      setViewMovieStripExclusions((items) => ({ ...items, [id]: items[viewId] }));
    }
    if (duplicate && highlights.length) setViewHighlights((items) => ({ ...items, [id]: [...highlights] }));
    selectView(id);
  };
  const moveView = (id, offset) => setViews((items) => {
    const next = [...items];
    const index = next.findIndex((item) => item.id === id);
    const [item] = next.splice(index, 1);
    next.splice(index + offset, 0, item);
    return next;
  });
  const deleteView = () => {
    if (!window.confirm(`Delete view "${view.name}", its highlights and movie-strip exclusions, including those on linked copies?`)) return;
    const next = views.filter((item) => item.id !== viewId);
    setViews(next);
    setHighlights([]);
    setViewMovieStripExclusions((items) => Object.fromEntries(Object.entries(items).filter(([id]) => id !== viewId)));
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
      const field = tab === 'fields' ? ':is(input, button):not(:disabled)'
        : tab === 'info' ? '.markdown-editor .cm-content' : 'textarea:not(:disabled)';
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
    const saved = views.map(({ id, name, html, url, info: viewInfo, isFigmaDesign }) => ({
      id, name: name.trim(), ...(viewInfo?.trim() ? { info: viewInfo } : {}),
      ...(html.trim() ? { html } : {}), ...(url.trim() ? { url: url.trim() } : {}),
      ...(isFigmaDesign === true ? { isFigmaDesign: true } : {}),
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
    const savedExclusions = Object.fromEntries(Object.entries(viewMovieStripExclusions).filter(([id]) => saved.some((item) => item.id === id)));
    onSave(saved, info, savedHighlights, fields?.fields, fields?.propagate, savedExclusions);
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
    if (viewInfoOpen) return;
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
    <>
    <div className="info-backdrop" inert={viewInfoOpen ? true : undefined} {...backdrop}>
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
          <CloseButton onClose={onCancel} />
        </div>
        <div className="screen-views-bar">
          <button type="button" title="Previous view" aria-label="Previous view" disabled={!view || views[0]?.id === viewId} onClick={() => stepView(-1)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M13 8H3M7 4l-4 4 4 4" />
            </svg>
          </button>
          <button type="button" title="Next view" aria-label="Next view" disabled={!view || views.at(-1)?.id === viewId} onClick={() => stepView(1)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </button>
          <div
            ref={viewCombo}
            className="screen-view-combo"
            onKeyDown={onViewKey}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setViewListOpen(false); }}
          >
            <input
              ref={viewInput}
              id={`${tabId}-view-name`}
              role="combobox"
              aria-label="Screen view"
              title={readOnly ? 'Shared view name (read-only)' : 'Rename current view'}
              aria-expanded={viewListOpen}
              aria-controls={`${tabId}-views`}
              aria-autocomplete="none"
              aria-activedescendant={viewListOpen ? `${tabId}-view-option-${views.findIndex((item) => item.id === activeViewId)}` : undefined}
              disabled={!view}
              readOnly={readOnly}
              placeholder={views.length ? 'View name' : 'No views'}
              value={view?.name ?? ''}
              onChange={(e) => { updateView({ name: e.target.value }); setViewError(''); }}
            />
            <button
              type="button"
              className="screen-view-toggle"
              title="Choose view"
              aria-label="Choose view"
              aria-expanded={viewListOpen}
              aria-controls={`${tabId}-views`}
              disabled={!views.length}
              onClick={() => { setActiveViewId(viewId); setViewListOpen((open) => !open); viewInput.current?.focus({ preventScroll: true }); }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
            {viewListOpen && (
              <div id={`${tabId}-views`} className="screen-view-options" role="listbox" aria-label="Screen views">
                {views.map((item, index) => (
                  <div
                    key={item.id}
                    id={`${tabId}-view-option-${index}`}
                    role="option"
                    aria-selected={item.id === viewId}
                    className={item.id === activeViewId ? 'active' : ''}
                    onPointerDown={(e) => e.preventDefault()}
                    onPointerMove={() => setActiveViewId(item.id)}
                    onClick={() => chooseView(item.id)}
                  >
                    <span>{item.name || '(Unnamed view)'}</span>
                    {!readOnly && <>
                      <button type="button" tabIndex={-1} title="Move view earlier" aria-label="Move view earlier" disabled={index === 0} onClick={(e) => { e.stopPropagation(); moveView(item.id, -1); }}>
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                          <path d="M8 13V3M4 7l4-4 4 4" />
                        </svg>
                      </button>
                      <button type="button" tabIndex={-1} title="Move view later" aria-label="Move view later" disabled={index === views.length - 1} onClick={(e) => { e.stopPropagation(); moveView(item.id, 1); }}>
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                          <path d="M8 3v10M4 9l4 4 4-4" />
                        </svg>
                      </button>
                    </>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            ref={viewInfoButton}
            type="button"
            className={`info-btn${view?.info?.trim() ? ' has-info' : ''}`}
            title={readOnly ? 'View info (read-only)' : 'Edit view info'}
            aria-label="View info"
            disabled={!view}
            onClick={() => setViewInfoOpen(true)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <circle cx="8" cy="8" r="6" />
              <path d="M8 7v5M8 4v1" />
            </svg>
          </button>
          <button
            type="button"
            className="screen-view-movie-toggle"
            title={excludedFromMovieStrip ? 'Include view in movie strip' : 'Exclude view from movie strip'}
            aria-label="Exclude view from movie strip"
            aria-pressed={excludedFromMovieStrip}
            disabled={!view || exclusionsReadOnly}
            onClick={() => setViewMovieStripExclusions((items) => ({ ...items, [viewId]: !excludedFromMovieStrip }))}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="2" y="3" width="12" height="10" rx="1" />
              <path d="M5 3v10M11 3v10M2 6h3M2 10h3M11 6h3M11 10h3" />
              {excludedFromMovieStrip && <path d="M1 1l14 14" />}
            </svg>
          </button>
          {!readOnly && (
            <button type="button" title="Delete view" aria-label="Delete view" disabled={!view} onClick={deleteView}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M6.5 6v6M9.5 6v6" />
              </svg>
            </button>
          )}
          {!readOnly && (
            <div className="screen-view-create-actions">
              <span aria-hidden="true">|</span>
              <button type="button" title="Add view" aria-label="Add view" onClick={() => addView()}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <path d="M8 2v12M2 8h12" />
                </svg>
              </button>
              <button type="button" title="Duplicate view" aria-label="Duplicate" disabled={!view} onClick={() => addView(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
                  <path d="M3.5 10.5h-1v-8h8v1" />
                </svg>
              </button>
            </div>
          )}
          <div className="screen-view-url">
            <button
              type="button"
              className="screen-view-figma-toggle"
              title={`Figma design: ${view?.isFigmaDesign ? 'on' : 'off'}`}
              aria-label="Figma design"
              aria-pressed={view?.isFigmaDesign === true}
              disabled={!view || readOnly}
              onClick={() => updateView({ isFigmaDesign: !view?.isFigmaDesign })}
            >
              <svg width="16" height="24" viewBox="0 0 32 48" aria-hidden="true">
                <path fill="#f24e1e" d="M16 0H8a8 8 0 0 0 0 16h8z" />
                <circle cx="24" cy="8" r="8" fill="#ff7262" />
                <path fill="#a259ff" d="M16 16H8a8 8 0 0 0 0 16h8z" />
                <circle cx="24" cy="24" r="8" fill="#1abcfe" />
                <circle cx="8" cy="40" r="8" fill="#0acf83" />
              </svg>
            </button>
            <div className="screen-view-url-input">
              <input
                ref={urlInput}
                className={`html-url${urlInvalid ? ' invalid' : ''}`}
                type="text"
                inputMode="url"
                spellCheck={false}
                placeholder="URL fallback (http:// or https://)"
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
              {validUrl && (
                <a className="html-open" href={validUrl} target="_blank" rel="noopener noreferrer" title="Open the page in a new tab" aria-label="Open URL in a new tab">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <path d="M9 2h5v5M14 2 7 9M12 9v4H3V4h4" />
                  </svg>
                </a>
              )}
            </div>
          </div>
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
              {readOnly && (
                <div className="html-blocked-hint">
                  Shared content is read-only.{(!highlightsReadOnly || !exclusionsReadOnly) && " Save changes only this Screen's highlights and movie-strip exclusions."}
                </div>
              )}
              <textarea
                className="info-editor html-code"
                aria-label="Screen HTML"
                spellCheck={false}
                value={text}
                placeholder="<h1>Hello</h1>"
                disabled={!view}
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
                  active={!!view && !viewInfoOpen && !reading && tab === 'sketch'}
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
              <MarkdownEditor text={info} onChange={setInfo} active={!viewInfoOpen && !readOnly && !reading && tab === 'info'} autoFocus={false} onReady={(editor) => { if (tab === 'info' && !reading && !readOnly) editor.focus(); }} />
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
    </div>
    {viewInfoOpen && view && (
      <InfoDialog
        title={`View info — ${view.name || 'Unnamed view'}`}
        initial={view.info ?? ''}
        initialReading={reading}
        readOnly={readOnly}
        onSave={(info) => { updateView({ info }); closeViewInfo(); }}
        onCancel={closeViewInfo}
      />
    )}
    </>,
    document.body
  );
}
