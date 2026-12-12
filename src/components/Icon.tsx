/*
 * Small line icons drawn in the current text colour, so they follow the theme and the
 * text role of their control. Same 16px grid and 1.5 stroke as the Figma icon set.
 */
const PATHS = {
  plus: 'M4 8h8M8 4v8',
  back: 'M9.5 4 5.5 8l4 4',
  close: 'M4.5 4.5l7 7m0-7-7 7',
  download: 'M8 2.5v7.5M4.75 6.75 8 10l3.25-3.25M3 13h10',
  /* A sheet with a folded corner: a page of the document */
  page: 'M4.25 2.25h4.5l3 3v8.5h-7.5zM8.75 2.25v3h3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
