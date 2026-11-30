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
  text: string;
  createdAt: string; // ISO date (yyyy-mm-dd)
}

export interface ModuleGuess {
  code: string;
  score: number; // 0..1
}

export type DateSource = 'explicit' | 'week' | 'file' | 'drop';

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
  fileName: string;
  size: number; // bytes
  pages: number;
  droppedAt: string; // ISO yyyy-mm-dd
  addedAt: number; // ms timestamp, for "recently added" ordering
  lastOpenedAt?: string;
  /** false until the student confirms the owl's guess in Sort Review. */
  confirmed: boolean;
  guesses: ModuleGuess[];
  /** Plain-language explanation shown in Document details ("Why it was sorted here"). */
  reason: string;
  /** Short text from page 1, shown in Sort Review. */
  firstText?: string;
  /** Real file bytes live in IndexedDB under this id. Demo documents have none. */
  hasFile: boolean;
  /** Line indexes highlighted on the placeholder page preview (demo documents). */
  highlights?: number[];
  notes: Note[];
  /** Highlight as new on the dashboard right after a drop. */
  isNew?: boolean;
}

export type Appearance = 'dark' | 'light';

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
}

export interface AppState {
  version: 1;
  onboarded: boolean;
  account?: Account;
  settings: Settings;
  modules: Module[];
  docs: Doc[];
}
