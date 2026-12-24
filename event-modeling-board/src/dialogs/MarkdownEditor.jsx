import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { history as codeMirrorHistory, historyKeymap, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { draftly, ThemeEnum } from 'draftly/editor';
import { createEssentialPlugins } from 'draftly/plugins';
import { SCALE_MAX, SCALE_MIN, SCALE_STEP, setMarkdownScale, useMarkdownScale } from './InfoDialog.jsx';

// Loaded lazily: import it only through MarkdownEditor in InfoDialog.jsx.

// Edits behind the helper buttons: ({ value, start, end }) -> the new text and selection.
const wrapSelection = (before, after, placeholder) => ({ value, start, end }) => {
  const sel = value.slice(start, end) || placeholder;
  const from = start + before.length;
  return {
    value: value.slice(0, start) + before + sel + after + value.slice(end),
    start: from,
    end: from + sel.length,
  };
};

const toggleTasks = ({ value, start, end }) => {
  if (start === end) {
    const atLineStart = start === 0 || value[start - 1] === '\n';
    const ins = `${atLineStart ? '' : '\n'}- [ ] Task\n- [x] Resolved task\n`;
    const at = start + ins.length;
    return { value: value.slice(0, start) + ins + value.slice(end), start: at, end: at };
  }
  const from = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const nl = value.indexOf('\n', end);
  const to = nl === -1 ? value.length : nl;
  const lines = value.slice(from, to).split('\n');
  const on = lines.every((l) => l.startsWith('- [ ] '));
  const next = lines.map((l) => (on ? l.slice(6) : `- [ ] ${l}`)).join('\n');
  return { value: value.slice(0, from) + next + value.slice(to), start: from, end: from + next.length };
};

// Makes the selected lines headings of `level`, replacing any heading level they have.
const toHeading = (level) => ({ value, start, end }) => {
  const from = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  // A selection ending at the start of a line does not include that line.
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const nl = value.indexOf('\n', last);
  const to = nl === -1 ? value.length : nl;
  const lines = value.slice(from, to).split('\n');
  const marker = `${'#'.repeat(level)} `;
  if (lines.length === 1 && !lines[0].trim()) {
    return {
      value: `${value.slice(0, from)}${marker}Heading${value.slice(to)}`,
      start: from + marker.length,
      end: from + marker.length + 'Heading'.length,
    };
  }
  const next = lines.map((l) => (l.trim() ? marker + l.replace(/^ {0,3}#{1,6}(\s+|$)/, '') : l)).join('\n');
  const stop = from + next.length;
  return { value: value.slice(0, from) + next + value.slice(to), start: start === end ? stop : from, end: stop };
};

const insertTable = ({ value, start, end }) => {
  const atLineStart = start === 0 || value[start - 1] === '\n';
  const ins = `${atLineStart ? '' : '\n'}| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |\n`;
  const at = start + ins.length;
  return { value: value.slice(0, start) + ins + value.slice(end), start: at, end: at };
};

const toCode = ({ value, start, end }) => {
  const sel = value.slice(start, end) || 'code';
  const lead = start === 0 || value[start - 1] === '\n' ? '' : '\n';
  // Leaves one empty line under the closing fence, unless there already is one.
  const rest = value.slice(end);
  let trail = '\n\n';
  if (rest === '\n' || rest.startsWith('\n\n')) trail = '';
  else if (!rest || rest.startsWith('\n')) trail = '\n';
  const open = `${lead}\`\`\`\n`;
  const ins = `${open}${sel}\n\`\`\`${trail}`;
  const from = start + open.length;
  return { value: value.slice(0, start) + ins + value.slice(end), start: from, end: from + sel.length };
};

const toLink = ({ value, start, end }) => {
  const text = value.slice(start, end) || 'text';
  const from = start + text.length + 3;
  return {
    value: `${value.slice(0, start)}[${text}](url)${value.slice(end)}`,
    start: from,
    end: from + 3,
  };
};

const svgProps = { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 };

const MARKDOWN_TOOLS = [
  { title: 'Bold', key: 'b', label: <b>B</b>, edit: wrapSelection('**', '**', 'bold') },
  { title: 'Italic', key: 'i', label: <i className="info-italic">I</i>, edit: wrapSelection('*', '*', 'italic') },
  { title: 'Strikethrough', label: <s>S</s>, edit: wrapSelection('~~', '~~', 'text') },
  null,
  {
    title: 'Task list',
    label: (
      <svg {...svgProps}>
        <rect x="1.5" y="1.5" width="11" height="11" rx="2" fill="currentColor" />
        <path d="M4 7.2L6.2 9.4L10 4.8" stroke="#fff" />
      </svg>
    ),
    edit: toggleTasks,
  },
  {
    title: 'Table',
    label: (
      <svg {...svgProps}>
        <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" />
        <path d="M1.5 5.2H12.5M1.5 8.8H12.5M7 1.5V12.5" />
      </svg>
    ),
    edit: insertTable,
  },
  { title: 'Code block', label: <span className="info-code">&lt;/&gt;</span>, edit: toCode },
  {
    title: 'Link',
    key: 'l',
    label: (
      <svg {...svgProps}>
        <path d="M6 8L8 6M5.6 5.2L4.4 6.4A2.2 2.2 0 0 0 7.6 9.6L8.4 8.8M8.4 8.8L9.6 7.6A2.2 2.2 0 0 0 6.4 4.4L5.6 5.2" />
      </svg>
    ),
    edit: toLink,
  },
];

export default function MarkdownEditor({ text, onChange, active = true, autoFocus = true, label = 'Info Markdown', onKeyDown, disabled = false, showScale = true, editRef, onReady }) {
  const container = useRef(null);
  const view = useRef(null);
  const editable = useMemo(() => new Compartment(), []);
  const changeRef = useRef(onChange);
  const applyRef = useRef(null);
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const scale = useMarkdownScale();
  changeRef.current = onChange;

  const apply = (edit) => {
    const editor = view.current;
    if (!editor || disabled) return;
    const value = editor.state.doc.toString();
    const { from, to } = editor.state.selection.main;
    const next = edit({ value, start: from, end: to });
    if (next.value === value) {
      editor.dispatch({ selection: { anchor: next.start, head: next.end } });
      editor.focus();
      return;
    }
    let start = 0;
    while (start < value.length && start < next.value.length && value[start] === next.value[start]) start++;
    let oldEnd = value.length;
    let newEnd = next.value.length;
    while (oldEnd > start && newEnd > start && value[oldEnd - 1] === next.value[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    editor.dispatch({
      changes: { from: start, to: oldEnd, insert: next.value.slice(start, newEnd) },
      selection: { anchor: next.start, head: next.end },
      annotations: isolateHistory.of('full'),
    });
    editor.focus();
  };
  applyRef.current = apply;
  useImperativeHandle(editRef, () => apply);

  useLayoutEffect(() => {
    const editor = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          keymap.of([
            {
              key: 'Mod-l',
              run: () => {
                applyRef.current(toLink);
                return true;
              },
            },
            ...historyKeymap,
          ]),
          codeMirrorHistory({ newGroupDelay: 1000 }),
          draftly({
            theme: ThemeEnum.LIGHT,
            plugins: createEssentialPlugins(),
            history: false,
            lineWrapping: true,
          }),
          placeholder('Markdown'),
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
          editable.of([
            EditorState.readOnly.of(disabled),
            EditorView.editable.of(!disabled),
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changeRef.current(update.state.doc.toString());
            setHistory({ undo: undoDepth(update.state), redo: redoDepth(update.state) });
          }),
        ],
      }),
      parent: container.current,
    });
    view.current = editor;
    setHistory({ undo: undoDepth(editor.state), redo: redoDepth(editor.state) });
    onReady?.(editor);
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const value = editor.state.doc.toString();
    if (value !== text) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: text },
        annotations: isolateHistory.of('full'),
      });
    }
  }, [text]);

  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: editable.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    });
  }, [disabled]);

  useLayoutEffect(() => {
    if (active && autoFocus && !disabled) view.current?.focus();
  }, [active, autoFocus, disabled]);

  const travel = (action) => {
    const editor = view.current;
    if (!editor) return;
    (action === 'undo' ? undo : redo)(editor);
    editor.focus();
  };

  return (
    <>
      <div className="info-toolbar">
        <button
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          disabled={disabled || !history.undo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => travel('undo')}
        >
          ↶
        </button>
        <button
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
          disabled={disabled || !history.redo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => travel('redo')}
        >
          ↷
        </button>
        <span className="info-sep" />
        {/* The value stays empty, so picking the same level again fires. */}
        <select
          className="info-heading"
          title="Heading"
          aria-label="Heading"
          value=""
          disabled={disabled}
          onChange={(e) => apply(toHeading(Number(e.target.value)))}
        >
          <option value="" hidden>H</option>
          {[1, 2, 3, 4, 5, 6].map((level) => (
            <option key={level} value={level}>H{level}</option>
          ))}
        </select>
        {MARKDOWN_TOOLS.map((tool, i) =>
          tool ? (
            <button
              key={tool.title}
              title={tool.key ? `${tool.title} (Ctrl+${tool.key.toUpperCase()})` : tool.title}
              aria-label={tool.title}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(tool.edit)}
            >
              {tool.label}
            </button>
          ) : (
            <span key={i} className="info-sep" />
          )
        )}
        {showScale && (
          <>
            <span className="info-sep" />
            <button
              title="Smaller text"
              aria-label="Smaller text"
              disabled={scale <= SCALE_MIN}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setMarkdownScale(scale - SCALE_STEP)}
            >
              A−
            </button>
            <button
              title="Larger text"
              aria-label="Larger text"
              disabled={scale >= SCALE_MAX}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setMarkdownScale(scale + SCALE_STEP)}
            >
              A+
            </button>
          </>
        )}
      </div>
      <div ref={container} className="info-editor markdown-editor" aria-disabled={disabled} onKeyDownCapture={onKeyDown} />
    </>
  );
}
