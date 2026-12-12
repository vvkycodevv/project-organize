/**
 * Decides Module > Date > Title for a dropped file, locally.
 * Signals: module code in the file name, code or module name in the text,
 * topic keywords, and words from documents already filed in each module.
 */
import type { DateSource, Doc, FileKind, Found, Module, ModuleGuess, Settings } from '../state/types';
import { addDays, fmtDate, mondayOf, parseDisplayDate, semesterWeek, toISO, weekStart } from './dates';
import type { Extracted } from './extract';

export interface SortContext {
  modules: Module[];
  settings: Settings;
  today: string;
  docs: Doc[];
}

export interface SortDecision {
  module: string | null; // auto-filed module, or null when unsure
  guesses: ModuleGuess[]; // display percentages, best first
  date: string;
  /** Where the date came from; 'drop' means the owl found none and used the drop day. */
  dateSource: DateSource;
  /** The semester week the date was read from ("W09", "L9", "week 9"); a calendar week ("KW45") is a fixed date. */
  dateWeek?: number;
  /** Where in the file the date was read, and the text that gave it away (dates written in the file, weeks). */
  dateFound?: Found;
  title: string;
  /** Where in the file the title was read. */
  titleFound: Found;
  reason: string;
  firstText: string;
}

/** Auto-file when the best guess is at least this sure and clearly ahead of the next. */
const AUTO_THRESHOLD = 0.6;
const AUTO_MARGIN = 0.2;

const TOPICS: { match: RegExp; words: string[] }[] = [
  {
    match: /math|algebra|analysis|statistic|calculus|mathematik/i,
    words: ['matrix', 'matrices', 'linear map', 'linear', 'vector', 'integral', 'derivative', 'theorem', 'proof', 'equation', 'probability', 'eigen', 'calculus', 'exercise sheet'],
  },
  {
    match: /program|software|coding|informatik|computer science/i,
    words: ['class', 'classes', 'object', 'recursion', 'java', 'python', 'method', 'loop', 'array', 'algorithm', 'inheritance', 'interface', 'variable', 'compiler'],
  },
  {
    match: /account|finance|rechnungswesen|controlling/i,
    words: ['cost', 'balance sheet', 'ledger', 'revenue', 'depreciation', 'asset', 'liabilit', 'budget', 'profit', 'accounting', 'break-even', 'business risk'],
  },
  {
    match: /communication|kommunikation|writing|presentation/i,
    words: ['presentation', 'email', 'pitch', 'writing', 'audience', 'storytelling', 'communication', 'speech', 'memo', 'feedback'],
  },
  {
    match: /project|management|design|ux|it projects/i,
    words: ['project', 'stakeholder', 'persona', 'requirement', 'risk analysis', 'prototype', 'screens', 'wireframe', 'sprint', 'scrum', 'user research', 'interview', 'problem statement', 'design thinking', 'brief', 'team'],
  },
];

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'week', 'lecture', 'notes', 'sheet', 'exercise', 'slides', 'basics', 'draft', 'final', 'copy']);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameTokens(fileName: string): string[] {
  return fileName
    .replace(/\.[^.]+$/, '')
    .split(/[^A-Za-z0-9äöüÄÖÜ]+/)
    .filter(Boolean);
}

function keywordHits(text: string, words: string[]): string[] {
  const lower = text.toLowerCase();
  return words.filter((w) => new RegExp(`(^|[^a-z])${escape(w)}`, 'i').test(lower));
}

interface Signals {
  codeInName: boolean;
  codeInText: boolean;
  nameInText: boolean;
  keywords: string[];
}

function scoreModule(m: Module, tokens: string[], text: string, docs: Doc[]): { score: number; signals: Signals } {
  const code = m.code.toUpperCase();
  const codeInName = tokens.some((t) => new RegExp(`^${escape(code)}\\d{0,2}$`, 'i').test(t));
  const codeInText = new RegExp(`(^|[^A-Za-z])${escape(code)}([^A-Za-z]|$)`).test(text);
  const nameInText = m.name.length > 3 && text.toLowerCase().includes(m.name.toLowerCase());

  const topicWords = TOPICS.filter((t) => t.match.test(m.name)).flatMap((t) => t.words);
  const nameWords = m.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 5 && !STOP.has(w));
  const keywords = keywordHits(text, [...new Set([...topicWords, ...nameWords])]);

  // Words that already appear in titles filed under this module.
  const learned = new Set<string>();
  for (const d of docs) {
    if (d.module !== m.code) continue;
    for (const w of d.title.toLowerCase().split(/[^a-z]+/)) if (w.length >= 5 && !STOP.has(w)) learned.add(w);
  }
  const learnedHits = [...learned].filter((w) => text.toLowerCase().includes(w)).length;

  let score = 0;
  if (codeInName) score += 0.9;
  if (codeInText) score += 0.5;
  if (nameInText) score += 0.4;
  score += Math.min(0.45, keywords.length * 0.15);
  score += Math.min(0.15, learnedHits * 0.05);
  return { score: Math.min(1, score), signals: { codeInName, codeInText, nameInText, keywords } };
}

// Semester week or lecture number. "KW" is a calendar week (Kalenderwoche), handled on its own.
const WEEK_RE = /(?:^|[^a-z])(?:w|wk|week|sw)[ _-]?0?(\d{1,2})(?!\d)/i;
const LECTURE_RE = /(?:^|[^a-z])(?:l|lec|lecture|vl)[ _-]?0?(\d{1,2})(?!\d)/i;
const CALENDAR_WEEK_RE = /(?:^|[^a-z])kw[ _-]?0?(\d{1,2})(?!\d)/i;
const ISO_DATE_RE = /(20\d{2})[-_.](\d{2})[-_.](\d{2})/g;
const CH_DATE_RE = /(\d{1,2})[./](\d{1,2})[./](20\d{2})/g;

/** A date or week read in some text: what it says, where it starts in the text and how it is written there. */
type Match = { index: number; text: string };

/** The first real date written in the text; impossible ones (30 February, month 13) are skipped. */
function findExplicitDate(s: string): (Match & { iso: string }) | null {
  for (const m of s.matchAll(ISO_DATE_RE)) {
    const iso = parseDisplayDate(`${m[3]}/${m[2]}/${m[1]}`);
    if (iso) return { iso, index: m.index, text: m[0] };
  }
  for (const m of s.matchAll(CH_DATE_RE)) {
    const iso = parseDisplayDate(`${m[1]}/${m[2]}/${m[3]}`);
    if (iso) return { iso, index: m.index, text: m[0] };
  }
  return null;
}

/** A week token found by one of the week patterns, without the character before it ("_W09" -> "W09"), and its number. */
function weekMatch(s: string, re: RegExp): (Match & { n: number }) | null {
  const m = s.match(re);
  if (!m || m.index === undefined) return null;
  const text = /^[a-z]/i.test(m[0]) ? m[0] : m[0].slice(1);
  return { n: Number(m[1]), index: m.index + m[0].length - text.length, text };
}

/** Monday of ISO calendar week n of a year, or null when that year has no such week. */
function isoWeekMonday(year: number, n: number): string | null {
  if (n < 1 || n > 53) return null;
  const monday = addDays(mondayOf(`${year}-01-04`), (n - 1) * 7);
  // Week 53 only exists in some years: its Thursday must still fall in that year.
  return addDays(monday, 3).startsWith(`${year}-`) ? monday : null;
}

type DateDecision = { date: string; why: string; source: DateSource; week?: number; found?: Found };

function decideDate(fileName: string, ex: Extracted, file: File, ctx: SortContext): DateDecision {
  const { settings, today } = ctx;
  if (settings.dateFrom === 'file') {
    return { date: toISO(new Date(file.lastModified || Date.now())), why: 'using the file date', source: 'file' };
  }
  const head = `${fileName} ${ex.heading ?? ''}`;
  /** Where a match in `head` was: the file name, or the heading (and where the heading was read). */
  const inHead = (m: Match): Found =>
    m.index < fileName.length ? { in: 'fileName', text: m.text } : { ...(ex.headingIn ?? { in: 'heading' }), text: m.text };
  const named = findExplicitDate(head);
  if (named) return { date: named.iso, why: `dated ${fmtDate(named.iso)}`, source: 'explicit', found: inHead(named) };
  const written = findExplicitDate(ex.pages[0]?.slice(0, 400) ?? '');
  if (written) {
    // The start of the first page (or slide) of text.
    const found: Found = ex.kind === 'PPTX' ? { in: 'slide', page: 1, text: written.text } : { in: 'page', page: 1, text: written.text };
    return { date: written.iso, why: `dated ${fmtDate(written.iso)}`, source: 'explicit', found };
  }

  if (settings.semesterStart) {
    const weeks = settings.semesterWeeks || 14;
    // A week inside the semester: today when it is the current week, else that week's Monday.
    const inWeek = (week: number) => (semesterWeek(today, settings.semesterStart) === week ? today : weekStart(week, settings.semesterStart));
    const wk = weekMatch(head, WEEK_RE) ?? weekMatch(head, LECTURE_RE);
    if (wk) {
      const n = wk.n;
      if (n >= 1 && n <= weeks) return { date: inWeek(n), why: `it's from week ${n}`, source: 'week', week: n, found: inHead(wk) };
    }
    const kw = weekMatch(head, CALENDAR_WEEK_RE);
    if (kw) {
      const n = kw.n;
      const startYear = Number(settings.semesterStart.slice(0, 4));
      // A semester can run over New Year, so KW 2 may belong to the year after the start.
      for (const year of [startYear, startYear + 1]) {
        const monday = isoWeekMonday(year, n);
        if (!monday) continue;
        const week = semesterWeek(monday, settings.semesterStart);
        if (week >= 1 && week <= weeks) return { date: inWeek(week), why: `it's from calendar week ${n}`, source: 'calendarWeek', found: inHead(kw) };
      }
    }
  }
  return { date: today, why: `dropped on ${fmtDate(today)}`, source: 'drop' };
}

function titleFromFileName(fileName: string, modules: Module[]): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const codes = modules.map((m) => m.code.toUpperCase());
  const parts: string[] = [];
  // The date has its own place in Module > Date > Title, so it is left out of the title.
  const words = base.replace(/\(\d+\)/g, ' ').replace(ISO_DATE_RE, ' ').replace(CH_DATE_RE, ' ');
  for (const raw of words.split(/[_\s-]+/)) {
    if (!raw) continue;
    if (codes.some((c) => new RegExp(`^${escape(c)}\\d{0,2}$`, 'i').test(raw))) continue;
    if (/^v\d+$/i.test(raw) || /^(final|copy|kopie)$/i.test(raw)) continue;
    let m = raw.match(/^(?:w|wk|week|sw)0?(\d{1,2})$/i);
    if (m) { parts.push(`Week ${Number(m[1])}`); continue; }
    m = raw.match(/^kw0?(\d{1,2})$/i);
    if (m) { parts.push(`KW ${Number(m[1])}`); continue; }
    m = raw.match(/^(?:l|lec|vl)0?(\d{1,2})$/i);
    if (m) { parts.push(`Lecture ${Number(m[1])}`); continue; }
    m = raw.match(/^(?:ex|ue)0?(\d{1,2})$/i);
    if (m) { parts.push(`Exercise Sheet ${Number(m[1])}`); continue; }
    parts.push(raw.replace(/([a-z])([A-Z])/g, '$1 $2'));
  }
  const title = parts.join(' ').split(' ').filter(Boolean);
  if (!title.length || !title.some((w) => /[a-zA-Z]{3}/.test(w))) return base;
  return title.map((w) => (/^[a-z]/.test(w) && w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

function cleanHeading(h: string, modules: Module[]): string {
  let t = h;
  for (const m of modules) t = t.replace(new RegExp(`^${escape(m.code)}\\d{0,2}\\s*[·:|\\-–]\\s*`, 'i'), '');
  // "Exercise sheet 8: matrices and linear maps" -> keep the part before the colon when it is a label
  const colon = t.split(/:\s+/);
  // "Lecture 9: Classes" -> "Lecture 9 Classes" (short subtitle joins the title)
  if (colon.length > 1 && colon[0].length >= 6) {
    const rest = colon.slice(1).join(' ').trim();
    t = rest.split(/\s+/).length <= 3 ? `${colon[0]} ${rest}` : colon[0];
  }
  t = t.trim();
  if (!t) return h;
  // Labels like "Exercise sheet 8" read better in title case, as in Figma ("Exercise Sheet 8").
  if (/^(exercise|lab|lecture|week|assignment|tutorial) sheet|^(exercise|lab|lecture|week|assignment|tutorial)\b/i.test(t) && t.split(/\s+/).length <= 5) {
    t = t.replace(/\b([a-z])([a-z]{2,})/g, (_, a: string, b: string) => a.toUpperCase() + b);
  }
  return t[0].toUpperCase() + t.slice(1);
}

/** A Markdown line as plain text: no heading, list or quote marker, emphasis, code ticks or link syntax. */
export function plainMarkdownLine(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|\*)(\S(?:.*?\S)?)\1/g, '$2')
    // Underscores only mark emphasis at word edges, so snake_case names stay as they are.
    .replace(/(?<!\w)(__|_)(\S(?:.*?\S)?)\1(?!\w)/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** Text that can stand as a title: like extract.ts, 3 to 90 characters with a word of three letters. */
function sensibleTitle(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/\s+/g, ' ').trim().replace(/[:.]$/, '');
  return t.length >= 3 && t.length <= 90 && /\p{L}{3}/u.test(t) ? t : null;
}

/**
 * The lines of a Markdown file a person wrote as text, without code blocks, front matter, tables, rules,
 * HTML or image lines, plus the first "#" heading and the front matter title among them.
 */
function markdownProse(pages: string[]): { heading: string | null; frontTitle: string | null; lines: string[] } {
  const all = pages.join('\n').split('\n');
  let heading: string | null = null;
  let frontTitle: string | null = null;
  const lines: string[] = [];
  let fence: string | null = null;
  let i = 0;
  if (/^---\s*$/.test(all[0] ?? '')) {
    // Front matter: skipped, apart from its title.
    for (i = 1; i < all.length && !/^(---|\.\.\.)\s*$/.test(all[i]); i++) {
      const m = all[i].match(/^title:\s*["']?(.*?)["']?\s*$/i);
      if (m && !frontTitle) frontTitle = m[1];
    }
    i++;
  }
  for (; i < all.length; i++) {
    const line = all[i];
    const open = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.trim().slice(open[1].length).trim()) fence = null;
      continue;
    }
    if (open) {
      fence = open[1];
      continue;
    }
    if (!line.trim()) continue;
    if (/^\s*\|/.test(line) || (/^[\s|:-]+$/.test(line) && line.includes('|'))) continue; // table rows
    if (/^\s*([-*_=])(\s*\1){2,}\s*$/.test(line)) continue; // rules and setext underlines
    if (/^\s*</.test(line)) continue; // HTML and comments
    if (/^\s*\[?!\[[^\]]*\]\([^)]*\)\]?(\([^)]*\))?\s*$/.test(line)) continue; // an image or badge alone
    const text = plainMarkdownLine(line);
    if (!text) continue;
    if (!heading && /^\s*#{1,6}\s+\S/.test(line)) heading = text;
    lines.push(text);
  }
  return { heading, frontTitle, lines };
}

function joinCodes(codes: string[]): string {
  return codes.length > 1 ? `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}` : codes[0];
}

export function decide(file: File, ex: Extracted, ctx: SortContext): SortDecision {
  const modules = ctx.modules.filter((m) => !m.archived);
  const tokens = nameTokens(file.name);
  const text = `${file.name.replace(/[_-]+/g, ' ')}\n${ex.heading ?? ''}\n${ex.pages.slice(0, 3).join('\n')}`;

  const scored = modules
    .map((m) => ({ m, ...scoreModule(m, tokens, text, ctx.docs) }))
    .filter((s) => s.score > 0.05)
    .sort((a, b) => b.score - a.score);

  // Shares of at least a whole: one weak hint stays a weak percentage instead of reading as "82%".
  const total = Math.max(1, scored.reduce((a, s) => a + s.score, 0)) + 0.1;
  const guesses: ModuleGuess[] = scored.slice(0, 3).map((s) => ({ code: s.m.code, score: Math.round((s.score / total) * 100) / 100 }));

  const best = scored[0];
  const second = scored[1]?.score ?? 0;
  const confident = !!best && best.score >= AUTO_THRESHOLD && best.score - second >= AUTO_MARGIN;

  const { date, why: dateWhy, source: dateSource, week: dateWeek, found: dateFound } = decideDate(file.name, ex, file, ctx);

  // Settings > "Title comes from" decides for every file, placed or not; Sort Review shows the file name beside it.
  // Markdown is read again here, so a code fence, front matter or a table row never becomes the title.
  const md = ex.kind === 'MD' ? markdownProse(ex.pages) : null;
  const mdHeading = md ? sensibleTitle(md.heading) : null;
  const mdFront = md && !mdHeading ? sensibleTitle(md.frontTitle) : null;
  const rawHeading = md ? (mdHeading ?? mdFront ?? sensibleTitle(md.lines[0])) : ex.heading;
  const headingIn: Found = md ? { in: mdHeading ? 'heading' : mdFront ? 'frontMatter' : 'firstLine' } : (ex.headingIn ?? { in: 'heading' });
  const heading = ctx.settings.titleFrom === 'heading' && rawHeading ? sensibleTitle(cleanHeading(rawHeading, modules)) : null;
  const title = heading ?? titleFromFileName(file.name, modules);
  const titleFound: Found = heading ? headingIn : { in: 'fileName' };

  const page1 = ex.pages.find((p) => p.trim()) ?? '';
  const rawLines = page1.split('\n').map((l) => l.trim());
  // Markdown: the first line of prose, else the first line of code (never a fence marker).
  const firstLine = md
    ? (markdownProse([page1]).lines.find((l) => l.length > 3) ?? rawLines.find((l) => l.length > 3 && !/^(`{3,}|~{3,}|---)/.test(l)))
    : rawLines.find((l) => l.length > 3);
  const firstText = firstLine?.slice(0, 120) ?? '';

  let reason: string;
  if (best && confident) {
    const bits: string[] = [];
    const code = best.m.code;
    // Scoring also reads the file name; the explanation only claims what the file's own text says.
    const inText = scoreModule(best.m, [], `${ex.heading ?? ''}\n${ex.pages.slice(0, 3).join('\n')}`, []).signals;
    if (best.signals.codeInName) bits.push(tokens[0]?.toUpperCase().startsWith(code) ? `the file name starts with ${code}` : `the file name contains ${code}`);
    if (inText.codeInText) bits.push(`the first page mentions ${code}`);
    else if (inText.nameInText) bits.push(`the text mentions ${best.m.name}`);
    if (!best.signals.codeInName && inText.keywords.length) bits.push(`the text talks about ${inText.keywords.slice(0, 2).join(' and ')}`);
    const sentence = `${bits.join(' and ') || `it looks like ${best.m.name}`}, so it went to ${code} (${dateWhy}).`;
    reason = sentence[0].toUpperCase() + sentence.slice(1);
  } else if (best) {
    const named = scored.filter((s) => s.signals.codeInName);
    if (named.length > 1) {
      reason = `The file name mentions ${joinCodes(named.map((s) => s.m.code))}. Which one is it?`;
    } else if (named.length === 1) {
      const other = scored.find((s) => s !== named[0]);
      reason = other
        ? `The file name says ${named[0].m.code}, but the text also fits ${other.m.name}, so I'd rather you check.`
        : `The file name says ${named[0].m.code}, but I'd rather you check.`;
    } else {
      reason = `No module code in the file name. The text hints at ${best.m.name}, but I'd rather you check.`;
    }
  } else {
    reason = 'No module code in the file name and nothing I recognised inside.';
  }

  return {
    module: confident ? best!.m.code : null,
    guesses,
    date,
    dateSource,
    ...(dateWeek ? { dateWeek } : {}),
    ...(dateFound ? { dateFound } : {}),
    title,
    titleFound,
    reason,
    firstText,
  };
}

export function kindLabel(kind: FileKind): string {
  return { PDF: 'PDF', MD: 'Markdown', DOCX: 'Word document', PPTX: 'Slides' }[kind];
}
