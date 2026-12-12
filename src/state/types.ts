export type FileKind = 'PDF' | 'MD' | 'DOCX' | 'PPTX';

export interface Module {
  code: string; // e.g. "ITPRB"; unique, upper case
  name: string; // e.g. "IT Projects Basics"
  color: string; // hex
  archived?: boolean;
}

export interface Note {
  id: string;
  page: number | null; // null = whole document
  quote?: string; // linked highlight text
  /** Which match of the quote on its page was picked (0 or unset: the first), when it was picked on the page. */
  quoteAt?: number;
  text: string;
  createdAt: string; // ISO date (yyyy-mm-dd)
}

export interface ModuleGuess {
  code: string;
  score: number; // 0..1
}

/**
 * 'week': a semester week or lecture number ("W09", "L9"); 'calendarWeek': an ISO calendar week ("KW45").
 * 'set': the student set the date by hand since.
 */
export type DateSource = 'explicit' | 'week' | 'calendarWeek' | 'file' | 'drop' | 'set';

/**
 * Where in a file the sorter read a title or a date: its name, page or slide n, the first heading or the
 * first line of text, or the title in a Markdown file's front matter.
 */
export type FoundIn = 'fileName' | 'page' | 'slide' | 'heading' | 'firstLine' | 'frontMatter';

export interface Found {
  in: FoundIn;
  /** Page or slide number ('page', 'slide'). */
  page?: number;
  /** The text that gave the date away, as written in the file ("W09", "KW45", "2026-11-03"). */
  text?: string;
}

export interface Doc {
  id: string;
  title: string;
  kind: FileKind;
  /** Module code, or null while the file waits in Sort Review. */
  module: string | null;
  /** Lecture / document date, ISO yyyy-mm-dd. Drives Module > Date > Title. */
  date: string;
  /** Where the sorter found the date; 'drop' = none found, the drop day stands in. */
  dateSource?: DateSource;
  /**
   * Where in the file the date was read (dates written in the file, semester and calendar weeks). Unset for documents
   * sorted before this was recorded, and once the student sets the date.
   */
  dateFound?: Found;
  /** Where in the file the title was read. Unset for documents sorted before this was recorded, and once the student renames it. */
  titleFound?: Found;
  fileName: string;
  size: number; // bytes
  pages: number;
  droppedAt: string; // ISO yyyy-mm-dd
  addedAt: number; // ms timestamp, for "recently added" ordering
  /** Day the document was last opened (ISO yyyy-mm-dd), shown in Document details. */
  lastOpenedAt?: string;
  /** When it was last opened (ms timestamp), so "Recent documents" follows the real order within a day. */
  lastOpenedTs?: number;
  /** false until the student confirms the owl's guess in Sort Review. */
  confirmed: boolean;
  guesses: ModuleGuess[];
  /** Plain-language explanation shown in Document details ("Why it was sorted here"). */
  reason: string;
  /**
   * The semester week the date was read from ("W09", "L9" in the file name). While set, the date
   * follows that week when the semester start date changes. Cleared when the student sets the date.
   */
  dateWeek?: number;
  /** SHA-256 of the file's bytes, to notice the same file dropped again. */
  hash?: string;
  /** Short text from page 1, shown in Sort Review. */
  firstText?: string;
  /** Real file bytes live in IndexedDB under this id. Demo documents have none. */
  hasFile: boolean;
  /** When the bytes were stored again (dropped again after the browser lost them), so open pages redraw the file. */
  fileAt?: number;
  /** Line indexes highlighted on the placeholder page preview (demo documents). */
  highlights?: number[];
  notes: Note[];
  /** Highlight as new on the dashboard right after a drop. */
  isNew?: boolean;
}

/** 'system' follows the computer's light or dark setting. */
export type Appearance = 'system' | 'dark' | 'light';

export interface Settings {
  university: string;
  semesterName: string;
  semesterStart: string; // ISO yyyy-mm-dd, Monday of week 1
  semesterWeeks: number;
  userName: string;
  unplaceable: 'ask' | 'folder';
  dateFrom: 'lecture' | 'file';
  titleFrom: 'heading' | 'filename';
  speechBubbles: boolean;
  cornerOwl: boolean;
  appearance: Appearance;
  /** Display label for the library folder. */
  libraryLabel: string;
  /** Fixed "today" for demo scenarios (ISO). Unset = real date. */
  demoToday?: string;
}

/** Who is signed in on this browser. Local only: nothing is verified, no password is kept. */
export interface Account {
  name: string;
  email: string;
  /** New for every sign-in, which also starts a new library (unset in libraries saved before it existed). */
  id?: string;
}

export interface AppState {
  version: 1;
  /**
   * Identity of this library. A sign-in or demo scenario starts a new library with a new id, so work
   * that was still running for the previous one (sorting dropped files) can tell and stop.
   */
  libraryId: string;
  /**
   * For each tab that saved in the last minute: [its newest save this state builds on, when it saved (ms)].
   * A tab can tell from it whether its latest changes reached storage, or another tab saved over them.
   */
  seen?: Record<string, [save: number, at: number]>;
  onboarded: boolean;
  account?: Account;
  settings: Settings;
  modules: Module[];
  docs: Doc[];
  /**
   * Documents taken out of the library (Remove, Delete) whose stored file, page texts and copy in the library folder
   * are not deleted yet: their Undo may still be offered, or the page closed before that was done. Saved with the
   * removal itself, so the next page load's sweep finishes what a closed page left (state/sorting.ts sweepOrphanData).
   */
  removing?: string[];
}
