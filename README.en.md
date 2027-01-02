# Teacher Ai (`ai-laoshi`)

**Understood the lecture, still got the problem wrong?**

Turn a course into a tutor who practices with you. The UI and course content are currently in Chinese. On wide desktops it uses a 3-pane layout (narrow screens collapse into drawers): lecture notes & personal notes on the left, guided practice in the middle, local lecture search or optional AI Q&A on the right.

![Teacher Ai 15-second demo: it asks how you reasoned before showing the answer](docs/assets/demo-15s.gif)

<p align="center">
  <a href="https://ailaoshi.org/">
    <img src="https://img.shields.io/badge/Try%20It%20Now-Open%20in%20Browser-2B62D0?style=for-the-badge" alt="Try It Now - Open in Browser" height="44" />
  </a>
</p>

> Live demo: [https://ailaoshi.org/](https://ailaoshi.org/) | [中文 README](./README.md)

## What It Does

1. **Worked examples and anchor practice.** By default each section opens with a worked-example walkthrough (Screen 3 "Ask yourself before solving" only lists self-check questions without revealing misconception names beforehand) and a formula summary card, or you can skip straight to the anchor problem (selecting the "Drill only" goal jumps straight into practice; the left notes pane stays open by default on wide desktops and peeking is tracked as an aid, while a separate Closed-Book Quiz modal locks out the notes). Cloze items match predefined equivalent phrasings, and numeric items accept fractions, decimals, and percentages.
2. **Get asked how you thought without spoiler leaks.** Within 3 attempts, instead of dumping the full solution or spoiler-heavy trap explanations while retries remain (and single-choice items with only one solution step do not expose the "Show step 1" hint during retries), the tutor opens a reflection prompt ("How did you think through this?"): matching any of the 614 traps triggers a targeted follow-up from the pack, unmatched misses trigger a general prompt, and submitted reflections are echoed and saved locally.
3. **Clear completion tracking and variant verification.** Solving the anchor problem independently marks the section passed (exhausting 3 tries marks it "shaky today", and solving with hints or after viewing the solution marks it as assisted rather than independently mastered). Once you pass or run out of tries, the full solution and any traps you hit are revealed together, with a "Verify with a fresh variant" button to test transfer.

This repository open-sources the classroom (the web app and course-pack toolchain under MIT) alongside 13 starter course packs (CC-BY-4.0). Carefully curated course packs can live separately under closed licenses while sharing the same open `ai-laoshi-pack` v2 data format.

## Getting started

Choose a subject and open an available chapter. The optional, prewritten lesson starts with one question and ends with a closed-book check and a review plan. You can replay it in Settings.

The three mathematics outlines use original headings and textbook chapter numbers for orientation only. There is no publisher or university endorsement. Filters change the order of courses without removing them.

Use Settings → Quizzes and backup to save all notebooks. Restoring replaces local history. Back up first and keep the file private. It includes notes, problem photos, answers, and reflections in plain text but excludes model keys.

## Honest Boundaries

- **The packs cover selected topics.** The repo ships 12 courses across 13 packs: Calculus, Linear Algebra, Probability Theory (Chapters 1 & 2), Data Structures (Trees), Computer Networks (Transport Layer), Operating Systems (Processes & Threads), Microeconomics, Accounting, Corporate Finance, Machine Learning, Discrete Mathematics, and College Physics. 71 sections and 426 items in total — not always Chapter 1, and far from complete courses.
- **The syllabi are self-compiled and not yet checked against Chinese universities.** Chapter lists follow common subject matter. They have not been reconciled with public Chinese university syllabi or official exam syllabi, so coverage may not match what your school tests.
- **The misconceptions are not backed by real student data yet.** All 163 misconceptions (and 614 traps) across the 13 packs were drafted by AI in batches and are marked `pending`. They need real learner feedback to be revised or dropped.
- **Limited device/browser testing.** So far the app has only been tested in desktop and mobile-emulated Chrome; physical phones and Safari have not been systematically tested.
- **No API key is required for the core loop.** Reading notes, solving problems, grading, misconception feedback, follow-up prompts, and variant practice all run locally in the browser. Bringing an API key is optional and unlocks free-form AI Q&A on the right plus an optional "ask one more follow-up" button after reflection (currently DeepSeek and OpenAI, full-response rather than token streaming; without a key, the right pane searches the local lecture text).
- This static site does not collect personal data. Suggestions and question reports open GitHub. Issues you submit are public. School and major are optional. Never include names, student IDs, contact details or keys.
- **No backend, no telemetry.** This is a static web app with no accounts and no server-side data collection (the static host only receives standard page-load requests). Any API key and study progress stay in your own browser storage (note: `localStorage` is not an encrypted vault, so avoid saving keys on shared machines; clearing site data removes local progress). You can clear your key or export local mistake statistics for the current course anytime in Settings -> Privacy (statistics exclude raw answers, notes, and keys. Reflections are off by default. Including them requires opting in, reviewing the full JSON and confirming the download. Keep full personal backups private because they contain reflections and learning history).

## Turn Your School's Course into a Pack (With Your Name on It)

A course pack is a single JSON file (`ai-laoshi-pack` v2). Once it passes the validator, you can drag-and-drop it straight into Teacher Ai locally; merged packs preserve credit in `meta.authors` and `meta.contributors` (`authors` currently appear in import preview and list views; homepage cards and contributor UI rendering are still planned).

Want to author an open course pack for a class you know well, or help improve the app and validator? Start here:

- [Contributing Guide (`CONTRIBUTING.md`)](./CONTRIBUTING.md)
- [Good First Issues](https://github.com/ynugyz/ai-laoshi/labels/good%20first%20issue)
- [Course Pack Format v2 (`docs/pack-format-v2.md`)](./docs/pack-format-v2.md)

## Run Locally

Requires Node.js (Node 24 / npm 11 recommended). Browser end-to-end tests require Chrome or Chromium installed locally.

```sh
git clone https://github.com/ynugyz/ai-laoshi.git
cd ai-laoshi
npm ci --ignore-scripts --no-audit --no-fund

# Validate packs/ and start the local dev server (bound to 127.0.0.1)
npm run dev
```

Build the static bundle and serve `dist/` locally (do not open `dist/index.html` directly over `file://`):

```sh
npm run build
python3 -m http.server 8090 --bind 127.0.0.1 --directory dist
# or use Vite preview
npm run preview
```

Validation and test commands:

```sh
# Validate pack schema, license gates, and numeric expressions without writing files
npm run validate-pack

# TypeScript typecheck
npm run typecheck

# Public unit test suite (pack conversion, cloze equivalence, privacy, reflection, first-run, drill fixes, retry-gate)
npm test

# Light/dark theme color contrast check
npm run check:contrast

# Browser end-to-end regression (root path, subpath, cloze equivalence)
npm run test:browser

# Full verification pipeline (build + unit tests + browser + reflection + first-run)
npm run verify
```

## Directory Structure

```text
.
├── packs/                 # Source ai-laoshi-pack v2 JSON files (13 course packs)
│   └── prob-ch01-events-probability.ptpack.json  # plus 12 other course packs
├── public/packs/          # Generated static packs (.ai-laoshi.json) and index.json
├── scripts/
│   ├── build-ptpacks.mjs  # Validates packs/ and compiles public/packs/
│   └── ptpack2.mjs        # Single-file v2 converter and round-trip checker
├── src/
│   ├── App.tsx            # Main application shell and 3-pane layout
│   ├── components/        # Reader, guided practice, catalog filters, Q&A, and notes
│   ├── lib/               # Pack validator/converter (ptpack.ts), grading (numeric.ts/cloze.ts), follow-up & privacy (reflect.ts/modelLocal.ts)
│   ├── state/             # Application state (XunyeContext.tsx)
│   └── styles/            # Stylesheets and responsive rules (including xunye-style.css)
├── tests/
│   ├── public/            # Public unit and browser tests (npm test / npm run test:browser)
│   └── check-contrast.mjs # Theme contrast check
├── index.html
├── package.json
└── vite.config.ts
```

## License

- **Course packs:** All 13 course packs (across 12 courses) under `packs/` are licensed under `CC-BY-4.0` with self-authored syllabi. Attribution and a note of changes are required when redistributing or adapting them.
- **Community course pack policy:** Packs submitted to this repository must use a redistribution-friendly license (`MIT`, `CC-BY-4.0`, `CC0-1.0`, or `Apache-2.0`). Syllabus sources with `NC` or `SA` restrictions are not accepted.
- **Application source code:** MIT, see [LICENSE](./LICENSE) in the repository root.
