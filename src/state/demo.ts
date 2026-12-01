/**
 * Demo scenarios for user testing, matching the content of the Figma screens
 * (persona Lena, HSLU Autumn 2026, today = Tue 10/11/2026, week 9 of 14).
 */
import type { AppState, Doc, FileKind, Module, Note, Settings } from './types';
import { DEFAULT_SETTINGS, emptyState, getState, setState } from './store';
import { clearAll, putTexts } from '../lib/fileStore';

export const DEMO_TODAY = '2026-11-10';

export const DEMO_MODULES: Module[] = [
  { code: 'ITPRB', name: 'IT Projects Basics', color: '#e8c9a0' },
  { code: 'PRG', name: 'Programming', color: '#9fb89a' },
  { code: 'MATH', name: 'Mathematics', color: '#e8a86a' },
  { code: 'ACCT', name: 'Accounting', color: '#8fb3d9' },
  { code: 'BCOM', name: 'Business Communication', color: '#d49ab0' },
];

export const DEMO_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  university: 'HSLU',
  semesterName: 'Autumn 2026',
  semesterStart: '2026-09-14',
  semesterWeeks: 14,
  userName: 'Lena Meier',
  // No library folder is connected in a demo (loadScenario clears it), so files are kept in this browser.
  demoToday: DEMO_TODAY,
};

type Row = [module: string, title: string, kind: FileKind, date: string, pages?: number];

// prettier-ignore
const ROWS: Row[] = [
  // ITPRB (14)
  ['ITPRB', 'Week 9 Detailed Screens Brief', 'PDF', '2026-11-09', 6],
  ['ITPRB', 'Team Meeting Notes', 'MD', '2026-11-09', 2],
  ['ITPRB', 'Week 8 Basic Screens Brief', 'PDF', '2026-11-03', 12],
  ['ITPRB', 'Interview Notes', 'MD', '2026-11-03', 3],
  ['ITPRB', 'Design Thinking Recap', 'PPTX', '2026-11-03', 18],
  ['ITPRB', 'Project Goal Draft', 'DOCX', '2026-10-27', 4],
  ['ITPRB', 'Week 6 Personas Brief', 'PDF', '2026-10-20', 8],
  ['ITPRB', 'Persona Workshop Notes', 'MD', '2026-10-20', 2],
  ['ITPRB', 'User Research Methods', 'PPTX', '2026-10-20', 24],
  ['ITPRB', 'Week 5 Problem Statement', 'PDF', '2026-10-13', 5],
  ['ITPRB', 'Stakeholder Map', 'PPTX', '2026-10-13', 6],
  ['ITPRB', 'Project Risks Notes', 'MD', '2026-10-01', 2],
  ['ITPRB', 'Risk Matrix Template', 'DOCX', '2026-09-30', 3],
  ['ITPRB', 'Week 3 Risk Analysis Slides', 'PDF', '2026-09-29', 8],
  // PRG (22)
  ['PRG', 'Course Handbook', 'PDF', '2026-09-15', 14],
  ['PRG', 'Lecture 1 Introduction', 'PPTX', '2026-09-18', 32],
  ['PRG', 'Lab 1 Setting Up Java', 'PDF', '2026-09-18', 6],
  ['PRG', 'Exercise 2 Solutions', 'DOCX', '2026-09-22', 4],
  ['PRG', 'Lecture 2 Variables and Types', 'PPTX', '2026-09-25', 28],
  ['PRG', 'Lab 2 Expressions', 'PDF', '2026-09-25', 5],
  ['PRG', 'Lecture 3 Control Flow', 'PPTX', '2026-10-02', 30],
  ['PRG', 'Lab 3 Loops', 'PDF', '2026-10-02', 6],
  ['PRG', 'Control Flow Cheatsheet', 'MD', '2026-10-03', 1],
  ['PRG', 'Project Brief Text Adventure', 'DOCX', '2026-10-06', 5],
  ['PRG', 'Lecture 4 Methods', 'PPTX', '2026-10-09', 26],
  ['PRG', 'Lab 4 Methods', 'PDF', '2026-10-09', 6],
  ['PRG', 'Lecture 5 Arrays', 'PPTX', '2026-10-16', 29],
  ['PRG', 'Lab 5 Arrays', 'PDF', '2026-10-16', 7],
  ['PRG', 'Arrays Summary', 'MD', '2026-10-17', 2],
  ['PRG', 'Lecture 6 Strings', 'PPTX', '2026-10-23', 25],
  ['PRG', 'Lab 6 Strings', 'PDF', '2026-10-23', 6],
  ['PRG', 'Midterm Practice Questions', 'DOCX', '2026-10-24', 9],
  ['PRG', 'Lecture 7 Objects', 'PPTX', '2026-10-30', 31],
  ['PRG', 'Lab 7 Objects', 'PDF', '2026-10-30', 7],
  ['PRG', 'Objects Q&A Notes', 'MD', '2026-10-31', 2],
  ['PRG', 'Lecture 8 Recursion', 'PPTX', '2026-11-06', 27],
  // MATH (11)
  ['MATH', 'Exercise Sheet 1', 'DOCX', '2026-09-17', 2],
  ['MATH', 'Sets and Logic Summary', 'MD', '2026-09-23', 3],
  ['MATH', 'Exercise Sheet 2', 'DOCX', '2026-09-24', 2],
  ['MATH', 'Exercise Sheet 3', 'DOCX', '2026-10-01', 2],
  ['MATH', 'Exercise Sheet 4', 'DOCX', '2026-10-08', 3],
  ['MATH', 'Vectors Lecture Notes', 'PDF', '2026-10-14', 16],
  ['MATH', 'Exercise Sheet 5', 'DOCX', '2026-10-15', 2],
  ['MATH', 'Exercise Sheet 6', 'DOCX', '2026-10-22', 3],
  ['MATH', 'Matrices Lecture Notes', 'PDF', '2026-10-28', 18],
  ['MATH', 'Midterm Formula Sheet', 'PDF', '2026-10-29', 2],
  ['MATH', 'Exercise Sheet 7', 'DOCX', '2026-11-05', 3],
  // ACCT (9)
  ['ACCT', 'Introduction to Accounting', 'PDF', '2026-09-16', 20],
  ['ACCT', 'Bookkeeping Basics', 'PPTX', '2026-09-23', 22],
  ['ACCT', 'Balance Sheet Exercises', 'DOCX', '2026-09-30', 4],
  ['ACCT', 'Lecture 4 Business Risk', 'PPTX', '2026-10-07', 24],
  ['ACCT', 'Income Statement', 'PPTX', '2026-10-14', 21],
  ['ACCT', 'Depreciation Examples', 'PDF', '2026-10-21', 7],
  ['ACCT', 'Case Study Bakery', 'DOCX', '2026-10-28', 6],
  ['ACCT', 'Ledger Practice', 'MD', '2026-10-29', 2],
  ['ACCT', 'Cost Accounting Basics', 'PDF', '2026-11-02', 15],
  // BCOM (6)
  ['BCOM', 'Course Introduction', 'PDF', '2026-09-16', 10],
  ['BCOM', 'Writing Clear Emails', 'PPTX', '2026-09-30', 19],
  ['BCOM', 'Presentation Structure', 'PPTX', '2026-10-14', 23],
  ['BCOM', 'Pitch Feedback Notes', 'MD', '2026-10-15', 2],
  ['BCOM', 'Storytelling Workshop', 'PPTX', '2026-10-21', 17],
  ['BCOM', 'Elevator Pitch Assignment', 'PDF', '2026-10-28', 3],
];

/** Extra text for search demos ("risk analysis" returns four documents, with page matches). */
const TEXTS: Record<string, string[]> = {
  'Week 3 Risk Analysis Slides': [
    'Week 3 Risk Analysis. IT Projects Basics.',
    'Why risks matter. A risk analysis combines likelihood and impact to decide what the team tackles first.',
    'The risk analysis matrix: low, moderate, high, extreme. Plot every risk before the sprint planning.',
    'Mitigation strategies: avoid, reduce, transfer, accept.',
  ],
  'Risk Matrix Template': ['Risk matrix template for the risk analysis in your project report. Rate likelihood and impact from 1 to 5.'],
  'Project Risks Notes': ['Project risks from the team meeting. Our risk analysis: tight deadline in week 8, unclear scope for the timeline view.'],
  'Lecture 4 Business Risk': ['Lecture 4 Business Risk. Financial risk analysis for small companies: liquidity, credit and market risk.'],
  'Week 8 Basic Screens Brief': [
    'Week 8 Basic Screens. Basic screens are due in week 8. Test the prototype with real users.',
    'Required screens: welcome, setup, dashboard, timeline, module view.',
    'Components: buttons, inputs, chips, document cards.',
    'Presentation: show a short video of the main flow.',
  ],
  'Exercise Sheet 7': ['MATH Exercise sheet 7: determinants and inverse matrices.'],
  'Lecture 8 Recursion': ['Lecture 8 Recursion. Base case, recursive case, call stack, tracing factorial and fibonacci.'],
  'Cost Accounting Basics': ['Cost accounting basics: fixed and variable costs, break-even point, contribution margin.'],
};

const NOTES: Record<string, Note[]> = {
  'Week 8 Basic Screens Brief': [
    { id: 'n_demo1', page: 1, quote: 'Basic screens are due in week 8', text: 'Start with dashboard and timeline, those carry the demo video.', createdAt: '2026-11-03' },
    { id: 'n_demo2', page: 1, quote: 'Test the prototype with real users', text: 'Ask the same higher semester students we interviewed in week 4.', createdAt: '2026-11-03' },
    { id: 'n_demo3', page: 4, text: 'Question for the coaching slot: does the video count toward the presentation time?', createdAt: '2026-11-05' },
  ],
};

const REASONS: Record<string, string> = {
  'Week 8 Basic Screens Brief': 'The file name starts with ITPRB and the first page mentions the Week 8 brief, so it went to ITPRB on 03/11/2026.',
};

const FILE_NAMES: Record<string, string> = {
  'Week 8 Basic Screens Brief': 'ITPRB_W08_Basic_Screens.pdf',
  'Week 9 Detailed Screens Brief': 'ITPRB_W09_Detailed_Screens.pdf',
};

function fileNameFor(r: Row): string {
  const [code, title, kind] = r;
  return FILE_NAMES[title] ?? `${code}_${title.replace(/[^A-Za-z0-9]+/g, '_')}.${kind.toLowerCase()}`;
}

/** The five documents Figma shows under "Recently added", newest first. */
const RECENT = ['Week 9 Detailed Screens Brief', 'Lecture 8 Recursion', 'Exercise Sheet 7', 'Interview Notes', 'Cost Accounting Basics'];

/**
 * When a demo file was added: on the day it was dropped, so Recently added agrees with This week and with
 * "Dropped" in Details. Within a day the Figma "Recently added" titles are the latest (in the Figma order,
 * around 20:00); the others were added that morning, in list order. The unsorted demo files come in between.
 */
function addedAtFor(title: string, droppedAt: string, i: number): number {
  const day = new Date(`${droppedAt}T08:00:00`).getTime();
  const r = RECENT.indexOf(title);
  return r >= 0 ? day + 12 * 3_600_000 - r * 60_000 : day + i * 1000;
}

function demoDocs(): Doc[] {
  return ROWS.map((r, i) => {
    const [module, title, kind, date, pages = 4] = r;
    const droppedAt = date;
    return {
      id: `demo_${i}`,
      title,
      kind,
      module,
      date,
      fileName: fileNameFor(r),
      size: Math.round((kind === 'MD' ? 0.004 : kind === 'DOCX' ? 0.08 : 0.15) * pages * 1024 * 1024 * (kind === 'PPTX' ? 1.6 : 1)),
      pages,
      droppedAt,
      addedAt: addedAtFor(title, droppedAt, i),
      lastOpenedAt: title === 'Week 8 Basic Screens Brief' ? '2026-11-09' : undefined,
      confirmed: true,
      guesses: [{ code: module, score: 0.9 }],
      reason: REASONS[title] ?? `The file name starts with ${module}, so it went to ${module}.`,
      firstText: TEXTS[title]?.[0],
      hasFile: false,
      highlights: title === 'Week 8 Basic Screens Brief' ? [1, 2] : undefined,
      notes: NOTES[title] ?? [],
    };
  });
}

function unsortedDemoDocs(): Doc[] {
  return [
    {
      id: 'demo_u1',
      title: 'scan_0031',
      kind: 'PDF',
      module: null,
      date: '2026-11-06',
      fileName: 'scan_0031.pdf',
      size: 1_400_000,
      pages: 2,
      droppedAt: '2026-11-06',
      addedAt: new Date('2026-11-06T18:00:00').getTime(),
      confirmed: false,
      guesses: [
        { code: 'ACCT', score: 0.64 },
        { code: 'MATH', score: 0.18 },
      ],
      reason: 'No module code in the file name. The text hints at Accounting, but I\'d rather you check.',
      firstText: 'Break-even analysis, worked example',
      hasFile: false,
      notes: [],
    },
    {
      id: 'demo_u2',
      title: 'IMG_2087',
      kind: 'PDF',
      module: null,
      date: '2026-11-09',
      fileName: 'IMG_2087.pdf',
      size: 2_100_000,
      pages: 1,
      droppedAt: '2026-11-09',
      addedAt: new Date('2026-11-09T19:00:00').getTime(),
      confirmed: false,
      guesses: [],
      reason: 'No module code in the file name and nothing I recognised inside.',
      firstText: '',
      hasFile: false,
      notes: [],
    },
  ];
}

export type Scenario = 'fresh' | 'returning' | 'empty';

/**
 * Replace everything with a demo scenario. Display preferences belong to the browser and are kept.
 * The new library id tells every open tab to forget its session (see onLibraryChange in store.ts).
 */
export async function loadScenario(name: Scenario) {
  try {
    await clearAll();
  } catch {
    // IndexedDB unavailable (private mode); demo still works without page texts
  }
  const base = emptyState();
  const { appearance, speechBubbles, cornerOwl } = getState().settings;
  let next: AppState;
  if (name === 'fresh') {
    // Blank onboarding: nothing written in for the student (only the demo name and date for the deep link).
    next = { ...base, settings: { ...DEFAULT_SETTINGS, userName: DEMO_SETTINGS.userName, demoToday: DEMO_TODAY, appearance, speechBubbles, cornerOwl } };
  } else {
    next = {
      ...base,
      onboarded: true,
      settings: { ...DEMO_SETTINGS, appearance, speechBubbles, cornerOwl },
      modules: DEMO_MODULES.map((m) => ({ ...m })),
      docs: name === 'returning' ? [...demoDocs(), ...unsortedDemoDocs()] : [],
    };
  }
  setState(next);
  if (name === 'returning') {
    try {
      for (const d of next.docs) {
        const t = TEXTS[d.title];
        if (t) await putTexts(d.id, t);
      }
    } catch {
      // ignore
    }
  }
}
