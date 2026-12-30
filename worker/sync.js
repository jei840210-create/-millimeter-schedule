import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAXwdUB3JEMRZuO1l3xuN2xJN_Nvic48JY",
  authDomain: "millimeter-schedule.firebaseapp.com",
  databaseURL: "https://millimeter-schedule-default-rtdb.firebaseio.com",
  projectId: "millimeter-schedule",
  storageBucket: "millimeter-schedule.firebasestorage.app",
  messagingSenderId: "726567738858",
  appId: "1:726567738858:web:cc73703e5fa1f877eb6693"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const INVITE_KEY = 'mm_worker_pending_invite';
// worker_claim: (시공팀이 보낸 비용 청구) · bill_claim_paid: (사장님 지급 상태) · wjob: (작업자 공정 상태)를
// 메인 앱과 함께 동기화한다. 메인 auth.js · backup.js의 키 목록과 항상 같게 유지한다.
const isSyncKey = k => k === 'custom_site_ids' || k === 'gantt_memos' || k === 'staff_roster' ||
  /^(site|canceled|sitemeta|deletedsteps|step|customsteps|note|specialnote|bill_claim_paid|worker_claim|staff_profile|wjob):/.test(k) ||
  /^(worker_|claim)/.test(k);

const origSetItem = localStorage.setItem.bind(localStorage);
const origRemoveItem = localStorage.removeItem.bind(localStorage);
const pendingDeletes = new Set();
let lastSyncErrorAt = 0;

let pendingInvite = null;
let activeOwnerId = null;
let unsubWorkspace = null;
let applyingRemote = false;
let pushTimer = null;

// 로그인/연결 상태
const authState = { user: null, name: '', role: '', ownerId: null, connected: false, trades: [], profile: null };

function toast(msg) {
  try { if (typeof window.MM_WORKER_TOAST === 'function') window.MM_WORKER_TOAST(msg); } catch (_) {}
}

function readKv() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSyncKey(k)) out[k] = localStorage.getItem(k);
  }
  return out;
}

function syncErrorText(err) {
  const code = (err && err.code) || '';
  if (code === 'permission-denied') return '권한 문제로 저장하지 못했어요. 로그인 상태를 확인해 주세요.';
  if (code === 'resource-exhausted') return '저장 용량이 가득 차 저장하지 못했어요.';
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'failed-precondition') return '인터넷 연결이 끊겨 저장을 기다리는 중이에요. 연결되면 자동 저장돼요.';
  return '저장에 실패했어요. 인터넷 연결을 확인해 주세요.';
}
function notifySyncError(err) {
  const now = Date.now();
  if (now - lastSyncErrorAt < 12000) return;
  lastSyncErrorAt = now;
  toast(syncErrorText(err));
}
// 삭제한 키는 kv에 null(tombstone)로 남겨 merge:true에서도 옛 값이 되살아나지 않게 한다.
async function flushPush() {
  if (!activeOwnerId || applyingRemote) return true;
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  const kv = readKv();
  const deleted = Array.from(pendingDeletes).filter(k => localStorage.getItem(k) === null);
  deleted.forEach(k => { kv[k] = null; });
  try {
    await setDoc(doc(db, 'workspaces', activeOwnerId, 'data', 'main'), {
      kv,
      updatedAt: serverTimestamp()
    }, { merge: true });
    deleted.forEach(k => pendingDeletes.delete(k));
    return true;
  } catch (err) {
    notifySyncError(err);
    throw err;
  }
}
window.MM_FLUSH_SYNC = async () => {
  try { return await flushPush(); } catch (_) { return false; }
};
// 로그아웃 직전에 남은 저장을 잠깐 기다린다(최대 2.5초).
// 오프라인이라 저장이 끝나지 않아도 로그아웃이 멈추지 않게 짧게 끊는다.
const LOGOUT_FLUSH_TIMEOUT_MS = 2500;
async function flushBeforeLogout() {
  try {
    await Promise.race([
      Promise.resolve().then(() => flushPush()).catch(() => false),
      new Promise(resolve => setTimeout(() => resolve(false), LOGOUT_FLUSH_TIMEOUT_MS))
    ]);
  } catch (_) {}
}
function schedulePush() {
  if (!activeOwnerId || applyingRemote) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    try { await flushPush(); } catch (_) {}
  }, 500);
}
localStorage.setItem = function(k, v) {
  origSetItem(k, v);
  if (isSyncKey(k)) { pendingDeletes.delete(k); schedulePush(); }
};
localStorage.removeItem = function(k) {
  origRemoveItem(k);
  if (isSyncKey(k)) { pendingDeletes.add(k); schedulePush(); }
};

function startSync(ownerId) {
  if (unsubWorkspace) { try { unsubWorkspace(); } catch (_) {} unsubWorkspace = null; }
  pendingDeletes.clear();
  activeOwnerId = ownerId || null;
  if (!ownerId) return;
  unsubWorkspace = onSnapshot(doc(db, 'workspaces', ownerId, 'data', 'main'), (snap) => {
    if (!snap.exists()) return;
    const remote = (snap.data() && snap.data().kv) || {};
    let changed = false;
    applyingRemote = true;
    try {
      Object.entries(remote).forEach(([k, v]) => {
        if (!isSyncKey(k)) return;
        if (v === null) {
          // 사장님 앱 등 다른 기기에서 삭제된 키: 로컬에서도 제거해 부활을 막는다.
          if (localStorage.getItem(k) !== null) { origRemoveItem(k); changed = true; }
          pendingDeletes.delete(k);
          return;
        }
        if (typeof v !== 'string') return;
        // 아직 서버에 올리지 못한 이 기기의 삭제는 되살리지 않는다.
        if (pendingDeletes.has(k)) return;
        if (localStorage.getItem(k) !== v) {
          origSetItem(k, v);
          changed = true;
        }
      });
    } finally {
      applyingRemote = false;
    }
    if (changed) {
      window.dispatchEvent(new Event('storage'));
    }
  }, () => {});
}

// ── 메인 앱 공정 목록(기본 공정 − 삭제한 기본 공정 + 추가 공정) ──
// 메인 앱 admin.js의 BUILTIN_TRADES와 같은 이름·색상 목록
const BUILTIN_TRADES = [
  { name: '철거', color: '#8B5E3C' },
  { name: '전기', color: '#2563EB' },
  { name: '목공', color: '#D97706' },
  { name: '금속', color: '#475569' },
  { name: '타일', color: '#0891B2' },
  { name: '도장', color: '#7C3AED' },
  { name: '전기조명', color: '#0284C7' },
  { name: '가구', color: '#059669' },
  { name: '마감', color: '#DB2777' },
  { name: 'AS', color: '#DC2626' },
  { name: '방수', color: '#0D9488' },
  { name: '청소', color: '#65A30D' },
  { name: '에어컨', color: '#4F46E5' }
];

function readJsonSafe(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (_) { return fallback; }
}

// 회원가입·개인정보 수정의 '내 시공 공정' 칩 목록 (실시간 settings/trades 반영)
function getTradeOptionList() {
  const deletedRaw = Array.isArray(window.MM_DELETED_TRADES) ? window.MM_DELETED_TRADES : readJsonSafe('deleted_trades', []);
  const deleted = new Set(Array.isArray(deletedRaw) ? deletedRaw.filter(n => typeof n === 'string' && n) : []);
  const customRaw = Array.isArray(window.MM_CUSTOM_TRADES) ? window.MM_CUSTOM_TRADES : readJsonSafe('custom_trades', []);
  const seen = new Set();
  const out = [];
  BUILTIN_TRADES.forEach((t) => {
    if (deleted.has(t.name) || seen.has(t.name)) return;
    seen.add(t.name);
    out.push({ name: t.name, color: t.color });
  });
  (Array.isArray(customRaw) ? customRaw : []).forEach((t) => {
    if (!t || typeof t.name !== 'string' || !t.name) return;
    if (seen.has(t.name)) return;
    seen.add(t.name);
    out.push({ name: t.name, color: t.color || '#64748B' });
  });
  return out;
}

// ── 공정(settings/trades) 실시간 구독: 추가 공정(items)·삭제한 기본 공정(deletedBuiltins) ──
let lastTradesSig = '';
function applyTrades(items, deleted) {
  const sig = JSON.stringify([items, deleted]);
  if (sig === lastTradesSig) return;
  lastTradesSig = sig;
  window.MM_CUSTOM_TRADES = items;
  window.MM_DELETED_TRADES = deleted;
  try { origSetItem('deleted_trades', JSON.stringify(deleted)); } catch (_) {}
  try { origSetItem('custom_trades', JSON.stringify(items)); } catch (_) {}
  window.dispatchEvent(new Event('storage'));
  refreshTradeChips();
}
try {
  const cachedDeleted = JSON.parse(localStorage.getItem('deleted_trades') || '[]');
  if (Array.isArray(cachedDeleted)) window.MM_DELETED_TRADES = cachedDeleted.filter(n => typeof n === 'string' && n);
  const cachedCustom = JSON.parse(localStorage.getItem('custom_trades') || '[]');
  if (Array.isArray(cachedCustom)) window.MM_CUSTOM_TRADES = cachedCustom.filter(t => t && typeof t.name === 'string' && t.name);
} catch (_) {}
onSnapshot(doc(db, 'settings', 'trades'), (snap) => {
  let items = [];
  let deleted = [];
  if (snap.exists()) {
    const data = snap.data() || {};
    items = Array.isArray(data.items) ? data.items.filter(t => t && typeof t.name === 'string' && t.name) : [];
    deleted = Array.isArray(data.deletedBuiltins) ? data.deletedBuiltins.filter(n => typeof n === 'string' && n) : [];
  }
  applyTrades(items, deleted);
}, () => {});

// ── 내 시공 공정을 작업자 앱의 '내 공정'에 연결 ──
// 상단 부제(workerBrandSub): 로그인한 공정 이름을 '내 공정 : 도장' 형식으로 표시
const brandSubEl = document.getElementById('workerBrandSub');
function updateWorkerBrandSub() {
  if (!brandSubEl) return;
  const arr = window.MM_WORKER_TRADES;
  const list = Array.isArray(arr) ? arr.filter(n => typeof n === 'string' && n) : [];
  brandSubEl.textContent = list.length ? ('내 공정 : ' + list.join(', ')) : '내 공정 : 미설정';
}
// app.js(청구 저장)가 현재 로그인한 시공팀의 이름·입금 계좌·uid를 읽을 수 있게 공개한다.
function publishWorkerProfile() {
  const u = authState.user;
  const p = authState.profile || {};
  if (!u) { window.MM_WORKER_PROFILE = null; return; }
  const name = authState.name || p.name || '';
  window.MM_WORKER_PROFILE = {
    uid: u.uid,
    workerUid: u.uid,
    name: name,
    workerName: name,
    email: u.email || p.email || '',
    company: p.company || '',
    bankAccount: p.bankAccount || '',
    role: authState.role || 'worker',
    trades: Array.isArray(authState.trades) ? authState.trades.slice() : []
  };
}
function applyWorkerTrades() {
  const list = Array.isArray(authState.trades) ? authState.trades.filter(n => typeof n === 'string' && n) : [];
  window.MM_WORKER_TRADES = (authState.user && list.length) ? list.slice() : null;
  window.MM_WORKER_CONNECTED = !!(authState.user && authState.connected);
  publishWorkerProfile();
  updateWorkerBrandSub();
  try { window.dispatchEvent(new Event('storage')); } catch (_) {}
}
updateWorkerBrandSub();

// ── 상단바 로그인 버튼 + 로그인·회원가입 창 ──
const loginBtn = document.getElementById('workerLoginBtn');
const loginLabel = document.getElementById('workerLoginLabel');
const loginSheet = document.getElementById('workerLoginSheet');
const loginTitle = document.getElementById('workerLoginTitle');
const tabLogin = document.getElementById('workerTabLogin');
const tabSignup = document.getElementById('workerTabSignup');
const loginPane = document.getElementById('workerLoginPane');
const signupPane = document.getElementById('workerSignupPane');
const loginEmail = document.getElementById('workerLoginEmail');
const loginPw = document.getElementById('workerLoginPw');
const loginMsg = document.getElementById('workerLoginMsg');
const loginSubmitBtn = document.getElementById('workerLoginSubmitBtn');
const loginCloseBtn = document.getElementById('workerLoginCloseBtn');

const signupEmail = document.getElementById('workerSignupEmail');
const signupPw = document.getElementById('workerSignupPw');
const signupTradesEl = document.getElementById('workerSignupTrades');
const signupTradesHint = document.getElementById('workerSignupTradesHint');
const signupName = document.getElementById('workerSignupName');
const signupPhone = document.getElementById('workerSignupPhone');
const signupTaxSame = document.getElementById('workerSignupTaxSame');
const signupTaxEmail = document.getElementById('workerSignupTaxEmail');
const signupCompany = document.getElementById('workerSignupCompany');
const signupAddress = document.getElementById('workerSignupAddress');
const signupAddressBtn = document.getElementById('workerSignupAddressBtn');
const signupAddressDetail = document.getElementById('workerSignupAddressDetail');
const signupBank = document.getElementById('workerSignupBank');
const signupMsg = document.getElementById('workerSignupMsg');
const signupSubmitBtn = document.getElementById('workerSignupSubmitBtn');
const signupCloseBtn = document.getElementById('workerSignupCloseBtn');

const signupSelectedTrades = new Set();
const profileSelectedTrades = new Set();
let loginBusy = false;
let signupBusy = false;
let profileBusy = false;
let justSignedUp = false;
let signupReadyPromise = null;
let resolveSignupReady = null;
let initialProfileJson = '';
window.__mmWorkerChipsReady = false;

function setLoginMsg(text, kind) {
  if (!loginMsg) return;
  loginMsg.textContent = text || '';
  loginMsg.className = 'login-msg' + (kind ? ' ' + kind : '');
}
function setSignupMsg(text, kind) {
  if (!signupMsg) return;
  signupMsg.textContent = text || '';
  signupMsg.className = 'login-msg' + (kind ? ' ' + kind : '');
}
function setProfileMsg(text, kind) {
  const el = document.getElementById('workerProfileMsg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'login-msg' + (kind ? ' ' + kind : '');
}
function focusEl(el) {
  if (!el) return;
  try { el.focus(); } catch (_) {}
}
function fieldValue(el) {
  return (el && el.value !== undefined && el.value !== null) ? String(el.value).trim() : '';
}
function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
}
function combineAddress(baseEl, detailEl) {
  const base = fieldValue(baseEl);
  const detail = fieldValue(detailEl);
  if (detail) return base ? base + ' ' + detail : detail;
  return base;
}

// ── 공정 선택 칩 그리기 ──
function renderTradeChips(container, selected) {
  if (!container) return;
  container.innerHTML = '';
  const list = getTradeOptionList();
  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'field-hint';
    empty.textContent = '설정된 공정이 없어요.';
    container.appendChild(empty);
    return;
  }
  list.forEach((t) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'trade-chip-toggle' + (selected.has(t.name) ? ' selected' : '');
    btn.style.setProperty('--tc', t.color || '#64748B');
    btn.setAttribute('aria-pressed', selected.has(t.name) ? 'true' : 'false');
    const dot = document.createElement('span');
    dot.className = 'dot';
    const label = document.createElement('span');
    label.textContent = t.name;
    btn.appendChild(dot);
    btn.appendChild(label);
    btn.addEventListener('click', () => {
      if (selected.has(t.name)) selected.delete(t.name);
      else selected.add(t.name);
      const on = selected.has(t.name);
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (container === signupTradesEl) setSignupMsg('', '');
    });
    container.appendChild(btn);
  });
}
function selectedFromAvailable(selected) {
  return getTradeOptionList().map(t => t.name).filter(n => selected.has(n));
}
function refreshTradeChips() {
  if (!window.__mmWorkerChipsReady) return;
  renderTradeChips(signupTradesEl, signupSelectedTrades);
  renderTradeChips(document.getElementById('profTrades'), profileSelectedTrades);
}
window.MM_REFRESH_TRADE_CHIPS = refreshTradeChips;

// ── 로그인 / 회원가입 탭 ──
function setWorkerTab(tab) {
  const isSignup = tab === 'signup';
  if (tabLogin) {
    tabLogin.classList.toggle('active', !isSignup);
    tabLogin.setAttribute('aria-selected', !isSignup ? 'true' : 'false');
  }
  if (tabSignup) {
    tabSignup.classList.toggle('active', isSignup);
    tabSignup.setAttribute('aria-selected', isSignup ? 'true' : 'false');
  }
  if (loginPane) loginPane.style.display = isSignup ? 'none' : '';
  if (signupPane) signupPane.style.display = isSignup ? '' : 'none';
  if (loginTitle) loginTitle.textContent = isSignup ? '회원가입' : '로그인';
  setLoginMsg('', '');
  setSignupMsg('', '');
  if (isSignup) renderTradeChips(signupTradesEl, signupSelectedTrades);
}

function openLoginSheet(reason, kind, tab) {
  if (!loginSheet) return;
  const wantSignup = tab === 'signup';
  setWorkerTab(wantSignup ? 'signup' : 'login');
  if (wantSignup) setSignupMsg(reason || '', kind || '');
  else setLoginMsg(reason || '', kind || '');
  loginSheet.classList.add('open');
  if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
  renderTradeChips(signupTradesEl, signupSelectedTrades);
  const focusTarget = wantSignup ? signupEmail : loginEmail;
  if (focusTarget && !focusTarget.value) focusEl(focusTarget);
}
function closeLoginSheet() {
  if (!loginSheet) return;
  loginSheet.classList.remove('open');
  if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
  setLoginMsg('', '');
  setSignupMsg('', '');
  if (loginPw) loginPw.value = '';
  if (signupPw) signupPw.value = '';
}
if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('workerLoginSheet', closeLoginSheet);

function updateLoginButton() {
  if (!loginBtn || !loginLabel) return;
  if (authState.user && authState.connected) {
    const name = authState.name || '';
    const text = name ? `${name} · 연결됨` : '연결됨';
    loginLabel.textContent = text;
    loginBtn.classList.add('is-on');
    loginBtn.setAttribute('title', '사장님 일정표와 실시간 연결됨 · 설정 열기');
    loginBtn.setAttribute('aria-label', text + ' (설정 열기)');
  } else if (authState.user) {
    const name = authState.name || '';
    const text = name ? `${name} · 연결 대기` : '연결 대기';
    loginLabel.textContent = text;
    loginBtn.classList.remove('is-on');
    loginBtn.setAttribute('title', '로그인됨 · 사장님 일정표 연결 정보가 없어요');
    loginBtn.setAttribute('aria-label', text);
  } else {
    loginLabel.textContent = '로그인';
    loginBtn.classList.remove('is-on');
    loginBtn.setAttribute('title', '이메일로 로그인');
    loginBtn.setAttribute('aria-label', '로그인');
  }
  refreshSettingsProfileState();
}
updateLoginButton();

function loginErrorText(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return '이메일 또는 비밀번호가 맞지 않아요.';
  }
  if (code === 'auth/invalid-email') return '이메일 형식이 맞지 않아요.';
  if (code === 'auth/email-already-in-use') return '이미 가입된 이메일이에요. 비밀번호를 확인해 주세요.';
  if (code === 'auth/weak-password') return '비밀번호는 6자 이상이어야 해요.';
  if (code === 'auth/too-many-requests') return '시도 횟수가 많아요. 잠시 뒤 다시 해 보세요.';
  if (code === 'auth/network-request-failed') return '인터넷 연결을 확인해 주세요.';
  return '로그인에 실패했어요' + (code ? ' (' + code + ')' : '.');
}
function signupErrorText(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/email-already-in-use') return '이미 가입된 이메일이에요. 로그인 탭에서 로그인해 주세요.';
  if (code === 'auth/weak-password') return '비밀번호는 6자 이상이어야 해요.';
  if (code === 'auth/invalid-email') return '로그인 이메일 형식이 맞지 않아요.';
  if (code === 'auth/too-many-requests') return '시도 횟수가 많아요. 잠시 뒤 다시 해 보세요.';
  if (code === 'auth/network-request-failed') return '인터넷 연결을 확인해 주세요.';
  if (code === 'auth/operation-not-allowed') return '이메일/비밀번호 가입이 꺼져 있어요.';
  return '회원가입에 실패했어요' + (code ? ' (' + code + ')' : '.');
}

async function submitLogin() {
  if (loginBusy) return;
  const email = (loginEmail && loginEmail.value ? loginEmail.value : '').trim();
  const pw = (loginPw && loginPw.value) ? loginPw.value : '';
  if (!email) { setLoginMsg('이메일을 입력해 주세요.', 'err'); if (loginEmail) loginEmail.focus(); return; }
  if (!pw) { setLoginMsg('비밀번호를 입력해 주세요.', 'err'); if (loginPw) loginPw.focus(); return; }
  if (pw.length < 6) { setLoginMsg('비밀번호는 6자 이상이어야 해요.', 'err'); if (loginPw) loginPw.focus(); return; }
  loginBusy = true;
  if (loginSubmitBtn) { loginSubmitBtn.disabled = true; loginSubmitBtn.textContent = '로그인 중…'; }
  setLoginMsg('로그인하는 중이에요…', '');
  try {
    await signInWithEmailAndPassword(auth, email, pw);
    // onAuthStateChanged에서 연결·버튼 표시·창 닫기를 처리한다
  } catch (err) {
    const code = err && err.code;
    // 초대 링크로 처음 온 경우에만 계정을 새로 만든다. 이미 있는 계정의 비밀번호 오류
    // (auth/wrong-password · auth/invalid-credential)에는 절대 자동 가입하지 않는다.
    const canCreateForInvite = pendingInvite && code === 'auth/user-not-found';
    if (canCreateForInvite) {
      try {
        const name = email.split('@')[0];
        const cred = await createUserWithEmailAndPassword(auth, email, pw);
        try { await updateProfile(cred.user, { displayName: name }); } catch (_) {}
        try {
          await setDoc(doc(db, 'users', cred.user.uid), {
            name,
            role: 'worker',
            ownerId: pendingInvite.ownerId,
            inviteCode: pendingInvite.code,
            email,
            createdAt: serverTimestamp()
          });
        } catch (_) {}
        sessionStorage.removeItem(INVITE_KEY);
        pendingInvite = null;
      } catch (e2) {
        setLoginMsg(loginErrorText(e2), 'err');
      }
    } else if (pendingInvite && (code === 'auth/wrong-password' || code === 'auth/invalid-credential')) {
      setLoginMsg('이메일 또는 비밀번호가 맞지 않아요. 처음이면 [회원가입] 탭에서 가입해 주세요.', 'err');
    } else {
      setLoginMsg(loginErrorText(err), 'err');
    }
  } finally {
    loginBusy = false;
    if (loginSubmitBtn) { loginSubmitBtn.disabled = false; loginSubmitBtn.textContent = '로그인'; }
  }
}

// ── 회원가입 ──
function applyTaxSame() {
  if (!signupTaxEmail) return;
  const on = !!(signupTaxSame && signupTaxSame.checked);
  signupTaxEmail.readOnly = on;
  signupTaxEmail.classList.toggle('is-locked', on);
  if (on) signupTaxEmail.value = signupEmail ? String(signupEmail.value || '').trim() : '';
}
if (signupTaxSame) signupTaxSame.addEventListener('change', () => { applyTaxSame(); setSignupMsg('', ''); });
if (signupEmail) signupEmail.addEventListener('input', () => {
  if (signupTaxSame && signupTaxSame.checked) applyTaxSame();
});

function resetSignupForm() {
  [signupEmail, signupPw, signupName, signupPhone, signupTaxEmail, signupCompany, signupAddress, signupAddressDetail, signupBank].forEach((el) => {
    if (el) el.value = '';
  });
  if (signupTaxSame) signupTaxSame.checked = false;
  if (signupTaxEmail) { signupTaxEmail.readOnly = false; signupTaxEmail.classList.remove('is-locked'); }
  signupSelectedTrades.clear();
  renderTradeChips(signupTradesEl, signupSelectedTrades);
}

async function submitSignup() {
  if (signupBusy) return;
  const email = fieldValue(signupEmail);
  const pw = (signupPw && signupPw.value) ? String(signupPw.value) : '';
  const trades = selectedFromAvailable(signupSelectedTrades);
  const name = fieldValue(signupName);
  const phone = fieldValue(signupPhone);
  const taxSame = !!(signupTaxSame && signupTaxSame.checked);
  const taxEmail = taxSame ? email : fieldValue(signupTaxEmail);
  const company = fieldValue(signupCompany);
  const address = combineAddress(signupAddress, signupAddressDetail);
  const bankAccount = fieldValue(signupBank);

  if (!email) { setSignupMsg('로그인 이메일을 입력해 주세요.', 'err'); focusEl(signupEmail); return; }
  if (!isEmail(email)) { setSignupMsg('로그인 이메일 형식이 맞지 않아요.', 'err'); focusEl(signupEmail); return; }
  if (!pw) { setSignupMsg('비밀번호를 입력해 주세요.', 'err'); focusEl(signupPw); return; }
  if (pw.length < 6) { setSignupMsg('비밀번호는 6자 이상이어야 해요.', 'err'); focusEl(signupPw); return; }
  const tradeOptions = getTradeOptionList();
  if (tradeOptions.length > 0 && trades.length === 0) {
    setSignupMsg('내 시공 공정을 하나 이상 선택해 주세요.', 'err');
    return;
  }
  if (!name) { setSignupMsg('이름을 입력해 주세요.', 'err'); focusEl(signupName); return; }
  if (!phone) { setSignupMsg('전화번호를 입력해 주세요.', 'err'); focusEl(signupPhone); return; }
  if (!taxEmail) { setSignupMsg('세금계산서 메일주소를 입력해 주세요.', 'err'); focusEl(signupTaxEmail); return; }
  if (!isEmail(taxEmail)) { setSignupMsg('세금계산서 메일주소 형식이 맞지 않아요.', 'err'); focusEl(signupTaxEmail); return; }

  signupBusy = true;
  if (signupSubmitBtn) { signupSubmitBtn.disabled = true; signupSubmitBtn.textContent = '가입 중…'; }
  setSignupMsg('회원가입 중이에요…', '');
  // onAuthStateChanged가 users/{uid} 저장이 끝난 뒤에 상태를 읽도록 대기 연결
  signupReadyPromise = new Promise((resolve) => { resolveSignupReady = resolve; });
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    const profileData = {
      name,
      phone,
      email,
      taxEmail,
      company,
      address,
      bankAccount,
      trades,
      role: 'worker',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    if (pendingInvite) {
      profileData.ownerId = pendingInvite.ownerId;
      profileData.inviteCode = pendingInvite.code;
    }
    try {
      try { await updateProfile(cred.user, { displayName: name }); } catch (_) {}
      await setDoc(doc(db, 'users', cred.user.uid), profileData);
    } catch (writeErr) {
      try { await signOut(auth); } catch (_) {}
      throw writeErr;
    }
    if (pendingInvite) {
      sessionStorage.removeItem(INVITE_KEY);
      pendingInvite = null;
    }
    justSignedUp = true;
    if (resolveSignupReady) resolveSignupReady();
    signupReadyPromise = null;
    resolveSignupReady = null;
    resetSignupForm();
    setWorkerTab('login');
  } catch (err) {
    if (resolveSignupReady) resolveSignupReady();
    signupReadyPromise = null;
    resolveSignupReady = null;
    setSignupMsg(signupErrorText(err), 'err');
  } finally {
    signupBusy = false;
    if (signupSubmitBtn) { signupSubmitBtn.disabled = false; signupSubmitBtn.textContent = '회원가입'; }
  }
}

if (tabLogin) tabLogin.addEventListener('click', () => setWorkerTab('login'));
if (tabSignup) tabSignup.addEventListener('click', () => setWorkerTab('signup'));
if (loginBtn) {
  loginBtn.addEventListener('click', async () => {
    if (authState.user) {
      // 로그아웃은 설정 창 안에서만 할 수 있다. 헤더의 연결 상태 버튼은 설정 창을 연다.
      refreshSettingsProfileState();
      if (typeof window.MM_OPEN_THEME_SHEET === 'function') window.MM_OPEN_THEME_SHEET();
      return;
    }
    openLoginSheet(pendingInvite ? '사장님 초대가 확인됐어요. 로그인하면 바로 연결돼요.' : '', '', 'login');
  });
}
if (loginSubmitBtn) loginSubmitBtn.addEventListener('click', submitLogin);
if (loginCloseBtn) loginCloseBtn.addEventListener('click', closeLoginSheet);
if (signupSubmitBtn) signupSubmitBtn.addEventListener('click', submitSignup);
if (signupCloseBtn) signupCloseBtn.addEventListener('click', closeLoginSheet);
if (loginSheet) loginSheet.addEventListener('click', (e) => { if (e.target === loginSheet) closeLoginSheet(); });
[loginEmail, loginPw].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitLogin(); }
  });
});
[signupEmail, signupPw, signupName, signupPhone, signupTaxEmail, signupCompany, signupBank].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitSignup(); }
  });
});

// ── 카카오(다음) 주소 검색 ──
const postcodeOverlay = document.getElementById('workerPostcodeOverlay');
const postcodeEmbed = document.getElementById('workerPostcodeEmbed');
const postcodeCloseBtn = document.getElementById('workerPostcodeCloseBtn');
let postcodeDetailTarget = null;

function openAddressSearch(targetInput, detailInput) {
  if (!window.daum || !window.daum.Postcode || !postcodeOverlay || !postcodeEmbed) {
    toast('주소 검색 창을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    return;
  }
  postcodeDetailTarget = detailInput || null;
  postcodeEmbed.innerHTML = '';
  postcodeOverlay.classList.add('open');
  try {
    new window.daum.Postcode({
      oncomplete(data) {
        const road = data.roadAddress || data.jibunAddress || '';
        const extra = data.buildingName ? ` (${data.buildingName})` : '';
        if (targetInput) targetInput.value = road + extra;
        postcodeOverlay.classList.remove('open');
        focusEl(postcodeDetailTarget);
      },
      width: '100%',
      height: '420px'
    }).embed(postcodeEmbed);
  } catch (_) {
    postcodeOverlay.classList.remove('open');
    toast('주소 검색 창을 열지 못했어요.');
  }
}
if (postcodeCloseBtn) postcodeCloseBtn.addEventListener('click', () => postcodeOverlay && postcodeOverlay.classList.remove('open'));
if (postcodeOverlay) postcodeOverlay.addEventListener('click', (e) => { if (e.target === postcodeOverlay) postcodeOverlay.classList.remove('open'); });
if (signupAddress) signupAddress.addEventListener('click', () => openAddressSearch(signupAddress, signupAddressDetail));
if (signupAddressBtn) signupAddressBtn.addEventListener('click', () => openAddressSearch(signupAddress, signupAddressDetail));
const profAddressEl = document.getElementById('profAddress');
const profAddressBtn = document.getElementById('profAddressBtn');
const profAddressDetail = document.getElementById('profAddressDetail');
if (profAddressEl) profAddressEl.addEventListener('click', () => openAddressSearch(profAddressEl, profAddressDetail));
if (profAddressBtn) profAddressBtn.addEventListener('click', () => openAddressSearch(profAddressEl, profAddressDetail));

// ── 설정 창(톱니바퀴) → 개인정보 수정 ──
const profileSheet = document.getElementById('workerProfileSheet');
const openProfileSheetBtn = document.getElementById('openProfileSheetBtn');
const settingsNote = document.getElementById('settingsProfileNote');
const settingsLoginBtn = document.getElementById('settingsLoginBtn');
const profTradesEl = document.getElementById('profTrades');
const profileCloseBtn = document.getElementById('workerProfileCloseBtn');
const profileSaveBtn = document.getElementById('workerProfileSaveBtn');
const profName = document.getElementById('profName');
const profPhone = document.getElementById('profPhone');
const profTaxEmail = document.getElementById('profTaxEmail');
const profCompany = document.getElementById('profCompany');
const profBank = document.getElementById('profBank');
const themeSheetEl = document.getElementById('themeSheet');
const gearBtn = document.getElementById('openThemeSheetBtn');
const settingsLogoutBtn = document.getElementById('settingsLogoutBtn');
const settingsLogoutDivider = document.getElementById('settingsLogoutDivider');

function refreshSettingsProfileState() {
  if (!window.__mmWorkerChipsReady) return;
  const loggedIn = !!authState.user;
  if (settingsNote) settingsNote.style.display = loggedIn ? 'none' : '';
  if (settingsLoginBtn) settingsLoginBtn.style.display = loggedIn ? 'none' : '';
  if (settingsLogoutBtn) settingsLogoutBtn.hidden = !loggedIn;
  if (settingsLogoutDivider) settingsLogoutDivider.hidden = !loggedIn;
}
if (gearBtn) gearBtn.addEventListener('click', refreshSettingsProfileState);

// 설정 창 안 로그아웃: 한 번 더 확인 → signOut → onAuthStateChanged가 창을 모두 닫고
// 배경 스크롤 잠금을 풀며 개인 정보 상태(공정·이름·프로필)를 초기화한다.
async function logoutFromSettings() {
  if (!authState.user) return;
  if (!window.confirm('로그아웃할까요?')) return;
  // 직전 0.5초 안에 바꾼 내용(청구·공정 체크 등)이 서버에 올라가기 전에 로그아웃되면 사라질 수 있어 먼저 마저 올린다.
  if (settingsLogoutBtn) settingsLogoutBtn.disabled = true;
  try { await flushBeforeLogout(); } catch (_) {}
  try {
    await signOut(auth);
    toast('로그아웃했어요.');
  } catch (_) {
    toast('로그아웃에 실패했어요.');
  } finally {
    if (settingsLogoutBtn) settingsLogoutBtn.disabled = false;
  }
}
if (settingsLogoutBtn) settingsLogoutBtn.addEventListener('click', logoutFromSettings);

function captureProfileForm() {
  return {
    name: fieldValue(profName),
    phone: fieldValue(profPhone),
    taxEmail: fieldValue(profTaxEmail),
    company: fieldValue(profCompany),
    address: combineAddress(profAddressEl, profAddressDetail),
    bankAccount: fieldValue(profBank),
    trades: selectedFromAvailable(profileSelectedTrades)
  };
}
function isProfileDirty() {
  if (!profileSheet || !profileSheet.classList.contains('open')) return false;
  return JSON.stringify(captureProfileForm()) !== initialProfileJson;
}
function fillProfileForm(p) {
  if (profName) profName.value = p.name || '';
  if (profPhone) profPhone.value = p.phone || '';
  if (profTaxEmail) profTaxEmail.value = p.taxEmail || '';
  if (profCompany) profCompany.value = p.company || '';
  if (profAddressEl) profAddressEl.value = p.address || '';
  if (profAddressDetail) profAddressDetail.value = '';
  if (profBank) profBank.value = p.bankAccount || '';
  profileSelectedTrades.clear();
  const available = new Set(getTradeOptionList().map(t => t.name));
  (Array.isArray(p.trades) ? p.trades : []).forEach((n) => {
    if (typeof n === 'string' && available.has(n)) profileSelectedTrades.add(n);
  });
  renderTradeChips(profTradesEl, profileSelectedTrades);
  initialProfileJson = JSON.stringify(captureProfileForm());
}
function openProfileSheet() {
  if (!authState.user) {
    toast('로그인 후 수정할 수 있어요.');
    if (settingsNote) settingsNote.style.display = '';
    if (settingsLoginBtn) settingsLoginBtn.style.display = '';
    return false;
  }
  if (!profileSheet) return false;
  const d = authState.profile || {};
  fillProfileForm({
    name: d.name || authState.name || '',
    phone: d.phone || '',
    taxEmail: d.taxEmail || (authState.user.email || ''),
    company: d.company || '',
    address: d.address || '',
    bankAccount: d.bankAccount || '',
    trades: Array.isArray(d.trades) ? d.trades : (authState.trades || [])
  });
  setProfileMsg('', '');
  profileSheet.classList.add('open');
  if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
  return true;
}
function forceCloseProfileSheet() {
  if (!profileSheet) return;
  profileSheet.classList.remove('open');
  initialProfileJson = '';
  setProfileMsg('', '');
  if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
}
function attemptCloseProfileSheet() {
  if (profileSheet && profileSheet.classList.contains('open') && isProfileDirty()) {
    if (!window.confirm('변경한 내용이 저장되지 않았어요. 닫을까요?')) return;
  }
  forceCloseProfileSheet();
}
if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('workerProfileSheet', attemptCloseProfileSheet);

async function saveProfile() {
  if (profileBusy || !authState.user) return;
  if (!profileSheet || !profileSheet.classList.contains('open')) return;
  const f = captureProfileForm();
  if (JSON.stringify(f) === initialProfileJson) {
    toast('바뀐 내용이 없어요.');
    forceCloseProfileSheet();
    return;
  }
  if (!f.name) { setProfileMsg('이름을 입력해 주세요.', 'err'); focusEl(profName); return; }
  if (!f.phone) { setProfileMsg('전화번호를 입력해 주세요.', 'err'); focusEl(profPhone); return; }
  if (!f.taxEmail) { setProfileMsg('세금계산서 메일주소를 입력해 주세요.', 'err'); focusEl(profTaxEmail); return; }
  if (!isEmail(f.taxEmail)) { setProfileMsg('세금계산서 메일주소 형식이 맞지 않아요.', 'err'); focusEl(profTaxEmail); return; }
  const tradeOptions = getTradeOptionList();
  if (tradeOptions.length > 0 && f.trades.length === 0) {
    setProfileMsg('내 시공 공정을 하나 이상 선택해 주세요.', 'err');
    return;
  }
  if (!window.confirm('변경된 개인정보를 저장할까요?')) return;
  profileBusy = true;
  if (profileSaveBtn) { profileSaveBtn.disabled = true; profileSaveBtn.textContent = '저장 중…'; }
  setProfileMsg('저장하는 중이에요…', '');
  try {
    const uid = authState.user.uid;
    await setDoc(doc(db, 'users', uid), {
      name: f.name,
      phone: f.phone,
      taxEmail: f.taxEmail,
      company: f.company,
      address: f.address,
      bankAccount: f.bankAccount,
      trades: f.trades,
      updatedAt: serverTimestamp()
    }, { merge: true });
    try {
      if (authState.user.displayName !== f.name) await updateProfile(authState.user, { displayName: f.name });
    } catch (_) {}
    authState.name = f.name;
    authState.trades = f.trades.slice();
    authState.profile = {
      ...(authState.profile || {}),
      name: f.name, phone: f.phone, taxEmail: f.taxEmail, company: f.company,
      address: f.address, bankAccount: f.bankAccount, trades: f.trades.slice()
    };
    applyWorkerTrades();
    updateLoginButton();
    profileBusy = false;
    if (profileSaveBtn) { profileSaveBtn.disabled = false; profileSaveBtn.textContent = '저장'; }
    forceCloseProfileSheet();
    toast('개인정보를 저장했어요.');
  } catch (err) {
    profileBusy = false;
    if (profileSaveBtn) { profileSaveBtn.disabled = false; profileSaveBtn.textContent = '저장'; }
    setProfileMsg('저장에 실패했어요. 잠시 뒤 다시 시도해 주세요.', 'err');
  }
}

if (openProfileSheetBtn) {
  openProfileSheetBtn.addEventListener('click', () => {
    if (!authState.user) {
      toast('로그인 후 수정할 수 있어요.');
      if (settingsNote) settingsNote.style.display = '';
      if (settingsLoginBtn) settingsLoginBtn.style.display = '';
      return;
    }
    if (openProfileSheet()) {
      if (themeSheetEl) themeSheetEl.classList.remove('open');
      if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
    }
  });
}
if (settingsLoginBtn) {
  settingsLoginBtn.addEventListener('click', () => {
    if (themeSheetEl) themeSheetEl.classList.remove('open');
    if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
    openLoginSheet('', '', 'login');
  });
}
if (profileCloseBtn) profileCloseBtn.addEventListener('click', attemptCloseProfileSheet);
if (profileSaveBtn) profileSaveBtn.addEventListener('click', saveProfile);
if (profileSheet) profileSheet.addEventListener('click', (e) => { if (e.target === profileSheet) attemptCloseProfileSheet(); });
[profName, profPhone, profTaxEmail, profCompany, profBank, profAddressDetail].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveProfile(); }
  });
});
[profName, profPhone, profTaxEmail, profCompany, profBank, profAddressDetail].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('input', () => setProfileMsg('', ''));
});

window.__mmWorkerChipsReady = true;
renderTradeChips(signupTradesEl, signupSelectedTrades);
refreshSettingsProfileState();

// 간단한 하단 배너(초대 링크로 왔을 때만 표시) — 로그인 후에는 상단바 버튼이 상태를 보여 준다
const bar = document.createElement('div');
bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#111827;color:#fff;padding:10px 14px;border-radius:12px;font-size:12px;display:none;align-items:center;justify-content:space-between;gap:8px;box-shadow:0 8px 24px rgb(0 0 0 / .24);';
document.body.appendChild(bar);

function showBar(text, btnText, onClick) {
  bar.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = text;
  bar.appendChild(span);
  if (btnText && onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = btnText;
    btn.style.cssText = 'border:0;background:#2563EB;color:#fff;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:700;cursor:pointer;flex-shrink:0;';
    btn.addEventListener('click', onClick);
    bar.appendChild(btn);
  }
  bar.style.display = 'flex';
}
function hideBar() { bar.style.display = 'none'; }

// 초대 코드 확인 (기존 초대 링크 흐름 유지)
(async () => {
  try {
    const params = new URLSearchParams(location.search);
    const code = (params.get('invite') || sessionStorage.getItem(INVITE_KEY) || '').trim().toUpperCase();
    if (!code) return;
    sessionStorage.setItem(INVITE_KEY, code);
    const snap = await getDoc(doc(db, 'invites', code));
    if (snap.exists() && snap.data().active !== false && snap.data().ownerId) {
      pendingInvite = { code, ownerId: snap.data().ownerId };
      if (!auth.currentUser) {
        showBar('사장님 초대가 확인됐어요! 로그인해서 연결할까요?', '연결하기', () => {
          openLoginSheet('사장님 초대가 확인됐어요. 로그인하면 바로 연결돼요.', '', 'login');
        });
      }
    }
  } catch (_) {}
})();

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    authState.user = null;
    authState.name = '';
    authState.role = '';
    authState.ownerId = null;
    authState.connected = false;
    authState.trades = [];
    authState.profile = null;
    applyWorkerTrades();
    forceCloseProfileSheet();
    startSync(null);
    updateLoginButton();
    // 설정 창(로그아웃 버튼이 있는 곳)을 포함해 열려 있던 창을 모두 닫고 배경 잠금 해제
    if (typeof window.MM_CLOSE_ALL_MODALS === 'function') window.MM_CLOSE_ALL_MODALS();
    return;
  }
  // 회원가입 직후엔 users/{uid} 저장이 끝날 때까지 잠깐 기다린다
  if (signupReadyPromise) { try { await signupReadyPromise; } catch (_) {} }
  authState.user = user;
  authState.name = user.displayName || '';
  authState.role = '';
  authState.ownerId = null;
  authState.connected = false;
  authState.trades = [];
  authState.profile = null;
  let ownerId = null;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const d = snap.data() || {};
      authState.profile = d;
      if (d.name) authState.name = d.name;
      authState.role = d.role || '';
      if (Array.isArray(d.trades)) authState.trades = d.trades.filter(n => typeof n === 'string' && n);
      ownerId = d.ownerId || (d.role === 'owner' ? user.uid : null);
    }
  } catch (_) {}
  if (!ownerId && pendingInvite && pendingInvite.ownerId) {
    ownerId = pendingInvite.ownerId;
    const invName = authState.name || (user.email || '').split('@')[0];
    try {
      await setDoc(doc(db, 'users', user.uid), {
        ownerId,
        inviteCode: pendingInvite.code,
        role: 'worker',
        name: invName,
        email: user.email || ''
      }, { merge: true });
      authState.profile = { ...(authState.profile || {}), ownerId, inviteCode: pendingInvite.code, role: 'worker', name: invName, email: user.email || '' };
      sessionStorage.removeItem(INVITE_KEY);
    } catch (_) {}
  }
  if (!authState.name) authState.name = (user.email || '').split('@')[0];
  applyWorkerTrades();
  if (ownerId) {
    authState.ownerId = ownerId;
    authState.connected = true;
    window.MM_WORKER_CONNECTED = true;
    startSync(ownerId);
    hideBar();
    closeLoginSheet();
    updateLoginButton();
    try { window.dispatchEvent(new Event('storage')); } catch (_) {}
    toast('사장님 일정표와 실시간 연결됐어요.');
  } else {
    updateLoginButton();
    if (justSignedUp) {
      closeLoginSheet();
      hideBar();
      toast('회원가입이 완료됐어요. 사장님 초대 링크로 연결하면 일정표가 열려요.');
    } else if (loginSheet && loginSheet.classList.contains('open')) {
      setLoginMsg('로그인은 됐지만 연결된 사장님 정보가 없어요. 초대 링크로 다시 들어와 주세요.', 'err');
    }
  }
  justSignedUp = false;
});
