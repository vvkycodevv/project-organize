import type { SelectHTMLAttributes } from 'react';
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
};

/**
 * Native select (keyboard and screen-reader friendly) dressed as the Figma
 * module picker: colour dot + code, chevron on the right.
 */
export function ModuleSelect({ modules, value, onChange, look = 'chip', placeholder = 'Select module', className, ...rest }: Props) {
  const current = modules.find((m) => m.code === value);
  return (
    <div className={`mselect mselect--${look}${current ? '' : ' mselect--empty'}${className ? ` ${className}` : ''}`}>
      <span className="mselect__face" aria-hidden="true">
        {current ? (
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
      <select className="mselect__native" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} {...rest}>
        {!current && <option value="">{placeholder}</option>}
        {modules.map((m) => (
          <option key={m.code} value={m.code}>
            {m.code} · {m.name}
          </option>
        ))}
      </select>
    </div>
  );
}
