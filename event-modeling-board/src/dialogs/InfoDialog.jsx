import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useBackdropClose, useModalFocus } from './popup.js';
import { CloseButton } from './CloseButton.jsx';

// Font scale shared by scalable Markdown editors and previews (CSS variable --md-scale), kept in localStorage.
const SCALE_KEY = 'eventModelingMarkdownScale';
export const SCALE_MIN = 0.6;
export const SCALE_MAX = 2.4;
export const SCALE_STEP = 0.1;
const scaleListeners = new Set();
const loadScale = () => {
  try {
    const value = Number(localStorage.getItem(SCALE_KEY));
    return value >= SCALE_MIN && value <= SCALE_MAX ? value : 1;
  } catch {
    return 1;
  }
};
let markdownScale = loadScale();
const applyScale = () => document.documentElement.style.setProperty('--md-scale', String(markdownScale));
applyScale();
export const setMarkdownScale = (value) => {
  markdownScale = Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, value)) * 100) / 100;
  applyScale();
  try {
    if (markdownScale === 1) localStorage.removeItem(SCALE_KEY);
    else localStorage.setItem(SCALE_KEY, String(markdownScale));
  } catch { /* storage unavailable: the scale lasts for this page only */ }
  scaleListeners.forEach((listener) => listener());
};
export const useMarkdownScale = () => useSyncExternalStore(
  (listener) => { scaleListeners.add(listener); return () => scaleListeners.delete(listener); },
  () => markdownScale
);

export function ScaleButtons() {
  const scale = useMarkdownScale();
  return (
    <span className="md-scale">
      <button type="button" title="Smaller text" aria-label="Smaller text" disabled={scale <= SCALE_MIN} onClick={() => setMarkdownScale(scale - SCALE_STEP)}>A−</button>
      <button type="button" title="Larger text" aria-label="Larger text" disabled={scale >= SCALE_MAX} onClick={() => setMarkdownScale(scale + SCALE_STEP)}>A+</button>
    </span>
  );
}

// Links in the info preview open in a new tab, without access to the board.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// Markdown to safe HTML (marked does not sanitise, so its HTML always goes through DOMPurify).
export const renderMarkdown = (text) => DOMPurify.sanitize(marked.parse(text, { async: false }));

// Draftly and CodeMirror are a separate chunk, fetched when an editor first shows. A failed fetch
// must not throw: that would blank the whole board.
const LazyEditor = lazy(() => import('./MarkdownEditor.jsx').catch(() => ({
  default: () => <div className="info-editor" role="alert">The editor failed to load. Reload the page.</div>,
})));

export function MarkdownEditor(props) {
  return (
    <Suspense fallback={<div className="info-editor" role="status">Loading editor…</div>}>
      <LazyEditor {...props} />
    </Suspense>
  );
}

// Info and Notes use the shared Draftly Markdown editor.
export function InfoDialog({ title, initial, initialReading = false, readOnly = false, editorLabel = 'Info Markdown', onSave, onCancel }) {
  const [text, setText] = useState(initial);
  const textRef = useRef(initial);
  textRef.current = text;
  const [reading, setReading] = useState(initialReading || readOnly);
  const backdrop = useBackdropClose(onCancel);
  const modal = useModalFocus();
  const html = useMemo(() => (reading ? renderMarkdown(text) : ''), [reading, text]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
      else if (!readOnly && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSave(textRef.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, onSave, readOnly]);

  return createPortal(
    <div className="info-backdrop" {...backdrop}>
      <div ref={modal} tabIndex={-1} className="info-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="info-title">
          <span>{title}</span>
          {!readOnly && (
          <button
            className="info-mode"
            title={reading ? 'Write mode: show the editor' : 'Read mode: show the preview'}
            aria-label={reading ? 'Write mode' : 'Read mode'}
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
          <CloseButton onClose={onCancel} />
        </div>
        <div className="info-panes single">
          <div className="info-left" hidden={reading}>
            {!readOnly && <MarkdownEditor text={text} onChange={setText} active={!reading} label={editorLabel} />}
          </div>
          {reading && <div className="info-preview" dangerouslySetInnerHTML={{ __html: html }} />}
        </div>
        <div className="info-actions">
          {!readOnly && <button className="primary" onClick={() => onSave(text)} title="Save (Ctrl+S)">Save</button>}
          <button onClick={onCancel} title={readOnly ? 'Close (Esc)' : 'Cancel (Esc)'}>{readOnly ? 'Close' : 'Cancel'}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
