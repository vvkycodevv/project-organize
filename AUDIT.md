# Technical audit: [App name] prototype

Impeccable `audit` run on 17/11/2026 against the dev build (`npm run dev`) and the production build (`npm run build` + `vite preview`).
This audit only documents issues. Nothing in `src/` was changed.

**How it was checked.** Six auditors each covered one dimension: accessibility (split in two), performance, theming, responsive design and implementation integrity. A separate verifier re-measured every finding and tried to refute it. A final reviewer then covered gaps (two tabs, folder sync, unknown routes, odd files), and its findings were verified the same way.
Evidence comes from:

- headless Chromium (Playwright) at 1920×1080 down to 320 CSS px, in both themes
- axe-core 4.10 (WCAG 2.2 A/AA tags)
- the Impeccable detector, in static and URL mode
- CDP performance metrics, CPU throttling, forced-colours and reduced-motion emulation, and synthesized touch
- reading the code at the cited lines

Not tested: real screen readers (NVDA, JAWS, VoiceOver), real Windows Contrast themes, Firefox and Safari, and a real user-picked library folder (an OPFS stand-in was used instead).

The auditors returned 72 findings. None was refuted. The verifiers re-rated 7 severities (5 down, 2 up) and corrected several line references. Issues reported by more than one auditor are merged below, which leaves **62 distinct issues**.

> **Polish pass, 24/11/2026: motion and visual finish only.** Scores below are from the original audit.
> - **Motion:** firm ease-out for the UI and a shorter exit curve. The toast no longer bounces and now fades out. No page fade on first load. Resting owl moods settle after a few breaths, with no `will-change` on the owl layers.
> - **Fixed:** A7, PF3 (`will-change` only), PF5, PF9 (module bars), I7, I12.
> - **Partly fixed:** A2 (Setup placeholder, "+N" tiles and filter menu fixed; error text still open) and A5 (state lines now use `--color-primary-border`).
> - **Other:** the Timeline "Today" pill no longer overlaps this week's tiles.
>
> **Sign-in screen, 30/11/2026.** The prototype start page and 2.1 Welcome are replaced by Sign in / Create account (`src/screens/Auth.tsx`).
> - **D2 changed by design:** `#/` no longer offers demo buttons that load a library on one click. Every sign-in, with Sign in or Create account, starts a new, empty library and onboarding, and the screen says so ("Each sign-in starts with an empty library."). This is the real first run for each tester in a user test (see README, Signing in). After Sign out the library stays in the browser until the next sign-in or demo link replaces it.
> - **I1 partly fixed:** "Open an existing library" and "Reset demo" are gone. Setup starts with blank fields and three empty module rows; nothing is written in for the student. The sample library is only loaded by the facilitator demo links (`#/demo/...`).
> - Line references to `Launcher.tsx` and `Welcome.tsx` below point at files that no longer exist.

## Audit health score

| # | Dimension | Score | Key finding |
|---|---|---|---|
| 1 | Accessibility | 3 | Focus ring and selected states vanish in forced-colours mode; several text and state colours fall under AA on tinted surfaces |
| 2 | Performance | 2 | Every PDF opened starts a pdf.js worker that is never destroyed (about 15–22 MB each) |
| 3 | Responsive design | 3 | At 250–400% zoom the centred view switch covers Search, then Settings |
| 4 | Theming | 3 | Light theme parity depends on about 63 per-selector patches; module colours fade in light |
| 5 | Implementation integrity | 1 | The design system is coherent, but a second tab, the start page and folder sync can each silently lose a student's library |
| | **Total** | **12/20** | **Acceptable: significant work needed** |

Rating bands: 18–20 excellent, 14–17 good, 10–13 acceptable, 6–9 poor, 0–5 critical.

## Implementation integrity verdict

**Pass: the implementation expresses a coherent, product-specific system.**

- **The owl is a real state machine.** It changes mood with app state: idle, hungry, eating, confused, sorted and happy (DropOverlay, CornerOwl, empty states). Only its speech bubbles use Fredoka.
- **Product colours are tokens.** Module colours are tokens and carry through chips, tiles, bars and module ink.
- **The data model holds.** Module › Date › Title shapes the sorter, Timeline, Details and the folder layout.
- **Dates and code are consistent.** One date formatter (37 call sites) means no stray date format anywhere. tsc and oxlint report 0 errors, and no dependency is unused.
- **The detector found little.** On the code, only one real rule fired: a `transition: width` (a second one hides in a multi-line transition list). Its other hits were checked in context and are false positives. For example, "1.2:1 #1e1a16 on #2e2822" is bubble and tab text that sits on an absolutely positioned paper sibling the detector cannot see.

The verified integrity problems are about **truthfulness, not template drift**:

- Demo shortcuts behave like real features (see I1).
- Some labels and numbers contradict each other (I2–I4).
- The light theme is held together by a hand-maintained patch layer (T3).

The integrity **score** is 1, even though the system verdict passes. The app makes promises about data that the code does not keep:

- A second tab overwrites the library (D1).
- The app's own front door is one click away from replacing it (D2).
- The "normal folder" mirror overwrites and drifts (D3).
- A full disk is reported as a successful save (D4).

These are repeated failures of one kind. They matter little in a facilitated demo, but they matter as soon as testers drop their own files.

## Executive summary

- **Audit health score: 12/20 (acceptable).**
  - Accessibility 3
  - Performance 2
  - Responsive design 3
  - Theming 3
  - Implementation integrity 1
- **62 issues: P0 0 · P1 8 · P2 27 · P3 27.**
- **For the user tests and the presentation:** nothing blocks the demo scenarios. Every route works, nothing overflows at 1920×1080 or laptop sizes, and default-state contrast and keyboard support are strong.
- **The P1s:** most of them matter once people use the app with their own files, or with zoom, Windows Contrast themes or speech input.

**Top issues**
1. **Silent data loss (D1–D3).** A stale second tab overwrites the library. `#/` always shows the prototype start page, where "Returning user" replaces a real library without asking. Folder sync overwrites same-titled files and never moves or deletes anything.
2. **pdf.js worker leak (PF1).** Each PDF opened leaves a worker and about 15–22 MB behind. 20 PDFs added about 525 MB.
3. **Forced colours (A1).** The focus ring, selected states and the Settings icon vanish in Windows Contrast themes.
4. **Contrast on tinted surfaces (A2).**
   - The suggested module code in Setup is 2.94:1.
   - Validation errors are 3.97–4.32:1.
   - The Timeline "+N" tiles are 4.16:1.
   - The selected filter option is 3.41:1.
5. **Zoom and speech input (R1, A3).** At 250–400% zoom the view switch covers Search and Settings. Timeline names don't contain their visible labels.

**Next steps**

- Fix the data-safety trio first: `/impeccable harden`.
- Then the one-line forced-colours block and the pdf.js worker reuse.
- Then a single colour pass that adds the missing state tokens. That one pass clears A2, A4, A5, A6 and most of T3.

---

## Detailed findings

Severity:

- **P0** blocks a task.
- **P1** is significant difficulty, plausible data loss, or a WCAG 2.2 AA failure.
- **P2** is an annoyance with a workaround.
- **P3** is polish.

Where two auditors found the same issue, it is merged into one finding.

### P1: fix before the next user-test round

**[P1] A1 · Focus ring, selected states and the Settings icon disappear in forced-colours mode**
- **Location:** `src/styles/base.css:71-77` (`:focus { outline: none }`, `:focus-visible { outline: none; box-shadow: var(--focus-ring) }`), `src/styles/tokens.css:64`, `src/styles/theme-light.css:63`, `src/components/ViewToggle.css:26-29,40-43`, `src/components/TopBar.css:53-62`, `src/components/TopBar.tsx:77` (`settings.svg` strokes hard-coded `#EFE6D8`). There is no `@media (forced-colors)` anywhere in `src/`.
- **Category:** Accessibility, Theming
- **Evidence:** With forced colours emulated, 13 of 14 tab stops on the dashboard changed 0 pixels when focused. Focused elements compute `outline: none` and `box-shadow: none`. The active and inactive view tabs, and the selected and unselected segmented options, look identical. Today's tile loses its cue and the module dots vanish. Under a light Contrast theme the Settings gear drops to 1.24:1.
- **Impact:** Keyboard users on a Windows Contrast theme cannot see focus on any screen. They also cannot tell the current view or the selected option, and they can barely find Settings.
- **Standard:** WCAG 2.4.7 Focus Visible, 1.4.11 Non-text Contrast (in a user-chosen forced-colours mode; F78 / C40)
- **Fix:**
  - Add `outline: 2px solid transparent; outline-offset: 2px` next to the box-shadow ring. Forced-colours mode paints transparent outlines.
  - Add an `@media (forced-colors: active)` block that outlines `[aria-current=page]`, `[aria-checked=true]`, `[aria-pressed=true]` and `.dash__day--today` with `Highlight`. Set `forced-color-adjust: none` on module dots.
  - Draw the top-bar icons as inline SVG with `stroke="currentColor"`.
- **Command:** `/impeccable harden`

**[P1] A2 · Error, muted, placeholder and state text falls under 4.5:1 on tinted, raised and hover surfaces**
- **Location:**
  - Setup suggested code: `src/screens/Setup.css:191-193` (`.setup__code::placeholder { opacity: 0.6 }`), `Setup.tsx:429`.
  - Errors: `src/screens/SortReview.css:120-123` (tints `:77-87`) and `src/screens/Settings.css:177-185`.
  - "+N more" tile: `src/screens/Timeline.css:164-178`.
  - Module filter: `src/components/ModuleFilter.css:42-46, 100-113, 125-138`.
  - Hover fills: `Dashboard.css:39-42`, `DocumentCard.css:17-21`, `Button.css:64-67`.
  - Tokens: `tokens.css:14` (`--color-text-muted #ab9e8c`, from Figma), `tokens.css:33` (`--danger`), `theme-light.css:53`.
- **Category:** Accessibility
- **Evidence:**

  | Where | Text | Pair | Ratio |
  |---|---|---|---|
  | Setup step 2, dark | suggested module code (the only place the code that will be saved is shown) | muted at 60% opacity | 2.94:1 |
  | Sort Review, dark | "Use DD/MM/YYYY" | `#e08a7a` on `#483f34` | 3.97:1 |
  | Sort Review, light | "Use DD/MM/YYYY" | `#b4473a` on `#ecdecc` | 4.07:1 |
  | Settings module editor, dark | error | | 4.10:1 |
  | Settings module editor, light | error | | 4.32:1 |
  | Timeline, dark (8 tiles, the detector's 8×4.1:1 hits) | "+N more", 11px bold | `#ab9e8c` on `#433c33` | 4.14–4.16:1 |
  | Timeline, light, when focused | "+N more" | | under 4.5:1 |
  | Module filter, dark | selected option name and count ("All modules 62" is selected by default) | | 3.41:1 |
  | Module filter, dark | hovered option | | 4.02:1 |
  | Hover states, dark | card meta, "Delete document" | | 4.22–4.46:1 |

  Default-state text passes everywhere: axe found 0 colour-contrast violations on 18 route × theme runs. Light muted text is 5.06:1 or better. axe cannot see `::placeholder` text, so the Setup case was measured separately.
- **Impact:**
  - Low-vision users can't read the module code they are about to save.
  - They may also miss the validation messages that block saving a file or a module.
  - In dark, the Timeline overflow counts and the open filter menu are below AA.
- **Standard:** WCAG 1.4.3 Contrast (Minimum)
- **Fix:**
  - Remove the 0.6 opacity on `.setup__code::placeholder`. The base placeholder passes at 5.55:1. Better still, show the suggestion as helper text ("Code: DS · type to change").
  - Add a "text on raised surface" pair: dark muted about `#c9bca9`, dark error about `#f4a898`, light `--danger` about `#9e3a2e`.
  - Use `--color-text` for the selected filter option and for the "+N" label, and give `.tl__tile--more:focus-visible` its own style.
  - The muted token is from Figma: 4.74:1 on surface, 4.06:1 on surface-2. So the fix is to choose a different token for raised surfaces, not to change Figma's.
- **Command:** `/impeccable colorize`

**[P1] A3 · Timeline week buttons and tiles have accessible names that leave out their visible text**
- **Location:** `src/screens/Timeline.tsx:321-323` (week buttons), `243` and `261` (tiles)
- **Category:** Accessibility
- **Evidence:** None of the 14 week buttons or 41 tiles has its visible text ("W3", "PDF") in its accessible name. Tile names drop the file kind altogether, and "+3" is named "3 more".
- **Impact:** Speech-input users (Voice Control, Dragon) who say "click W3" get no match on the main Timeline view.
- **Standard:** WCAG 2.5.3 Label in Name (A)
- **Fix:** Start each name with the visible text, for example `W3, week 3, 9 documents` and `PDF: <title>, <module>, <date>`. Or drop `aria-label` and add the extra words as visually hidden text.
- **Command:** `/impeccable clarify`

**[P1] R1 · At 250–400% zoom the centred view switch covers Search, then Settings**
- **Location:** `src/components/TopBar.css:41-52` (absolute centring of `.view-switch`), `TopBar.css:138-153` (the only breakpoints), `TopBar.tsx:58-79`. Affects every screen inside the app shell.
- **Category:** Responsive, Accessibility
- **Evidence:** From about 550 CSS px wide, the switch sits on top of the search link; from about 400 CSS px it also covers Settings. Measured with bounding-box intersection and screenshots.
- **Impact:** Low-vision users who zoom in cannot see or click Search, and at about 400% they lose Settings too. Only Tab still reaches them.
- **Standard:** WCAG 1.4.10 Reflow (AA)
- **Fix:** Below about 600 px, set `.view-switch { position: static; transform: none; margin-inline: auto }` inside the flex row, or let `.topbar` wrap so the switch gets its own row.
- **Command:** `/impeccable adapt`

**[P1] PF1 · Every PDF opened starts a pdf.js worker that is never destroyed**
- **Location:** `src/lib/pdf.ts:9,16-20`, `src/lib/extract.ts:111-116`, `src/components/DocPreview.tsx:10-21,37-40,87`
- **Category:** Performance
- **Evidence:** In pdf.js 6.5, `PDFWorker.create` reuses a worker only when `GlobalWorkerOptions.workerPort` is set. The app sets only `workerSrc` and never calls `destroy()`. Each extraction and each first view therefore leaves a live worker. Dropping and viewing 20 PDFs left 40 workers and added about 525 MB. Each new worker also re-parses the 1.27 MB worker script.
- **Impact:** A student who drops a semester of PDFs, or browses many, gets a tab whose memory climbs until reload. On an 8 GB laptop that risks swapping or a crashed tab mid-demo.
- **Fix:**
  - Create one worker and reuse it: set `GlobalWorkerOptions.workerPort = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' })` once, or pass a single `PDFWorker` to every `getDocument`.
  - In `extractPdf`, `await doc.destroy()` in a `finally`.
  - Make `pdfCache` a 2–3 entry LRU that destroys what it evicts.
- **Command:** `/impeccable optimize`

**[P1] D1 · A second tab silently overwrites the library**
- **Location:**
  - `src/state/store.ts:48` (state is read once, at load), `:51-57` (`persist` writes the whole in-memory state), `:63-67` (`setState` never merges or checks a revision).
  - `src/screens/DocumentViewer.tsx:33-35`: `markOpened` writes on every document open.
  - `src/components/DocumentCard.tsx:47`: cards are `<Link>`s, so Ctrl-click or middle-click opens a second tab.
  - There is no `storage`, BroadcastChannel or visibility listener anywhere in `src/`.
- **Category:** Implementation integrity
- **Evidence:** Two verifiers reproduced it independently through real user paths. Tab A held 64 docs and added 3 files through the picker, making 67. Tab B, opened earlier by Ctrl-click, then just *opened a document*, and storage dropped back to 64. The 3 blobs stayed in IndexedDB with nothing pointing to them. The loss also goes the other way: a note typed in B was wiped the next time A opened a document. A single-tab control run lost nothing.
- **Impact:** A student who keeps two tabs open loses dropped files and typed notes with no message. Notes are original work and can't be recovered.
- **Fix:**
  - On the `storage` event for `nameless:v1`, adopt the new state and notify subscribers.
  - Also store a revision counter and refuse to write over a newer one.
  - Optionally, don't persist on `markOpened`.
- **Command:** `/impeccable harden`

**[P1] D2 · The app's own front door is one click away from replacing a real library**
- **Location:**
  - `src/App.tsx:34`: `/` renders `<Launcher/>` with no onboarded guard. Welcome and Setup do redirect once onboarded.
  - `src/App.tsx:53`: `*` redirects to `/`.
  - `src/screens/Settings.tsx:39`: "Reset demo" links to `/`.
  - `src/screens/Launcher.tsx:26-36,61-75`: four buttons call `loadScenario` with no confirmation, and `:84-91`: the only safe exit is a 12px footer link.
  - `src/state/demo.ts:230-249`: `clearAll()` followed by a replace.
- **Category:** Implementation integrity
- **Evidence:** All of these land on the start page, even with an onboarded library that holds real files:
  - the bare origin, `#/` and `/index.html`
  - a bookmark of the root
  - any unknown route
  - pressing Back far enough
  - Settings › "Reset demo"

  There, the big mid-page "Returning user" button replaces the library with Lena's demo and deletes every stored file. "Drop files" replaces them with the 5 samples. There is no undo.
- **Impact:** This is the facilitator's start page, so for the user tests it is working as intended. For anyone using their own files, the most natural click on the app's home address wipes their library.
- **Fix:**
  - When the store holds documents with `hasFile`, confirm before any scenario load and say how many files will be deleted.
  - Send `/` to `/dashboard` for an onboarded real library. Keep the launcher reachable at its own route (for example `#/prototype`) and update the README deep links.
  - Or keep demo data in a separate storage namespace.
- **Command:** `/impeccable harden`

**[P1] D3 · Library folder sync overwrites same-titled files and drifts from the app**
- **Location:**
  - `src/lib/library.ts:46-49`: the path is built from Module/Date/Title only.
  - `src/lib/library.ts:51-58`: files are written with `create: true` and overwritten without a check.
  - `src/lib/library.ts:31`: `disconnectLibrary` is never used.
  - `src/screens/DocumentDetails.tsx:87`, `src/state/store.ts:165-174,199-206`, `src/screens/Settings.tsx:367`, `src/screens/doc/NotesPanel.tsx:57-63,282`.
- **Category:** Implementation integrity
- **Evidence:** Two verifiers stood in a real OPFS directory for the folder picker; everything after the picker was the app's own code.
  - **Overwrite:** two different files with the same Module, Date and Title became 2 documents in the app but 1 file in the folder. The later one silently replaced the earlier one.
  - **Edit:** a title edit writes a new file and leaves the old one. A module or date change leaves a copy behind.
  - **Delete:** the file stays in the folder, although the dialog says the document "will be removed".
  - **Code rename:** the folder keeps the old code, despite "Documents move to the new code.", and new drops go to a second folder.
  - **Notes:** the panel says "Saved next to the file", but `.notes.md` is written only on Export.
  - **Disconnect:** there is no way to disconnect the folder.

  The originals survive in IndexedDB, so the loss is in the on-disk mirror. But the app calls that mirror "a normal folder on this computer".
- **Impact:** Students who trust the folder as their real library find duplicates, stale folders, and files replaced by a different document, with no warning.
- **Fix:**
  - Make paths unique: add a suffix or short id when the path belongs to another document, and store each document's path.
  - Move, rename or remove the file on edit, move, code rename and delete.
  - Write notes on save, or change the footer copy.
  - Add a "Disconnect folder" action.
- **Command:** `/impeccable harden`

### P2: fix in the next pass

**[P2] A4 · Text-field, select and filter borders are under 3:1 in both themes**
- **Location:** `src/components/Input.css:6-8`, `ModuleSelect.css:20`, `ModuleFilter.css:11-12`, `ViewToggle.css:6`, `TopBar.css:87-88`, `src/screens/DocumentViewer.css:327`. Tokens: `tokens.css:11-12` (Figma), `theme-light.css:24-25`.
- **Category:** Accessibility
- **Impact:** On low-contrast screens, users can't see where a filled field without a placeholder ends, for example the Setup and Review title fields.
- **Standard:** WCAG 1.4.11 Non-text Contrast
- **Fix:** Add a field-border token of at least 3:1 against bg and surface: dark about `#8a7a66`, light about `#8f7b62`. Apply it to `.input`, `.mselect__face`, `.mfilter__trigger`, `.segmented`, `.topbar__search` and the notes composer. Keep `--color-border` for decorative card outlines.
- **Command:** `/impeccable colorize`

**[P2] A5 · Selected and current states rely on fills or lines under 3:1, mostly in light**
- **Location:** `ViewToggle.css:26-29,40-43`, `Settings.css:217-232`, `TopBar.css:53-63`, `Search.css:44,88-93`, `Dashboard.css:145-152`, `SortReview.css:76-83,272`, `DocumentCard.css:24,32,36`, `Setup.css:186`, `Timeline.css:216`
- **Category:** Accessibility, Theming
- **Evidence:**
  - The light Settings toggles use a 2.47:1 fill as their only cue.
  - 15 declarations draw state lines with `--color-primary` even though the light theme defines `--color-primary-border` (`#a87240`) for exactly this. In light they measure 2.07–2.47:1.
  - The Timeline selected week has no visual cue at all. This matches Figma 2.8.
- **Impact:** In light, the selected search result, today's cell, files needing review and the active segmented option are easy to miss.
- **Standard:** WCAG 1.4.11 Non-text Contrast
- **Fix:** Use `var(--color-primary-border)` for every state line, defined in both theme files. Give selected segmented items a 2px inset border or a check, not only a fill.
- **Command:** `/impeccable colorize`

**[P2] A6 · Module identity is colour-only on the Timeline, and module colours fade in light**
- **Location:** `src/screens/Timeline.tsx:236-262`, `Timeline.css:144-162`, `Dashboard.tsx:210-212` + `Dashboard.css:170-174` (day dots), `ModuleView.css:201-205,331-337` (week bars), `theme-light.css:38-46,133-154`
- **Category:** Accessibility, Theming
- **Evidence:**
  - Timeline tiles show only the file kind; the module is shown by colour alone, with no legend.
  - In light, the pastel module colours measure 1.42–2.17:1 on the surface, and 2.0–2.9:1 even after the theme's brightness filters. This affects the day dots, the "Files per week" bars and the tile borders.
  - The designed light module tokens are not used.
- **Impact:** Colour-blind users can't scan the Timeline by module. In light, everyone loses the main at-a-glance cue.
- **Standard:** WCAG 1.4.1 Use of Color, 1.4.11
- **Fix:** Add a short module code or a per-module glyph to each tile, or a legend. Derive a per-theme "module line" colour (for example `color-mix` in oklab toward black) that reaches 3:1 on the surface for all 8 palette entries.
- **Command:** `/impeccable colorize`

**[P2] A7 · The owl's idle, hungry and confused loops never stop unless the OS asks for reduced motion**
- **Location:** `src/components/Owl/Owl.tsx:26-90,138-157`; inline owls on Welcome, Setup, Launcher, Timeline, Search, SortReview, NotesPanel, doc/shared; `src/app/CornerOwl.tsx`
- **Category:** Accessibility
- **Impact:** Users with attention or vestibular sensitivity who haven't set the OS preference see constant movement beside the content. The amplitude is small (2–9 px). The corner owl can be hidden in Settings; the inline owls cannot.
- **Standard:** WCAG 2.2.2 Pause, Stop, Hide (A)
- **Fix:** Settle into the rest pose after 2–3 cycles, or add an "Owl animations" switch to the existing Owl settings card. Keep the one-off reactions (eating, sorted, hover flap).
- **Command:** `/impeccable animate`

**[P2] A8 · Focus drops to `<body>` after filing a row, Confirm all, editing a note and hitting a zoom limit**
- **Location:** `src/screens/SortReview.tsx:75,102-114`, `src/screens/doc/NotesPanel.tsx:66-70,257-267`, `src/screens/DocumentViewer.tsx:252,259-260`
- **Category:** Accessibility
- **Evidence:** This reproduces on 9 paths. In Chromium the next Tab usually continues from the right place. The zoom limit resets focus to the skip link.
- **Impact:** Screen-reader users hear nothing and lose their place in the middle of the core Sort Review and note tasks.
- **Standard:** WCAG 2.4.3 Focus Order (A)
- **Fix:** Before removing or disabling the focused control, move focus to a stable target: the next row, the "All clear" heading, or the note's options button.
- **Command:** `/impeccable harden`

**[P2] A9 · Real PDF pages are a bare canvas: their text is never exposed**
- **Location:** `src/components/DocPreview.tsx:113-118`; the text is already stored (`src/state/sorting.ts:123`, `src/lib/extract.ts:113`)
- **Category:** Accessibility
- **Evidence:** The canvas has a name in the accessibility tree, but none of the page text is exposed, even though Search finds that text. "Open externally" is the only workaround.
- **Impact:** A screen-reader user can file their own PDFs but cannot read them in the viewer.
- **Standard:** WCAG 1.1.1, 1.3.1 (A)
- **Fix:** Render the stored page text as a pdf.js text layer, or as a visually hidden block per page. That would also make "+ Link highlight" work with real selections. Mark thumbnail canvases `aria-hidden`.
- **Command:** `/impeccable harden`

**[P2] A10 · Sort Review by keyboard: "Put in <guess>" and "Pick another" only act on the last row**
- **Location:** `src/screens/SortReview.tsx:169,292` (row `onFocus`), `252-262` and `446-455` (preview after the rows)
- **Category:** Accessibility
- **Impact:** Keyboard users lose the one-step "accept the owl's guess" shortcut for every row except the last. Typing the module by hand still works.
- **Standard:** WCAG 2.4.3, 2.1.1 (A; an alternative path exists)
- **Fix:** Put a "Use MATH (64%)" button inside each row, or change the preview only on explicit selection.
- **Command:** `/impeccable harden`

**[P2] A11 · Disabled Save buttons hide why a row or dialog can't be submitted**
- **Location:** `src/screens/SortReview.tsx:36-40,336-344`, `src/screens/ModuleView.tsx:191`, `src/screens/DocumentDetails.tsx:154-205`
- **Category:** Accessibility
- **Evidence:** On an unsorted row with a module but no date, Save is disabled and Tab skips it. The only explanation is a `title` tooltip. No error appears, even after blur.
- **Standard:** WCAG 3.3.1, 3.3.2 (A)
- **Fix:** Keep Save enabled, validate on submit and show an inline error tied with `aria-describedby`, as the suggested rows already do. Add `aria-required`.
- **Command:** `/impeccable clarify`

**[P2] A12 · Arrowing through Search results is never announced**
- **Location:** `src/screens/Search.tsx:108-114,160-193,235-237,261`
- **Category:** Accessibility
- **Fix:** Use the combobox pattern (`role="combobox"`, `aria-activedescendant`, `role="listbox"`/`option`), or write "<title>, 3 of 4" into the existing polite region on every move.
- **Standard:** WCAG 4.1.2 (A)
- **Command:** `/impeccable harden`

**[P2] A13 · The Timeline puts 63 controls in the tab order**
- **Location:** `src/screens/Timeline.tsx:141-153,244,271,319`
- **Category:** Accessibility
- **Evidence:** It takes up to 49 Tabs to get from a selected week to its document list. There is no arrow-key movement in the grid.
- **Fix:** Make the grid a single composite widget with roving tabindex, and after a week is chosen, move focus to the selected-week heading.
- **Command:** `/impeccable harden`

**[P2] A14 · ARIA reference errors from axe**
- **Location:** `src/screens/Search.tsx:170` (`aria-controls` points at a list that exists only when there are results), `src/app/CornerOwl.tsx:31,34-44` (the focused owl sits inside `aria-hidden` while it is "away")
- **Category:** Accessibility
- **Standard:** WCAG 4.1.2 (A); little practical effect
- **Fix:** Keep an empty `<ul id>` mounted. Use `inert` and move focus while the owl is away.
- **Command:** `/impeccable harden`

**[P2] PF2 · Search re-scans all extracted text on every keystroke and rewrites the URL each time**
- **Location:** `src/screens/Search.tsx:78-84,93-98`, `src/screens/doc/search.ts:68-71,119-129`
- **Category:** Performance
- **Evidence:** The cost grows with the library. At 1500 docs under 4× CPU throttling there is a 524 ms long task per key.
- **Impact:** Typing stutters once a student has dropped real lecture files (INP over 200 ms on slower laptops).
- **Fix:** Build the lowercase haystack once when the texts load. Search on `useDeferredValue(query)` or debounce by about 150 ms. Write `?q=` only on the settled value.
- **Command:** `/impeccable optimize`

**[P2] R2 · The module reorder drag in Setup can get stuck after release**
- **Location:** `src/screens/Setup.tsx:274-282,315-341,402-405` (`#/setup/modules`)
- **Category:** Responsive (pointer)
- **Evidence:** On a downward drag, React re-inserts the dragged `<li>`, so pointer capture is lost on the first move. Releasing away from a handle then leaves the drag active, and later mouse moves over the handles keep reordering.
- **Fix:** Listen for `pointermove`, `pointerup` and `pointercancel` on `window` while dragging. Also end the drag on `lostpointercapture`. Or keep the dragged node in place and show the drop slot with a transform.
- **Command:** `/impeccable harden`

**[P2] R3 · On Details, a long URL or file name in a note breaks out of the File info card**
- **Location:** `src/screens/DocumentDetails.css:180-188`, `src/app/AppShell.css:11-12` (`overflow-x: hidden` on `.shell__main` hides the overflow)
- **Category:** Responsive
- **Fix:** Add `min-width: 0; overflow-wrap: anywhere` to `.details__notes-latest`, as `.viewer-notes__text` already has.
- **Command:** `/impeccable harden`

**[P2] R4 · At 1100 px wide and below, "Take notes" opens the panel below the fold**
- **Location:** `src/screens/DocumentViewer.css:650-682`, `src/screens/DocumentViewer.tsx:74-83,203-205`
- **Category:** Responsive
- **Impact:** On small laptops or at 200% zoom, the only visible change is the label switching to "Hide notes".
- **Fix:** When the layout is stacked, scroll the panel into view and focus its heading or the composer.
- **Command:** `/impeccable adapt`

**[P2] R5 · At 320 CSS px (400% zoom) controls are cut off, onboarding scrolls sideways and a page title overlaps its action**
- **Location:** `src/screens/Setup.css:276-283,346-349`, `src/app/AppShell.css:45-50` (`.page-header` does not wrap), `src/screens/ModuleView.css:16-24,313-327`, `src/screens/DocumentViewer.css:360-365`
- **Category:** Responsive
- **Standard:** WCAG 1.4.10 Reflow (AA). The README says desktop-first, but browser zoom on a laptop reaches this width.
- **Fix:** Let `.page-header`, the module tools row and the composer footer wrap. Stack the Setup mascot below the card.
- **Command:** `/impeccable adapt`

**[P2] I1 · Demo shortcuts behave like real features**
- **Location:** `src/screens/Welcome.tsx:58-63,89-91`, `src/screens/Setup.tsx:177-181`, `src/screens/Settings.tsx:37-42`, `src/state/demo.ts:230-249`
- **Category:** Implementation integrity
- **Evidence:** With empty storage, every app route redirects to `/welcome`, so a first-time user really reaches these:
  - **"Open an existing library"** loads Lena's 62 documents and freezes the date.
  - **Setup step 2** pre-fills Lena's modules, so the sorter files a new student's own PDFs into ACCT or BCOM.
  - **"Reset demo"** in Settings resets nothing.
- **Fix:** Keep demo shortcuts on the start page (`#/`) or behind a demo flag. Wire "Open an existing library" to the folder picker. Start Setup step 2 with empty rows and show the demo names only as placeholders.
- **Command:** `/impeccable onboard`

**[P2] I2 · The Dashboard mixes lecture date and drop date**
- **Location:** `src/screens/Dashboard.tsx:111,120` ("Last added" uses the lecture date), `166` (day dots by `date`) vs `172` (day list by `droppedAt`), `228`
- **Category:** Implementation integrity
- **Impact:** Right after catching up on old slides (the core use case), today's dots look empty while today's list is full, and "Last added" points at the wrong day. Demo data sets `droppedAt = date`, which hides this in the demo.
- **Fix:** Give each widget one date field and label it.
- **Command:** `/impeccable clarify`

**[P2] I3 · The module page shows "0 notes" next to a "Notes in this module" list of Markdown files**
- **Location:** `src/screens/ModuleView.tsx:233,238,250,271-288`
- **Category:** Implementation integrity
- **Fix:** Rename the list ("Markdown files"), or list the module's real page notes so the count and the list agree.
- **Command:** `/impeccable clarify`

**[P2] I4 · Storage copy says "a normal folder", but files are in browser storage; Details shows a path that does not exist**
- **Location:** `src/screens/Settings.tsx:413,422-425`, `src/state/store.ts:24`, `src/screens/DocumentDetails.tsx:65-67`, `src/lib/library.ts:46-48,61-73`
- **Category:** Implementation integrity
- **Evidence:** On Chromium, Settings always prints "Your library is a normal folder on this computer" right under "Browser storage on this computer". Details also names the date folder differently from what `library.ts` actually writes (`yyyy-mm-dd`).
- **Fix:** Make the copy depend on the state: not connected versus the connected folder's name. Show the real path segment, or call the field "Library order".
- **Command:** `/impeccable clarify`

**[P2] D4 · A full disk is reported as a successful save; other storage failures are blamed on the file**
- **Location:**
  - `src/lib/fileStore.ts:28-36`: `tx()` resolves on request success and never listens for `oncomplete` or `onabort`.
  - `src/state/sorting.ts:122-157` and `:159-165`.
  - `src/lib/library.ts:66-67`.
  - `src/components/DocPreview.tsx:75,101-111`.
  - No `navigator.storage.persist()` call anywhere in `src/`.
- **Category:** Implementation integrity
- **Evidence:**
  - **Full disk:** with the origin's quota capped through CDP, the `put` succeeded and then the transaction aborted with QuotaExceededError. The drop row still said "Sorted to ITPRB › 10/11/2026" and the document was saved with `hasFile: true`, but no bytes or text were stored. Folder sync skipped silently.
  - **Site data blocked:** with "Don't allow sites to save data", every valid file shows "Couldn't read this file".
  - **Missing blob:** the document shows the placeholder page. Only "Open externally" says "File not found".
- **Impact:** Under storage pressure or eviction, a student believes a file is stored when it isn't. The original is still on their disk, so dropping it again recovers it, if they notice.
- **Fix:**
  - Resolve `tx()` on `oncomplete` and reject on `onabort`/`error`.
  - Report "Not enough space to store this file" and don't file the document.
  - Call `persist()` after the first drop and show the result in Settings › Storage.
  - Give missing files their own "File missing · drop it again" state.
- **Command:** `/impeccable harden`

**[P2] D5 · When some files fail, the owl still says "Yum. All sorted."**
- **Location:** `src/app/dropFlow.ts:45-48` ("Details" → `/drop` only when nothing sorted), `:87-92`
- **Category:** Implementation integrity
- **Evidence:** In a mixed batch, the toast says "N files skipped" but its only action is "View" → `/timeline`. The reasons appear only on `#/drop`, and once anything is sorted nothing links there. The message for "all files failed" is also always singular.
- **Fix:** Have the owl name what was skipped ("Filed 1. I couldn't read 4."), offer "Details" whenever there are errors, and pluralise the messages.
- **Command:** `/impeccable clarify`

**[P2] D6 · Dropping a course folder is rejected as "unsupported file type"**
- **Location:** `src/components/DropZone.tsx:17-20` (reads `dt.files` only), `src/app/DropOverlay.tsx:67-76`, `src/state/sorting.ts:100,115`
- **Category:** Implementation integrity
- **Evidence:** A real directory drop, sent through CDP `Input.dispatchDragEvent`, becomes one "file". The app skips it and says only PDF, MD, DOCX and PPTX are supported. Nothing in `src/` walks directory entries.
- **Fix:** Flatten directories with `webkitGetAsEntry()` (and perhaps use the folder name as a module hint). Otherwise say "Folders aren't supported yet. Open it and drop the files."
- **Command:** `/impeccable harden`

**[P2] D7 · Search silently ignores PDF text after page 60**
- **Location:** `src/lib/pdf.ts:22-24` (`maxPages = 60`), `src/lib/extract.ts:113`, `src/screens/doc/search.ts:126-134`
- **Category:** Implementation integrity
- **Evidence:** Text is extracted once, when the file is filed. Search then answers "No results" for words that appear only after page 60, while the empty state says it "reads … the text in your files".
- **Fix:** Extract the remaining pages in the background, and mark a result as partial until that finishes.
- **Command:** `/impeccable harden`

**[P2] D8 · Archived modules leave their documents on the Timeline, unfilterable, and their module link goes nowhere**
- **Location:** `src/screens/Timeline.tsx:54,56,126`, `src/components/ModuleFilter.tsx:24`, `src/screens/DocumentViewer.tsx:189` → `src/screens/ModuleView.tsx:43,81`
- **Category:** Implementation integrity
- **Evidence:** After archiving ITPRB:
  - "All modules" still shows 62, but the options add up to 48.
  - 11 ITPRB tiles stay on the Timeline, with no filter option for them.
  - The viewer's module link silently redirects to the Dashboard.
- **Fix:** Decide what archiving means. Either hide archived documents everywhere, or keep them and add an "Archived" filter option. Show archived modules read-only, with an Unarchive action.
- **Command:** `/impeccable harden`

**[P2] D9 · Documents dated outside the semester are shown in Week 1 or Week 14 under a contradicting date range**
- **Location:** `src/screens/Timeline.tsx:58,63` (`clampWeek`). The dates come from `src/lib/sorter.ts:106-131`, Details, Sort Review and a semester-start change.
- **Category:** Implementation integrity
- **Evidence:** A file dated 20/01/2025 is listed under "Week 1 · 14/09/2026 to 20/09/2026" while its own card shows 20/01/2025. Old exams and resit papers reach this through the normal picker.
- **Fix:** Add "Before semester" and "After semester" columns or a separate list.
- **Command:** `/impeccable clarify`

**[P2] D10 · Files dropped on the start, Welcome or Setup screens are not caught**
- **Location:** `src/App.tsx:34-38` (these routes sit outside AppShell), `src/app/AppShell.tsx:80` (the only window drop guard), `src/screens/Welcome.tsx:83` (copy that invites drops)
- **Category:** Implementation integrity
- **Evidence:** In Chromium, a dropped PDF or MD opens in a new tab and a DOCX downloads. The app tab keeps what was typed. Firefox's behaviour was not tested.
- **Fix:** Add a window-level `dragover`/`drop` guard on every route. On Welcome and Setup, say "Finish setup first, then drop your files", or queue the files.
- **Command:** `/impeccable harden`

### P3: polish

| ID | Issue | Location | Command |
|---|---|---|---|
| A15 | Toast actions disappear after 9 s and sit at the end of the tab order (they pause on focus or hover) | `src/state/ui.ts:63-81`, `src/app/AppShell.tsx:78-118` | harden |
| A16 | Opening Search from the top bar focuses `<main>`, not the search field | `src/lib/useScreenFocus.ts:12-18`, `Search.tsx:165` | polish |
| A17 | `aria-pressed` used for single choice; very long live region on Timeline; every note menu is named "Note options"; no `<main>` on the start page | `Dashboard.tsx:204`, `Timeline.tsx:142,320`, `NotesPanel.tsx:230`, `Launcher.tsx:45` | polish |
| A18 | Paper-page meta text `#9c8c76` is 2.8–3.2:1 (placeholder page only) | `PaperPage.css:5,62-70`, `DocPreview.css:44-48` | colorize |
| PF3 | Owl rig animates 77 SVG groups with permanent `will-change` (about 47 extra layers) and keeps running off-screen in the inert Timeline panel; it holds 60 fps at 1× | `Owl.css:14-21`, `Owl.tsx:119-148`, `MainViews.tsx:50-55` | optimize |
| PF4 | One 538 kB main chunk (Vite >500 kB warning); no route-level splitting. pdf.js is correctly lazy | `src/App.tsx:7-18,33-54` | optimize |
| PF5 | The page-in dissolve also runs on first mount and delays LCP by about 300 ms | `src/app/AppShell.css:21-31`, `AppShell.tsx:160` | optimize |
| PF6 | 230 kB of fonts are discovered only after JS renders; no preload; full-axis Fraunces (121 kB) | `src/main.tsx:3-6`, `index.html` | optimize |
| PF7 | Drop page re-renders every frame while sorting; whole-store subscriptions; `filedDocs()` defeats `useMemo` | `src/state/sorting.ts:62-72`, `DocumentCard.tsx:29`, `Timeline.tsx:56,68,93` | optimize |
| PF8 | Corner-owl coverage sampling keeps running when the owl is turned off or hidden | `src/app/CornerOwl.tsx:22-24,116,127-128` | optimize |
| PF9 | Layout properties transitioned (width ×3, right/bottom, right/top); the static detector misses the multi-line one in `TopBar.css:60-62` | `ModuleView.css:174`, `DropPage.css:131`, `TopBar.css:62`, `CornerOwl.css:78-79`, `DropOverlay.css:62-63` | animate |
| T1 | No "system" appearance: the OS colour-scheme preference is ignored | `src/state/types.ts:53`, `App.tsx:75-81`, `index.html:14-23` | adapt |
| T2 | Loading any demo scenario silently switches Appearance back to dark (affects facilitators) | `src/state/demo.ts:20-29,239,244` | harden |
| T3 | Dark-only hover and step colours are hard-coded and patched for light by 63 override selectors and 9 icon filters; two overrides outrank component states (hovered new card, selected search card) | `theme-light.css:66-188,93-97`, `Button.css:46-66`, `DocumentCard.css:20,37`, `Setup.css:188` (the one unpatched literal) | polish |
| R6 | Most targets on dense screens are under 44 px on touch (all meet the 24 px AA minimum) | `Timeline.css:144-150`, `Settings.css:94-104`, `DocumentViewer.css:482-522` | adapt |
| R7 | The fixed 320 px hover card and drop-overlay bubble clip in small windows | `Timeline.css:21,209-216`, `DropOverlay.css:36-62` | adapt |
| R8 | Module codes of 8+ characters overlap the name in the module filter | `ModuleFilter.css:119-124` | harden |
| R9 | All type is in px, so the browser's default font-size setting has no effect (page zoom works) | `base.css:19`; 184 declarations | typeset |
| I5 | Shared primitives exist but screens hand-roll lookalikes: 2 module pickers, copied empty states, 9 one-off text buttons | `ModuleFilter.css` vs `doc/shared.css`, `AppShell.css:195-214` vs 4 screens | distill |
| I6 | No type scale in use: 28 font sizes, unused `.t-*` classes, display style redeclared 22 times, `.t-h3` larger than `.t-h2` | `base.css:101-133` | typeset |
| I7 | Timeline tiles label each file in 10px text | `Timeline.css:157`, `DocumentCard.css:53` | typeset |
| I8 | Dead CSS and exports; one no-op `useMemo`; `disconnectLibrary` never used | `base.css:101-133`, `ModuleChip.tsx`, `library.ts:31`, `Dashboard.tsx:162-169` | distill |
| I9 | Copy drift: "Drop documents" means two different actions; mixed ellipses; "we" vs the owl's "I" | `Dashboard.tsx:88-90`, `Timeline.tsx:371-372`, `DropZone.tsx:69` | clarify |
| I10 | "[App name]" is visible and announced on every screen (documented; a one-line change in `src/config.ts`) | `src/config.ts:2` | clarify |
| I11 | Decorative or inert controls: account avatar, search and view toggle on an empty module, "Move to module" (opens the select but saves nothing new) | `TopBar.tsx:33-36,79-81`, `ModuleView.tsx:120-130`, `DocumentDetails.tsx:95-103` | distill |
| I12 | A bounce-easing detector suppression in `.impeccable/config.json` gives an inaccurate reason | `.impeccable/config.json`, `tokens.css:57` | animate |
| D11 | Selecting text in the Rename field and releasing over the backdrop closes the dialog and throws away the typed name | `src/components/Dialog.tsx:36-38`, `ModuleView.tsx:99-102,182-210` | harden |

---

## Patterns and systemic issues

- **State colour is derived per selector, not per token.** Hover, selected and "step" colours are literals in component CSS. The light theme then fixes them one by one (63 selectors, 9 icon filters). Several separate findings grow from this root: A2, A5, A6 and T3. The fix is the same for all of them: add semantic state tokens (`--color-surface-hover`, `--color-border-hover`, `--color-primary-border`, `--color-text-on-raised`) in both theme files, then delete the patches.
- **Forced colours were never considered.** No `@media (forced-colors)`, a box-shadow-only focus ring and `<img>` icons with hard-coded strokes. One small block fixes all of it.
- **Focus is not handed over when a control disappears.** It happens in Sort Review, notes, viewer zoom and the corner owl. It needs one convention: before removing or disabling the focused control, move focus to a named target.
- **Demo and real paths share the same entry points.** Welcome, Setup and Settings mix demo shortcuts into real onboarding.
- **Hard-coded px typography.** There are 28 sizes with no scale tokens, and the role classes exist but go unused.
- **Persistence is optimistic.** Writes are whole-state and last-writer-wins (D1). IndexedDB success is assumed before the transaction commits (D4). The folder mirror is write-only and keyed by title (D3). Several storage outcomes are never shown to the user. All of them need the same discipline: confirm the write, track what was written, and say what happened.

## Positive findings

- **Normal-mode focus is excellent.** Of 251 tab stops per run (both themes, two sizes), 250 show a change of at least 3:1. No focused element is ever covered by the corner owl, the top bar or a toast, thanks to `scroll-padding-bottom` and the compact owl's `clip-path`.
- **Default-state contrast is clean.** axe found 0 colour-contrast violations in either theme. The derived light theme was contrast-engineered: `--color-primary-text` (5.3–5.7:1), `--color-focus`, `--module-text-mix` (module ink 5.2–7.7:1 for every palette colour) and `--color-on-danger`.
- **Reduced motion is intentional.** Owl loops and the hover flap stop, the drop overlay drops its fly-in, and state changes stay visible.
- **Keyboard patterns follow the APG.** Route focus moves to `main`, and every route sets `document.title`. Dialogs are native `<dialog>` with focus on the safe "Cancel" and focus returned on close. The module filter is a listbox and DocMenu uses menuitemradio, both with arrow keys and Home/End. Settings uses radiogroups with roving tabindex. Setup has keyboard reordering with live announcements. Forms wire `label`, `aria-invalid`, `aria-describedby` and `role=alert`.
- **Drag and drop is never required.** Every drop target has "Browse files", and the corner owl opens the picker. Both work under touch emulation.
- **Loading is lean.** pdf.js (444 kB) and its worker (1.27 MB) load only for the first PDF. FCP is 112–328 ms at 1×. Fonts use `swap` and `unicode-range` (CLS 0.002). There is no `transition: all`.
- **The runtime is quiet.** There were 0 React commits in 10 s of idle, and selectors are stable. Listener and DOM counts stay flat after 90 route changes, and object URLs are revoked. Every measured animation holds 60 fps at 1×. The whole state is about 25 kB of JSON.
- **Theme switching is solid.** It applies live in about 25 ms (data-theme, color-scheme, html and body background, meta theme-color). Reload shows no wrong-theme frame. Native controls and scrollbars follow the theme.
- **Layout holds at real sizes.** No horizontal overflow and no clipped control across 22 route states from 1920×1080 down to 768×1024 and at 200% zoom. WCAG 1.4.12 text spacing causes 0 clipping.
- **Settings are real.** Every field has readers, and 188 controls on 8 routes were clicked with 0 console errors.

## Recommended actions

1. **[P1] `/impeccable harden`, data safety:**
   - D1: sync tabs on the `storage` event and add a revision guard.
   - D2: confirm before loading a scenario over real files, and send `/` to the dashboard for a real library.
   - D3: unique folder paths, with move and delete.
   - D4: resolve IndexedDB writes on `oncomplete` and call `persist()`.
2. **[P1] `/impeccable harden`, forced colours (A1):** add a transparent outline to `:focus-visible`, a `@media (forced-colors: active)` block for selected and current states, and `currentColor` icons.
3. **[P1] `/impeccable optimize`:**
   - PF1: one shared pdf.js worker, `destroy()` after extraction, and an LRU `pdfCache`.
   - Then PF2: a prebuilt search haystack plus a deferred query.
   - Then the P3 items PF3–PF8.
4. **[P1] `/impeccable colorize`:**
   - A2: remove the Setup placeholder opacity and add raised-surface text and error tokens.
   - A4: a field-border token.
   - A5: `--color-primary-border` for every state line.
   - A6: a per-theme module line colour.
   - A18: paper-page meta text.
5. **[P1] `/impeccable adapt`:**
   - R1: take the view switch out of absolute centring below about 600 px.
   - Then R4 (scroll the notes panel into view), R5 (wrapping at 320 px), T1 (a "system" appearance), R6 and R7.
6. **[P1] `/impeccable clarify`:**
   - A3: label in name on the Timeline.
   - A11: inline reasons instead of disabled Save buttons.
   - I2–I4: one date per widget, the notes label, truthful storage copy.
   - D5: the mixed-batch owl message.
   - D9: out-of-semester dates.
   - I9: copy drift.
7. **[P2] `/impeccable harden`, keyboard and edge cases:**
   - Keyboard and AT: A8 (focus hand-off), A9 (PDF text layer), A10, A12 (combobox), A13 (roving Timeline grid), A14.
   - Drag and layout: R2 (reorder drag), R3.
   - Files and modules: D6–D8, D10.
   - Small fixes: D11, T2, R8, A15.
8. **[P2] `/impeccable onboard`:** move demo shortcuts out of the real Welcome, Setup and Settings flows (I1).
9. **[P2] `/impeccable animate`:** let the owl loops settle after a few cycles or add an owl-animation switch (A7). Also move the layout-property transitions to `transform` (PF9) and fix the I12 suppression.
10. **[P3] `/impeccable typeset`:** size tokens in rem, a real role scale, and an 11px minimum on Timeline tiles (I6, I7, R9).
11. **[P3] `/impeccable distill`:** one Menu primitive, a shared empty state, Button text and link variants, dead code, inert controls (I5, I8, I11).
12. **`/impeccable polish`:** a final pass, including replacing the light-theme patch layer with semantic state tokens (T3, A16, A17).

You can ask me to run these one at a time, all at once, or in any order you prefer.

---

Re-run `/impeccable audit` after the fixes to see the score move.
