// The × in the top right corner of every modal window. The window needs `position: relative`.
export function CloseButton({ onClose }) {
  return (
    <button type="button" className="dialog-close" title="Close (Esc)" aria-label="Close" onClick={onClose}>
      ×
    </button>
  );
}
