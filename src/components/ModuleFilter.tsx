import { useEffect, useId, useRef, useState } from 'react';
import filterIcon from '../assets/icons/filter.svg';
import filterIconOpen from '../assets/icons/filter-open.svg';
import chevronDown from '../assets/icons/chevron-down.svg';
import chevronUp from '../assets/icons/chevron-up.svg';
import allIcon from '../assets/icons/all-modules.svg';
import checkIcon from '../assets/icons/check.svg';
import type { Module } from '../state/types';
import './ModuleFilter.css';

type Props = {
  modules: Module[];
  counts: Record<string, number>;
  total: number;
  value: string; // 'all' or a module code
  onChange: (v: string) => void;
};

/** Module Filter dropdown (139:3006): closed and open states, click to open, pick a module. */
export function ModuleFilter({ modules, counts, total, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const options = ['all', ...modules.map((m) => m.code)];
  const [active, setActive] = useState(0);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = modules.find((m) => m.code === value);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.indexOf(value)));
    const onDoc = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    return () => document.removeEventListener('pointerdown', onDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) optionRefs.current[active]?.focus();
  }, [open, active]);

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    // The focused option unmounts with the menu: hand focus back to the trigger.
    requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('.mfilter__trigger')?.focus());
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>('.mfilter__trigger')?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + options.length) % options.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="mfilter" ref={root}>
      <button
        type="button"
        className={`mfilter__trigger${open ? ' mfilter__trigger--open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <img src={open ? filterIconOpen : filterIcon} alt="" width={18} height={18} />
        {selected ? (
          <>
            <span className="mfilter__dot" style={{ background: selected.color }} />
            <span className="mfilter__code">{selected.code}</span>
            <span className="mfilter__name">{selected.name}</span>
          </>
        ) : (
          <span className="mfilter__label">All modules</span>
        )}
        <img src={open ? chevronUp : chevronDown} alt="" width={16} height={16} />
      </button>

      {open && (
        <div className="mfilter__menu" role="listbox" id={listId} aria-label="Filter by module" onKeyDown={onMenuKey}>
          <p className="mfilter__header">Filter by module</p>
          <div className="mfilter__group">
            <button
              ref={(el) => {
                optionRefs.current[0] = el;
              }}
              type="button"
              role="option"
              aria-selected={value === 'all'}
              tabIndex={active === 0 ? 0 : -1}
              className={`mfilter__option${value === 'all' ? ' mfilter__option--on' : ''}`}
              onClick={() => pick('all')}
            >
              <img src={allIcon} alt="" width={16} height={16} />
              <span className="mfilter__option-label">All modules</span>
              <span className="mfilter__count">{total}</span>
              <img className="mfilter__check" src={checkIcon} alt="" width={16} height={16} />
            </button>
          </div>
          <div className="mfilter__divider" />
          <div className="mfilter__group mfilter__group--modules">
            {modules.map((m, i) => (
              <button
                key={m.code}
                ref={(el) => {
                  optionRefs.current[i + 1] = el;
                }}
                type="button"
                role="option"
                aria-selected={value === m.code}
                tabIndex={active === i + 1 ? 0 : -1}
                className={`mfilter__option${value === m.code ? ' mfilter__option--on' : ''}`}
                onClick={() => pick(m.code)}
              >
                <span className="mfilter__dot" style={{ background: m.color }} />
                <span className="mfilter__option-code">{m.code}</span>
                <span className="mfilter__option-name">{m.name}</span>
                <span className="mfilter__count">{counts[m.code] ?? 0}</span>
                <img className="mfilter__check" src={checkIcon} alt="" width={16} height={16} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
