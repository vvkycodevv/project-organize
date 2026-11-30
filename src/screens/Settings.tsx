import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Input';
import { SegmentedToggle } from '../components/ViewToggle';
import { dateError, fmtDate, parseDisplayDate, parseWeeks, plural, SEMESTER_YEARS } from '../lib/dates';
import {
  allowLibraryAgain,
  connectLibrary,
  disconnectLibrary,
  libraryUnsortedCount,
  libraryPath,
  librarySupported,
  libraryStatus,
  syncLibrary,
} from '../lib/library';
import { actions, byAddedDesc, DEFAULT_SETTINGS, getState, useStore } from '../state/store';
import type { AppState, Module, Settings as AppSettings } from '../state/types';
import { getUi, setUi, showToast, useCornerOwl } from '../state/ui';
import { cleanCode, cycleColor, nextModuleColor, suggestCode } from '../lib/modules';
import './Settings.css';
import { Icon } from '../components/Icon';

/** 2.14 Settings (144:2727). */
export function Settings() {
  useCornerOwl('idle', 'Drop files on me');
  const settings = useStore((s) => s.settings);
  const modules = useStore((s) => s.modules);
  const folderCopy = useFolderCopy();

  return (
    <div className="page settings">
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Settings</h1>
          <p className="page-header__sub">Everything here is saved on this computer</p>
        </div>
      </header>

      <div className="settings__grid">
        <SemesterCard settings={settings} />
        <ModulesCard modules={modules} />
        <StorageCard settings={settings} folderCopy={folderCopy} />
        <SortingCard settings={settings} folderCopy={folderCopy} />
        <OwlCard settings={settings} />
      </div>

    </div>
  );
}

function Card({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={`settings__card ${className}`} aria-labelledby={id}>
      <h2 className="settings__card-title" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

// ---------- Semester ----------

/** A text field that saves on blur or Enter once it is valid; Escape restores the saved value. */
function CommitField({
  label,
  value,
  placeholder,
  validate,
  normalize = (v) => v,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  validate: (v: string) => string | null;
  normalize?: (v: string) => string;
  /** May return the toast text, when saving did more than save. */
  onSave: (v: string) => string | void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  const commit = () => {
    const v = draft.trim();
    const err = validate(v);
    setError(err);
    if (err) return;
    const next = normalize(v);
    setDraft(next);
    if (next !== value) {
      const said = onSave(next);
      showToast({ text: said || `${label} saved` }, said ? 5000 : 2500);
    }
  };

  return (
    <Field label={label} error={error}>
      {(id, describedBy) => (
        <Input
          id={id}
          value={draft}
          placeholder={placeholder}
          invalid={!!error}
          aria-describedby={describedBy}
          autoComplete="off"
          onFocus={() => {
            focused.current = true;
          }}
          onBlur={() => {
            focused.current = false;
            commit();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(validate(e.target.value.trim()));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape' && (draft !== value || error)) {
              e.preventDefault();
              setDraft(value);
              setError(null);
            }
          }}
        />
      )}
    </Field>
  );
}

function SemesterCard({ settings }: { settings: AppSettings }) {
  return (
    <Card title="Semester" className="settings__card--semester">
      <CommitField
        label="University"
        value={settings.university}
        validate={(v) => (v ? null : 'Enter your university.')}
        onSave={(university) => actions.updateSettings({ university })}
      />
      <CommitField
        label="Semester"
        value={settings.semesterName}
        placeholder="e.g. Autumn 2026"
        validate={(v) => (v ? null : 'Enter your semester, for example Autumn 2026.')}
        onSave={(semesterName) => actions.updateSettings({ semesterName })}
      />
      <CommitField
        label="Semester start date"
        value={settings.semesterStart ? fmtDate(settings.semesterStart) : ''}
        placeholder="dd/mm/yyyy"
        validate={(v) => (!v ? 'Enter the first day of the semester.' : dateError(v, SEMESTER_YEARS))}
        normalize={(v) => fmtDate(parseDisplayDate(v, SEMESTER_YEARS)!)}
        onSave={(v) => {
          // Files dated by their week number ("W09") move with the corrected start, so they stay in their week.
          const moved = actions.setSemesterStart(parseDisplayDate(v, SEMESTER_YEARS)!);
          if (moved) return `Semester start date saved · ${plural(moved, 'document')} moved to match ${moved === 1 ? 'its' : 'their'} week`;
        }}
      />
      <CommitField
        label="Weeks in the semester"
        value={settings.semesterStart ? String(settings.semesterWeeks) : ''}
        placeholder="e.g. 14"
        validate={(v) => (!v ? 'Enter how many weeks the semester has.' : parseWeeks(v) ? null : 'Use a whole number from 1 to 30, for example 14.')}
        normalize={(v) => String(parseWeeks(v))}
        onSave={(v) => actions.updateSettings({ semesterWeeks: parseWeeks(v)! })}
      />
    </Card>
  );
}

// ---------- Modules ----------

function ModulesCard({ modules }: { modules: Module[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** Where focus goes after the editor closes: a module's Edit button or "+ Add module". */
  const returnFocus = useRef<string | null>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const target = returnFocus.current;
    if (!target) return;
    returnFocus.current = null;
    if (target === '+add') addButton.current?.focus();
    else editButtons.current.get(target)?.focus();
  });

  const close = (focusCode: string) => {
    returnFocus.current = focusCode;
    setEditing(null);
    setAdding(false);
  };

  const codesExcept = (code: string | null) => modules.filter((m) => m.code !== code).map((m) => m.code);

  return (
    <Card title="Modules" className="settings__card--modules">
      <ul className="settings__modules">
        {modules.map((m) =>
          editing === m.code ? (
            <ModuleEditor
              key={m.code}
              initial={m}
              taken={codesExcept(m.code)}
              onCancel={() => close(m.code)}
              onSave={(patch) => {
                actions.updateModule(m.code, patch);
                if (patch.code !== m.code && getUi().moduleFilter === m.code) setUi({ moduleFilter: patch.code });
                close(patch.code);
              }}
            />
          ) : (
            <li key={m.code} className={`settings__module${m.archived ? ' settings__module--archived' : ''}`}>
              <span className="settings__dot" style={{ background: m.color }} aria-hidden="true" />
              <span className="settings__code" style={{ '--mc': m.color } as CSSProperties}>
                {m.code}
              </span>
              <span className="settings__name">
                {m.name}
                {m.archived && (
                  <span className="settings__tag">
                    <span className="visually-hidden">, </span>Archived
                  </span>
                )}
              </span>
              <button
                ref={(el) => {
                  if (el) editButtons.current.set(m.code, el);
                  else editButtons.current.delete(m.code);
                }}
                type="button"
                className="settings__row-action"
                aria-label={`Edit ${m.name}`}
                onClick={() => {
                  setAdding(false);
                  setEditing(m.code);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="settings__row-action"
                aria-label={`${m.archived ? 'Unarchive' : 'Archive'} ${m.name}`}
                onClick={() => actions.archiveModule(m.code, !m.archived)}
              >
                {m.archived ? 'Unarchive' : 'Archive'}
              </button>
            </li>
          ),
        )}
        {adding && (
          <ModuleEditor
            taken={codesExcept(null)}
            usedColors={modules.map((m) => m.color)}
            onCancel={() => close('+add')}
            onSave={(m) => {
              actions.addModule(m);
              close('+add');
            }}
          />
        )}
      </ul>
      {!adding && (
        <button
          ref={addButton}
          type="button"
          className="settings__add"
          onClick={() => {
            setEditing(null);
            setAdding(true);
          }}
        >
          <Icon name="plus" />
          Add module
        </button>
      )}
    </Card>
  );
}

/** The first of M1, M2, M3… that no other module uses. */
function firstFreeCode(taken: string[]): string {
  let n = 1;
  while (taken.includes(`M${n}`)) n += 1;
  return `M${n}`;
}

/** Inline row editor for "Edit" and "+ Add module". */
function ModuleEditor({
  initial,
  taken,
  usedColors = [],
  onSave,
  onCancel,
}: {
  initial?: Module;
  taken: string[];
  usedColors?: string[];
  onSave: (m: Module) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [code, setCode] = useState(initial?.code ?? '');
  const [color, setColor] = useState(() => initial?.color ?? nextModuleColor(usedColors));
  const [errors, setErrors] = useState<{ name?: string; code?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const msgId = useId();
  // Names without Latin letters or digits ("数学") give no code: an edited module keeps its own,
  // a new one gets the first free M1, M2…
  const suggestion = suggestCode(name, taken) || initial?.code || firstFreeCode(taken);
  const isNew = !initial;

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const duplicate = (c: string) => (c && taken.includes(c) ? `${c} is already used by another module.` : undefined);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const c = code || suggestion;
    const next = { name: n ? undefined : 'Add a name for this module.', code: duplicate(code) };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.code) return codeRef.current?.focus();
    onSave({ ...(initial ?? {}), name: n, code: c, color });
  };

  const message = [errors.name, errors.code].filter(Boolean).join(' ');

  return (
    <li className="settings__module settings__module--editing">
      <form
        className="settings__editor"
        onSubmit={save}
        noValidate
        aria-label={isNew ? 'New module' : `Edit ${initial.name}`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <button
          type="button"
          className="settings__swatch"
          style={{ background: color }}
          aria-label="Change colour"
          title="Change colour"
          onClick={() => setColor(cycleColor(color))}
        />
        <Input
          ref={nameRef}
          className="settings__editor-input"
          value={name}
          placeholder="Module name"
          aria-label="Module name"
          invalid={!!errors.name}
          aria-describedby={message ? msgId : undefined}
          autoComplete="off"
          onChange={(e) => {
            setName(e.target.value);
            if (errors.name) setErrors((er) => ({ ...er, name: e.target.value.trim() ? undefined : er.name }));
          }}
        />
        <Input
          ref={codeRef}
          className="settings__editor-input settings__editor-code"
          value={code}
          placeholder={name.trim() ? suggestion : 'CODE'}
          aria-label="Module code"
          invalid={!!errors.code}
          aria-describedby={message ? msgId : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            const c = cleanCode(e.target.value);
            setCode(c);
            setErrors((er) => ({ ...er, code: duplicate(c) }));
          }}
        />
        <div className="settings__editor-actions">
          {initial && initial.code !== (code || suggestion) && (
            <p className="settings__editor-note">Documents move to the new code.</p>
          )}
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit">
            {isNew ? 'Add' : 'Save'}
          </Button>
        </div>
      </form>
      {message && (
        <p className="settings__editor-error" id={msgId} role="alert">
          {message}
        </p>
      )}
    </li>
  );
}

// ---------- Storage + Appearance ----------

/** Documents that belong in the library folder: filed ones, and Unsorted ones when they go to an Unsorted folder. */
function folderDocs(s: AppState) {
  return s.docs.filter((d) => d.hasFile && (d.module || s.settings.unplaceable === 'folder'));
}

/** The summary toast of a folder copy. One sentence has no full stop; two or more end with one. */
function folderCopySummary({ written, kept, failed }: { written: number; kept: number; failed: number }, folder: string, noun: string) {
  const total = written + failed;
  // Files the folder already had (the same folder chosen again) are taken over, not copied twice.
  const was = kept === 1 ? 'was' : 'were';
  const sentences: string[] = [];
  if (total) {
    sentences.push(failed ? `${written} of ${plural(total, noun)} copied to ${folder}` : `${plural(written, noun)} copied to ${folder}`);
    if (failed) sentences.push(`${failed === 1 ? "One couldn't" : `${failed} couldn't`} be written`);
    if (kept) sentences.push(`${kept} ${was} already there`);
  } else if (kept) {
    sentences.push(`${plural(kept, noun)} ${was} already in ${folder}`);
  }
  return sentences.join('. ') + (sentences.length > 1 ? '.' : '');
}

type FolderCopy = {
  /** Progress of the copy that is running, if any. */
  copying: { done: number; total: number; noun: string } | null;
  /**
   * Write every document the folder doesn't have yet, with progress in the Storage card and a
   * summary toast. It keeps going if you leave Settings; choosing another folder or stopping ends it.
   */
  copyExisting: (folder: string, noun?: string) => Promise<void>;
  /** End the running copy (the folder was changed or disconnected). */
  cancel: () => void;
};

function useFolderCopy(): FolderCopy {
  const [copying, setCopying] = useState<FolderCopy['copying']>(null);
  const copyRun = useRef(0);
  const copyExisting = async (folder: string, noun = 'filed document') => {
    const run = ++copyRun.current;
    const current = () => run === copyRun.current;
    const result = await syncLibrary(
      folderDocs(getState()),
      (done, total) => current() && setCopying(total ? { done, total, noun } : null),
      () => !current(),
    );
    if (!current()) return;
    setCopying(null);
    const text = folderCopySummary(result, folder, noun);
    if (text) showToast({ text }, result.failed ? 6000 : 4500);
  };
  const cancel = () => {
    copyRun.current += 1;
    setCopying(null);
  };
  return { copying, copyExisting, cancel };
}

function StorageCard({ settings, folderCopy }: { settings: AppSettings; folderCopy: FolderCopy }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connected = settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel;
  // After a browser restart the folder needs one click to allow access again.
  const [status, setStatus] = useState<'none' | 'granted' | 'prompt'>('none');
  const { copying, copyExisting, cancel } = folderCopy;
  const example = useStore((s) => {
    const doc = folderDocs(s).sort(byAddedDesc)[0];
    return doc ? libraryPath(doc).join(' / ') : null;
  });
  useEffect(() => {
    let live = true;
    void libraryStatus().then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [settings.libraryLabel]);

  // The button you used goes away (Stop saving, Allow access): focus moves to the control that
  // takes its place once the card has re-rendered, instead of falling to the page.
  const chooseButton = useRef<HTMLButtonElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const locationInput = useRef<HTMLInputElement>(null);
  const focusNext = useRef<'choose' | 'stop' | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    if (next === 'choose' && !connected) {
      focusNext.current = null;
      (chooseButton.current ?? locationInput.current)?.focus();
    } else if (next === 'stop' && status === 'granted') {
      focusNext.current = null;
      stopButton.current?.focus();
    }
  }, [connected, status]);

  const stop = async () => {
    cancel();
    await disconnectLibrary();
    focusNext.current = 'choose';
    actions.updateSettings({ libraryLabel: DEFAULT_SETTINGS.libraryLabel });
    showToast({ text: 'Files are no longer saved to the folder. Files already there stay.' }, 4500);
  };
  const allow = async () => {
    if (await allowLibraryAgain()) {
      focusNext.current = 'stop';
      setStatus('granted');
      // Documents filed (or deleted) while access was paused are brought up to date now.
      void copyExisting(settings.libraryLabel);
    }
  };

  const choose = async () => {
    setError(null);
    setBusy(true);
    try {
      const name = await connectLibrary();
      if (name) {
        cancel();
        actions.updateSettings({ libraryLabel: name });
        setStatus('granted');
        showToast({ text: `Library folder set to ${name}` }, 3500);
        void copyExisting(name);
      }
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') setError('That folder could not be opened. Try another one.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Storage" className="settings__card--storage">
      <Field label="Library location" error={error}>
        {(id, describedBy) => (
          <div className="settings__library">
            <Input ref={locationInput} id={id} value={settings.libraryLabel} readOnly aria-describedby={describedBy} />
            {librarySupported && (
              <Button ref={chooseButton} onClick={choose} disabled={busy}>
                {connected ? 'Change folder…' : 'Choose folder…'}
              </Button>
            )}
          </div>
        )}
      </Field>
      <p className="settings__hint">
        {connected
          ? status === 'prompt'
            ? `Access to ${settings.libraryLabel} is paused. Allow access to keep saving files there.`
            : `Filed documents are also saved as normal files in ${settings.libraryLabel}, in a folder per module and date${example ? `, for example ${example}` : ''}.`
          : librarySupported
            ? 'Files are kept in this browser on this computer. Choose a folder to also save them as normal files.'
            : 'Files are kept in this browser on this computer. Saving to a folder needs Chrome or Edge.'}{' '}
        Nothing is uploaded.
      </p>
      {copying && (
        <p className="settings__hint settings__copying">
          Copying {Math.min(copying.done + 1, copying.total)} of {plural(copying.total, copying.noun)} to {settings.libraryLabel}…
        </p>
      )}
      {connected && (
        <div className="settings__library-actions">
          {status === 'prompt' && (
            <Button size="sm" variant="primary" className="settings__allow" onClick={() => void allow()}>
              Allow access to {settings.libraryLabel}
            </Button>
          )}
          <button ref={stopButton} type="button" className="text-link settings__stop-folder" onClick={() => void stop()}>
            Stop saving to this folder
          </button>
        </div>
      )}

      <div className="settings__group">
        <h2 className="settings__card-title">Appearance</h2>
        <SegmentedToggle
          label="Appearance"
          className="settings__toggle"
          value={settings.appearance}
          onChange={(appearance) => actions.updateSettings({ appearance })}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </div>
    </Card>
  );
}

// ---------- Sorting + Owl ----------

function SettingRow<T extends string>({
  title,
  sub,
  value,
  options,
  onChange,
}: {
  title: string;
  sub: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="settings__row">
      <div className="settings__row-text">
        <p className="settings__row-title">{title}</p>
        <p className="settings__row-sub">{sub}</p>
      </div>
      <SegmentedToggle label={title} className="settings__toggle" value={value} options={options} onChange={onChange} />
    </div>
  );
}

function SortingCard({ settings, folderCopy }: { settings: AppSettings; folderCopy: FolderCopy }) {
  const connected = settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel;
  const asking = settings.unplaceable === 'ask';
  // Back on "Ask me", files already copied to the folder's Unsorted folder stay there: say so.
  const [leftInUnsorted, setLeftInUnsorted] = useState(0);
  const copying = folderCopy.copying !== null;
  useEffect(() => {
    if (!connected || !asking || copying) return;
    let live = true;
    void libraryUnsortedCount().then((n) => live && setLeftInUnsorted(n));
    return () => {
      live = false;
    };
  }, [connected, asking, copying]);
  const unsortedLeft = connected && asking && leftInUnsorted > 0;

  const changeUnplaceable = async (unplaceable: AppSettings['unplaceable']) => {
    actions.updateSettings({ unplaceable });
    // To the Unsorted folder: the files already waiting for a module go there too.
    if (unplaceable === 'folder' && connected && (await libraryStatus()) === 'granted') {
      void folderCopy.copyExisting(settings.libraryLabel, 'document');
    }
  };

  return (
    <Card title="Sorting" className="settings__card--sorting">
      <SettingRow
        title="Files I can't place"
        sub={
          !asking
            ? 'They go to an Unsorted folder. You can still file them from Sort Review.'
            : unsortedLeft
              ? `They wait in Sort Review until you pick a module. Files already in ${settings.libraryLabel} / Unsorted stay there until you file them.`
              : 'They wait in Sort Review until you pick a module'
        }
        value={settings.unplaceable}
        onChange={(unplaceable) => void changeUnplaceable(unplaceable)}
        options={[
          { value: 'ask', label: 'Ask me' },
          { value: 'folder', label: 'Unsorted folder' },
        ]}
      />
      <SettingRow
        title="Date comes from"
        sub={
          settings.dateFrom === 'lecture'
            ? 'Each file goes under the week or date it mentions, like "W05" in its name'
            : 'Each file goes under the day it was last saved'
        }
        value={settings.dateFrom}
        onChange={(dateFrom) => actions.updateSettings({ dateFrom })}
        options={[
          { value: 'lecture', label: 'Lecture date' },
          { value: 'file', label: 'File date' },
        ]}
      />
      <SettingRow
        title="Title comes from"
        sub="You can rename any document later"
        value={settings.titleFrom}
        onChange={(titleFrom) => actions.updateSettings({ titleFrom })}
        options={[
          { value: 'heading', label: 'First heading' },
          { value: 'filename', label: 'File name' },
        ]}
      />
    </Card>
  );
}

function OwlCard({ settings }: { settings: AppSettings }) {
  return (
    <Card title="Owl" className="settings__card--owl">
      <SettingRow
        title="Speech bubbles"
        sub="What the owl says, on every screen"
        value={settings.speechBubbles ? 'on' : 'off'}
        onChange={(v) => actions.updateSettings({ speechBubbles: v === 'on' })}
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
      <SettingRow
        title="Corner owl"
        sub="Drop files on the owl from most screens"
        value={settings.cornerOwl ? 'show' : 'hide'}
        onChange={(v) => actions.updateSettings({ cornerOwl: v === 'show' })}
        options={[
          { value: 'show', label: 'Show' },
          { value: 'hide', label: 'Hide' },
        ]}
      />
    </Card>
  );
}
