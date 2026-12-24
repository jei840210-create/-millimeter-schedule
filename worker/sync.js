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

let pendingInvite = null;
let activeOwnerId = null;
let unsubWorkspace = null;
let applyingRemote = false;
let pushTimer = null;

function readKv() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSyncKey(k)) out[k] = localStorage.getItem(k);
  }
  return out;
}

const origSetItem = localStorage.setItem.bind(localStorage);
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

// 간단한 연결 배너(초대 링크로 왔을 때만 표시)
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

// 초대 코드 확인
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
        showBar('사장님 초대가 확인됐어요! 로그인해서 연결할까요?', '연결하기', openQuickLogin);
      }
    }
  } catch (_) {}
})();

function openQuickLogin() {
  const email = prompt('시공팀 이메일을 입력해 주세요');
  if (!email) return;
  const pw = prompt('비밀번호를 입력해 주세요 (처음이면 6자 이상 새 비밀번호)');
  if (!pw) return;
  signInWithEmailAndPassword(auth, email.trim(), pw).catch(async (err) => {
    if (err && (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential')) {
      const name = prompt('처음 가입하시는군요! 성함을 입력해 주세요') || email.split('@')[0];
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), pw);
        try { await updateProfile(cred.user, { displayName: name }); } catch (_) {}
        if (pendingInvite) {
          await setDoc(doc(db, 'users', cred.user.uid), {
            name,
            role: 'worker',
            ownerId: pendingInvite.ownerId,
            inviteCode: pendingInvite.code,
            email: email.trim(),
            createdAt: serverTimestamp()
          });
          sessionStorage.removeItem(INVITE_KEY);
        }
      } catch (e2) {
        showBar('가입에 실패했어요: ' + ((e2 && e2.code) || '오류'), '다시 시도', openQuickLogin);
      }
    } else {
      showBar('로그인에 실패했어요: ' + ((err && err.code) || '오류'), '다시 시도', openQuickLogin);
    }
  });
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    startSync(null);
    return;
  }
  let ownerId = null;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const d = snap.data();
      ownerId = d.ownerId || (d.role === 'owner' ? user.uid : null);
    }
  } catch (_) {}
  if (!ownerId && pendingInvite && pendingInvite.ownerId) {
    ownerId = pendingInvite.ownerId;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        ownerId,
        inviteCode: pendingInvite.code,
        role: 'worker'
      }, { merge: true });
      sessionStorage.removeItem(INVITE_KEY);
    } catch (_) {}
  }
  if (ownerId) {
    startSync(ownerId);
    showBar('사장님 일정표와 실시간 연결됨', '로그아웃', () => signOut(auth));
  }
});
