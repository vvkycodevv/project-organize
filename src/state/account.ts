/**
 * Local accounts for user tests. There is no server: nothing is checked and the password
 * is never stored.
 *
 * Every sign-in starts the same way, so each tester gets the real first-run experience:
 * a new, empty library, then onboarding (setup step 1 and 2), then the empty dashboard.
 * Sign in and Create account differ only in where the display name comes from.
 * A sign-in lasts until the browser is closed (all tabs share it); the next visit starts at sign-in again.
 */
import { loadScenario } from './demo';
import { getState, setSession, setState } from './store';
import { resetSorting } from './sorting';
import { setUi } from './ui';

/** "lena.meier@stud.hslu.ch" -> "Lena Meier", "mueller2@x.ch" -> "Mueller", "12345" -> "" (no name). */
export function nameFromEmail(email: string): string {
  const local = email.trim().split('@')[0] ?? '';
  return local
    .split(/[._\s-]+/)
    .map((p) => p.replace(/[^a-zA-ZÀ-ž]/g, ''))
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

export function markSession() {
  setSession(true);
}

/** New empty library with blank onboarding (nothing written in). Keeps display preferences. */
async function startFresh(name: string, email: string) {
  const { appearance, speechBubbles, cornerOwl } = getState().settings;
  await loadScenario('fresh');
  setState((s) => ({
    ...s,
    account: { name, email },
    // Real date for real testers; only the facilitator deep links pin the Figma demo date.
    settings: { ...s.settings, appearance, speechBubbles, cornerOwl, userName: name, demoToday: undefined },
  }));
  markSession();
  resetSorting();
  setUi({ moduleFilter: 'all', toast: null, owlOverride: null, overlay: 'none' });
}

export function signIn(email: string) {
  return startFresh(nameFromEmail(email), email.trim());
}

export function signUp(name: string, email: string) {
  return startFresh(name.trim() || nameFromEmail(email), email.trim());
}

export function signOut() {
  setSession(false);
  setState((s) => ({ ...s, account: undefined }));
  resetSorting();
  setUi({ moduleFilter: 'all', toast: null, owlOverride: null, overlay: 'none' });
}
