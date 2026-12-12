# Owlganize

**Your semester, sorted.** Drop slides, notes and readings on the owl; it files each one by **module › date › title**, and everything stays in your browser.

**Try it: https://vvkycodevv.github.io/project-organize/**

![Dropping five course files on the owl: it eats them, files four into their modules and leaves the scan for Sort Review](docs/media/drop.gif)

Owlganize is a working React prototype of the study organiser designed in the Figma file **Nameless – APP** (page *Screens*, section *2. Detailed Screens*, and the wired *Prototype* page). It reads PDF, Markdown, Word (DOCX) and PowerPoint (PPTX) files locally, works out where they belong, and lets you read, annotate and search them. There is no backend and nothing is uploaded.

## A quick tour

### Drop anything, anywhere

Once you are set up, drag files onto any screen (or pick them with **Drop documents**). The owl gets hungry, eats them, and files each one: the module from codes and words in the file, the date from a date in the file or a week or lecture token like `W09` or `L09`, the title from the first heading. Files it has seen before are recognised, and a file whose stored copy went missing is brought back by dropping it again.

### Check only what it wasn't sure about

Files the owl is confident about are filed straight away and wait in **Sort Review** as suggestions to confirm; files it can't place wait there with its best guesses. Under each title and date a short line says where it came from ("Taken from page 1. You can rename it.", "Week 9, from W09 in the file name", "Day you dropped it"). **Put in MATH** files a row in the owl's guess (if no date was found, it asks for one first), **New module…** in the module choice creates a module and files the row in it, **Remove** takes a file out of the library (with Undo in the toast), and **Confirm all** files every row that has a module and a date, then points at what the rest still need. The Dashboard's **Add module** card opens the same New module dialog.

![Sort Review: putting a scanned exercise sheet in MATH, adding its date, then confirming the rest](docs/media/review.gif)

<details>
<summary>Sort Review right after a drop (still image)</summary>

![Sort Review with three suggested files and one scan that needs a module](docs/media/sort-review.png)

</details>

### See the whole semester

The **Dashboard** shows your modules, what was added recently and what you dropped this week. The **Timeline** lays every filed document out on the week it belongs to (files dated outside the semester are listed below it); hover a file to see it, pick a week to list its files. The two slide into each other.

![Switching from the Dashboard to the Timeline, hovering a file and picking week 9](docs/media/views.gif)

| Dashboard | Timeline |
| --- | --- |
| ![Dashboard with five modules, recently added files and this week](docs/media/dashboard.png) | ![Timeline with files stacked on their semester weeks](docs/media/timeline.png) |

Each module has its own page with its files grouped by date, a search within the module, file types and files per week.

![Module page for ITPRB](docs/media/module.png)

### Read and take notes

The viewer shows real PDF pages (with selectable text), and the text of Markdown, Word and PowerPoint files. Notes belong to a page, can link a passage (select text on the page and choose **Add note to selection**, or type it), are saved with the document and can be exported as Markdown. A note's **Page 3** button goes to that page and briefly highlights its passage. At the top, **Back to …** names the screen you came from, and the path (module › title) links to the module. **Download** gives you the original file with its original name.

![A PDF open in the viewer with two notes in the notes panel](docs/media/viewer-notes.png)

### Find anything

Search looks through titles, module names, file names, notes and the text inside every file, and shows where each match is. Filter by module, file type and date; the filters live in the address, so Back and Forward keep them.

![Search for 'risk analysis' with four results and the matches in the preview](docs/media/search.png)

### Make it yours

Settings covers the semester (university, name, start date, number of weeks), your modules (rename, recolour, archive), how files are sorted, the owl, and where files are kept. Appearance follows your system, or stays light or dark.

| Settings | Light theme |
| --- | --- |
| ![Settings: semester, modules, storage, appearance, sorting and owl](docs/media/settings.png) | ![The dashboard in the light theme](docs/media/dashboard-light.png) |

On a phone the same screens stack into one column; the timeline scrolls sideways.

![Dashboard, Timeline and Sort Review at phone width](docs/media/phones.png)

## Signing in

The app opens on **Sign in / Create account** (`#/`, Figma 2.0 / 2.0b). For now nothing is validated and no password is kept: any input works.

| Sign in | Onboarding |
| --- | --- |
| ![Sign-in screen with the owl and the file types it reads](docs/media/signin.png) | ![Onboarding step 2: three modules typed in](docs/media/setup.png) |

Every sign-in starts the real first run: a **new, empty library**, then onboarding (2.2 semester, 2.3 modules: no modules are written in for you; only the weeks start at 14), then the empty dashboard (2.4). Sign in and Create account only differ in where the name comes from (the email, or the Name field). Onboarding asks for the university, semester name (the term you're in, e.g. Autumn 2026), start date and the number of weeks in the semester (1–30), which it can also work out from the last day of lectures; everything typed is kept in that tab if you go back, reload or leave and come back, and all of it can be changed later in Settings.

A sign-in lasts until the browser is closed: reloads and other tabs of the site share it (a session cookie), and tabs stay in step with each other. The next visit after closing the browser starts at the sign-in screen again. (Browsers set to restore the last session can keep the cookie, and with it the sign-in.)

**Each sign-in replaces the library in this browser, even for the same person:** documents, notes, stored files and the folder connection are cleared and a new, empty library starts. Signing out does not delete the library; it stays in the browser until the next sign-in or demo link. To keep something, use the viewer's Download or export its notes as Markdown first. Avatar › Sign out (also offered during onboarding) returns every open tab to the sign-in screen. A new sign-in, a sign-out or a demo link clears the previous session's leftovers (unsaved notes, the drop list, messages) in every open tab.

## For user tests and the presentation

Facilitator deep links sign in the demo student and open a known state: `returning` (the sample library of 64 documents), `empty` (the five modules, no files) or `fresh` (onboarding). Each one replaces the library in this browser. Paste into the address bar after the site URL:

- `#/demo/returning?to=/timeline`
- `#/demo/returning?to=/review`
- `#/demo/returning?to=/search?q=risk%20analysis`
- `#/demo/empty?to=/dashboard`
- `#/demo/fresh` (onboarding)

Deep-link scenarios fix "today" to **Tue 10/11/2026** (week 9 of 14) so screens match Figma. A normal sign-in uses the real date.

**Sample files** to drag in from the desktop are in `public/samples/` (online: `https://vvkycodevv.github.io/project-organize/samples/<file name>`):
`ITPRB_W09_screens_v2.pdf`, `PRG1_L09_Classes (1).pptx`, `ex8_matrices.docx`, `Week9_team_notes.md`, `scan_0045.pdf`.
In a demo library (or one with the module codes ITPRB, PRG and MATH), four are filed automatically and wait in Sort Review as suggestions; the scan waits as unsorted with "Could be MATH" and also needs a date. Rebuild them with `scripts/build-samples.sh` (needs LibreOffice).

## How sorting works (all local)

1. `src/lib/extract.ts` reads the file: pdf.js for PDFs, a small ZIP reader for DOCX/PPTX, plain text for Markdown.
2. `src/lib/sorter.ts` scores each module: module code in the file name (`ITPRB_…`, `PRG1_…`), code or module name in the text, topic keywords (built-in lists for maths, programming, accounting, communication and project work, picked by the module's name), and words from the titles already filed in the module. Clear winners are filed; unclear files wait in Sort Review with suggestions. With Settings › Files I can't place › Unsorted folder they are labelled "In Unsorted" and, when a library folder is connected, written to `<Library>/Unsorted/…`; they can still be filed from Sort Review.
3. Date: a date written in the file name, heading or start of page 1 comes first; otherwise a semester-week or lecture token in the name or heading (`W09`, `L09`, `week 9`) maps to that week and follows it if the start date changes; a calendar week inside the semester (`KW45`) maps to its fixed dates; otherwise the drop date. Settings › Date comes from › File date uses each file's last-modified date instead of all of these.
4. Title: the first heading (for a PDF, the first line of page 1); Settings › Title comes from can switch to a cleaned file name.

Changing Date comes from or Title comes from affects new drops; documents already filed keep their date and title until you change them.

## Where files are kept

The document list, notes and settings are stored in localStorage (`nameless:v1`); the files, their extracted text and the folder connection in IndexedDB (`nameless-library`; the app asks the browser to keep that storage persistent); the onboarding draft in sessionStorage. In desktop Chrome or Edge, Settings › Storage can also connect a real folder; filed documents are then written to `<Library>/<MODULE>/<yyyy-mm-dd>/<Title>.<ext>`, with exported notes next to them as `.notes.md`. The folder mirrors the app: two documents with the same title get `Title (2).ext`; renaming, moving or deleting a document moves or removes its file; changes made while access is paused are applied once it is allowed again; and connecting a folder copies the documents already filed. After a browser restart, Settings offers one click to allow access to the folder again.

A web page cannot open a file in a desktop app, so the viewer offers **Download** (the original file, with its original name) instead.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (works under any path on a static host;
                   # browsers block it when index.html is opened straight from disk)
npm run preview    # serve the build
npm run lint       # oxlint
```

The product name lives in one place: `APP_NAME` in `src/config.ts` (and the `<title>` in `index.html`).

## Owl animation

The Mascot component set uses Smart Animate between 28 variants. Figma's MCP motion export does not cover variant transitions, so the owl is rebuilt as one layered SVG (`src/assets/owl/owl.svg`, every layer exported from the variant where it is visible) plus a pose table (`owl-poses.json`: per-layer offset, rotation, scale and opacity for each variant). `src/components/Owl/Owl.tsx` replays the prototype's chains with their timings (Idle breathing + blink, about 5.2 s a cycle, hover wing flap, Hungry bounce, Eating chews, Happy sparkle, Sorted squash/wiggle, Confused) with CSS transitions; resting moods settle after two or three cycles until the owl is hovered or changes mood. It respects `prefers-reduced-motion`.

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

Design tokens (Theme / Latte Dark) are in `src/styles/tokens.css`; shared components in `src/components/`. README images and clips are in `docs/media/` (not part of the built site).

## Known limits

- Figma only defines the dark theme; the Light option in Settings uses a derived "Latte Light" palette.
- Demo documents have no real file behind them, so their pages show the Figma placeholder page. Dropped files show real content (PDF pages, or extracted text for MD/DOCX/PPTX).
- Folder sync needs the File System Access API: desktop Chrome or Edge (other desktop Chromium browsers may work; Brave turns it off by default). Elsewhere files stay in browser storage.
- Desktop-first: designed at 1920×1080. Phone widths work (one column, page buttons in the viewer, a sideways-scrolling timeline) but are not designed in Figma.
- Whenever page content sits under the corner (usually on windows shorter than 1080 px), the corner owl shrinks and drops its bubble. At 1280×800 it can still cover the corner of a card or button until you scroll.
- After deleting a document, going far enough Back in the browser can reach an older page of it; that shows "Document not found" with a way back to the dashboard.
- Browser history keeps pages the app has since redirected: after signing out, Back through earlier pages shows the sign-in screen again; after a facilitator link, Back can show the same screen once more; after setup, Forward stays enabled but keeps you on the dashboard. A web page cannot remove those entries.

## Deploy

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).
The build uses relative paths and a hash router, so it works under the `/project-organize/` sub-path without extra config.
