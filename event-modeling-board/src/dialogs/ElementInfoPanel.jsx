import { useMemo } from 'react';
import { KINDS } from '../model/model.js';
import { DockControls, DockPanel } from './DockPanel.jsx';
import { renderMarkdown } from './InfoDialog.jsx';

export function ElementInfoPanel({ element, original, side, width, onSide, onWidth, onClose }) {
  const source = element.data.copyOf ? original : element;
  const text = source?.data.kind === 'notes' ? source.data.markdown : source?.data.info;
  const html = useMemo(() => renderMarkdown(text ?? ''), [text]);
  const title = `${element.type === 'slice' ? 'Slice' : KINDS[element.data.kind].label}${source?.data.name ? ` - ${source.data.name}` : ''}`;

  return (
    <DockPanel label="Element Info" side={side} width={width} onWidth={onWidth}>
      <div className="agent-chat-header">
        <div className="agent-chat-heading">
          <span className="agent-chat-title" title={title}>{title}</span>
          <DockControls side={side} onSide={onSide} onClose={onClose} />
        </div>
      </div>
      {element.data.copyOf && !original ? (
        <p className="chat-error" role="alert">Original element is unavailable.</p>
      ) : text?.trim() ? (
        <div className="info-preview element-info-content" dangerouslySetInnerHTML={{ __html: html }} />
      ) : <p className="chat-empty">{source?.data.kind === 'notes' ? 'No notes yet.' : 'No info yet.'}</p>}
    </DockPanel>
  );
}
