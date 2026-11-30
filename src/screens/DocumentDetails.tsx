import { useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { DocPreview, forgetPreview } from '../components/DocPreview';
import { Field, Input } from '../components/Input';
import { ModuleSelect } from '../components/ModuleSelect';
import { APP_NAME } from '../config';
import { dateError, fmtDate, fmtSize, parseDisplayDate, plural } from '../lib/dates';
import { libraryPath, writeToLibrary } from '../lib/library';
import { actions, activeModules, DEFAULT_SETTINGS, docById, findModule, getState, moduleColor, useAppState } from '../state/store';
import type { AppState, Doc } from '../state/types';
import { showToast, useCornerOwl } from '../state/ui';
import { latestNote } from './doc/notes';
import { DocMenu, DocNotFound, useDocScreen, whenDocScreensClosed } from './doc/shared';
import './DocumentDetails.css';

const MODULE_FIELD_ID = 'details-module';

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
const cleanFileName = (v: string) => v.replace(BAD_NAME_CHARS, '-').replace(/\s+/g, ' ').trim();

/** A module a document can be filed in: one that exists, and is not archived unless it is the document's own. */
function canFileIn(s: AppState, code: string | null, own: string | null): code is string {
  const m = findModule(s, code);
  return !!m && (!m.archived || m.code === own);
}

function DetailsBody({ doc, state }: { doc: Doc; state: AppState }) {
  useDocScreen(doc.id);
  const navigate = useNavigate();
  const routeState = useLocation().state as { fromViewer?: string } | null;
  const [title, setTitle] = useState(doc.title);
  const [module, setModule] = useState<string | null>(doc.module);
  const [dateText, setDateText] = useState(fmtDate(doc.date));
  const [fileName, setFileName] = useState(doc.fileName);
  // The hint stays after the name was cleaned on blur, so the form does not jump under the pointer.
  const [nameCleaned, setNameCleaned] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The stored module changed under the form (renamed in Settings, maybe in another tab, or "Move to module"):
  // an unchanged Module field follows it, so saving never writes a code that no longer exists.
  const [baseModule, setBaseModule] = useState(doc.module);
  if (doc.module !== baseModule) {
    setBaseModule(doc.module);
    if (module === baseModule) setModule(doc.module);
  }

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
    fileName: cleanFileName(fileName) ? null : 'The file needs a name.',
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : null);

  // With a library folder: the real path (computed live from the form). Without: the Module > Date > Title order.
  const [locModule, locDate, locFile] = libraryPath({ module, date: isoDate ?? doc.date, title: title.trim() || doc.title, kind: doc.kind });
  const folder = state.settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel ? state.settings.libraryLabel : null;
  const location = folder ? `${folder} / ${locModule} / ${locDate} / ${locFile}` : `${locModule} › ${fmtDate(locDate)} › ${title.trim() || doc.title}`;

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
    let name = cleanFileName(fileName);
    const ext = extOf(doc.fileName);
    if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
    actions.updateDoc(doc.id, { title: title.trim(), module, date: isoDate, fileName: name, confirmed: true, ...(module !== doc.module ? { reason: '' } : {}) });
    const updated = docById(getState(), doc.id);
    if (updated) void writeToLibrary(updated);
    showToast({ text: `Saved to ${module} > ${fmtDate(isoDate)} > ${title.trim()}` }, 4000);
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
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Document details</h1>
          <p className="page-header__sub">Change where this document is sorted</p>
        </div>
      </header>

      <div className="details__body">
        {/* Preview (60:2407): page 1, opens the viewer */}
        <div className="details__card details__preview">
          <Link to={`/doc/${doc.id}`} className="details__paper" aria-label={`Open ${doc.title} in the viewer`}>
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
                inputMode="numeric"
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
            hint={nameCleaned || /[\\/:*?"<>|]/.test(fileName) ? 'A file name can\'t contain \\ / : * ? " < > |, so they become -' : undefined}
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
                  if (v !== fileName.trim()) setNameCleaned(true);
                  setFileName(v && ext && !v.toLowerCase().endsWith(ext.toLowerCase()) ? v + ext : v);
                }}
              />
            )}
          </Field>
          <Field label={folder ? 'Location' : 'Filed as'} id="details-location">
            {(fid) => <Input id={fid} className="details__location" value={location} readOnly aria-readonly="true" title={location} />}
          </Field>

          <span className="details__form-spacer" />
          <div className="details__actions">
            <Button type="submit" variant="primary">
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
            <p className="details__why-title">Why it was sorted here</p>
            <p className="details__why-text">{doc.reason || (doc.module ? `You filed it in ${doc.module} yourself.` : 'It is waiting for you to pick a module.')}</p>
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
                className="details__notes-latest"
                aria-label={`Open notes: ${latest.text}`}
                title={latest.text}
              >
                {latest.text}
              </Link>
            ) : (
              <p className="details__notes-empty">
                No notes yet.{' '}
                <Link to={`/doc/${doc.id}?panel=notes`} className="details__notes-link">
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
