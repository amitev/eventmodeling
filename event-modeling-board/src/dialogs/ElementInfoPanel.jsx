import { useMemo } from 'react';
import { KINDS } from '../model/model.js';
import { DockControls, DockPanel } from './DockPanel.jsx';
import { renderMarkdown } from './InfoDialog.jsx';

export function ElementInfoPanel({ element, original, side, width, onSide, onWidth, onClose, onEdit }) {
  const source = element.data.copyOf ? original : element;
  const kind = source?.data.kind;
  const rules = element.data.kind === 'specifications';
  const text = kind === 'notes' ? source.data.markdown : rules ? source?.data.businessRules : source?.data.info;
  const editLabel = rules ? 'Edit business rules' : 'Edit info';
  const emptyText = kind === 'notes' ? 'No notes yet.' : rules ? 'No business rules yet.' : 'No info yet.';
  const html = useMemo(() => renderMarkdown(text ?? ''), [text]);
  const title = `${element.type === 'slice' ? 'Slice' : KINDS[element.data.kind].label}${source?.data.name ? ` - ${source.data.name}` : ''}`;

  return (
    <DockPanel label="Element Info" side={side} width={width} onWidth={onWidth}>
      <div className="agent-chat-header">
        <div className="agent-chat-heading">
          <span className="agent-chat-title" title={title}>{title}</span>
          <DockControls side={side} onSide={onSide} onClose={onClose}>
            <button type="button" className="agent-chat-button" title={editLabel} aria-label={editLabel} onClick={onEdit}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 13.5l.8-3.2 7.4-7.4a1.4 1.4 0 012 0l.4.4a1.4 1.4 0 010 2l-7.4 7.4z M9.5 4.2l2.3 2.3" />
              </svg>
            </button>
          </DockControls>
        </div>
      </div>
      {element.data.copyOf && !original ? (
        <p className="chat-error" role="alert">Original element is unavailable.</p>
      ) : text?.trim() ? (
        <div className="info-preview element-info-content" dangerouslySetInnerHTML={{ __html: html }} />
      ) : <p className="chat-empty">{emptyText}</p>}
    </DockPanel>
  );
}
