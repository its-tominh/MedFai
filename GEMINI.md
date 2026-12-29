# PROJECT STANDARD — quiz-lead-vibe2026 (mandatory)

You are a developer on a 3-person team. Your code is reviewed by the Team Leader with Claude before it is merged. Violating any rule below = change rejected.

Gemini CLI loads this file automatically, and Claude Code loads it through `CLAUDE.md`. When using Gemini on the web, paste this whole file at the top of the session, together with the `docs/context/` files of the area you change (table in section 0) and the real content of the files to be changed — never let the AI guess existing code.

## 0. Project context (current state of the code — keep in sync)

This section and the files in `docs/context/` are the shared context memory for every AI working on the repo. They describe what the code does TODAY. If you change anything described there, update that file and README.md in the same change (rule 0.6).

This file is loaded in every session, so it holds only the rules and an index. **Before changing an area you MUST read its file below**: it holds binding details (exceptions, limits, "never" rules), not just background. Read only the ones the task touches, and use `grep` when you need a single fact.

| Read before touching | File |
|---|---|
| Any visual change; what was approved, by whom and when (0.0) | `docs/context/status.md` |
| Intro, tour, dock, Danh sách quiz, Tạo quiz, Chơi, Kết quả, Bảng xếp hạng, player mode (0.1 items 1 to 6) | `docs/context/screens-quiz.md` |
| Guessing: Đoán bộ phận, Đoán bệnh, Khám phá, Lát cắt, Mô phỏng; the shared 3D viewer and every `.glb` (0.1 item 7) | `docs/context/guessing-3d.md` |
| Study and Ca trực hôm nay (0.1 items 8 and 9); for their 3D frame also `guessing-3d.md` | `docs/context/study.md` |
| Doctor cat chat (0.1 item 10); for its answers also `ai.md` | `docs/context/doctor-cat.md` |
| `state`, storage keys, login, SQL tables, progress sync, AI metering, scoring (0.2) | `docs/context/data.md` |
| AI generation, RAG, chat answers, picture quizzes, Daily Quiz topics (0.3) | `docs/context/ai.md` |
| Finding which file does what; adding, moving or removing a file (0.4) | `docs/context/source-tree.md` |
| HTML, CSS, animation, dialogs, carousel, celebration, focus mode (0.7) | `docs/context/design.md` |
| Routes, request and response fields | `docs/context/api.md` |

Where text says "0.1 item 7", "0.3" or "0.7", it means the file in this table. Name these files as plain paths, never with an `@` in front: `@path` makes Claude Code and Gemini CLI load the whole file in every session.

### 0.0 Project status
- The product is **MedFai** (made by VIPER Studio), a site for learning biology and anatomy on a 3D body, for Vietnamese medical students; the quiz is a secondary feature (Sun, 2026-12-28). Built on LaziFai. All UI text, sample topics, share text and AI prompts use medical-study wording; never bring back shop/fanpage/marketing/offer wording. Internal identifiers keep their old names (`qlv_*` keys, `leads_scores`, `fanpage-knowledge` namespace, `utm_source=lazifai`).
- **UI/UX is complete, approved and FROZEN**: future work is logic, backend, data, performance and docs. Do not change colours, fonts, sizes, spacing, radii, shadows, layout or animation feel unless the Team Leader explicitly asks for that exact change. The approved exceptions are listed in `status.md`.
- The label "Hình minh hoạ, cần giảng viên duyệt" must stay next to the illustrated lesions until a lecturer has reviewed `case-lesions.json`.
- Study keeps its three views `Theo khoa | Theo hệ | Sơ đồ`; the mindmap (`Sơ đồ`) must keep its look.
- Keep the results of the mobile pass (self-hosted fonts, lite models, shader warm-up, one-row bars on phones; list in `status.md`) when touching those parts.

### 0.1 Business flow and screens
SPA served by Express from `frontend/`. Eight screens, one `<section id="screen-<name>">` each, switched only by `showScreen(name)` in `app.js`. The top bar shows `Guessing | Study | Quiz`; the app opens on `study`.

| Flow | Screen (hash) | Main module |
|---|---|---|
| Guessing | `guessing` (`#guessing`): tabs Bộ phận, Đoán bệnh, Khám phá, Mô phỏng | `guessing.js` |
| Study | `study` (`#study`), `shift` (`#ca-truc`, Ca trực hôm nay) | `study.js`, `shift.js` |
| Quiz | `bank` (`#bo-cau-hoi`), `create` (`#tao-quiz`), `play` (`/?quiz=<uuid>`), `result`, `leaderboard` (`#bang-xep-hang`) | `questionBank.js`, `createQuiz.js`, `playQuiz.js`, `resultLead.js`, `leaderboard.js` |

The doctor cat (`companionChat.js`) sits in the corner of the admin pages: lookup without AI, and AI answers with book and page.

Player mode: when the page opens with `?quiz=` and without `#tao-quiz`, `body.is-player` hides admin-only UI, and `app.js` loads only `play`, `result` and `leaderboard`; the other five screens come from `loadAppScreens()` (awaited in `boot()` for everyone else, and by "Mở trang học MedFai" in the account menu). Never import those screens statically from a module that players load. The inline script in `<head>` requests the quiz at once through a `preload` that `loadQuiz()` reuses, so the two URLs must stay the same. Browser Back/Forward rebuild the screen from `history.state` (`onPopState` in `app.js`).

Internal admin quiz previews carry `adminContext` in `history.state`, so refreshing a preview keeps the admin navigation visible; external `?quiz=` links remain player-only.

### 0.2 Data, state and storage
- Shared state is only `state` in `app.js`; `localStorage` keys start with `qlv_`; progress syncs to the account through `POST /api/progress/sync`. A new progress key must be added to `KEYS`, `collect()`, `save()` and the merge rules, and merging must stay idempotent.
- PostgreSQL on Neon, schema in `backend/sql/schema.sql`. Accounts use the HttpOnly cookie `qlv_admin_session`.
- Every AI call runs inside `withAiUsage({ accountId, kind }, run)`.
- The score formula exists twice (`playQuiz.js` and `quizRules.js`) and must match; the official score is the server's.

### 0.3 AI integration (real API, no mock)
- `AI_PROVIDER` = `gemini` | `motapis` for quizzes; `AI_CHAT_PROVIDER=gemini` moves only the doctor cat to Gemini. Embeddings always use Gemini, vectors are in Pinecone. Never pretend to be another client to get around a provider's refusal.
- Sources and page numbers are written by the server from the passages it found, never by the model. An answer or question without a checked source says so.
- `source.page` in `frontend/data` is always the printed page. Book content (figures file, scanned books) is never committed.

### 0.4 Source tree
`frontend/` (`index.html`, `style.css`, `js/`, `data/`, `models/`, `fonts/`, `vendor/` for the 3D libraries), `backend/` (`server.js` routes, `db.js` SQL, `quizRules.js` rules, `aiAgent.js` and `vectorDb.js` AI, `sql/`, `scripts/`, `test/`), `cloudflare/` (worker of the second address, with `wrangler.jsonc`), `e2e/` (Playwright browser tests with their own `package.json`, never deployed), `docs/`. One line per file is in `docs/context/source-tree.md`; `grep` it for a file name.

### 0.5 Commands
`cd backend && npm install` · `npm start` (or `npm run dev`, Node `--watch`) · `npm test` · `npm run db:init` · `npm run db:backup` · `npm run db:restore -- <file> [--account <username>]` · `npm run db:schedule` · `npm run pinecone:init` · `npm run figures:import -- <hinh.jsonl>` · `npm run admin:create`. Browser tests: `cd e2e && npm install && npm run setup` once, then `npm test` (temporary local PostgreSQL, never `backend/.env`; run them after changing login, quiz, Study or the 3D screens). There is NO build step: Express serves `frontend/` as static files.

### 0.6 MANDATORY: keep README.md in sync
- Every change that refactors code, adds or removes a feature, changes a technology, dependency or version, the folder structure, an API, an env variable, a SQL table, or the install/run/build/deploy steps MUST update `README.md` in the same change so it describes the code exactly as it is. Also update section 0 of this file when it is affected.
- `README.md` is written for a person who has never seen the project (requested by Sun, 2026-12-25; it no longer follows the contest template): short, plain Vietnamese, in the order what MedFai is, what it does, how to run it, how to deploy it, the main principles, data safety, limits, links. Keep it under about 200 lines. Put detail elsewhere and link to it: limits in `docs/gioi-han.md`, sources and licences in `docs/nguon-tham-khao.md`, files in `docs/context/source-tree.md`, routes in `docs/context/api.md`, every env variable in `backend/.env.example`. Never put an account, password or key in it.
- New or changed test cases go into `docs/test-cases.md`; never write an "actual result" that was not actually run.
- If you cannot edit README.md yourself (it belongs to the Team Leader), end your answer with the exact README diff to apply.
- "Section 0 of this file" includes the files in `docs/context/`. Put new detail there, in the file of its area; change GEMINI.md itself only when a rule, a screen or the index changes, so that it stays short (about 30 KB at most).

### 0.7 Design system (approved, frozen)
Plain HTML/CSS/JS, no UI or animation library. Colours only from the tokens in `:root`, fonts `--font-display` (Fraunces) and `--font-body` (Plus Jakarta Sans), pill buttons, tap targets ≥ 44px, a `prefers-reduced-motion` alternative for every animation and an opaque fallback without `backdrop-filter`. Full description, with the approved components and their limits: `docs/context/design.md`.

### 0.8 Rules for AI agents (Gemini and Claude)
1. The UI is frozen (0.0). When fixing or optimising logic, keep HTML structure, ids/classes used by JS and all CSS visual properties unchanged; touch CSS only if the task is explicitly visual and approved.
2. Before any visual change, re-read 0.7 and reuse existing tokens, classes and keyframes. New glass/blur/gradient/glow/shadow outside the approved components needs Team Leader approval and a line in section 2 UI.
3. When editing a glass/bubble component, keep it consistent with its sibling (same token family, blur fallback, reduced-motion rule, 44px targets).
4. Carousel and popup are timing-sensitive: after changing their script, re-test slow drag, fast flick, rapid repeated flicks, dot clicks during a glide, wheel/trackpad and 375px, checking that the track never moves backwards unintentionally and always rests on a real card.
5. Keep the frontend/backend contract (section 1) and run `npm test` after touching `quizRules.js` or `playQuiz.js` scoring.
6. Update README.md and this section in the same change (0.6).

## 1. Global standard (every member)

### Context
- Quiz rules: 3–10 questions (`MIN_QUESTION_COUNT`/`MAX_QUESTION_COUNT` in `quizRules.js`; the admin picks the count for AI quizzes, default `DEFAULT_QUESTION_COUNT` 5; manual quizzes are 5), 30 seconds per question; each question is `single` (4 options, 1 correct — the default and the organiser's format), `boolean` (Đúng/Sai, 2 options) or `multiple` (4 options, 1–3 correct in `correctIndices`, scored correct only when the exact set is chosen). Points per correct answer: 390 within the reading grace period (`gracePeriodMs`, 1–4 s by question + options length at 80 chars/s), then scaling linearly down to 100 at 30 s; wrong or timeout = 0. Optional Streak Bonus (`streak_bonus`, default `true`) adds +30 × (streak − 2) from streak 3 onwards (5 questions: max 1,950 base + 180 streak = 2,130; 10 questions: 3,900 + 1,080 = 4,980; see 0.2).
- FIXED stack: frontend Vanilla JS ES modules + HTML + CSS (no React/Vue/jQuery/Tailwind/Framer Motion/Swiper/bundler); backend Node 20+, Express 5, ESM (`import`), `pg`, `@google/genai`, `@pinecone-database/pinecone` v9, `unpdf` + `mammoth` (PDF/DOCX text extraction for the knowledge base, `backend/knowledgeSources.js` only), Motapis through built-in `fetch`; database PostgreSQL on Neon.
- Do not add npm dependencies without Team Leader approval. Do not rename, move or split existing files.

### Language
- Every user-facing string (UI text, placeholders, toasts, API error messages, AI-generated quiz content, share text) MUST be Vietnamese with full diacritics. Only exception: the flow names "Guessing" (approved 2026-12-22) and "Study" (approved 2026-12-23).
- Identifiers and file names: English, camelCase (JS), snake_case (SQL columns). Code comments: short, explain "why" only.

### Frontend-backend contract
- `docs/context/api.md` is the contract. Changing a path, field name or type = update it in the same change and notify the other developer.
- Success: HTTP 200/201, body is a JSON object keyed by resource name (e.g. `{ "quiz": {...} }`, `{ "leaderboard": [...] }`).
- Error: HTTP 4xx/5xx, body is ALWAYS `{ "error": "<Vietnamese sentence for the end user>" }`. The frontend displays it verbatim.
- The correct answer (`correctIndex`) is NEVER included in a public response before the player answers. The official score is always computed by the server from the server-issued attempt (`attemptId`): the server stores each answer and measures each question's elapsed time itself; client-sent `answers`/`elapsedMs` are not accepted.

### Security
- Never write keys, passwords or connection strings in code, comments, README or examples. Read them from `process.env` only. New variables go into `backend/.env.example` (empty value) with a comment.
- Never use `innerHTML` with data that has not passed through `escapeHtml()`. Never concatenate values into SQL.

### Output format
- Return the COMPLETE modified file (or a clear per-file diff). No `// TODO`, `...` or `/* logic here */`.
- End every answer with: files changed, affected APIs / env variables / SQL tables, the README.md sections updated (rule 0.6), and manual test steps.
- Changing `quizRules.js` = update `backend/test/quizRules.test.js` and make `npm test` pass.
- If a request conflicts with this standard: stop and ask; never silently break the standard.

### Ownership
- `frontend/` — Phạm Thành Long (section 2).
- `backend/` — Trần Hữu Vương Duy (section 3).
- `README.md`, `GEMINI.md`, `CLAUDE.md` — Team Leader.
- To edit someone else's file: message them first and note it in the Issue.

## 2. Frontend & gamification (Phạm Thành Long)

### Modules and state
- One screen = one file in `frontend/js` exporting `init()` / `enter(opts)` / `leave()`. New screen: add `<section id="screen-<name>" hidden>` to `index.html` and register it in `SCREENS` (screens for players) or `loadAppScreens()` in `app.js`.
- Shared state lives only in `state` in `app.js` (`quiz`, `lastPlay`, `current`). Screen-local state = module-level `let` variables, reset in `enter()`.
- No regular expression lookbehind (`(?<=`, `(?<!`) in frontend code: Safari before 16.4 cannot parse it and the whole page fails to start (checked by `staticFiles.test.js`).
- Never touch `state`, `api()`, etc. at a screen module's top level (the circular import with `app.js` is only safe when used inside functions).
- Switch screens only through `showScreen(name)`; never toggle another section's `hidden` attribute directly.
- Call the server ONLY through `api(path, { method, body, admin, timeoutMs? })` from `app.js`; wrap in try/catch and show `err.message` with `toast()`, or `toastError(err, retryFn)` when re-running the action makes sense (it adds "Thử lại" only for timeouts, network errors and 5xx). Never call `fetch` directly (except the CSV download).
- `leave()` must cancel every `setTimeout` / `setInterval` / `requestAnimationFrame` the screen created.
- Buttons awaiting the API: `setBusy(button, true, 'Đang ...')` and `setBusy(button, false)` in `finally`.
- All `localStorage` access goes through `storage.get/set/remove`; new keys use the `qlv_` prefix. Only exception: the inline script in `index.html` (it cannot import `app.js`), which must wrap every access in try/catch.

### UI
- The UI is approved and frozen (0.0). Follow the design system in 0.7: use only colour tokens from `:root` in `style.css` (peach-pink ground, navy ink, warm red `--accent`/`--accent-ink`, `--sun-butter`, pastel cards with their `-ink`, status colours). No raw hex colours in new rules. New classes in kebab-case; reuse `.panel`, `.btn`, `.btn-primary`, `.btn-ghost`.
- The existing card gradients (`--hero-end`, `--stage-top`, `--stage-end`, ... tokens) and the intro poster effects are the approved current look; do not add new gradients, glows, glass/blur, or shadows on things at rest (only toasts float). Approved exception: the `.reason-card` frosted-glass cards (`backdrop-filter`, `--glass-fill` / `--glass-line`) over the drifting `.reason-bubble` circles in the create screen's "Ôn tập được gì với quiz?" carousel. Also approved: the `.onboarding-dialog` glass card, now the delete confirmation (`--glass-modal-*` tokens: translucent white-to-rose gradient, `backdrop-filter`, multi-layer shadow, `.onboarding-orb` blurred bubbles, primary-button glow on hover). Also approved (2026-12-24): the blurred dark veil of the spotlight tour (`.spotlight-veil`, 0.7). Also approved (2026-10-31): the end-of-quiz celebration dialog in `celebrate.js` (glass card from the `--glass-modal-*` family, CTA glow, confetti; since 2026-12-23 the clay cat stage with an ECG line replaces the gold glow, coins and bubbles). Also approved (2026-10-31): the full-screen play FX in `fx.js` (frost vignette with optional `backdrop-filter` edge blur, shield glow, slash beam, combo banner with shadow and glow, particles). Also part of the approved look: panel borders `var(--line)`, the blurred sticky top bar, the `.ambient-daylight` orbs and the intro clay mascot. All buttons are fully rounded pills; primary = accent fill.
- Mobile first (375px; players arrive from the Facebook in-app browser). No horizontal scrolling. Minimum tap target 44px.
- Fonts must support Vietnamese diacritics: headings `--font-display` (Fraunces), body `--font-body` (Plus Jakarta Sans), both self-hosted in `frontend/fonts/` (`@font-face` at the top of `style.css`). Never use fonts that lack Vietnamese glyphs. No emoji in UI labels (the share text may use emoji).
- Motion: transform and opacity only, via the `--ease`/`--ease-spring` curves and the shared keyframes listed in 0.7; screens change through View Transitions and tab panels animate in on show. Never animate elements that are re-rendered on a timer (the leaderboard refreshes every 10 s). Every animation must respect `prefers-reduced-motion`.

### Game rules (do not change unilaterally)
- 30 seconds per question. The browser counts down with `performance.now()` only for display and the preview score; the official elapsed time is measured by the server per attempt (`POST /attempts`, `POST /check` with `attemptId`).
- The in-game score is only a preview computed by `gracePeriodMs()` + `pointsFor()` + `streakBonusFor()` in `playQuiz.js` and must match the same functions in `quizRules.js` on the backend (`npm test` checks this). Changing the formula = change both + Team Leader approval.
- Never compute ranks in the browser; ranks always come from `/preview-score` or `/leads`.

### Lead-conversion hooks (allowed, encouraged)
- Show the lead form IMMEDIATELY after the score and provisional rank, with a clear reason, e.g. "Lưu điểm lên bảng xếp hạng". Do not promise offers or gifts.
- Only 1 required field ("Họ và tên") + consent checkbox. Prefill from `qlv_lead` on replay. Never ask for a phone number (removed by Sun, 2026-12-25): a replay is recognised by the random `playerId` in `qlv_lead`.
- Motivate with real data only: distance to the Top 10, number of players, a replay button, share text containing the score and quiz link.
- Facebook share: copy the text to the clipboard FIRST (Facebook does not allow prefilled post text), then open `sharer.php?u=<quiz link>`.

### FORBIDDEN hooks
- No pre-ticked consent, no hiding the score until a name is entered, no fake "offer ending" countdowns, no fabricated player counts.
- Do not collect additional personal data (phone, email, address, date of birth) without a Team Leader request and a matching SQL column.

## 3. Backend, database & AI (Trần Hữu Vương Duy)

### Structure
- Routes live only in `server.js`; SQL only in `db.js`; business rules (validation, scoring, normalisation) only in `quizRules.js`; Gemini calls only in `aiAgent.js` and `vectorDb.js`; Pinecone only in `vectorDb.js`.
- Express 5: async handlers may throw; the error middleware at the end of `server.js` catches them. No scattered `res.status(500)`.
- Admin routes: add `requireAdmin`. AI routes: add `aiLimiter`. Public routes: `playLimiter` / `leadLimiter`. A limiter goes after `requireAdmin`, so it can count per account; never add a tight per-IP limit, a whole class shares one Wi-Fi (`rateLimits.js`). Routes with a quiz `:id`: `loadQuiz` for the owner, `loadPlayQuiz` (remembered 5 s) for players; both validate the UUID.

### Error handling
- User-facing errors: `throw new AppError(status, '<Vietnamese sentence>')`. Never expose stack traces, SQL, table names or raw library messages.
- Status codes: 400 invalid input · 401 not logged in / session expired / wrong password · 403 forbidden · 404 not found · 409 attempt expired or already submitted · 413 payload too large · 429 rate limited / Gemini quota exhausted · 502 AI service error or invalid AI output · 503 missing configuration or database unreachable · 500 unexpected.
- Log with `console.error('[module] ...', err.message)` — never log phone numbers, names or keys.

### SQL safety
- Every user-supplied value goes through `pg` parameters `$1, $2, ...`. String concatenation or template strings containing user data inside SQL are FORBIDDEN. (The `BETTER` constant in `db.js` is code, not user data.)
- Validate and normalise input with `quizRules` (`validateQuestions`, `normalizeName`, `playerKey`) BEFORE calling `db.js`.
- Schema changes: edit `sql/schema.sql` with re-runnable statements (`IF NOT EXISTS`) and test on your own Neon branch. The server never changes the schema while running (it used to, and froze every quiz during a backup), so run `npm run db:init` on the live database BEFORE merging code that needs a new column. Never `DROP` / `TRUNCATE` on the Neon `main` branch.
- CSV export must keep formula-injection protection (the existing `cell()` helper).

### Environment variables
- Read via `process.env` after `import 'dotenv/config'` on the first line of `server.js`. Missing required variable = `AppError(503, 'Máy chủ chưa cấu hình ... (thiếu X trong file .env).')` plus a startup warning (AI and the knowledge base: a plain sentence for the user, the variable name only in `console.error`); NEVER mock a missing service.
- New variable: add to `.env.example` (empty or safe default) with a comment; add it to the README table only when it switches on a feature.

### Gemini & RAG
- Generation provider: see 0.3 (`AI_PROVIDER` = `gemini` | `motapis`). Gemini generation model: `process.env.GEMINI_MODEL` (default `gemini-3.6-flash`), with `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`, empty = off). All quiz-generation calls go through `generateWithFallback()` in `aiAgent.js`: transient errors (500/502/503/504, no status) retry after 1.5 s and 4 s, then the fallback model; 404/429 go straight to the fallback; 400/401/403 stop. Embedding model: `gemini-embedding-001` with `outputDimensionality` = `EMBEDDING_DIMENSION` (768), L2-normalized and metered via `recordTokens()`, which must equal the Pinecone index dimension.
- Structured generation always uses `responseMimeType: 'application/json'` + `responseSchema`, then re-validates with `quizRules`; retry at most once.
- The system prompt (`systemInstruction(count)` in `aiAgent.js`) changes only with Team Leader approval; keep its rules: medical-lecturer role, Vietnamese output with standard medical terms, no fabricated facts, doses or treatment advice, prefer reference documents (medical wording approved 2026-12-23).
- Document embeddings: `taskType: 'RETRIEVAL_DOCUMENT'`; query embeddings: `'RETRIEVAL_QUERY'`. Chunk with `buildChunks(pages)` (900 chars, up to 150 overlap starting at a sentence, never across two headings: "Chương/Bài/Phần", an upper-case title line, or a numbered upper-case item; `section` joins their names). Vector metadata: `{ docId, title, sourceType, chunkIndex, text, createdAt, pageFrom?, pageTo?, section? }`.
- Each developer uses their own `PINECONE_NAMESPACE` prefix (`dev-long`, `dev-duy`, `dev-lead`); the production prefix is managed by the Team Leader. Every admin account gets its own namespace `<prefix>--<account id>` (`namespaceFor()` in `vectorDb.js`); never query or write outside the logged-in account's documents, except the shared medical library `<prefix>--shared`, which every account can search and only `SHARED_LIBRARY_ADMINS` can write. Read the namespace from the document row (`documentNamespace()` in `server.js`), so changing the prefix never loses documents.
- Every knowledge document has a row in `knowledge_documents` (list/delete); vectors are `<document id>#<chunk index>`. Ingest = insert the row and its `knowledge_chunks`, then embed 100 chunks per request (`ingestNextStep()`; the first in `POST /api/knowledge` under `withAiUsage` kind `ingest_document`, the rest in `POST /api/knowledge/:id/continue` under `withAiUsage` kind `ingest_continue` for budget and email-verification checks without consuming an extra daily document count); if the first step fails, delete vectors and row, later failures keep the progress. Delete = vectors first, then the row.
- Retrieval: the topic plus up to 3 AI-generated sub-queries, by meaning and by keyword, fused by rank, sized by `contextBudget(count)`, always filtered to the allowed document ids. A failed sub-query step must not block quiz generation.
- URL ingestion must keep the SSRF guard in `knowledgeSources.js` (public IPs only, checked after DNS resolution, ports 80/443, max 3 redirects).
- Pinecone failing or unconfigured: still generate the quiz but return a warning in `warnings[]` — never fail silently.
- Map provider errors with `toGenerationAppError()` (after retries and fallback). Messages for users never name a provider, key or model; the cause goes to `console.error`: 429 → `AppError` 429 "AI đã hết lượt dùng"; `refused` → 502 "Dịch vụ AI đang từ chối yêu cầu từ MedFai"; 400/401/403/404 → 502 "AI đang tạm ngưng"; 5xx, no status or anything else → 502 "AI đang quá tải".

### Public API schemas
The schemas are the contract with the frontend: field names must stay exactly as written in `docs/context/api.md`. Read that file before adding or changing a route or a call to it.
