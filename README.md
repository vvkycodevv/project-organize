# Owlganize – study organiser

**Try it: https://vvkycodevv.github.io/project-organize/**

Working React app built from the Figma file **Nameless – APP** (page *Screens*, section *2. Detailed Screens*, and the wired *Prototype* page).
Students drop course files (PDF, MD, DOCX, PPTX); the owl eats them and files each one by **Module › Date › Title**.
Everything runs locally in the browser: no backend, no uploads. Accounts are local too (see below).

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (works under any path on a static host;
                   # browsers block it when index.html is opened straight from disk)
npm run preview    # serve the build
```

The product name lives in one place: `APP_NAME` in `src/config.ts` (and the `<title>` in `index.html`).

## Signing in

The app opens on **Sign in / Create account** (`#/`, Figma 2.0 / 2.0b). For now nothing is validated and no password is kept: any input works.

Every sign-in starts the real first run: a **new, empty library**, then onboarding with blank fields (2.2 semester, 2.3 modules: nothing is written in for you), then the empty dashboard (2.4). Sign in and Create account only differ in where the name comes from (the email, or the Name field).

A sign-in lasts until the browser is closed: reloads and other tabs of the site share it (a session cookie), and tabs stay in step with each other. The next visit after closing the browser starts at the sign-in screen again, and signing in replaces the previous tester's library. Avatar › Sign out (also offered during onboarding) returns every open tab to the sign-in screen.

Onboarding asks for the university, semester name, start date and the number of weeks in the semester (1–30); all of it can be changed later in Settings.

## For user tests and the presentation

Facilitator deep links skip onboarding and start a task from a known state with the sample library (they also sign in the demo student). Paste into the address bar after the site URL:

- `#/demo/returning?to=/timeline`
- `#/demo/returning?to=/review`
- `#/demo/returning?to=/search?q=risk%20analysis`
- `#/demo/empty?to=/dashboard`
- `#/demo/fresh` (onboarding)

Deep-link scenarios fix "today" to **Tue 10/11/2026** (week 9 of 14) so screens match Figma. A normal sign-in uses the real date.

**Sample files** to drag in from the desktop are in `public/samples/` (online: `https://vvkycodevv.github.io/project-organize/samples/<file name>`):
`ITPRB_W09_screens_v2.pdf`, `PRG1_L09_Classes (1).pptx`, `ex8_matrices.docx`, `Week9_team_notes.md`, `scan_0045.pdf`.
Four get sorted automatically; the scan lands in Sort Review with "Could be MATH". Rebuild them with `scripts/build-samples.sh` (needs LibreOffice).

## How sorting works (all local)

1. `src/lib/extract.ts` reads the file: pdf.js for PDFs, a small ZIP reader for DOCX/PPTX, plain text for Markdown.
2. `src/lib/sorter.ts` scores each module: module code in the file name (`ITPRB_…`, `PRG1_…`), code or module name in the text, topic keywords, and words from documents already in the module. Clear winners are filed; unclear files wait in Sort Review with suggestions.
3. Date: week or lecture tokens (`W09`, `L09`) map to the semester week, explicit dates are used as-is, otherwise the drop date (Settings → "Date comes from" can switch to the file date).
4. Title: the first heading (Settings → "Title comes from" can switch to a cleaned file name).

Files and extracted text are stored in IndexedDB (the app asks the browser to keep that storage persistent). In Chromium browsers, Settings → Storage can connect a real folder; filed documents are then also written to `<Library>/<MODULE>/<yyyy-mm-dd>/<Title>.<ext>`, with exported notes next to them as `.notes.md`. The folder mirrors the app: two documents with the same title get `Title (2).ext`, and renaming, moving or deleting a document moves or removes its file. After a browser restart, Settings offers one click to allow access to the folder again.

A web page cannot open a file in a desktop app, so the viewer offers **Download** (the original file, with its original name) instead.

## Owl animation

The Mascot component set uses Smart Animate between 28 variants. Figma's MCP motion export does not cover variant transitions, so the owl is rebuilt as one layered SVG (`src/assets/owl/owl.svg`, every layer exported from the variant where it is visible) plus a pose table (`owl-poses.json`: per-layer offset, rotation, scale and opacity for each variant). `src/components/Owl/Owl.tsx` replays the prototype's exact chains (Idle breathing + blink every ~5.1 s, hover wing flap, Hungry bounce, Eating chews, Happy sparkle, Sorted squash/wiggle, Confused) with CSS transitions. It respects `prefers-reduced-motion`.

## Where things live

| Figma | Route | File |
| --- | --- | --- |
| 2.0 Sign in / 2.0b Create account (replaces 2.1 Welcome) | `#/`, `#/?mode=signup` | `src/screens/Auth.tsx`, `src/state/account.ts` |
| 2.2 / 2.3 Setup | `#/setup`, `#/setup/modules` | `src/screens/Setup.tsx` |
| 2.4 / 2.5 / 2.5c Dashboard | `#/dashboard` | `src/screens/Dashboard.tsx` |
| 2.8 / 2.8e Timeline | `#/timeline` | `src/screens/Timeline.tsx` (slides with Dashboard: `MainViews.tsx`) |
| 2.5a / 2.5b drop animation | overlay on every app screen | `src/app/DropOverlay.tsx`, `src/app/dropFlow.ts` |
| 2.6 / 2.6e Drop documents | `#/drop` | `src/screens/DropPage.tsx` |
| 2.7 / 2.7e Sort Review | `#/review` | `src/screens/SortReview.tsx` |
| 2.9 / 2.9e Module view | `#/modules/:code` | `src/screens/ModuleView.tsx` |
| 2.10 / 2.11 / 2.11e Viewer + notes | `#/doc/:id` (`?panel=notes`) | `src/screens/DocumentViewer.tsx` |
| 2.13 Document details | `#/doc/:id/details` | `src/screens/DocumentDetails.tsx` |
| 2.12 / 2.12e Search | `#/search?q=` | `src/screens/Search.tsx` |
| 2.14 Settings | `#/settings` | `src/screens/Settings.tsx` |

Design tokens (Theme / Latte Dark) are in `src/styles/tokens.css`; shared components in `src/components/`.

## Known limits

- Figma only defines the dark theme; the Light option in Settings uses a derived "Latte Light" palette.
- Demo documents have no real file behind them, so their pages show the Figma placeholder page. Dropped files show real content (PDF pages, or extracted text for MD/DOCX/PPTX).
- Folder sync needs the File System Access API (Chrome, Edge, Arc, Brave). Elsewhere files stay in browser storage.
- Desktop-first: designed at 1920×1080, checked down to laptop widths; no phone layout.
- On windows smaller than 1080 px tall, the corner owl shrinks (no bubble) while page content sits underneath it. At 1280×800 it can still cover the corner of a card or button until you scroll.
- After deleting a document, going far enough Back in the browser can reach an older page of it; that shows "Document not found" with a way back to the dashboard.

## Deploy

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).
The build uses relative paths and a hash router, so it works under the `/project-organize/` sub-path without extra config.
