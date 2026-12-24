-- quiz-lead-vibe2026 — PostgreSQL schema (PostgreSQL 13+; gen_random_uuid() là hàm có sẵn từ bản 13)
-- Chạy: npm run db:init   hoặc dán toàn bộ file này vào SQL Editor của Neon

CREATE TABLE IF NOT EXISTS admin_accounts (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(50) NOT NULL UNIQUE,
    email         VARCHAR(254),
    display_name  VARCHAR(100) NOT NULL,
    password_hash TEXT        NOT NULL,
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS email VARCHAR(254);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_accounts_email ON admin_accounts (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_sessions (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id    UUID        NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    token_hash    TEXT        NOT NULL UNIQUE,
    expires_at    TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_account ON admin_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS quizzes (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    title       VARCHAR(200) NOT NULL,
    topic       VARCHAR(200),
    source      VARCHAR(10)  NOT NULL CHECK (source IN ('manual', 'ai')),
    -- Mảng 3–10 phần tử: { "questionType", "question", "options": [2|4 text], "correctIndex", "correctIndices"?, "explanation" }
    questions   JSONB        NOT NULL CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) BETWEEN 3 AND 10),
    rag_used      BOOLEAN      NOT NULL DEFAULT FALSE,
    streak_bonus  BOOLEAN      NOT NULL DEFAULT TRUE,
    boosts_enabled BOOLEAN     NOT NULL DEFAULT TRUE,
    hashtags      VARCHAR(200),
    category      VARCHAR(50),
    is_public     BOOLEAN      NOT NULL DEFAULT TRUE,
    daily_date    DATE,
    daily_number  INTEGER,
    status        VARCHAR(10)  NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    starts_at   TIMESTAMPTZ,
    ends_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS streak_bonus BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS boosts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS hashtags VARCHAR(200);
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS category VARCHAR(50);
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS daily_date DATE;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS daily_number INTEGER;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published'));
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_quizzes_created_at ON quizzes (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quizzes_public_list ON quizzes (status, is_public, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_quizzes_daily_date ON quizzes (daily_date) WHERE daily_date IS NOT NULL;

-- Danh mục tài liệu trong kho tri thức: vector nằm ở Pinecone (namespace riêng mỗi tài khoản),
-- bảng này giữ thông tin để liệt kê và xoá đúng các vector "<id>#0" … "<id>#<chunk_count - 1>".
CREATE TABLE IF NOT EXISTS knowledge_documents (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id     UUID         NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    title        VARCHAR(150) NOT NULL,
    source_type  VARCHAR(10)  NOT NULL CHECK (source_type IN ('text', 'file', 'url')),
    source_name  VARCHAR(500),
    char_count   INTEGER      NOT NULL CHECK (char_count >= 0),
    chunk_count  INTEGER      NOT NULL CHECK (chunk_count >= 0),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_documents_owner ON knowledge_documents (owner_id, created_at DESC);

-- Mỗi số điện thoại có 1 dòng / quiz; khi chơi lại chỉ giữ thành tích tốt nhất.
CREATE TABLE IF NOT EXISTS leads_scores (
    id               BIGSERIAL     PRIMARY KEY,
    quiz_id          UUID          NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    full_name        VARCHAR(100)  NOT NULL,
    phone            VARCHAR(15)   NOT NULL,
    score            INTEGER       NOT NULL CHECK (score >= 0),
    correct_count    SMALLINT      NOT NULL CHECK (correct_count BETWEEN 0 AND 10),
    completion_time  NUMERIC(7,2)  NOT NULL CHECK (completion_time >= 0),  -- tổng số giây trả lời các câu
    play_count       INTEGER       NOT NULL DEFAULT 1,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_leads_scores_quiz_phone UNIQUE (quiz_id, phone)
);

-- Phục vụ truy vấn bảng xếp hạng: ORDER BY score DESC, completion_time ASC LIMIT 10
CREATE INDEX IF NOT EXISTS idx_leads_scores_rank ON leads_scores (quiz_id, score DESC, completion_time ASC);

-- Mỗi lượt chơi hoàn thành, kể cả khách KHÔNG để lại SĐT: dùng để tính tỷ lệ để lại SĐT.
-- id = playId do trình duyệt sinh cho mỗi lượt, nên gọi lại /preview-score (bấm Back, tải lại) không bị đếm trùng.
CREATE TABLE IF NOT EXISTS quiz_plays (
    id             UUID         PRIMARY KEY,
    quiz_id        UUID         NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    score          INTEGER      NOT NULL CHECK (score >= 0),
    correct_count  SMALLINT     NOT NULL CHECK (correct_count BETWEEN 0 AND 10),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_plays_quiz ON quiz_plays (quiz_id);

-- Attempt do máy chủ cấp: khóa thứ tự câu hỏi và thời gian, không tin dữ liệu chấm điểm do trình duyệt tự gửi.
CREATE TABLE IF NOT EXISTS quiz_attempts (
    id                  UUID        PRIMARY KEY,
    quiz_id             UUID        NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    current_index       SMALLINT    NOT NULL DEFAULT 0 CHECK (current_index BETWEEN 0 AND 10),
    answers             JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers) = 'array'),
    question_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_quiz ON quiz_attempts (quiz_id, created_at DESC);

-- Quiz 3–10 câu (trước đây cố định 5): CSDL tạo từ bản cũ vẫn giữ ràng buộc "= 5" / "<= 5" nên phải thay bằng ràng buộc mới.
-- Chỉ nới điều kiện kiểm tra, không đụng dữ liệu; chạy lại nhiều lần vẫn an toàn (bỏ rồi tạo lại cùng tên).
ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_questions_check;
ALTER TABLE quizzes ADD CONSTRAINT quizzes_questions_check
  CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) BETWEEN 3 AND 10);
ALTER TABLE leads_scores DROP CONSTRAINT IF EXISTS leads_scores_correct_count_check;
ALTER TABLE leads_scores ADD CONSTRAINT leads_scores_correct_count_check CHECK (correct_count BETWEEN 0 AND 10);
ALTER TABLE quiz_plays DROP CONSTRAINT IF EXISTS quiz_plays_correct_count_check;
ALTER TABLE quiz_plays ADD CONSTRAINT quiz_plays_correct_count_check CHECK (correct_count BETWEEN 0 AND 10);
ALTER TABLE quiz_attempts DROP CONSTRAINT IF EXISTS quiz_attempts_current_index_check;
ALTER TABLE quiz_attempts ADD CONSTRAINT quiz_attempts_current_index_check CHECK (current_index BETWEEN 0 AND 10);
