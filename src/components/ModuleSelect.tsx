import { useId, useRef, useState, type SelectHTMLAttributes } from 'react';
import chevronDown from '../assets/icons/chevron-down.svg';
import type { Module } from '../state/types';
import './ModuleSelect.css';

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & {
  modules: Module[];
  value: string | null;
  onChange: (code: string | null) => void;
  /** "chip" = code chip with dot (Sort Review rows); "field" = full-width input look (Document details). */
  look?: 'chip' | 'field';
  placeholder?: string;
  /** Offer "New module…" last; choosing it calls this and keeps the module as it was. */
  onNew?: () => void;
};

/** The value of "New module…": no module code can look like this (codes are letters and digits). */
const NEW_MODULE = ':new';

/** Keys that move through a closed select (Chromium and Firefox on Windows and Linux): each one changes the value. */
const BROWSE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
/** A change this soon after such a key (or type-ahead) came from it. Picking from an open list takes far longer. */
const BROWSE_MS = 300;
/** Type-ahead joins letters typed this close together (a space then continues the search instead of opening the list). */
const TYPEAHEAD_MS = 1000;

/**
 * Native select (keyboard and screen-reader friendly) dressed as the Figma
 * module picker: colour dot + code, chevron on the right.
 *
 * "New module…" (onNew) opens the dialog when it is picked: with the mouse or a finger, or with Enter in the open list.
 * Arrowing or typing through the closed picker only rests on it (WCAG 3.2.2: moving through options never opens a
 * dialog). Then Enter or Space opens it, and a note under the picker says so.
 */
export function ModuleSelect({ modules, value, onChange, look = 'chip', placeholder = 'Pick a module', onNew, className, ...rest }: Props) {
  const current = modules.find((m) => m.code === value);
  /** The keyboard rests on "New module…" in the closed picker; the module stays as it was until a module is picked. */
  const [resting, setResting] = useState(false);
  const browsedAt = useRef(-Infinity);
  const typedAt = useRef(-Infinity);
  const hintId = useId();
  const { onKeyDown, onBlur, onPointerDown, ...selectProps } = rest;
  const describedBy = [selectProps['aria-describedby'], resting ? hintId : null].filter(Boolean).join(' ') || undefined;
  const openNew = () => {
    setResting(false);
    onNew?.();
  };
  return (
    <>
      <div className={`mselect mselect--${look}${current && !resting ? '' : ' mselect--empty'}${className ? ` ${className}` : ''}`}>
        <span className="mselect__face" aria-hidden="true">
          {resting ? (
            <span className="mselect__placeholder">New module…</span>
          ) : current ? (
            look === 'chip' ? (
              <span className="mselect__chip">
                <span className="mselect__dot" style={{ background: current.color }} />
                <span className="mselect__code">{current.code}</span>
              </span>
            ) : (
              <span className="mselect__text">
                {current.code} ({current.name})
              </span>
            )
          ) : (
            <span className="mselect__placeholder">{placeholder}</span>
          )}
          <img src={chevronDown} alt="" width={16} height={16} />
        </span>
        <select
          className="mselect__native"
          {...selectProps}
          aria-describedby={describedBy}
          value={resting ? NEW_MODULE : (value ?? '')}
          onChange={(e) => {
            if (e.target.value !== NEW_MODULE) {
              setResting(false);
              onChange(e.target.value || null);
            } else if (performance.now() - browsedAt.current < BROWSE_MS) {
              setResting(true);
            } else {
              // The select is controlled: picking "New module…" leaves it showing the module it had.
              openNew();
            }
          }}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            if (e.defaultPrevented) return;
            if (resting && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              openNew();
              return;
            }
            if (resting && e.key === 'Escape') {
              setResting(false);
              return;
            }
            const now = performance.now();
            const typed = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
            // Alt+ArrowDown opens the list; a space opens it too unless it continues a type-ahead search.
            if ((BROWSE_KEYS.has(e.key) && !e.altKey) || (typed && (e.key !== ' ' || now - typedAt.current < TYPEAHEAD_MS))) {
              browsedAt.current = now;
              if (typed) typedAt.current = now;
            }
          }}
          onBlur={(e) => {
            onBlur?.(e);
            setResting(false);
          }}
          onPointerDown={(e) => {
            onPointerDown?.(e);
            // A pick from the list the pointer opens is deliberate.
            browsedAt.current = -Infinity;
            setResting(false);
          }}
        >
          {!current && <option value="">{placeholder}</option>}
          {modules.map((m) => (
            <option key={m.code} value={m.code}>
              {m.code} · {m.name}
            </option>
          ))}
          {onNew && <option value={NEW_MODULE}>New module…</option>}
        </select>
      </div>
      {/* Always there when "New module…" is offered, so screen readers announce the note when it appears. */}
      {onNew && (
        <span className="mselect__hint" id={hintId} aria-live="polite">
          {resting ? 'Press Enter to add a new module' : ''}
        </span>
      )}
    </>
  );
}
