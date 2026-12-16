import { createPortal } from 'react-dom';
import { CloseButton } from './CloseButton.jsx';
import { useBelowHeader, useModalFocus, useOutsideClose } from './popup.js';

export function SettingsDialog({ settings, onChange, buttonRef, headerRef, onClose }) {
  const popup = useModalFocus();
  useOutsideClose(popup, onClose, buttonRef);
  const top = useBelowHeader(headerRef);
  return createPortal(
    <div
      ref={popup}
      tabIndex={-1}
      className="tasks-dialog board-settings"
      style={{ top }}
      role="dialog"
      aria-modal="false"
      aria-label="Settings"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="info-title tasks-title"><span>Settings</span><CloseButton onClose={onClose} /></div>
      <div className="tasks-body">
        <label className="mcp-check">
          <input
            type="checkbox"
            checked={settings.alwaysMcp}
            onChange={(e) => onChange({ alwaysMcp: e.target.checked })}
          />
          <span>Always enable MCP</span>
        </label>
      </div>
    </div>,
    document.body,
  );
}
