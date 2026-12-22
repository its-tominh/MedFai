# Graph Report - VIBE-CODING-2026  (2026-11-02)

## Corpus Check
- 40 files · ~128,220 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .example 1, .css 1)

## Summary
- 596 nodes · 1489 edges · 24 communities (23 shown, 1 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 40 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Frontend Core & Quiz Studio
- AI Quiz Generation & RAG
- CI Architecture Workflow
- Quiz Gameplay & State
- Quiz Rules & Scoring Engine
- End-of-Quiz Celebration Dialog
- PostgreSQL Data Access Layer
- Express API & Rate Limiting
- System Architecture Overview
- Backend Package Dependencies
- Full-Screen FX & Grace Period
- Error Handling & Unsplash
- Knowledge Base & SSRF Guard
- Documentation & Onboarding Tour
- AI Task Checklist Evidence
- Admin Password & Session Auth
- Custom Select UI Components
- Database Schema Initialization
- NPM Lifecycle Scripts
- Celebration Modal AI Evidence
- Variable Question Count Evidence
- Archify Diagram Builder Script
- Boost Power-Ups AI Evidence
- Architecture CI Documentation

## God Nodes (most connected - your core abstractions)
1. `$` - 92 edges
2. `AppError` - 46 edges
3. `api()` - 31 edges
4. `query()` - 30 edges
5. `toast()` - 28 edges
6. `init()` - 26 edges
7. `onQuizListClick()` - 22 edges
8. `setBusy()` - 20 edges
9. `generateQuiz()` - 19 edges
10. `escapeHtml()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `$` --indirect_call--> `createQuiz()`  [INFERRED]
  frontend/js/app.js → backend/db.js
- `Editorial Daylight Frozen Design System` --rationale_for--> `Floating Dock FLIP Navigation Indicator`  [EXTRACTED]
  GEMINI.md → frontend/index.html
- `Editorial Daylight Frozen Design System` --rationale_for--> `Low-Power Hardware Detection Inline Script`  [EXTRACTED]
  GEMINI.md → frontend/index.html
- `Editorial Daylight Frozen Design System` --rationale_for--> `Infinite-Loop Reason Cards Carousel (#reason-track)`  [EXTRACTED]
  GEMINI.md → frontend/index.html
- `AI Usage Evidence (3 Iterative Try-Fix-Retest Rounds)` --conceptually_related_to--> `AI Quiz Generation & RAG Pipeline (Gemini / Motapis + Pinecone)`  [INFERRED]
  docs/minh-chung-ai.md → GEMINI.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Project Governance & Mandatory Documentation Sync** — gemini_project_standard, claude_claude_review_instructions, readme_lazifai, docs_test_cases_suite [EXTRACTED 1.00]
- **Frontend Inline Interactive Shell (Intro, Tour, Dock, Carousel, Low-Power)** — frontend_index_spa_shell, frontend_index_low_power_detector, frontend_index_intro_unlock_and_tour, frontend_index_dock_flip_indicator, frontend_index_reason_carousel, frontend_index_screens_markup [EXTRACTED 1.00]

## Communities (24 total, 1 thin omitted)

### Community 0 - "Frontend Core & Quiz Studio"
Cohesion: 0.06
Nodes (114): $, api(), boot(), copyText(), debounce(), escapeHtml(), formatSeconds(), HASH_BY_SCREEN (+106 more)

### Community 1 - "AI Quiz Generation & RAG"
Cohesion: 0.08
Nodes (51): attachSources(), attachUnsplashImages(), buildCompactJsonShape(), buildPrompt(), cleanExplanation(), compressContexts(), compressContextText(), expandQueries() (+43 more)

### Community 2 - "CI Architecture Workflow"
Cohesion: 0.04
Nodes (48): runs-on, steps, concurrency, cancel-in-progress, group, environment, if, needs (+40 more)

### Community 3 - "Quiz Gameplay & State"
Cohesion: 0.11
Nodes (44): clearSelectedQuiz(), parseQuizId(), readLastPlay(), saveLastPlay(), detectSmartQuestionMeta(), activeBoosts, answer(), answers (+36 more)

### Community 4 - "Quiz Rules & Scoring Engine"
Cohesion: 0.12
Nodes (35): answerResult(), BASE_POINTS, CHARS_PER_GRACE_SECOND, clean(), computeScore(), correctIndicesOf(), decodeMultiChoice(), encodeMultiChoice() (+27 more)

### Community 5 - "End-of-Quiz Celebration Dialog"
Cohesion: 0.13
Nodes (33): accuracyOf(), audio(), buildOverlay(), buildReview(), button(), canReview(), celebratedAttempts, celebrationTier() (+25 more)

### Community 6 - "PostgreSQL Data Access Layer"
Cohesion: 0.13
Nodes (31): checkDb(), claimLegacyQuizzes(), countKnowledgeDocuments(), createAdminAccount(), createAdminSession(), createKnowledgeDocument(), createQuiz(), createQuizAttempt() (+23 more)

### Community 7 - "Express API & Rate Limiting"
Cohesion: 0.09
Nodes (21): getQuizAvailability(), aiLimiter, app, __dirname, FRONTEND_DIR, hashPassword(), hashToken(), jsonDefault (+13 more)

### Community 8 - "System Architecture Overview"
Cohesion: 0.14
Nodes (20): Fanpage admin (quiz creator), Admin console (createQuiz.js · AI · KB · CSV), aiAgent.js (RAG + JSON quiz), Express API (server.js · /api/* · static · rate limits · quizRules), Admin sessions (scrypt · HttpOnly cookie), db.js (pg Pool · parameterised SQL), quiz-lead-vibe2026 — System Architecture Diagram (HTML), Facebook sharer (sharer.php) (+12 more)

### Community 9 - "Backend Package Dependencies"
Cohesion: 0.11
Nodes (22): dependencies, cors@^2.8.6, express@^5.3.0, express-rate-limit@^8.7.1, @google/genai@^2.31.0, mammoth@1.13.0, @pinecone-database/pinecone@^9.1.0, unpdf@1.8.1 (+14 more)

### Community 10 - "Full-Screen FX & Grace Period"
Cohesion: 0.22
Nodes (20): gracePeriodMs (1-4s reading grace period at 80 chars/s, 390 max points), anh-3-ket-qua-diem-doc-de.png (AI Evidence: Reading Grace Period & Boosts Report in progress.md), Streak Bonus (from streak 3) and 3 Quiz Boosts (Freeze, Shield, 50/50 Slash), burst(), centerOf(), comboBurst(), confettiRain(), ensureLayer() (+12 more)

### Community 11 - "Error Handling & Unsplash"
Cohesion: 0.15
Nodes (14): searchUnsplashPhotos(), unsplashErrorFor(), AppError, docxToText(), extractFromFile(), pdfToText(), normalizePlayId(), parseOptionalDate() (+6 more)

### Community 12 - "Knowledge Base & SSRF Guard"
Cohesion: 0.14
Nodes (15): blocked, checkUrl(), decodeBody(), decodeEntities(), extractFromUrl(), FILE_TYPES, getOnce(), htmlToText() (+7 more)

### Community 13 - "Documentation & Onboarding Tour"
Cohesion: 0.23
Nodes (14): Claude Code Review & Orchestration Instructions, AI Usage Evidence (3 Iterative Try-Fix-Retest Rounds), Full Competition Test Suite Table (TC01-TC40), Floating Dock FLIP Navigation Indicator, Editorial Intro Slide-to-Unlock & 4-Step Onboarding Tour, Low-Power Hardware Detection Inline Script, Infinite-Loop Reason Cards Carousel (#reason-track), Four SPA Screen Sections (create, play, result, leaderboard) (+6 more)

### Community 14 - "AI Task Checklist Evidence"
Cohesion: 0.24
Nodes (10): Task: In-Game Boosts (Freeze, Shield, Fifty Slash) and Fullscreen FX Animations, Task: Custom Share Hashtags in Quiz Creation/Draft Editor, Git Graph Source Control Panel (Fullscreen FX, Streak & Boost Commits), Task: Reduce Reading Grace Period Coefficient for Higher Difficulty, LaziFai Create Quiz Live Preview (http://localhost:3000/#tao-quiz), progress.md AI Task Checklist (Nhiem vu, Sua, Cai thien), Task: Question Image Attachment (URL, File, and Unsplash UNSPLASH_ACCESS_KEY Attribution), Screenshot: AI Task Checklist (progress.md) and LaziFai Create Quiz UI (+2 more)

### Community 15 - "Admin Password & Session Auth"
Cohesion: 0.31
Nodes (4): hashPassword(), main(), scryptAsync, verifyPassword()

### Community 16 - "Custom Select UI Components"
Cohesion: 0.44
Nodes (9): chooseCustomOption(), closeCustomSelect(), enhanceSelect(), initCustomSelects(), leave(), onCustomSelectKey(), openCustomSelect(), setActiveOption() (+1 more)

### Community 17 - "Database Schema Initialization"
Cohesion: 0.29
Nodes (5): dotenv@^18.0.9, pg@^8.23.1, client, dotenv, pg

### Community 18 - "NPM Lifecycle Scripts"
Cohesion: 0.29
Nodes (7): scripts, admin:create, db:init, dev, pinecone:init, start, test

### Community 19 - "Celebration Modal AI Evidence"
Cohesion: 0.38
Nodes (5): Calico Cat Mascot Bounce, Gold Glow, and Encouraging State (<60%), Flying Coins Counter Animation, Chime Sound Effects, and Mute Button, AI Evidence Screenshot 4: Duolingo Celebration Modal Prompt and Static Result Preview, Before State: Static Quiz Result Card (Score 1.560, 4/5 Correct, 34s, Rank #5/14), 60% Accuracy Threshold & 3-Tier Evaluation Logic

### Community 20 - "Variable Question Count Evidence"
Cohesion: 0.33
Nodes (6): End-of-Quiz Celebration Dialog (<60% Tier: Cố gắng lên nào! 1/3 câu đúng, 33%, 380 XP), frontend/index.html, AI Question Count Generation (3-10 Questions), backend/sql/schema.sql, Ảnh 5: Kết quả tạo quiz 3-10 câu và màn hình tổng kết Cố gắng lên nào!, docs/test-cases.md (TC34, TC35)

### Community 21 - "Archify Diagram Builder Script"
Cohesion: 0.29
Nodes (3): [archify, output = '_site/index.html'], candidate, stamped

### Community 22 - "Boost Power-Ups AI Evidence"
Cohesion: 0.60
Nodes (4): Full-Screen FX Overlay & Screen Shake Specification (#fx-layer, @keyframes screen-shake, GPU acceleration), Screenshot: AI Prompt for Full-Screen Boost FX & Live Freeze Boost Preview, In-Game Boost Power-Ups Visual & Logic Specification (Time Freeze, Shield, 50/50), LaziFai Live Preview: Time Freeze Boost Frost Overlay & 390 Full Points Banner

## Knowledge Gaps
- **18 isolated node(s):** `Archify Architecture CI Workflow`, `Server-Side Scoring, Reading Grace Period, Streak & Boosts`, `Archify Architecture Diagram Guide`, `Editorial Intro Slide-to-Unlock & 4-Step Onboarding Tour`, `Four SPA Screen Sections (create, play, result, leaderboard)` (+13 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 158 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AI Question Count Generation (3-10 Questions)` connect `Variable Question Count Evidence` to `Frontend Core & Quiz Studio`, `AI Quiz Generation & RAG`, `Quiz Gameplay & State`, `Quiz Rules & Scoring Engine`, `Express API & Rate Limiting`?**
  _High betweenness centrality (0.170) - this node is a cross-community bridge._
- **What connects `Archify Architecture CI Workflow`, `Server-Side Scoring, Reading Grace Period, Streak & Boosts`, `Archify Architecture Diagram Guide` to the rest of the system?**
  _18 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Frontend Core & Quiz Studio` be split into smaller, more focused modules?**
  _Cohesion score 0.062291757207011446 - nodes in this community are weakly interconnected._
- **Why does `$` connect `Frontend Core & Quiz Studio` to `Custom Select UI Components`, `Quiz Gameplay & State`, `End-of-Quiz Celebration Dialog`, `PostgreSQL Data Access Layer`?**
  _High betweenness centrality (0.138) - this node is a cross-community bridge._
- **Should `AI Quiz Generation & RAG` be split into smaller, more focused modules?**
  _Cohesion score 0.07542087542087542 - nodes in this community are weakly interconnected._
- **Why does `AppError` connect `Error Handling & Unsplash` to `AI Quiz Generation & RAG`, `Quiz Rules & Scoring Engine`, `PostgreSQL Data Access Layer`, `Express API & Rate Limiting`, `Knowledge Base & SSRF Guard`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Should `CI Architecture Workflow` be split into smaller, more focused modules?**
  _Cohesion score 0.041666666666666664 - nodes in this community are weakly interconnected._