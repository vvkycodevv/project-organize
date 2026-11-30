import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import './Input.css';

/** Input (43:677): 44px tall, bg colour, strong border, 10px radius. */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return <input ref={ref} className={`input${invalid ? ' input--invalid' : ''}${className ? ` ${className}` : ''}`} aria-invalid={invalid || undefined} {...rest} />;
});

/** Label + input + optional hint/error, as used in Setup, Settings and Document details. */
export function Field({
  label,
  hint,
  error,
  children,
  id,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  id?: string;
  children: (id: string, describedBy?: string) => ReactNode;
}) {
  const auto = useId();
  const fieldId = id ?? auto;
  const msgId = `${fieldId}-msg`;
  return (
    <div className="field">
      <label className="field__label" htmlFor={fieldId}>
        {label}
      </label>
      {children(fieldId, error || hint ? msgId : undefined)}
      {error ? (
        <p className="field__error" id={msgId} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field__hint" id={msgId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
