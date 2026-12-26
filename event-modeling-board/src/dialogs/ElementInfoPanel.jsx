import { useEffect, useMemo, useRef, useState } from 'react';
import { KINDS } from '../model/model.js';
import { DockControls, DockPanel } from './DockPanel.jsx';
import { MarkdownEditor, renderMarkdown } from './InfoDialog.jsx';

export function ElementInfoPanel({ element, original, side, width, onSide, onWidth, onClose, canEdit, editingId, onChange }) {
  const source = element.data.copyOf ? original : element;
  const kind = source?.data.kind;
  const rules = element.data.kind === 'specifications';
  const field = kind === 'notes' ? 'markdown' : rules ? 'businessRules' : 'info';
  const text = source?.data[field] ?? '';
  const emptyText = kind === 'notes' ? 'No notes yet.' : rules ? 'No business rules yet.' : 'No info yet.';
  const html = useMemo(() => renderMarkdown(text), [text]);
  const title = `${element.type === 'slice' ? 'Slice' : KINDS[element.data.kind].label}${source?.data.name ? ` - ${source.data.name}` : ''}`;

  const [editing, setEditing] = useState(false);
  const showEditor = editing && canEdit;
  const editLabel = showEditor ? 'Show preview' : rules ? 'Edit business rules' : 'Edit info';
  // The editor keeps its own text: the model drops blank text, which would erase it while typing.
  const [draft, setDraft] = useState(text);
  const [stored, setStored] = useState(text);
  // The editor reformats tables by itself, so nothing is saved before the user touches it.
  const touched = useRef(false);
  const session = useRef({});
  if (text !== stored) {
    setStored(text);
    if (text !== (draft.trim() ? draft : '')) {
      setDraft(text);
      touched.current = false;
    }
  }
  const change = (value) => {
    setDraft(value);
    if (touched.current) onChange(element.id, field, value, session.current);
  };
  const touch = () => { touched.current = true; };

  useEffect(() => {
    if (!showEditor) return;
    editingId.current = element.id;
    return () => { editingId.current = null; };
  }, [showEditor, element.id, editingId]);

  return (
    <DockPanel label="Element Info" side={side} width={width} onWidth={onWidth}>
      <div className="agent-chat-header">
        <div className="agent-chat-heading">
          <span className="agent-chat-title" title={title}>{title}</span>
          <DockControls side={side} onSide={onSide} onClose={onClose}>
            {canEdit && (
              <button
                type="button" className="agent-chat-button" title={editLabel} aria-label={editLabel}
                onClick={() => {
                  setDraft(text);
                  touched.current = false;
                  setEditing(!showEditor);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                  {showEditor ? (
                    <path d="M1 8c2-3.5 4.5-5 7-5s5 1.5 7 5c-2 3.5-4.5 5-7 5S3 11.5 1 8z M8 6a2 2 0 100 4 2 2 0 000-4z" />
                  ) : (
                    <path d="M2.5 13.5l.8-3.2 7.4-7.4a1.4 1.4 0 012 0l.4.4a1.4 1.4 0 010 2l-7.4 7.4z M9.5 4.2l2.3 2.3" />
                  )}
                </svg>
              </button>
            )}
          </DockControls>
        </div>
      </div>
      {element.data.copyOf && !original ? (
        <p className="chat-error" role="alert">Original element is unavailable.</p>
      ) : showEditor ? (
        <div
          className="element-info-editor"
          onPointerDownCapture={touch} onKeyDownCapture={touch} onBeforeInputCapture={touch}
          onPasteCapture={touch} onDropCapture={touch}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) session.current = {};
          }}
        >
          <MarkdownEditor text={draft} onChange={change} label={rules ? 'Business rules Markdown' : 'Info Markdown'} showScale={false} />
        </div>
      ) : text.trim() ? (
        <div className="info-preview element-info-content" dangerouslySetInnerHTML={{ __html: html }} />
      ) : <p className="chat-empty">{emptyText}</p>}
    </DockPanel>
  );
}
