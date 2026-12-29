-- quiz-lead-vibe2026 — PostgreSQL schema (PostgreSQL 13+; gen_random_uuid() là hàm có sẵn từ bản 13)
-- Chạy: npm run db:init   hoặc dán toàn bộ file này vào SQL Editor của Neon

CREATE TABLE IF NOT EXISTS admin_accounts (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    username          VARCHAR(50)  NOT NULL UNIQUE,
    email             VARCHAR(254),
    email_verified_at TIMESTAMPTZ,
    display_name      VARCHAR(100) NOT NULL,
    avatar_url        VARCHAR(500),
    password_hash     TEXT,
    is_active         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS email VARCHAR(254);
ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500);
ALTER TABLE admin_accounts ALTER COLUMN password_hash DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_accounts_email ON admin_accounts (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_identities (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id        UUID         NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    provider          VARCHAR(30)  NOT NULL CHECK (provider IN ('google', 'microsoft', 'facebook')),
    provider_user_id  VARCHAR(200) NOT NULL,
    provider_email    VARCHAR(254),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_account_identities_provider UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS idx_account_identities_account ON account_identities (account_id);

CREATE TABLE IF NOT EXISTS auth_challenges (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose     VARCHAR(20)  NOT NULL CHECK (purpose IN ('email_login', 'password_reset', 'email_verify')),
    email       VARCHAR(254) NOT NULL,
    account_id  UUID         REFERENCES admin_accounts(id) ON DELETE CASCADE,
    code_hash   TEXT         NOT NULL,
    attempts    SMALLINT     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    expires_at  TIMESTAMPTZ  NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_lookup ON auth_challenges (purpose, lower(email), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_challenges_expiry ON auth_challenges (expires_at);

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

-- scope 'shared' = kho y khoa chung mà mọi tài khoản đều tìm được. embedded_count = số đoạn đã có vector: nhỏ hơn
-- chunk_count nghĩa là đang nạp dở, NULL là tài liệu nạp trước khi có cột này (đã đủ vector).
-- vector_namespace = ngăn Pinecone lúc nạp, nên đổi PINECONE_NAMESPACE vẫn tìm và xoá đúng tài liệu cũ.
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS scope VARCHAR(10) NOT NULL DEFAULT 'private' CHECK (scope IN ('private', 'shared'));
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS embedded_count INTEGER CHECK (embedded_count >= 0);
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS page_count INTEGER CHECK (page_count > 0);
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS vector_namespace VARCHAR(200);
CREATE INDEX IF NOT EXISTS idx_knowledge_documents_shared ON knowledge_documents (title) WHERE scope = 'shared';

-- Chữ của từng đoạn, để nạp giáo trình dài thành nhiều lượt và nạp tiếp khi bị ngắt giữa chừng.
CREATE TABLE IF NOT EXISTS knowledge_chunks (
    document_id  UUID         NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
    chunk_index  INTEGER      NOT NULL CHECK (chunk_index >= 0),
    page_from    INTEGER,
    page_to      INTEGER,
    section      VARCHAR(150),
    content      TEXT         NOT NULL,
    PRIMARY KEY (document_id, chunk_index)
);

-- File đang tải lên theo từng phần (Vercel chỉ nhận tối đa 4,5 MB mỗi yêu cầu); xoá ngay sau khi đọc xong.
CREATE TABLE IF NOT EXISTS knowledge_uploads (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    UUID         NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    file_name   VARCHAR(255) NOT NULL,
    byte_size   INTEGER      NOT NULL CHECK (byte_size > 0),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_uploads_owner ON knowledge_uploads (owner_id);

CREATE TABLE IF NOT EXISTS knowledge_upload_parts (
    upload_id   UUID     NOT NULL REFERENCES knowledge_uploads(id) ON DELETE CASCADE,
    part_index  SMALLINT NOT NULL CHECK (part_index >= 0),
    data        BYTEA    NOT NULL,
    PRIMARY KEY (upload_id, part_index)
);

-- Mỗi người chơi có 1 dòng / quiz; khi chơi lại chỉ giữ thành tích tốt nhất.
CREATE TABLE IF NOT EXISTS leads_scores (
    id               BIGSERIAL     PRIMARY KEY,
    quiz_id          UUID          NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    full_name        VARCHAR(100)  NOT NULL,
    phone            VARCHAR(15)   NOT NULL,  -- tên cũ: nay là mã người chơi ẩn danh, app không thu số điện thoại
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

-- Mỗi lượt chơi hoàn thành, kể cả khách không lưu điểm: dùng để tính tỷ lệ lưu điểm.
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
    lead_submitted_at   TIMESTAMPTZ,
    lead_player         VARCHAR(15),
    boosts              JSONB       NOT NULL DEFAULT '{}'::jsonb,
    fifty_question_index SMALLINT   CHECK (fifty_question_index IS NULL OR fifty_question_index BETWEEN 0 AND 9),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS lead_submitted_at TIMESTAMPTZ;
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS lead_player VARCHAR(15);
-- Quyền trợ giúp ghi ngay lúc bấm: { freeze: { index, elapsedMs }, shield: { index }, fifty: { index } }, tải lại trang không dùng được lần hai.
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS boosts JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS fifty_question_index SMALLINT;
ALTER TABLE quiz_attempts DROP CONSTRAINT IF EXISTS quiz_attempts_fifty_question_index_check;
ALTER TABLE quiz_attempts ADD CONSTRAINT quiz_attempts_fifty_question_index_check
  CHECK (fifty_question_index IS NULL OR fifty_question_index BETWEEN 0 AND 9);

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

-- ===== Tiến độ học, hạn mức AI, dùng thử và thanh toán =====
-- App dùng study_progress, activity_progress (đồng bộ khi đã đăng nhập) và ai_usage; subscriptions + plans chỉ được đọc khi bật
-- AI_LIMITS_ENABLED. payments chưa được dùng.

-- Tiến độ từng bài của trang Study, tương ứng qlv_study_progress / qlv_study_review / qlv_study_seen.
CREATE TABLE IF NOT EXISTS study_progress (
    account_id       UUID         NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    node_id          VARCHAR(100) NOT NULL,
    status           VARCHAR(10)  NOT NULL DEFAULT 'learning' CHECK (status IN ('learning', 'known')),
    review_step      SMALLINT     NOT NULL DEFAULT 0 CHECK (review_step >= 0),
    due_at           TIMESTAMPTZ,
    last_answered_at TIMESTAMPTZ,
    seen_questions   JSONB        NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(seen_questions) = 'array'),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (account_id, node_id)
);

CREATE INDEX IF NOT EXISTS idx_study_progress_due ON study_progress (account_id, due_at);

-- Phần còn lại, mỗi loại một khối JSON như trong localStorage: qlv_guess_best, qlv_guess_cases, qlv_shift.
CREATE TABLE IF NOT EXISTS activity_progress (
    account_id  UUID        NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    activity    VARCHAR(20) NOT NULL CHECK (activity IN ('guess_best', 'guess_cases', 'shift')),
    data        JSONB       NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (account_id, activity)
);

-- Gói dịch vụ: giá, số ngày dùng thử và hạn mức AI là dữ liệu, đổi bằng UPDATE chứ không sửa code.
-- Hạn mức NULL = không giới hạn. Chưa có gói nào được tạo sẵn vì giá và hạn mức chưa chốt.
CREATE TABLE IF NOT EXISTS plans (
    code              VARCHAR(30)  PRIMARY KEY,
    name              VARCHAR(100) NOT NULL,
    price_vnd         INTEGER      NOT NULL CHECK (price_vnd >= 0),
    duration_days     INTEGER      CHECK (duration_days > 0),             -- NULL = không hết hạn
    trial_days        INTEGER      NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
    ai_daily_limit    INTEGER      CHECK (ai_daily_limit >= 0),
    ai_monthly_limit  INTEGER      CHECK (ai_monthly_limit >= 0),
    is_active         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id  UUID        NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    plan_code   VARCHAR(30) NOT NULL REFERENCES plans(code) ON UPDATE CASCADE,
    is_trial    BOOLEAN     NOT NULL DEFAULT FALSE,
    status      VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
    starts_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at     TIMESTAMPTZ CHECK (ends_at > starts_at),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mỗi tài khoản chỉ dùng thử một lần và chỉ có một gói đang hiệu lực.
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_trial ON subscriptions (account_id) WHERE is_trial;
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_active ON subscriptions (account_id) WHERE status = 'active';

-- Mỗi lần gọi AI thành công một dòng; đếm theo ngày/tháng rồi so với hạn mức của gói.
CREATE TABLE IF NOT EXISTS ai_usage (
    id          BIGSERIAL   PRIMARY KEY,
    account_id  UUID        NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    kind        VARCHAR(20) NOT NULL CHECK (kind IN ('generate_quiz', 'ingest_document')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_account ON ai_usage (account_id, created_at DESC);

-- Xoá tài khoản vẫn giữ giao dịch để đối soát. (provider, provider_ref) chống ghi trùng khi cổng thanh toán báo lại nhiều lần.
CREATE TABLE IF NOT EXISTS payments (
    id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id       UUID         REFERENCES admin_accounts(id) ON DELETE SET NULL,
    subscription_id  UUID         REFERENCES subscriptions(id) ON DELETE SET NULL,
    plan_code        VARCHAR(30)  NOT NULL REFERENCES plans(code) ON UPDATE CASCADE,
    amount_vnd       INTEGER      NOT NULL CHECK (amount_vnd >= 0),
    provider         VARCHAR(30)  NOT NULL,
    provider_ref     VARCHAR(200) NOT NULL,
    status           VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
    paid_at          TIMESTAMPTZ,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payments_provider_ref UNIQUE (provider, provider_ref)
);

CREATE INDEX IF NOT EXISTS idx_payments_account ON payments (account_id, created_at DESC);

-- Thời điểm người học đổi trạng thái bài: đồng bộ hai máy thì lần đổi sau thắng. 'none' = người học đã tự đặt lại thành chưa học.
ALTER TABLE study_progress ADD COLUMN IF NOT EXISTS status_at TIMESTAMPTZ;
ALTER TABLE study_progress DROP CONSTRAINT IF EXISTS study_progress_status_check;
ALTER TABLE study_progress ADD CONSTRAINT study_progress_status_check CHECK (status IN ('none', 'learning', 'known'));

-- study_extra = { notes, cards, today, exam, wrong, log }: ghi chú, dấu bài khó, thẻ đã nhớ, mục tiêu ngày, lịch thi, sổ câu sai và nhật ký ngày của Study.
ALTER TABLE activity_progress DROP CONSTRAINT IF EXISTS activity_progress_activity_check;
ALTER TABLE activity_progress ADD CONSTRAINT activity_progress_activity_check
    CHECK (activity IN ('guess_best', 'guess_cases', 'shift', 'study_extra'));

-- Mỗi lần gọi AI ghi một dòng 'running' trước khi gọi, xong mới ghi kết quả, token và chi phí ước tính (NULL = không biết).
-- account_id NULL = Daily Quiz do máy chủ tự tạo.
ALTER TABLE ai_usage ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'ok';
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS model VARCHAR(100);
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS input_tokens INTEGER;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS output_tokens INTEGER;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS cost_vnd NUMERIC(12,2);
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_status_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_status_check CHECK (status IN ('running', 'ok', 'failed'));
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_kind_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK (kind IN ('generate_quiz', 'ingest_document', 'ingest_continue', 'daily_quiz', 'chat'));
CREATE INDEX IF NOT EXISTS idx_ai_usage_created_at ON ai_usage (created_at DESC);

-- Hình tách từ sách giải phẫu để làm câu hỏi "che tên". image = PNG xám 2 bit; labels = [{ name, boxes: [[x0, y0, x1, y1]] }] theo điểm ảnh; context = tên bài chứa hình.
CREATE TABLE IF NOT EXISTS book_figures (
    id       UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    book     VARCHAR(200) NOT NULL,
    page     INTEGER      NOT NULL CHECK (page > 0),
    position INTEGER      NOT NULL DEFAULT 0,
    number   VARCHAR(10),
    caption  VARCHAR(300),
    context  VARCHAR(300),
    labels   JSONB        NOT NULL,
    image    BYTEA        NOT NULL,
    CONSTRAINT uq_book_figures UNIQUE (book, page, position)
);

-- Tìm theo từ khoá trong tài liệu ('simple' vì PostgreSQL không có từ điển tiếng Việt; khớp theo cụm từ liền nhau).
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS content_words tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_words ON knowledge_chunks USING GIN (content_words);
