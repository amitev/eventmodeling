import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function useTextEdit(text, onChange) {
  const input = useRef(null);
  const pending = useRef(null);
  const apply = (edit) => {
    const area = input.current;
    const next = edit({ value: text, start: area.selectionStart, end: area.selectionEnd });
    if (next.value === text) {
      area.focus();
      area.setSelectionRange(next.start, next.end);
      return;
    }
    pending.current = next;
    onChange(next.value);
  };
  useLayoutEffect(() => {
    const next = pending.current;
    if (!next || !input.current) return;
    pending.current = null;
    input.current.focus();
    input.current.setSelectionRange(next.start, next.end);
  }, [text]);
  return { input, apply };
}

export function SpeechInput({ onInsert, disabled = false, active = true }) {
  const recognition = useRef(null);
  const insert = useRef(onInsert);
  insert.current = onInsert;
  const enabled = useRef(false);
  enabled.current = active && !disabled;
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  useEffect(() => {
    if (!active || disabled) return;
    return () => {
      const session = recognition.current;
      if (!session) return;
      recognition.current = null;
      session.onresult = null;
      session.onerror = null;
      session.onend = null;
      session.abort();
      setListening(false);
    };
  }, [active, disabled]);

  const toggle = () => {
    try {
      if (recognition.current) {
        recognition.current.stop();
        return;
      }
      setError('');
      const session = new SpeechRecognition();
      session.lang = navigator.language;
      session.continuous = true;
      session.interimResults = false;
      session.onresult = (event) => {
        if (recognition.current !== session || !enabled.current) return;
        const words = [];
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) words.push(event.results[i][0].transcript);
        }
        const transcript = words.join(' ').trim();
        if (!transcript) return;
        insert.current(({ value, start, end }) => {
          const before = value.slice(0, start);
          const after = value.slice(end);
          const insertion = `${before && !/\s$/.test(before) ? ' ' : ''}${transcript}${after && !/^[\s.,!?;:]/.test(after) ? ' ' : ''}`;
          const cursor = start + insertion.length;
          return { value: before + insertion + after, start: cursor, end: cursor };
        });
      };
      session.onerror = (event) => {
        if (recognition.current !== session) return;
        setError(`Speech recognition failed: ${event.error}${event.message ? ` (${event.message})` : ''}`);
      };
      session.onend = () => {
        if (recognition.current !== session) return;
        recognition.current = null;
        setListening(false);
      };
      recognition.current = session;
      session.start();
      setListening(true);
    } catch (err) {
      const session = recognition.current;
      recognition.current = null;
      if (session) {
        session.onresult = null;
        session.onerror = null;
        session.onend = null;
        session.abort();
      }
      setListening(false);
      setError(`Could not use speech recognition: ${err.message}`);
    }
  };

  return (
    <>
      <button
        type="button" className="speech-button"
        title={!SpeechRecognition ? 'Speech recognition is not supported in this browser' : listening ? 'Stop dictation' : 'Start dictation'}
        aria-label={listening ? 'Stop dictation' : 'Start dictation'} aria-pressed={listening}
        disabled={disabled || !active || !SpeechRecognition}
        onMouseDown={(event) => event.preventDefault()} onClick={toggle}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="1" width="4" height="7" rx="2" />
          <path d="M3 6v1a4 4 0 0 0 8 0V6M7 11v2M5 13h4" />
        </svg>
      </button>
      {error && <div className="tasks-error speech-error" role="alert">{error}</div>}
    </>
  );
}
