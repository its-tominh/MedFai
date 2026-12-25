// Khung chat của mèo bác sĩ. Hai chế độ: "Tra cứu" (dữ liệu có sẵn và tìm chữ trong sách, không gọi AI) và "Hỏi đáp" (AI, có giới hạn lượt mỗi ngày).
// Nạp bằng import() khi bấm mèo lần đầu. Đoạn chat lưu trên trình duyệt này (`qlv_chat`) nên tải lại trang vẫn còn; bấm "Đoạn mới", đăng xuất hoặc đổi tài khoản là xoá.
import { $, api, debounce, escapeHtml, state, storage } from './app.js';
import { getAccount, openAccountMenu } from './auth.js';
import { buildLookup, lookUp } from './companionLookup.js';
import * as guessing from './guessing.js';
import * as study from './study.js';

const CHAT_TIMEOUT_MS = 150_000;   // AI thường mất 10 đến 30 giây, nhưng có lúc Motapis chậm tới gần 2 phút
const SLOW_AFTER_MS = 35_000;
const CHAT_KEY = 'qlv_chat';
const MAX_SAVED = 30;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_QUESTION = 500;
const MAX_LOOKUP = 150;
const MAX_WRONG = 3;               // số câu sai của lượt chơi gửi kèm khi hỏi ở màn kết quả
const HINT_MS = 120;
const KEYBOARD_MS = 350;
const TIGHT_PX = 460;              // chỗ còn lại phía trên bàn phím: ẩn bớt phần phụ, rồi ẩn cả đầu khung
const TINY_PX = 260;
const narrow = window.matchMedia('(max-width: 640px), (max-height: 480px) and (pointer: coarse)');   // khớp với mục 20 của style.css
const touch = window.matchMedia('(pointer: coarse)');

let panel = null;
let mode = 'ask';                  // 'lookup' = Tra cứu, 'ask' = Hỏi đáp
let index = null;                  // dữ liệu tra cứu, tải một lần
let history = [];                  // [{ role, text }] gửi kèm để AI hiểu câu nối tiếp
let log = [];                      // dữ liệu của các tin nhắn đang hiện (không phải HTML), để dựng lại sau khi tải trang
let waiting = false;
let accountId = null;
let round = 0;                     // đổi khi xoá đoạn chat: câu trả lời về muộn thì bỏ
let hints = [];
let cards = new Map();             // mã thẻ -> mục tra cứu, cho các nút trong thẻ
let serial = 0;

const isOpen = () => Boolean(panel) && !panel.hidden;

// about: mở từ nút "Hỏi mèo bác sĩ" trong bài, nên gợi ý luôn câu hỏi về thứ đang xem.
export function open({ about = false } = {}) {
  if (!panel) build();
  if (about) offerContext();
  if (isOpen()) return;
  const cat = $('#floating-companion').getBoundingClientRect();
  panel.classList.toggle('is-right', cat.left + cat.width / 2 > innerWidth / 2);
  panel.hidden = false;
  document.body.classList.add('has-chat');
  loadIndex().catch(() => {});
  if (!$('.chat-msg', panel)) renderStart();
  fitKeyboard();
  $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  // Màn cảm ứng: không mở bàn phím ngay, để thấy các gợi ý trước.
  (touch.matches ? $('#chat-title') : $('#chat-input')).focus({ preventScroll: true });
}

function close() {
  panel.hidden = true;
  document.body.classList.remove('has-chat');
  const cat = $('#companion-cat');
  (cat.offsetWidth ? cat : $('#companion-show')).focus({ preventScroll: true });
}

function build() {
  panel = document.createElement('section');
  panel.className = 'companion-chat';
  panel.id = 'companion-chat';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'chat-title');
  panel.innerHTML = `
    <header class="chat-head">
      <img src="/mascot-logo.svg" alt="" width="36" height="36">
      <h2 id="chat-title" tabindex="-1">Mèo bác sĩ</h2>
      <button type="button" class="btn btn-ghost btn-small" data-new hidden>Đoạn mới</button>
      <button type="button" class="chat-close" data-close aria-label="Đóng khung chat"><span aria-hidden="true">×</span></button>
    </header>
    <div class="kb-modes chat-modes" role="radiogroup" aria-label="Cách hỏi">
      <label class="kb-mode"><input type="radio" name="chat-mode" value="lookup"> Tra cứu</label>
      <label class="kb-mode"><input type="radio" name="chat-mode" value="ask"> Hỏi đáp AI</label>
    </div>
    <div class="chat-log" id="chat-log" role="log" aria-live="polite" tabindex="0" aria-label="Đoạn chat"></div>
    <div class="chat-hints" id="chat-hints" aria-label="Kết quả tra nhanh" hidden></div>
    <form class="chat-form" id="chat-form">
      <textarea id="chat-input" rows="1" maxlength="${MAX_QUESTION}" enterkeyhint="send"></textarea>
      <button type="submit" class="btn btn-primary btn-small">Gửi</button>
    </form>
    <p class="hint chat-foot" id="chat-foot"></p>`;
  document.body.append(panel);

  accountId = getAccount()?.id || null;
  setMode(accountId ? 'ask' : 'lookup');
  restore();
  panel.addEventListener('click', onClick);
  panel.addEventListener('change', (e) => { if (e.target.name === 'chat-mode') setMode(e.target.value); });
  // Esc chỉ đóng khung chat, không đóng luôn bài học phía sau.
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  });
  $('#chat-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#chat-input').addEventListener('input', () => { growInput(); showHints(); });
  $('#chat-input').addEventListener('keydown', (e) => {
    // Bộ gõ tiếng Việt cũng dùng Enter để chốt chữ đang gõ.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    submit();
  });
  document.addEventListener('qlv:auth-changed', (e) => {
    const id = e.detail.account?.id || null;
    if (id === accountId) return;
    const wasGuest = !accountId;
    accountId = id;
    if (!wasGuest) reset();
    else {
      setMode('ask');
      if (log.length) save();
      else restore();
    }
  });
  document.addEventListener('qlv:screen', () => { if ($('.chat-start', panel)) renderStart(); });
  window.visualViewport?.addEventListener('resize', fitKeyboard);
  window.visualViewport?.addEventListener('scroll', fitKeyboard);
  // iOS có lúc không báo lại sau khi bàn phím chạy xong, nên đo thêm một lần khi ô nhập được chọn hoặc bỏ chọn.
  for (const name of ['focusin', 'focusout']) panel.addEventListener(name, () => setTimeout(fitKeyboard, KEYBOARD_MS));
}

// Bàn phím ảo che đáy màn hình mà không đổi innerHeight (iOS), nên đẩy khung lên đúng phần bị che.
function fitKeyboard() {
  const view = window.visualViewport;
  if (!view || !isOpen()) return;
  const chat = $('#chat-log');
  const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
  panel.style.setProperty('--chat-lift', `${narrow.matches ? Math.max(0, Math.round(innerHeight - view.height - view.offsetTop)) : 0}px`);
  panel.style.setProperty('--chat-room', `${Math.round(view.height)}px`);
  panel.classList.toggle('is-tight', narrow.matches && view.height < TIGHT_PX);
  panel.classList.toggle('is-tiny', narrow.matches && view.height < TINY_PX);
  if (atEnd) chat.scrollTop = chat.scrollHeight;   // khung thấp lại vẫn thấy tin mới nhất
}

function setMode(next) {
  mode = next;
  $(`[name="chat-mode"][value="${mode}"]`, panel).checked = true;
  const input = $('#chat-input');
  input.placeholder = mode === 'ask' ? 'Hỏi cơ chế, so sánh, mẹo nhớ...' : 'Tên cơ, xương, thần kinh, huyệt...';
  input.setAttribute('aria-label', mode === 'ask' ? 'Câu hỏi cho mèo bác sĩ' : 'Từ cần tra');
  $('#chat-foot').textContent = mode === 'ask'
    ? 'AI có thể sai, hãy đối chiếu sách. Không dùng để chẩn đoán hay điều trị.'
    : 'Tra cứu không tốn lượt AI. Đoạn chat được lưu trên máy này, bấm "Đoạn mới" để xoá.';
  if ($('.chat-start', panel)) renderStart();
}

function reset() {
  round += 1;
  history = [];
  log = [];
  storage.remove(CHAT_KEY);
  cards = new Map();
  setWaiting(false);
  $('#chat-log').innerHTML = '';
  $('[data-new]', panel).hidden = true;
  renderStart();
}

// ---------- Lưu và dựng lại đoạn chat ----------

function save() {
  storage.set(CHAT_KEY, { owner: accountId, at: Date.now(), history, log: log.slice(-MAX_SAVED) });
}

function record(entry) {
  log.push(entry);
  save();
}

// Câu hỏi chưa được trả lời thì bỏ khỏi bản lưu khi báo lỗi hoặc gửi lại, để không hiện hai lần.
function dropUnanswered() {
  if (log.at(-1)?.type !== 'user') return;
  log.pop();
  save();
}

function restore() {
  const saved = storage.get(CHAT_KEY);
  // Đoạn tra cứu lúc chưa đăng nhập thì ai mở tiếp trên máy này cũng thấy; đoạn của tài khoản nào chỉ tài khoản đó thấy.
  if (!Array.isArray(saved?.log) || !saved.log.length || (saved.owner && saved.owner !== accountId)) return;
  if (Date.now() - saved.at > KEEP_MS) {
    storage.remove(CHAT_KEY);
    return;
  }
  ({ log, history } = saved);
  try {
    for (const entry of log) renderSaved(entry);
  } catch {
    // Bản lưu từ phiên bản cũ, không còn đọc được.
    reset();
    return;
  }
  const last = log.at(-1);
  if (last.type === 'user') addMessage('cat', `<p>Câu này chưa có câu trả lời vì trang được tải lại hoặc mất mạng.</p>${retryHtml('again', last.text)}`);
}

function renderSaved(entry) {
  if (entry.type === 'user') addMessage('user', `<p>${escapeHtml(entry.text)}</p>`);
  else if (entry.type === 'answer') addMessage('cat', answerHtml(entry));
  else {
    const reply = renderCard(entry);
    $('[data-books]', reply).innerHTML = booksHtml(entry);
  }
}

// ---------- Ngữ cảnh và gợi ý mở đầu ----------

function currentContext() {
  if (state.current === 'study') return study.chatContext();
  if (state.current === 'guessing') return guessing.chatContext();
  if (state.current === 'result') return playContext();
  return null;
}

// Lượt chơi quiz vừa xong: các câu sai kèm đáp án máy chủ đã trả về.
function playContext() {
  const { quiz, lastPlay } = state;
  if (!quiz || lastPlay?.quizId !== quiz.id) return null;
  const wrong = lastPlay.answers.map((a, i) => ({ a, q: quiz.questions[i] })).filter(({ a, q }) => q && a.correct === false && a.correctIndices);
  if (!wrong.length) return null;
  return {
    kind: 'question', wrong: true, label: 'các câu sai', topic: wrong[0].q.question,
    text: wrong.slice(0, MAX_WRONG).map(({ a, q }) =>
      `Câu hỏi: ${q.question}\nLựa chọn: ${q.options.join('; ')}\nĐáp án đúng: ${a.correctIndices.map((i) => q.options[i]).join('; ')}\nGiải thích: ${a.explanation}`).join('\n\n'),
  };
}

function starters(context) {
  if (mode === 'lookup') return ['Cơ nhị đầu cánh tay', 'Thần kinh giữa', 'Huyệt Hợp cốc'];
  if (context?.kind === 'question') {
    return state.current === 'result' ? ['Giải thích các câu mình sai', 'Cho mình mẹo nhớ các câu này']
      : [context.wrong ? 'Vì sao mình sai câu này?' : 'Giải thích kỹ hơn câu này', 'Cho mình mẹo nhớ câu này'];
  }
  if (context) return [`Tóm tắt ${context.label}`, `Mẹo nhớ nhanh ${context.label}`, `Liên hệ lâm sàng của ${context.label}`];
  return ['Phân biệt cơ nhị đầu và cơ cánh tay', 'Vì sao gãy thân xương cánh tay dễ liệt thần kinh quay?', 'Mẹo nhớ 12 dây thần kinh sọ'];
}

function startHtml() {
  const context = mode === 'ask' ? currentContext() : null;
  return `<p>${mode === 'ask' ? `${context ? `Mình thấy bạn đang xem <b>${escapeHtml(context.label)}</b>. ` : ''}Bạn cứ hỏi, mình tìm trong sách rồi trả lời kèm số trang.`
    : 'Gõ tên một bộ phận, huyệt hoặc bài học, mình trả về định nghĩa ngắn và nguồn.'}</p>
    <div class="study-pills">${starters(context).map((text) => `<button type="button" class="preset-pill" data-say="${escapeHtml(text)}">${escapeHtml(text)}</button>`).join('')}</div>`;
}

function renderStart() {
  $('#chat-log').innerHTML = `<div class="chat-start">${startHtml()}</div>`;
}

function offerContext() {
  setMode('ask');
  if (!$('.chat-msg', panel) || waiting) return;
  $('.chat-offer', panel)?.remove();
  addMessage('cat', startHtml()).classList.add('chat-offer');
}

// ---------- Gửi ----------

function submit() {
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text || waiting) return;
  if (say(text)) {
    input.value = '';
    growInput();
    hideHints();
  }
}

// Trả về false khi chưa gửi được (chưa đăng nhập), để giữ lại chữ đang gõ.
function say(text) {
  if (mode === 'lookup') {
    lookUpText(text);
    return true;
  }
  if (!getAccount()) {
    loginNote('Phần hỏi AI cần đăng nhập. Bạn vẫn dùng "Tra cứu" được ngay.');
    return false;
  }
  ask(text);
  return true;
}

async function ask(text) {
  const seq = round;
  addMessage('user', `<p>${escapeHtml(text)}</p>`);
  record({ type: 'user', text });
  const reply = addMessage('cat', '<p class="chat-wait"><span class="spinner"></span>Mình đang lật sách, thường mất 10 đến 30 giây...</p>');
  setWaiting(true);
  const slow = setTimeout(() => {
    const line = seq === round && reply.querySelector('.chat-wait');
    if (line) line.lastChild.textContent = 'AI đang trả lời chậm hơn thường lệ. Bạn đợi thêm chút nhé, có khi mất hơn 1 phút...';
  }, SLOW_AFTER_MS);
  const context = currentContext();
  try {
    const res = await api('/api/chat', {
      method: 'POST', timeoutMs: CHAT_TIMEOUT_MS, onEvent: (event) => { if (seq === round) showFound(reply, event.found); },
      body: { messages: [...history, { role: 'user', text }], context: context ? { topic: context.topic, text: context.text } : undefined, progress: true },
    });
    if (seq !== round) return;
    history.push({ role: 'user', text }, { role: 'assistant', text: res.reply.text });
    history = history.slice(-6);
    record({ type: 'answer', reply: res.reply, remaining: res.remaining, at: Date.now() });
    // Đoạn sách đang mở ra đọc thì vẫn mở khi câu trả lời hiện lên.
    const reading = [...reply.querySelectorAll('details[open] > p')].map((p) => p.textContent);
    reply.innerHTML = answerHtml(res);
    for (const p of reply.querySelectorAll('details > p')) p.parentElement.open = reading.includes(p.textContent);
  } catch (err) {
    if (seq !== round) return;
    if (err.status) dropUnanswered();   // mất mạng hoặc tải lại trang giữa chừng: giữ câu hỏi để gửi lại
    const button = err.status === 401 ? ['login', 'Đăng nhập'] : err.retryable || err.status >= 500 || err.status === 409 ? ['again', 'Gửi lại'] : ['lookup', 'Tra trong sách'];
    reply.innerHTML = `<p>${escapeHtml(err.message)}</p>${retryHtml(button[0], text, button[1])}`;
  } finally {
    clearTimeout(slow);
    if (seq === round) {
      setWaiting(false);
      reveal(reply);
    }
  }
}

// AI thường mất 10 đến 30 giây, nên đưa trước các đoạn sách vừa tìm được để đọc trong lúc chờ.
function showFound(reply, found) {
  reply.innerHTML = `<p class="chat-wait"><span class="spinner"></span>Đã tìm được ${found.length} đoạn sách có thể liên quan, bạn đọc trước nhé. Mình đang viết câu trả lời...</p>
    <div class="chat-sources">${found.map((s) => sourceHtml(s)).join('')}</div>`;
  reveal(reply);
}

const retryHtml = (action, text, label = 'Gửi lại') => `<div class="chat-actions"><button type="button" class="btn btn-ghost btn-small" data-${action}="${escapeHtml(text)}">${label}</button></div>`;

function setWaiting(on) {
  waiting = on;
  $('#chat-form button').disabled = on;
}

// ---------- Tra cứu ----------

async function loadIndex() {
  index ??= Promise.all([...['study-roadmap', 'study-mesh-map', 'study-muscles', 'study-joints'].map((name) => api(`/data/${name}.json`)), api('/api/acupoints').catch(() => ({}))])
    .then(([roadmap, mapping, muscles, joints, points]) => ({ ...buildLookup({ roadmap, nodes: mapping.nodes, muscles, joints, ...points }), books: roadmap.books }));
  try {
    return await index;
  } catch (err) {
    index = null;
    throw err;
  }
}

const showHints = debounce(async () => {
  const query = $('#chat-input').value.trim();
  const data = query.length < 2 ? null : await loadIndex().catch(() => null);
  if ($('#chat-input').value.trim() !== query) return;
  hints = data ? lookUp(query, data, 3) : [];
  const box = $('#chat-hints');
  box.hidden = !hints.length;
  box.innerHTML = hints.map((item, i) => `<button type="button" class="preset-pill" data-hint="${i}">${escapeHtml(item.name)}</button>`).join('');
}, HINT_MS);

function hideHints() {
  showHints.cancel();
  hints = [];
  $('#chat-hints').hidden = true;
}

async function lookUpText(text) {
  const seq = round;
  const query = text.slice(0, MAX_LOOKUP);
  const data = await loadIndex().catch(() => null);
  if (seq !== round) return;
  const [first, ...others] = data ? lookUp(query, data) : [];
  showCard(text, first, others, first ? first.name : query);
}

// item: mục có sẵn trong MedFai (có thể không có), rồi thêm các đoạn sách nói về từ đó.
async function showCard(asked, item, others, query) {
  const seq = round;
  const entry = { type: 'card', asked, item, others };
  const reply = renderCard(entry);
  const box = $('[data-books]', reply);
  if (item?.type === 'point') entry.own = item.source;
  else if (item?.source) entry.own = { title: (await loadIndex()).books[item.source.book], pageFrom: item.source.page, printed: true };
  if (item?.type === 'point') entry.passages = [];
  else if (!getAccount()) entry.guest = true;
  else {
    try {
      ({ passages: entry.passages } = await api(`/api/chat/passages?q=${encodeURIComponent(query)}`));
    } catch (err) {
      entry.error = err.message;
    }
  }
  if (seq !== round) return;
  box.innerHTML = booksHtml(entry);
  record(entry);
  reveal(reply);
}

function renderCard({ asked, item, others }) {
  addMessage('user', `<p>${escapeHtml(asked)}</p>`);
  const id = String(serial += 1);
  cards.set(id, { item, others });
  return addMessage('cat', `
    ${item ? `<p><b>${escapeHtml(item.name)}</b> <i>(${escapeHtml(item.latin)})</i></p>
      ${item.rows.map(([label, text]) => `<p><b>${escapeHtml(label)}:</b> ${escapeHtml(text)}</p>`).join('')}` : ''}
    <div class="chat-sources" data-books><p class="chat-wait"><span class="spinner"></span>Đang tìm trang sách...</p></div>
    <div class="chat-actions">
      ${item && item.type !== 'point' ? `<button type="button" class="btn btn-ghost btn-small" data-open-card="${id}">${item.type === 'part' ? 'Xem trên mô hình 3D' : 'Mở bài'}</button>` : ''}
      <button type="button" class="btn btn-ghost btn-small" data-ask-about="${escapeHtml(item?.name || asked)}">Hỏi AI thêm</button>
    </div>
    ${others.length ? `<p class="hint">Có thể bạn tìm</p><div class="study-pills">${others.map((o, i) => `<button type="button" class="preset-pill" data-other="${id}:${i}">${escapeHtml(o.name)}</button>`).join('')}</div>` : ''}`);
}

function booksHtml({ asked, item, own, passages, guest, error }) {
  const first = own ? sourceHtml(own) : '';
  if (item?.type === 'point') return `${first}<p class="hint">Tóm tắt bằng tiếng Việt từ bài nghiên cứu, chờ giảng viên duyệt. Chỉ để học vị trí, không thay hướng dẫn châm cứu.</p>`;
  if (!item && /^huy[eệ]t\s/i.test(asked.normalize('NFC'))) return '<p class="hint">MedFai chưa có huyệt này. Kho mới có các huyệt thường gặp, bạn thử tên khác hoặc mã quốc tế như LI4.</p>';
  if (guest) return `${first}<p class="hint">Đăng nhập để xem đoạn sách kèm số trang.</p><button type="button" class="btn btn-ghost btn-small" data-login>Đăng nhập</button>`;
  if (error) return `${first}<p class="hint">${escapeHtml(error)}</p>`;
  if (passages.length) return first + passages.map((p, i) => sourceHtml(p, 0, !i && !item?.rows.length)).join('');   // chưa có định nghĩa sẵn thì mở luôn đoạn sách đầu
  return `${first}<p class="hint">${item ? 'Chưa thấy đoạn sách nào nói riêng về phần này.' : 'Chưa thấy từ này trong sách. Bạn thử tên khác hoặc hỏi AI.'}</p>`;
}

// ---------- Hiển thị ----------

// Chưa biết số in trên sách thì nói rõ là trang của file PDF.
function pageText({ pageFrom, pageTo, section, printed }) {
  if (pageFrom) return ` - ${printed ? 'tr.' : 'trang PDF'}\u00a0${pageTo > pageFrom ? `${pageFrom}-${pageTo}` : pageFrom}`;
  return section ? ` - ${section}` : '';
}

function sourceHtml(source, number = 0, isOpen = false) {
  const label = `${number ? `[${number}] ` : ''}Nguồn: ${source.title}${pageText(source)}`;
  const link = /^https:\/\//.test(source.url || '') ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">Mở bài gốc</a>` : '';
  return source.text ? `<details class="chat-source"${isOpen ? ' open' : ''}><summary>${escapeHtml(label)}</summary><p>${escapeHtml(source.text)}</p>${link}</details>`
    : `<p class="chat-source">${escapeHtml(label)}</p>${link}`;
}

const inline = (text) => escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/\[(\d{1,2})\]/g, '<button type="button" class="chat-cite" data-cite="$1" aria-label="Xem nguồn $1">$1</button>');

// Chỉ hiểu đoạn văn, gạch đầu dòng, danh sách số và chữ đậm; mọi chữ của AI đều qua escapeHtml().
function richText(text) {
  const blocks = [];
  for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    const [, bullet, item] = line.match(/^([-*•]|\d+[.)])\s+(.+)$/) || [];
    if (!item) blocks.push({ tag: 'p', lines: [line.replace(/^#+\s*/, '')] });
    else {
      const tag = /\d/.test(bullet) ? 'ol' : 'ul';
      if (blocks.at(-1)?.tag === tag) blocks.at(-1).lines.push(item);
      else blocks.push({ tag, lines: [item], start: parseInt(bullet, 10) || 1 });
    }
  }
  return blocks.map(({ tag, lines, start }) => (tag === 'p' ? `<p>${inline(lines[0])}</p>`
    : `<${tag}${start > 1 ? ` start="${start}"` : ''}>${lines.map((l) => `<li>${inline(l)}</li>`).join('')}</${tag}>`)).join('');
}

// at: chỉ có ở câu trả lời dựng lại từ bản lưu, khi đó số lượt còn lại đã cũ.
function answerHtml({ reply, remaining, at }) {
  const sources = reply.sources.length
    ? reply.sources.map((s, i) => sourceHtml(s, i + 1)).join('')
    : `<p class="chat-nosource">${reply.searchFailed ? 'Lúc này chưa tìm được trong sách, câu trên là kiến thức chung của AI.' : 'Không dẫn được trang sách nào. Nếu là kiến thức y khoa, hãy đối chiếu giáo trình.'}</p>`;
  return `${richText(reply.text)}<div class="chat-sources">${sources}</div>${at ? '' : `<p class="hint">Hôm nay còn ${remaining} câu.</p>`}`;
}

function addMessage(who, html) {
  $('.chat-start', panel)?.remove();
  $('[data-new]', panel).hidden = false;
  const el = document.createElement('div');
  el.className = `chat-msg is-${who}`;
  el.innerHTML = html;
  $('#chat-log').append(el);
  $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  return el;
}

// Câu trả lời dài hơn khung: cho thấy từ đầu câu hỏi, không nhảy thẳng xuống cuối.
function reveal(el) {
  const log = $('#chat-log');
  const from = el.previousElementSibling || el;
  log.scrollTop += from.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
}

function loginNote(text) {
  addMessage('cat', `<p>${escapeHtml(text)}</p><div class="chat-actions"><button type="button" class="btn btn-primary btn-small" data-login>Đăng nhập</button></div>`);
}

function growInput() {
  const input = $('#chat-input');
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
}

function openItem(item) {
  if (narrow.matches) close();
  if (item.lessonId) study.openFromChat(item.lessonId, item.base);
  else guessing.openPart(item.base);
}

function onClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  const { say: text, hint, openCard, other, askAbout, cite, again, lookup } = btn.dataset;
  if ('close' in btn.dataset) close();
  else if ('new' in btn.dataset) { reset(); $('#chat-input').focus({ preventScroll: true }); }
  else if ('login' in btn.dataset) { close(); openAccountMenu('Đăng nhập để hỏi mèo bác sĩ.'); }
  else if (cite) {
    const source = btn.closest('.chat-msg').querySelectorAll('.chat-source')[cite - 1];
    if (!source) return;
    source.open = true;
    source.scrollIntoView({ block: 'nearest' });
    $('summary', source).focus({ preventScroll: true });
  } else if (openCard) openItem(cards.get(openCard).item);
  else if (askAbout) {
    setMode('ask');
    $('#chat-input').value = `${askAbout}: `;
    growInput();
    $('#chat-input').focus({ preventScroll: true });
  } else if (waiting) return;
  else if (text) say(text);
  else if (hint) {
    const item = hints[hint];
    $('#chat-input').value = '';
    growInput();
    hideHints();
    showCard(item.name, item, [], item.name);
  } else if (other) {
    const [id, i] = other.split(':');
    const item = cards.get(id).others[i];
    showCard(item.name, item, [], item.name);
  } else if (again) {
    const failed = btn.closest('.chat-msg');
    failed.previousElementSibling.remove();
    failed.remove();
    dropUnanswered();
    ask(again);
  } else if (lookup) {
    setMode('lookup');
    lookUpText(lookup);
  }
}
