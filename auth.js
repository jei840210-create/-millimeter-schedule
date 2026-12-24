import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initAdmin } from "./admin.js?v=20261224";

const firebaseConfig = {
  apiKey: "AIzaSyAXwdUB3JEMRZuO1l3xuN2xJN_Nvic48JY",
  authDomain: "millimeter-schedule.firebaseapp.com",
  databaseURL: "https://millimeter-schedule-default-rtdb.firebaseio.com",
  projectId: "millimeter-schedule",
  storageBucket: "millimeter-schedule.firebasestorage.app",
  messagingSenderId: "726567738858",
  appId: "1:726567738858:web:cc73703e5fa1f877eb6693"
};

const ROLE_LABEL = { owner: '관리자', staff: '직원', worker: '시공팀' };
const selectedSignupTrades = new Set();

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const admin = initAdmin({ db, selectedSignupTrades });

const appMainWrap = document.getElementById('appMainWrap');
const gate = document.getElementById('authGate');
const tabLogin = document.getElementById('authTabLogin');
const tabSignup = document.getElementById('authTabSignup');
const loginForm = document.getElementById('authLoginForm');
const signupForm = document.getElementById('authSignupForm');
const signupRoleSel = document.getElementById('signupRole');
const signupTradesWrap = document.getElementById('signupTradesWrap');
const msgEl = document.getElementById('authMsg');
const accountBar = document.getElementById('authAccountBar');
const accountText = document.getElementById('authAccountText');
const logoutBtn = document.getElementById('authLogoutBtn');
const forgotBtn = document.getElementById('forgotPwBtn');

function showAuthMsg(text, kind) {
  msgEl.textContent = text;
  msgEl.className = 'auth-msg ' + (kind || 'err');
}
function clearAuthMsg() {
  msgEl.textContent = '';
  msgEl.className = 'auth-msg';
}
function krError(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return '이메일 또는 비밀번호가 맞지 않아요.';
  }
  if (code === 'auth/email-already-in-use') return '이미 가입된 이메일이에요. 로그인 탭을 이용해 주세요.';
  if (code === 'auth/weak-password') return '비밀번호는 6자 이상으로 입력해 주세요.';
  if (code === 'auth/invalid-email') return '이메일 형식이 올바르지 않아요.';
  if (code === 'auth/too-many-requests') return '시도가 너무 많아요. 잠시 뒤 다시 해 주세요.';
  if (code === 'auth/operation-not-allowed') return '파이어베이스에서 이메일/비밀번호 로그인이 꺼져 있어요.';
  if (code === 'auth/unauthorized-domain') return '파이어베이스 승인된 도메인에 이 주소가 추가돼야 해요.';
  return '처리 중 문제가 생겼어요. (' + (code || err.message || '오류') + ')';
}

if (signupRoleSel && signupTradesWrap) {
  signupRoleSel.addEventListener('change', () => {
    const show = signupRoleSel.value === 'worker';
    signupTradesWrap.style.display = show ? '' : 'none';
    if (show) admin.renderSignupTradeChips();
  });
}

tabLogin.addEventListener('click', () => {
  tabLogin.classList.add('active');
  tabSignup.classList.remove('active');
  tabLogin.setAttribute('aria-selected', 'true');
  tabSignup.setAttribute('aria-selected', 'false');
  loginForm.style.display = '';
  signupForm.style.display = 'none';
  clearAuthMsg();
});

tabSignup.addEventListener('click', () => {
  tabSignup.classList.add('active');
  tabLogin.classList.remove('active');
  tabSignup.setAttribute('aria-selected', 'true');
  tabLogin.setAttribute('aria-selected', 'false');
  loginForm.style.display = 'none';
  signupForm.style.display = '';
  clearAuthMsg();
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAuthMsg();
  const btn = document.getElementById('loginSubmitBtn');
  const email = document.getElementById('loginEmail').value.trim();
  const pw = document.getElementById('loginPassword').value;
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pw);
  } catch (err) {
    showAuthMsg(krError(err), 'err');
  } finally {
    btn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAuthMsg();
  const name = document.getElementById('signupName').value.trim();
  const role = document.getElementById('signupRole').value;
  const phone = document.getElementById('signupPhone').value.trim();
  const address = document.getElementById('signupAddress').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const pw = document.getElementById('signupPassword').value;
  const pw2 = document.getElementById('signupPasswordConfirm').value;
  const trades = role === 'worker' ? Array.from(selectedSignupTrades) : [];
  if (role === 'worker' && trades.length === 0) {
    showAuthMsg('시공팀 담당 공정을 하나 이상 선택해 주세요.', 'err');
    return;
  }
  if (pw !== pw2) {
    showAuthMsg('비밀번호와 비밀번호 확인이 달라요.', 'err');
    return;
  }
  const btn = document.getElementById('signupSubmitBtn');
  btn.disabled = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    try { await updateProfile(cred.user, { displayName: name }); } catch (_) {}
    try {
      await setDoc(doc(db, 'users', cred.user.uid), {
        name,
        role,
        phone,
        address,
        trades,
        email,
        createdAt: serverTimestamp()
      });
    } catch (_) {}
  } catch (err) {
    showAuthMsg(krError(err), 'err');
  } finally {
    btn.disabled = false;
  }
});

forgotBtn.addEventListener('click', async () => {
  clearAuthMsg();
  const email = document.getElementById('loginEmail').value.trim();
  if (!email) {
    showAuthMsg('위 이메일 칸에 주소를 먼저 넣고 눌러 주세요.', 'err');
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    showAuthMsg('비밀번호 재설정 메일을 보냈어요. 메일함을 확인해 주세요.', 'ok');
  } catch (err) {
    showAuthMsg(krError(err), 'err');
  }
});

logoutBtn.addEventListener('click', async () => {
  try { await signOut(auth); } catch (_) {}
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    admin.setSession(null, null);
    if (appMainWrap) appMainWrap.style.display = 'none';
    gate.style.display = 'flex';
    accountBar.style.display = 'none';
    return;
  }
  let displayName = user.displayName || user.email;
  let role = '';
  let roleLabel = '';
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const d = snap.data();
      if (d.name) displayName = d.name;
      if (d.role) {
        role = d.role;
        if (ROLE_LABEL[d.role]) roleLabel = ' · ' + ROLE_LABEL[d.role];
      }
    }
  } catch (_) {}
  admin.setSession(user, role);
  accountText.innerHTML = '<b>' + String(displayName).replace(/[<>&"]/g, '') + '</b>' + roleLabel + ' (' + String(user.email || '').replace(/[<>&"]/g, '') + ')';
  accountBar.style.display = 'flex';
  if (appMainWrap) appMainWrap.style.display = '';
  gate.style.display = 'none';
  if (typeof window.MM_SCROLL_GANTT_TODAY === 'function') {
    requestAnimationFrame(() => window.MM_SCROLL_GANTT_TODAY());
  }
});
