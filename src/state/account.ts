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
import { clearSetupDraft } from './setupDraft';
import { onLibraryChange, setSession, setState, uid } from './store';
import { resetSorting } from './sorting';
import type { Account } from './types';
import { clearOwlOverride, hideToast, setUi } from './ui';
import { clearNoteDrafts } from '../screens/doc/drafts';

/** Name particles that stay lower case inside a name ("Anna von der Mühle"). */
const PARTICLES = new Set(['von', 'van', 'vom', 'zu', 'zum', 'zur', 'de', 'der', 'den', 'del', 'della', 'di', 'da', 'das', 'dos', 'du', 'la', 'le', 'ten', 'ter']);

/** "jean-luc" -> "Jean-Luc", "o'brien" -> "O'Brien". */
function capitalise(word: string): string {
  return word
    .toLocaleLowerCase()
    .split(/(['’-])/)
    .map((part) => {
      const [first = '', ...rest] = part;
      return first.toLocaleUpperCase() + rest.join('');
    })
    .join('');
}

/**
 * "lena.meier@stud.hslu.ch" -> "Lena Meier", "lena.meier+uni@x.ch" -> "Lena Meier",
 * "jean-luc.picard@x.ch" -> "Jean-Luc Picard", "o'brien@x.ch" -> "O'Brien",
 * "anna_maria.von.der.mühle@x.ch" -> "Anna Maria von der Mühle", "mueller2@x.ch" -> "Mueller", "12345" -> "" (no name).
 */
export function nameFromEmail(email: string): string {
  // "+tag" is a sub-address, not part of the name
  const local = (email.trim().split('@')[0] ?? '').split('+')[0];
  // Dots and underscores separate names, so a hyphen joins one ("jean-luc.picard"); without them it separates ("lena-meier").
  const words = local
    .split(/[._\s]/.test(local) ? /[._\s]+/ : /[\s-]+/)
    .map((w) =>
      w
        .replace(/[^\p{L}\p{M}'’-]/gu, '')
        .replace(/^['’-]+|['’-]+$/g, '')
        .replace(/(['’-])['’-]+/g, '$1'),
    )
    .filter(Boolean);
  return words
    .map((w, i) => (i > 0 && i < words.length - 1 && PARTICLES.has(w.toLocaleLowerCase()) ? w.toLocaleLowerCase() : capitalise(w)))
    .join(' ');
}

export function markSession() {
  setSession(true);
}

/**
 * The account for a new sign-in. Its id is new every time, even for the same email, so whatever was
 * kept for the previous library (the setup draft) is never shown in the next one, in any tab.
 */
export function newAccount(name: string, email: string): Account {
  return { name, email, id: uid('acct') };
}

/**
 * Forget what this tab kept for the previous library or student: the Drop page list and sorting still running,
 * the toast, the filter, the owl's reaction, the drop overlay, unsaved notes and the setup draft.
 * Runs in every open tab when a library is replaced or its student signs out, in this tab or another one.
 */
export function resetSession() {
  resetSorting();
  hideToast();
  clearOwlOverride();
  setUi({ moduleFilter: 'all', overlay: 'none', overlayKinds: [] });
  clearNoteDrafts();
  clearSetupDraft();
}

onLibraryChange(resetSession);

/** New empty library with blank onboarding (nothing written in). Keeps display preferences (loadScenario does). */
async function startFresh(name: string, email: string) {
  clearSetupDraft();
  // The session first: another tab that reads the signed-in library must find it, or it shows Sign in.
  markSession();
  await loadScenario('fresh');
  setState((s) => ({
    ...s,
    account: newAccount(name, email),
    // Real date for real testers; only the facilitator deep links pin the Figma demo date.
    settings: { ...s.settings, userName: name, demoToday: undefined },
  }));
  resetSession();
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
  resetSession();
}
