import { useEffect, useId, useRef, type ReactNode } from 'react';
import './Dialog.css';

/**
 * Modal dialog on the native <dialog> element (focus trap, Esc to close, focus back where it was). Not in Figma;
 * styled like the cards. The content is read as the dialog's description, unless a `description` is given: a dialog
 * with a form gives a short line instead of having every field read out as its description.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  className,
  children,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
  actions: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);
  /** The control that opened the dialog: focus goes back there on close (browsers that don't do it themselves). */
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const bodyId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
    }
    if (!open && d.open) {
      d.close();
      const back = opener.current;
      opener.current = null;
      const lost = document.activeElement === document.body || d.contains(document.activeElement);
      if (back?.isConnected && lost) back.focus({ preventScroll: true });
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog${className ? ` ${className}` : ''}`}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === ref.current;
      }}
      onClick={(e) => {
        // A text selection that started in a field and ended on the backdrop must not close (and lose) the form.
        if (e.target === ref.current && downOnBackdrop.current) onClose();
        downOnBackdrop.current = false;
      }}
      aria-labelledby={titleId}
      aria-describedby={description || children ? bodyId : undefined}
    >
      <div className="dialog__body">
        <h2 id={titleId} className="dialog__title">
          {title}
        </h2>
        {description && (
          <p id={bodyId} className="dialog__description">
            {description}
          </p>
        )}
        {children && (
          <div id={description ? undefined : bodyId} className="dialog__content">
            {children}
          </div>
        )}
        <div className="dialog__actions">{actions}</div>
      </div>
    </dialog>
  );
}
