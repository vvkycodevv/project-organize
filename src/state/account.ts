/**
 * Local accounts for user tests. There is no server: nothing is checked and the password
 * is never stored.
 *
 * Every sign-in starts the same way, so each tester gets the real first-run experience:
 * a new, empty library, then onboarding (setup step 1 and 2), then the empty dashboard.
 * Sign in and Create account differ only in where the display name comes from.
 * A sign-in lasts for this browser tab; a new visit starts at the sign-in screen again.
 */
import { loadScenario } from './demo';
import { getState, SESSION_KEY, setState } from './store';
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

export function markSession() {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    // Storage blocked: the sign-in still holds until the page is reloaded.
  }
}

/** New empty library (setup still pre-fills the semester, as in Figma 2.2 / 2.3). Keeps display preferences. */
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
  setUi({ moduleFilter: 'all', toast: null, owlOverride: null });
}

export function signIn(email: string) {
  return startFresh(nameFromEmail(email), email.trim());
}

export function signUp(name: string, email: string) {
  return startFresh(name.trim() || nameFromEmail(email), email.trim());
}

export function signOut() {
  setState((s) => ({ ...s, account: undefined }));
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
  setUi({ moduleFilter: 'all', toast: null, owlOverride: null });
}
