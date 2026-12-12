/** Module helpers shared by Setup, Settings and the New module dialog (Sort Review, Dashboard). */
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

/** The first of M1, M2, M3… that no other module uses (for names that give no code, like "数学"). */
export function firstFreeCode(taken: Iterable<string>): string {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`M${n}`)) n += 1;
  return `M${n}`;
}

/** The code a new module gets when none is typed: one suggested from its name, else the first free M1, M2… */
export function codeForNew(name: string, taken: string[]): string {
  return suggestCode(name, taken) || firstFreeCode(taken);
}

// ---------- checks, the same wherever a module is typed in ----------

/** A module needs a name. */
export function moduleNameError(name: string): string | undefined {
  return name.trim() ? undefined : 'Add a name for this module.';
}

/** Codes are unique: "MATH is already used by Mathematics. Codes must be unique." No code typed is fine (one is suggested). */
export function moduleCodeError(code: string, others: readonly { code: string; name: string }[]): string | undefined {
  if (!code) return undefined;
  const owner = others.find((m) => m.code === code);
  if (!owner) return undefined;
  const by = owner.name.trim();
  return `${code} is already used${by ? ` by ${by}` : ''}. Codes must be unique.`;
}

/** Names of the palette colours, for screen readers. */
const COLOUR_NAMES: Record<string, string> = {
  '#e8c9a0': 'Sand',
  '#9fb89a': 'Green',
  '#e8a86a': 'Orange',
  '#8fb3d9': 'Blue',
  '#d49ab0': 'Pink',
  '#c7b3e6': 'Lilac',
  '#e6d27a': 'Yellow',
  '#8fd1c4': 'Teal',
};
export function colourName(color: string): string {
  return COLOUR_NAMES[color.toLowerCase()] ?? color;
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
