import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropClose, useModalFocus } from './popup.js';
import { CloseButton } from './CloseButton.jsx';
import { FIELD_FLAGS, FIELD_TYPES, OBJECT, cloneFields, newField } from '../model/fields.js';

// The draft carries editing-only keys: `_k` (React key), `_new` and `_propagate` (a top-level
// field created in this popup and whether to copy it down the chain).
const keyed = (fields, counter) =>
  fields.map((f) => ({
    ...f,
    _k: ++counter.current,
    ...(f.fields ? { fields: keyed(f.fields, counter) } : {}),
  }));

const clean = (fields) =>
  fields.map(({ _k, _new, _propagate, fields: sub, ...f }) => ({
    ...f,
    name: f.name.trim(),
    ...(sub ? { fields: clean(sub) } : {}),
  }));

// The first problem of a field list (empty or repeated name), or null.
function problem(fields) {
  const names = new Set();
  for (const f of fields) {
    const name = f.name.trim();
    if (!name) return 'Every field needs a name.';
    if (names.has(name)) return `The field name "${name}" is used twice in one list.`;
    names.add(name);
    const inner = f.fields && problem(f.fields);
    if (inner) return inner;
  }
  return null;
}

function fieldShape(field) {
  const flags = FIELD_FLAGS.filter(({ key }) => field[key]).map(({ label }) => label.toLowerCase());
  const type = `${field.type ?? 'string'}${field.list ? '[]' : ''}`;
  const nested = field.type === OBJECT
    ? ` { ${(field.fields ?? []).map((child) => `${child.name}: ${fieldShape(child)}`).join(', ')} }`
    : '';
  return [type, ...flags].join(' · ') + nested;
}

// Edits a copy of the draft: fn gets the list that holds the field at `path`.
const listAt = (root, path) => path.reduce((list, i) => list[i].fields, root);

function FieldRows({ fields, path, edit, counter, sourceNames }) {
  const add = () =>
    edit((root) => {
      listAt(root, path).push({ ...newField(), _k: ++counter.current, _new: path.length === 0, _propagate: true });
    });
  return (
    <>
      {fields.map((f, i) => {
        const here = [...path, i];
        const set = (patch) => edit((root) => Object.assign(listAt(root, path)[i], patch));
        const unlink = () => edit((root) => listAt(root, path).splice(i, 1));
        const sourceId = f.inheritedFrom?.elementId;
        const sourceName = sourceNames.get(sourceId) ?? sourceId;
        return (
          <div key={f._k} className="field-item">
            <div className="field-row">
              <input
                className="f-name"
                value={f.name}
                placeholder="Name"
                autoFocus={!f.name}
                onChange={(e) => set({ name: e.target.value })}
              />
              <select
                className="f-type"
                value={f.type}
                onChange={(e) =>
                  edit((root) => {
                    const target = listAt(root, path)[i];
                    target.type = e.target.value;
                    if (target.type === OBJECT) target.fields ??= [];
                    else delete target.fields;
                  })
                }
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <label className="f-flag" title="A list of values">
                <input type="checkbox" aria-label="List" checked={f.list} onChange={(e) => set({ list: e.target.checked })} />
              </label>
              {FIELD_FLAGS.map(({ key, hint }) => (
                <label key={key} className="f-flag" title={hint}>
                  <input type="checkbox" aria-label={key} checked={f[key]} onChange={(e) => set({ [key]: e.target.checked })} />
                </label>
              ))}
              <label
                className="f-prop"
                title="Also copy this new field to all following elements in the chain"
                style={{ visibility: f._new ? 'visible' : 'hidden' }}
              >
                <input
                  type="checkbox"
                  aria-label="Propagate"
                  checked={!!f._propagate}
                  onChange={(e) => set({ _propagate: e.target.checked })}
                />
              </label>
              <button
                type="button"
                className={`f-rm${sourceId ? ' f-unlink' : ''}`}
                title={sourceId ? 'Unlink and remove this inherited field; the source is unchanged' : 'Remove the field'}
                aria-label={sourceId ? `Unlink inherited field ${f.name}` : `Delete field ${f.name}`}
                onClick={unlink}
              >
                {sourceId ? 'Unlink' : 'Delete'}
              </button>
            </div>
            {sourceId && (
              <div className="field-lineage" title={`Source element id: ${sourceId}`}>
                Inherited from {sourceName} · {f.inheritedFrom.fieldPath.join('.')}
              </div>
            )}
            {f.type === OBJECT && (
              <div className="field-children">
                <FieldRows fields={f.fields ?? []} path={here} edit={edit} counter={counter} sourceNames={sourceNames} />
              </div>
            )}
          </div>
        );
      })}
      <button type="button" className="f-add" onClick={add}>
        + Field
      </button>
    </>
  );
}

export function useFieldsDraft(initial, parent) {
  const counter = useRef(0);
  const [fields, setFields] = useState(() => keyed(cloneFields(initial), counter));
  const [error, setError] = useState(null);
  const edit = (fn) => {
    setError(null);
    setFields((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
  };

  const getFromParent = () =>
    edit((root) => {
      for (const p of keyed(cloneFields(parent), counter)) {
        const i = root.findIndex((f) => f.name.trim() === p.name);
        if (i === -1) root.push(p);
        else root[i] = p;
      }
    });

  const validate = () => {
    const found = problem(fields);
    setError(found);
    if (found) return null;
    return {
      fields: clean(fields),
      propagate: clean(fields.filter((f) => f._new && f._propagate)),
    };
  };

  return { fields, error, edit, counter, getFromParent, validate };
}

export function FieldsEditor({ title, draft, parent, parentConflicts = [], sourceNames = new Map(), onClose }) {
  const { fields, error, edit, counter, getFromParent } = draft;
  return (
    <div className="fields-editor">
      <div className={title ? 'info-title' : 'fields-toolbar'}>
        {title}
        <button
          type="button"
          className="fields-parent"
          disabled={!parent.length}
          title={parent.length ? 'Copy all fields of the parent elements, replacing fields of the same name' : 'No parent element has fields'}
          onClick={getFromParent}
        >
          Get from parent
        </button>
        {onClose && <CloseButton onClose={onClose} />}
      </div>
      {parentConflicts.length > 0 && (
        <div className="fields-conflicts" role="status">
          {parentConflicts.map(({ name, sources, winnerId }) => (
            <div key={name}>
              <strong>{name}</strong>: {sources.map(({ sourceId, field }) =>
                `${sourceNames.get(sourceId) ?? sourceId} (${fieldShape(field)})`
              ).join('; ')}.{' '}
              {sourceNames.get(winnerId) ?? winnerId} wins by arrow order.
            </div>
          ))}
        </div>
      )}
      <div className="fields-body">
        <div className="field-row field-head">
          <span className="f-name">Name</span>
          <span className="f-type">Type</span>
          <span className="f-flag" title="A list of values">List</span>
          {FIELD_FLAGS.map(({ key, label, hint }) => (
            <span key={key} className="f-flag" title={hint}>
              {label}
            </span>
          ))}
          <span className="f-prop" title="Also copy a new field to all following elements in the chain">
            Propagate
          </span>
          <span className="f-rm" />
        </div>
        <FieldRows fields={fields} path={[]} edit={edit} counter={counter} sourceNames={sourceNames} />
      </div>
      {error && <div className="fields-error" role="alert">{error}</div>}
    </div>
  );
}

// The fields popup of an element (R9.3). onSave gets its fields and new fields to propagate.
export function FieldsDialog({ title, initial, parent, parentConflicts, sourceNames, onSave, onClose }) {
  const draft = useFieldsDraft(initial, parent);
  const backdrop = useBackdropClose(onClose);
  const modal = useModalFocus();
  const save = () => {
    const result = draft.validate();
    if (result) onSave(result.fields, result.propagate);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="info-backdrop" {...backdrop}>
      <div ref={modal} tabIndex={-1} className="fields-dialog" role="dialog" aria-modal="true" aria-label="Fields">
              <FieldsEditor title={title} draft={draft} parent={parent} parentConflicts={parentConflicts} sourceNames={sourceNames} onClose={onClose} />
        <div className="info-actions">
          <button type="button" className="primary" title="Save (Ctrl+S)" onClick={save}>
            Save
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
