/** Small pieces shared by the Document Viewer, Document details and Search screens. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import checkIcon from '../../assets/icons/check.svg';
import { ButtonLink } from '../../components/Button';
import { Owl } from '../../components/Owl/Owl';
import './shared.css';

/** Unknown document id (deleted, or an old link). */
export function DocNotFound() {
  return (
    <div className="page docnf">
      <div className="empty-state docnf__box">
        <Owl mood="confused" size={110} />
        <h1 className="empty-state__title">Document not found</h1>
        <p className="empty-state__text">It may have been deleted. Everything else is still in your library.</p>
        <ButtonLink to="/dashboard" variant="secondary">
          Go to dashboard
        </ButtonLink>
      </div>
    </div>
  );
}

/*
 * Document screens (viewer, details) on screen, by document id. Deleting a document waits until none
 * shows it any more: route changes render as transitions while the store update renders at once, so
 * deleting first would flash "Document not found" on the screen being left.
 */
const openDocScreens = new Map<string, number>();
const docScreenChecks = new Set<() => void>();

export function useDocScreen(id: string) {
  useEffect(() => {
    openDocScreens.set(id, (openDocScreens.get(id) ?? 0) + 1);
    return () => {
      const n = (openDocScreens.get(id) ?? 1) - 1;
      if (n > 0) openDocScreens.set(id, n);
      else openDocScreens.delete(id);
      // After the whole commit, so a screen for the same document mounting in it counts.
      docScreenChecks.forEach((check) => queueMicrotask(check));
    };
  }, [id]);
}

/** Resolves once no viewer or details screen shows the document (or after `maxMs`, whichever is first). */
export function whenDocScreensClosed(id: string, maxMs = 1500): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      docScreenChecks.delete(check);
      window.clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (!openDocScreens.has(id)) done();
    };
    const timer = window.setTimeout(done, maxMs);
    docScreenChecks.add(check);
  });
}

export type MenuItem = {
  value: string;
  label: string;
  /** Colour dot before the label (module colour). */
  color?: string;
  /** Radio items show a check when selected; leave undefined for plain actions. */
  checked?: boolean;
  danger?: boolean;
};

/**
 * Small popup menu (filter chips on Search, "..." on a note). Not in Figma as an
 * open state; styled like the Module Filter menu. Arrow keys, Enter, Esc work.
 */
export function DocMenu({
  trigger,
  triggerClass,
  triggerId,
  triggerLabel,
  menuLabel,
  items,
  onSelect,
  align = 'start',
  header,
}: {
  trigger: ReactNode;
  triggerClass: string;
  /** id of the trigger button, so a screen can move focus back to it. */
  triggerId?: string;
  triggerLabel?: string;
  menuLabel: string;
  items: MenuItem[];
  onSelect: (value: string) => void;
  align?: 'start' | 'end';
  /** Static content above the items (shown, not announced: the trigger already names it). */
  header?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Fixed position so the menu is never clipped by a scrolling list (e.g. the notes list).
  const [pos, setPos] = useState<CSSProperties>({});
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onMove = (e: Event) => {
      if (!(e.target instanceof Node) || !root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus();
  }, [open, active]);

  // Placed from its measured size before it paints: below the trigger, or above when only that fits, and
  // always inside the screen (a long module name on a phone would otherwise run past the right edge).
  useLayoutEffect(() => {
    if (!open) return;
    const r = button.current?.getBoundingClientRect();
    const m = menu.current;
    if (!r || !m) return;
    const EDGE = 8;
    const GAP = 6;
    const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
    const vh = Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight);
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const below = vh - EDGE - (r.bottom + GAP);
    const above = r.top - GAP - EDGE;
    const up = h > below && above > below;
    const room = up ? above : below;
    const left = Math.max(EDGE, Math.min(align === 'end' ? r.right - w : r.left, vw - EDGE - w));
    const transformOrigin = `${align === 'end' ? 'right' : 'left'} ${up ? 'bottom' : 'top'}`;
    if (room < Math.min(h, 160)) {
      // No real room on either side (trigger near both edges of a short window): cover it, keep it on screen.
      const most = vh - 2 * EDGE;
      const top = Math.max(EDGE, Math.min(r.bottom + GAP, vh - EDGE - Math.min(h, most)));
      setPos({ top, left, maxHeight: h > most ? most : undefined, transformOrigin });
    } else {
      // Scrolls inside only when it is taller than the room it has.
      setPos({ top: up ? r.top - GAP - Math.min(h, room) : r.bottom + GAP, left, maxHeight: h > room ? room : undefined, transformOrigin });
    }
  }, [open, align]);

  // A menu that scrolls inside keeps the active item in view, also right after it is placed (the item
  // got focus while the menu was still being measured, so focus alone would not have scrolled to it).
  useLayoutEffect(() => {
    const m = menu.current;
    const it = itemRefs.current[active];
    if (!open || !m || !it || m.scrollHeight <= m.clientHeight) return;
    if (it.offsetTop < m.scrollTop) m.scrollTop = it.offsetTop - 6;
    else if (it.offsetTop + it.offsetHeight > m.scrollTop + m.clientHeight) m.scrollTop = it.offsetTop + it.offsetHeight - m.clientHeight + 6;
  }, [open, active, pos]);

  const show = () => {
    // Measured at the top left corner (full width available), then placed by the layout effect above.
    setPos({ top: 0, left: 0 });
    setActive(Math.max(0, items.findIndex((i) => i.checked)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    // The trigger was just used, so it is on screen; without preventScroll the shell's scroll padding (owl
    // clearance) can move the page when the trigger sits near the bottom.
    button.current?.focus({ preventScroll: true });
  };

  const onMenuKey = (e: KeyboardEvent) => {
    const n = items.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % n);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + n) % n);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(n - 1);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className={`docmenu docmenu--${align}`} ref={root}>
      <button
        ref={button}
        id={triggerId}
        type="button"
        className={triggerClass}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            show();
          }
        }}
      >
        {trigger}
      </button>
      {open && (
        <div ref={menu} className="docmenu__menu" role="menu" id={menuId} aria-label={menuLabel} style={pos} onKeyDown={onMenuKey}>
          {header && (
            <div className="docmenu__header" aria-hidden="true">
              {header}
            </div>
          )}
          {items.map((it, i) => (
            <button
              key={it.value}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role={it.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={it.checked}
              tabIndex={i === active ? 0 : -1}
              className={`docmenu__item${it.checked ? ' docmenu__item--on' : ''}${it.danger ? ' docmenu__item--danger' : ''}`}
              onClick={() => {
                close();
                onSelect(it.value);
              }}
            >
              {it.color && <span className="docmenu__dot" style={{ background: it.color }} aria-hidden="true" />}
              <span className="docmenu__label">{it.label}</span>
              {it.checked !== undefined && <img className="docmenu__check" src={checkIcon} alt="" width={16} height={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
