/**
 * What was typed during setup, kept for this tab until setup is finished: the semester fields of step 1
 * and the module rows of step 2. They survive browser Back and Forward, the in-app Back button and a
 * reload. A draft only belongs to the library it was typed for: every sign-in starts a new library with
 * a new account id, so a sign-in or a demo library in any tab (even with the same email) leaves the draft behind.
 */
import { getState } from './store';
import type { AppState } from './types';

export interface DraftRow {
  id: string;
  name: string;
  code: string;
  color: string;
  archived?: boolean;
}

/**
 * Step 1 as typed (not checked yet): the dates as dd/mm/yyyy, the weeks as text. `end` is the optional last
 * day of the semester, that the weeks are worked out from ('' when not given; drafts kept before it existed have none).
 */
export interface SemesterDraft {
  university: string;
  semesterName: string;
  start: string;
  weeks: string;
  end: string;
}

const KEY = 'owlganize:setup-draft';

/** `semesterEnd`: the end date Continue saved the weeks from (the settings keep only the weeks), for Back. */
type Stored = { owner?: unknown; rows?: unknown; semester?: unknown; recheck?: unknown; semesterEnd?: unknown };

function owner(s: AppState): string {
  return JSON.stringify([s.account?.id ?? '', s.account?.email ?? '', s.modules]);
}

/** Which library rows are typed for now: the sign-in (its id and email) and the stored modules. */
export function setupDraftOwner(): string {
  return owner(getState());
}

function isRow(r: unknown): r is DraftRow {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.name === 'string' && typeof o.code === 'string' && typeof o.color === 'string';
}

/** A kept step 1; `end` may be missing (a draft kept before the end date was asked for). */
function isSemester(v: unknown): v is Omit<SemesterDraft, 'end'> & { end?: unknown } {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.university === 'string' && typeof o.semesterName === 'string' && typeof o.start === 'string' && typeof o.weeks === 'string';
}

/** The stored draft if it was typed for `owner`. */
function stored(owner: string): Stored | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Stored | null;
    return d && typeof d === 'object' && d.owner === owner ? d : null;
  } catch {
    return null;
  }
}

/** Keep one part of the draft for `owner`; the other parts stay if they were typed for the same library. */
function save(
  owner: string,
  part: { rows: DraftRow[] } | { semester: SemesterDraft | undefined; recheck: true | undefined } | { semesterEnd: string | undefined },
) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...stored(owner), owner, ...part }));
  } catch {
    // Storage blocked or full: what was typed still lives in the screen until it closes.
  }
}

/** The rows kept for the current library, if any. */
export function readSetupDraft(): DraftRow[] | null {
  const d = stored(setupDraftOwner());
  if (!d || !Array.isArray(d.rows) || !d.rows.length || !d.rows.every(isRow)) return null;
  return d.rows.map((r) => ({ id: r.id, name: r.name, code: r.code, color: r.color, ...(r.archived ? { archived: true } : {}) }));
}

/**
 * Keep rows for the library they were typed for (`owner`, from setupDraftOwner() when the step opened).
 * If another tab starts a new library meanwhile, the rows stay with the old one and are never shown for the new one.
 */
export function saveSetupDraft(rows: DraftRow[], owner: string) {
  save(owner, { rows });
}

/**
 * Step 1 as last typed for the current library, if any. `recheck` is set when Finish setup could not use
 * it, so step 1 opens showing what to fix.
 */
export function readSemesterDraft(): { values: SemesterDraft; recheck: boolean } | null {
  const d = stored(setupDraftOwner());
  if (!d || !isSemester(d.semester)) return null;
  const { university, semesterName, start, weeks, end } = d.semester;
  return { values: { university, semesterName, start, weeks, end: typeof end === 'string' ? end : '' }, recheck: d.recheck === true };
}

/**
 * Keep step 1 as typed for the library it was typed for (`owner`, as for the rows), or null once Continue
 * saved it to the settings. Only Continue and Finish setup change the settings.
 */
export function saveSemesterDraft(semester: SemesterDraft | null, owner: string, recheck = false) {
  save(owner, { semester: semester ?? undefined, recheck: recheck || undefined });
}

/** Continue saved the weeks worked out from this end date ('' when the weeks were typed): Back shows it again. */
export function keepSemesterEnd(end: string, owner: string) {
  save(owner, { semesterEnd: end || undefined });
}

/** The end date kept by Continue for the current library, or ''. */
export function readKeptSemesterEnd(): string {
  const end = stored(setupDraftOwner())?.semesterEnd;
  return typeof end === 'string' ? end : '';
}

export function clearSetupDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
