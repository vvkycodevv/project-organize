/** Module helpers shared by Setup and Settings. */
import { MODULE_PALETTE } from '../config';

const STOP_WORDS = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'und', 'der', 'die', 'das']);

/** Codes are upper-case letters and digits, as in file names like ITPRB_W08_slides.pdf. */
export function cleanCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

/** Suggest a code from the module name: initials of the words, or the first letters of a single word. */
export function suggestCode(name: string, taken: Iterable<string> = []): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const main = words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  const use = main.length ? main : words;
  if (!use.length) return '';
  const base = cleanCode(use.length === 1 ? use[0].slice(0, 4) : use.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').slice(0, 6));
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 100; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
  return base;
}

/** First palette colour nobody uses yet. */
export function nextModuleColor(used: string[]): string {
  const lower = new Set(used.map((c) => c.toLowerCase()));
  return MODULE_PALETTE.find((c) => !lower.has(c)) ?? MODULE_PALETTE[used.length % MODULE_PALETTE.length];
}

/** Clicking a colour dot steps through the palette. */
export function cycleColor(color: string): string {
  const i = MODULE_PALETTE.indexOf(color.toLowerCase());
  return MODULE_PALETTE[(i + 1) % MODULE_PALETTE.length];
}
