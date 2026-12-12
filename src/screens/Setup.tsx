import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Input';
import { BrandBar } from '../components/TopBar';
import { Owl, type OwlMood } from '../components/Owl/Owl';
import { SpeechBubble } from '../components/SpeechBubble';
import { dateError, fmtDate, parseDisplayDate, parseWeeks, plural, SEMESTER_YEARS } from '../lib/dates';
import {
  longSemesterAnnouncement,
  longSemesterNote,
  readSemesterEnd,
  SEMESTER_END_LABEL,
  SEMESTER_NAME_ERROR,
  SEMESTER_NAME_HINT,
  SEMESTER_NAME_LABEL,
  SEMESTER_START_ERROR,
  SEMESTER_START_HINT,
} from '../lib/semester';
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion';
import { ROUTE_FOCUS, useRouteFocus, useScreenTitle } from '../lib/useScreenFocus';
import { cleanCode, cycleColor, nextModuleColor, suggestCode } from '../lib/modules';
import { actions, DEFAULT_SETTINGS, getState, uid, useStore } from '../state/store';
import { signOut } from '../state/account';
import {
  clearSetupDraft,
  keepSemesterEnd,
  readKeptSemesterEnd,
  readSemesterDraft,
  readSetupDraft,
  saveSemesterDraft,
  saveSetupDraft,
  setupDraftOwner,
  type DraftRow,
  type SemesterDraft,
} from '../state/setupDraft';
import type { Module, Settings } from '../state/types';
import dragHandle from '../assets/icons/setup-drag-handle.svg';
import './Setup.css';
import { Icon } from '../components/Icon';

// ---------- screen ----------

/** 2.2 Setup (144:2716) and 2.3 Setup / Modules (144:2717). */
export function Setup({ step }: { step: 1 | 2 }) {
  // Setup only runs once; afterwards semester and modules are edited in Settings (browser Back lands on the dashboard).
  const onboarded = useStore((s) => s.onboarded);
  const signedIn = useStore((s) => !!s.account);
  // Step 2 needs the semester from step 1 (a typed link or a facilitator `to` can open it first).
  const hasSemester = useStore((s) => !!s.settings.semesterStart);
  // A new sign-in (in any tab) is a new library: the steps start over instead of showing what was typed for the last one.
  const library = useStore((s) => s.account?.id ?? '');
  // The step-2 entry that Finish setup stepped back over (see ModulesStep).
  const finishedHere = (useLocation().state as Partial<Step2State> | null)?.finished === true;
  const rootRef = useRef<HTMLDivElement>(null);
  useScreenTitle(`Set up, step ${step} of 2`);
  useRouteFocus(step === 1 ? '/setup' : '/setup/modules', rootRef);
  if (!signedIn) return <Navigate to="/" replace />;
  // While Finish setup steps back to step 1's entry, step 2 stays on screen until the dashboard takes that entry.
  if (onboarded && !steppingBack) return finishedHere ? <StepOver /> : <Navigate to="/dashboard" replace />;
  if (step === 2 && !hasSemester) return <Navigate to="/setup" replace />;
  return (
    <div key={`${library}:${step}`} ref={rootRef} tabIndex={-1} className={`setup setup--step${step}`}>
      <div className="setup__brand">
        <BrandBar>
          <SetupAccount />
        </BrandBar>
      </div>
      {step === 1 ? <SemesterStep /> : <ModulesStep />}
    </div>
  );
}

/**
 * Finish setup leaves step 2's entry ahead of the dashboard in the history. A page that loads at that entry
 * (Forward from another site straight onto it) goes back to the dashboard entry just before it, so Forward
 * changes nothing and Back still leaves onboarding, instead of a second dashboard entry that Back only returns to.
 * Inside a page, the popstate listener after `steppingBack` does this before anything renders.
 */
function StepOver() {
  const navigate = useNavigate();
  const stepped = useRef(false);
  useEffect(() => {
    // Once: StrictMode runs effects twice, and a second step back would leave the dashboard too.
    if (!stepped.current) {
      stepped.current = true;
      navigate(-1);
    }
    // Nothing to go back to: open the dashboard on this entry instead.
    const timer = window.setTimeout(() => navigate('/dashboard', { replace: true }), 1000);
    return () => window.clearTimeout(timer);
  }, [navigate]);
  return null;
}

/** Who is signed in, and a way out: a mistyped email or name is fixed by signing in again. */
function SetupAccount() {
  const navigate = useNavigate();
  const who = useStore((s) => s.account?.email || s.account?.name || '');
  const out = () => {
    // Same render for the sign-out and the route change, so no blank frame in between.
    signOut();
    navigate('/', { replace: true, flushSync: true });
  };
  return (
    <div className="setup__account">
      {who && (
        <span className="setup__account-who" title={who}>
          <span className="visually-hidden">Signed in as </span>
          {who}
        </span>
      )}
      <Button variant="ghost" size="sm" className="setup__signout" onClick={out}>
        Sign out
      </Button>
    </div>
  );
}

/** Phone widths (the 480px rules in Setup.css): a smaller owl, and module rows on two lines without column headings. */
const PHONE = '(max-width: 480px)';

function subscribePhone(cb: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);
}

function SetupMascot({ mood, children }: { mood: OwlMood; children: string }) {
  const bubbles = useStore((s) => s.settings.speechBubbles);
  const phone = usePhone();
  return (
    <div className="setup__mascot">
      {bubbles && <SpeechBubble className="setup__bubble">{children}</SpeechBubble>}
      <Owl mood={mood} size={phone ? 120 : 190} />
    </div>
  );
}

function Progress({ step }: { step: 1 | 2 }) {
  return (
    <div className="setup__progress" aria-hidden="true">
      <span className="setup__progress-step setup__progress-step--done" />
      <span className={`setup__progress-step${step === 2 ? ' setup__progress-step--done' : ''}`} />
    </div>
  );
}

function Heading({ step, title, sub }: { step: 1 | 2; title: string; sub: string }) {
  return (
    <div className="setup__heading">
      <p className="setup__step">Step {step} of 2</p>
      <h1 className="setup__title" id="setup-title">
        {title}
      </h1>
      <p className="setup__sub">{sub}</p>
    </div>
  );
}

// ---------- 2.2 step 1: semester ----------

type SemesterKey = keyof SemesterDraft;
type SemesterField = { key: SemesterKey; label: string; placeholder?: string; autoComplete: string; numeric?: boolean; hint?: string; optional?: true };

const WEEKS_FIELD: SemesterField = { key: 'weeks', label: 'Weeks in the semester', placeholder: 'e.g. 14', autoComplete: 'off', numeric: true };
/** The last day of lectures, not the official end of the semester (see SEMESTER_END_LABEL); the key stays `end`. */
const END_FIELD: SemesterField = { key: 'end', label: SEMESTER_END_LABEL, placeholder: 'dd/mm/yyyy', autoComplete: 'off', optional: true };
/** In the order they are shown and checked. The weeks and the end date share a row (an end date gives the weeks). */
const SEMESTER_FIELDS: SemesterField[] = [
  { key: 'university', label: 'University', placeholder: 'e.g. HSLU', autoComplete: 'organization' },
  { key: 'semesterName', label: SEMESTER_NAME_LABEL, placeholder: 'e.g. Autumn 2026', autoComplete: 'off', hint: SEMESTER_NAME_HINT },
  { key: 'start', label: 'Semester start date', placeholder: 'dd/mm/yyyy', autoComplete: 'off', hint: SEMESTER_START_HINT },
  WEEKS_FIELD,
  END_FIELD,
];

const LATER_IN_SETTINGS = 'You can change this later in Settings.';

function semesterError(key: SemesterKey, values: SemesterDraft): string | undefined {
  const v = values[key].trim();
  if (key === 'university') return v ? undefined : 'Enter your university.';
  if (key === 'semesterName') return v ? undefined : SEMESTER_NAME_ERROR;
  if (key === 'end') {
    const end = readSemesterEnd(values.start, values.end);
    return end.kind === 'error' ? end.error : undefined;
  }
  // With an end date the weeks are worked out from it, so only the end date can be wrong.
  if (key === 'weeks') {
    if (values.end.trim()) return undefined;
    return !v ? 'Enter how many weeks the semester has.' : parseWeeks(v) ? undefined : 'Use a whole number from 1 to 30, for example 14.';
  }
  if (!v) return SEMESTER_START_ERROR;
  return dateError(v, SEMESTER_YEARS) ?? undefined;
}

function semesterErrors(values: SemesterDraft): Partial<Record<SemesterKey, string>> {
  const errors: Partial<Record<SemesterKey, string>> = {};
  for (const f of SEMESTER_FIELDS) errors[f.key] = semesterError(f.key, values);
  return errors;
}

/** The weeks an end date gives (with a start date to count from), else null. */
function weeksFromEnd(values: Pick<SemesterDraft, 'start' | 'end'>): number | null {
  const end = readSemesterEnd(values.start, values.end);
  return end.kind === 'date' ? end.weeks : null;
}

/** Step 1 as typed, for the settings (only when semesterErrors finds nothing). */
function semesterSettings(values: SemesterDraft): Partial<Settings> {
  return {
    university: values.university.trim(),
    semesterName: values.semesterName.trim(),
    semesterStart: parseDisplayDate(values.start)!,
    semesterWeeks: weeksFromEnd(values) ?? parseWeeks(values.weeks)!,
  };
}

function SemesterStep() {
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const spanNoteId = useId();
  // The library these values are typed for, fixed when the step opens (see saveSetupDraft).
  const [draftOwner] = useState(setupDraftOwner);
  // Typed earlier in this tab and not saved yet (browser Back, then Forward; a reload).
  const [typed] = useState(readSemesterDraft);
  const [values, setValues] = useState<SemesterDraft>(() => {
    if (typed) return typed.values;
    const s = getState().settings;
    // Blank for a new library, but for the usual 14 weeks; Back from step 2 shows what was entered.
    const start = s.semesterStart ? fmtDate(s.semesterStart) : '';
    // The end date Continue counted the weeks from, as long as it still gives the saved weeks.
    const kept = readKeptSemesterEnd();
    const keptWeeks = kept ? weeksFromEnd({ start, end: kept }) : null;
    return {
      university: s.university,
      semesterName: s.semesterName,
      start,
      weeks: String(s.semesterWeeks || DEFAULT_SETTINGS.semesterWeeks),
      end: keptWeeks === s.semesterWeeks ? kept : '',
    };
  });
  // Finish setup sent the student back here because something typed cannot be used: show what to fix.
  const [errors, setErrors] = useState<Partial<Record<SemesterKey, string>>>(() => (typed?.recheck ? semesterErrors(values) : {}));
  const [focusFirst] = useState(() => SEMESTER_FIELDS.find((f) => errors[f.key])?.key);
  /** Typing the weeks cleared the end date: the line under them says so until the end date changes. */
  const [endCleared, setEndCleared] = useState(false);
  const [announce, setAnnounce] = useState('');
  const inputs = useRef<Partial<Record<SemesterKey, HTMLInputElement | null>>>({});

  /** The weeks field was just filled in from the dates: a short glow points at it. */
  const glowWeeks = () => {
    const el = inputs.current.weeks;
    if (!el || reduced) return;
    const css = getComputedStyle(el);
    const ring = css.getPropertyValue('--primary-tint-16').trim();
    el.animate([{ offset: 0, borderColor: css.getPropertyValue('--color-primary-border').trim(), boxShadow: `0 0 0 3px ${ring}` }], {
      duration: 1200,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    });
  };

  const change = (key: SemesterKey, value: string) => {
    const next = { ...values, [key]: value };
    // Weeks typed by hand win over an end date, which would say otherwise: it is cleared, and the line under says so.
    if (key === 'weeks' && values.end) {
      next.end = '';
      if (values.end.trim()) {
        setEndCleared(true);
        setAnnounce('Last day of lectures cleared.');
      }
    }
    if (key === 'end') setEndCleared(false);
    // A start and an end date give the weeks: the weeks field follows them while both are dates.
    const dates = readSemesterEnd(next.start, next.end);
    if (dates.kind === 'date' && dates.weeks !== null) {
      next.weeks = String(dates.weeks);
      if (dates.weeks !== weeksFromEnd(values)) {
        glowWeeks();
        // More weeks than most semesters have: likely an official semester date, said along with the count.
        setAnnounce(dates.long ? longSemesterAnnouncement(dates.weeks) : `Weeks in the semester set to ${dates.weeks}.`);
      }
    }
    setValues(next);
    // Kept until Continue, so going Back and Forward in the browser or reloading keeps the change.
    saveSemesterDraft(next, draftOwner);
    setErrors((e) => {
      const out: typeof e = {};
      for (const f of SEMESTER_FIELDS) if (e[f.key]) out[f.key] = semesterError(f.key, next);
      // A whole end date is checked against the start date straight away: the weeks depend on both.
      if (parseDisplayDate(next.end, SEMESTER_YEARS)) out.end = semesterError('end', next);
      return out;
    });
  };

  // Validate on blur once something was typed, so tabbing through doesn't nag.
  const blur = (key: SemesterKey) => {
    if (values[key].trim() || errors[key]) setErrors((e) => ({ ...e, [key]: semesterError(key, values) }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = semesterErrors(values);
    setErrors(next);
    const first = SEMESTER_FIELDS.find((f) => next[f.key]);
    if (first) {
      inputs.current[first.key]?.focus();
      return;
    }
    actions.updateSettings(semesterSettings(values));
    saveSemesterDraft(null, draftOwner);
    keepSemesterEnd(values.end.trim(), draftOwner);
    // Step 2 gets its own history entry, so browser Back returns here. Finish steps back over it again (see ModulesStep).
    navigate('/setup/modules', { state: { step1: STEP1_MARK } satisfies Step2State });
  };

  const input = (f: SemesterField, id: string, describedBy: string | undefined) => (
    <Input
      ref={(el) => {
        inputs.current[f.key] = el;
      }}
      id={id}
      className="setup__input"
      value={values[f.key]}
      onChange={(e) => change(f.key, e.target.value)}
      onBlur={() => blur(f.key)}
      invalid={!!errors[f.key]}
      aria-describedby={describedBy}
      aria-required={f.optional ? undefined : 'true'}
      placeholder={f.placeholder}
      autoComplete={f.autoComplete}
      inputMode={f.numeric ? 'numeric' : undefined}
      {...(f.key === focusFirst ? ROUTE_FOCUS : {})}
    />
  );

  // The line under the weeks and the end date: what to fix, else how the weeks come about.
  const spanError = errors.end ?? errors.weeks;
  const end = readSemesterEnd(values.start, values.end);
  // Dates that give more weeks than most semesters have: the line asks for a second look (it doesn't stop Continue).
  const longWeeks = end.kind === 'date' && end.long;
  const spanHint =
    end.kind === 'date' && end.weeks !== null
      ? longWeeks
        ? longSemesterNote(end.weeks)
        : `That makes ${plural(end.weeks, 'week')}, counting the first and the last week. ${LATER_IN_SETTINGS}`
      : end.kind === 'date'
        ? `${values.start.trim() ? 'Check' : 'Fill in'} the start date above to count the weeks`
        : end.kind === 'error'
          ? "We'll count the weeks from the first to the last day of lectures"
          : endCleared
            ? `Last day of lectures cleared, so the weeks you typed are used. ${LATER_IN_SETTINGS}`
            : `Not sure? Give the last day of lectures instead. ${LATER_IN_SETTINGS}`;

  return (
    <>
      <main className="setup__main">
        <form className="setup__card" onSubmit={submit} noValidate aria-labelledby="setup-title">
          <Progress step={1} />
          <Heading step={1} title="Tell us about your semester" sub="We use this to place every file on the right week" />
          {SEMESTER_FIELDS.filter((f) => f !== WEEKS_FIELD && f !== END_FIELD).map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint} error={errors[f.key]}>
              {(id, describedBy) => input(f, id, describedBy)}
            </Field>
          ))}
          <div className="setup__span">
            <Field label={WEEKS_FIELD.label}>{(id) => input(WEEKS_FIELD, id, spanNoteId)}</Field>
            <span className="setup__or" aria-hidden="true">
              or
            </span>
            <Field label={END_FIELD.label}>{(id) => input(END_FIELD, id, spanNoteId)}</Field>
            {spanError ? (
              <p key="error" className="field__error setup__span-note" id={spanNoteId} role="alert">
                {spanError}
              </p>
            ) : (
              <p key="hint" className={`field__hint setup__span-note${longWeeks ? ' setup__span-note--check' : ''}`} id={spanNoteId}>
                {spanHint}
              </p>
            )}
          </div>
          <p className="visually-hidden" aria-live="polite">
            {announce}
          </p>
          <div className="setup__actions">
            <Button variant="primary" type="submit">
              Continue
            </Button>
          </div>
        </form>
      </main>
      <SetupMascot mood="idle">Where are you studying?</SetupMascot>
    </>
  );
}

// ---------- 2.3 step 2: modules ----------

type Row = DraftRow;

type RowErrors = Record<string, { name?: string; code?: string }>;

/**
 * Step 1 opens step 2 with a mark in the history state: step 1's entry is then the one before it. History
 * state outlives a reload, and leaving the app and coming back, so the mark still holds after those.
 */
const STEP1_MARK = 'continue';
/** `finished`: Finish setup stepped back over this entry, so arriving here again steps back over it too (StepOver). */
type Step2State = { step1: string; finished?: true };

/**
 * Set while Finish setup steps back over step 1's entry. Setup is already saved by then, so a page that loads
 * at that entry (a browser that reloads it) opens the dashboard; this page puts the dashboard there itself.
 */
let steppingBack = false;

/**
 * Browser Forward from the dashboard onto the entry Finish setup left (see StepOver), inside this page: the
 * router never hears of that move, and the page goes straight back. The router then sees a move to the place
 * it already shows (or, after a longer jump, to the dashboard), so the dashboard stays on screen untouched: no
 * blank frame, no focus or title change. This listener runs before the router's: it is added first, in the
 * capture phase. The router reads the real entry index whenever it pushes, so the skipped move is harmless.
 */
if (typeof window !== 'undefined') {
  window.addEventListener(
    'popstate',
    (e) => {
      const entry = window.history.state as { usr?: Partial<Step2State> | null } | null;
      const s = getState();
      if (!entry?.usr?.finished || steppingBack || !s.account || !s.onboarded) return;
      e.stopImmediatePropagation();
      window.history.back();
    },
    true,
  );
}

const BLANK_ROWS = 3;

/** Rows typed earlier in this tab (Back, Forward, reload), else blank rows or the stored modules. */
function initialRows(): Row[] {
  const saved = readSetupDraft();
  if (saved) return saved;
  const modules = getState().modules;
  if (!modules.length) {
    // Nothing is written in for the student: three blank rows to fill, more via "Add module".
    const rows: Row[] = [];
    for (let i = 0; i < BLANK_ROWS; i++) rows.push({ id: uid('m'), name: '', code: '', color: nextModuleColor(rows.map((r) => r.color)) });
    return rows;
  }
  return modules.map((m) => ({ id: uid('m'), name: m.name, code: m.code, color: m.color, archived: m.archived }));
}

/** Validates the rows and builds the module list (empty rows are skipped, empty codes suggested). */
function checkRows(rows: Row[]) {
  const errors: RowErrors = {};
  const filled = rows.filter((r) => r.name.trim() || r.code);
  const owner = new Map<string, string>();
  for (const r of filled) {
    if (!r.name.trim()) (errors[r.id] ??= {}).name = 'Add a name for this module.';
    if (!r.code) continue;
    if (owner.has(r.code)) {
      const by = owner.get(r.code);
      (errors[r.id] ??= {}).code = `${r.code} is already used${by ? ` by ${by}` : ''}. Codes must be unique.`;
    } else owner.set(r.code, r.name.trim());
  }
  const taken = new Set(owner.keys());
  const suggested: Record<string, string> = {};
  const modules: Module[] = filled.map((r, i) => {
    let code = r.code;
    if (!code) {
      code = suggestCode(r.name, taken) || suggestCode(`Module ${i + 1}`, taken);
      suggested[r.id] = code;
      taken.add(code);
    }
    return { code, name: r.name.trim(), color: r.color, ...(r.archived ? { archived: true } : {}) };
  });
  return { errors, suggested, modules, empty: filled.length === 0 };
}

type FocusTarget = { id: string; part: 'handle' | 'name' | 'code' } | 'add';

function ModulesStep() {
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = usePrefersReducedMotion();
  const phone = usePhone();
  const hintId = useId();
  // The library these rows are typed for, fixed when the step opens (see saveSetupDraft).
  const [draftOwner] = useState(setupDraftOwner);
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [tried, setTried] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');

  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const rowEls = useRef(new Map<string, HTMLLIElement>());
  const partEls = useRef(new Map<string, HTMLElement>());
  /** The row being dragged with the pointer, and how to end that drag. */
  const drag = useRef<{ id: string; pointerId: number; stop: () => void } | null>(null);
  const rowsRef = useRef(rows);
  const finishing = useRef(false);
  const tops = useRef(new Map<string, number>());
  const lastOrder = useRef('');
  /** Element to focus after the next render (new row, moved row, removed row). */
  const pendingFocus = useRef<FocusTarget | null>(null);

  const check = useMemo(() => checkRows(rows), [rows]);
  const order = rows.map((r) => r.id).join('|');
  /** Set when step 1 opened this step: its entry is the one before this one in the history. */
  const step1 = (location.state as Partial<Step2State> | null)?.step1;

  // Typed rows are kept for this tab, so browser Back and Forward or a reload don't lose them.
  useEffect(() => {
    rowsRef.current = rows;
    if (!finishing.current) saveSetupDraft(rows, draftOwner);
  }, [rows, draftOwner]);

  // A drag still running when the step closes (sign-out, another tab) stops listening.
  useEffect(() => () => drag.current?.stop(), []);

  const partRef = (id: string, part: string) => (el: HTMLElement | null) => {
    if (el) partEls.current.set(`${id}:${part}`, el);
    else partEls.current.delete(`${id}:${part}`);
  };

  // Rows glide to their new place after a reorder (FLIP on layout offsets, so running animations don't skew it).
  useLayoutEffect(() => {
    const animate = lastOrder.current !== '' && lastOrder.current !== order && !reduced;
    lastOrder.current = order;
    const next = new Map<string, number>();
    rowEls.current.forEach((el, id) => {
      const top = el.offsetTop;
      next.set(id, top);
      const prev = tops.current.get(id);
      if (animate && prev !== undefined && prev !== top) {
        el.animate([{ transform: `translateY(${prev - top}px)` }, { transform: 'translateY(0)' }], {
          duration: 200,
          easing: 'cubic-bezier(0, 0, 0.58, 1)',
        });
      }
    });
    tops.current = next;
  });

  // Moving a row down re-inserts its element, which drops the handle's pointer capture: take it back,
  // so the grabbing cursor stays and touch drags keep their target.
  useLayoutEffect(() => {
    const d = drag.current;
    const handle = d && partEls.current.get(`${d.id}:handle`);
    if (!d || !handle || handle.hasPointerCapture(d.pointerId)) return;
    try {
      handle.setPointerCapture(d.pointerId);
    } catch {
      // The pointer is already up; the window listeners end the drag.
    }
  }, [order]);

  const focusTarget = (t: FocusTarget) => {
    if (t === 'add') addRef.current?.focus();
    else partEls.current.get(`${t.id}:${t.part}`)?.focus();
  };

  useEffect(() => {
    const t = pendingFocus.current;
    if (!t) return;
    pendingFocus.current = null;
    focusTarget(t);
  });

  const update = (id: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const moveTo = (id: string, to: number) =>
    setRows((prev) => {
      const from = prev.findIndex((r) => r.id === id);
      if (from < 0 || from === to || to < 0 || to >= prev.length) return prev;
      const next = prev.slice();
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });

  const rowLabel = (r: Row, i: number) => r.name.trim() || `module ${i + 1}`;

  const add = () => {
    const row: Row = { id: uid('m'), name: '', code: '', color: nextModuleColor(rows.map((r) => r.color)) };
    pendingFocus.current = { id: row.id, part: 'name' };
    setRows((prev) => [...prev, row]);
  };

  const remove = (i: number) => {
    if (rows.length <= 1) return;
    const r = rows[i];
    const next = rows.filter((_, j) => j !== i);
    const target = next[i] ?? next[i - 1];
    pendingFocus.current = target ? { id: target.id, part: 'name' } : 'add';
    setRows(next);
    setAnnounce(`${r.name.trim() || 'Module'} removed.`);
  };

  // Keyboard reorder on the handle
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    if (to < 0 || to >= rows.length || to === i) return;
    const r = rows[i];
    pendingFocus.current = { id: r.id, part: 'handle' };
    moveTo(r.id, to);
    setAnnounce(`${rowLabel(r, i)} moved to position ${to + 1} of ${rows.length}.`);
  };

  // Pointer reorder: the row follows the pointer slot by slot. The window listens, not the handle:
  // the pointer leaves the narrow handle column, and a reorder can drop the handle's pointer capture.
  const startDrag = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.currentTarget.focus();
    const pointerId = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(pointerId);
    } catch {
      // Capture is only a nicety here
    }
    let at = rowsRef.current.findIndex((r) => r.id === id);
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      // The button came up somewhere the page didn't hear it
      if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) return end(ev);
      const list = listRef.current;
      if (!list) return;
      const y = ev.clientY - list.getBoundingClientRect().top;
      let to = 0;
      rowEls.current.forEach((el, rid) => {
        if (rid !== id && y > el.offsetTop + el.offsetHeight / 2) to++;
      });
      at = to;
      moveTo(id, to);
    };
    const end = (ev: Event) => {
      if (ev instanceof globalThis.PointerEvent && ev.pointerId !== pointerId) return;
      stop();
      setDragId(null);
      const all = rowsRef.current;
      const row = all.find((r) => r.id === id);
      if (row && at >= 0) setAnnounce(`${rowLabel(row, at)} is at position ${at + 1} of ${all.length}.`);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      drag.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    drag.current = { id, pointerId, stop };
    setDragId(id);
  };

  // "Back" goes back in the history when step 1 opened this step, so Back and Continue don't stack entries.
  const back = () => {
    if (step1) navigate(-1);
    else navigate('/setup', { replace: true });
  };

  const finish = () => {
    if (finishing.current) return;
    // Step 1 was skipped (typed link) or another tab started a new library: the semester comes first.
    if (!getState().settings.semesterStart) {
      navigate('/setup', { replace: true });
      return;
    }
    setTried(true);
    if (check.empty) {
      focusTarget(rows[0] ? { id: rows[0].id, part: 'name' } : 'add');
      return;
    }
    const bad = rows.find((r) => check.errors[r.id]);
    if (bad) {
      focusTarget({ id: bad.id, part: check.errors[bad.id].name ? 'name' : 'code' });
      return;
    }
    // Step 1 changed after Continue (browser Back, then Forward): finishing takes it as typed,
    // and goes back to it first when something there cannot be used.
    const typed = readSemesterDraft()?.values;
    if (typed && Object.values(semesterErrors(typed)).some(Boolean)) {
      saveSemesterDraft(typed, draftOwner, true);
      back();
      return;
    }
    const semester = typed ? semesterSettings(typed) : {};
    finishing.current = true;
    clearSetupDraft();
    if (!step1) {
      actions.completeSetup(semester, check.modules);
      navigate('/dashboard', { replace: true, flushSync: true });
      return;
    }
    // Step back to step 1's entry and put the dashboard there: browser Back after setup then leaves
    // onboarding, instead of landing on a finished step that only redirects again. Setup is saved first,
    // so it is done however the browser goes back (in this page, or by loading the page again).
    let timer = 0;
    const done = () => {
      window.removeEventListener('popstate', done);
      window.clearTimeout(timer);
      steppingBack = false;
      navigate('/dashboard', { replace: true, flushSync: true });
    };
    steppingBack = true;
    actions.completeSetup(semester, check.modules);
    // This entry stays ahead of the dashboard. The router keeps location state in history.state.usr, and
    // the mark goes there directly (same key and index), so it is read back on Forward, after a reload too.
    const entry = window.history.state as { usr?: Partial<Step2State> | null } | null;
    window.history.replaceState({ ...entry, usr: { ...entry?.usr, finished: true } }, '');
    window.addEventListener('popstate', done);
    timer = window.setTimeout(done, 1000);
    navigate(-1);
  };

  return (
    <>
      <main className="setup__main">
        <section className="setup__card" aria-labelledby="setup-title">
          <Progress step={2} />
          <Heading step={2} title="Which modules are you taking?" sub="Codes help us recognise files, like ITPRB_W08_slides.pdf" />

          <div className="setup__cols" aria-hidden="true">
            <span className="setup__col-name">Module name</span>
            <span>Code (optional)</span>
          </div>

          <ol className="setup__rows" ref={listRef}>
            {rows.map((r, i) => {
              const err = check.errors[r.id];
              const nameErr = tried ? err?.name : undefined;
              const codeErr = err?.code;
              const msgId = `${r.id}-msg`;
              const label = rowLabel(r, i);
              return (
                <li
                  key={r.id}
                  ref={(el) => {
                    if (el) rowEls.current.set(r.id, el);
                    else rowEls.current.delete(r.id);
                  }}
                  className={`setup__row${dragId === r.id ? ' setup__row--dragging' : ''}`}
                >
                  <div className="setup__row-main">
                    <button
                      ref={partRef(r.id, 'handle')}
                      type="button"
                      className="setup__handle"
                      aria-label={`Move ${label}, position ${i + 1} of ${rows.length}`}
                      aria-describedby={hintId}
                      onPointerDown={(e) => startDrag(e, r.id)}
                      onKeyDown={(e) => onHandleKey(e, i)}
                    >
                      <img src={dragHandle} alt="" width={18} height={18} draggable={false} />
                    </button>
                    <Input
                      ref={partRef(r.id, 'name')}
                      className="setup__input"
                      value={r.name}
                      onChange={(e) => update(r.id, { name: e.target.value })}
                      aria-label={`Module ${i + 1} name`}
                      invalid={!!nameErr}
                      aria-describedby={nameErr ? msgId : undefined}
                      placeholder="Module name"
                      autoComplete="off"
                    />
                    <Input
                      ref={partRef(r.id, 'code')}
                      className="setup__input setup__code"
                      value={r.code}
                      onChange={(e) => update(r.id, { code: cleanCode(e.target.value) })}
                      aria-label={`Module ${i + 1} code (optional)`}
                      invalid={!!codeErr}
                      aria-describedby={codeErr ? msgId : undefined}
                      placeholder={check.suggested[r.id] ?? (phone ? 'Code (optional)' : 'Code')}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="setup__swatch"
                      style={{ '--swatch': r.color } as CSSProperties}
                      aria-label={`Colour of ${label}. Change colour`}
                      title="Change colour"
                      onClick={() => update(r.id, { color: cycleColor(r.color) })}
                    />
                    {rows.length > 1 && (
                      <button type="button" className="setup__remove" aria-label={`Remove ${label}`} title="Remove" onClick={() => remove(i)}>
                        <Icon name="close" size={14} />
                      </button>
                    )}
                  </div>
                  {(nameErr || codeErr) && (
                    <p className="setup__row-error" id={msgId}>
                      {[nameErr, codeErr].filter(Boolean).join(' ')}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          <p id={hintId} className="visually-hidden">
            Drag the handle, or press the up and down arrow keys, to change the order.
          </p>
          <p className="visually-hidden" aria-live="polite">
            {announce}
          </p>

          <button ref={addRef} type="button" className="setup__add" onClick={add}>
            <Icon name="plus" />
            Add module
          </button>

          {tried && check.empty && (
            <p className="setup__form-error" role="alert">
              Add at least one module to finish setup.
            </p>
          )}

          <div className="setup__actions">
            <Button onClick={back}>Back</Button>
            <Button variant="primary" onClick={finish}>
              Finish setup
            </Button>
          </div>
        </section>
      </main>
      <SetupMascot mood="happy">{'Last step. Add your modules\nand I\'ll handle the rest.'}</SetupMascot>
    </>
  );
}
