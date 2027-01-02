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

## Your first session

A short introduction appears on your first visit. Choose a subject and open its full chapter list. You can follow textbook chapter numbers or pack order. School, textbook and exam filters move matches to the top and keep all courses visible.

Each course starts with an optional **five-step walkthrough**. The prompts come from the course pack. No person or live AI is answering, and you do not need an API key. Skip at any time or replay it in Settings.

1. **Start with the book closed.** The tutor explains the practice session.
2. **Try one multiple-choice question.** A correct answer takes you to step 4. If the material is new to you, go straight to the lecture.
3. **Explain your reasoning.** After a miss, the tutor asks which statement you relied on. The offline app saves your words locally without grading them. Read the explanation and success criteria, then try a different problem from the same section.
4. **Answer two closed-book questions.** Getting both right records one independent success and schedules a review. The study profile uses lecture visibility, hint use and performance in a different context to assess mastery.
5. **Plan your review.** Choose how soon the exam is. The exact exam date and minutes available per day are optional.

Regular practice includes worked examples, a handwriting board and closed-book quizzes. Fill-in questions accept alternatives listed in the pack. Numeric answers can be fractions, decimals or percentages. After a miss, a matching trap triggers a specific follow-up. Otherwise, you get a general prompt. After a correct answer or three attempts, check the full solution and try a new problem.

## Coverage

**16 courses, 42 course packs, 235 sections, 1,412 questions, 672 misconceptions and 2,619 traps.**

| Course | Textbook reference | Available now |
|---|---|---|
| Linear Algebra | Tongji, Engineering Mathematics – Linear Algebra, 7th edition | All five core chapters (1–5), 19 sections. Optional Chapter 6 is unavailable |
| Probability and Mathematical Statistics | Sheng Zhou et al., Zhejiang University, 5th edition | All eight core chapters (1–8), 29 sections. Optional Chapters 9–15 are unavailable |
| Calculus | Tongji, Advanced Mathematics, 8th edition, Volume 1 | All seven chapters of Volume 1 (1–7), 27 sections |

Across all 16 courses, 111 of the 119 chapters in the catalog are available. The other 13 courses fall into three groups.

- Economics and business courses cover finance in China, introductory accounting, microeconomics and corporate finance.
- Computing courses cover introductory Python and C++ programming, data structures, operating systems, computer networks, machine learning fundamentals and database systems.
- Mathematics and science courses also include discrete mathematics and college physics.

The book directory shows unavailable chapters too. It uses chapter numbers for orientation and original headings. There is no university or publisher endorsement. Only documented school adoptions qualify for a school default. The current default is general. The syllabi are self-compiled, so check exam coverage with your instructor. See the [catalog notes](catalog/README.md).

AI drafted the misconceptions and traps in batches. All 672 misconceptions remain marked `pending` and need validation with real students. This release was tested in desktop Chrome and mobile-emulated Chrome. We have not retested it on physical phones or in Safari.

## Feedback, privacy and backups

- **Suggestions and question reports.** Open a suggestion from the home page or course directory, or report a question next to the exercise. GitHub opens with the course or question ID filled in. Submitted Issues are public. School and major are optional. Leave out names, student IDs, contact details and keys.
- **Local study.** The static site has no accounts and does not actively collect personal data. The hosting provider receives normal page-load requests. Without a model key, the Q&A pane searches local lecture notes. If you opt in to DeepSeek or OpenAI, your browser sends requests directly to that provider. Clear the locally stored key under Settings → Privacy.
- **Mistake statistics.** Export statistics for the current course from Settings. Student reflections are excluded by default. To include your words, check the opt-in box, preview the full file and confirm the download. Nothing is submitted automatically.
- **Full local backup.** Under Settings → Quizzes and backup, export all notebooks, progress, notes, problem photos, review queues, study plans and preferences. Restoring requires a second confirmation and replaces local records. Back up first. Keep the plain-text JSON private because it contains answers and reflections. Both exports exclude model keys.

## Turn Your School's Course into a Pack (With Your Name on It)

A course pack groups related lessons in a single JSON file (`ai-laoshi-pack` v2). Once it passes the validator, you can drag-and-drop it straight into Teacher Ai locally; merged packs preserve credit in `meta.authors` and `meta.contributors` (`authors` currently appear in import preview and list views; homepage cards and contributor UI rendering are still planned).

Want to author an open course pack for a class you know well, or help improve the app and validator? Start here:

- [Contributing Guide (`CONTRIBUTING.md`)](./CONTRIBUTING.md)
- [Good First Issues](https://github.com/ynugyz/ai-laoshi/labels/good%20first%20issue)
- [Course Pack Format v2 (`docs/pack-format-v2.md`)](./docs/pack-format-v2.md)

## Run Locally

Requires Node.js (Node 24 / npm 11 recommended). Browser end-to-end tests require Chrome installed locally.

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
npm run test:vnext

# Full verification pipeline (build + unit tests + browser + reflection + first-run)
npm run verify
```

## Directory Structure

```text
.
├── packs/                 # Source ai-laoshi-pack v2 JSON files (42 course packs)
│   └── prob-ch01-events-probability.ptpack.json  # example, plus 41 other packs
├── catalog/               # Book, syllabus and section mappings
├── public/packs/          # Generated static packs (.ai-laoshi.json) and index.json
├── scripts/
│   ├── build-ptpacks.mjs  # Validates packs/ and compiles public/packs/
│   └── ptpack2.mjs        # Single-file v2 converter and round-trip checker
├── src/
│   ├── App.tsx            # Main application shell and 3-pane layout
│   ├── components/        # Reader, guided practice, catalog filters, Q&A, and notes
│   ├── lib/               # Pack validator/converter (ptpack.ts), grading (numeric.ts/cloze.ts), follow-up & privacy (reflect.ts/modelLocal.ts)
│   ├── state/             # Application state
│   └── styles/            # Stylesheets and responsive rules
├── tests/
│   ├── public/            # Public unit and browser tests (npm test / npm run test:browser)
│   └── check-contrast.mjs # Theme contrast check
├── index.html
├── package.json
└── vite.config.ts
```

## License

- **Course packs:** All 42 course packs (across 16 courses) under `packs/` are licensed under `CC-BY-4.0` with self-authored syllabi. Attribution and a note of changes are required when redistributing or adapting them.
- **Community course pack policy:** Packs submitted to this repository must use a redistribution-friendly license (`MIT`, `CC-BY-4.0`, `CC0-1.0`, or `Apache-2.0`). Syllabus sources with `NC` or `SA` restrictions are not accepted.
- **Application source code:** MIT, see [LICENSE](./LICENSE) in the repository root.
