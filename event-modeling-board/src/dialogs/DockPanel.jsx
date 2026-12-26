import { ScaleButtons } from './InfoDialog.jsx';

export const DOCK_MIN_WIDTH = 300;
const maxWidth = () => Math.max(DOCK_MIN_WIDTH, Math.floor(window.innerWidth * 0.7));
export const clampDockWidth = (width) => Math.min(maxWidth(), Math.max(DOCK_MIN_WIDTH, Math.round(width)));

export function DockPanel({ label, side, width, onWidth, hidden = false, className = '', onKeyDown, children }) {
  const startResize = (event) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const move = (e) => onWidth(clampDockWidth(side === 'right' ? window.innerWidth - e.clientX : e.clientX));
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  return (
    <aside className={`agent-chat ${side}${className ? ` ${className}` : ''}`} style={{ width }} aria-label={label} hidden={hidden} onKeyDown={(e) => {
      e.stopPropagation();
      onKeyDown?.(e);
    }}>
      {onWidth && <div
        className="agent-chat-resize" role="separator" aria-orientation="vertical" aria-label={`Resize ${label}`}
        onPointerDown={startResize}
      />}
      {children}
    </aside>
  );
}

export function DockSideButton({ side, onSide }) {
  return (
    <button
      type="button" className="agent-chat-button"
      title={side === 'right' ? 'Pin to the left' : 'Pin to the right'}
      aria-label={side === 'right' ? 'Pin to the left' : 'Pin to the right'}
      onClick={() => onSide(side === 'right' ? 'left' : 'right')}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
        <path d={side === 'right' ? 'M5.5 2.75v10.5' : 'M10.5 2.75v10.5'} />
      </svg>
    </button>
  );
}

export function DockCloseButton({ onClose }) {
  return (
    <button type="button" className="agent-chat-button" title="Close" aria-label="Close" onClick={onClose}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
      </svg>
    </button>
  );
}

export function DockControls({ side, onSide, onClose, children }) {
  return (
    <div className="agent-chat-controls">
      {children}
      <ScaleButtons />
      <DockSideButton side={side} onSide={onSide} />
      <DockCloseButton onClose={onClose} />
    </div>
  );
}
