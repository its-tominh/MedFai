# 0.4 Source tree

Part of the shared project context: index and team rules are in `GEMINI.md` (read that first). Item and section numbers (0.1 item 7, 0.7, ...) are the ones listed there. Update this file in the same change when the code it describes changes (rule 0.6).

```text
frontend/index.html        SPA shell, intro/tour/dock inline script, 8 screen sections (guessing, study, shift, bank, create, play, result, leaderboard)
frontend/style.css         @font-face, design tokens in :root, components, keyframes
frontend/fonts/            self-hosted Fraunces and Plus Jakarta Sans (latin, vi, ext subsets) + OFL.txt; a changed file needs a new `?v=` in style.css and index.html
frontend/mascot-logo.svg   cat head on a rose tile (top-bar logo, favicon)
frontend/mascot-doctor.svg calico cat in a white coat (intro poster + corner widget; waves 6 times, still under reduced motion)
frontend/js/app.js         state, $, escapeHtml, storage, toast (optional action button), toastError, api (AbortController timeout), debounce, copyText, setBusy, quizUrl, parseQuizId, formatSeconds, loadQuiz, showScreen, loadAppScreens, boot
frontend/js/auth.js        app-wide account menu and multi-method auth (Google OAuth, Email OTP 6-digit, password login/register/reset, email verify, session boot hydration)
frontend/js/guessing.js    Guessing screen (#guessing): tabs, viewer lifecycle (lazy import in enter(), disposal in leave()), Explore tab
frontend/js/partGame.js    game "Đoán bộ phận": rounds, scoring, hints, question list, station mode switch (Chọn 4 tên | Tự gõ tên), and Guessing -> Study SRS wrong-answer sync
frontend/js/stationGame.js  "Thi chạy trạm" of Đoán bộ phận: 4-choice and pure recall (Tự gõ tên) modes, clock, result list, `tram-go-` best scores
frontend/js/stationRules.js pure lesson resolver (`buildLessonResolver`), typed recall matching (`normalizeStationAnswer`, `matchStationTyped`), near wrong names, landmark hit test and `askedAbout()` for the doctor cat (checked by guessData.test.js)
frontend/js/caseGame.js    game "Đoán bệnh": layer roller, clue markers, diagnosis, case cards
frontend/js/lesionShape.js  pure mesh maths of the illustrated lesions: edge splitting, stain, swelling, nodules, cracks, cuts, windows, added masses (checked by lesions.test.js)
frontend/js/lesionView.js   puts a lesion on the shared 3D viewer and takes it off again, frames it (dynamically imported by lesionStage.js)
frontend/js/lesionStage.js  what Đoán bệnh and Ca trực share: loads case-lesions.json, builds when idle, compare buttons, fallback
frontend/js/simTab.js       tab "Mô phỏng": scenario pickers, player, force chart, side column, canvas labels
frontend/js/simFlow.js      blood flow: circuits from sim-paths.json, moving dots, followed drop, clot routes
frontend/js/simForce.js     force analysis: plays a motion, tells whether each muscle shortens, lengthens or holds, tints muscles, draws arrows and risk dots on demand
frontend/js/simPhysics.js   pure static lever model per motion + key-frame interpolation (checked by simData.test.js)
frontend/js/simHeartTab.js  "Nhịp tim" of the tab Mô phỏng: views, blood drops, pressure and volume chart, heart sounds, side column
frontend/js/simHeart.js     beating 3D heart built from the loaded meshes with morph targets
frontend/js/simHeartCycle.js pure curves of one cardiac cycle (checked by simData.test.js)
frontend/js/simPose.js      poses the 3D body with an invisible skeleton (skinning in place), muscle length and belly swelling, hand-held props
frontend/js/bodyViewer3d.js 3D viewer shared by Guessing and Study (dynamically imported): lighting, layers, X-ray ghosts, picking, marks, camera; render on demand
frontend/js/bodySlice.js    pure slice maths of Khám phá: mesh-plane intersection, label image, tissue colours for drawing, CT and MRI (checked by bodySlice.test.js)
frontend/js/sliceView.js    "Lát cắt" panel: 2D image, planes, slider, zoom, name labels, image on the cut face of the 3D body (dynamically imported by guessing.js)
frontend/js/stillRender.js  progressive still image of the 3D view while the camera rests (soft shadows, dome occlusion, anti-aliasing), created only by bodyViewer3d.js
frontend/js/fastRaycast.js  `mesh.raycast` replacement: 64-triangle clusters with bounding boxes, nearest hit only (used by bodyViewer3d.js)
frontend/js/anatomyVi.js   Vietnamese anatomical dictionary & search helper (`normalizeSearchText()` also maps `SYNONYMS`) for all 147 open-anatomy-3d structures and their single parts (`MUSCLE_VI`, `DETAIL_VI`) (lazy-imported by guessing.js, imported by bodyViewer3d.js, also used by study.js for search and layer labels)
frontend/js/study.js       Study screen (#study): roadmap, filters, progress, lesson panel, two-way link with the 3D body
frontend/js/studyBody3d.js Study adapter over bodyViewer3d.js (lesson map -> layers, ghosts, focus, view), dynamically imported by study.js
frontend/js/studyQuestions.js review questions of Study: written ones and ones built from study-muscles.json; `questionsAbout()` picks the quick check of the doctor cat
frontend/js/studyCards.js   pure logic of the Study flashcard decks (checked by studyCards.test.js)
frontend/js/studySound.js   short synthesised Study sounds (open, flip, right, wrong, done), respects qlv_sound
frontend/js/studyMemory.js  pure logic of the memory map: review schedule, memory state, which lesson colours a mesh, Vietnamese day text (checked by studyMemory.test.js)
frontend/js/studyExam.js    pure exam planner of Study: new lessons and reviews per day until the exam (checked by studyExam.test.js)
frontend/js/studyExamCard.js "Lịch ôn thi" card of Study: form, today's work, day list
frontend/js/studyMock.js    pure mock exam logic of Study: sharing questions, scoring, order of recording (checked by studyMock.test.js)
frontend/js/studyMockCard.js "Thi thử" of Study: form, timed run, result per department
frontend/js/studySearch.js  pure lesson search of Study (checked by studySearch.test.js)
frontend/js/studyStats.js   pure daily log, streak, wrong-question notebook and weak departments of Study (checked by studyStats.test.js)
frontend/js/studyStatsCard.js "Kết quả học" card of Study
frontend/js/studyLabels.js  name labels with leader lines over the Study 3D body
frontend/js/shift.js        "Ca trực hôm nay" (#ca-truc): Study card, full-viewport shift screen, mascot reminder
frontend/js/shiftLog.js     pure streak and case-picking logic of the shift (checked by shiftData.test.js)
frontend/js/companionChat.js doctor cat chat panel: lookup, streamed AI answers, citations, context, 3D and quiz buttons, quick check, keyboard fitting on phones (dynamically imported by app.js)
frontend/js/companionLookup.js pure lookup over the anatomy data; finds parts, confusable pairs and emergencies in a question (checked by companionLookup.test.js)
frontend/js/modelFocus.js   pop-out of the 3D frame: registerModelFocus, openModelFocus, closeModelFocus, showModelFocusSide, refreshModelFocus; used by guessing.js, study.js, shift.js, caseGame.js
frontend/js/modelQuality.js full or lite 3D model (device check + saved choice), firstLevel() (what is shown first), gpuStrain() (how far the graphics card falls behind) preloadBody() and loadLibrary() (time limit on importing the viewer), used by app.js, guessing.js, study.js, shift.js
frontend/js/modelDownload.js downloads a .glb with progress, gives up a stalled request and retries, keeps files in memory; used only by bodyViewer3d.js (checked by modelDownload.test.js)
frontend/js/modelFiles.js   URLs, MODEL_VERSION, LITE_VERSION and MINI_VERSION of the .glb files, setPoster() (checked by staticFiles.test.js)
frontend/js/viewGestures.js pinch, pan, double tap, orbit centre and table sliding of every 3D frame, created only by bodyViewer3d.js
frontend/js/partBatch.js    one draw call per body system, per-part state in a data texture, created only by bodyViewer3d.js
frontend/vendor/           three-0.170.0 (Three.js core and five addons) and open-anatomy-3d-0.1.0, unchanged copies from npm with their MIT licences; mapped by the importmap in index.html (checked by staticFiles.test.js)
frontend/data/             study-roadmap.json (lesson content), study-departments.json (hospital departments -> lesson ids), study-muscles.json (group, origin, insertion, nerve and action per muscle), study-compare.json (confusable pairs), part-lessons.json (lesson of the parts that a lesson only has through their model group, used by the doctor cat; companionLookup.test.js checks it against the .glb files and prints the new content), study-joints.json (place, role and book page per ligament, cartilage, capsule and large nerve), study-mesh-map.json (lesson id <-> mesh keys), checked by studyData.test.js; guess-parts.json (question sets), guess-cases.json (roller layers + cases), checked by guessData.test.js; case-lesions.json (illustrated lesion per case), checked by lesions.test.js; shift-cases.json (daily shift cases), checked by shiftData.test.js; sim-blood.json, sim-heart.json, sim-paths.json, sim-forces.json (tab Mô phỏng), checked by simData.test.js
frontend/models/           body-male.glb, body-female.glb, more-male.glb, more-female.glb (extra muscles, CC BY-SA 4.0) and their -lite and -mini versions (shared by Guessing and Study), poster-<sex>.webp (still picture while the model loads), ATTRIBUTION.md (sources, licences, changes)
frontend/js/questionBank.js VNOI-style public quiz list (#bo-cau-hoi, first & default in Quiz flow): Daily Quiz card, search, category filters, sort, table/cards, pagination, bottom create CTA
frontend/js/createQuiz.js  admin session, 6 tabs (AI, manual, knowledge, mine, embedded play & leaderboard), manual editors, AI generate (3–10 questions), isPublic (default true) & category controls, knowledge base, my quizzes, CSV
frontend/js/playQuiz.js    countdown, /check, preview pointsFor, streak bonus, 3 boosts (standalone or mounted in create)
frontend/js/fx.js          full-screen play FX: fixed overlay #fx-layer, screen shake, frost/shield/slash, combo burst, floating points, confettiRain; clearFx() on leave()
frontend/js/celebrate.js   end-of-quiz dialog (60% threshold): clay cat stage with ECG line, synthesised Web Audio score (scoreVictory, scoreEncourage), answer review; accuracyOf, celebrationTier, isSoundOn, openCelebration, closeCelebration
frontend/js/progressSync.js account sync of Study, Guessing and shift progress (see 0.2)
frontend/js/spotlight.js    dark veil with one bright hole for the step-by-step guide: createSpotlight({ onFrame, limits }) -> show(getElements), hide(); used by the inline script
frontend/js/clayCat.js      layered inline SVG of the clay doctor cat; parts are moved by the clay-* keyframes in style.css
frontend/js/resultLead.js  preview-score, lead form, local history, share
frontend/js/leaderboard.js Top 10 with 10 s refresh (standalone or mounted in create)
frontend/js/boardProjector.js full-screen leaderboard with a QR code for a projector (loaded on click)
frontend/js/qrCode.js      QR code encoder, byte mode, level M, up to 213 bytes (pure, checked by qrCode.test.js)
frontend/share.jpg, frontend/icons/, frontend/manifest.webmanifest  link preview image (1200x630) and home screen icons; `display: browser`, so the site still opens in the browser
backend/server.js          all routes, security headers/CSP, multi-method cookie auth, rate limiters, static files, error middleware; exports createApp() and default app (starts listener only when run directly outside Vercel)
backend/authProvider.js    scrypt password hashing, constant-time Bearer secret check, Google OAuth 2.0 (PKCE), Resend 6-digit OTP email sender, OTP hashing and safe email-linking rules (pure helpers checked by authProvider.test.js)
backend/db.js              all SQL
backend/quizRules.js       validation, scoring, streak & boost logic, name normalisation, playerKey (anonymous player code), isQuizOwner, toPublicQuiz
backend/aiAgent.js         Gemini/Motapis generation, retries, fallback, error mapping
backend/vectorDb.js        embeddings (L2-normalized 768-dim vectors + token metering), chunking, Pinecone ingest/delete/search
backend/knowledgeSources.js PDF (per page)/DOCX (actual-inflation ZIP bomb guard)/TXT/MD/URL text extraction, page cleaning (`preparePages()`), IPv4/IPv6 transition SSRF guard
backend/vietnameseText.js  pure text repair for scanned Vietnamese books: syllable check, broken spacing, lost diacritics (rejected), quiz blocks, outlines, figure labels, the digit 5 read as "ð" (checked by knowledge.test.js)
backend/medicalSpelling.js table of medical phrases that scanning misreads ("thân kinh" -> "thần kinh"), applied by preparePages() only when 5 different wrong phrases are found; every entry must be impossible in correct text; it also repairs units ("dài 15 em" -> "15 cm", "gấp 909" -> "gấp 90°") only right after a word of size or movement (pure, checked by medicalSpelling.test.js)
backend/clinicalTerms.js   modern/clinical wording -> terms used in the anatomy books (pure, checked by clinicalTerms.test.js)
backend/keywordSearch.js   keyword search: phrases, passage scoring, rank fusion (pure, checked by keywordSearch.test.js)
backend/figureQuiz.js      picture quizzes without AI: topic -> figures, masks one name (and the names of the wrong options) on a 2-bit PNG, picks options; `figuresNaming()` ranks the figures about a part or the organ of a disease for the doctor cat (caption or lesson about it, then its labels, embryology last) (pure, checked by figureQuiz.test.js)
backend/progressRules.js   validation and merging of learning progress (pure)
backend/aiUsage.js         AI call log, token and cost estimate, parallel guard, email-verification-tiered limits, daily budget
backend/acupoints.js       91 acupoints: code, name, place, open-access source; findAcupoints() (pure, checked by acupoints.test.js); location only, never treatment claims
backend/bookPages.js       PDF page -> printed page of the shared library books (pure, checked by bookPages.test.js)
backend/chatRules.js       doctor cat: input validation, search queries, prompt, what may be left out of it, citation linking, follow-up questions, unfinished JSON (pure, checked by chatRules.test.js)
backend/chatCache.js       pre-cached 29 confusable pairs (`compareAnswer()`) and in-memory doctor cat answers for exact repeated questions (checked by chatRules.test.js)
backend/preparedAnswers.js  prepared answers for the default suggestions of the doctor cat, with book and page (checked by preparedAnswers.test.js)
backend/studyFacts.js      what MedFai already knows about a question (muscle cards, nerves, lessons, confusable pairs of `frontend/data`), sent with it to the doctor cat because the books often name a muscle without its action (checked by studyFacts.test.js)
backend/errors.js          AppError
backend/rateLimits.js      request limits in two layers: per person (account, attempt, login name) and a wide one per network (IP); `trustProxyHops()`; `realClientIp()` trusts the IP sent by cloudflare/worker.js (checked by rateLimits.test.js)
backend/shortCache.js      remembers a database read for a few seconds and merges simultaneous reads (published quizzes for players, public quiz list)
backend/staticFiles.js     express.static with cache headers: versioned .glb, .woff2 and .webp and everything in vendor/ immutable for a year; js/ and data/ served to the page as `/r-<release>/...` and style.css as `?v=<release>`, also immutable, where the release is a hash of their contents written into index.html by `indexPage()` (another release's address gets the current file with `no-store`, so old and new never mix); other small files revalidated by content ETag (files > 512 KB use weak size+mtime ETag to avoid blocking the event loop) and kept one day on the CDN; async `?part=&of=` sends one piece of a .glb with piece-specific weak ETag so the CDN can keep it
wrangler.jsonc             Cloudflare config of the second address (app.medfai.workers.dev): `ORIGIN` = the Vercel address; no static files are uploaded
cloudflare/worker.js       forwards every request to Vercel; static files are cached at the edge by the Cache-Control of the origin, `/api/*` is never cached; sends the visitor's real IP with `PROXY_SECRET`; exists because Viettel 5G reaches Vercel badly (confirmed on a real iPhone, 2026-12-28) (checked by cloudflare.test.js)
backend/vercel.json        Vercel deploys `main` only (`git.deploymentEnabled`) and runs the functions in Singapore (`regions`), next to the Neon database; `crons` call the Daily Quiz route; other branches and PRs get no preview
backend/sql/schema.sql     re-runnable DDL
backend/scripts/           initDb.js, backupDb.js (all public tables except admin_sessions and unfinished uploads → one .json.gz in BACKUP_DIR, prunes to BACKUP_KEEP per database), restoreDb.js (empty target only, one transaction, optional --account), scheduleBackup.ps1 (Windows Task Scheduler, UTF-8 with BOM), initPinecone.js, importFigures.js (book figures .jsonl -> book_figures), createAdmin.js, capture3d.js (screenshots of the 3D body, needs Playwright installed with --no-save), makeMiniModels.js (adds the coarse level to -lite.glb and makes -mini.glb from it, needs meshoptimizer installed with --no-save)
backend/test/              node:test suites (npm test): one `<module>.test.js` per module it checks (including `serverSecurity.test.js` HTTP integration tests); the `*Data.test.js` files check `frontend/data`
.agents/skills/medfai-learning-pipeline/ internal workspace skill & references for designing, authoring and validating MedFai's medical-student learning pipeline
.github/workflows/ci.yml   GitHub Actions CI running `npm ci`, `npm test` and `npm audit --omit=dev --audit-level=high` on PRs and pushes to `main`; the job `browser-tests` runs `e2e/` next to it, one machine per Playwright project, and uploads the report when a test fails
e2e/playwright.config.js   three projects: `may-tinh` (1440px), `mo-hinh-3d` (1280px, one test at a time) and `dien-thoai` (375px, touch); starts support/server.js on port 4310 (`E2E_PORT`)
e2e/support/server.js      test server: temporary PostgreSQL on 127.0.0.1 + the real backend; ignores backend/.env, keeps the 6-digit email codes at `/__e2e/mail`
e2e/support/fixtures.js    shared by all tests: blocks the Internet, fails on any JavaScript error, sample account and quiz
e2e/tests/                 dang-nhap (login), quiz, study (with Ca trực), mo-hinh-3d, dien-thoai (375px)
docs/test-cases.md         manual and observed test cases that were really run
docs/gioi-han.md           full list of current limits (short version in README)
docs/nguon-tham-khao.md    sources and licences of fonts, 3D models and content
docs/ke-hoach-trien-khai-nhom-a.md      Group A implementation plan, dependencies, file matrix, risks and verification
docs/thiet-ke-ca-truc-vignette-y4-y6.md  deep design for Y4–Y6 clinical vignette shifts (`Ca trực hôm nay`)
docs/thiet-ke-thi-chay-tram-tu-go-ten.md deep design for typed-recall station exams (`Thi chạy trạm tự gõ tên`)
docs/context/              detail files of GEMINI.md section 0 (screens, data, AI, design, API schemas), read only when a task touches that area
docs/architecture/         architecture.json rendered by CI (Archify)
```
