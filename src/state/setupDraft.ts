/**
 * Module rows typed on setup step 2, kept for this tab until setup is finished. They survive
 * browser Back and Forward, the in-app Back button and a reload. A draft only belongs to the
 * library it was typed for: signing in, signing out and loading a demo library drop it.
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

/** Who and what the rows were typed for: the signed-in email and the stored modules. */
function owner(s: AppState): string {
  return JSON.stringify([s.account?.email ?? '', s.modules]);
}

function isRow(r: unknown): r is DraftRow {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.name === 'string' && typeof o.code === 'string' && typeof o.color === 'string';
}

export function readSetupDraft(): DraftRow[] | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { owner?: unknown; rows?: unknown } | null;
    if (!d || d.owner !== owner(getState()) || !Array.isArray(d.rows) || !d.rows.length || !d.rows.every(isRow)) return null;
    return d.rows.map((r) => ({ id: r.id, name: r.name, code: r.code, color: r.color, ...(r.archived ? { archived: true } : {}) }));
  } catch {
    return null;
  }
}

export function saveSetupDraft(rows: DraftRow[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ owner: owner(getState()), rows }));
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
