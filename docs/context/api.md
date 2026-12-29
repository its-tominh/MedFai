# Public API schemas (the frontend depends on these, keep field names exactly)

Part of the shared project context: index and team rules are in `GEMINI.md` (read that first). Item and section numbers (0.1 item 7, 0.7, ...) are the ones listed there. Update this file in the same change when the code it describes changes (rule 0.6).

```json
{
  "GET /api/quizzes/public": {
    "query": "?q=&category=giai-phau|sinh-ly|benh-hoc|duoc-ly|lam-sang|khac&daily=0|1&sort=newest|popular|questions&page=1&limit=15",
    "200": { "quizzes": [{ "id": "uuid", "title": "string", "topic": "string|null", "category": "string", "categoryLabel": "string", "questionCount": "integer", "playCount": "integer", "authorName": "string", "isDaily": "boolean", "dailyNumber": "integer|null", "playable": "boolean" }], "total": "integer", "page": "integer", "limit": "integer", "categoryCounts": "object", "daily": { "date": "YYYY-MM-DD", "number": "integer", "status": "ready|generating|unavailable", "quiz": "object|null" } }
  },
  "GET /api/health": {
    "200": { "database": { "ok": true }, "pinecone": { "ok": "boolean", "message?": "string (generic 'Chưa kết nối được Pinecone' on failure; raw error logged server-side)" }, "ai": "same, plus provider and model", "gemini": "same", "unsplash": "same" },
    "503": "database not working: same body with error added, so an uptime monitor that only reads the status code notices. Pinecone, AI or Unsplash failing stays 200"
  },
  "GET / POST /api/cron/daily-quiz": {
    "headers": "Required Authorization: Bearer <CRON_SECRET> (503 if CRON_SECRET is unset, 401 if missing/wrong; ?secret= query param is not accepted)",
    "200": { "daily": { "date": "YYYY-MM-DD", "number": "integer", "status": "ready|unavailable", "quiz": "object|null" } }
  },
  "GET /api/quizzes/:id": {
    "200": { "quiz": { "id": "uuid", "title": "string", "topic": "string|null", "timeLimitSeconds": 30, "streakBonus": "boolean", "boostsEnabled": "boolean", "endsInMs": "integer, only when the quiz has an end time",
                        "questions": [{ "questionType": "single | boolean | multiple", "question": "string", "options": ["string x2 (boolean) | x4"], "imageUrl": "string (optional)" }] } }
  },
  "POST /api/knowledge": {
    "body": { "title": "string (optional for file/url)", "shared": "boolean, only for SHARED_LIBRARY_ADMINS (403)", "exactly one of": "text | url | file { name, dataBase64 } | uploadId" },
    "201": { "document": { "id": "uuid", "title": "string", "sourceType": "text|file|url", "sourceName": "string|null", "charCount": "integer", "pageCount": "integer|null", "chunkCount": "integer", "embeddedCount": "integer", "ready": "boolean", "shared": "boolean", "createdAt": "ISO-8601" }, "warnings": ["string"] },
    "403 / 413": "email not verified when AI_REQUIRE_EMAIL_VERIFIED=true / file > 25 MB or DOCX uncompressed > 50 MB (ZIP bomb guard)"
  },
  "GET /api/knowledge": { "200": { "documents": ["own documents"], "shared": ["shared library"], "canManageShared": "boolean" } },
  "POST /api/knowledge/:id/continue": { "200": { "document": "same shape, call again until ready" }, "403 / 429": "email not verified when AI_REQUIRE_EMAIL_VERIFIED=true / daily budget or Gemini quota reached (tracked via withAiUsage kind 'ingest_continue')" },
  "POST /api/knowledge/uploads": { "body": { "name": "string", "size": "integer bytes, max 25 MB" }, "201": { "uploadId": "uuid", "partBytes": "integer" }, "403": "email not verified when AI_REQUIRE_EMAIL_VERIFIED=true" },
  "PUT /api/knowledge/uploads/:id/parts/:index": { "body": { "dataBase64": "exactly partBytes, the last part may be shorter" }, "200": { "ok": true }, "400 / 403": "invalid or negative index / email not verified when AI_REQUIRE_EMAIL_VERIFIED=true" },
  "POST /api/quizzes/from-figures": { "body": { "topic": "string 2-150", "questionCount": "3-10", "title, category, isPublic, hashtags": "optional" }, "201": { "quiz": "draft", "sources": ["book"], "warnings": ["string"] }, "404 / 503": "no matching figures / figures not imported" },
  "POST /api/chat": {
    "body": { "messages": [{ "role": "user | assistant", "text": "string, last one = question, max 500" }], "context": { "topic": "string", "text": "string max 2000" }, "terms": "optional, up to 3 full part names for a question typed short or without diacritics", "suggested": "boolean, optional, the question is one of the offered next", "progress": "boolean, optional" },
    "200": { "reply": { "text": "string with [n] marks", "sources": [{ "title": "string", "pageFrom": "integer|null", "pageTo": "integer|null", "printed": "boolean, false = PDF page", "section": "string|null", "text": "string", "url": "string, acupoints only" }], "searchFailed": "boolean", "prepared": "true only for a prepared answer or pre-cached 29 compare pairs (no AI call, no `remaining`; source text may be empty)", "next": ["string, 0-3 follow-up questions"], "topic": "string, quiz topic, empty for thanks and greetings" }, "limit": "integer (effective daily limit by email verification status)", "remaining": "integer, missing when no AI was called and no turn was used" },
    "200 with progress: true": "application/x-ndjson, one JSON per line: { found: sources } when passages were found (before the AI call), any number of { text: answer so far with [n] marks, order: [index from 1 in found of source 1, 2, ...] }, then { done: same body as above } or { error, status }. A later text replaces the earlier one. Errors before the first line keep their normal status",
    "401 / 409 / 429 / 502 / 503": "not logged in / previous question still running / daily limit / AI error / db:init not run"
  },
  "GET /api/acupoints": { "200": { "acupoints": [{ "code": "LI4", "name": "string", "pinyin": "string", "region": "string", "place": "string", "aliases": ["string"], "source": { "title": "string", "url": "string" } }], "cunNote": "string" } },
  "GET /api/chat/passages?q=": { "200": { "passages": "same shape as sources, no AI call" }, "401": "not logged in" },
  "GET /api/chat/figures?q=<part name>&q=": { "200": { "figures": [{ "id": "uuid", "title": "book", "pageFrom": "integer", "printed": "boolean", "number": "string|null", "caption": "string|null", "names": ["asked names it is about"], "marked": ["labels to frame, may be empty"], "boxes": [["x0", "y0", "x1", "y1 in pixels of the image"]] }] }, "400 / 401": "no name / not logged in" },
  "GET /api/chat/figures/:id": { "200": "image/png with its printed names, cached for 7 days", "401 / 404": "not logged in / unknown figure" },
  "POST /api/progress/sync": {
    "body": { "accountId": "uuid of the logged-in account", "firstTime": "boolean", "progress": { "lessons": { "<lessonId>": { "status": "none|learning|known", "statusAt": "ms", "step": "integer", "due": "ms", "last": "ms", "seen": ["question id"] } }, "guessBest": "object", "guessCases": "object", "shift": "object|null", "study": { "notes": { "<lessonId>": { "hard": "boolean", "text": "string max 500", "at": "ms" } }, "cards": { "<card id>": "ms, negative = forgotten" }, "today": { "day": "YYYY-MM-DD", "count": "integer" }, "exam": { "date": "YYYY-MM-DD | empty = dropped", "from": "YYYY-MM-DD", "groups": ["department id"], "at": "ms" }, "wrong": { "<lessonId>:<question id>": "ms, negative = still wrong" }, "log": { "YYYY-MM-DD": { "n": "integer", "right": "integer" } }, "mocks": { "<ms>": { "right": "integer", "total": "integer" } } } } },
    "200": { "progress": "same shape, merged" },
    "400 / 401 / 409": "invalid data / not logged in / session of another account"
  },
  "POST /api/quizzes/:id/attempts": {
    "201": { "attemptId": "uuid" }
  },
  "GET /api/quizzes/:id/attempts/:attemptId": {
    "200": { "attempt": { "attemptId": "uuid", "currentIndex": "integer 0-N (N = number of questions, 3–10)", "completed": "boolean", "elapsedMs": "integer 0-30000 (current question)", "waitingNext": "true when the previous question is answered but /next has not been called",
                          "boosts": { "freeze?": { "index": "question index", "elapsedMs": "when it was pressed" }, "shield?": { "index": 0 }, "fifty?": { "index": 0, "removeIndices": ["integer", "integer"] } },
                          "answered": [{ "choice": "stored choice | null", "elapsedMs": "integer", "freeze": "boolean", "shield": "boolean", "fifty": "boolean", "correct": "boolean" }] } },
    "400 / 404": "invalid / unknown attemptId"
  },
  "POST /api/quizzes/:id/next": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 1 to N-1, the question about to be shown" },
    "200": { "elapsedMs": "0 when this call started the clock, else the time already elapsed (a repeated call never resets it)" },
    "400 / 409": "invalid / question not reached yet or attempt completed"
  },
  "POST /api/quizzes/:id/finish": {
    "body": { "attemptId": "uuid" },
    "200": { "quiz": "same public quiz as GET /api/quizzes/:id, without endsInMs; the attempt is completed, unanswered questions are stored as choice null" },
    "400 / 404 / 409": "invalid / unknown attemptId / the quiz has not ended yet. Calling it again on a completed attempt changes nothing"
  },
  "POST /api/quizzes/:id/boost-fifty": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 0 to N-1" },
    "200": { "removeIndices": ["integer", "integer"] },
    "409": "question not open, or already used on another question (persisted in `quiz_attempts.fifty_question_index`, so even sending `fifty: false` to `/check` still locks out reuse on later questions). Calling it again for the same question returns the same two options"
  },
  "POST /api/quizzes/:id/boost": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 0 to N-1, the open question", "boost": "freeze | shield" },
    "200": { "boosts": "same shape as attempt.boosts" },
    "400 / 409": "unknown boost / question not open or boost already used on another question"
  },
  "POST /api/quizzes/:id/check": {
    "body": { "attemptId": "uuid", "questionIndex": "integer 0 to N-1",
              "choice": "single: integer 0-3 | boolean: 0-1 | multiple: integer[] or 100 + bitmask (101-115) | null (timeout)",
              "freeze": "boolean (optional)", "shield": "boolean (optional)", "fifty": "boolean (optional; the three flags count only when the boost was never recorded by /boost or /boost-fifty)" },
    "200": { "correct": "boolean", "correctIndex": "integer (0-3, or 100 + bitmask for multiple)", "correctIndices": "integer[]",
             "explanation": "string", "elapsedMs": "integer, the time the server recorded; the play screen scores with it",
             "replayed": "true when this question was already recorded (idempotent resend)" }
  },
  "POST /api/quizzes/:id/preview-score": {
    "body": { "attemptId": "uuid (server-issued, completed)", "returning": "boolean, optional: this browser already saved a lead for the quiz, so totalPlayers is not +1" },
    "200": { "score": "integer", "correctCount": "integer 0-N", "completionTime": "number (seconds)", "rank": "integer", "totalPlayers": "integer" }
  },
  "POST /api/quizzes/:id/leads": {
    "body": { "fullName": "string 2-100", "playerId": "uuid made by the browser, kept in qlv_lead", "attemptId": "same server-issued attempt (locked per attempt; same playerId retry is idempotent, another playerId returns 409)" },
    "201": { "current": { "score": 0, "correctCount": 0, "completionTime": 0 },
             "best": { "score": 0, "correctCount": 0, "completionTime": 0 },
             "playCount": "integer", "rank": "integer", "totalPlayers": "integer" }
  },
  "GET /api/quizzes/:id/leaderboard": {
    "query": "?player=<playerId>, optional",
    "200": { "quiz": { "id": "uuid", "title": "string", "questionCount": "integer", "endedAt": "ISO-8601 when the quiz has ended (the board still opens), else null" },
             "leaderboard": [{ "rank": 1, "fullName": "string", "isYou": "boolean, true for the row of ?player=", "score": 0, "correctCount": 0, "completionTime": 0 }],
             "updatedAt": "ISO-8601" }
  },
  "Any error (4xx/5xx)": { "error": "Vietnamese sentence shown to the user" }
}
```

Admin APIs (`/api/admin/*`, `/api/quizzes`, `/api/quizzes/generate`, `/api/knowledge`, `/api/quizzes/:id/leads.csv`, owner only) are defined in `backend/server.js`. Admin routes are authorised by the `qlv_admin_session` cookie (`requireAdmin`), not by a header; the frontend sends it with `credentials: 'same-origin'`.
