// Quản lý tài khoản và đăng nhập dùng chung toàn ứng dụng (Google OAuth, Email OTP 6 số, Mật khẩu, Quên mật khẩu, Liên kết email).
import { $, api, escapeHtml, isPlayerMode, openStudy, setBusy, storage, toast, toastError } from './app.js';
import { flushProgress, forgetProgress, startProgressSync } from './progressSync.js';

const IN_APP_BROWSER_RE = /FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\/|MicroMessenger/i;

let currentAccount = null;
let providers = { google: false, emailOtp: false, password: true };
let activeAuthMode = 'password';
let guestView = 'main';   // 'main' | 'register' | 'forgot'
let otpEmail = '';
let otpCooldownTimer = 0;
let otpCooldownLeft = 0;
let forgotIdentifier = '';
let forgotCooldownTimer = 0;
let forgotCooldownLeft = 0;
let emailVerifyTarget = '';

// Mở app Mail lấy mã thì điện thoại hay tải lại trang, nên nhớ mã đang chờ tới khi mã hết hiệu lực.
const OTP_KEY = 'qlv_otp';   // { kind: 'login' | 'forgot', target, sentAt, cooldown }
const OTP_VALID_MS = 10 * 60 * 1000;

function rememberOtp(kind, target, cooldown) {
  storage.set(OTP_KEY, { kind, target, sentAt: Date.now(), cooldown });
}

function restoreOtp() {
  const saved = storage.get(OTP_KEY);
  if (!saved) return;
  const age = Date.now() - saved.sentAt;
  if (!saved.target || !(age >= 0 && age < OTP_VALID_MS)) {
    storage.remove(OTP_KEY);
    return;
  }
  const left = Math.max(0, Math.ceil(saved.cooldown - age / 1000));
  if (saved.kind === 'forgot') {
    if (forgotIdentifier) return;
    forgotIdentifier = saved.target;
    setGuestView('forgot', { focus: false });
    $('#forgot-identifier').value = saved.target;
    $('#forgot-confirm-box').hidden = false;
    startCooldown('forgot', left);
  } else {
    if (otpEmail) return;
    otpEmail = saved.target;
    setAuthMode('otp');
    $('#otp-email').value = saved.target;
    $('#otp-target-email').textContent = saved.target;
    $('#otp-request-form').hidden = true;
    $('#otp-verify-form').hidden = false;
    startCooldown('otp', left);
  }
  setStatus('Mã 6 số đã gửi vẫn còn hiệu lực, bạn nhập mã để tiếp tục.');
}

export function getAccount() {
  return currentAccount;
}

export function openAccountMenu(message = '') {
  toggleAccountMenu(true);
  if (message) {
    const status = $('#admin-status');
    if (status) status.textContent = message;
  }
}

export function requireAuth(message = 'Đăng nhập tài khoản MedFai để dùng tính năng này.') {
  if (currentAccount) return true;
  toast(message, 'error');
  openAccountMenu(message);
  return false;
}

function emitAuthChanged() {
  document.dispatchEvent(new CustomEvent('qlv:auth-changed', { detail: { account: currentAccount } }));
}

export function toggleAccountMenu(open = $('#account-menu')?.hidden) {
  const menu = $('#account-menu');
  const btn = $('#account-btn');
  if (!menu || !btn) return;
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) return;
  if (currentAccount) {
    $('#admin-logout')?.focus();
    return;
  }
  const focusTarget = guestView === 'register'
    ? $('#account-email')
    : guestView === 'forgot'
      ? $('#forgot-identifier')
      : activeAuthMode === 'otp'
        ? ($('#otp-verify-form')?.hidden ? $('#otp-email') : $('#otp-code'))
        : $('#admin-username');
  // Màn cảm ứng: focus vào ô nhập sẽ bật bàn phím và cuộn mất nút "Tiếp tục với Google" ở đầu khung.
  if (window.matchMedia('(pointer: coarse)').matches) menu.focus({ preventScroll: true });
  else focusTarget?.focus();
}

function setStatus(text = '') {
  const el = $('#admin-status');
  if (el) el.textContent = text;
}

function setGuestView(view, { focus = true } = {}) {
  guestView = view;
  $('#auth-main-panel').hidden = view !== 'main';
  $('#account-form').hidden = view !== 'register';
  $('#forgot-form').hidden = view !== 'forgot';
  setStatus('');
  if (!focus) return;
  if (view === 'register') $('#account-email')?.focus();
  else if (view === 'forgot') $('#forgot-identifier')?.focus();
  else if (activeAuthMode === 'otp') ($('#otp-verify-form')?.hidden ? $('#otp-email') : $('#otp-code'))?.focus();
  else $('#admin-username')?.focus();
}

function setAuthMode(mode) {
  activeAuthMode = mode === 'otp' ? 'otp' : 'password';
  document.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    const on = tab.dataset.authMode === activeAuthMode;
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', String(on));
  });
  $('#auth-otp-panel').hidden = activeAuthMode !== 'otp';
  $('#auth-password-panel').hidden = activeAuthMode !== 'password';
  setStatus('');
}

function startCooldown(kind, seconds) {
  const isForgot = kind === 'forgot';
  if (isForgot) {
    clearInterval(forgotCooldownTimer);
    forgotCooldownLeft = seconds;
  } else {
    clearInterval(otpCooldownTimer);
    otpCooldownLeft = seconds;
  }
  const update = () => {
    const left = isForgot ? forgotCooldownLeft : otpCooldownLeft;
    const btn = isForgot ? $('#forgot-resend-btn') : $('#otp-resend-btn');
    if (!btn) return;
    if (left <= 0) {
      clearInterval(isForgot ? forgotCooldownTimer : otpCooldownTimer);
      btn.disabled = false;
      btn.textContent = 'Gửi lại mã';
    } else {
      btn.disabled = true;
      btn.textContent = `Gửi lại sau ${left}s`;
    }
  };
  update();
  const id = setInterval(() => {
    if (isForgot) forgotCooldownLeft -= 1;
    else otpCooldownLeft -= 1;
    update();
  }, 1000);
  if (isForgot) forgotCooldownTimer = id;
  else otpCooldownTimer = id;
}

function renderProviders() {
  const googleBtn = $('#auth-google-btn');
  const webviewNote = $('#auth-webview-note');
  const otpHint = $('#otp-config-hint');
  const inApp = IN_APP_BROWSER_RE.test(navigator.userAgent || '');

  if (googleBtn) {
    googleBtn.dataset.ready = String(Boolean(providers.google));
    googleBtn.title = providers.google ? 'Đăng nhập nhanh bằng tài khoản Google / Gmail' : 'Cần cấu hình GOOGLE_CLIENT_ID trong backend/.env';
  }
  if (webviewNote) {
    webviewNote.hidden = !inApp;
  }
  if (otpHint) {
    otpHint.hidden = Boolean(providers.emailOtp);
  }
  // Nút liên kết Google trong khu vực tài khoản đã đăng nhập.
  const linkGoogleBtn = $('#auth-link-google');
  if (linkGoogleBtn) {
    const linked = Boolean(currentAccount?.providers?.includes('google'));
    linkGoogleBtn.hidden = linked;
  }
}

// Ảnh đại diện Google trên nút tài khoản lúc thanh trên cùng thu gọn; không có hoặc tải lỗi thì để biểu tượng hình người.
function showButtonAvatar(url) {
  const img = $('#account-btn-avatar');
  img.hidden = true;
  if (!url) {
    img.removeAttribute('src');
    return;
  }
  img.onload = () => { img.hidden = false; };
  img.onerror = () => { img.hidden = true; };
  img.src = url;
}

function renderAccount(account) {
  currentAccount = account || null;
  guestKnown = false;
  if (currentAccount) storage.remove(OTP_KEY);
  const btn = $('#account-btn');
  const guestBox = $('#auth-guest-view');
  const memberBox = $('#auth-member-view');

  if (currentAccount) {
    startProgressSync(currentAccount.id);
    if (guestBox) guestBox.hidden = true;
    if (memberBox) memberBox.hidden = false;

    const name = currentAccount.displayName || currentAccount.username;
    if (btn) {
      $('#account-btn-label').textContent = name;
      showButtonAvatar(currentAccount.avatarUrl);
      btn.classList.remove('btn-primary');
      btn.classList.add('btn-ghost');
    }

    const avatarEl = $('#auth-member-avatar');
    if (avatarEl) {
      if (currentAccount.avatarUrl) {
        avatarEl.innerHTML = `<img src="${escapeHtml(currentAccount.avatarUrl)}" alt="" referrerpolicy="no-referrer">`;
      } else {
        avatarEl.textContent = name.trim().charAt(0).toUpperCase() || 'M';
      }
    }
    const nameEl = $('#auth-member-name');
    if (nameEl) nameEl.textContent = name;
    const subEl = $('#auth-member-sub');
    if (subEl) {
      const emailPart = currentAccount.email
        ? `${currentAccount.email} (${currentAccount.emailVerified ? 'đã xác minh' : 'chưa xác minh'})`
        : `@${currentAccount.username} · chưa liên kết email`;
      subEl.textContent = emailPart;
    }

    const methodsEl = $('#auth-methods-list');
    if (methodsEl) {
      const chips = [];
      if (currentAccount.providers?.includes('google')) chips.push('<span class="chip ok">Google</span>');
      if (currentAccount.emailVerified) chips.push('<span class="chip ok">Email OTP</span>');
      if (currentAccount.hasPassword) chips.push('<span class="chip">Mật khẩu</span>');
      methodsEl.innerHTML = chips.join('') || '<span class="chip">Tài khoản MedFai</span>';
    }

    const emailInput = $('#settings-email');
    if (emailInput && !emailVerifyTarget) emailInput.value = currentAccount.email || '';

    const setPwBtn = $('#auth-toggle-password-form');
    if (setPwBtn) setPwBtn.textContent = currentAccount.hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu';
    const curPwWrap = $('#settings-current-password-wrap');
    if (curPwWrap) curPwWrap.hidden = !currentAccount.hasPassword;
    const curPwInput = $('#settings-current-password');
    if (curPwInput) curPwInput.required = Boolean(currentAccount.hasPassword);

    const openAppBtn = $('#auth-open-app');
    if (openAppBtn) openAppBtn.hidden = !isPlayerMode();

    renderProviders();
    setStatus('');
  } else {
    if (guestBox) guestBox.hidden = false;
    if (memberBox) memberBox.hidden = true;
    if (btn) {
      $('#account-btn-label').textContent = 'Đăng nhập';
      showButtonAvatar('');
      btn.classList.remove('btn-ghost');
      btn.classList.add('btn-primary');
    }
    $('#account-settings-form')?.reset();
    $('#account-password-form')?.reset();
    const pwForm = $('#account-password-form');
    if (pwForm) pwForm.hidden = true;
    const emailBox = $('#settings-email-code-box');
    if (emailBox) emailBox.hidden = true;
    emailVerifyTarget = '';
    setGuestView('main');
    renderProviders();
  }
  emitAuthChanged();
}

// Chỉ 401 mới là chưa đăng nhập. Mất mạng lúc mở trang thì chưa biết, nên hỏi lại khi có mạng thay vì hiện "Đăng nhập" mãi.
const RECHECK_MS = [3_000, 10_000, 30_000];
let recheckTimer = 0;
let recheckCount = 0;
let sessionUnknown = false;
let guestKnown = false;

// quiet: chỉ xem phiên còn không; còn thì không vẽ lại khung tài khoản (đang có lời báo lỗi trong đó).
export async function refreshSession({ quiet = false } = {}) {
  clearTimeout(recheckTimer);
  try {
    const { account } = await api('/api/admin/me', { admin: true });
    sessionUnknown = false;
    recheckCount = 0;
    if (!quiet || account.id !== currentAccount?.id) renderAccount(account);
  } catch (err) {
    if (err.status === 401) {
      sessionUnknown = false;
      const expired = Boolean(currentAccount);
      // Đã là khách thì giữ nguyên khung đang mở (có thể đang nhập mã), chỉ báo cho màn vừa mở biết.
      if (guestKnown) emitAuthChanged();
      else renderAccount(null);
      guestKnown = true;
      restoreOtp();
      if (expired) sayExpired();
      return;
    }
    sessionUnknown = true;
    if (!currentAccount && recheckCount === 0) renderAccount(null);
    recheckTimer = setTimeout(() => refreshSession(), RECHECK_MS[Math.min(recheckCount, RECHECK_MS.length - 1)]);
    recheckCount += 1;
  }
}

function recheckIfUnknown() {
  if (sessionUnknown && !document.hidden) refreshSession();
}

function sayExpired() {
  toast('Phiên đăng nhập đã hết hạn. Bạn đăng nhập lại để tiếp tục, bài đang soạn vẫn còn trên trang.', 'error', 9000,
    { label: 'Đăng nhập', onClick: () => openAccountMenu() });
}

// Hết 30 ngày hoặc đổi mật khẩu ở máy khác: máy chủ đã từ chối mà trang vẫn hiện tên tài khoản.
// Hỏi lại /me trước, vì có API trả 401 cho lý do khác (VD nhập sai mật khẩu hiện tại).
let checkingExpiry = false;
async function onUnauthorized() {
  if (!currentAccount || checkingExpiry) return;
  checkingExpiry = true;
  await refreshSession({ quiet: true });
  checkingExpiry = false;
}

async function loadProviders() {
  try {
    const data = await api('/api/auth/providers');
    if (data?.providers) providers = data.providers;
    // Mặc định chọn tab Mã Email nếu Resend đã được bật trên máy chủ.
    if (providers.emailOtp && !currentAccount && !forgotIdentifier && !otpEmail) setAuthMode('otp');
    renderProviders();
  } catch {
    renderProviders();
  }
}

function handleOAuthReturnNotice() {
  const url = new URL(location.href);
  const flag = url.searchParams.get('auth');
  const errMsg = url.searchParams.get('auth_error');
  if (!flag && !errMsg) return;
  url.searchParams.delete('auth');
  url.searchParams.delete('auth_error');
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  if (errMsg) {
    toast(errMsg, 'error', 6500);
    openAccountMenu(errMsg);
  } else if (flag === 'welcome') {
    toast('Đã đăng nhập bằng Google.', 'success');
  } else if (flag === 'linked') {
    toast('Đã liên kết tài khoản Google.', 'success');
  } else if (flag === 'ok') {
    toast('Đã đăng nhập bằng Google.', 'success');
  }
}

function startGoogleFlow(mode = 'login') {
  if (!providers.google) {
    const msg = 'Máy chủ chưa cấu hình đăng nhập Google (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong file .env).';
    setStatus(msg);
    toast(msg, 'error', 6000);
    return;
  }
  if (IN_APP_BROWSER_RE.test(navigator.userAgent || '')) {
    const msg = 'Trình duyệt trong Facebook/Zalo chặn đăng nhập Google. Hãy dùng tab Mã Email hoặc mở trang bằng Chrome/Safari.';
    setStatus(msg);
    toast(msg, 'error', 6500);
    return;
  }
  const returnTo = `${location.pathname}${location.search}${location.hash || '#study'}`;
  const target = `/api/auth/google?mode=${encodeURIComponent(mode)}&returnTo=${encodeURIComponent(returnTo)}`;
  location.assign(target);
}

async function onOtpRequest(e) {
  e.preventDefault();
  const email = $('#otp-email').value.trim();
  const btn = e.submitter || $('#otp-send-btn');
  setBusy(btn, true, 'Đang gửi mã...');
  try {
    const data = await api('/api/auth/email-otp/request', { method: 'POST', body: { email } });
    otpEmail = email.toLowerCase();
    $('#otp-target-email').textContent = otpEmail;
    $('#otp-request-form').hidden = true;
    $('#otp-verify-form').hidden = false;
    $('#otp-code').value = '';
    $('#otp-code').focus();
    startCooldown('otp', Number(data.cooldownSeconds) || 60);
    rememberOtp('login', otpEmail, otpCooldownLeft);
    setStatus('Đã gửi mã 6 số tới hộp thư của bạn (hiệu lực 10 phút).');
    toast('Đã gửi mã đăng nhập tới email của bạn.', 'success');
  } catch (err) {
    setStatus(err.message);
    toastError(err, () => onOtpRequest(e));
  } finally {
    setBusy(btn, false);
  }
}

async function onOtpResend() {
  if (!otpEmail) return;
  const btn = $('#otp-resend-btn');
  setBusy(btn, true, 'Đang gửi...');
  try {
    const data = await api('/api/auth/email-otp/request', { method: 'POST', body: { email: otpEmail } });
    startCooldown('otp', Number(data.cooldownSeconds) || 60);
    rememberOtp('login', otpEmail, otpCooldownLeft);
    toast('Đã gửi lại mã 6 số mới.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

async function onOtpVerify(e) {
  e.preventDefault();
  const code = $('#otp-code').value.trim();
  const btn = e.submitter;
  setBusy(btn, true, 'Đang xác nhận...');
  try {
    const { account, isNew } = await api('/api/auth/email-otp/verify', {
      method: 'POST',
      body: { email: otpEmail, code },
    });
    $('#otp-verify-form').reset();
    $('#otp-verify-form').hidden = true;
    $('#otp-request-form').hidden = false;
    otpEmail = '';
    renderAccount(account);
    toggleAccountMenu(false);
    toast(isNew ? 'Đã tạo tài khoản và đăng nhập.' : 'Đã đăng nhập.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

async function onPasswordLogin(e) {
  e.preventDefault();
  const identifier = $('#admin-username').value.trim();
  const password = $('#admin-password').value;
  const btn = e.submitter;
  setBusy(btn, true, 'Đang kiểm tra...');
  try {
    const { account } = await api('/api/admin/login', { method: 'POST', body: { identifier, password } });
    $('#admin-password').value = '';
    renderAccount(account);
    toggleAccountMenu(false);
    toast('Đã đăng nhập.', 'success');
  } catch (err) {
    setStatus(err.message);
    toastError(err, () => e.target.requestSubmit(btn));
  } finally {
    setBusy(btn, false);
  }
}

async function onRegister(e) {
  e.preventDefault();
  const email = $('#account-email').value.trim();
  const username = $('#account-username').value.trim();
  const displayName = $('#account-display-name').value.trim();
  const password = $('#account-password').value;
  if (!email && !username) {
    toast('Vui lòng nhập email hoặc tên đăng nhập.', 'error');
    return;
  }
  const btn = e.submitter;
  setBusy(btn, true, 'Đang tạo tài khoản...');
  try {
    const { account } = await api('/api/admin/register', {
      method: 'POST',
      body: {
        email: email || undefined,
        username: username || undefined,
        displayName,
        password,
      },
    });
    $('#account-form').reset();
    renderAccount(account);
    toggleAccountMenu(false);
    toast(`Đã tạo tài khoản ${account.displayName}.`, 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
}

async function onForgotRequest(e) {
  e.preventDefault();
  const identifier = $('#forgot-identifier').value.trim();
  const btn = $('#forgot-send-btn');
  setBusy(btn, true, 'Đang gửi mã...');
  try {
    const data = await api('/api/auth/password-reset/request', { method: 'POST', body: { identifier } });
    forgotIdentifier = identifier;
    $('#forgot-confirm-box').hidden = false;
    $('#forgot-code').value = '';
    $('#forgot-new-password').value = '';
    $('#forgot-code').focus();
    startCooldown('forgot', Number(data.cooldownSeconds) || 60);
    rememberOtp('forgot', identifier, forgotCooldownLeft);
    setStatus(data.message || 'Nếu tài khoản có email liên kết, mã 6 số đã được gửi tới hộp thư của bạn.');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
}

async function onForgotConfirm() {
  const code = $('#forgot-code').value.trim();
  const newPassword = $('#forgot-new-password').value;
  const btn = $('#forgot-confirm-btn');
  setBusy(btn, true, 'Đang cập nhật...');
  try {
    const { account } = await api('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { identifier: forgotIdentifier || $('#forgot-identifier').value.trim(), code, newPassword },
    });
    $('#forgot-form').reset();
    $('#forgot-confirm-box').hidden = true;
    forgotIdentifier = '';
    renderAccount(account);
    toggleAccountMenu(false);
    toast('Đã đặt lại mật khẩu và đăng nhập.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
}

async function onEmailSettingsRequest(e) {
  e.preventDefault();
  const email = $('#settings-email').value.trim();
  const btn = e.submitter;
  setBusy(btn, true, 'Đang gửi mã...');
  try {
    await api('/api/auth/email/request-verify', { method: 'POST', admin: true, body: { email } });
    emailVerifyTarget = email.toLowerCase();
    $('#settings-email-code-box').hidden = false;
    $('#settings-email-code').value = '';
    $('#settings-email-code').focus();
    setStatus(`Đã gửi mã 6 số tới ${emailVerifyTarget}.`);
    toast('Đã gửi mã xác minh tới email mới.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
}

async function onEmailSettingsConfirm() {
  const code = $('#settings-email-code').value.trim();
  const btn = $('#settings-email-confirm-btn');
  setBusy(btn, true, 'Đang xác minh...');
  try {
    const { account } = await api('/api/auth/email/confirm', {
      method: 'POST',
      admin: true,
      body: { email: emailVerifyTarget || $('#settings-email').value.trim(), code },
    });
    emailVerifyTarget = '';
    $('#settings-email-code-box').hidden = true;
    $('#settings-email-code').value = '';
    renderAccount(account);
    toast('Đã xác minh và lưu email tài khoản.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

async function onPasswordSettingsSubmit(e) {
  e.preventDefault();
  const currentPassword = $('#settings-current-password').value;
  const newPassword = $('#settings-new-password').value;
  const btn = e.submitter;
  setBusy(btn, true, 'Đang lưu...');
  try {
    const { account } = await api('/api/auth/password/set', {
      method: 'POST',
      admin: true,
      body: { currentPassword: currentPassword || undefined, newPassword },
    });
    $('#account-password-form').reset();
    $('#account-password-form').hidden = true;
    renderAccount(account);
    toast('Đã cập nhật mật khẩu tài khoản.', 'success');
  } catch (err) {
    setStatus(err.message);
    toast(err.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

async function onLogout() {
  const btn = $('#admin-logout');
  setBusy(btn, true, 'Đang đăng xuất...');
  try {
    await flushProgress();
    await api('/api/admin/logout', { method: 'POST', admin: true });
  } catch (err) {
    // Phiên vẫn còn trên máy chủ: báo "đã đăng xuất" thì người dùng chung máy mở lại trang là vào được tài khoản.
    if (err.status !== 401) {
      toast('Chưa đăng xuất được vì không kết nối được tới máy chủ. Bạn kiểm tra mạng rồi thử lại nhé.', 'error', 9000,
        { label: 'Thử lại', onClick: onLogout });
      return;
    }
  } finally {
    setBusy(btn, false);
  }
  forgetProgress();
  storage.remove('qlv_guess_now');
  storage.remove('qlv_chat');   // khung chat có thể chưa từng được mở nên không tự xoá được
  renderAccount(null);
  toggleAccountMenu(false);
  toast('Đã đăng xuất. Tiến độ học được cất theo tài khoản, đăng nhập lại là có.', 'success', 6000);
}

function wirePasswordToggles() {
  $('#account-menu')?.addEventListener('click', (e) => {
    const toggle = e.target.closest('.pw-toggle');
    if (!toggle) return;
    const input = toggle.closest('.pw-field')?.querySelector('input');
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    toggle.textContent = showing ? 'Hiện' : 'Ẩn';
    toggle.setAttribute('aria-label', showing ? 'Hiện mật khẩu' : 'Ẩn mật khẩu');
    toggle.setAttribute('aria-pressed', String(!showing));
    input.focus();
  });
}

export function init() {
  $('#account-btn')?.addEventListener('click', () => toggleAccountMenu());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#account-menu')?.hidden) {
      toggleAccountMenu(false);
      $('#account-btn')?.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!$('#account-menu')?.hidden && !e.target.closest('#account-area')) toggleAccountMenu(false);
  });

  wirePasswordToggles();

  $('#auth-google-btn')?.addEventListener('click', () => startGoogleFlow('login'));
  $('#auth-link-google')?.addEventListener('click', () => startGoogleFlow('link'));

  document.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
  });

  $('#otp-request-form')?.addEventListener('submit', onOtpRequest);
  $('#otp-verify-form')?.addEventListener('submit', onOtpVerify);
  $('#otp-resend-btn')?.addEventListener('click', onOtpResend);
  $('#otp-change-email')?.addEventListener('click', () => {
    storage.remove(OTP_KEY);
    otpEmail = '';
    $('#otp-verify-form').hidden = true;
    $('#otp-request-form').hidden = false;
    $('#otp-email')?.focus();
  });

  $('#admin-form')?.addEventListener('submit', onPasswordLogin);
  $('#show-account-form')?.addEventListener('click', () => setGuestView('register'));
  $('#cancel-account-form')?.addEventListener('click', () => setGuestView('main'));
  $('#account-form')?.addEventListener('submit', onRegister);

  $('#show-forgot-form')?.addEventListener('click', () => {
    $('#forgot-confirm-box').hidden = true;
    setGuestView('forgot');
  });
  $('#cancel-forgot-form')?.addEventListener('click', () => {
    storage.remove(OTP_KEY);
    forgotIdentifier = '';
    $('#forgot-confirm-box').hidden = true;
    setGuestView('main');
  });
  $('#forgot-form')?.addEventListener('submit', onForgotRequest);
  $('#forgot-confirm-btn')?.addEventListener('click', onForgotConfirm);
  $('#forgot-resend-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    $('#forgot-form').requestSubmit($('#forgot-send-btn'));
  });

  $('#account-settings-form')?.addEventListener('submit', onEmailSettingsRequest);
  $('#settings-email-confirm-btn')?.addEventListener('click', onEmailSettingsConfirm);
  $('#auth-toggle-password-form')?.addEventListener('click', () => {
    const form = $('#account-password-form');
    if (!form) return;
    form.hidden = !form.hidden;
    if (!form.hidden) (currentAccount?.hasPassword ? $('#settings-current-password') : $('#settings-new-password'))?.focus();
  });
  $('#cancel-password-form')?.addEventListener('click', () => {
    const form = $('#account-password-form');
    if (form) {
      form.reset();
      form.hidden = true;
    }
  });
  $('#account-password-form')?.addEventListener('submit', onPasswordSettingsSubmit);
  $('#admin-logout')?.addEventListener('click', onLogout);

  $('#auth-open-app')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Đang mở...');
    try {
      await openStudy();
      toggleAccountMenu(false);
    } catch {
      toast('Chưa mở được ứng dụng. Kiểm tra mạng rồi tải lại trang.', 'error');
      return;
    } finally {
      setBusy(btn, false);
    }
  });

  document.addEventListener('qlv:unauthorized', onUnauthorized);
  window.addEventListener('online', recheckIfUnknown);
  document.addEventListener('visibilitychange', recheckIfUnknown);

  handleOAuthReturnNotice();
  loadProviders();
  refreshSession();
}
