import { useRef } from 'react';
import './ViewToggle.css';

/** View Toggle (76:2638) and the same segmented look for Settings (Light/Dark, On/Off...). */
export function SegmentedToggle<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (to: number) => {
    onChange(options[to].value);
    refs.current[to]?.focus();
  };
  return (
    <div className={`segmented${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o, idx) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={`segmented__item${o.value === value ? ' segmented__item--on' : ''}`}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const i = options.findIndex((x) => x.value === value);
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              move((i + 1) % options.length);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault();
              move((i - 1 + options.length) % options.length);
            }
          }}
        >
          <span className="segmented__label" data-label={o.label}>
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ViewToggle({ value, onChange }: { value: 'list' | 'grid'; onChange: (v: 'list' | 'grid') => void }) {
  return (
    <SegmentedToggle
      label="Layout"
      value={value}
      onChange={onChange}
      options={[
        { value: 'list', label: 'List' },
        { value: 'grid', label: 'Grid' },
      ]}
    />
  );
}
