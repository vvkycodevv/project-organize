import type { ButtonHTMLAttributes } from 'react';
import './ModuleChip.css';

type ChipProps = {
  /** Module code, rendered in IBM Plex Mono. */
  code?: string;
  /** Meta text or a plain filter label ("All", "Date: Any"). */
  label?: string;
  /** Dot colour (module colour). Omit for a chip without a dot. */
  color?: string;
  selected?: boolean;
  className?: string;
};

/**
 * Module Chip (43:679). Presets from the Figma description:
 * code only, code + meta ("PRG 4 docs"), or a plain filter label without dot.
 */
export function ModuleChip({ code, label, color, selected, className }: ChipProps) {
  return (
    <span className={chipClass(selected, className)}>
      <ChipInner code={code} label={label} color={color} />
    </span>
  );
}

export function ModuleChipButton({ code, label, color, selected, className, ...rest }: ChipProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`${chipClass(selected, className)} chip--button`} aria-pressed={selected} {...rest}>
      <ChipInner code={code} label={label} color={color} />
    </button>
  );
}

function chipClass(selected?: boolean, className?: string) {
  return `chip${selected ? ' chip--selected' : ''}${className ? ` ${className}` : ''}`;
}

function ChipInner({ code, label, color }: Pick<ChipProps, 'code' | 'label' | 'color'>) {
  return (
    <>
      {color && <span className="chip__dot" style={{ background: color }} aria-hidden="true" />}
      {code && <span className="chip__code">{code}</span>}
      {label && <span className="chip__label">{label}</span>}
    </>
  );
}

export function ModuleDot({ color, size = 10 }: { color: string; size?: number }) {
  return <span className="module-dot" style={{ background: color, width: size, height: size }} aria-hidden="true" />;
}
