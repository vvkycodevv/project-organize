import { useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { MODULE_PALETTE } from '../config';
import { cleanCode, codeForNew, colourName, moduleCodeError, moduleNameError, nextModuleColor } from '../lib/modules';
import { actions, getState } from '../state/store';
import type { Module } from '../state/types';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Field, Input } from './Input';
import './NewModuleDialog.css';

/**
 * "New module…" in Sort Review and "Add module" on the Dashboard: name, code and colour, checked like Setup and
 * Settings (lib/modules.ts). Adds the module to the library and hands it to `onAdded`; Escape, Cancel or the backdrop
 * close it without adding anything, and focus goes back to the control that opened it.
 */
export function NewModuleDialog({
  open,
  onClose,
  onAdded,
  description,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (m: Module) => void;
  /** A short line under the title: what happens with the new module. */
  description: string;
}) {
  const formId = useId();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New module"
      description={description}
      className="module-dialog"
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId}>
            Add module
          </Button>
        </>
      }
    >
      {/* Mounted while open, so every opening starts blank. */}
      {open && (
        <ModuleForm
          id={formId}
          onAdded={(m) => {
            onAdded(m);
            onClose();
          }}
        />
      )}
    </Dialog>
  );
}

function ModuleForm({ id, onAdded }: { id: string; onAdded: (m: Module) => void }) {
  const modules = getState().modules;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [color, setColor] = useState(() => nextModuleColor(modules.map((m) => m.color)));
  const [errors, setErrors] = useState<{ name?: string; code?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const radioName = useId();
  const taken = modules.map((m) => m.code);
  const suggestion = name.trim() ? codeForNew(name, taken) : '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Checked against the library as it is now: another tab may have added a module meanwhile.
    const now = getState().modules;
    const next = { name: moduleNameError(name), code: moduleCodeError(code, now) };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.code) return codeRef.current?.focus();
    const m: Module = {
      code: code || codeForNew(name, now.map((x) => x.code)),
      name: name.trim(),
      color,
    };
    actions.addModule(m);
    onAdded(m);
  };

  return (
    <form id={id} className="module-dialog__form" onSubmit={submit} noValidate>
      <Field label="Name" error={errors.name}>
        {(fieldId, describedBy) => (
          <Input
            ref={nameRef}
            id={fieldId}
            value={name}
            placeholder="e.g. Economics"
            autoComplete="off"
            aria-required="true"
            invalid={!!errors.name}
            aria-describedby={describedBy}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((er) => ({ ...er, name: moduleNameError(e.target.value) }));
            }}
          />
        )}
      </Field>
      <Field
        label="Code (optional)"
        error={errors.code}
        hint={`Helps sort files named like ${code || suggestion || 'ECON'}_W08_slides.pdf`}
      >
        {(fieldId, describedBy) => (
          <Input
            ref={codeRef}
            id={fieldId}
            className="module-dialog__code"
            value={code}
            placeholder={suggestion || 'e.g. ECON'}
            autoComplete="off"
            spellCheck={false}
            invalid={!!errors.code}
            aria-describedby={describedBy}
            onChange={(e) => {
              const c = cleanCode(e.target.value);
              setCode(c);
              // A code that is taken says so as it is typed, as in Setup.
              setErrors((er) => ({ ...er, code: moduleCodeError(c, getState().modules) }));
            }}
          />
        )}
      </Field>
      <fieldset className="module-dialog__colours">
        <legend className="field__label">Colour</legend>
        <div className="module-dialog__swatches">
          {MODULE_PALETTE.map((c) => (
            <label key={c} className="module-dialog__swatch" style={{ '--swatch': c } as CSSProperties} title={colourName(c)}>
              <input
                type="radio"
                className="module-dialog__radio"
                name={radioName}
                value={c}
                checked={color === c}
                onChange={() => setColor(c)}
                aria-label={colourName(c)}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </form>
  );
}
