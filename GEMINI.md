# PROJECT STANDARD — quiz-lead-vibe2026 (mandatory)

You are a developer on a 3-person team. Your code is reviewed by the Team Leader with Claude before it is merged. Violating any rule below = change rejected.

Gemini CLI loads this file automatically, and Claude Code loads it through `CLAUDE.md`. When using Gemini on the web, paste this whole file at the top of the session, together with the real content of the files to be changed — never let the AI guess existing code.

## 0. Project context (current state of the code — keep in sync)

This section is the shared context memory for every AI working on the repo. It describes what the code does TODAY. If you change anything listed here, update this section and README.md in the same change (rule 0.6).

### 0.0 Project status (2026-10-30)
- **MedFai copy (approved 2026-12-23):** the product is now MedFai, a study platform for Vietnamese medical students. All UI text, sample topics, share text and the AI prompt use medical-study wording (giải phẫu, sinh lý, bệnh học, dược lý, lâm sàng); never bring back shop/fanpage/marketing/offer wording. Internal identifiers keep their old names (`qlv_*` keys, `leads_scores`, `fanpage-knowledge` namespace, `utm_source=lazifai`).
- Original problem (LaziFai): fanpages get many viewers but few contacts. LaziFai turns a product quiz into a reason for players to leave their name + phone voluntarily (consent box), and gives the shop owner plays, leads, lead rate and a CSV.
- **UI/UX is complete and approved by the Team Leader** (look, layout, motion and interactions). The visual design is FROZEN: future work is logic, backend, data, performance and docs. Do not change colours, fonts, sizes, spacing, radii, shadows, layout or animation feel unless the Team Leader explicitly asks for that exact change.
- Completed and stable: the 4 screens + intro/tour (0.1), draft → publish workflow with schedule, question image attachments (URL, uploaded compressed image, or Unsplash auto-search/picker via `UNSPLASH_ACCESS_KEY` with photographer attribution `imageCredit`), custom share hashtags (`hashtags`), configurable Streak Bonus (`streak_bonus`) and configurable Boosts toggle (`boosts_enabled`), 3 in-game Boosts (`freeze`, `shield`, `fifty`) with full-screen FX (`fx.js`) and combo explosions at streak 3/5, a Duolingo-style end-of-quiz celebration (`celebrate.js`: 60% threshold, calico cat SVG, gold glow, coin fly + count-up, confetti, Web Audio sounds with a sound toggle, answer review), server-issued attempts and server-side timing, play/lead counting and lead rate, AI generation with RAG context compression (Gemini or Motapis), the "Ôn tập được gì với quiz?" carousel (smooth momentum swipe, mouse drag, infinite loop), the glass "Xem hướng dẫn nhanh?" popup, skeletons, View Transitions, Back/Forward, player mode, AI and manual quizzes of 3–10 questions (admin picks the count for AI, or adds/removes questions in manual/draft editor), API timeouts with a "Thử lại" toast, quiz delete with a confirm dialog, low-power mode without `backdrop-filter`, 66 passing `node:test` tests.
- **MedFai exception (approved 2026-12-22):** the navigation is split into two flows, `Guessing | Quiz`, with the sub-nav `Tạo quiz | Quiz mặc định` inside Quiz. Work on these navigation elements and on the new Guessing and Quiz mặc định screens is allowed, reusing the tokens and components in 0.7; every other screen stays frozen.
- **Study (approved 2026-12-23):** a third flow `Study` sits between `Guessing` and `Quiz` (dock `Guessing | Study | Quiz`) with its own new screen (0.1 item 8). Its styles live only in style.css section 13 and reuse the tokens in 0.7.
- **Guessing games (requested by Sun, 2026-12-23):** Guessing now has three tabs, `Đoán bộ phận | Đoán bệnh | Khám phá`, on one detailed 3D body (0.1 item 7). Its styles are the Guessing blocks of style.css just before section 13 and reuse the tokens in 0.7.
- **Warm rose palette + doctor mascot (approved by Sun, 2026-12-23):** the cream/terracotta palette is replaced by a peach-pink ground, navy text and one warm red accent `#c81e3a` (selected nav items, tabs, primary buttons, key words); the calico cat now wears a white coat (`frontend/mascot-doctor.svg` on the intro and corner widget, layered clay version in `clayCat.js` for the end-of-quiz dialog, head-only `frontend/mascot-logo.svg` as top-bar logo and favicon). Values are in 0.7; the rest of the freeze still applies.
- The design system the frozen UI follows is in 0.7; the rules for AI agents working on it are in 0.8.

### 0.1 Business flow and screens
Product name shown to users: **MedFai** (made by **VIPER Studio**). It appears in the `<title>`, `og:title`, the top-bar logo (`img.brand-mark` = `mascot-logo.svg` + `brand-text` "Med<b>Fai</b> <small>VIPER</small>"), the intro poster word, the site credit, the play-screen `document.title` and the share hashtags `#MedFai #OnTapYKhoa`. `quiz-lead-vibe2026` remains only the internal repo/package identifier.

SPA served by Express from `frontend/`. Seven screens, one `<section id="screen-<name>">` each, switched only by `showScreen(name)` in `app.js`.

Three flows (`flowOf(name)` in `app.js`, mirrored to `body[data-flow]`): **Guessing** (screen `guessing`), **Study** (screen `study`) and **Quiz** (all other screens). The topbar dock shows `Guessing | Study | Quiz`; `#quiz-nav` under it shows `Danh sách quiz | Tạo quiz` (`bank` | `create`) only in the Quiz flow. `data-nav="quiz"` is not a screen: it reopens the last of `bank`/`create` (`lastQuizScreen`, default `bank`). Both navs are replaced by `Chơi | Bảng xếp hạng` in `body.is-player` mode.

Screens:

1. **Intro** (not a screen; inline script at the bottom of `index.html`): slide-to-unlock poster shown to admins once (`qlv_intro_seen`), skipped when the URL has `?quiz=` or the hash `#guessing` / `#study`. Also hosts the "Xem hướng dẫn nhanh?" glass popup (`#onboarding-modal`, focus trap, Esc closes) that shows once after the intro and opens the tour of the current page, same as the "Hướng dẫn" button (`tours` picked by `tourKeyNow()`: `study`, `guessing-parts`, `guessing-cases`, `guessing-explore`, `bank` (3 steps: Daily Quiz, bộ lọc & danh sách, tự tạo quiz), `quiz` = Đăng nhập → Nạp tài liệu ôn tập → Tạo quiz bằng AI → Chia sẻ link và theo dõi kết quả, each step opening its own tab; switching page closes the tour, switching a Guessing tab restarts it for that tab; the popover is placed next to the highlighted element by `placeTour()` and `.is-spotlight` only draws an outline; `qv_tour_prompted` in sessionStorage), the floating dock nav indicator, the mascot tips `#floating-companion` (on every admin page, tips per flow, drag or arrow keys to move, × hides it and `#companion-show` brings it back, saved in `qlv_companion`) and the reason-card carousel script. The inline script cannot import `app.js`, so it is the only place allowed to touch `localStorage`/`sessionStorage` directly.
2. **`bank` — Danh sách quiz** (`questionBank.js`, hash `#bo-cau-hoi`): first item of `#quiz-nav` and default screen of the Quiz flow (`lastQuizScreen = 'bank'`; `/` still opens `study` by default). VNOI-inspired public quiz directory backed by `GET /api/quizzes/public` (no login required): Daily Quiz spotlight card at top (auto-generated daily at 06:00 GMT+7 by AI, numbered from `2024-10-24`), search, specialty category filter tabs (`Tất cả | Daily Quiz | Giải phẫu | Sinh lý | Bệnh học | Dược lý | Lâm sàng | Tổng hợp`), sort radios (`Mới nhất | Nhiều lượt làm | Số câu`), table/cards showing title, category, question count, play count, `Làm bài` (opens embedded `Chơi thử` tab) and `BXH`, pagination, and a bottom CTA button (`Tự tạo quiz ngay →` → `create`). Not reachable in `body.is-player` mode.
3. **`create` — Tạo quiz** (`createQuiz.js`, hash `#tao-quiz`): admin login/register/logout in the top bar, service status dots from `/api/health`, a compact "Ôn tập được gì với quiz?" carousel beside the AI generate form inside the `ai` tab (`.ai-layout`; 4 reason cards, CSS `scroll-snap`, infinite loop via JS-made `aria-hidden`/`inert` clones on both ends with an invisible ±n-card `scrollLeft` shift, mouse drag-to-scroll and position dots computed from `scrollLeft` in the inline script; snap is switched off while gliding to a card), six tabs: `ai` "Tạo nhanh bằng AI" (topic, optional title, `#ai-count` "Số lượng câu hỏi" select 3–10, default 5; the submit label follows it, "Tạo N câu hỏi (Bản nháp)") → `POST /api/quizzes/generate` with `questionCount` (creates a `draft`); `manual` "Tự soạn" (3–10 question editors with add/remove buttons, default 5 + streak bonus toggle + boosts toggle + image attachment per question) → `POST /api/quizzes` (creates a `draft`); `knowledge` "Tài liệu ôn tập" → `/api/knowledge` (text / file base64 / URL, list, delete); `mine` "Quiz của tôi" → `GET /api/quizzes` (search, status filter tabs `all|draft|active|scheduled|expired`, 5/10/20 page size pill radios, pagination tabs, play count, lead count, lead rate, edit draft/schedule via `GET /api/quizzes/:id/detail` + `PUT /api/quizzes/:id`, copy link, play, leaderboard, CSV via direct `fetch`, search debounced 150 ms with `debounce()` from `app.js` (same query = no re-render), "Xoá" → `confirmDialog()` on `#confirm-modal` (reuses `.onboarding-backdrop`/`.onboarding-dialog`, `role="alertdialog"`, focus on "Huỷ", Tab cycles, Esc/backdrop cancel, closed by `leave()`) → `DELETE /api/quizzes/:id` (owner only, cascades plays/attempts/leads) → list updated without reload); `play` "Chơi thử" (`#panel-play`) — mounts `#play-workspace` right inside `create` for admin test-play (adds `#play-quick-picks` for open quizzes and stops timers/FX on tab switch); `leaderboard` "Bảng xếp hạng" (`#panel-leaderboard`, right next to `Chơi thử`) — mounts `#leaderboard-workspace` right inside `create` for admins (adds `#lb-quick-picks` for published quizzes and stops the 10 s refresh timer on tab switch). Both `.nav-btn[data-nav="play"]` and `.nav-btn[data-nav="leaderboard"]` are hidden on the admin topbar dock (`Guessing` | `Study` | `Quiz`), and kept on the player dock (`Chơi` | `Bảng xếp hạng`). After creating: draft editor (add/remove/edit every question of the quiz from 3 to 10, attach question images via URL or file upload, toggle `streak_bonus` and `boosts_enabled`, and set `starts_at`/`ends_at` before publishing; once `published`, questions are locked and only `starts_at`/`ends_at` can be updated or cloned into a new quiz).
4. **`play` — Chơi** (`playQuiz.js`): open by `/?quiz=<uuid>` (standalone `#screen-play` in `body.is-player` mode, where the topbar dock shows `Chơi` and `Bảng xếp hạng`) or embedded inside `create`'s `Chơi thử` tab (`#panel-play`) for admins via `playQuiz.mount(host)`. Intro → `POST /attempts` creates a server-side attempt → one question at a time, 30 s countdown via `requestAnimationFrame` + `performance.now()` (danger style at ≤ 5 s), a progress bar over the quiz's N questions (HUD "Câu hỏi i/N", intro "N câu hỏi"), Streak badge (`#streak-pill`) and 3 Boost buttons (`freeze` Đóng băng giờ, `shield` Giữ chuỗi, `fifty` Chém 50% sai via `POST /boost-fifty`) → `POST /check` per answer (server enforces order, records boost flags, and measures elapsed time; timeout sends `choice: null`) → feedback + explanation with lightweight motion → full-screen FX from `fx.js` (frost overlay while `freeze` is active, shield aura + ring, `fifty` screen slash + glitch + smoke on the removed options, "+X điểm chuỗi!" float, combo explosion + banner + soft shake at streak 3 and 5) → next question after 1.8 s (`NEXT_DELAY_MS`, equal to `NEXT_QUESTION_DELAY_MS` in `quizRules.js`: the server starts the next question's clock only after it) → after the last question sets `state.lastPlay` and shows `result`. Question types: `single` (4 options, 1 correct), `boolean` (2 options), `multiple` (4 options, 1–3 correct; pill and button say "Chọn tất cả đáp án đúng", ticks + "Xác nhận" with at least 1 pick, sent as `100 + bitmask`). A failed `/check` is retried twice (network/5xx only), then the question stays and a "Thử lại" button resends it; the server answers a repeated question idempotently. `qlv_last_play` is written on start and after every answer: F5 mid-game turns the start button into "Tiếp tục lượt chơi" and resumes the same attempt via `GET /attempts/:attemptId`; F5 on `result` restores `state.lastPlay` from it.
5. **`result` — Kết quả** (`resultLead.js`): `POST /preview-score` (official score, provisional rank) → `openCelebration()` from `celebrate.js` shows the end-of-quiz dialog once per `attemptId`, driven by `celebrationTier(correctCount, total)` (accuracy = correct / total × 100, `PASS_PERCENT` 60, `EXCELLENT_PERCENT` 80): ≥ 60% = an ECG line draws across `.celebrate-stage` while the clay cat peeks up, then pops up on the second heartbeat (`CAT_POP_MS` 1050), raises both paws with happy eyes, one `fx.confettiRain()` and an rAF score count-up with soft ticks (`COUNT_START_MS` 1250), title "Chúc mừng bạn!" (100%: "Xuất sắc! Điểm tuyệt đối!" + "Bậc Thầy Kiến Thức"); < 60% = the cat rises slowly, tilts its head and waves one paw, no confetti or count-up, a few quiet warm notes, "Cố gắng lên nào!" + "Đừng nản lòng, thử lại để đạt kết quả tốt hơn nhé!". Rating ≥ 80% "Xuất Sắc!", 60–79% "Tuyệt Vời!", < 60% "Cố Gắng Lần Sau!". Three slide-up stat cards: "Điểm thưởng XP" (= official score, no separate XP system), "Độ chính xác" (highlighted), "Thời gian làm bài". Buttons: "Tiếp tục" closes and focuses `#lead-name`, "Làm lại" → `showScreen('play')`, "Xem đáp án" shows a per-question review inside the dialog (only when every `state.lastPlay.answers[i]` has `correctIndices`, i.e. not after F5); sound toggle saved in `qlv_sound`; Esc closes (or leaves the review); focus trapped; `leave()` closes it and clears the FX) → lead form (Họ tên, Số điện thoại, consent unticked by default, prefilled from `qlv_lead`) → `POST /leads` → saves `qlv_lead` + `qlv_history` (also on failure, with `synced: false`) → share box (copy text; Facebook = copy then open `sharer.php?u=`).
6. **`leaderboard` — Bảng xếp hạng** (`leaderboard.js`, hash `#bang-xep-hang`): standalone `#screen-leaderboard` in `body.is-player` mode or embedded inside `create`'s `Bảng xếp hạng` tab (`#panel-leaderboard`) for admins via `leaderboard.mount(host)`. `GET /leaderboard`, Top 10, own row marked "(bạn)" by comparing the masked phone with `qlv_lead.phone`, refresh every 10 s with `setTimeout`, paused while the tab is hidden.
7. **`guessing` — Guessing** (hash `#guessing`): three tabs (`#guess-tabs`) on one 3D body. `guessing.js` owns the viewer, the tabs and Explore; the games never touch Three.js and only use the `stage.viewer` API of `bodyViewer3d.js`. **`parts` — Đoán bộ phận** (`partGame.js`, `data/guess-parts.json`): 4 sets / 49 questions + "Trộn tất cả", up to `roundSize` (10) random questions per round, answered by clicking the model: 2 clicks per question, 100 / 50 points, hint −30, "Ẩn bớt" hides a covering part, "Tách rời" explodes; hover never reveals names. **`cases` — Đoán bệnh** (`caseGame.js`, `data/guess-cases.json`): a vertical roller (`#layer-roller`, wheel, drag, swipe, click, arrow keys) changes among 6 layers; each clue is a marker projected on the model; at least 1 clue unlocks guessing, 2 guesses, 200 / 100 points + 50 per clue, up to 3 stars, solved cases become cards. Both games end in `openCelebration()`; scores are local only and never reach the server. **`explore` — Khám phá**: layer toggles and solo, skin opacity, exploded view, search, camera presets, male/female (the games always use the male body). `bodyViewer3d.js` loads `frontend/models/body-<sex>.glb` (about 1.5 M triangles, 8 to 9 MB, vertex colours with baked ambient occlusion, no textures), renders on demand, and `dispose()` calls `forceContextLoss()`; a session token drops stale loads when tabs or screens switch quickly. Joints are not in the GLB: the viewer adds small balls at the `open-anatomy-3d` catalog anchors. Three.js still comes from jsDelivr through the `importmap`; attribution is shown under the viewport. Not reachable in `body.is-player` mode.
8. **`study` — Study** (`study.js` + `studyBody3d.js`, hash `#study`): learning roadmap of 10 stages / 66 lessons rendered from `frontend/data/study-roadmap.json` (spine + side branches, SVG connectors measured from the DOM, one column at ≤ 640px), search without diacritics, level and topic pills, status `Chưa học / Đang học / Đã nắm` in `qlv_study_progress`, lesson panel (overview, location, function, landmarks, one self-check question; bottom sheet at ≤ 920px). `frontend/data/study-mesh-map.json` maps every lesson id to `{ layers, meshes, view, sex? }`: opening a lesson frames and highlights its meshes and ghosts the rest; clicking a mesh opens the lesson with the fewest meshes containing it. "Tạo quiz chủ đề này" pre-fills `#ai-topic` only when it is empty or was filled by Study. `studyBody3d.js` is imported dynamically in `enter()` and is a thin adapter over the shared `bodyViewer3d.js` (same `frontend/models/` bodies as Guessing since 2026-12-23): studied meshes are solid with the light `focus` mark, the other layers are X-ray ghosts that stay clickable (except the skin), and `bottomBar` keeps the view buttons off the body. Rendering is on demand and `leave()` disposes it (`forceContextLoss()`). The roadmap keeps working when WebGL, the CDN or the model fails. Not reachable in `body.is-player` mode.

Player mode: when the page opens with `?quiz=` and without `#tao-quiz`, `body.is-player` hides admin-only UI. Browser Back/Forward rebuild the screen from `history.state` (`onPopState` in `app.js`).

Internal admin quiz previews carry `adminContext` in `history.state`, so refreshing a preview keeps the admin navigation visible; external `?quiz=` links remain player-only.

### 0.2 Data, state and storage
- `state` in `app.js`: `quiz` (public quiz `{ id, title, topic, timeLimitSeconds, streakBonus?, boostsEnabled?, hashtags?, questions: [{ questionType, question, options, imageUrl?, imageCredit? }] }`), `lastPlay` (`{ quizId, playId, attemptId, answers: [{ choice, elapsedMs, freeze?, shield?, fifty?, correct?, correctIndices?, explanation? }], localScore }`; the server only trusts `attemptId`, `answers` is the local preview; `correct`/`correctIndices`/`explanation` are copied from each `/check` response for the "Xem đáp án" review), `current` (screen name).
- Screen-local state: `playQuiz.js` → `index, answers, score, streak, startedAt, currentGraceMs, rafId, locked, nextTimer, retryTimer, playId, attemptId, selectedMulti, startLabel, boostsUsed, activeBoosts, frozenElapsedMs`; `resultLead.js` → `displayedScore`; `leaderboard.js` → `timer`; `createQuiz.js` → `adminSession, lastCreated, aiStepTimer, myQuizzes, mineFilter` (`{ query, status, pageSize, page }`).
- localStorage (via `storage` in `app.js`, JSON-encoded): `qlv_lead` = `{ fullName, phone }`; `qlv_history` = up to 50 × `{ quizId, quizTitle, score, synced, at }`; `qlv_last_quiz` = quiz id string; `qlv_last_play` = `{ quizId, attemptId, completed, localScore }` (via `saveLastPlay`/`readLastPlay` in `app.js`); `qlv_intro_seen` = `true` (inline script); `qlv_companion` = `{ hidden, rx, ry }` (mascot visibility and position as 0..1 ratios, inline script); `qlv_study_progress` = `{ [lessonId]: 'learning'|'known' }` (absent = not started, `study.js`); `qlv_guess_best` = `{ [setId]: { score, correctCount, total } }` (`partGame.js`; `tron-hop` = mixed); `qlv_guess_cases` = `{ [caseId]: { score, stars } }` (`caseGame.js`); `qlv_sound` = `true|false` (end-of-quiz sound toggle, `celebrate.js`, default on). sessionStorage: `qv_tour_prompted` (inline script).
- Admin session: HttpOnly cookie `qlv_admin_session` (7 days, `SameSite=Strict`, `Secure` when HTTPS or `NODE_ENV=production`); the DB stores only its SHA-256.
- PostgreSQL tables (`backend/sql/schema.sql`): `admin_accounts`, `admin_sessions`, `quizzes` (`questions` JSONB = 3–10 × `{ questionType, question, options, correctIndex, correctIndices?, explanation, imageUrl?, imageCredit?, sources? }`, `source` `manual|ai`, `rag_used`, `streak_bonus`, `boosts_enabled`, `hashtags`, `category`, `is_public` default `true`, `daily_date` unique partial index, `daily_number`, `owner_id`, `status` `draft|published`, `starts_at`, `ends_at`, `updated_at`), `knowledge_documents`, `quiz_attempts` (server-issued attempt, ordered answers and question timing), `leads_scores` (unique `(quiz_id, phone)`, best result kept, `play_count`), `quiz_plays` (one row per finished play, id = server-issued attempt id).
- Scoring: `gracePeriodMs(question)` = `1000..4000` ms (`80` chars/s) based on question + options character length; `pointsFor(isCorrect, elapsedMs, question)` = `390` within `gracePeriodMs`, then linearly scales down to `100` at 30 s (`0` if wrong/timeout). `streakBonusFor(streak, enabled)` = `+30 × (streak − 2)` from streak 3 (`+30`, `+60`, `+90`, … `+240` at streak 10) when `streak_bonus` is enabled. Boosts: `freeze` grants full `390` base points on a correct answer; `shield` preserves `streak` once on a wrong/timeout answer; `fifty` eliminates 2 wrong options on `single` questions. `computeScore()` clamps `elapsedMs` to 0–30000, counts a timeout as 30 s, returns `{ score, correctCount, completionTime (seconds, 2 decimals) }`. Ranking: `score DESC, completion_time ASC`.

### 0.3 AI integration (real API, no mock)
- `POST /api/quizzes/generate` (`requireAdmin`, `aiLimiter` 6/min) → `normalizeQuestionCount(req.body.questionCount)` (3–10; missing or invalid = 5) → `generateQuiz(topic, { ownerId, documentCount, questionCount })` in `aiAgent.js`.
- Generation provider (`AI_PROVIDER`): `gemini` or `motapis`; when unset, `motapis` if `MOTAPIS_API_KEY` exists, else `gemini`. Motapis = OpenAI-compatible `POST <MOTAPIS_BASE_URL>/chat/completions` called with Node's built-in `fetch` (no SDK), model `MOTAPIS_MODEL` (code default `claude-sonnet-4-6`), optional `MOTAPIS_FALLBACK_MODEL`, `response_format: json_object`, same retry/fallback rules. Embeddings and the sub-query step always use Gemini (`GEMINI_API_KEY`); with Motapis the sub-query step fails silently and retrieval uses the topic only. `/api/health` reports `ai: { ok, provider, model?, message? }`.
- Steps: `retrieveContexts()` (warns instead of failing when Pinecone is missing, the account has no documents, nothing matches, or Pinecone errors) → `expandQueries()` (≤ 3 sub-queries, `temperature` 0.3, failure = topic only) → `searchContext()` in `vectorDb.js` (top 8 per query, `RAG_MIN_SCORE`, ≤ 2 chunks per document, ≤ 6 contexts) → `buildPrompt()` (numbered `[n] title\ntext` references + "Hãy soạn quiz ĐÚNG N câu về chủ đề: ..." + the per-type counts from `questionTypeMix(N)` + the literal `JSON_SHAPE` skeleton, because Motapis gets no schema and otherwise invents keys such as `quizTitle`) → `generateWithFallback()` (Gemini) or `generateWithMotapis()` with `systemInstruction(N)`, `quizSchema(N)`, `temperature` 0.7 (Motapis `max_tokens` = max(2000, 600 × N)) → `attachSources()` maps `sourceRefs` to document titles → `validateTitle` + `validateQuestions(questions, { count: N })` + `missingQuestionTypes()` (all 3 types required) → one retry on invalid output → `AppError(502)`.
- `quizSchema(N)`: `{ title, questions[N]: { questionType (enum single|boolean|multiple), question, options[2-4], correctIndex, correctIndices, explanation, sourceRefs: integer[] } }`. `questionTypeMix(N)` in `quizRules.js`: every type at least once, boolean and multiple ≈ 20% each (3 → 1/1/1, 5 → 3/1/1, 8 → 4/2/2, 10 → 6/2/2). A multiple question without at least 1 `correctIndices` fails validation (one AI retry) instead of getting an invented answer key. `normalizeQuizShape` accepts `quizTitle`/`name` for `title` and `items` for `questions`.
- Response: `201 { quiz, sources, warnings }`. There is no mock mode: a missing key for the selected provider (`GEMINI_API_KEY` / `MOTAPIS_API_KEY`) returns `AppError(503)`, and manual creation keeps working.

### 0.4 Source tree
```text
frontend/index.html        SPA shell, intro/tour/dock inline script, 7 screen sections (guessing, study, bank, create, play, result, leaderboard)
frontend/style.css         design tokens in :root, components, keyframes
frontend/mascot-logo.svg   cat head on a rose tile (top-bar logo, favicon)
frontend/mascot-doctor.svg calico cat in a white coat (intro poster + corner widget; waves 6 times, still under reduced motion)
frontend/js/app.js         state, $, escapeHtml, storage, toast (optional action button), toastError, api (AbortController timeout), debounce, copyText, setBusy, quizUrl, parseQuizId, formatSeconds, loadQuiz, showScreen, boot
frontend/js/guessing.js    Guessing screen (#guessing): tabs, viewer lifecycle (lazy import in enter(), disposal in leave()), Explore tab
frontend/js/partGame.js    game "Đoán bộ phận": rounds, scoring, hints, question list
frontend/js/caseGame.js    game "Đoán bệnh": layer roller, clue markers, diagnosis, case cards
frontend/js/bodyViewer3d.js 3D viewer shared by Guessing and Study (dynamically imported): lighting, layers, X-ray ghosts, picking, marks, camera; render on demand
frontend/js/anatomyVi.js   Vietnamese anatomical dictionary & search helper for all 147 open-anatomy-3d structures (lazy-imported by guessing.js, imported by bodyViewer3d.js, also used by study.js for search and layer labels)
frontend/js/study.js       Study screen (#study): roadmap, filters, progress, lesson panel, two-way link with the 3D body
frontend/js/studyBody3d.js Study adapter over bodyViewer3d.js (lesson map -> layers, ghosts, focus, view), dynamically imported by study.js
frontend/data/             study-roadmap.json (lesson content), study-mesh-map.json (lesson id <-> mesh keys), checked by studyData.test.js; guess-parts.json (question sets), guess-cases.json (roller layers + cases), checked by guessData.test.js
frontend/models/           body-male.glb, body-female.glb (shared by Guessing and Study), ATTRIBUTION.md (sources, licences, changes)
frontend/js/questionBank.js VNOI-style public quiz list (#bo-cau-hoi, first & default in Quiz flow): Daily Quiz card, search, category filters, sort, table/cards, pagination, bottom create CTA
frontend/js/createQuiz.js  admin session, 6 tabs (AI, manual, knowledge, mine, embedded play & leaderboard), manual editors, AI generate (3–10 questions), isPublic (default true) & category controls, knowledge base, my quizzes, CSV
frontend/js/playQuiz.js    countdown, /check, preview pointsFor, streak bonus, 3 boosts (standalone or mounted in create)
frontend/js/fx.js          full-screen play FX: fixed overlay #fx-layer, screen shake, frost/shield/slash, combo burst, floating points, confettiRain; clearFx() on leave()
frontend/js/celebrate.js   end-of-quiz dialog (60% threshold): clay cat stage with ECG line, synthesised Web Audio score (scoreVictory, scoreEncourage), answer review; accuracyOf, celebrationTier, isSoundOn, openCelebration, closeCelebration
frontend/js/clayCat.js      layered inline SVG of the clay doctor cat; parts are moved by the clay-* keyframes in style.css
frontend/js/resultLead.js  preview-score, lead form, local history, share
frontend/js/leaderboard.js Top 10 with 10 s refresh (standalone or mounted in create)
backend/server.js          all routes, cookie auth, rate limiters, static files, error middleware
backend/db.js              all SQL
backend/quizRules.js       validation, scoring, streak & boost logic, phone/name normalisation, toPublicQuiz
backend/aiAgent.js         Gemini/Motapis generation, retries, fallback, error mapping
backend/vectorDb.js        embeddings, chunking, Pinecone ingest/delete/search
backend/knowledgeSources.js PDF/DOCX/TXT/MD/URL text extraction, SSRF guard
backend/errors.js          AppError
backend/sql/schema.sql     re-runnable DDL
backend/scripts/           initDb.js, initPinecone.js, createAdmin.js
backend/test/              node:test suites (npm test): quizRules.test.js, unsplash.test.js, studyData.test.js, guessData.test.js
TESTING.md                 the 6 mandatory Board A test cases (run for real)
docs/test-cases.md         full competition test table
docs/minh-chung-ai.md      AI-usage evidence (1 page): 3 real try → fix → re-test rounds + table of 5 images
docs/minh-chung-ai/        the 5 evidence screenshots (PNG)
docs/architecture/         architecture.json rendered by CI (Archify)
```

### 0.5 Commands
`cd backend && npm install` · `npm start` (or `npm run dev`, Node `--watch`) · `npm test` · `npm run db:init` · `npm run pinecone:init` · `npm run admin:create`. There is NO build step: Express serves `frontend/` as static files.

### 0.6 MANDATORY: keep README.md in sync
- Every change that refactors code, adds or removes a feature, changes a technology, dependency or version, the folder structure, an API, an env variable, a SQL table, or the install/run/build/deploy steps MUST update `README.md` in the same change so it describes the code exactly as it is. Also update section 0 of this file when it is affected.
- `README.md` follows the Vibe Coding 2026 organiser template and keeps its 12 numbered sections in this order: 1 Thông tin chung · 2 Tính năng chính · 3 Công nghệ sử dụng · 4 Tích hợp AI · 5 Cài đặt và chạy local · 6 Cấu trúc thư mục (with the API table and DB tables) · 7 Truy cập và phân quyền · 8 Giới hạn hiện tại · 9 Nguồn tham khảo · 10 Minh chứng dùng AI · 11 Bảng kiểm thử · 12 Hồ sơ bàn giao. Do not remove sections or the `<...>` placeholders the team still has to fill in.
- New or changed test cases go into `docs/test-cases.md`; never write an "actual result" that was not actually run.
- If you cannot edit README.md yourself (it belongs to the Team Leader), end your answer with the exact README diff to apply.

### 0.7 Design system (approved, frozen)
- **Stack**: plain HTML/CSS/JS ES modules. No Tailwind, CSS Modules, Framer Motion, Swiper or any UI/animation library. Motion = CSS `@keyframes` + transitions, View Transitions API for screen changes, `requestAnimationFrame` for the countdown and the carousel glide.
- **Theme "Editorial Daylight", warm rose palette**: peach-pink ground (`--bg` #fff4ec, `--bg-warm` #ffeadb, `--surface-2` #fee2e2, `--surface` translucent white, `--surface-solid`), navy ink (`--text` #0f3b66, `--muted` #3f6285), one warm red accent (`--accent` = `--accent-ink` #c81e3a, AA on `--surface-2`; `--accent-light` #fca5a5; errors keep the separate `--bad` #b91c1c and always carry text). 60-30-10: peach-pink ground, white cards + navy text, accent only for selected items, primary actions and key words. `--sun-butter` stays for the logo letter, timer and rewards; pastel cards (`--lilac`, `--lime`, `--peach` + `-ink`), status `--good`/`--bad`/`--warn`. Selected state everywhere (dock, `.quiz-nav`, `.tab`, `.kb-mode`, filter pills) = `--accent` fill + `--on-ink` text. Every colour is a token in `:root` of `frontend/style.css` (only exception: the asset `mascot-doctor.svg`); new rules reference tokens only.
- **Fonts**: `--font-display` Fraunces (serif headings, italic accent words in `--accent`), `--font-body` Plus Jakarta Sans (body, buttons). Both have Vietnamese glyphs.
- **Shapes**: panels radius `--radius` 26px with `1px solid var(--line)`; all buttons are full pills (`.btn`, `.btn-primary` accent fill → navy on hover, `.btn-ghost`); tap targets ≥ 44px; press feedback `scale(0.97)` in `--press` (140ms).
- **Background**: `.ambient-daylight` (3 blurred `--orb-*` circles + dot grid) behind a sticky blurred top bar; per-card gradients use the `--hero-end`, `--stage-*`, `--strategy-*`, `--intro-end`, `--lead-end`, `--butter-bg` tokens.
- **Glass & bubble components (approved)**:
  - `.reason-card` carousel cards: `--glass-fill`/`--glass-line`, `backdrop-filter: blur(10px) saturate(150%)`, drifting `.reason-bubble` circles behind (paused while the track moves), on a panel gradient from `--strategy-top` (light rose) to `--strategy-end` (peach) with navy title, accent active dot and white other dots; bubbles drift with `reason-drift` and the number badges pulse with `heartbeat` (both off under reduced motion).
  - `.onboarding-dialog` popup: white-to-rose glass gradient `--glass-modal-top/bottom`, 1px `--glass-modal-line` + top shine line, `blur(22px) saturate(160%)`, radius 32px, `--glass-modal-shadow` (multi-layer, faint accent red), two `.onboarding-orb` bubbles (red + butter), entrance `modal-pop` (scale 0.95 → 1 with `--ease-spring`), buttons lift 2px on hover and the primary glows (`--glass-btn-glow`).
  - Both have an opaque `@supports not (backdrop-filter)` fallback.
- **Motion**: `--ease` (out-expo), `--ease-spring`; shared keyframes `rise`, `fade`, `pop`, `shake`, `nudge`, `bubble-float`, `modal-pop`, `skeleton-pulse`, view-transition `vt-in/out(-back)`. Every animation has a `prefers-reduced-motion` alternative (fade or none). Never animate content re-rendered on a timer.
- **Carousel behaviour** (inline script, `#reason-track`): auto-advances one card every 4.5 s while fully on screen, pauses on hover/focus or a hidden tab, stops for good after any pointer, wheel or key input in the panel, never runs under reduced motion; native touch/trackpad scroll + `scroll-snap`; mouse drag coalesced per frame; release target = position + velocity × 180 ms; glide is one cancellable rAF tween whose start speed matches the hand; snap is disabled (`.is-settling`/`.is-dragging`) while the script moves the track; infinite loop = JS clones of all cards on both ends (`aria-hidden`, `inert`) plus an invisible ±n-card `scrollLeft` shift; dots always show the logical card 1–4.
- **Full-screen play FX** (`frontend/js/fx.js`, `.fx-*` in style.css section 9, tokens `--z-fx`, `--fx-*`): one fixed `#fx-layer` (`inset: 0`, `pointer-events: none`, `z-index: var(--z-fx)` 9999, safe-area padding) created on demand; effects are short-lived DOM nodes removed by tracked timers, transform/opacity only, `will-change`, particle count reduced on small screens / ≤ 4 CPU cores. Screen shake (`screen-shake`, `screen-shake-strong`) is applied to `#gesture-workspace`, never to `body`. Combo banner text is Vietnamese, no emoji. Reduced motion: no particles, rings, slash or shake; frost, banner and floats only fade.
- **End-of-quiz celebration** (also used by the Guessing games through the optional `passed` and `labels` of `openCelebration()`; without them it behaves as before) (`frontend/js/celebrate.js`, style.css section 10, tokens `--z-celebrate` 9450 (below toasts and `#fx-layer`)): glass dialog reusing the `--glass-modal-*` tokens. Top of the card is `.celebrate-stage` (184px, 140px on short screens) with `.celebrate-ecg` (line revealed by transforms) and the clay cat from `clayCat.js`: stacked SVG layers (`.clay-tail/-torso/-heart/-arm-left/-arm-right/-head/-eyes/-eyes-happy`) coloured by `--cat-*` tokens and moved with `clay-*` keyframes (transform/opacity only, so SVG filters are rasterised once). Effects are deliberately few: ECG, one squash-and-stretch pop, one confetti pass, score count-up; do not add glows, rays, hearts, coins or fireworks back. Sound is synthesised (no audio files): heartbeat, pop, mallet melody over a soft pad and count-up ticks through a compressor and a small reverb; `scoreVictory`/`scoreEncourage` take any audio context, so they can be rendered with `OfflineAudioContext` to check the peak. `.is-encourage` = slow rise, head tilt, one-paw wave. Reduced motion: finished ECG line and still cat, no confetti or count-up; dialog only fades. "Điểm thưởng XP" is only a label for the official score: never invent a separate XP number.
- **Network & a11y helpers**: `api()` aborts after 15 s (60 s for `POST /api/quizzes/generate` and `POST /api/knowledge`) and throws an `Error` with `retryable` (+ `timeout`) so `toastError(err, retry)` adds a "Thử lại" pill (`.toast-action`, 44px) for timeouts, network errors and 5xx. Lead form errors set `aria-invalid="true"` + `aria-describedby="lead-error"` and focus the first invalid field; editing it clears the state.
- **Custom select** (`createQuiz.js` "Ô chọn tuỳ biến", style.css section 10b): `#ai-count` and every `.q-type-select` are wrapped by `enhanceSelect()` (a `MutationObserver` on `#screen-create` also wraps selects re-rendered by the editors). Markup: `.cselect` > `button.cselect-trigger` (`aria-haspopup="listbox"`, `aria-expanded`, `aria-label` = name + value) + the original `<select>` kept as `.cselect-native` (visually hidden, `tabindex=-1`, `aria-hidden`) + `ul.cselect-list[role=listbox]` (`aria-activedescendant`, options `aria-selected`). Choosing sets `select.selectedIndex` and dispatches `input` + `change`, so existing listeners and `.value` reads are unchanged. Keys: ArrowUp/Down, Home/End, PageUp/Down, Enter/Space, Esc (focus back to the button), Tab closes; outside `pointerdown` closes; opens upward when there is no room below; `leave()` closes it. Never style a native dropdown list again: add new selects to `CUSTOM_SELECT`.
- **Dock indicator**: `#dock-indicator` animates only `transform` (FLIP in the inline script: width set once per nav change, start at `scaleX(old/new)`, transition to `scaleX(1)`); resize is coalesced with `requestAnimationFrame` and snaps without animation.
- **Low-power mode** (style.css section 11): an inline script in `<head>` adds `html.is-low-power` when `hardwareConcurrency ≤ 4`, `deviceMemory ≤ 2` or `saveData`; it turns off every `backdrop-filter` (top bar, reason cards, onboarding/confirm popup, celebration, frost edge) with opaque fallbacks, and `fx.js` reads the same class to reduce particles.
- **Layout**: mobile first (375px, Facebook in-app browser), no horizontal page scroll; create screen = hero + tabs, `ai` tab is a 2-column `.ai-layout` (form | carousel) that stacks below 920px.

### 0.8 Rules for AI agents (Gemini and Claude)
1. The UI is frozen (0.0). When fixing or optimising logic, keep HTML structure, ids/classes used by JS and all CSS visual properties unchanged; touch CSS only if the task is explicitly visual and approved.
2. Before any visual change, re-read 0.7 and reuse existing tokens, classes and keyframes. New glass/blur/gradient/glow/shadow outside the approved components needs Team Leader approval and a line in section 2 UI.
3. When editing a glass/bubble component, keep it consistent with its sibling (same token family, blur fallback, reduced-motion rule, 44px targets).
4. Carousel and popup are timing-sensitive: after changing their script, re-test slow drag, fast flick, rapid repeated flicks, dot clicks during a glide, wheel/trackpad and 375px, checking that the track never moves backwards unintentionally and always rests on a real card.
5. Keep the frontend/backend contract (section 1) and run `npm test` after touching `quizRules.js` or `playQuiz.js` scoring.
6. Update README.md and this section in the same change (0.6).

## 1. Global standard (every member)

### Context
- Problem 3: lead-generation quiz minigame for social media fanpages. 3–10 questions (`MIN_QUESTION_COUNT`/`MAX_QUESTION_COUNT` in `quizRules.js`; the admin picks the count for AI quizzes, default `DEFAULT_QUESTION_COUNT` 5; manual quizzes are 5), 30 seconds per question; each question is `single` (4 options, 1 correct — the default and the organiser's format), `boolean` (Đúng/Sai, 2 options) or `multiple` (4 options, 1–3 correct in `correctIndices`, scored correct only when the exact set is chosen). Points per correct answer: 390 within the reading grace period (`gracePeriodMs`, 1–4 s by question + options length at 80 chars/s), then scaling linearly down to 100 at 30 s; wrong or timeout = 0. Optional Streak Bonus (`streak_bonus`, default `true`) adds +30 × (streak − 2) from streak 3 onwards (5 questions: max 1,950 base + 180 streak = 2,130; 10 questions: 3,900 + 1,080 = 4,980; see 0.2).
- FIXED stack: frontend Vanilla JS ES modules + HTML + CSS (no React/Vue/jQuery/Tailwind/Framer Motion/Swiper/bundler); backend Node 20+, Express 5, ESM (`import`), `pg`, `@google/genai`, `@pinecone-database/pinecone` v9, `unpdf` + `mammoth` (PDF/DOCX text extraction for the knowledge base, `backend/knowledgeSources.js` only), Motapis through built-in `fetch`; database PostgreSQL on Neon.
- Do not add npm dependencies without Team Leader approval. Do not rename, move or split existing files.

### Language
- Every user-facing string (UI text, placeholders, toasts, API error messages, AI-generated quiz content, share text) MUST be Vietnamese with full diacritics. Only exception: the flow names "Guessing" (approved 2026-12-22) and "Study" (approved 2026-12-23).
- Identifiers and file names: English, camelCase (JS), snake_case (SQL columns). Code comments: short, explain "why" only.

### Frontend-backend contract
- The API table in README.md (section 6) is the contract. Changing a path, field name or type = update README in the same change and notify the other developer.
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
- One screen = one file in `frontend/js` exporting `init()` / `enter(opts)` / `leave()`. New screen: add `<section id="screen-<name>" hidden>` to `index.html` and register it in `SCREENS` in `app.js`.
- Shared state lives only in `state` in `app.js` (`quiz`, `lastPlay`, `current`). Screen-local state = module-level `let` variables, reset in `enter()`.
- Never touch `state`, `api()`, etc. at a screen module's top level (the circular import with `app.js` is only safe when used inside functions).
- Switch screens only through `showScreen(name)`; never toggle another section's `hidden` attribute directly.
- Call the server ONLY through `api(path, { method, body, admin, timeoutMs? })` from `app.js`; wrap in try/catch and show `err.message` with `toast()`, or `toastError(err, retryFn)` when re-running the action makes sense (it adds "Thử lại" only for timeouts, network errors and 5xx). Never call `fetch` directly (except the CSV download).
- `leave()` must cancel every `setTimeout` / `setInterval` / `requestAnimationFrame` the screen created.
- Buttons awaiting the API: `setBusy(button, true, 'Đang ...')` and `setBusy(button, false)` in `finally`.
- All `localStorage` access goes through `storage.get/set/remove`; new keys use the `qlv_` prefix. Only exception: the inline script in `index.html` (it cannot import `app.js`), which must wrap every access in try/catch.

### UI
- The UI is approved and frozen (0.0). Follow the design system in 0.7: use only colour tokens from `:root` in `style.css` (peach-pink ground, navy ink, warm red `--accent`/`--accent-ink`, `--sun-butter`, pastel cards with their `-ink`, status colours). No raw hex colours in new rules. New classes in kebab-case; reuse `.panel`, `.btn`, `.btn-primary`, `.btn-ghost`.
- The existing card gradients (`--hero-end`, `--stage-top`, `--stage-end`, ... tokens) and the intro poster effects are the approved current look; do not add new gradients, glows, glass/blur, or shadows on things at rest (only toasts float). Approved exception: the `.reason-card` frosted-glass cards (`backdrop-filter`, `--glass-fill` / `--glass-line`) over the drifting `.reason-bubble` circles in the create screen's "Ôn tập được gì với quiz?" carousel. Also approved: the "Xem hướng dẫn nhanh?" `.onboarding-dialog` glass card (`--glass-modal-*` tokens: translucent white-to-rose gradient, `backdrop-filter`, multi-layer shadow, `.onboarding-orb` blurred bubbles, primary-button glow on hover). Also approved (2026-10-31): the end-of-quiz celebration dialog in `celebrate.js` (glass card from the `--glass-modal-*` family, CTA glow, confetti; since 2026-12-23 the clay cat stage with an ECG line replaces the gold glow, coins and bubbles). Also approved (2026-10-31): the full-screen play FX in `fx.js` (frost vignette with optional `backdrop-filter` edge blur, shield glow, slash beam, combo banner with shadow and glow, particles). Also part of the approved look: panel borders `var(--line)`, the blurred sticky top bar, the `.ambient-daylight` orbs and the intro clay mascot. All buttons are fully rounded pills; primary = accent fill.
- Mobile first (375px; players arrive from the Facebook in-app browser). No horizontal scrolling. Minimum tap target 44px.
- Fonts must support Vietnamese diacritics: headings `--font-display` (Fraunces), body `--font-body` (Plus Jakarta Sans), both loaded from Google Fonts in `index.html`. Never use fonts that lack Vietnamese glyphs. No emoji in UI labels (the share text may use emoji).
- Motion: transform and opacity only, via the `--ease`/`--ease-spring` curves and the shared keyframes listed in 0.7; screens change through View Transitions and tab panels animate in on show. Never animate elements that are re-rendered on a timer (the leaderboard refreshes every 10 s). Every animation must respect `prefers-reduced-motion`.

### Game rules (do not change unilaterally)
- 30 seconds per question. The browser counts down with `performance.now()` only for display and the preview score; the official elapsed time is measured by the server per attempt (`POST /attempts`, `POST /check` with `attemptId`).
- The in-game score is only a preview computed by `gracePeriodMs()` + `pointsFor()` + `streakBonusFor()` in `playQuiz.js` and must match the same functions in `quizRules.js` on the backend (`npm test` checks this). Changing the formula = change both + Team Leader approval.
- Never compute ranks in the browser; ranks always come from `/preview-score` or `/leads`.

### Lead-conversion hooks (allowed, encouraged)
- Show the lead form IMMEDIATELY after the score and provisional rank, with a clear reason, e.g. "Lưu điểm lên bảng xếp hạng". Do not promise offers or gifts.
- Only 2 required fields ("Họ tên", "Số điện thoại") + consent checkbox. Prefill from `qlv_lead` on replay.
- Motivate with real data only: distance to the Top 10, number of players, a replay button, share text containing the score and quiz link.
- Facebook share: copy the text to the clipboard FIRST (Facebook does not allow prefilled post text), then open `sharer.php?u=<quiz link>`.

### FORBIDDEN hooks
- No pre-ticked consent, no hiding the score until a phone number is entered, no fake "offer ending" countdowns, no fabricated player counts.
- Do not collect additional personal data (email, address, date of birth) without a Team Leader request and a matching SQL column.

## 3. Backend, database & AI (Trần Hữu Vương Duy)

### Structure
- Routes live only in `server.js`; SQL only in `db.js`; business rules (validation, scoring, normalisation) only in `quizRules.js`; Gemini calls only in `aiAgent.js` and `vectorDb.js`; Pinecone only in `vectorDb.js`.
- Express 5: async handlers may throw; the error middleware at the end of `server.js` catches them. No scattered `res.status(500)`.
- Admin routes: add `requireAdmin`. AI routes: add `aiLimiter`. Public routes: `playLimiter` / `leadLimiter`. Routes with a quiz `:id`: use the `loadQuiz` middleware (UUID already validated).

### Error handling
- User-facing errors: `throw new AppError(status, '<Vietnamese sentence>')`. Never expose stack traces, SQL, table names or raw library messages.
- Status codes: 400 invalid input · 401 not logged in / session expired / wrong password · 403 forbidden · 404 not found · 409 attempt expired or already submitted · 413 payload too large · 429 rate limited / Gemini quota exhausted · 502 AI service error or invalid AI output · 503 missing configuration or database unreachable · 500 unexpected.
- Log with `console.error('[module] ...', err.message)` — never log phone numbers, names or keys.

### SQL safety
- Every user-supplied value goes through `pg` parameters `$1, $2, ...`. String concatenation or template strings containing user data inside SQL are FORBIDDEN. (The `BETTER` constant in `db.js` is code, not user data.)
- Validate and normalise input with `quizRules` (`validateQuestions`, `normalizePhone`, `normalizeName`) BEFORE calling `db.js`.
- Schema changes: edit `sql/schema.sql` with re-runnable statements (`IF NOT EXISTS`) and test on your own Neon branch. Never `DROP` / `TRUNCATE` on the Neon `main` branch.
- CSV export must keep formula-injection protection (the existing `cell()` helper).

### Environment variables
- Read via `process.env` after `import 'dotenv/config'` on the first line of `server.js`. Missing required variable = `AppError(503, 'Máy chủ chưa cấu hình ... (thiếu X trong file .env).')` plus a startup warning; NEVER mock a missing service.
- New variable: add to `.env.example` (empty or safe default) with a comment, and document it in README.

### Gemini & RAG
- Generation provider: see 0.3 (`AI_PROVIDER` = `gemini` | `motapis`). Gemini generation model: `process.env.GEMINI_MODEL` (default `gemini-3.5-flash`), with `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`, empty = off). All quiz-generation calls go through `generateWithFallback()` in `aiAgent.js`: transient errors (500/502/503/504, no status) retry after 1.5 s and 4 s, then the fallback model; 404/429 go straight to the fallback; 400/401/403 stop. Embedding model: `gemini-embedding-001` with `outputDimensionality` = `EMBEDDING_DIMENSION` (768), which must equal the Pinecone index dimension.
- Structured generation always uses `responseMimeType: 'application/json'` + `responseSchema`, then re-validates with `quizRules`; retry at most once.
- The system prompt (`systemInstruction(count)` in `aiAgent.js`) changes only with Team Leader approval; keep its rules: medical-lecturer role, Vietnamese output with standard medical terms, no fabricated facts, doses or treatment advice, prefer reference documents (medical wording approved 2026-12-23).
- Document embeddings: `taskType: 'RETRIEVAL_DOCUMENT'`; query embeddings: `'RETRIEVAL_QUERY'`. Chunk with `chunkText()` (900 chars, 150 overlap). Vector metadata: `{ docId, title, chunkIndex, text, createdAt }`.
- Each developer uses their own `PINECONE_NAMESPACE` prefix (`dev-long`, `dev-duy`, `dev-lead`); the production prefix is managed by the Team Leader. Every admin account gets its own namespace `<prefix>--<account id>` (`namespaceFor()` in `vectorDb.js`); never query or write outside the logged-in account's namespace.
- Every knowledge document has a row in `knowledge_documents` (list/delete); vectors are `<document id>#<chunk index>`. Ingest = upsert vectors, then insert the row; on failure, delete the vectors. Delete = vectors first, then the row.
- Retrieval: the topic plus up to 3 AI-generated sub-queries, merged by best score, max 2 chunks per document, max 6 contexts. A failed sub-query step must not block quiz generation.
- URL ingestion must keep the SSRF guard in `knowledgeSources.js` (public IPs only, checked after DNS resolution, ports 80/443, max 3 redirects).
- Pinecone failing or unconfigured: still generate the quiz but return a warning in `warnings[]` — never fail silently.
- Map provider errors with `toGenerationAppError()` (after retries and fallback; messages name Gemini or Motapis): 429 → `AppError` 429 "hết hạn mức"; 400/401/403 → 502 "check the key"; 404 → 502 "change GEMINI_MODEL"; 5xx or no status → 502 "Gemini đang quá tải"; anything else → 502.

### Public API schemas (the frontend depends on these — keep field names exactly)

```json
{
  "GET /api/quizzes/public": {
    "query": "?q=&category=giai-phau|sinh-ly|benh-hoc|duoc-ly|lam-sang|khac&daily=0|1&sort=newest|popular|questions&page=1&limit=15",
    "200": { "quizzes": [{ "id": "uuid", "title": "string", "topic": "string|null", "category": "string", "categoryLabel": "string", "questionCount": "integer", "playCount": "integer", "authorName": "string", "isDaily": "boolean", "dailyNumber": "integer|null", "playable": "boolean" }], "total": "integer", "page": "integer", "limit": "integer", "categoryCounts": "object", "daily": { "date": "YYYY-MM-DD", "number": "integer", "status": "ready|generating|unavailable", "quiz": "object|null" } }
  },
  "GET / POST /api/cron/daily-quiz": {
    "headers": "Optional Authorization: Bearer <CRON_SECRET> when CRON_SECRET is set",
    "200": { "daily": { "date": "YYYY-MM-DD", "number": "integer", "status": "ready|unavailable", "quiz": "object|null" } }
  },
  "GET /api/quizzes/:id": {
    "200": { "quiz": { "id": "uuid", "title": "string", "topic": "string|null", "timeLimitSeconds": 30, "streakBonus": "boolean", "boostsEnabled": "boolean",
                        "questions": [{ "questionType": "single | boolean | multiple", "question": "string", "options": ["string x2 (boolean) | x4"], "imageUrl": "string (optional)" }] } }
  },
  "POST /api/quizzes/:id/attempts": {
    "201": { "attemptId": "uuid" }
  },
  "GET /api/quizzes/:id/attempts/:attemptId": {
    "200": { "attempt": { "attemptId": "uuid", "currentIndex": "integer 0-N (N = number of questions, 3–10)", "completed": "boolean", "elapsedMs": "integer 0-30000 (current question)",
                          "answered": [{ "choice": "stored choice | null", "elapsedMs": "integer", "freeze": "boolean", "shield": "boolean", "fifty": "boolean", "correct": "boolean" }] } },
    "400 / 404": "invalid / unknown attemptId"
  },
  "POST /api/quizzes/:id/boost-fifty": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 0 to N-1" },
    "200": { "removeIndices": ["integer", "integer"] }
  },
  "POST /api/quizzes/:id/check": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 0 to N-1",
              "choice": "single: integer 0-3 | boolean: 0-1 | multiple: integer[] or 100 + bitmask (101-115) | null (timeout)",
              "freeze": "boolean (optional)", "shield": "boolean (optional)", "fifty": "boolean (optional)" },
    "200": { "correct": "boolean", "correctIndex": "integer (0-3, or 100 + bitmask for multiple)", "correctIndices": "integer[]",
             "explanation": "string", "replayed": "true when this question was already recorded (idempotent resend)" }
  },
  "POST /api/quizzes/:id/preview-score": {
    "body": { "attemptId": "uuid (server-issued, completed)", "returning": "boolean, optional: this browser already saved a lead for the quiz, so totalPlayers is not +1" },
    "200": { "score": "integer", "correctCount": "integer 0-N", "completionTime": "number (seconds)", "rank": "integer", "totalPlayers": "integer" }
  },
  "POST /api/quizzes/:id/leads": {
    "body": { "fullName": "string 2-100", "phone": "0xxxxxxxxx | +84xxxxxxxxx", "attemptId": "same server-issued attempt" },
    "201": { "current": { "score": 0, "correctCount": 0, "completionTime": 0 },
             "best": { "score": 0, "correctCount": 0, "completionTime": 0 },
             "playCount": "integer", "rank": "integer", "totalPlayers": "integer" }
  },
  "GET /api/quizzes/:id/leaderboard": {
    "200": { "quiz": { "id": "uuid", "title": "string" },
             "leaderboard": [{ "rank": 1, "fullName": "string", "phoneMasked": "091****678", "score": 0, "correctCount": 0, "completionTime": 0 }],
             "updatedAt": "ISO-8601" }
  },
  "Any error (4xx/5xx)": { "error": "Vietnamese sentence shown to the user" }
}
```

Admin APIs (`/api/admin/*`, `/api/quizzes`, `/api/quizzes/generate`, `/api/knowledge`, `/api/quizzes/:id/leads.csv`, owner only) are listed in the README section 6 API table. Admin routes are authorised by the `qlv_admin_session` cookie (`requireAdmin`), not by a header; the frontend sends it with `credentials: 'same-origin'`.
