import { useRef } from 'react';
import { CloseButton } from './CloseButton.jsx';
import { useModalFocus, useOutsideClose } from './popup.js';

function ToolbarPopover({ label, buttonRef, onClose, children }) {
  const popup = useModalFocus();
  useOutsideClose(popup, onClose, buttonRef);
  const close = () => {
    onClose();
    buttonRef.current?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={popup}
      className="toolbar-popover"
      role="dialog"
      aria-label={label}
      aria-modal="false"
      tabIndex={-1}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
      onClick={(event) => {
        const button = event.target.closest('button');
        if (button && !button.disabled) close();
      }}
    >
      <div className="toolbar-popover-title">
        <strong>{label}</strong>
        <CloseButton onClose={close} />
      </div>
      <div className="toolbar-menu-actions">{children}</div>
    </div>
  );
}

export function ToolbarMenu({ label, open, onToggle, onClose, children }) {
  const button = useRef(null);
  return (
    <div className="toolbar-menu keep">
      <button
        ref={button}
        className="toolbar-menu-trigger"
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onToggle}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.3" />
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="13" cy="8" r="1.3" />
        </svg>
      </button>
      {open && <ToolbarPopover label={label} buttonRef={button} onClose={onClose}>{children}</ToolbarPopover>}
    </div>
  );
}
