// Đồng bộ tiến độ Study, Guessing và Ca trực theo tài khoản. Chưa đăng nhập thì mọi thứ vẫn chỉ nằm trên trình duyệt.
// qlv_sync = { owner, on, dirty, firstTime }: tài khoản sở hữu dữ liệu đang có trên máy, đang đăng nhập hay không, còn thay đổi
// chưa gửi hay không, và dữ liệu này có phải học trước khi đăng nhập lần đầu hay không.
import { api, debounce, isPlayerMode, storage } from './app.js';
import { lastReviewOf } from './studyMemory.js';

const SYNC_KEY = 'qlv_sync';
const STASH_KEY = 'qlv_sync_stash';        // { [id tài khoản]: tiến độ chưa kịp gửi khi tài khoản khác đăng nhập trên máy này }
const KEYS = {
  status: 'qlv_study_progress', statusAt: 'qlv_study_status_at', review: 'qlv_study_review', seen: 'qlv_study_seen',
  guessBest: 'qlv_guess_best', guessCases: 'qlv_guess_cases', shift: 'qlv_shift',
  notes: 'qlv_study_notes', cards: 'qlv_study_cards', today: 'qlv_study_today', exam: 'qlv_study_exam', wrong: 'qlv_study_wrong', log: 'qlv_study_log',
  mocks: 'qlv_study_mocks',
};
const DEVICE_KEYS = ['qlv_study_last', 'qlv_shift_run', 'qlv_study_mock'];   // việc đang làm dở của người trước, không đưa cho người sau
const SYNCED = new Set(Object.values(KEYS));
const PUSH_DELAY_MS = 2_000;
const PULL_EVERY_MS = 60_000;
const FLUSH_WAIT_MS = 4_000;

let changes = 0;               // tăng mỗi lần tiến độ trên máy đổi, để biết có gì mới trong lúc chờ máy chủ
let running = false;
let again = false;
let lastSyncAt = 0;
let saving = false;

const readSync = () => ({ owner: null, on: false, dirty: false, firstTime: false, ...storage.get(SYNC_KEY) });
const patchSync = (patch) => storage.set(SYNC_KEY, { ...readSync(), ...patch });
const read = (key) => storage.get(key) || {};
const pushSoon = debounce(() => sync(), PUSH_DELAY_MS);

export function init() {
  document.addEventListener('qlv:stored', (e) => {
    if (saving || !SYNCED.has(e.detail.key)) return;
    changes += 1;
    const { owner, on, dirty } = readSync();
    if (owner && !dirty) patchSync({ dirty: true });
    if (on) pushSoon();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastSyncAt > PULL_EVERY_MS) sync();
  });
  window.addEventListener('online', () => sync());
  sync();
}

function collect() {
  const [status, statusAt, review, seen] = [read(KEYS.status), read(KEYS.statusAt), read(KEYS.review), read(KEYS.seen)];
  const ids = new Set([status, statusAt, review, seen].flatMap(Object.keys));
  const lessons = {};
  for (const id of ids) {
    lessons[id] = {
      status: status[id] || 'none', statusAt: statusAt[id] || 0,
      step: review[id]?.step || 0, due: review[id]?.due || 0, last: review[id] ? lastReviewOf(review[id]) : 0,
      seen: seen[id] || [],
    };
  }
  return {
    lessons, guessBest: read(KEYS.guessBest), guessCases: read(KEYS.guessCases), shift: storage.get(KEYS.shift),
    study: {
      notes: read(KEYS.notes), cards: read(KEYS.cards), today: storage.get(KEYS.today), exam: storage.get(KEYS.exam),
      wrong: read(KEYS.wrong), log: read(KEYS.log), mocks: read(KEYS.mocks),
    },
  };
}

const sorted = (value) => JSON.stringify(value, (_key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item));

function save(progress) {
  const list = Object.entries(progress.lessons);
  const pick = (test, map) => Object.fromEntries(list.filter(([, item]) => test(item)).map(([id, item]) => [id, map(item)]));
  const next = {
    [KEYS.status]: pick((item) => item.status !== 'none', (item) => item.status),
    [KEYS.statusAt]: pick((item) => item.statusAt, (item) => item.statusAt),
    [KEYS.review]: pick((item) => item.last, ({ step, due, last }) => ({ step, due, last })),
    [KEYS.seen]: pick((item) => item.seen.length, (item) => item.seen),
    [KEYS.guessBest]: progress.guessBest,
    [KEYS.guessCases]: progress.guessCases,
    ...(progress.shift ? { [KEYS.shift]: progress.shift } : {}),
    // Bản cất trên máy từ trước khi có các mục này thì không có `study`.
    ...(progress.study ? { [KEYS.notes]: progress.study.notes, [KEYS.cards]: progress.study.cards } : {}),
    ...(progress.study?.today ? { [KEYS.today]: progress.study.today } : {}),
    ...(progress.study?.exam ? { [KEYS.exam]: progress.study.exam } : {}),
    ...(progress.study?.wrong ? { [KEYS.wrong]: progress.study.wrong, [KEYS.log]: progress.study.log } : {}),
    ...(progress.study?.mocks ? { [KEYS.mocks]: progress.study.mocks } : {}),
  };
  const changed = Object.keys(next).filter((key) => sorted(next[key]) !== sorted(read(key)));
  saving = true;
  changed.forEach((key) => storage.set(key, next[key]));
  saving = false;
  if (changed.length) document.dispatchEvent(new CustomEvent('qlv:progress-synced'));
}

// Gọi khi biết chắc ai đang đăng nhập.
export function startProgressSync(accountId) {
  const { owner, dirty } = readSync();
  if (!owner) patchSync({ owner: accountId, dirty: true, firstTime: true });
  else if (owner !== accountId) {
    switchOwner(owner, accountId, dirty);
    patchSync({ owner: accountId, dirty: true, firstTime: false });
  }
  patchSync({ on: true });
  sync();
}

// Trước khi đăng xuất: gửi nốt phần chưa kịp gửi. Mạng chậm thì thôi, forgetProgress() cất lại trên máy.
export function flushProgress() {
  if (!readSync().dirty) return Promise.resolve();
  pushSoon.cancel();
  return Promise.race([sync(), new Promise((done) => { setTimeout(done, FLUSH_WAIT_MS); })]);
}

// Đăng xuất: máy dùng chung không được để lại tiến độ của người vừa học. Phần chưa gửi được giữ riêng, chờ đúng tài khoản đó đăng nhập lại.
export function forgetProgress() {
  pushSoon.cancel();
  const { owner, dirty } = readSync();
  if (owner) clearDevice(owner, dirty);
  storage.set(SYNC_KEY, { owner: null, on: false, dirty: false, firstTime: false });
  if (owner) document.dispatchEvent(new CustomEvent('qlv:progress-synced'));
}

function clearDevice(owner, dirty) {
  if (dirty) storage.set(STASH_KEY, { ...read(STASH_KEY), [owner]: collect() });
  changes += 1;
  saving = true;
  [...SYNCED, ...DEVICE_KEYS].forEach((key) => storage.remove(key));
  saving = false;
}

// Máy dùng chung: tiến độ của người trước không được trộn vào tài khoản của người sau.
function switchOwner(from, to, dirty) {
  clearDevice(from, dirty);
  const stash = read(STASH_KEY);
  if (stash[to]) save(stash[to]);
  delete stash[to];
  storage.set(STASH_KEY, stash);
  document.dispatchEvent(new CustomEvent('qlv:progress-synced'));
}

async function sync() {
  const { on, owner, firstTime } = readSync();
  if (!on || !owner || isPlayerMode()) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  const before = changes;
  try {
    // Phần cất lại từ lần đăng xuất trước gửi riêng, để không lẫn với phần học lúc chưa đăng nhập.
    const left = read(STASH_KEY)[owner];
    if (left) {
      await api('/api/progress/sync', { method: 'POST', admin: true, body: { accountId: owner, firstTime: false, progress: left } });
      const { [owner]: _sent, ...others } = read(STASH_KEY);
      storage.set(STASH_KEY, others);
    }
    const { progress } = await api('/api/progress/sync', {
      method: 'POST', admin: true, body: { accountId: owner, firstTime, progress: collect() },
    });
    lastSyncAt = Date.now();
    const now = readSync();
    if (!now.on || now.owner !== owner) return;
    if (changes === before) {
      save(progress);
      patchSync({ dirty: false, firstTime: false });
    } else again = true;   // vừa học thêm trong lúc chờ: không ghi đè, gửi lại với dữ liệu mới
  } catch (err) {
    // Lỗi mạng: `dirty` vẫn còn nên lần mở trang sau sẽ gửi lại. Hết phiên thì chờ đăng nhập lại.
    if (err.status === 401 || err.status === 409) patchSync({ on: false });
    console.warn('[progressSync] Chưa đồng bộ được tiến độ:', err.message);
  } finally {
    running = false;
    if (again) {
      again = false;
      pushSoon();
    }
  }
}
