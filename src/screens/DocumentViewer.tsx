import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import minusIcon from '../assets/icons/minus.svg';
import plusIcon from '../assets/icons/plus.svg';
import { Button, ButtonLink } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { DocPreview, PAGE_ASPECT } from '../components/DocPreview';
import { MiniPage } from '../components/PaperPage';
import { fmtDate, plural } from '../lib/dates';
import { getFile } from '../lib/fileStore';
import { actions, docById, getState, moduleColor, useAppState } from '../state/store';
import type { Doc, Note } from '../state/types';
import { showToast, useCornerOwl } from '../state/ui';
import { hasDraft } from './doc/drafts';
import { NotesPanel } from './doc/NotesPanel';
import { notesAskFrom, pageAnnotations, pinNumbers, type NotesAsk } from './doc/notes';
import { BackLink, DocPath } from './doc/DocPath';
import { PassageFlash, SelectionNote } from './doc/PagePassage';
import type { PickedPassage } from './doc/passage';
import { DocNotFound, useDocScreen } from './doc/shared';
import './DocumentViewer.css';
import { Icon } from '../components/Icon';

const PAGE_H = 755;
const ZOOMS = [50, 75, 100, 125, 150, 175, 200];

/** 2.10 Document Viewer, 2.11 Document Notes (?panel=notes) and 2.11e (no notes). Supports ?page=N. */
export function DocumentViewer() {
  const { id } = useParams();
  const state = useAppState();
  const doc = docById(state, id);
  // 2.10 / 2.11 have no corner owl.
  useCornerOwl('idle', null, true);

  useEffect(() => {
    if (id && docById(getState(), id)) actions.markOpened(id);
  }, [id]);

  if (!doc) return <DocNotFound />;
  return <ViewerBody key={doc.id} doc={doc} color={moduleColor(state, doc.module)} />;
}

function ViewerBody({ doc, color }: { doc: Doc; color: string }) {
  useDocScreen(doc.id);
  const [params, setParams] = useSearchParams();
  const notesOpen = params.get('panel') === 'notes';
  const pages = Math.max(1, doc.pages || 1);
  const page = Math.min(pages, Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1));
  const [zoom, setZoom] = useState(100);
  const [dialog, setDialog] = useState<'demo' | 'missing' | null>(null);
  const pins = useMemo(() => pinNumbers(doc), [doc]);

  // The page renderer only needs a new document object when the file itself changes (fileAt: stored again),
  // so adding notes or marking it opened does not re-render the PDF page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const previewDoc = useMemo(() => doc, [doc.id, doc.hasFile, doc.kind, doc.pages, doc.fileAt]);

  const setPage = useCallback(
    (p: number) => {
      const n = Math.min(pages, Math.max(1, p));
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (n === 1) next.delete('page');
          else next.set('page', String(n));
          return next;
        },
        { replace: true },
      );
    },
    [pages, setParams],
  );

  // "Take notes" (here or in Details) brings the composer into view and puts the cursor in it, and a note linked
  // from Details or Search is brought into view (below the fold on stacked layouts). Deep links typed by hand,
  // Back and Forward open the panel without moving the page or focus.
  const location = useLocation();
  const navigate = useNavigate();
  const [notesAsk, setNotesAsk] = useState<NotesAsk | null>(() => notesAskFrom(location.state));
  const clearNotesAsk = useCallback(() => setNotesAsk(null), []);
  // A link asks through the history entry's state: drop it from the entry once read, so coming back to this
  // entry later (Back, Forward, saving Details opened from here) does not move the page or focus again.
  const askedByLink = notesAskFrom(location.state) !== null;
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (askedByLink) navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [askedByLink, navigate, pathname, search, hash]);

  const toggleNotes = () => {
    // The draft stays (drafts.ts); say so, so closing the panel never looks like it threw text away.
    if (notesOpen && hasDraft(doc.id)) showToast({ text: 'Draft kept for next time' }, 4000);
    setNotesAsk(notesOpen ? null : 'compose');
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (notesOpen) next.delete('panel');
        else next.set('panel', 'notes');
        return next;
      },
      { replace: true },
    );
  };

  // "Add note to selection" on the page: the notes panel opens (when hidden) with the passage and its page filled
  // in and the cursor in the note.
  const addFromSelection = useCallback(
    (passage: PickedPassage) => {
      setNotesAsk({ passage: { ...passage, page } });
      if (!notesOpen) {
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('panel', 'notes');
            return next;
          },
          { replace: true },
        );
      }
    },
    [page, notesOpen, setParams],
  );

  // Whether the page on screen has text to select: a scan or photo without text recognition has none, so the notes
  // panel does not offer to pick a passage on it. Until the page's text is read, a real file is taken to have some
  // (most do), so the panel's wording does not change while each page loads.
  const [pageText, setPageText] = useState<{ page: number; has: boolean } | null>(null);
  const onPageText = useCallback(
    (p: number, has: boolean) => setPageText((was) => (was?.page === p && was.has === has ? was : { page: p, has })),
    [],
  );
  const selectable = doc.hasFile && (pageText?.page === page ? pageText.has : true);

  // A note's page reference shows its page and, for a moment, its linked passage there.
  const [flash, setFlash] = useState<{ key: number; page: number; note: Note } | null>(null);
  const clearFlash = useCallback(() => setFlash(null), []);
  const goToNote = useCallback(
    (p: number, note: Note) => {
      setPage(p);
      setFlash(note.quote ? { key: Date.now(), page: p, note } : null);
    },
    [setPage],
  );

  // One page on or back. Each step counts from the page in the address bar, which changes at once; `page`
  // lags while route updates render, and any render in between (a page reporting its shape, say) would
  // otherwise make fast repeats count from a stale page.
  const stepPage = useCallback(
    (d: number) => {
      // Clamped the same way as `page`, so ?page=99 on 12 pages steps from the page 12 on screen.
      const live = /[?&]page=(\d+)/.exec(window.location.hash);
      const current = Math.min(pages, Math.max(1, (live && parseInt(live[1], 10)) || 1));
      setPage(current + d);
    },
    [pages, setPage],
  );
  const atFirstPage = page <= 1;
  const atLastPage = page >= pages;

  // Keyboard paging: ArrowLeft/Right and PageUp/Down (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="menu"], [role="radiogroup"], dialog')) return;
      const d = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      stepPage(d);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepPage]);

  // 100% = the page in its own shape, at most as tall as the Figma page (755; 534 wide for A4-like pages),
  // shrunk to fit the viewer on smaller windows. Slides (landscape PDF pages) fill the stage width.
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 534 + 24, h: PAGE_H });
  const [aspect, setAspect] = useState(PAGE_ASPECT);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStage((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = Math.round(Math.max(160, Math.min(stage.w - 24, stage.h * aspect, PAGE_H * aspect)));
  const width = Math.round((fit * zoom) / 100);
  const atMinZoom = zoom <= ZOOMS[0];
  const atMaxZoom = zoom >= ZOOMS[ZOOMS.length - 1];

  // Keep the current page's thumbnail in view by scrolling the rail itself. Not scrollIntoView():
  // in Chromium that moves the sequential focus starting point, so the next Tab would jump into the rail.
  const railRef = useRef<HTMLElement>(null);
  useEffect(() => {
    stageRef.current?.scrollTo({ top: 0 });
    const reveal = () => {
      const rail = railRef.current;
      const thumb = rail?.querySelector<HTMLElement>(`[data-viewer-thumb="${page}"]`);
      if (!rail || !thumb) return;
      const r = rail.getBoundingClientRect();
      const t = thumb.getBoundingClientRect();
      const padTop = parseFloat(getComputedStyle(rail).paddingTop) || 0;
      const padBottom = parseFloat(getComputedStyle(rail).paddingBottom) || 0;
      if (t.top < r.top + padTop) rail.scrollTop += t.top - r.top - padTop;
      else if (t.bottom > r.bottom - padBottom) rail.scrollTop += t.bottom - r.bottom + padBottom;
    };
    reveal();
    // Web fonts arriving after the first layout change the thumbnail label heights: check again once they are in.
    let live = true;
    void document.fonts?.ready.then(() => live && reveal());
    return () => {
      live = false;
    };
  }, [page]);

  const zoomStep = (d: number) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + d))]);

  /** Saves the original file under its own name; opening the download opens it in the computer's own app. */
  const download = async () => {
    if (!doc.hasFile) return setDialog('demo');
    const blob = await getFile(doc.id).catch(() => undefined);
    if (!blob) return setDialog('missing');
    const url = URL.createObjectURL(blob);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const ann = notesOpen && !doc.hasFile ? pageAnnotations(doc, page, pins) : { highlights: [] as number[], markers: [] as [number, string][] };

  return (
    <div className={`page page--fit viewer${notesOpen ? ' viewer--notes' : ''}`}>
      <header className="viewer__header">
        <BackLink />
        <div className="viewer__head">
          <div className="viewer__titles">
            <DocPath doc={doc} color={color}>
              <h1 className="viewer__title" title={doc.title} aria-current="page">
                {doc.title}
              </h1>
            </DocPath>
            <p className="viewer__info">
              {fmtDate(doc.date)} · {doc.kind} · {plural(pages, 'page')}
            </p>
          </div>
          <div className="viewer__actions">
            <Button variant="secondary" onClick={toggleNotes} aria-expanded={notesOpen}>
              {notesOpen ? 'Hide notes' : 'Take notes'}
            </Button>
            <ButtonLink variant="secondary" to={`/doc/${doc.id}/details`} state={{ fromViewer: doc.id }}>
              Edit details
            </ButtonLink>
            <Button variant="primary" onClick={() => void download()}>
              <Icon name="download" />
              Download
            </Button>
          </div>
        </div>
      </header>

      <div className="viewer__split">
        <section className="viewer__panel" aria-label={`${doc.title}, page ${page} of ${pages}`}>
          <nav className="viewer__rail" aria-label="Pages" ref={railRef}>
            {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                data-viewer-thumb={p}
                className={`viewer__thumb${p === page ? ' viewer__thumb--on' : ''}`}
                aria-label={`Page ${p}`}
                aria-current={p === page ? 'page' : undefined}
                onClick={() => setPage(p)}
              >
                {doc.hasFile ? <LazyThumb doc={previewDoc} page={p} active={p === page} aspect={aspect} /> : <MiniPage active={p === page} />}
                <span className="viewer__thumb-num">{p}</span>
              </button>
            ))}
          </nav>

          <div className="viewer__stage" ref={stageRef}>
            <div className="viewer__page" style={{ width }}>
              <DocPreview
                doc={previewDoc}
                page={page}
                highlights={ann.highlights}
                markers={ann.markers}
                fit="grow"
                width={width}
                textLayer
                onAspect={setAspect}
                onPageText={onPageText}
              />
              {doc.hasFile && <SelectionNote page={page} onAdd={addFromSelection} />}
              <PassageFlash doc={doc} flash={flash} onDone={clearFlash} />
            </div>
          </div>

          <div className="viewer__controls">
            {/* The only page control on phones, where the rail is hidden. aria-disabled, not disabled, as for zoom. */}
            <div className="viewer__pager">
              {pages > 1 && (
                <button
                  type="button"
                  className="viewer__zoom-btn viewer__page-btn"
                  aria-label="Previous page"
                  aria-disabled={atFirstPage || undefined}
                  onClick={() => !atFirstPage && stepPage(-1)}
                >
                  <Icon name="back" />
                </button>
              )}
              {/* Sized for the longest label, so the arrows stay put under the pointer while paging. */}
              <span className="viewer__page-of">
                <span aria-live="polite">
                  Page {page} of {pages}
                </span>
                <span className="viewer__page-of-max" aria-hidden="true">
                  Page {pages} of {pages}
                </span>
              </span>
              {pages > 1 && (
                <button
                  type="button"
                  className="viewer__zoom-btn viewer__page-btn viewer__page-btn--next"
                  aria-label="Next page"
                  aria-disabled={atLastPage || undefined}
                  onClick={() => !atLastPage && stepPage(1)}
                >
                  <Icon name="back" />
                </button>
              )}
            </div>
            <span className="viewer__divider" aria-hidden="true" />
            {/* aria-disabled, not disabled: the pressed button keeps focus at 50% / 200%. */}
            <div className="viewer__zoom" role="group" aria-label="Zoom">
              <button
                type="button"
                className="viewer__zoom-btn"
                aria-label="Zoom out"
                aria-disabled={atMinZoom || undefined}
                onClick={() => !atMinZoom && zoomStep(-1)}
              >
                <img src={minusIcon} alt="" width={16} height={16} />
              </button>
              <span className="viewer__zoom-level" aria-live="polite">
                <span className="visually-hidden">Zoom </span>
                {zoom}%
              </span>
              <button
                type="button"
                className="viewer__zoom-btn"
                aria-label="Zoom in"
                aria-disabled={atMaxZoom || undefined}
                onClick={() => !atMaxZoom && zoomStep(1)}
              >
                <img src={plusIcon} alt="" width={16} height={16} />
              </button>
            </div>
          </div>
        </section>

        {/* Numbered pins match the markers drawn on demo pages; real files have no markers to point to. */}
        {notesOpen && (
          <NotesPanel
            doc={doc}
            page={page}
            selectable={selectable}
            pins={pins}
            showPins={!doc.hasFile}
            onGoToPage={goToNote}
            ask={notesAsk}
            onAsked={clearNotesAsk}
          />
        )}
      </div>

      <Dialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialog === 'missing' ? 'File not found' : 'This is a demo document'}
        actions={
          <Button variant="primary" onClick={() => setDialog(null)}>
            {dialog === 'missing' ? 'OK' : 'Got it'}
          </Button>
        }
      >
        {dialog === 'missing'
          ? 'The file for this document is no longer stored on this computer. Drop it again to bring it back.'
          : `Demo documents come without a file, so there is nothing to download. Drop your own files on the owl to try it with real ones.`}
      </Dialog>
    </div>
  );
}

/** Rail thumbnail of a real file: rendered only once it scrolls into view. */
function LazyThumb({ doc, page, active, aspect }: { doc: Doc; page: number; active: boolean; aspect: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  // The frame takes the page's own shape (slides are wide); until this page is read, the shown page's shape.
  const [own, setOwn] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const isPdf = doc.kind === 'PDF';
  const a = isPdf ? (own ?? aspect) : PAGE_ASPECT;
  // Inner box of the 64 x 90 frame is 60 x 86; A4-like pages keep exactly that, like the Mini Page.
  const innerH = Math.abs(a - PAGE_ASPECT) < 0.03 ? 86 : Math.min(86, Math.max(20, Math.round(60 / a)));
  const innerW = Math.min(60, Math.round(innerH * a));
  const preview = (
    <DocPreview doc={doc} page={page} highlights={[]} showPageNumber={false} onAspect={isPdf ? setOwn : undefined} />
  );
  return (
    <span
      ref={ref}
      className={`viewer__lazy${active ? ' viewer__lazy--on' : ''}`}
      style={innerH !== 86 ? { height: innerH + 4 } : undefined}
      aria-hidden="true"
    >
      {!visible ? (
        <MiniPage />
      ) : isPdf ? (
        <span className="viewer__lazy-pdf" style={innerW < 60 ? { width: innerW } : undefined}>
          {preview}
        </span>
      ) : (
        // Text pages are laid out at the full page width and scaled down, so the thumbnail is a true miniature.
        <span className="viewer__lazy-scale">{preview}</span>
      )}
    </span>
  );
}
