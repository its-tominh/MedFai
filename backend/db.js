import pg from 'pg';
import { AppError } from './errors.js';

const { Pool } = pg;

let pool = null;

export function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function getPool() {
  if (!isDbConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình cơ sở dữ liệu PostgreSQL (thiếu DATABASE_URL trong file .env).');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on('error', (err) => console.error('[db] Lỗi kết nối nền PostgreSQL:', err.message));
  }
  return pool;
}

async function query(text, params) {
  try {
    return await getPool().query(text, params);
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[db] Truy vấn thất bại:', err.code, err.message);
    if (err.code === '42P01' || err.code === '42703') {
      throw new AppError(503, 'Chưa tạo hoặc cập nhật bảng dữ liệu. Hãy chạy "npm run db:init" trong thư mục backend.');
    }
    if (['ECONNREFUSED', 'ENOTFOUND', '28P01', '3D000', 'ETIMEDOUT'].includes(err.code)) {
      throw new AppError(503, 'Không kết nối được tới PostgreSQL. Kiểm tra DATABASE_URL và trạng thái máy chủ CSDL.');
    }
    throw new AppError(500, 'Lỗi cơ sở dữ liệu. Vui lòng thử lại sau.');
  }
}

export async function checkDb() {
  if (!isDbConfigured()) return { ok: false, message: 'Chưa cấu hình DATABASE_URL' };
  try {
    await query('SELECT 1 FROM quizzes LIMIT 1');
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

const QUIZ_COLUMNS = `id, owner_id, title, topic, hashtags, category, is_public, daily_date, daily_number, source, questions, rag_used, streak_bonus, boosts_enabled, status, starts_at, ends_at, created_at, updated_at`;

let quizSchemaPromise = null;
async function ensureQuizSchema() {
  if (!quizSchemaPromise) {
    quizSchemaPromise = query(`
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS streak_bonus BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS boosts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS hashtags VARCHAR(200);
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS category VARCHAR(50);
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS daily_date DATE;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS daily_number INTEGER;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published'));
      ALTER TABLE quizzes ALTER COLUMN status SET DEFAULT 'draft';
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;
      ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
      CREATE INDEX IF NOT EXISTS idx_quizzes_public_list ON quizzes (status, is_public, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_quizzes_daily_date ON quizzes (daily_date) WHERE daily_date IS NOT NULL;
    `).catch((err) => {
      quizSchemaPromise = null;
      throw err;
    });
  }
  return quizSchemaPromise;
}

export async function createQuiz({
  ownerId, title, topic, hashtags = null, category = null, isPublic = true, source, questions, ragUsed = false, streakBonus = true, boostsEnabled = true, status = 'draft', startsAt = null, endsAt = null,
}) {
  await ensureQuizSchema();
  const { rows } = await query(
    `INSERT INTO quizzes (owner_id, title, topic, hashtags, category, is_public, source, questions, rag_used, streak_bonus, boosts_enabled, status, starts_at, ends_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)
     RETURNING ${QUIZ_COLUMNS}`,
    [ownerId, title, topic || null, hashtags || null, category || null, Boolean(isPublic), source, JSON.stringify(questions), ragUsed, Boolean(streakBonus), Boolean(boostsEnabled), status, startsAt, endsAt]
  );
  return rows[0];
}

export async function getQuiz(id) {
  await ensureQuizSchema();
  const { rows } = await query(
    `SELECT ${QUIZ_COLUMNS} FROM quizzes WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function updateQuiz({ id, ownerId, title, topic, hashtags = null, category = null, isPublic = true, questions, streakBonus = true, boostsEnabled = true, status, startsAt, endsAt }) {
  await ensureQuizSchema();
  const { rows } = await query(
    `UPDATE quizzes
        SET owner_id       = COALESCE(owner_id, $2),
            title          = $3,
            topic          = $4,
            hashtags       = $5,
            category       = $6,
            is_public      = $7,
            questions      = $8::jsonb,
            streak_bonus   = $9,
            boosts_enabled = $10,
            status         = $11,
            starts_at      = $12,
            ends_at        = $13,
            updated_at     = NOW()
      WHERE id = $1 AND (owner_id = $2 OR owner_id IS NULL)
      RETURNING ${QUIZ_COLUMNS}`,
    [id, ownerId, title, topic || null, hashtags || null, category || null, Boolean(isPublic), JSON.stringify(questions), Boolean(streakBonus), Boolean(boostsEnabled), status, startsAt, endsAt]
  );
  return rows[0] || null;
}

// leads_scores giữ 1 dòng / SĐT / quiz: số dòng = số SĐT duy nhất.
// Lượt chơi = số dòng quiz_plays; lấy GREATEST với tổng play_count vì lượt chơi trước khi có quiz_plays
// chỉ còn lại trong leads_scores — nhờ vậy lượt chơi luôn ≥ số SĐT và tỷ lệ không vượt 100%.
export async function listQuizzes(ownerId, limit = 200) {
  await ensureQuizSchema();
  const { rows } = await query(
    `SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.is_public, q.daily_date, q.daily_number, q.source,
            jsonb_array_length(q.questions)::int AS question_count,
            q.streak_bonus, q.boosts_enabled, q.status, q.starts_at, q.ends_at, q.created_at, q.updated_at,
            COUNT(l.id)::int AS lead_count,
            GREATEST(
              COALESCE(SUM(l.play_count), 0),
              (SELECT COUNT(*) FROM quiz_plays p WHERE p.quiz_id = q.id)
            )::int AS play_count
       FROM quizzes q
       LEFT JOIN leads_scores l ON l.quiz_id = q.id
      WHERE q.owner_id = $1
      GROUP BY q.id
      ORDER BY q.created_at DESC
      LIMIT $2`,
    [ownerId, limit]
  );
  return rows;
}

const PUBLIC_QUIZ_SORT_SQL = {
  newest: 'q.created_at DESC',
  popular: 'play_count DESC, q.created_at DESC',
  questions: 'question_count DESC, q.created_at DESC',
};

export async function listPublicQuizzes({ category = null, onlyDaily = false, search = '', sort = 'newest', limit = 15, offset = 0 } = {}) {
  await ensureQuizSchema();
  const conditions = [`q.status = 'published'`, `q.is_public = TRUE`];
  const params = [];
  if (category) {
    params.push(category);
    conditions.push(`COALESCE(q.category, 'khac') = $${params.length}`);
  }
  if (onlyDaily) {
    conditions.push(`q.daily_date IS NOT NULL`);
  }
  const cleanSearch = String(search || '').trim();
  if (cleanSearch) {
    params.push(`%${cleanSearch}%`);
    const p = `$${params.length}`;
    conditions.push(`(q.title ILIKE ${p} OR COALESCE(q.topic, '') ILIKE ${p} OR COALESCE(q.hashtags, '') ILIKE ${p})`);
  }
  const whereSql = conditions.join(' AND ');
  const orderSql = PUBLIC_QUIZ_SORT_SQL[sort] || PUBLIC_QUIZ_SORT_SQL.newest;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const [itemsRes, totalRes, countsRes] = await Promise.all([
    query(
      `SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date::text AS daily_date, q.daily_number,
              q.starts_at, q.ends_at, q.created_at,
              jsonb_array_length(q.questions)::int AS question_count,
              COALESCE(a.display_name, CASE WHEN q.daily_date IS NOT NULL THEN 'MedFai AI' ELSE 'Cộng đồng' END) AS author_name,
              COUNT(l.id)::int AS lead_count,
              GREATEST(
                COALESCE(SUM(l.play_count), 0),
                (SELECT COUNT(*) FROM quiz_plays p WHERE p.quiz_id = q.id)
              )::int AS play_count
         FROM quizzes q
         LEFT JOIN admin_accounts a ON a.id = q.owner_id
         LEFT JOIN leads_scores l ON l.quiz_id = q.id
        WHERE ${whereSql}
        GROUP BY q.id, a.display_name
        ORDER BY ${orderSql}
        LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...params, limit, offset]
    ),
    query(`SELECT COUNT(*)::int AS total FROM quizzes q WHERE ${whereSql}`, params),
    query(
      `SELECT COALESCE(category, 'khac') AS category,
              COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE daily_date IS NOT NULL)::int AS daily_count
         FROM quizzes
        WHERE status = 'published' AND is_public = TRUE
        GROUP BY COALESCE(category, 'khac')`
    ),
  ]);

  const categoryCounts = { all: 0, daily: 0 };
  for (const row of countsRes.rows) {
    categoryCounts[row.category] = row.count;
    categoryCounts.all += row.count;
    categoryCounts.daily += row.daily_count;
  }

  return {
    items: itemsRes.rows,
    total: totalRes.rows[0]?.total || 0,
    categoryCounts,
  };
}

export async function getDailyQuizByDate(dailyDate) {
  await ensureQuizSchema();
  const { rows } = await query(
    `SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date::text AS daily_date, q.daily_number,
            q.starts_at, q.ends_at, q.created_at,
            jsonb_array_length(q.questions)::int AS question_count,
            'MedFai AI'::text AS author_name,
            COUNT(l.id)::int AS lead_count,
            GREATEST(
              COALESCE(SUM(l.play_count), 0),
              (SELECT COUNT(*) FROM quiz_plays p WHERE p.quiz_id = q.id)
            )::int AS play_count
       FROM quizzes q
       LEFT JOIN leads_scores l ON l.quiz_id = q.id
      WHERE q.daily_date = $1::date
      GROUP BY q.id
      LIMIT 1`,
    [dailyDate]
  );
  return rows[0] || null;
}

export async function getRecentDailyTopics(limit = 14) {
  await ensureQuizSchema();
  const { rows } = await query(
    `SELECT topic FROM quizzes WHERE daily_date IS NOT NULL AND topic IS NOT NULL ORDER BY daily_date DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => r.topic);
}

export async function createDailyQuiz({ dailyDate, dailyNumber, title, topic, category, hashtags = '#DailyQuiz', questions }) {
  await ensureQuizSchema();
  const { rows } = await query(
    `INSERT INTO quizzes (owner_id, title, topic, hashtags, category, is_public, daily_date, daily_number, source, questions, rag_used, streak_bonus, boosts_enabled, status)
     VALUES (NULL, $1, $2, $3, $4, TRUE, $5::date, $6, 'ai', $7::jsonb, FALSE, TRUE, TRUE, 'published')
     ON CONFLICT (daily_date) WHERE daily_date IS NOT NULL DO NOTHING
     RETURNING id`,
    [title, topic || null, hashtags || '#DailyQuiz', category || 'khac', dailyDate, dailyNumber, JSON.stringify(questions)]
  );
  return getDailyQuizByDate(dailyDate) || rows[0] || null;
}

// Ghi một lượt chơi hoàn thành; trùng playId (gọi lại cùng lượt) thì bỏ qua.
export async function recordPlay({ playId, quizId, score, correctCount }) {
  await query(
    `INSERT INTO quiz_plays (id, quiz_id, score, correct_count)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
    [playId, quizId, score, correctCount]
  );
}

export async function createQuizAttempt({ attemptId, quizId }) {
  const { rows } = await query(
    `INSERT INTO quiz_attempts (id, quiz_id)
     VALUES ($1, $2)
     RETURNING id, quiz_id, current_index, question_started_at`,
    [attemptId, quizId]
  );
  return rows[0];
}

export async function getQuizAttempt(attemptId, quizId) {
  const { rows } = await query(
    `SELECT id, quiz_id, current_index, answers, question_started_at, completed_at
       FROM quiz_attempts
      WHERE id = $1 AND quiz_id = $2`,
    [attemptId, quizId]
  );
  return rows[0] || null;
}

// Câu tiếp theo chỉ bắt đầu tính giờ sau khi trình duyệt hiện xong phần giải thích (nextDelayMs),
// để người chơi không bị trừ thời gian đọc đề.
export async function recordAttemptAnswer({ attemptId, quizId, questionIndex, answer, completed, nextDelayMs = 0 }) {
  const { rows } = await query(
    `UPDATE quiz_attempts
        SET answers = answers || $4::jsonb,
            current_index = $3,
            question_started_at = CASE WHEN $5 THEN question_started_at
                                       ELSE NOW() + ($7::int * INTERVAL '1 millisecond') END,
            completed_at = CASE WHEN $5 THEN NOW() ELSE NULL END
      WHERE id = $1 AND quiz_id = $2 AND current_index = $6 AND completed_at IS NULL
      RETURNING id, current_index, answers, completed_at`,
    [attemptId, quizId, questionIndex + 1, JSON.stringify([answer]), completed, questionIndex, nextDelayMs]
  );
  return rows[0] || null;
}

// Kết quả mới "tốt hơn" khi điểm cao hơn, hoặc bằng điểm nhưng thời gian hoàn thành ngắn hơn.
const BETTER = `(EXCLUDED.score > leads_scores.score
   OR (EXCLUDED.score = leads_scores.score AND EXCLUDED.completion_time < leads_scores.completion_time))`;

export async function saveLeadScore({ quizId, fullName, phone, score, correctCount, completionTime }) {
  const { rows } = await query(
    `INSERT INTO leads_scores (quiz_id, full_name, phone, score, correct_count, completion_time)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (quiz_id, phone) DO UPDATE SET
       full_name       = EXCLUDED.full_name,
       play_count      = leads_scores.play_count + 1,
       updated_at      = NOW(),
       score           = CASE WHEN ${BETTER} THEN EXCLUDED.score           ELSE leads_scores.score           END,
       correct_count   = CASE WHEN ${BETTER} THEN EXCLUDED.correct_count   ELSE leads_scores.correct_count   END,
       completion_time = CASE WHEN ${BETTER} THEN EXCLUDED.completion_time ELSE leads_scores.completion_time END
     RETURNING score, correct_count, completion_time::float AS completion_time, play_count`,
    [quizId, fullName, phone, score, correctCount, completionTime]
  );
  return rows[0];
}

// Thứ hạng = số người chơi có thành tích tốt hơn + 1.
export async function getRank(quizId, score, completionTime) {
  const { rows } = await query(
    `SELECT
       (SELECT COUNT(*) FROM leads_scores
         WHERE quiz_id = $1 AND (score > $2 OR (score = $2 AND completion_time < $3)))::int + 1 AS rank,
       (SELECT COUNT(*) FROM leads_scores WHERE quiz_id = $1)::int AS total`,
    [quizId, score, completionTime]
  );
  return rows[0];
}

export async function getLeaderboard(quizId) {
  const { rows } = await query(
    `SELECT full_name, phone, score, correct_count, completion_time::float AS completion_time, updated_at
       FROM leads_scores
      WHERE quiz_id = $1
      ORDER BY score DESC, completion_time ASC
      LIMIT 10`,
    [quizId]
  );
  return rows;
}

export async function getLeads(quizId) {
  const { rows } = await query(
    `SELECT full_name, phone, score, correct_count, completion_time::float AS completion_time,
            play_count, created_at, updated_at
       FROM leads_scores
      WHERE quiz_id = $1
      ORDER BY created_at ASC`,
    [quizId]
  );
  return rows;
}

export async function getAdminAccountByIdentifier(identifier) {
  const { rows } = await query(
    `SELECT id, username, email, display_name, password_hash, is_active
       FROM admin_accounts
      WHERE lower(username) = $1 OR lower(email) = $1
      LIMIT 1`,
    [identifier.toLowerCase()]
  );
  return rows[0] || null;
}

export async function getAdminAccountByUsername(username) {
  return getAdminAccountByIdentifier(username);
}

export async function createAdminAccount({ username, email = null, displayName, passwordHash }) {
  const { rows } = await query(
    `INSERT INTO admin_accounts (username, email, display_name, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING id, username, email, display_name, is_active, created_at`,
    [username, email, displayName, passwordHash]
  );
  return rows[0];
}

export async function createAdminSession({ accountId, tokenHash, expiresAt }) {
  const { rows } = await query(
    `INSERT INTO admin_sessions (account_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     RETURNING id, expires_at`,
    [accountId, tokenHash, expiresAt]
  );
  return rows[0];
}

export async function getAdminSessionAccount(tokenHash) {
  const { rows } = await query(
    `SELECT a.id, a.username, a.email, a.display_name
       FROM admin_sessions s
       JOIN admin_accounts a ON a.id = s.account_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW() AND a.is_active = TRUE
      LIMIT 1`,
    [tokenHash]
  );
  return rows[0] || null;
}

export async function deleteAdminSession(tokenHash) {
  await query('DELETE FROM admin_sessions WHERE token_hash = $1', [tokenHash]);
}

export async function deleteExpiredAdminSessions() {
  await query('DELETE FROM admin_sessions WHERE expires_at <= NOW()');
}

const KNOWLEDGE_COLUMNS = `id, title, source_type, source_name, char_count, chunk_count, created_at`;

export async function createKnowledgeDocument({ id, ownerId, title, sourceType, sourceName, charCount, chunkCount }) {
  const { rows } = await query(
    `INSERT INTO knowledge_documents (id, owner_id, title, source_type, source_name, char_count, chunk_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${KNOWLEDGE_COLUMNS}`,
    [id, ownerId, title, sourceType, sourceName || null, charCount, chunkCount]
  );
  return rows[0];
}

export async function listKnowledgeDocuments(ownerId) {
  const { rows } = await query(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM knowledge_documents WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
    [ownerId]
  );
  return rows;
}

export async function getKnowledgeDocument(id, ownerId) {
  const { rows } = await query(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM knowledge_documents WHERE id = $1 AND owner_id = $2`,
    [id, ownerId]
  );
  return rows[0] || null;
}

// Xoá quiz của đúng chủ sở hữu; lượt chơi, attempt và lead của quiz bị xoá theo (ON DELETE CASCADE).
export async function deleteQuiz(id, ownerId) {
  const { rowCount } = await query('DELETE FROM quizzes WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  return rowCount > 0;
}

export async function deleteKnowledgeDocument(id, ownerId) {
  await query('DELETE FROM knowledge_documents WHERE id = $1 AND owner_id = $2', [id, ownerId]);
}

export async function countKnowledgeDocuments(ownerId) {
  const { rows } = await query('SELECT COUNT(*)::int AS n FROM knowledge_documents WHERE owner_id = $1', [ownerId]);
  return rows[0].n;
}

export async function claimLegacyQuizzes(ownerId) {
  await query('UPDATE quizzes SET owner_id = $1 WHERE owner_id IS NULL', [ownerId]);
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
}
