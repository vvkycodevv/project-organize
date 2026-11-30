/**
 * Module rows typed on setup step 2, kept for this tab until setup is finished. They survive
 * browser Back and Forward, the in-app Back button and a reload. A draft only belongs to the
 * library it was typed for: every sign-in starts a new library with a new account id, so a sign-in
 * or a demo library in any tab (even with the same email) leaves the draft behind.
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

const KEY = 'owlganize:setup-draft';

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

/** The rows kept for the current library, if any. */
export function readSetupDraft(): DraftRow[] | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { owner?: unknown; rows?: unknown } | null;
    if (!d || d.owner !== setupDraftOwner() || !Array.isArray(d.rows) || !d.rows.length || !d.rows.every(isRow)) return null;
    return d.rows.map((r) => ({ id: r.id, name: r.name, code: r.code, color: r.color, ...(r.archived ? { archived: true } : {}) }));
  } catch {
    return null;
  }
}

/**
 * Keep rows for the library they were typed for (`owner`, from setupDraftOwner() when the step opened).
 * If another tab starts a new library meanwhile, the rows stay with the old one and are never shown for the new one.
 */
export function saveSetupDraft(rows: DraftRow[], owner: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ owner, rows }));
  } catch {
    // Storage blocked or full: the rows still live in the screen until it closes.
  }
}

export function clearSetupDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
