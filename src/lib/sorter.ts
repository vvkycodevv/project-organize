/**
 * Decides Module > Date > Title for a dropped file, locally.
 * Signals: module code in the file name, code or module name in the text,
 * topic keywords, and words from documents already filed in each module.
 */
import type { Doc, FileKind, Module, ModuleGuess, Settings } from '../state/types';
import { fmtDate, parseDisplayDate, semesterWeek, toISO, weekStart } from './dates';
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
  title: string;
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

const WEEK_RE = /(?:^|[^a-z])(?:w|wk|week|sw|kw)[ _-]?0?(\d{1,2})(?!\d)/i;
const LECTURE_RE = /(?:^|[^a-z])(?:l|lec|lecture|vl)[ _-]?0?(\d{1,2})(?!\d)/i;

function findExplicitDate(s: string): string | null {
  const iso = s.match(/(20\d{2})[-_.](\d{2})[-_.](\d{2})/);
  if (iso) return toISO(new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const ch = s.match(/(\d{1,2})[./](\d{1,2})[./](20\d{2})/);
  if (ch) return parseDisplayDate(`${ch[1]}/${ch[2]}/${ch[3]}`);
  return null;
}

function decideDate(fileName: string, ex: Extracted, file: File, ctx: SortContext): { date: string; why: string } {
  const { settings, today } = ctx;
  if (settings.dateFrom === 'file') {
    return { date: toISO(new Date(file.lastModified || Date.now())), why: 'using the file date' };
  }
  const head = `${fileName} ${ex.heading ?? ''}`;
  const explicit = findExplicitDate(head) ?? findExplicitDate(ex.pages[0]?.slice(0, 400) ?? '');
  if (explicit) return { date: explicit, why: `dated ${fmtDate(explicit)}` };

  const wk = head.match(WEEK_RE) ?? head.match(LECTURE_RE);
  if (wk && settings.semesterStart) {
    const n = Number(wk[1]);
    if (n >= 1 && n <= settings.semesterWeeks + 2) {
      const date = semesterWeek(today, settings.semesterStart) === n ? today : weekStart(n, settings.semesterStart);
      return { date, why: `it's from week ${n}` };
    }
  }
  return { date: today, why: `dropped on ${fmtDate(today)}` };
}

function titleFromFileName(fileName: string, modules: Module[]): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const codes = modules.map((m) => m.code.toUpperCase());
  const parts: string[] = [];
  for (const raw of base.replace(/\(\d+\)/g, ' ').split(/[_\s-]+/)) {
    if (!raw) continue;
    if (codes.some((c) => new RegExp(`^${escape(c)}\\d{0,2}$`, 'i').test(raw))) continue;
    if (/^v\d+$/i.test(raw) || /^(final|copy|kopie)$/i.test(raw)) continue;
    let m = raw.match(/^(?:w|wk|week|sw|kw)0?(\d{1,2})$/i);
    if (m) { parts.push(`Week ${Number(m[1])}`); continue; }
    m = raw.match(/^(?:l|lec|vl)0?(\d{1,2})$/i);
    if (m) { parts.push(`Lecture ${Number(m[1])}`); continue; }
    m = raw.match(/^(?:ex|ue)0?(\d{1,2})$/i);
    if (m) { parts.push(`Exercise Sheet ${Number(m[1])}`); continue; }
    parts.push(raw.replace(/([a-z])([A-Z])/g, '$1 $2'));
  }
  const words = parts.join(' ').split(' ').filter(Boolean);
  if (!words.length || !words.some((w) => /[a-zA-Z]{3}/.test(w))) return base;
  return words.map((w) => (/^[a-z]/.test(w) && w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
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

export function decide(file: File, ex: Extracted, ctx: SortContext): SortDecision {
  const modules = ctx.modules.filter((m) => !m.archived);
  const tokens = nameTokens(file.name);
  const text = `${file.name.replace(/[_-]+/g, ' ')}\n${ex.heading ?? ''}\n${ex.pages.slice(0, 3).join('\n')}`;

  const scored = modules
    .map((m) => ({ m, ...scoreModule(m, tokens, text, ctx.docs) }))
    .filter((s) => s.score > 0.05)
    .sort((a, b) => b.score - a.score);

  const total = scored.reduce((a, s) => a + s.score, 0) + 0.1;
  const guesses: ModuleGuess[] = scored.slice(0, 3).map((s) => ({ code: s.m.code, score: Math.round((s.score / total) * 100) / 100 }));

  const best = scored[0];
  const second = scored[1]?.score ?? 0;
  const confident = !!best && best.score >= AUTO_THRESHOLD && best.score - second >= AUTO_MARGIN;

  const { date, why: dateWhy } = decideDate(file.name, ex, file, ctx);

  const best0 = scored[0];
  const sure = !!best0 && best0.score >= AUTO_THRESHOLD && best0.score - (scored[1]?.score ?? 0) >= AUTO_MARGIN;
  const heading = ctx.settings.titleFrom === 'heading' && ex.heading ? cleanHeading(ex.heading, modules) : null;
  // Unplaced files keep their file name (Figma 2.7: "scan_0045") so two drops never look like duplicates.
  const title = sure ? (heading ?? titleFromFileName(file.name, modules)) : file.name.replace(/\.[^.]+$/, '');

  const firstText = (ex.pages.find((p) => p.trim()) ?? '').split('\n').find((l) => l.trim().length > 3)?.trim().slice(0, 120) ?? '';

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
    reason = `No module code in the file name. The text hints at ${best.m.name}, but I'd rather you check.`;
  } else {
    reason = 'No module code in the file name and nothing I recognised inside';
  }

  return { module: confident ? best!.m.code : null, guesses, date, title, reason, firstText };
}

export function kindLabel(kind: FileKind, ex?: Extracted): string {
  if (kind === 'PDF' && ex && !ex.pages.some((p) => p.trim())) return 'Scanned PDF';
  return { PDF: 'PDF', MD: 'Markdown', DOCX: 'Word document', PPTX: 'Slides' }[kind];
}
