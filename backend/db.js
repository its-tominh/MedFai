import pg from 'pg';
import { AppError } from './errors.js';
import { mergeProgress } from './progressRules.js';
import { normalizeQuizCategory, QUIZ_CATEGORY_KEYS } from './quizRules.js';

const { Pool } = pg;

let pool = null;

export function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

// Neon và PostgreSQL công khai dùng chứng chỉ CA hợp lệ nên mặc định xác thực TLS.
// Chỉ tắt kiểm tra chứng chỉ khi môi trường cục bộ đặt rõ DATABASE_SSL_ALLOW_SELF_SIGNED=true.
export function pgSslConfig(env = process.env) {
  if (env.DATABASE_SSL !== 'true') return undefined;
  return { rejectUnauthorized: env.DATABASE_SSL_ALLOW_SELF_SIGNED !== 'true' };
}

function getPool() {
  if (!isDbConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình cơ sở dữ liệu PostgreSQL (thiếu DATABASE_URL trong file .env).');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: pgSslConfig(),
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on('error', (err) => console.error('[db] Lỗi kết nối nền PostgreSQL:', err.message));
  }
  return pool;
}

// Mọi kết nối đều đang bận: `pg` báo lỗi này sau connectionTimeoutMillis và không kèm mã.
const BUSY_MESSAGE = 'Máy chủ đang quá đông. Vui lòng thử lại sau ít giây.';
const isPoolTimeout = (err) => !err.code && /timeout exceeded when trying to connect/i.test(err.message);

async function query(text, params, client = getPool()) {
  try {
    return await client.query(text, params);
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[db] Truy vấn thất bại:', err.code, err.message);
    if (isPoolTimeout(err)) throw new AppError(503, BUSY_MESSAGE);
    if (err.code === '42P01' || err.code === '42703' || err.constraint === 'ai_usage_kind_check') {
      throw Object.assign(new AppError(503, 'Chưa tạo hoặc cập nhật bảng dữ liệu. Hãy chạy "npm run db:init" trong thư mục backend.'), { missingSchema: true });
    }
    if (['ECONNREFUSED', 'ENOTFOUND', '28P01', '3D000', 'ETIMEDOUT'].includes(err.code)) {
      throw new AppError(503, 'Không kết nối được tới PostgreSQL. Kiểm tra DATABASE_URL và trạng thái máy chủ CSDL.');
    }
    throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu. Vui lòng thử lại sau.'), { code: err.code, constraint: err.constraint });
  }
}

function toConnectError(err) {
  if (err instanceof AppError) return err;
  console.error('[db] Không mở được kết nối PostgreSQL:', err.code, err.message);
  if (isPoolTimeout(err)) return new AppError(503, BUSY_MESSAGE);
  return new AppError(503, 'Không kết nối được tới PostgreSQL. Kiểm tra DATABASE_URL và trạng thái máy chủ CSDL.');
}

async function transaction(run) {
  const client = await getPool().connect().catch((err) => { throw toConnectError(err); });
  let broken;
  try {
    await query('BEGIN', [], client);
    const result = await run((text, params) => query(text, params, client));
    await query('COMMIT', [], client);
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackErr) => { broken = rollbackErr; });
    throw err;
  } finally {
    client.release(broken);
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

export async function createQuiz({
  ownerId, title, topic, hashtags = null, category = null, isPublic = true, source, questions, ragUsed = false, streakBonus = true, boostsEnabled = true, status = 'draft', startsAt = null, endsAt = null,
}) {
  const { rows } = await query(
    `INSERT INTO quizzes (owner_id, title, topic, hashtags, category, is_public, source, questions, rag_used, streak_bonus, boosts_enabled, status, starts_at, ends_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)
     RETURNING ${QUIZ_COLUMNS}`,
    [ownerId, title, topic || null, hashtags || null, category || null, Boolean(isPublic), source, JSON.stringify(questions), ragUsed, Boolean(streakBonus), Boolean(boostsEnabled), status, startsAt, endsAt]
  );
  invalidateInferredCategories();
  return rows[0];
}

export async function getQuiz(id) {
  const { rows } = await query(
    `SELECT ${QUIZ_COLUMNS} FROM quizzes WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function updateQuiz({ id, ownerId, title, topic, hashtags = null, category = null, isPublic = true, questions, streakBonus = true, boostsEnabled = true, status, startsAt, endsAt }) {
  const { rows } = await query(
    `UPDATE quizzes
        SET title          = $3,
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
      WHERE id = $1 AND owner_id = $2
      RETURNING ${QUIZ_COLUMNS}`,
    [id, ownerId, title, topic || null, hashtags || null, category || null, Boolean(isPublic), JSON.stringify(questions), Boolean(streakBonus), Boolean(boostsEnabled), status, startsAt, endsAt]
  );
  if (rows[0]) invalidateInferredCategories();
  return rows[0] || null;
}

// leads_scores giữ 1 dòng / người chơi / quiz: số dòng = số người đã lưu điểm.
// Lượt chơi = số dòng quiz_plays; lấy GREATEST với tổng play_count vì lượt chơi trước khi có quiz_plays
// chỉ còn lại trong leads_scores — nhờ vậy lượt chơi luôn ≥ số người lưu điểm và tỷ lệ không vượt 100%.
export async function listQuizzes(ownerId, limit = 200) {
  const { rows } = await query(
    `WITH scoped AS (
       SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.is_public, q.daily_date, q.daily_number, q.source, q.rag_used,
              jsonb_array_length(q.questions)::int AS question_count,
              q.streak_bonus, q.boosts_enabled, q.status, q.starts_at, q.ends_at, q.created_at, q.updated_at
         FROM quizzes q
        WHERE q.owner_id = $1
        ORDER BY q.created_at DESC
        LIMIT $2
     ),
     lead_stats AS (
       SELECT quiz_id, COUNT(*)::int AS lead_count, COALESCE(SUM(play_count), 0)::bigint AS lead_plays
         FROM leads_scores
        WHERE quiz_id IN (SELECT id FROM scoped)
        GROUP BY quiz_id
     ),
     play_stats AS (
       SELECT quiz_id, COUNT(*)::bigint AS recorded_plays
         FROM quiz_plays
        WHERE quiz_id IN (SELECT id FROM scoped)
        GROUP BY quiz_id
     )
     SELECT s.*,
            COALESCE(ls.lead_count, 0)::int AS lead_count,
            GREATEST(COALESCE(ls.lead_plays, 0), COALESCE(ps.recorded_plays, 0))::int AS play_count
       FROM scoped s
       LEFT JOIN lead_stats ls ON ls.quiz_id = s.id
       LEFT JOIN play_stats ps ON ps.quiz_id = s.id
      ORDER BY s.created_at DESC`,
    [ownerId, limit]
  );
  return rows;
}

const PUBLIC_QUIZ_SORT_SQL = {
  newest: 'q.created_at DESC',
  popular: 'play_count DESC, q.created_at DESC',
  questions: 'question_count DESC, q.created_at DESC',
};

// Database dùng chung với LaziFai: quiz tạo trước ngày MedFai bắt đầu là quiz cũ của LaziFai (trà sữa, cà phê...).
// Chỉ ẩn khỏi Danh sách quiz, dữ liệu và link /?quiz=<id> vẫn giữ nguyên. Xoá điều kiện này là quiz cũ hiện lại.
const MEDFAI_QUIZZES_SQL = `created_at >= TIMESTAMPTZ '2026-12-22 00:00:00+07'`;

// Quiz chưa lưu phân loại (cột category trống) được suy ra từ chủ đề và tiêu đề bằng đúng hàm tạo nhãn hiển thị,
// để bộ lọc, số đếm và nhãn luôn khớp nhau mà không phải sửa dữ liệu.
// Giữ cache ngắn (60s, xoá ngay khi tạo/sửa/xoá quiz) để không chạy thêm truy vấn tuần tự trên mỗi lượt mở trang.
const INFERRED_CATEGORIES_TTL_MS = 60_000;
let inferredCategoriesCache = { until: 0, promise: null };

function invalidateInferredCategories() {
  inferredCategoriesCache = { until: 0, promise: null };
}

async function inferPublicCategories() {
  const now = Date.now();
  if (inferredCategoriesCache.promise && now < inferredCategoriesCache.until) {
    return inferredCategoriesCache.promise;
  }
  const promise = query(
    `SELECT id, title, topic, category, daily_date IS NOT NULL AS is_daily
       FROM quizzes
      WHERE status = 'published' AND is_public = TRUE AND ${MEDFAI_QUIZZES_SQL}
        AND (category IS NULL OR category <> ALL($1::text[]))`,
    [QUIZ_CATEGORY_KEYS]
  ).then(({ rows }) => rows.map((q) => ({ id: q.id, isDaily: q.is_daily, category: normalizeQuizCategory(q.category, q) })))
    .catch((err) => {
      if (inferredCategoriesCache.promise === promise) invalidateInferredCategories();
      throw err;
    });
  inferredCategoriesCache = { until: now + INFERRED_CATEGORIES_TTL_MS, promise };
  return promise;
}

// Bỏ dấu tiếng Việt và chữ hoa ngay trong SQL để "than" tìm ra "Thận". `expression` là đoạn SQL viết sẵn trong mã, không phải dữ liệu người dùng.
const plainTextSql = (expression) => `lower(translate(regexp_replace(normalize(${expression}, NFD), '[\\u0300-\\u036f]', '', 'g'), 'đĐ', 'dd'))`;

export async function listPublicQuizzes({ category = null, onlyDaily = false, search = '', sort = 'newest', limit = 15, offset = 0 } = {}) {
  const inferred = category ? await inferPublicCategories() : null;
  const conditions = [`q.status = 'published'`, `q.is_public = TRUE`, `q.${MEDFAI_QUIZZES_SQL}`];
  const params = [];
  if (category) {
    params.push(category, inferred.filter((q) => q.category === category).map((q) => q.id));
    conditions.push(`(q.category = $${params.length - 1} OR q.id = ANY($${params.length}::uuid[]))`);
  }
  if (onlyDaily) {
    conditions.push(`q.daily_date IS NOT NULL`);
  }
  const cleanSearch = String(search || '').trim();
  if (cleanSearch) {
    params.push(cleanSearch);
    const p = plainTextSql(`$${params.length}::text`);
    conditions.push(`position(${p} IN ${plainTextSql(`concat_ws(' | ', q.title, q.topic, q.hashtags)`)}) > 0`);
  }
  const whereSql = conditions.join(' AND ');
  const orderSql = PUBLIC_QUIZ_SORT_SQL[sort] || PUBLIC_QUIZ_SORT_SQL.newest;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const itemsSql = sort === 'popular'
    ? `WITH matched AS (
         SELECT q.id, q.owner_id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date::text AS daily_date, q.daily_number,
                q.starts_at, q.ends_at, q.created_at,
                jsonb_array_length(q.questions)::int AS question_count
           FROM quizzes q
          WHERE ${whereSql}
       ),
       lead_stats AS (
         SELECT quiz_id, COUNT(*)::int AS lead_count, COALESCE(SUM(play_count), 0)::bigint AS lead_plays
           FROM leads_scores
          WHERE quiz_id IN (SELECT id FROM matched)
          GROUP BY quiz_id
       ),
       play_stats AS (
         SELECT quiz_id, COUNT(*)::bigint AS recorded_plays
           FROM quiz_plays
          WHERE quiz_id IN (SELECT id FROM matched)
          GROUP BY quiz_id
       )
       SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date, q.daily_number,
              q.starts_at, q.ends_at, q.created_at, q.question_count,
              COALESCE(a.display_name, CASE WHEN q.daily_date IS NOT NULL THEN 'MedFai AI' ELSE 'Cộng đồng' END) AS author_name,
              COALESCE(ls.lead_count, 0)::int AS lead_count,
              GREATEST(COALESCE(ls.lead_plays, 0), COALESCE(ps.recorded_plays, 0))::int AS play_count
         FROM matched q
         LEFT JOIN admin_accounts a ON a.id = q.owner_id
         LEFT JOIN lead_stats ls ON ls.quiz_id = q.id
         LEFT JOIN play_stats ps ON ps.quiz_id = q.id
        ORDER BY play_count DESC, q.created_at DESC
        LIMIT $${limitParam} OFFSET $${offsetParam}`
    : `WITH page_quizzes AS (
         SELECT q.id, q.owner_id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date::text AS daily_date, q.daily_number,
                q.starts_at, q.ends_at, q.created_at,
                jsonb_array_length(q.questions)::int AS question_count
           FROM quizzes q
          WHERE ${whereSql}
          ORDER BY ${orderSql}
          LIMIT $${limitParam} OFFSET $${offsetParam}
       ),
       lead_stats AS (
         SELECT quiz_id, COUNT(*)::int AS lead_count, COALESCE(SUM(play_count), 0)::bigint AS lead_plays
           FROM leads_scores
          WHERE quiz_id IN (SELECT id FROM page_quizzes)
          GROUP BY quiz_id
       ),
       play_stats AS (
         SELECT quiz_id, COUNT(*)::bigint AS recorded_plays
           FROM quiz_plays
          WHERE quiz_id IN (SELECT id FROM page_quizzes)
          GROUP BY quiz_id
       )
       SELECT q.id, q.title, q.topic, q.hashtags, q.category, q.source, q.daily_date, q.daily_number,
              q.starts_at, q.ends_at, q.created_at, q.question_count,
              COALESCE(a.display_name, CASE WHEN q.daily_date IS NOT NULL THEN 'MedFai AI' ELSE 'Cộng đồng' END) AS author_name,
              COALESCE(ls.lead_count, 0)::int AS lead_count,
              GREATEST(COALESCE(ls.lead_plays, 0), COALESCE(ps.recorded_plays, 0))::int AS play_count
         FROM page_quizzes q
         LEFT JOIN admin_accounts a ON a.id = q.owner_id
         LEFT JOIN lead_stats ls ON ls.quiz_id = q.id
         LEFT JOIN play_stats ps ON ps.quiz_id = q.id
        ORDER BY ${orderSql}`;

  const [itemsRes, totalRes, countsRes, inferredAll] = await Promise.all([
    query(itemsSql, [...params, limit, offset]),
    query(`SELECT COUNT(*)::int AS total FROM quizzes q WHERE ${whereSql}`, params),
    query(
      `SELECT category,
              COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE daily_date IS NOT NULL)::int AS daily_count
         FROM quizzes
        WHERE status = 'published' AND is_public = TRUE AND ${MEDFAI_QUIZZES_SQL}
          AND category = ANY($1::text[])
        GROUP BY category`,
      [QUIZ_CATEGORY_KEYS]
    ),
    inferred ? Promise.resolve(inferred) : inferPublicCategories(),
  ]);

  const categoryCounts = { all: 0, daily: 0 };
  const inferredRows = inferredAll.map((q) => ({ category: q.category, count: 1, daily_count: q.isDaily ? 1 : 0 }));
  for (const row of [...countsRes.rows, ...inferredRows]) {
    categoryCounts[row.category] = (categoryCounts[row.category] || 0) + row.count;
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
  const { rows } = await query(
    `SELECT topic FROM quizzes WHERE daily_date IS NOT NULL AND topic IS NOT NULL ORDER BY daily_date DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => r.topic);
}

// Câu AI đã soạn trước đây cho đúng chủ đề này (`ownerId` null = Daily Quiz), mới nhất trước, để lần sau hỏi ý khác.
export async function listAskedQuestions({ ownerId = null, topic, limit = 20 }) {
  const { rows } = await query(
    `SELECT item->>'question' AS question
       FROM quizzes q, jsonb_array_elements(q.questions) WITH ORDINALITY AS e(item, position)
      WHERE q.source = 'ai' AND q.owner_id IS NOT DISTINCT FROM $1::uuid AND lower(q.topic) = lower($2)
      ORDER BY q.created_at DESC, e.position
      LIMIT $3`,
    [ownerId, topic, limit]
  );
  return rows.map((r) => r.question).filter(Boolean);
}

export async function createDailyQuiz({ dailyDate, dailyNumber, title, topic, category, hashtags = '#DailyQuiz', questions, ragUsed = false }) {
  const { rows } = await query(
    `INSERT INTO quizzes (owner_id, title, topic, hashtags, category, is_public, daily_date, daily_number, source, questions, rag_used, streak_bonus, boosts_enabled, status)
     VALUES (NULL, $1, $2, $3, $4, TRUE, $5::date, $6, 'ai', $7::jsonb, $8, TRUE, TRUE, 'published')
     ON CONFLICT (daily_date) WHERE daily_date IS NOT NULL DO NOTHING
     RETURNING id`,
    [title, topic || null, hashtags || '#DailyQuiz', category || 'khac', dailyDate, dailyNumber, JSON.stringify(questions), ragUsed]
  );
  invalidateInferredCategories();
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
    `SELECT id, quiz_id, current_index, answers, boosts, fifty_question_index, question_started_at, completed_at, lead_submitted_at, lead_player
       FROM quiz_attempts
      WHERE id = $1 AND quiz_id = $2`,
    [attemptId, quizId]
  );
  return rows[0] || null;
}

// Ghi nguyên tử câu hỏi được dùng quyền Chém 50% sai: chỉ ghi khi chưa dùng hoặc đang gọi lại đúng câu đó.
export async function recordAttemptFifty({ attemptId, quizId, questionIndex }) {
  const { rows } = await query(
    `UPDATE quiz_attempts
        SET fifty_question_index = $3,
            boosts = jsonb_build_object('fifty', jsonb_build_object('index', $3::int)) || boosts
      WHERE id = $1
        AND quiz_id = $2
        AND current_index = $3
        AND completed_at IS NULL
        AND (fifty_question_index IS NULL OR fifty_question_index = $3)
      RETURNING boosts, fifty_question_index`,
    [attemptId, quizId, questionIndex]
  );
  return rows[0] || null;
}

// Ghi quyền trợ giúp vào câu đang mở. Quyền đã ghi rồi thì giữ nguyên; trả null khi câu đó không còn mở.
export async function recordAttemptBoost({ attemptId, quizId, questionIndex, boost, use }) {
  const { rows } = await query(
    `UPDATE quiz_attempts
        SET boosts = jsonb_build_object($4::text, $5::jsonb) || boosts
      WHERE id = $1 AND quiz_id = $2 AND current_index = $3 AND completed_at IS NULL
      RETURNING boosts`,
    [attemptId, quizId, questionIndex, boost, JSON.stringify(use)]
  );
  return rows[0]?.boosts || null;
}

// Câu tiếp theo tính giờ lại khi người chơi bấm "Câu tiếp" (openNextQuestion); nextDelayMs là mốc dự phòng nếu không có lời báo đó.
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

// Quiz hết giờ giữa lượt: ghi các câu còn lại là bỏ trống và khoá lượt chơi. Câu vừa được ghi song song thì trả null để đọc lại.
export async function finishAttempt({ attemptId, quizId, questionIndex, blanks }) {
  const { rows } = await query(
    `UPDATE quiz_attempts
        SET answers = answers || $4::jsonb,
            current_index = current_index + $5::int,
            completed_at = NOW()
      WHERE id = $1 AND quiz_id = $2 AND current_index = $3 AND completed_at IS NULL
      RETURNING id`,
    [attemptId, quizId, questionIndex, JSON.stringify(blanks), blanks.length]
  );
  return rows[0] || null;
}

// Đặt lại đồng hồ khi người chơi mở câu kế tiếp. Dấu "opened" nằm trên câu vừa trả lời nên mỗi câu chỉ đặt lại được một lần:
// gọi lại (mất mạng, cố ý) không được thêm giờ.
export async function openNextQuestion({ attemptId, quizId, questionIndex }) {
  const { rows } = await query(
    `UPDATE quiz_attempts
        SET question_started_at = NOW(),
            answers = jsonb_set(answers, ARRAY[$4::text, 'opened'], 'true'::jsonb)
      WHERE id = $1 AND quiz_id = $2 AND current_index = $3 AND completed_at IS NULL
        AND answers -> ($3::int - 1) ->> 'opened' IS NULL
      RETURNING id, current_index, answers, question_started_at, completed_at`,
    [attemptId, quizId, questionIndex, String(questionIndex - 1)]
  );
  return rows[0] || null;
}

// Kết quả mới "tốt hơn" khi điểm cao hơn, hoặc bằng điểm nhưng thời gian hoàn thành ngắn hơn.
const BETTER = `(EXCLUDED.score > leads_scores.score
   OR (EXCLUDED.score = leads_scores.score AND EXCLUDED.completion_time < leads_scores.completion_time))`;

// Cột phone (tên cũ) nay giữ mã người chơi ẩn danh từ playerKey(), không phải số điện thoại.
const UPSERT_LEAD_SCORE_SQL = `INSERT INTO leads_scores (quiz_id, full_name, phone, score, correct_count, completion_time)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (quiz_id, phone) DO UPDATE SET
       full_name       = EXCLUDED.full_name,
       play_count      = leads_scores.play_count + 1,
       updated_at      = NOW(),
       score           = CASE WHEN ${BETTER} THEN EXCLUDED.score           ELSE leads_scores.score           END,
       correct_count   = CASE WHEN ${BETTER} THEN EXCLUDED.correct_count   ELSE leads_scores.correct_count   END,
       completion_time = CASE WHEN ${BETTER} THEN EXCLUDED.completion_time ELSE leads_scores.completion_time END
     RETURNING score, correct_count, completion_time::float AS completion_time, play_count`;

export async function saveLeadScore({ quizId, fullName, player, score, correctCount, completionTime }) {
  const { rows } = await query(UPSERT_LEAD_SCORE_SQL, [quizId, fullName, player, score, correctCount, completionTime]);
  return rows[0];
}

// Khóa nguyên tử mỗi attemptId chỉ lưu điểm 1 lần trên bảng xếp hạng:
// cùng player gửi lại do mạng chậm/F5 thì trả bản đã lưu (idempotent, không tăng play_count); player khác bị chặn 409.
export async function submitAttemptLead({ attemptId, quizId, fullName, player, score, correctCount, completionTime }) {
  return transaction(async (run) => {
    const claimed = await run(
      `UPDATE quiz_attempts
          SET lead_submitted_at = NOW(),
              lead_player = $3
        WHERE id = $1
          AND quiz_id = $2
          AND completed_at IS NOT NULL
          AND lead_submitted_at IS NULL
        RETURNING id`,
      [attemptId, quizId, player]
    );
    if (claimed.rowCount === 1) {
      const { rows } = await run(UPSERT_LEAD_SCORE_SQL, [quizId, fullName, player, score, correctCount, completionTime]);
      return rows[0];
    }
    const { rows: attemptRows } = await run(
      `SELECT completed_at, lead_submitted_at, lead_player
         FROM quiz_attempts
        WHERE id = $1 AND quiz_id = $2`,
      [attemptId, quizId]
    );
    const attempt = attemptRows[0];
    if (!attempt || !attempt.completed_at) {
      throw new AppError(409, 'Lượt chơi chưa hoàn tất hoặc không hợp lệ.');
    }
    if (attempt.lead_player !== player) {
      throw new AppError(409, 'Lượt chơi này đã được lưu điểm cho người chơi khác.');
    }
    const { rows: existing } = await run(
      `SELECT score, correct_count, completion_time::float AS completion_time, play_count
         FROM leads_scores
        WHERE quiz_id = $1 AND phone = $2`,
      [quizId, player]
    );
    if (!existing[0]) {
      throw new AppError(409, 'Lượt chơi này đã được lưu điểm trước đó.');
    }
    return existing[0];
  });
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
    `SELECT full_name, phone AS player, score, correct_count, completion_time::float AS completion_time, updated_at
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
    `SELECT full_name, score, correct_count, completion_time::float AS completion_time,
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
    `SELECT id, username, email, email_verified_at, display_name, avatar_url, password_hash, is_active
       FROM admin_accounts
      WHERE lower(username) = $1 OR lower(email) = $1
      LIMIT 1`,
    [identifier.toLowerCase()]
  );
  return rows[0] || null;
}

export async function getAdminAccountById(id) {
  const { rows } = await query(
    `SELECT id, username, email, email_verified_at, display_name, avatar_url, password_hash, is_active
       FROM admin_accounts
      WHERE id = $1
      LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

export async function getAdminAccountByEmail(email) {
  const { rows } = await query(
    `SELECT id, username, email, email_verified_at, display_name, avatar_url, password_hash, is_active
       FROM admin_accounts
      WHERE lower(email) = $1
      LIMIT 1`,
    [email.toLowerCase()]
  );
  return rows[0] || null;
}

export async function getAdminAccountByUsername(username) {
  return getAdminAccountByIdentifier(username);
}

export async function createAdminAccount({
  username,
  email = null,
  emailVerifiedAt = null,
  displayName,
  avatarUrl = null,
  passwordHash = null,
}) {
  const { rows } = await query(
    `INSERT INTO admin_accounts (username, email, email_verified_at, display_name, avatar_url, password_hash)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, username, email, email_verified_at, display_name, avatar_url, (password_hash IS NOT NULL) AS has_password, is_active, created_at`,
    [username, email, emailVerifiedAt, displayName, avatarUrl, passwordHash]
  );
  return rows[0];
}

export async function updateAdminAccountEmail(accountId, email, emailVerifiedAt) {
  const { rows } = await query(
    `UPDATE admin_accounts
        SET email = $2,
            email_verified_at = $3,
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, username, email, email_verified_at, display_name, avatar_url, (password_hash IS NOT NULL) AS has_password`,
    [accountId, email, emailVerifiedAt]
  );
  return rows[0] || null;
}

// Chủ email vừa chứng minh email là của mình trên tài khoản chưa xác minh: bỏ mọi cách đăng nhập đặt từ trước đó.
export async function secureVerifiedAccount(accountId) {
  return transaction(async (run) => {
    await run('DELETE FROM admin_sessions WHERE account_id = $1', [accountId]);
    await run('DELETE FROM account_identities WHERE account_id = $1', [accountId]);
    const { rows } = await run(
      `UPDATE admin_accounts
          SET email_verified_at = NOW(), password_hash = NULL, updated_at = NOW()
        WHERE id = $1
        RETURNING id, username, email, email_verified_at, display_name, avatar_url, FALSE AS has_password`,
      [accountId]
    );
    return rows[0];
  });
}

export async function updateAdminAccountProfile(accountId, { displayName, avatarUrl }) {
  const { rows } = await query(
    `UPDATE admin_accounts
        SET display_name = COALESCE($2, display_name),
            avatar_url = COALESCE($3, avatar_url),
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, username, email, email_verified_at, display_name, avatar_url, (password_hash IS NOT NULL) AS has_password`,
    [accountId, displayName || null, avatarUrl || null]
  );
  return rows[0] || null;
}

export async function updateAdminAccountPassword(accountId, passwordHash) {
  const { rows } = await query(
    `UPDATE admin_accounts
        SET password_hash = $2,
            updated_at = NOW()
      WHERE id = $1
      RETURNING id`,
    [accountId, passwordHash]
  );
  return rows[0] || null;
}

export async function findAccountIdentity(provider, providerUserId) {
  const { rows } = await query(
    `SELECT i.id AS identity_id, i.provider, i.provider_user_id, i.provider_email,
            a.id, a.username, a.email, a.email_verified_at, a.display_name, a.avatar_url, a.is_active,
            (a.password_hash IS NOT NULL) AS has_password
       FROM account_identities i
       JOIN admin_accounts a ON a.id = i.account_id
      WHERE i.provider = $1 AND i.provider_user_id = $2
      LIMIT 1`,
    [provider, providerUserId]
  );
  return rows[0] || null;
}

export async function listAccountIdentities(accountId) {
  const { rows } = await query(
    `SELECT provider, provider_email, created_at
       FROM account_identities
      WHERE account_id = $1
      ORDER BY created_at ASC`,
    [accountId]
  );
  return rows;
}

export async function linkAccountIdentity({ accountId, provider, providerUserId, providerEmail = null }) {
  const { rows } = await query(
    `INSERT INTO account_identities (account_id, provider, provider_user_id, provider_email)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (provider, provider_user_id) DO NOTHING
     RETURNING id, account_id, provider, provider_email`,
    [accountId, provider, providerUserId, providerEmail]
  );
  return rows[0] || null;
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
    `SELECT a.id, a.username, a.email, a.email_verified_at, a.display_name, a.avatar_url,
            (a.password_hash IS NOT NULL) AS has_password,
            s.expires_at AS session_expires_at
       FROM admin_sessions s
       JOIN admin_accounts a ON a.id = s.account_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW() AND a.is_active = TRUE
      LIMIT 1`,
    [tokenHash]
  );
  return rows[0] || null;
}

export async function extendAdminSession(tokenHash, expiresAt) {
  await query('UPDATE admin_sessions SET expires_at = $2 WHERE token_hash = $1', [tokenHash, expiresAt]);
}

export async function deleteAdminSession(tokenHash) {
  await query('DELETE FROM admin_sessions WHERE token_hash = $1', [tokenHash]);
}

export async function deleteAllAdminSessions(accountId) {
  await query('DELETE FROM admin_sessions WHERE account_id = $1', [accountId]);
}

export async function deleteExpiredAdminSessions() {
  await query('DELETE FROM admin_sessions WHERE expires_at <= NOW()');
}

export async function createAuthChallenge({ id, purpose, email, accountId = null, codeHash, expiresAt }) {
  const { rows } = await query(
    `INSERT INTO auth_challenges (id, purpose, email, account_id, code_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, purpose, email, account_id, expires_at, created_at`,
    [id, purpose, email.toLowerCase(), accountId, codeHash, expiresAt]
  );
  return rows[0];
}

export async function getLatestAuthChallenge(purpose, email) {
  const { rows } = await query(
    `SELECT id, purpose, email, account_id, code_hash, attempts, expires_at, consumed_at, created_at
       FROM auth_challenges
      WHERE purpose = $1 AND lower(email) = $2
      ORDER BY created_at DESC
      LIMIT 1`,
    [purpose, email.toLowerCase()]
  );
  return rows[0] || null;
}

export async function createAuthChallengeWithCooldown({
  id, purpose, email, accountId = null, codeHash, expiresAt, cooldownMs,
}) {
  const cleanEmail = email.toLowerCase();
  return transaction(async (run) => {
    await run("SELECT pg_advisory_xact_lock(hashtext('otp:' || $1 || ':' || $2))", [purpose, cleanEmail]);
    const { rows: latestRows } = await run(
      `SELECT id, consumed_at, created_at
         FROM auth_challenges
        WHERE purpose = $1 AND lower(email) = $2
        ORDER BY created_at DESC
        LIMIT 1`,
      [purpose, cleanEmail]
    );
    const latest = latestRows[0] || null;
    if (latest && !latest.consumed_at) {
      const elapsed = Date.now() - new Date(latest.created_at).getTime();
      if (elapsed < cooldownMs) {
        return { ok: false, waitSec: Math.ceil((cooldownMs - elapsed) / 1000) };
      }
    }
    const { rows } = await run(
      `INSERT INTO auth_challenges (id, purpose, email, account_id, code_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, purpose, email, account_id, expires_at, created_at`,
      [id, purpose, cleanEmail, accountId, codeHash, expiresAt]
    );
    return { ok: true, challenge: rows[0] };
  });
}

// Kiểm tra, tăng số lần thử sai và đánh dấu đã dùng trong cùng một giao dịch khoá dòng, chống race condition OTP.
export async function verifyAndConsumeAuthChallenge({
  purpose, email, code, maxAttempts, expectedAccountId = null, verifyCode,
}) {
  const cleanEmail = email.toLowerCase();
  return transaction(async (run) => {
    await run("SELECT pg_advisory_xact_lock(hashtext('otp:' || $1 || ':' || $2))", [purpose, cleanEmail]);
    const { rows } = await run(
      `SELECT id, purpose, email, account_id, code_hash, attempts, expires_at, consumed_at, created_at
         FROM auth_challenges
        WHERE purpose = $1 AND lower(email) = $2
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [purpose, cleanEmail]
    );
    const challenge = rows[0] || null;
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return { ok: false, reason: 'expired' };
    }
    if (expectedAccountId && challenge.account_id !== expectedAccountId) {
      return { ok: false, reason: 'account_mismatch' };
    }
    if (challenge.attempts >= maxAttempts) {
      return { ok: false, reason: 'too_many_attempts', attempts: challenge.attempts };
    }
    if (!verifyCode(challenge.id, code, challenge.code_hash)) {
      const { rows: incRows } = await run(
        `UPDATE auth_challenges
            SET attempts = attempts + 1
          WHERE id = $1 AND consumed_at IS NULL
          RETURNING attempts`,
        [challenge.id]
      );
      const attempts = incRows[0]?.attempts ?? (challenge.attempts + 1);
      return { ok: false, reason: attempts >= maxAttempts ? 'too_many_attempts' : 'invalid_code', attempts };
    }
    const { rows: consumed } = await run(
      `UPDATE auth_challenges
          SET consumed_at = NOW()
        WHERE id = $1 AND consumed_at IS NULL AND expires_at > NOW() AND attempts < $2
        RETURNING id, purpose, email, account_id, expires_at, consumed_at, created_at`,
      [challenge.id, maxAttempts]
    );
    if (!consumed[0]) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: true, challenge: consumed[0] };
  });
}

export async function incrementAuthChallengeAttempts(id) {
  const { rows } = await query(
    `UPDATE auth_challenges
        SET attempts = attempts + 1
      WHERE id = $1 AND consumed_at IS NULL
      RETURNING attempts`,
    [id]
  );
  return rows[0]?.attempts ?? 0;
}

export async function consumeAuthChallenge(id, maxAttempts = null) {
  if (maxAttempts !== null) {
    const { rowCount } = await query(
      `UPDATE auth_challenges
          SET consumed_at = NOW()
        WHERE id = $1 AND consumed_at IS NULL AND expires_at > NOW() AND attempts < $2
        RETURNING id`,
      [id, maxAttempts]
    );
    return rowCount === 1;
  }
  const { rowCount } = await query(
    `UPDATE auth_challenges
        SET consumed_at = NOW()
      WHERE id = $1 AND consumed_at IS NULL
      RETURNING id`,
    [id]
  );
  return rowCount === 1;
}

export async function deleteExpiredAuthChallenges() {
  await query('DELETE FROM auth_challenges WHERE expires_at <= NOW() OR consumed_at IS NOT NULL AND created_at < NOW() - INTERVAL \'1 day\'');
}

// embedded_count để trống ở tài liệu nạp trước khi có cột này: khi đó mọi đoạn đều đã nằm trong Pinecone.
const KNOWLEDGE_COLUMNS = `id, owner_id, title, source_type, source_name, char_count, chunk_count, created_at, scope,
  page_count, vector_namespace, COALESCE(embedded_count, chunk_count) AS embedded_count`;

// Ghi tài liệu cùng toàn bộ các đoạn trong một câu lệnh, chưa đoạn nào có vector.
export async function createKnowledgeDocument({ id, ownerId, scope, title, sourceType, sourceName, charCount, pageCount, vectorNamespace, chunks }) {
  const { rows } = await query(
    `WITH doc AS (
       INSERT INTO knowledge_documents
         (id, owner_id, scope, title, source_type, source_name, char_count, page_count, vector_namespace, chunk_count, embedded_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0)
       RETURNING *
     ), saved AS (
       INSERT INTO knowledge_chunks (document_id, chunk_index, page_from, page_to, section, content)
       SELECT $1, c.ordinality - 1, (c.value->>'pageFrom')::int, (c.value->>'pageTo')::int, c.value->>'section', c.value->>'text'
         FROM jsonb_array_elements($11::jsonb) WITH ORDINALITY AS c(value, ordinality)
     )
     SELECT ${KNOWLEDGE_COLUMNS} FROM doc`,
    [id, ownerId, scope, title, sourceType, sourceName || null, charCount, pageCount, vectorNamespace, chunks.length, JSON.stringify(chunks)]
  );
  return rows[0];
}

export async function getKnowledgeChunks(documentId, from, limit) {
  const { rows } = await query(
    `SELECT content AS text, page_from AS "pageFrom", page_to AS "pageTo", section
       FROM knowledge_chunks WHERE document_id = $1 AND chunk_index >= $2 ORDER BY chunk_index LIMIT $3`,
    [documentId, from, limit]
  );
  return rows;
}

// Trả null khi tài liệu đã bị xoá. GREATEST để hai yêu cầu nạp tiếp chạy cùng lúc không kéo lùi tiến độ của nhau.
export async function advanceKnowledgeDocument(id, embeddedCount) {
  const { rows } = await query(
    `UPDATE knowledge_documents SET embedded_count = GREATEST(embedded_count, $2) WHERE id = $1 RETURNING ${KNOWLEDGE_COLUMNS}`,
    [id, embeddedCount]
  );
  return rows[0] || null;
}

export async function listKnowledgeDocuments(ownerId) {
  const { rows } = await query(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM knowledge_documents
      WHERE scope = 'private' AND owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
    [ownerId]
  );
  return rows;
}

export async function listSharedKnowledgeDocuments() {
  const { rows } = await query(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM knowledge_documents WHERE scope = 'shared' ORDER BY title LIMIT 500`
  );
  return rows;
}

// Tài liệu AI được dùng khi tạo quiz: của chính tài khoản và của kho chung; ownerId null thì chỉ kho chung.
export async function listSearchableDocuments(ownerId) {
  const { rows } = await query(
    `SELECT id, owner_id, vector_namespace, scope = 'shared' AS shared, COALESCE(embedded_count, chunk_count) > 0 AS embedded FROM knowledge_documents
      WHERE scope = 'shared' OR owner_id = $1
      ORDER BY created_at DESC LIMIT 1000`,
    [ownerId]
  );
  return rows;
}

export async function countKnowledgeChunks(documentIds) {
  const { rows } = await query('SELECT COUNT(*)::int AS total FROM knowledge_chunks WHERE document_id = ANY($1::uuid[])', [documentIds]);
  return rows[0].total;
}

// `ids` có dạng "<mã tài liệu>#<số thứ tự đoạn>", giống mã vector.
export async function getChunkTexts(ids) {
  const { rows } = await query(
    `SELECT c.document_id || '#' || c.chunk_index AS id, c.content AS text, c.section
       FROM unnest($1::text[]) AS want(id)
       JOIN knowledge_chunks c ON c.document_id = split_part(want.id, '#', 1)::uuid AND c.chunk_index = split_part(want.id, '#', 2)::int`,
    [ids]
  );
  return rows;
}

// Mỗi cụm từ khớp trong mỗi đoạn là một dòng; `rank` cao khi cụm lặp lại nhiều trong đoạn ngắn. Cụm chỉ đi vào qua tham số.
export async function searchKnowledgeText(documentIds, phrases, perPhrase = 200) {
  const { rows } = await query(
    `SELECT p.phrase, m.*
       FROM unnest($2::text[]) AS p(phrase)
      CROSS JOIN LATERAL (
        SELECT c.document_id AS "documentId", c.chunk_index AS "chunkIndex", d.title, c.content AS text,
               c.page_from AS "pageFrom", c.page_to AS "pageTo", c.section,
               ts_rank(c.content_words, phraseto_tsquery('simple', p.phrase), 1) AS rank,
               to_tsvector('simple', COALESCE(c.section, '')) @@ phraseto_tsquery('simple', p.phrase) AS "inSection"
          FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id
         WHERE c.document_id = ANY($1::uuid[]) AND c.content_words @@ phraseto_tsquery('simple', p.phrase)
         ORDER BY rank DESC LIMIT $3
      ) m`,
    [documentIds, phrases, perPhrase]
  );
  return rows;
}

// Đoạn sách của kho chung nằm ở đúng trang PDF và có đúng cụm từ, cho các câu trả lời soạn sẵn (preparedAnswers.js).
export async function findSharedPassage({ title, pdfPage, quote }) {
  const { rows } = await query(
    `SELECT c.content FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id
      WHERE d.scope = 'shared' AND d.title = $1 AND c.page_from = $2 AND position($3 IN c.content) > 0
      ORDER BY c.chunk_index LIMIT 1`,
    [title, pdfPage, quote]
  );
  return rows[0]?.content || null;
}

// Tài liệu mà tài khoản được nạp tiếp hoặc xoá: của mình, hoặc của kho chung nếu là người quản lý kho chung.
export async function getKnowledgeDocument(id, ownerId, canManageShared = false) {
  const { rows } = await query(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM knowledge_documents
      WHERE id = $1 AND ((scope = 'private' AND owner_id = $2) OR (scope = 'shared' AND $3))`,
    [id, ownerId, canManageShared]
  );
  return rows[0] || null;
}

export async function deleteKnowledgeDocument(id) {
  await query('DELETE FROM knowledge_documents WHERE id = $1', [id]);
}

export async function sumKnowledgeChars(ownerId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(char_count), 0)::int AS n FROM knowledge_documents WHERE scope = 'private' AND owner_id = $1`,
    [ownerId]
  );
  return rows[0].n;
}

// File đang tải lên theo từng phần. Mỗi tài khoản chỉ giữ một file dở; file bỏ dở quá một ngày bị dọn ở lần tải sau.
export async function createKnowledgeUpload({ ownerId, fileName, byteSize }) {
  await query(`DELETE FROM knowledge_uploads WHERE owner_id = $1 OR created_at < NOW() - INTERVAL '1 day'`, [ownerId]);
  const { rows } = await query(
    'INSERT INTO knowledge_uploads (owner_id, file_name, byte_size) VALUES ($1, $2, $3) RETURNING id',
    [ownerId, fileName, byteSize]
  );
  return rows[0].id;
}

export async function getKnowledgeUpload(id, ownerId) {
  const { rows } = await query(
    'SELECT id, file_name, byte_size FROM knowledge_uploads WHERE id = $1 AND owner_id = $2',
    [id, ownerId]
  );
  return rows[0] || null;
}

export async function saveKnowledgeUploadPart(uploadId, partIndex, data) {
  await query(
    `INSERT INTO knowledge_upload_parts (upload_id, part_index, data) VALUES ($1, $2, $3)
     ON CONFLICT (upload_id, part_index) DO UPDATE SET data = EXCLUDED.data`,
    [uploadId, partIndex, data]
  );
}

export async function readKnowledgeUpload(uploadId) {
  const { rows } = await query('SELECT data FROM knowledge_upload_parts WHERE upload_id = $1 ORDER BY part_index', [uploadId]);
  return Buffer.concat(rows.map((r) => r.data));
}

export async function deleteKnowledgeUpload(uploadId) {
  await query('DELETE FROM knowledge_uploads WHERE id = $1', [uploadId]);
}

// Xoá quiz của đúng chủ sở hữu; lượt chơi, attempt và lead của quiz bị xoá theo (ON DELETE CASCADE).
export async function deleteQuiz(id, ownerId) {
  const { rowCount } = await query('DELETE FROM quizzes WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rowCount > 0) invalidateInferredCategories();
  return rowCount > 0;
}

export async function claimLegacyQuizzes(ownerId) {
  await query('UPDATE quizzes SET owner_id = $1 WHERE owner_id IS NULL AND daily_date IS NULL', [ownerId]);
}

// ---------- Tiến độ học theo tài khoản ----------

const toMs = (date) => (date ? date.getTime() : 0);
const toDate = (ms) => (ms ? new Date(ms) : null);

async function readProgress(run, accountId) {
  const { rows: lessons } = await run(
    `SELECT node_id, status, status_at, review_step, due_at, last_answered_at, seen_questions
       FROM study_progress WHERE account_id = $1`, [accountId]);
  const { rows: activities } = await run('SELECT activity, data FROM activity_progress WHERE account_id = $1', [accountId]);
  const activity = (name) => activities.find((row) => row.activity === name)?.data;
  return {
    lessons: Object.fromEntries(lessons.map((row) => [row.node_id, {
      status: row.status, statusAt: toMs(row.status_at), step: row.review_step,
      due: toMs(row.due_at), last: toMs(row.last_answered_at), seen: row.seen_questions,
    }])),
    guessBest: activity('guess_best') || {},
    guessCases: activity('guess_cases') || {},
    shift: activity('shift') || null,
    study: { notes: {}, cards: {}, today: null, exam: null, wrong: {}, log: {}, mocks: {}, ...activity('study_extra') },
  };
}

// CSDL chưa chạy lại db:init thì CHECK cũ còn chặn 'study_extra': bỏ qua phần này để các tiến độ khác vẫn lưu được.
let studyExtraReady = false;
async function canSaveStudyExtra(run) {
  if (studyExtraReady) return true;
  const { rows } = await run(
    `SELECT 1 FROM pg_constraint
      WHERE conrelid = 'activity_progress'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%study_extra%'`);
  studyExtraReady = rows.length > 0;
  if (!studyExtraReady) console.warn('[db] Chưa đồng bộ được ghi chú và thẻ nhớ của Study: hãy chạy "npm run db:init".');
  return studyExtraReady;
}

// Gộp dữ liệu trình duyệt gửi lên với bản đã lưu, trong một giao dịch có khoá theo tài khoản: hai máy gửi cùng lúc không ghi đè nhau.
export async function syncProgress(accountId, incoming, { firstTime = false } = {}) {
  return transaction(async (run) => {
    await run("SELECT pg_advisory_xact_lock(hashtext('progress:' || $1::text))", [accountId]);
    const merged = mergeProgress(incoming, await readProgress(run, accountId), { firstTime });
    const lessons = Object.entries(merged.lessons).map(([nodeId, item]) => ({
      node_id: nodeId, status: item.status, status_at: toDate(item.statusAt), review_step: item.step,
      due_at: toDate(item.due), last_answered_at: toDate(item.last), seen_questions: item.seen,
    }));
    await run(
      `INSERT INTO study_progress (account_id, node_id, status, status_at, review_step, due_at, last_answered_at, seen_questions)
       SELECT $1, node_id, status, status_at, review_step, due_at, last_answered_at, seen_questions
         FROM jsonb_to_recordset($2::jsonb) AS t(node_id text, status text, status_at timestamptz, review_step int,
              due_at timestamptz, last_answered_at timestamptz, seen_questions jsonb)
       ON CONFLICT (account_id, node_id) DO UPDATE
          SET status = EXCLUDED.status, status_at = EXCLUDED.status_at, review_step = EXCLUDED.review_step,
              due_at = EXCLUDED.due_at, last_answered_at = EXCLUDED.last_answered_at,
              seen_questions = EXCLUDED.seen_questions, updated_at = NOW()
        WHERE (study_progress.status, study_progress.status_at, study_progress.review_step, study_progress.due_at,
               study_progress.last_answered_at, study_progress.seen_questions)
          IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.status_at, EXCLUDED.review_step, EXCLUDED.due_at,
               EXCLUDED.last_answered_at, EXCLUDED.seen_questions)`,
      [accountId, JSON.stringify(lessons)]);
    const activities = { guess_best: merged.guessBest, guess_cases: merged.guessCases, shift: merged.shift };
    if (await canSaveStudyExtra(run)) activities.study_extra = merged.study;
    const changed = Object.entries(activities).filter(([, data]) => data && Object.keys(data).length);
    if (changed.length) {
      // Một câu lệnh cho mọi hoạt động: mỗi lượt hỏi cơ sở dữ liệu là thêm thời gian giữ kết nối.
      await run(
        `INSERT INTO activity_progress (account_id, activity, data)
         SELECT $1, activity, data FROM jsonb_each($2::jsonb) AS t(activity, data)
         ON CONFLICT (account_id, activity) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
          WHERE activity_progress.data IS DISTINCT FROM EXCLUDED.data`, [accountId, JSON.stringify(Object.fromEntries(changed))]);
    }
    return merged;
  });
}

// ---------- Lượt gọi AI ----------

// Lượt "đang chạy" quá lâu là do máy chủ tắt giữa chừng: không giữ chỗ nữa.
const AI_RUNNING_TTL = '10 minutes';

// Kiểm tra và ghi lượt trong cùng một giao dịch có khoá, nên bấm liên tục cũng không lọt quá hạn mức.
export async function startAiUsage({ accountId, kind, policy, since }) {
  return transaction(async (run) => {
    if (accountId) await run("SELECT pg_advisory_xact_lock(hashtext('ai:' || $1::text))", [accountId]);
    const { rows: [{ spent }] } = await run('SELECT COALESCE(SUM(cost_vnd), 0)::float8 AS spent FROM ai_usage WHERE created_at >= $1', [since.day]);
    if (policy.dailyBudgetVnd !== null && spent >= policy.dailyBudgetVnd) {
      throw new AppError(429, 'AI đã dùng hết ngân sách hôm nay. Vui lòng thử lại vào ngày mai.');
    }
    let usedToday = 0;
    let effectiveLimit = null;
    if (accountId) {
      const { rows: [acc] } = await run('SELECT (email_verified_at IS NOT NULL) AS verified FROM admin_accounts WHERE id = $1', [accountId]);
      const verified = Boolean(acc?.verified);
      if (!verified && policy.requireEmailVerified) {
        throw new AppError(403, 'Vui lòng xác minh email của tài khoản trước khi sử dụng tính năng AI.');
      }
      const { rows: [used] } = await run(
        `SELECT COUNT(*) FILTER (WHERE status = 'running')::int AS running,
                COUNT(*) FILTER (WHERE created_at >= $3)::int AS today,
                COUNT(*)::int AS month
           FROM ai_usage
          WHERE account_id = $1 AND kind = $2 AND created_at >= $4
            AND (status = 'ok' OR (status = 'running' AND created_at > NOW() - $5::interval))`,
        [accountId, kind, since.day, since.month, AI_RUNNING_TTL]);
      if (kind === 'generate_quiz') {
        if (policy.blockParallel && used.running > 0) {
          throw new AppError(409, 'AI đang soạn một quiz khác cho tài khoản này. Vui lòng đợi quiz đó xong rồi tạo tiếp.');
        }
        if (policy.limitsEnabled) {
          const limits = await readAccountQuizLimits(run, accountId, policy);
          const unverifiedCap = policy.unverifiedDailyLimit ?? 1;
          effectiveLimit = verified
            ? limits.daily
            : (limits.daily === null ? unverifiedCap : Math.min(limits.daily, unverifiedCap));
          if (effectiveLimit !== null && used.today >= effectiveLimit) {
            throw new AppError(429, !verified && (limits.daily === null || unverifiedCap <= limits.daily)
              ? `Tài khoản chưa xác minh email chỉ được tạo tối đa ${effectiveLimit} quiz AI mỗi ngày. Hãy xác minh email trong mục Tài khoản để mở thêm lượt.`
              : `Bạn đã dùng hết ${effectiveLimit} lượt tạo quiz bằng AI hôm nay. Bạn vẫn có thể tự soạn quiz.`);
          }
          if (limits.monthly !== null && used.month >= limits.monthly) {
            throw new AppError(429, `Bạn đã dùng hết ${limits.monthly} lượt tạo quiz bằng AI tháng này. Bạn vẫn có thể tự soạn quiz.`);
          }
        } else if (!verified) {
          effectiveLimit = policy.unverifiedDailyLimit ?? 1;
          if (used.today >= effectiveLimit) {
            throw new AppError(429, `Tài khoản chưa xác minh email chỉ được tạo tối đa ${effectiveLimit} quiz AI mỗi ngày. Hãy xác minh email trong mục Tài khoản để mở thêm lượt.`);
          }
        }
      }
      if (kind === 'ingest_document' && !verified) {
        effectiveLimit = policy.unverifiedDailyLimit ?? 1;
        if (used.today >= effectiveLimit) {
          throw new AppError(429, `Tài khoản chưa xác minh email chỉ được nạp tối đa ${effectiveLimit} tài liệu mỗi ngày. Hãy xác minh email trong mục Tài khoản để mở thêm lượt.`);
        }
      }
      if (kind === 'chat') {
        if (used.running > 0) throw new AppError(409, 'Mình đang trả lời câu trước. Bạn đợi một chút nhé.');
        const unverifiedChat = policy.unverifiedChatDailyLimit ?? 5;
        effectiveLimit = verified
          ? policy.chatDailyLimit
          : (policy.chatDailyLimit === 0 ? 0 : Math.min(policy.chatDailyLimit, unverifiedChat));
        if (used.today >= effectiveLimit) {
          if (policy.chatDailyLimit === 0) {
            throw new AppError(429, 'Phần hỏi AI đang tạm tắt. Tra nhanh và tìm trong sách vẫn dùng được.');
          }
          if (!verified && effectiveLimit < policy.chatDailyLimit) {
            throw new AppError(429, effectiveLimit > 0
              ? `Tài khoản chưa xác minh email chỉ hỏi được ${effectiveLimit} câu AI mỗi ngày. Hãy xác minh email để mở khoá ${policy.chatDailyLimit} câu/ngày; tra nhanh và tìm trong sách vẫn dùng được.`
              : 'Tài khoản chưa xác minh email chưa thể hỏi AI. Hãy xác minh email; tra nhanh và tìm trong sách vẫn dùng được.');
          }
          throw new AppError(429, `Bạn đã hỏi hết ${effectiveLimit} câu hôm nay, mai mình trả lời tiếp. Tra nhanh và tìm trong sách vẫn dùng được.`);
        }
      }
      usedToday = used.today;
    }
    const { rows: [row] } = await run("INSERT INTO ai_usage (account_id, kind, status) VALUES ($1, $2, 'running') RETURNING id", [accountId, kind]);
    return { id: row.id, spentToday: spent, usedToday, limit: effectiveLimit };
  });
}

async function readAccountQuizLimits(run, accountId, policy) {
  const { rows: [plan] } = await run(
    `SELECT p.ai_daily_limit AS daily, p.ai_monthly_limit AS monthly
       FROM subscriptions s JOIN plans p ON p.code = s.plan_code
      WHERE s.account_id = $1 AND s.status = 'active' AND (s.ends_at IS NULL OR s.ends_at > NOW())`, [accountId]);
  return plan || { daily: policy.dailyLimit, monthly: policy.monthlyLimit };
}

export async function finishAiUsage({ id, status, model, inputTokens, outputTokens, costVnd }) {
  await query(
    `UPDATE ai_usage SET status = $2, model = $3, input_tokens = $4, output_tokens = $5, cost_vnd = $6, finished_at = NOW() WHERE id = $1`,
    [id, status, model, inputTokens, outputTokens, costVnd]);
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
}

// ---------- Hình trong sách ----------

// Không kèm ảnh: danh sách chỉ dùng để tìm hình theo chủ đề.
export async function listBookFigures() {
  const { rows } = await query('SELECT id, book, page, number, caption, context, labels FROM book_figures ORDER BY book, page, number');
  return rows;
}

export async function getBookFigureImages(ids) {
  const { rows } = await query('SELECT id, image FROM book_figures WHERE id = ANY($1::uuid[])', [ids]);
  return new Map(rows.map((row) => [row.id, row.image]));
}
