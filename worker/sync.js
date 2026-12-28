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
const isSyncKey = k => k === 'custom_site_ids' || k === 'gantt_memos' ||
  /^(site|canceled|sitemeta|deletedsteps|step|customsteps|note|specialnote|bill_claim_paid|staff_profile|worker_|claim)/.test(k);

const origSetItem = localStorage.setItem.bind(localStorage);

let pendingInvite = null;
let activeOwnerId = null;
let unsubWorkspace = null;
let applyingRemote = false;
let pushTimer = null;

// 로그인/연결 상태
const authState = { user: null, name: '', role: '', ownerId: null, connected: false };
let loginBusy = false;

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

function schedulePush() {
  if (!activeOwnerId || applyingRemote) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try {
      await setDoc(doc(db, 'workspaces', activeOwnerId, 'data', 'main'), {
        kv: readKv(),
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (_) {}
  }, 500);
}
localStorage.setItem = function(k, v) {
  origSetItem(k, v);
  if (isSyncKey(k)) schedulePush();
};

function startSync(ownerId) {
  if (unsubWorkspace) { try { unsubWorkspace(); } catch (_) {} unsubWorkspace = null; }
  activeOwnerId = ownerId || null;
  if (!ownerId) return;
  unsubWorkspace = onSnapshot(doc(db, 'workspaces', ownerId, 'data', 'main'), (snap) => {
    if (!snap.exists()) return;
    const remote = (snap.data() && snap.data().kv) || {};
    let changed = false;
    applyingRemote = true;
    try {
      Object.entries(remote).forEach(([k, v]) => {
        if (isSyncKey(k) && typeof v === 'string' && localStorage.getItem(k) !== v) {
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

// ── 상단바 로그인 버튼 + 로그인 창 ──
const loginBtn = document.getElementById('workerLoginBtn');
const loginLabel = document.getElementById('workerLoginLabel');
const loginSheet = document.getElementById('workerLoginSheet');
const loginEmail = document.getElementById('workerLoginEmail');
const loginPw = document.getElementById('workerLoginPw');
const loginMsg = document.getElementById('workerLoginMsg');
const loginSubmitBtn = document.getElementById('workerLoginSubmitBtn');
const loginCloseBtn = document.getElementById('workerLoginCloseBtn');

function setLoginMsg(text, kind) {
  if (!loginMsg) return;
  loginMsg.textContent = text || '';
  loginMsg.className = 'login-msg' + (kind ? ' ' + kind : '');
}
function openLoginSheet(reason, kind) {
  if (!loginSheet) return;
  setLoginMsg(reason || '', kind || '');
  loginSheet.classList.add('open');
  if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
  if (loginEmail && !loginEmail.value) { try { loginEmail.focus(); } catch (_) {} }
}
function closeLoginSheet() {
  if (!loginSheet) return;
  loginSheet.classList.remove('open');
  if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
  setLoginMsg('', '');
  if (loginPw) loginPw.value = '';
}
if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('workerLoginSheet', closeLoginSheet);

function updateLoginButton() {
  if (!loginBtn || !loginLabel) return;
  if (authState.user && authState.connected) {
    const name = authState.name || '';
    const text = name ? `${name} · 연결됨` : '연결됨';
    loginLabel.textContent = text;
    loginBtn.classList.add('is-on');
    loginBtn.setAttribute('title', '사장님 일정표와 실시간 연결됨 · 눌러서 로그아웃');
    loginBtn.setAttribute('aria-label', text + ' (눌러서 로그아웃)');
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
    const canCreateForInvite = pendingInvite && (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password');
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
    } else {
      setLoginMsg(loginErrorText(err), 'err');
    }
  } finally {
    loginBusy = false;
    if (loginSubmitBtn) { loginSubmitBtn.disabled = false; loginSubmitBtn.textContent = '로그인'; }
  }
}

if (loginBtn) {
  loginBtn.addEventListener('click', async () => {
    if (authState.user) {
      if (!window.confirm('로그아웃할까요?')) return;
      try {
        await signOut(auth);
        toast('로그아웃했어요.');
      } catch (_) {
        toast('로그아웃에 실패했어요.');
      }
      return;
    }
    openLoginSheet(pendingInvite ? '사장님 초대가 확인됐어요. 로그인하면 바로 연결돼요.' : '');
  });
}
if (loginSubmitBtn) loginSubmitBtn.addEventListener('click', submitLogin);
if (loginCloseBtn) loginCloseBtn.addEventListener('click', closeLoginSheet);
if (loginSheet) loginSheet.addEventListener('click', (e) => { if (e.target === loginSheet) closeLoginSheet(); });
[loginEmail, loginPw].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitLogin(); }
  });
});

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
          openLoginSheet('사장님 초대가 확인됐어요. 로그인하면 바로 연결돼요.');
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
    startSync(null);
    updateLoginButton();
    return;
  }
  authState.user = user;
  authState.name = user.displayName || '';
  authState.role = '';
  authState.ownerId = null;
  authState.connected = false;
  let ownerId = null;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const d = snap.data() || {};
      if (d.name) authState.name = d.name;
      authState.role = d.role || '';
      ownerId = d.ownerId || (d.role === 'owner' ? user.uid : null);
    }
  } catch (_) {}
  if (!ownerId && pendingInvite && pendingInvite.ownerId) {
    ownerId = pendingInvite.ownerId;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        ownerId,
        inviteCode: pendingInvite.code,
        role: 'worker',
        name: authState.name || (user.email || '').split('@')[0],
        email: user.email || ''
      }, { merge: true });
      sessionStorage.removeItem(INVITE_KEY);
    } catch (_) {}
  }
  if (!authState.name) authState.name = (user.email || '').split('@')[0];
  if (ownerId) {
    authState.ownerId = ownerId;
    authState.connected = true;
    startSync(ownerId);
    hideBar();
    closeLoginSheet();
    updateLoginButton();
    toast('사장님 일정표와 실시간 연결됐어요.');
  } else {
    updateLoginButton();
    if (loginSheet && loginSheet.classList.contains('open')) {
      setLoginMsg('로그인은 됐지만 연결된 사장님 정보가 없어요. 초대 링크로 다시 들어와 주세요.', 'err');
    }
  }
});
