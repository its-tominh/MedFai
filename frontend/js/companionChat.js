// Khung chat của mèo bác sĩ. Hai chế độ: "Tra cứu" (dữ liệu có sẵn và tìm chữ trong sách, không gọi AI) và "Hỏi đáp" (AI, có giới hạn lượt mỗi ngày).
// Nạp bằng import() khi bấm mèo lần đầu. Đoạn chat lưu trên trình duyệt này (`qlv_chat`) nên tải lại trang vẫn còn; bấm "Đoạn mới", đăng xuất hoặc đổi tài khoản là xoá.
import { $, api, copyText, debounce, escapeHtml, setBackLayer, state, storage, toast } from './app.js';
import { getAccount, openAccountMenu } from './auth.js';
import { buildLookup, definedIn, fullNames, lookUp, pairIn, placesIn, urgentIn } from './companionLookup.js';
import { openWithTopic } from './createQuiz.js';
import * as guessing from './guessing.js';
import * as study from './study.js';
import { questionsAbout } from './studyQuestions.js';

const CHAT_TIMEOUT_MS = 150_000;   // AI thường mất 5 đến 40 giây, nhưng có lúc Motapis chậm tới gần 2 phút
const SLOW_AFTER_MS = 35_000;
const CHAT_KEY = 'qlv_chat';
const MAX_SAVED = 30;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_QUESTION = 500;
const MAX_LOOKUP = 150;
const MAX_WRONG = 3;               // số câu sai của lượt chơi gửi kèm khi hỏi ở màn kết quả
const CHECK_SIZE = 3;              // số câu một lượt "Kiểm tra mình"
const EXTRA_WAIT_MS = 2000;        // hình trong sách, dữ liệu tra cứu tới chậm hơn thì câu trả lời không đợi
const HINT_MS = 120;
const KEYBOARD_MS = 350;
const TIGHT_PX = 460;              // chỗ còn lại phía trên bàn phím: ẩn bớt phần phụ, rồi ẩn cả đầu khung
const TINY_PX = 260;
const narrow = window.matchMedia('(max-width: 640px), (max-height: 480px) and (pointer: coarse)');   // khớp với mục 20 của style.css
const touch = window.matchMedia('(pointer: coarse)');

let panel = null;
let mode = 'ask';                  // 'lookup' = Tra cứu, 'ask' = Hỏi đáp
let index = null;                  // dữ liệu tra cứu, tải một lần
let lookup = null;                 // dữ liệu đó khi đã tải xong
let history = [];                  // [{ role, text }] gửi kèm để AI hiểu câu nối tiếp
let log = [];                      // dữ liệu của các tin nhắn đang hiện (không phải HTML), để dựng lại sau khi tải trang
let waiting = false;
let accountId = null;
let round = 0;                     // đổi khi xoá đoạn chat: câu trả lời về muộn thì bỏ
let hints = [];
let cards = new Map();             // mã thẻ -> mục tra cứu, cho các nút trong thẻ
let serial = 0;
const entries = new WeakMap();     // tin nhắn -> dữ liệu của nó, cho các nút dưới câu trả lời và trong lượt kiểm tra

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
  holdBack();
  loadIndex().catch(() => {});
  if (!$('.chat-msg', panel)) renderStart();
  fitKeyboard();
  $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  // Màn cảm ứng: không mở bàn phím ngay, để thấy các gợi ý trước.
  (touch.matches ? $('#chat-title') : $('#chat-input')).focus({ preventScroll: true });
}

// ---------- Nút Quay lại của điện thoại ----------

// `history` trong file này là đoạn chat, nên lịch sử trình duyệt phải gọi qua window.
let held = false;                  // khung chat đang giữ một bước lịch sử
let goingBack = false;             // đang chờ popstate do chính close() gây ra
let afterBack = null;

function holdBack() {
  if (!isOpen() || goingBack || !narrow.matches || window.history.state?.chatOpen) return;
  window.history.pushState({ ...window.history.state, chatOpen: true }, '', location.href);
  held = true;
}

function onBack(e) {
  if (goingBack) {
    goingBack = false;
    const then = afterBack;
    afterBack = null;
    document.dispatchEvent(new Event('qlv:chat-closed'));
    then?.();
    holdBack();   // khung chat vừa được mở lại trong lúc chờ
    return true;
  }
  if (!isOpen() || !held || e.state?.chatOpen) return false;
  hide();
  document.dispatchEvent(new Event('qlv:chat-closed'));
  return true;
}

// then: việc làm tiếp (mở bài, đổi màn), phải đợi bước lịch sử của khung chat được gỡ xong.
function close(then) {
  hide();
  if (window.history.state?.chatOpen) {
    goingBack = true;
    afterBack = then || null;
    window.history.back();
  } else then?.();
}

function hide() {
  held = false;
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
  // "load" và "error" của ảnh không nổi bọt nên bắt ở pha capture.
  panel.addEventListener('load', (e) => { if (e.target.dataset?.boxes) markFigure(e.target); }, true);
  panel.addEventListener('error', (e) => { if (e.target.dataset?.boxes) e.target.parentElement.outerHTML = '<p>Chưa tải được hình. Bạn thử lại sau nhé.</p>'; }, true);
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
  setBackLayer(onBack);
  document.addEventListener('qlv:screen', holdBack);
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
  input.placeholder = mode === 'ask' ? 'Hỏi cơ chế, so sánh, mẹo nhớ...' : 'Tên cơ, xương, huyệt...';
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
  else if (entry.type === 'answer') entries.set(addMessage('cat', answerHtml(entry)), entry);
  else if (entry.type === 'check') drawCheck(addMessage('cat', ''), entry);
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
  const wrong = lastPlay.answers.map((a, i) => ({ ...a, ...quiz.questions[i] })).filter((it) => it.question && it.correct === false && it.correctIndices).slice(0, MAX_WRONG)
    .map(({ question, options, correctIndices, explanation }) => ({ question, options: options.join('; '), right: correctIndices.map((i) => options[i]).join('; '), explanation }));
  if (!wrong.length) return null;
  // Tìm sách theo tên bộ phận trong đáp án đúng, không có thì trong câu hỏi, để câu sai nào cũng có đoạn sách.
  const names = lookup ? wrong.map(({ question, right }) => placesIn({ question: right, topic: question, answer: '' }, lookup, 1)[0]?.term).filter(Boolean) : [];
  return {
    kind: 'question', wrong: true, many: wrong.length > 1, label: wrong.length > 1 ? 'các câu sai' : 'câu sai',
    topic: [...new Set(names)].join(', ') || wrong[0].question,
    text: wrong.map(({ question, options, right, explanation }) => `Câu hỏi: ${question}\nLựa chọn: ${options}\nĐáp án đúng: ${right}\nGiải thích: ${explanation}`).join('\n\n'),
  };
}

function starters(context) {
  if (mode === 'lookup') return ['Cơ nhị đầu cánh tay', 'Thần kinh giữa', 'Huyệt Hợp cốc'];
  if (context?.kind === 'question') {
    return context.many ? ['Giải thích các câu mình sai', 'Cho mình mẹo nhớ các câu này']
      : [context.wrong ? 'Vì sao mình sai câu này?' : 'Giải thích kỹ hơn câu này', 'Cho mình mẹo nhớ câu này'];
  }
  if (context?.kind === 'case') return [`Vì sao ca này là "${context.label}"?`, `Giải phẫu liên quan tới ${context.label}`, `Bệnh nào dễ nhầm với ${context.label}?`];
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
function say(text, context) {
  if (mode === 'lookup') {
    lookUpText(text);
    return true;
  }
  if (!getAccount()) {
    loginNote('Phần hỏi AI cần đăng nhập. Bạn vẫn dùng "Tra cứu" được ngay.', urgentHtml(text));
    return false;
  }
  ask(text, context);
  return true;
}

async function ask(text, context = currentContext()) {
  const seq = round;
  addMessage('user', `<p>${escapeHtml(text)}</p>`);
  record({ type: 'user', text });
  const urgent = urgentHtml(text);
  const reply = addMessage('cat', `${urgent}<p class="chat-wait"><span class="spinner"></span>Mình đang lật sách và viết câu trả lời, thường mất 10 đến 40 giây...</p>`);
  reply.setAttribute('aria-busy', 'true');   // chữ hiện dần: trình đọc màn hình đợi tới khi viết xong mới đọc
  reveal(reply);
  setWaiting(true);
  const slow = setTimeout(() => {
    const line = seq === round && reply.querySelector('.chat-wait');
    if (line) line.lastChild.textContent = 'AI đang trả lời chậm hơn thường lệ. Bạn đợi thêm chút nhé, có khi mất hơn 1 phút...';
  }, SLOW_AFTER_MS);
  await soon(loadIndex().catch(() => null));   // vừa mở khung chat đã hỏi thì dữ liệu tra cứu còn đang tải
  if (seq !== round) {
    clearTimeout(slow);
    return;
  }
  let pair = lookup && pairIn(text, lookup.pairs);
  const asked = () => (pair ? `${pair.a.name} . ${pair.b.name}` : text);
  if (!urgent) {
    reply.insertAdjacentHTML('beforeend', readyHtml(text, pair));
    reveal(reply);
  }
  const figures = urgent || !lookup ? Promise.resolve([]) : findFigures(placesIn({ question: asked(), topic: context?.topic, answer: '' }, lookup));
  figures.then((list) => {
    if (seq !== round || !list.length || !$('.chat-wait', reply)) return;
    ($('.chat-ready', reply) || $('.chat-wait', reply)).insertAdjacentHTML('afterend', `<div class="chat-sources">${figuresHtml(list)}</div>`);
  });
  let writing = false;
  const onEvent = ({ found, ...part }) => {
    if (seq !== round) return;
    if (found) showFound(reply, found);
    else {
      clearTimeout(slow);
      writing = true;
      showWriting(reply, part);
    }
  };
  try {
    const res = await api('/api/chat', {
      method: 'POST', timeoutMs: CHAT_TIMEOUT_MS, onEvent,
      body: {
        messages: [...history, { role: 'user', text }], context: context ? { topic: context.topic, text: context.text } : undefined,
        terms: lookup ? fullNames(text, lookup) : [], progress: true,
        suggested: log.some(({ reply: past }) => past?.next?.includes(text)) || undefined,
      },
    });
    const data = await loadIndex().catch(() => null);
    if (seq !== round) return;
    if (res.reply.topic) history.push({ role: 'user', text }, { role: 'assistant', text: res.reply.text });   // lời cảm ơn không giúp hiểu câu sau
    history = history.slice(-6);
    // AI từ chối hoặc khuyên đi khám thì không dẫn nguồn, không gợi câu hỏi tiếp: khi đó cũng không mời học tiếp.
    const isLesson = res.reply.sources.length || res.reply.next.length;
    pair ||= data && pairIn(text, data.pairs);
    const places = data && isLesson ? placesIn({ question: asked(), topic: res.reply.topic, answer: res.reply.text }, data) : [];
    let shown = isLesson ? await soon(figures) : [];
    if (isLesson && !shown.length) shown = await soon(findFigures(places));   // câu hỏi không nêu tên, chỉ câu trả lời mới có
    if (seq !== round) return;
    const entry = { type: 'answer', question: text, reply: res.reply, places, pair, figures: shown, at: Date.now() };
    record(entry);
    entries.set(reply, entry);
    keepReading(reply, () => { reply.innerHTML = answerHtml(entry, res.remaining); });
  } catch (err) {
    if (seq !== round) return;
    writing = false;
    if (err.status) dropUnanswered();   // mất mạng hoặc tải lại trang giữa chừng: giữ câu hỏi để gửi lại
    const button = err.status === 401 ? ['login', 'Đăng nhập'] : err.retryable || err.status >= 500 || err.status === 409 ? ['again', 'Gửi lại'] : ['lookup', 'Tra trong sách'];
    entries.set(reply, { context });
    reply.innerHTML = `${urgent}<p>${escapeHtml(err.message)}</p>${retryHtml(button[0], text, button[1])}`;
  } finally {
    clearTimeout(slow);
    if (seq === round) {
      setWaiting(false);
      reply.removeAttribute('aria-busy');
      if (!writing) reveal(reply);   // chữ đã hiện dần thì người học đang đọc dở, không cuộn đi chỗ khác
      if (!isOpen()) callBack();
    }
  }
}

// Đã đóng khung chat trong lúc chờ: mèo báo bằng bong bóng ở góc màn hình.
function callBack() {
  document.dispatchEvent(new CustomEvent('qlv:companion-say', { cancelable: true, detail: { text: 'Mình trả lời xong câu của bạn rồi.', label: 'Xem câu trả lời', onClick: () => open() } }));
}

// Lời khuyên cho chuyện nguy hiểm đang xảy ra, hiện ngay chứ không đợi AI. Giờ của đường dây Ngày Mai: findahelpline.com, xem ngày 25/12/2026.
function urgentHtml(text) {
  const kind = urgentIn(text);
  if (!kind) return '';
  return `<div class="chat-nosource"><p>${kind === 'body'
    ? 'Nếu chuyện này đang xảy ra với bạn hoặc người thân, đừng đợi mình trả lời: hãy gọi 115 hoặc tới cơ sở y tế gần nhất ngay.'
    : 'Bạn không phải chịu đựng chuyện này một mình. Nếu bạn đang có ý làm hại bản thân, hãy gọi 115 hoặc nhờ một người bạn tin ở cạnh bạn ngay lúc này. Đường dây Ngày Mai cũng lắng nghe bạn, từ 13:00 đến 20:30, thứ Tư đến Chủ nhật.'}</p>
    <div class="chat-actions"><a class="btn btn-primary btn-small" href="tel:115">Gọi 115</a>${kind === 'mind' ? '<a class="btn btn-ghost btn-small" href="tel:0963061414">Gọi Ngày Mai 096 306 1414</a>' : ''}</div></div>`;
}

const rowsHtml = (rows) => rows.map(([label, text]) => `<p><b>${escapeHtml(label)}:</b> ${escapeHtml(text)}</p>`).join('');

// Đọc trong lúc đợi AI: bảng so sánh hoặc định nghĩa đã có sẵn trong MedFai.
function readyHtml(text, pair) {
  if (!lookup) return '';
  const items = pair ? [] : definedIn(text, lookup);
  if (!pair && !items.length) return '';
  return `<div class="chat-ready"><p class="hint">Có sẵn trong MedFai, bạn xem trước:</p>${pair ? pairHtml(pair)
    : items.map((item) => `<p><b>${escapeHtml(item.name)}</b></p>${rowsHtml(item.rows.slice(0, 4 / items.length))}`).join('')}</div>`;
}

function pairHtml({ a, b, rows, tip, source }) {
  return `${versusHtml([a.name, b.name].map(escapeHtml), rows.map((row) => [row.label, row.a, row.b].map(escapeHtml)))}<p><b>Mẹo nhớ:</b> ${escapeHtml(tip)}</p>${
    source && lookup ? sourceHtml({ title: lookup.books[source.book], pageFrom: source.page, printed: true }) : ''}`;
}

// Các đoạn sách tìm được, đọc trong lúc AI viết câu trả lời.
function showFound(reply, found) {
  $('.chat-wait', reply).lastChild.textContent = `Đã tìm được ${found.length} đoạn sách có thể liên quan. Mình đang viết câu trả lời...`;
  reply.insertAdjacentHTML('beforeend', `<div class="chat-sources">${found.map((s) => sourceHtml(s)).join('')}</div>`);
}

// ---------- Hình trong sách ----------

// Hình có ghi tên phần đang nói tới. Không có hình hoặc lỗi mạng thì bỏ qua, câu trả lời vẫn đủ.
async function findFigures(places) {
  if (!places.length || !getAccount()) return [];
  // Đúng chữ vừa hỏi trước ("ruột thừa"), rồi mới tới tên bài ("Đại tràng và ruột thừa").
  const names = [...places.map(({ name, term }) => term || name), ...places.map(({ name }) => name.split(' và ')[0])].map((name) => name.replace(/\s*\([^)]*\)/g, ''));
  const query = new URLSearchParams(names.filter((name, i) => names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === i).slice(0, 3).map((name) => ['q', name]));
  return api(`/api/chat/figures?${query}`).then(({ figures }) => figures, () => []);
}

const soon = (extra) => Promise.race([extra, new Promise((resolve) => setTimeout(resolve, EXTRA_WAIT_MS, []))]);

const figuresHtml = (figures = []) => figures.map(({ id, number, caption, names, marked, boxes, ...source }) => {
  const label = `Hình${number ? ` ${number}` : ''} trong sách: ${caption || names.join(', ')}`;
  const src = `/api/chat/figures/${encodeURIComponent(id)}`;
  return `<details class="chat-source is-figure"><summary>${escapeHtml(label)}</summary>
    <a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${escapeHtml(label)}" loading="lazy" data-boxes="${escapeHtml(JSON.stringify(boxes))}"></a>
    <p>Nguồn: ${escapeHtml(source.title + pageText(source))}. ${marked.length ? `Khoanh đỏ: ${escapeHtml(marked.join(', '))}. ` : ''}Bấm vào hình để xem lớn.</p></details>`;
}).join('');

// Khoanh tên vừa hỏi. Khung tính theo điểm ảnh của hình gốc nên phải đợi hình tải xong mới biết cỡ.
function markFigure(img) {
  const { naturalWidth: w, naturalHeight: h } = img;
  for (const [x0, y0, x1, y1] of JSON.parse(img.dataset.boxes)) {
    const mark = document.createElement('i');
    mark.className = 'chat-mark';
    Object.assign(mark.style, { left: `${(x0 / w) * 100}%`, top: `${(y0 / h) * 100}%`, width: `${((x1 - x0) / w) * 100}%`, height: `${((y1 - y0) / h) * 100}%` });
    img.after(mark);
  }
}

// Phần AI đã viết: { text, order }, order[0] là số thứ tự (từ 1) của nguồn [1] trong các đoạn sách đang liệt kê.
function showWriting(reply, { text, order }) {
  keepReading(reply, () => {
    const wait = $('.chat-wait', reply);
    if (!$('.chat-text', reply)) {
      wait.lastChild.textContent = 'Đang viết...';
      wait.insertAdjacentHTML('beforebegin', '<div class="chat-text"></div>');
    }
    $('.chat-text', reply).innerHTML = richText(text);
    const summaries = reply.querySelectorAll('.chat-source:not(.is-figure) summary');
    order.forEach((n, i) => {
      const summary = summaries[n - 1];
      if (summary) summary.textContent = `[${i + 1}] ${summary.textContent.replace(/^\[\d+\] /, '')}`;
    });
  });
}

// Đổi nội dung tin nhắn mà không làm trôi thứ người học đang đọc: đoạn sách đang mở vẫn mở và đứng yên trên màn hình;
// đã cuộn qua khỏi phần chữ thì những gì nằm dưới nó cũng đứng yên.
function keepReading(reply, change) {
  const chat = $('#chat-log');
  const passageOf = (details) => $('p', details).textContent;
  const opened = [...reply.querySelectorAll('details[open]')];
  const texts = opened.map(passageOf);
  const from = opened[0]?.getBoundingClientRect().top;
  const written = $('.chat-text', reply);
  const isPast = (written ? written.getBoundingClientRect().bottom : reply.getBoundingClientRect().top) < chat.getBoundingClientRect().top;
  const height = written?.offsetHeight || 0;
  change();
  const all = [...reply.querySelectorAll('details')];
  for (const details of all) if (texts.includes(passageOf(details))) details.open = true;
  const same = all.find((details) => passageOf(details) === texts[0]);
  if (same) chat.scrollTop += same.getBoundingClientRect().top - from;
  else if (isPast) chat.scrollTop += $('.chat-text', reply).offsetHeight - height;
}

const retryHtml = (action, text, label = 'Gửi lại') => `<div class="chat-actions"><button type="button" class="btn btn-ghost btn-small" data-${action}="${escapeHtml(text)}">${label}</button></div>`;

function setWaiting(on) {
  waiting = on;
  $('#chat-form button').disabled = on;
}

// ---------- Tra cứu ----------

async function loadIndex() {
  index ??= Promise.all([...['study-roadmap', 'study-mesh-map', 'study-muscles', 'study-joints', 'study-compare', 'part-lessons'].map((name) => api(`/data/${name}.json`)),
    api('/api/acupoints').catch(() => ({}))])
    .then(([roadmap, mapping, muscles, joints, pairs, partLessons, points]) => ({
      ...buildLookup({ roadmap, nodes: mapping.nodes, muscles, joints, partLessons, ...points }),
      books: roadmap.books, muscles, pairs, lessons: new Map(roadmap.stages.flatMap((stage) => [stage, ...stage.topics]).map((lesson) => [lesson.id, lesson])),
    }));
  try {
    lookup = await index;
    return lookup;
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
    const figures = item ? findFigures([{ name: item.name, term: asked }]) : [];
    try {
      ({ passages: entry.passages } = await api(`/api/chat/passages?q=${encodeURIComponent(query)}`));
    } catch (err) {
      entry.error = err.message;
    }
    entry.figures = await figures;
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
    ${urgentHtml(asked)}
    ${item ? `<p><b>${escapeHtml(item.name)}</b> <i>(${escapeHtml(item.latin)})</i></p>${rowsHtml(item.rows)}` : ''}
    <div class="chat-sources" data-books><p class="chat-wait"><span class="spinner"></span>Đang tìm trang sách...</p></div>
    <div class="chat-actions">
      ${item && item.type !== 'point' ? `<button type="button" class="btn btn-ghost btn-small" data-open-card="${id}">${item.type === 'part' ? 'Xem trên mô hình 3D' : 'Mở bài'}</button>` : ''}
      ${item?.lessonId ? `<button type="button" class="btn btn-ghost btn-small" data-check-card="${id}">Kiểm tra mình</button>` : ''}
      <button type="button" class="btn btn-ghost btn-small" data-ask-about="${escapeHtml(item?.name || asked)}">Hỏi AI thêm</button>
    </div>
    ${others.length ? `<p class="hint">Có thể bạn tìm</p><div class="study-pills">${others.map((o, i) => `<button type="button" class="preset-pill" data-other="${id}:${i}">${escapeHtml(o.name)}</button>`).join('')}</div>` : ''}`);
}

function booksHtml({ asked, item, own, passages, figures, guest, error }) {
  const first = (own ? sourceHtml(own) : '') + figuresHtml(figures);
  if (item?.type === 'point') return `${first}<p class="hint">Tóm tắt bằng tiếng Việt từ bài nghiên cứu, chờ giảng viên duyệt. Chỉ để học vị trí, không thay hướng dẫn châm cứu.</p>`;
  if (!item && /^huy[eệ]t\s/i.test(asked.normalize('NFC'))) return '<p class="hint">MedFai chưa có huyệt này. Kho mới có các huyệt thường gặp, bạn thử tên khác hoặc mã quốc tế như LI4.</p>';
  if (guest) return `${first}<p class="hint">Đăng nhập để xem đoạn sách kèm số trang.</p><button type="button" class="btn btn-ghost btn-small" data-login>Đăng nhập</button>`;
  if (error) return `${first}<p class="hint">${escapeHtml(error)}</p>`;
  if (passages.length) return first + passages.map((p, i) => sourceHtml(p, 0, !i && !item?.rows.length)).join('');   // chưa có định nghĩa sẵn thì mở luôn đoạn sách đầu
  return `${first}<p class="hint">${item ? 'Chưa thấy đoạn sách nào nói riêng về phần này.' : 'Chưa thấy từ này trong sách. Bạn thử tên khác hoặc hỏi AI.'}</p>`;
}

// ---------- Kiểm tra nhanh ----------

// Câu hỏi có sẵn của Study về đúng phần vừa hỏi, không gọi AI. Câu trả lời được ghi như khi làm trong Study.
async function startCheck(places) {
  const seq = round;
  const data = await loadIndex().catch(() => null);
  if (seq !== round) return;
  const skip = log.flatMap((entry) => (entry.type === 'check' ? entry.items.map((item) => `${item.id}:${item.qid}`) : []));
  const items = data ? questionsAbout(places, data, { count: CHECK_SIZE, seen: storage.get('qlv_study_seen') || {}, skip }) : [];
  if (!items.length) {
    toast(data ? 'Bạn đã làm hết câu hỏi có sẵn về phần này.' : 'Chưa tải được câu hỏi. Kiểm tra mạng và thử lại.');
    return;
  }
  const entry = { type: 'check', places, items, at: 0 };
  const el = addMessage('cat', '');
  record(entry);
  drawCheck(el, entry);
  reveal(el, el);
  $('.chat-question', el).focus({ preventScroll: true });
}

function drawCheck(el, entry) {
  const { items, at } = entry;
  entries.set(el, entry);
  el.setAttribute('aria-live', 'off');   // focus đã chuyển tới phần mới, không để trình đọc màn hình đọc lại cả câu
  const item = items[at];
  if (!item) {
    const wrong = items.filter((it) => it.choice !== it.quiz.answer);
    const last = (wrong[0] || items[0]);
    el.innerHTML = `<p class="chat-question" tabindex="-1"><b>Bạn đúng ${items.length - wrong.length}/${items.length} câu.</b> ${
      wrong.length ? 'Câu sai đã được ghi vào sổ câu sai và lịch ôn trong Study.' : 'Phần này bạn nắm chắc rồi.'}</p>
      <div class="chat-actions">
        <button type="button" class="btn btn-ghost btn-small" data-check>Làm câu khác</button>
        <button type="button" class="btn btn-ghost btn-small" data-open-lesson="${escapeHtml(last.id)}">Mở bài ${escapeHtml(last.title)}</button>
      </div>`;
    return;
  }
  const { quiz, order, choice, title } = item;
  const done = choice !== null;
  const right = choice === quiz.answer;
  const mark = (i) => (!done ? '' : i === quiz.answer ? ' class="is-right"' : i === choice ? ' class="is-wrong"' : '');
  el.innerHTML = `<p class="hint">Câu ${at + 1}/${items.length}, bài ${escapeHtml(title)}</p>
    <p class="chat-question" tabindex="-1"><b>${escapeHtml(quiz.question)}</b></p>
    <div class="study-quiz-options" role="group" aria-label="Các lựa chọn">${order.map((i) =>
      `<button type="button" data-pick="${i}"${mark(i)}${done ? ' disabled' : ''}>${escapeHtml(quiz.options[i])}</button>`).join('')}</div>
    ${done ? `<p class="chat-verdict" tabindex="-1">${escapeHtml(`${right ? 'Chính xác.' : `Chưa đúng. Đáp án: ${quiz.options[quiz.answer]}.`} ${quiz.explain}`)}</p>
      <div class="chat-actions">
        <button type="button" class="btn btn-primary btn-small" data-check-next>${at + 1 < items.length ? 'Câu tiếp theo' : 'Xem kết quả'}</button>
        ${right ? '' : '<button type="button" class="btn btn-ghost btn-small" data-check-why>Vì sao mình sai?</button>'}
      </div>` : ''}`;
}

function pickAnswer(el, choice) {
  const entry = entries.get(el);
  const item = entry.items[entry.at];
  item.choice = choice;
  save();
  drawCheck(el, entry);
  $('.chat-verdict', el).focus({ preventScroll: true });
  $('.chat-actions', el).scrollIntoView({ block: 'nearest' });
  study.recordChatAnswer(item.id, choice === item.quiz.answer, item.qid, $('.is-right', el));
}

function nextCheck(el) {
  const entry = entries.get(el);
  entry.at += 1;
  save();
  drawCheck(el, entry);
  $('.chat-question', el).focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest' });
}

function askWhy(el) {
  const { items, at } = entries.get(el);
  const { quiz, choice, title } = items[at];
  setMode('ask');
  say('Vì sao mình sai câu này?', {
    topic: title,
    text: `Câu hỏi: ${quiz.question}\nLựa chọn: ${quiz.options.join('; ')}\nĐáp án đúng: ${quiz.options[quiz.answer]}\nNgười học chọn: ${quiz.options[choice]}\nGiải thích: ${quiz.explain}`,
  });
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

const cellsOf = (line) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

// Khung chat hẹp nên điểm so sánh nằm thành một dòng riêng, các vế nằm cạnh nhau ngay dưới, giống bảng "Dễ nhầm" của Study. Các ô đã là HTML an toàn.
const versusHtml = (sides, rows) => `<table class="study-versus"><thead><tr>${sides.map((side) => `<th scope="col">${side}</th>`).join('')}</tr></thead>${rows.map(([label, ...cells]) =>
  `<tbody><tr><th colspan="${sides.length}" scope="rowgroup">${label}</th></tr><tr>${sides.map((_, i) => `<td>${cells[i] || ''}</td>`).join('')}</tr></tbody>`).join('')}</table>`;

// Bảng AI viết: "| Điểm so sánh | A | B |", có hoặc không có dòng "|---|---|---|".
function tableHtml(lines) {
  const [head = [], ...rows] = lines.map(cellsOf).filter((cells) => !cells.every((cell) => /^:?-*:?$/.test(cell))).map((cells) => cells.map(inline));
  return versusHtml(head.slice(1), rows);
}

// Chỉ hiểu đoạn văn, gạch đầu dòng, danh sách số, bảng và chữ đậm; mọi chữ của AI đều qua escapeHtml().
function richText(text) {
  const blocks = [];
  for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    const [, bullet, item] = line.match(/^([-*•]|\d+[.)])\s+(.+)$/) || [];
    if (/^\|.*\|./.test(line)) {
      if (blocks.at(-1)?.tag === 'table') blocks.at(-1).lines.push(line);
      else blocks.push({ tag: 'table', lines: [line] });
    } else if (!item) blocks.push({ tag: 'p', lines: [line.replace(/^#+\s*/, '')] });
    else {
      const tag = /\d/.test(bullet) ? 'ol' : 'ul';
      if (blocks.at(-1)?.tag === tag) blocks.at(-1).lines.push(item);
      else blocks.push({ tag, lines: [item], start: parseInt(bullet, 10) || 1 });
    }
  }
  return blocks.map(({ tag, lines, start }) => (tag === 'p' ? `<p>${inline(lines[0])}</p>` : tag === 'table' ? tableHtml(lines)
    : `<${tag}${start > 1 ? ` start="${start}"` : ''}>${lines.map((l) => `<li>${inline(l)}</li>`).join('')}</${tag}>`)).join('');
}

const pills = (label, list) => (list.length ? `<p class="hint">${label}</p><div class="study-pills">${list.join('')}</div>` : '');

// Câu trả lời, nguồn, rồi những việc làm tiếp được với phần vừa hỏi. remaining: chỉ có ở câu vừa trả lời, câu dựng lại từ bản lưu thì số lượt đã cũ.
function answerHtml({ question = '', reply, places = [], pair, figures }, remaining) {
  if (!reply.topic) return `<div class="chat-text">${richText(reply.text)}</div>`;   // lời đáp cho câu chào, câu cảm ơn
  const sources = reply.sources.length
    ? reply.sources.map((s, i) => sourceHtml(s, i + 1)).join('')
    : `<p class="chat-nosource">${reply.searchFailed ? 'Lúc này chưa tìm được trong sách, câu trên là kiến thức chung của AI.' : 'Không dẫn được trang sách nào. Nếu là kiến thức y khoa, hãy đối chiếu giáo trình.'}</p>`;
  const views = places.map((place, i) => `<button type="button" class="preset-pill" data-place="${i}">${escapeHtml(place.name)}</button>`);
  if (pair) views.unshift('<button type="button" class="preset-pill" data-pair>Đặt cạnh nhau</button>');
  return `${urgentHtml(question)}<div class="chat-text">${richText(reply.text)}</div>
    ${reply.prepared ? '<p class="hint">Câu trả lời soạn sẵn, đã đối chiếu với các trang sách bên dưới.</p>' : ''}
    <div class="chat-sources">${figuresHtml(figures)}${sources}${pair ? `<details class="chat-source"><summary>Bảng so sánh có sẵn trong Study</summary>${pairHtml(pair)}</details>` : ''}</div>
    ${pills('Xem trên mô hình 3D', views)}
    <div class="chat-actions">
      ${places.some((place) => place.lessonId) ? '<button type="button" class="btn btn-ghost btn-small" data-check>Kiểm tra mình</button>' : ''}
      ${reply.topic && reply.sources.length ? '<button type="button" class="btn btn-ghost btn-small" data-quiz>Tạo quiz</button>' : ''}
      <button type="button" class="btn btn-ghost btn-small" data-copy>Sao chép</button>
    </div>
    <div class="chat-next">${pills('Hỏi tiếp', (reply.next || []).map((text) => `<button type="button" class="preset-pill" data-ask="${escapeHtml(text)}">${escapeHtml(text)}</button>`))}</div>
    ${remaining === undefined ? '' : `<p class="hint">Hôm nay còn ${remaining} câu.</p>`}`;
}

// Chữ thường để dán vào ghi chú hoặc nhóm chat: bỏ dấu in đậm, mỗi dòng của bảng thành một dòng chữ, kèm tên sách và trang.
function plainAnswer({ question, reply }) {
  let sides = null;
  const lines = reply.text.replaceAll('**', '').split('\n').map((line) => {
    if (!/^\s*\|/.test(line)) { sides = null; return line; }
    const [label, ...cells] = cellsOf(line.trim());
    if (/^:?-+:?$/.test(label)) return null;
    if (!sides) { sides = cells; return null; }
    return `- ${label}: ${cells.map((cell, i) => `${sides[i]}: ${cell}`).join('; ')}`;
  }).filter((line) => line !== null);
  return [question, lines.join('\n').trim(), reply.sources.map((s, i) => `[${i + 1}] ${s.title}${pageText(s)}`).join('\n'), reply.prepared ? 'Mèo bác sĩ MedFai, câu trả lời soạn sẵn.' : 'Mèo bác sĩ MedFai trả lời bằng AI, hãy đối chiếu giáo trình.']
    .filter(Boolean).join('\n\n');
}

function addMessage(who, html) {
  $('.chat-start', panel)?.remove();
  panel.querySelectorAll('.chat-next').forEach((el) => el.remove());   // câu gợi ý chỉ đi với câu trả lời mới nhất
  $('[data-new]', panel).hidden = false;
  const el = document.createElement('div');
  el.className = `chat-msg is-${who}`;
  el.innerHTML = html;
  $('#chat-log').append(el);
  $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  return el;
}

// Câu trả lời dài hơn khung: cho thấy từ đầu câu hỏi, không nhảy thẳng xuống cuối.
function reveal(el, from = el.previousElementSibling || el) {
  const log = $('#chat-log');
  log.scrollTop += from.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
}

function loginNote(text, before = '') {
  const note = addMessage('cat', `${before}<p>${escapeHtml(text)}</p><div class="chat-actions"><button type="button" class="btn btn-primary btn-small" data-login>Đăng nhập</button></div>`);
  reveal(note, note);
}

function growInput() {
  const input = $('#chat-input');
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
}

// Khung chat che mất chỗ vừa mở ra (màn hẹp, hoặc khung đang nằm bên phải, nơi có mô hình 3D) thì đóng lại.
function openItem({ lessonId, ...want }) {
  const go = () => {
    if (lessonId) study.openFromChat(lessonId, want);
    else guessing.openPart(want.base);
  };
  if (narrow.matches || panel.classList.contains('is-right')) close(go);
  else go();
}

function onClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  const { say: text, ask: followUp, hint, openCard, openLesson, checkCard, place, pick, other, askAbout, cite, again, lookup: lookupText } = btn.dataset;
  const message = btn.closest('.chat-msg');
  if ('close' in btn.dataset) close();
  else if ('new' in btn.dataset) { reset(); $('#chat-input').focus({ preventScroll: true }); }
  else if ('login' in btn.dataset) close(() => openAccountMenu('Đăng nhập để hỏi mèo bác sĩ.'));
  else if (cite) {
    const source = [...message.querySelectorAll('.chat-source')].find((el) => el.textContent.startsWith(`[${cite}] `));
    if (!source) return;
    source.open = true;
    source.scrollIntoView({ block: 'nearest' });
    $('summary', source)?.focus({ preventScroll: true });
  } else if (openCard) {
    const { lessonId, base } = cards.get(openCard).item;
    openItem({ lessonId, base, model: Boolean(base) });
  }
  else if (openLesson) openItem({ lessonId: openLesson });
  else if (place) {
    const { lessonId, base } = entries.get(message).places[place];
    openItem({ lessonId, base, model: true });
  } else if ('pair' in btn.dataset) {
    const { pair } = entries.get(message);
    openItem({ lessonId: pair.lessons[0], pair: pair.id, model: true });
  } else if (checkCard) startCheck([cards.get(checkCard).item]);
  else if ('check' in btn.dataset) startCheck(entries.get(message).places);
  else if (pick) pickAnswer(message, Number(pick));
  else if ('checkNext' in btn.dataset) nextCheck(message);
  else if ('quiz' in btn.dataset) {
    const { topic } = entries.get(message).reply;
    close(() => openWithTopic(topic));   // form tạo quiz nằm ngay dưới khung chat
  } else if ('copy' in btn.dataset) copyText(plainAnswer(entries.get(message))).then((ok) => toast(ok ? 'Đã chép câu trả lời kèm nguồn.' : 'Trình duyệt không cho chép. Bạn bôi đen chữ để chép nhé.', ok ? 'success' : 'error'));
  else if (askAbout) {
    setMode('ask');
    $('#chat-input').value = `${askAbout}: `;
    growInput();
    $('#chat-input').focus({ preventScroll: true });
  } else if (waiting) return;
  else if (text) say(text);
  else if ('checkWhy' in btn.dataset) askWhy(message);
  else if (followUp) {
    setMode('ask');
    say(followUp);
  }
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
    const { context } = entries.get(message) || {};
    message.previousElementSibling.remove();
    message.remove();
    dropUnanswered();
    ask(again, context);
  } else if (lookupText) {
    setMode('lookup');
    lookUpText(lookupText);
  }
}
