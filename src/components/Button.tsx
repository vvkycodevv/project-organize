import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import './Button.css';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'md' | 'sm';

type Common = { variant?: Variant; size?: Size; children: ReactNode; className?: string };

function cls(variant: Variant, size: Size, className?: string) {
  return `btn btn--${variant}${size === 'sm' ? ' btn--sm' : ''}${className ? ` ${className}` : ''}`;
}

/** Button/Primary (43:673) and Button/Secondary (43:675). */
export const Button = forwardRef<HTMLButtonElement, Common & ButtonHTMLAttributes<HTMLButtonElement>>(function Button(
  { variant = 'secondary', size = 'md', className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={cls(variant, size, className)} {...rest}>
      {children}
    </button>
  );
});

export function ButtonLink({ variant = 'secondary', size = 'md', className, children, ...rest }: Common & LinkProps) {
  return (
    <Link className={cls(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
