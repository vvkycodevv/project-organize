import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { DocPreview, forgetPreview } from '../components/DocPreview';
import { Field, Input } from '../components/Input';
import { ModuleSelect } from '../components/ModuleSelect';
import { APP_NAME } from '../config';
import { dateError, fmtDate, fmtSize, parseDisplayDate, plural } from '../lib/dates';
import { libraryPath, libraryPathOf, writeToLibrary } from '../lib/library';
import { actions, activeModules, DEFAULT_SETTINGS, docById, findModule, getState, moduleColor, useAppState } from '../state/store';
import type { AppState, Doc } from '../state/types';
import { showToast, useCornerOwl } from '../state/ui';
import { latestNote, type NotesLinkState } from './doc/notes';
import { reasonForDate, shownReason } from './doc/reason';
import { BackLink, DocPath } from './doc/DocPath';
import { useBackIfFrom } from './doc/useBack';
import { DocMenu, DocNotFound, useDocScreen, whenDocScreensClosed } from './doc/shared';
import './DocumentDetails.css';

const MODULE_FIELD_ID = 'details-module';

/** Where the folder's records put the file, and whether that is where the document belongs now. */
type StoredPath = Awaited<ReturnType<typeof libraryPathOf>>;

/** A stored module colour as text: unchanged in the dark theme, darkened to ink on paper in light (--module-text-mix). */
const inkOf = (color: string) => `color-mix(in oklab, ${color} var(--module-text-mix, 100%), black)`;

/** 2.13 Document Details: change where a document is sorted. */
export function DocumentDetails() {
  const { id } = useParams();
  const state = useAppState();
  const doc = docById(state, id);
  useCornerOwl('idle', 'Drop files on me');
  if (!doc) return <DocNotFound />;
  return <DetailsBody key={doc.id} doc={doc} state={state} />;
}

function extOf(name: string): string {
  const m = name.match(/\.[A-Za-z0-9]{1,6}$/);
  return m ? m[0] : '';
}

/** Characters no file name can have (the same rule as the library folder, lib/library.ts). */
const BAD_NAME_CHARS = /[\\/:*?"<>|]+/g;
/** Whether a name has any of them (not global, so it keeps no state between tests). */
const HAS_BAD_NAME_CHAR = /[\\/:*?"<>|]/;
const cleanFileName = (v: string) => v.replace(BAD_NAME_CHARS, '-').replace(/\s+/g, ' ').trim();
/** The name itself, without the extension and outer dots: ".pdf" and "..." have none. */
const stemOf = (v: string) =>
  cleanFileName(v)
    .replace(/\.[A-Za-z0-9]{1,6}$/, '')
    .replace(/^\.+|\.+$/g, '')
    .trim();

/** A module a document can be filed in: one that exists, and is not archived unless it is the document's own. */
function canFileIn(s: AppState, code: string | null, own: string | null): code is string {
  const m = findModule(s, code);
  return !!m && (!m.archived || m.code === own);
}

function DetailsBody({ doc, state }: { doc: Doc; state: AppState }) {
  useDocScreen(doc.id);
  const navigate = useNavigate();
  // The preview and the path lead back to the viewer this was opened from, as it was left, instead of opening it again.
  const backIfFrom = useBackIfFrom();
  const routeState = useLocation().state as { fromViewer?: string } | null;
  const [title, setTitle] = useState(doc.title);
  const [module, setModule] = useState<string | null>(doc.module);
  const [dateText, setDateText] = useState(fmtDate(doc.date));
  const [fileName, setFileName] = useState(doc.fileName);
  // The stored values the form started from. When one changes under the form (saved in another tab, a module
  // renamed in Settings, "Move to module"), a field the student has not touched follows it, and saving writes
  // only the fields the student changed, so a change saved elsewhere is never put back.
  const [base, setBase] = useState(() => ({ title: doc.title, module: doc.module, date: doc.date, fileName: doc.fileName }));
  if (doc.title !== base.title || doc.module !== base.module || doc.date !== base.date || doc.fileName !== base.fileName) {
    setBase({ title: doc.title, module: doc.module, date: doc.date, fileName: doc.fileName });
    if (title === base.title) setTitle(doc.title);
    if (module === base.module) setModule(doc.module);
    if (parseDisplayDate(dateText) === base.date) setDateText(fmtDate(doc.date));
    if (fileName === base.fileName) setFileName(doc.fileName);
  }
  // The hint stays after the name was cleaned on blur, so the form does not jump under the pointer.
  const [nameCleaned, setNameCleaned] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modules = useMemo(() => {
    const list = activeModules(state);
    const own = state.modules.find((m) => m.code === doc.module);
    return own && !list.includes(own) ? [...list, own] : list;
  }, [state, doc.module]);

  const isoDate = parseDisplayDate(dateText);
  const errors = {
    title: title.trim() ? null : 'Give the document a title.',
    module: canFileIn(state, module, doc.module) ? null : 'Pick a module.',
    date: isoDate ? null : dateError(dateText),
    fileName: stemOf(fileName) ? null : 'The file needs a name.',
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : null);

  // With a library folder: where the file really is (read from the folder's records; "Title (2).pdf" when another
  // document has the name), and where it will go while title, module or date have unsaved changes.
  // Without one: the Module > Date > Title order it is filed in.
  const folder = state.settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel ? state.settings.libraryLabel : null;
  const formTitle = title.trim() || doc.title;
  const formPath = libraryPath({ module, date: isoDate ?? doc.date, title: formTitle, kind: doc.kind });
  const moving = formPath.join('/') !== libraryPath(doc).join('/');
  const [stored, setStored] = useState<StoredPath | undefined>(undefined);
  const { id: docId, module: docModule, date: docDate, title: docTitle, kind: docKind, hasFile } = doc;
  useEffect(() => {
    if (!folder || !hasFile) return;
    let live = true;
    let timer = 0;
    let tries = 0;
    let latest = 0;
    const read = () => {
      const mine = ++latest;
      void libraryPathOf({ id: docId, module: docModule, date: docDate, title: docTitle, kind: docKind }).then((found) => {
        if (!live || mine !== latest) return;
        setStored(found);
        // Not where the document belongs yet: the move is still being written, maybe by another tab that saved it.
        // Look again a little later (0.25 s, then up to 4 s), and whenever the student comes back to this tab.
        if (!found.current && tries < 5) timer = window.setTimeout(read, 250 * 2 ** tries++);
      });
    };
    const readAgain = () => {
      if (document.visibilityState !== 'visible') return;
      window.clearTimeout(timer);
      tries = 0;
      read();
    };
    read();
    window.addEventListener('focus', readAgain);
    document.addEventListener('visibilitychange', readAgain);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener('focus', readAgain);
      document.removeEventListener('visibilitychange', readAgain);
    };
  }, [folder, hasFile, docId, docModule, docDate, docTitle, docKind]);
  const inFolder = (parts: string[]) => `${folder} / ${parts.join(' / ')}`;
  let location: string;
  if (!folder) location = `${module ?? 'Unsorted'} > ${fmtDate(isoDate ?? doc.date)} > ${formTitle}`;
  // Demo documents have no file, so nothing of theirs is ever written to the folder: no path, and nothing to move.
  else if (!hasFile) location = 'Not in the folder (demo documents have no file)';
  else if (moving) location = `${stored?.path ? 'Will move to' : 'Will be saved to'} ${inFolder(formPath)}`;
  else location = stored === undefined ? '' : stored.path ? inFolder(stored.path) : 'Not in the folder yet';

  const color = moduleColor(state, doc.module);
  const latest = latestNote(doc);
  // Library order, the same order as the date group in Module View (Figma: Interview Notes, then Design Thinking Recap).
  const sameDate = state.docs.filter((d) => d.id !== doc.id && d.module && d.module === doc.module && d.date === doc.date);

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    // Checked against the store as it is now, not as this form last rendered it.
    if (hasErrors || !isoDate || !canFileIn(getState(), module, doc.module)) {
      setShowErrors(true);
      const first = (['title', 'module', 'date', 'fileName'] as const).find((k) => errors[k]) ?? 'module';
      document.getElementById(first === 'module' ? MODULE_FIELD_ID : `details-${first}`)?.focus();
      return;
    }
    // Only what the student changed; the rest stays as stored, also when another tab saved it meanwhile.
    const patch: Partial<Doc> = {};
    if (title.trim() !== base.title) patch.title = title.trim();
    if (module !== base.module) patch.module = module;
    if (isoDate !== base.date) patch.date = isoDate;
    if (fileName !== base.fileName) {
      let name = cleanFileName(fileName);
      const ext = extOf(doc.fileName);
      if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
      if (name !== base.fileName) patch.fileName = name;
    }
    // The owl's reason explains its own choice: a new module makes it "You filed it in …", and a new date
    // drops the date it gave ("…, so it went to ITPRB (dated 10/11/2026).").
    if (patch.module !== undefined) patch.reason = '';
    else if (patch.date) patch.reason = reasonForDate(doc, patch.date);
    const changed = Object.keys(patch).length > 0;
    if (changed || !doc.confirmed) actions.updateDoc(doc.id, { ...patch, confirmed: true });
    // The folder gets the change, or the file when it is not where it belongs yet; an unchanged file is not copied again.
    const updated = docById(getState(), doc.id);
    if (updated && (changed || !doc.confirmed || (folder && !stored?.current))) void writeToLibrary(updated);
    const now = docById(getState(), doc.id) ?? doc;
    showToast({ text: `Saved to ${now.module} > ${fmtDate(now.date)} > ${now.title}` }, 4000);
    // Back to the viewer it was opened from (keeps its page / notes panel), so "< Back" there
    // does not lead into this form again; otherwise the viewer replaces the form in history.
    if (routeState?.fromViewer === doc.id) navigate(-1);
    else navigate(`/doc/${doc.id}`, { replace: true });
  };

  // "Move to module" moves the document right away (the rest of the form stays as typed).
  const moveTargets = activeModules(state).filter((m) => m.code !== doc.module);
  const moveTo = (code: string) => {
    if (!canFileIn(getState(), code, doc.module)) return;
    actions.updateDoc(doc.id, { module: code, confirmed: true, reason: '' });
    const updated = docById(getState(), doc.id);
    if (updated) void writeToLibrary(updated);
    setModule(code);
    showToast({ text: `Moved to ${code}` }, 4000);
  };

  const deleteDoc = () => {
    setConfirmDelete(false);
    const target = doc.module ? `/modules/${doc.module}` : '/dashboard';
    const { id, title: docTitle } = doc;
    // The document leaves the store only once no screen shows it (no "Document not found" flash on the way).
    const closed = whenDocScreensClosed(id);
    const finish = async (replace: boolean) => {
      await navigate(target, { replace });
      await closed;
      await actions.deleteDoc(id);
      forgetPreview(id);
      showToast({ text: `Deleted "${docTitle}"` }, 5000);
    };
    const afterPop = (then: () => void) => window.addEventListener('popstate', then, { once: true });
    // Browser Back must never land on the deleted document. Opened from its viewer (the entry before this one):
    // step back past that viewer, then replace that entry if it is already the module page, else push the module
    // page from there (the push drops the deleted document's entries). With nothing before the viewer, the viewer
    // entry is replaced. Opened any other way, only this entry is replaced.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (routeState?.fromViewer === id && idx >= 2) {
      afterPop(() => void finish(window.location.hash.slice(1).split('?')[0] === target));
      navigate(-2);
    } else if (routeState?.fromViewer === id && idx === 1) {
      afterPop(() => void finish(true));
      navigate(-1);
    } else void finish(true);
  };

  return (
    <div className="page details">
      <header className="details__header">
        {/* Opened straight from an address, Back leads to the document itself. */}
        <BackLink fallback={`/doc/${doc.id}`} />
        <div className="page-header__titles">
          <DocPath doc={doc} color={color} withDoc>
            <h1 className="page-header__title" aria-current="page">
              Document details
            </h1>
          </DocPath>
          <p className="page-header__sub">Change where this document is sorted</p>
        </div>
      </header>

      <div className="details__body">
        {/* Preview (60:2407): page 1, opens the viewer */}
        <div className="details__card details__preview">
          <Link to={`/doc/${doc.id}`} onClick={backIfFrom(`/doc/${doc.id}`)} className="details__paper" aria-label={`Open ${doc.title} in the viewer`}>
            <DocPreview doc={doc} page={1} highlights={[]} showPageNumber={false} />
          </Link>
          <p className="details__page-of">Page 1 of {Math.max(1, doc.pages)}</p>
        </div>

        {/* Form (44:2071) */}
        <form className="details__card details__form" onSubmit={save} noValidate>
          <Field label="Title" id="details-title" error={err('title')}>
            {(fid, describedBy) => (
              <Input id={fid} value={title} invalid={!!err('title')} aria-describedby={describedBy} onChange={(e) => setTitle(e.target.value)} />
            )}
          </Field>
          <Field label="Module" id={MODULE_FIELD_ID} error={err('module')}>
            {(fid, describedBy) => (
              <ModuleSelect
                id={fid}
                look="field"
                modules={modules}
                value={module}
                onChange={setModule}
                aria-describedby={describedBy}
                aria-invalid={!!err('module') || undefined}
              />
            )}
          </Field>
          <Field label="Date" id="details-date" error={err('date')}>
            {(fid, describedBy) => (
              <Input
                id={fid}
                value={dateText}
                placeholder="dd/mm/yyyy"
                invalid={!!err('date') || (!!dateText && !isoDate && dateText.length >= 10)}
                aria-describedby={describedBy}
                onChange={(e) => setDateText(e.target.value)}
                onBlur={() => {
                  if (isoDate) setDateText(fmtDate(isoDate));
                  else if (dateText) setShowErrors(true);
                }}
              />
            )}
          </Field>
          <Field
            label="File name"
            id="details-fileName"
            error={err('fileName')}
            hint={nameCleaned || HAS_BAD_NAME_CHAR.test(fileName) ? 'A file name can\'t contain \\ / : * ? " < > |, so they become -' : undefined}
          >
            {(fid, describedBy) => (
              <Input
                id={fid}
                value={fileName}
                spellCheck={false}
                invalid={!!err('fileName')}
                aria-describedby={describedBy}
                onChange={(e) => {
                  setFileName(e.target.value);
                  setNameCleaned(false);
                }}
                onBlur={() => {
                  const ext = extOf(doc.fileName);
                  const v = cleanFileName(fileName);
                  // Only for characters that became "-": spaces tidied up need no word.
                  if (HAS_BAD_NAME_CHAR.test(fileName)) setNameCleaned(true);
                  if (!stemOf(v)) setShowErrors(true);
                  setFileName(stemOf(v) && ext && !v.toLowerCase().endsWith(ext.toLowerCase()) ? v + ext : v);
                }}
              />
            )}
          </Field>
          <Field label={folder ? 'Location' : 'Filed as'} id="details-location">
            {(fid) => <Input id={fid} className="details__location" value={location} readOnly aria-readonly="true" title={location} />}
          </Field>

          <span className="details__form-spacer" />
          <div className="details__actions">
            {/* A press keeps focus in the field: its blur error would push Save down under the pointer (mouse or touch)
                and the click would miss it. save() shows the errors and focuses the field instead. */}
            <Button type="submit" variant="primary" onMouseDown={(e) => e.preventDefault()}>
              Save changes
            </Button>
            {moveTargets.length > 0 && (
              <DocMenu
                trigger="Move to module"
                triggerClass="btn btn--secondary"
                menuLabel="Move to module"
                items={moveTargets.map((m) => ({ value: m.code, label: `${m.code} · ${m.name}`, color: m.color }))}
                onSelect={moveTo}
              />
            )}
            <Button variant="danger" className="details__delete" onClick={() => setConfirmDelete(true)}>
              Delete document
            </Button>
          </div>
        </form>

        {/* File Info (66:2622) */}
        <aside className="details__card details__info" aria-labelledby="details-info-title">
          <h2 id="details-info-title" className="details__info-title">
            File info
          </h2>
          <dl className="details__facts">
            <div className="details__fact">
              <dt>Type</dt>
              <dd className="details__type" style={{ color: inkOf(color) }}>
                {doc.kind}
              </dd>
            </div>
            <div className="details__fact">
              <dt>Pages</dt>
              <dd>{doc.pages}</dd>
            </div>
            <div className="details__fact">
              <dt>Size</dt>
              <dd>{fmtSize(doc.size)}</dd>
            </div>
            <div className="details__fact">
              <dt>Dropped</dt>
              <dd>{fmtDate(doc.droppedAt)}</dd>
            </div>
            <div className="details__fact">
              <dt>Last opened</dt>
              <dd>{doc.lastOpenedAt ? fmtDate(doc.lastOpenedAt) : 'Not yet'}</dd>
            </div>
          </dl>

          <div className="details__why">
            <p className="details__why-title">{doc.module ? 'Why it was sorted here' : "Why it isn't sorted yet"}</p>
            <p className="details__why-text">
              {shownReason(doc, state.settings.semesterStart) || (doc.module ? `You filed it in ${doc.module} yourself.` : 'It is waiting for you to pick a module.')}
            </p>
          </div>

          <div className="details__notes">
            <div className="details__notes-head">
              <span className="details__notes-count">Your notes ({doc.notes.length})</span>
              {latest && (
                <span>
                  Latest {latest.page ? `on page ${latest.page} ` : ''}· {fmtDate(latest.createdAt)}
                </span>
              )}
            </div>
            {latest ? (
              <Link
                to={`/doc/${doc.id}?panel=notes${latest.page && latest.page > 1 ? `&page=${latest.page}` : ''}`}
                state={{ showNote: latest.id } satisfies NotesLinkState}
                className="details__notes-latest"
                aria-label={`Open notes: ${latest.text}`}
                title={latest.text}
              >
                {latest.text}
              </Link>
            ) : (
              <p className="details__notes-empty">
                No notes yet.{' '}
                <Link to={`/doc/${doc.id}?panel=notes`} state={{ takeNotes: true } satisfies NotesLinkState} className="details__notes-link">
                  Take notes
                </Link>
              </p>
            )}
          </div>

          {doc.module && sameDate.length > 0 && (
            <div className="details__same">
              <p className="details__same-title">
                Also in {doc.module} on {fmtDate(doc.date)}
              </p>
              <ul className="details__same-list">
                {sameDate.map((d) => (
                  <li key={d.id}>
                    <Link to={`/doc/${d.id}`} className="details__same-row" title={d.title}>
                      <span className="details__same-kind" style={{ color: inkOf(moduleColor(state, d.module)) }}>
                        {d.kind}
                      </span>
                      <span className="details__same-name">{d.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this document?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="primary" className="details__confirm-delete" onClick={deleteDoc}>
              Delete document
            </Button>
          </>
        }
      >
        "{doc.title}"{doc.notes.length ? ` and ${plural(doc.notes.length, 'note')}` : ''} will be removed from {APP_NAME}. This can't be
        undone.
      </Dialog>
    </div>
  );
}
