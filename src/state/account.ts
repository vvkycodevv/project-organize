/**
 * Local accounts for user tests. There is no server: nothing is checked and the password
 * is never stored. Signing in only records who is using this browser's library.
 *
 * - Sign in keeps the library already in this browser; with none, it opens the sample
 *   library so there is something to explore.
 * - Create account starts a new, empty library and goes to setup.
 * - Sign out keeps the library, so signing in again brings it back.
 */
import { loadScenario } from './demo';
import { getState, setState } from './store';
import { setUi } from './ui';

/** "lena.meier@stud.hslu.ch" -> "Lena Meier". */
export function nameFromEmail(email: string): string {
  const local = email.trim().split('@')[0] ?? '';
  return local
    .split(/[._-]+/)
    .filter((p) => /^[a-zA-ZÀ-ž]+$/.test(p))
    .map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

/** Loading a library resets settings; keep the display preferences the person already chose. */
async function loadKeepingPrefs(scenario: 'fresh' | 'returning') {
  const { appearance, speechBubbles, cornerOwl } = getState().settings;
  await loadScenario(scenario);
  setState((s) => ({ ...s, settings: { ...s.settings, appearance, speechBubbles, cornerOwl } }));
}

function resetUi() {
  setUi({ moduleFilter: 'all', toast: null, owlOverride: null });
}

export async function signIn(email: string) {
  if (!getState().onboarded) await loadKeepingPrefs('returning');
  const name = nameFromEmail(email) || getState().settings.userName;
  setState((s) => ({ ...s, account: { name, email: email.trim() }, settings: { ...s.settings, userName: name } }));
  resetUi();
}

export async function signUp(name: string, email: string) {
  await loadKeepingPrefs('fresh');
  const n = name.trim() || nameFromEmail(email);
  setState((s) => ({ ...s, account: { name: n, email: email.trim() }, settings: { ...s.settings, userName: n } }));
  resetUi();
}

export function signOut() {
  setState((s) => ({ ...s, account: undefined }));
  resetUi();
}
