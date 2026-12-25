# quiz-lead-vibe2026 — instructions for Claude Code

The Team Leader uses Claude Code to orchestrate and review the code Long and Duy write with Gemini Pro. All code must follow the same standard as Gemini, loaded from the file below. Its section 0 is the shared project context: core rules plus an index of the detail files in `docs/context/` (flow, state, storage keys, AI pipeline, source tree, design system, API schemas). Read the file of the area before changing it, only the ones the task needs, and never write their paths with an `@` in front (that loads them in every session). Do not duplicate them here, update them there.

@GEMINI.md

## Project status (read first)

- LaziFai's UI/UX is complete and approved by the Team Leader (GEMINI.md 0.0). The design system is in GEMINI.md 0.7 (details in `docs/context/design.md`) and the rules for AI agents in 0.8; do not restate them here, follow them.
- Default stance: changes are logic, backend, data, performance or docs. Keep HTML structure, ids/classes used by JS and every CSS visual property (colour, font, size, spacing, radius, shadow, blur, animation) unchanged unless the Team Leader asks for that exact visual change.
- Exception approved on 2026-12-22 for MedFai: the `Guessing | Quiz` navigation and the new Guessing / Quiz mặc định screens (GEMINI.md 0.0). Extended on 2026-12-23: the `Study` tab between them and its new screen.
- For a visual request: reuse `:root` tokens and existing components, keep the two glass/bubble components (`.reason-card` carousel, `.onboarding-dialog` popup) consistent with each other, add the reduced-motion and no-`backdrop-filter` fallbacks, and record any new approved effect in GEMINI.md section 2 UI.
- After touching the carousel or popup script, re-run the checks in GEMINI.md 0.8 rule 4 in the browser (1440px and 375px) and report what was and was not tested.

## Mandatory: keep README.md in sync (GEMINI.md rule 0.6)

Whenever you refactor, add or remove a feature, change a dependency, version, folder, API, env variable, SQL table, or the install/run/build/deploy steps, update in the same change:

1. `README.md`, keeping the organiser template's 12 sections and the team's `<...>` placeholders, so it matches the code exactly (tech table versions from `backend/package-lock.json`, API table, DB tables, env block, folder tree, limitations).
2. GEMINI.md section 0 or the matching file in `docs/context/` if the flow, state, storage keys, AI pipeline or source tree changed.
3. `backend/.env.example` for env variables, and `docs/test-cases.md` for tests, without inventing actual results.

Before finishing, re-read the README sections you touched against the code.

## When reviewing a branch or Pull Request

Check in this order and return issues ordered by severity with `file:line` and a suggested fix; do not modify code when only asked to review:

1. API contract: field names and error codes match the API table in README.md (section 6) and the schemas in `docs/context/api.md`, and frontend/backend still call each other correctly.
2. Security: SQL string concatenation, `innerHTML` without `escapeHtml()`, `correctIndex` leaked before answering, keys in code, personal data in logs, `.env` included in a commit.
3. Game rules: the scoring formula in `frontend/js/playQuiz.js` and `backend/quizRules.js` still matches (`npm test` checks this); the official score is still computed server-side.
4. Standard: Vietnamese user-facing text (except the flow names "Guessing" and "Study"), no new dependencies, correct module ownership, `leave()` clears timers, uses `api()` / `storage` / `AppError`.
5. Docs in sync: README.md, GEMINI.md section 0 and `docs/context/`, `backend/.env.example` and `docs/test-cases.md` reflect the change (rule above). A PR that changes behaviour without these updates is not ready to merge.
6. UI freeze: any diff in `frontend/style.css` or visual markup in `frontend/index.html` must be an explicitly requested visual change; otherwise flag it. Check raw hex values outside `:root`, new blur/gradient/glow/shadow outside the approved components, missing `prefers-reduced-motion` rules, tap targets under 44px and horizontal scroll at 375px.

## Common commands

```bash
cd backend && npm install
cd backend && npm start
cd backend && npm run dev
cd backend && npm test
cd backend && npm run db:init
cd backend && npm run db:backup
cd backend && npm run pinecone:init
cd backend && npm run admin:create
```

There is no build step: Express serves `frontend/` statically, so a page reload picks up frontend changes (hard-reload to bypass the cached `style.css`). Quick check while the server is running: `curl http://localhost:3000/api/health` (reports `database`, `pinecone`, `ai`, `gemini`).

## Notes

- Never read, print or commit the contents of `backend/.env`.
- Never push directly to `main` unless the Team Leader asks; new work goes on `feat/<name>-<task>` or `fix/<name>-<task>` branches.
- `.claude/` (local launch config) is git-ignored; never commit it..
