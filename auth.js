import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  collection,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initAdmin } from "./admin.js?v=20270101k1";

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
const INVITE_KEY = 'mm_pending_invite';
// 메인 앱 auth.js · 시공팀 worker/sync.js · backup.js의 동기화 키 목록은 항상 같게 유지한다.
// wjob:(작업자 공정 상태) · worker_claim:(청구) · bill_claim_paid:(지급 상태) 등 양방향 동기화 키 포함.
const isSyncKey = k => k === 'custom_site_ids' || k === 'gantt_memos' || k === 'staff_roster' ||
  /^(site|canceled|sitemeta|deletedsteps|step|customsteps|note|specialnote|bill_claim_paid|worker_claim|staff_profile|wjob):/.test(k) ||
  /^(worker_|claim)/.test(k);
// 스스로 가입할 때 가질 수 있는 권한은 직원·시공팀뿐이다. 화면 값이 조작돼도 관리자(owner)는 되지 않는다.
// 관리자는 기존 관리자가 '회원 관리'에서 권한을 바꿔 줘야만 될 수 있다.
function resolveSignupRole(selectedRole) {
  const wanted = pendingInvite ? pendingInvite.team : selectedRole;
  return wanted === 'worker' ? 'worker' : 'staff';
}
let pendingInvite = null;
let unsubWorkspace = null;
let syncPushTimer = null;
let activeWorkspaceOwnerId = null;
// 이 기기에서 바꿨지만 아직 서버에 올리지 못한 키 → 바꾸기 직전 값(없었으면 null).
// 앱을 껐다 켜도 이어서 올릴 수 있게 localStorage에도 남긴다(동기화 키는 아님).
const DIRTY_KEY = 'mm_sync_dirty';
const RETRY_MS = 15000;
let dirtyKeys = new Map();
let syncPushRunning = null;
let lastSyncErrorAt = 0;

function readWorkspaceSnapshot() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSyncKey(k)) out[k] = localStorage.getItem(k);
  }
  return out;
}

const origSetItem = localStorage.setItem.bind(localStorage);
const origRemoveItem = localStorage.removeItem.bind(localStorage);

function showSyncToast(msg) {
  try {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showSyncToast._t);
    showSyncToast._t = setTimeout(() => el.classList.remove('show'), 3000);
  } catch (_) {}
}
function syncErrorText(err) {
  const code = (err && err.code) || '';
  if (code === 'permission-denied') return '권한 문제로 저장하지 못했어요. 로그인 상태를 확인해 주세요.';
  if (code === 'resource-exhausted') return '저장 용량이 가득 차 저장하지 못했어요. 자료를 정리해 주세요.';
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'failed-precondition') return '인터넷 연결이 끊겨 저장을 기다리는 중이에요. 연결되면 자동 저장돼요.';
  return '저장에 실패했어요. 인터넷 연결을 확인해 주세요.';
}
function notifySyncError(err) {
  const now = Date.now();
  if (now - lastSyncErrorAt < 12000) return;
  lastSyncErrorAt = now;
  showSyncToast(syncErrorText(err));
}
function saveDirtyKeys() {
  try {
    if (!dirtyKeys.size) origRemoveItem(DIRTY_KEY);
    else origSetItem(DIRTY_KEY, JSON.stringify({ ownerId: activeWorkspaceOwnerId, keys: Array.from(dirtyKeys) }));
  } catch (_) {}
}
function loadDirtyKeys(ownerId) {
  try {
    const saved = JSON.parse(localStorage.getItem(DIRTY_KEY) || 'null');
    if (saved && saved.ownerId === ownerId && Array.isArray(saved.keys)) {
      return new Map(saved.keys.filter(e => Array.isArray(e) && isSyncKey(e[0])));
    }
  } catch (_) {}
  return new Map();
}
function markDirty(k, before) {
  if (!activeWorkspaceOwnerId || !isSyncKey(k)) return;
  if (localStorage.getItem(LOCAL_OWNER_KEY) !== activeWorkspaceOwnerId) return; // 다른 탭에서 로그아웃함
  if (!dirtyKeys.has(k)) {
    if (localStorage.getItem(k) === before) return;
    dirtyKeys.set(k, before);
    saveDirtyKeys();
  }
  scheduleWorkspacePush();
}

// ── 3방향 합치기: base(바꾸기 전) · mine(이 기기) · theirs(서버) ──
// 한쪽만 바꾼 부분은 그대로 살리고, 같은 부분을 둘 다 바꿨을 때만 이 기기 값을 쓴다.
const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const listItemKey = v => {
  if (typeof v === 'string' || typeof v === 'number') return typeof v + ':' + v;
  const id = isPlainObject(v) ? (v.id || v.cid) : null;
  return id ? 'id:' + id : null;
};
function indexList(list) {
  const map = new Map();
  for (const v of list) {
    const key = listItemKey(v);
    if (key === null || map.has(key)) return null;
    map.set(key, v);
  }
  return map;
}
function mergeParsed(base, mine, theirs) {
  if (sameJson(mine, theirs) || sameJson(theirs, base)) return mine;
  if (sameJson(mine, base)) return theirs;
  if (isPlainObject(mine) && isPlainObject(theirs)) {
    const b = isPlainObject(base) ? base : {};
    const out = {};
    new Set([...Object.keys(theirs), ...Object.keys(mine)]).forEach(k => {
      const v = mergeParsed(b[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b = indexList(Array.isArray(base) ? base : []);
    const m = indexList(mine);
    const t = indexList(theirs);
    if (!b || !m || !t) return mine;
    const out = [];
    m.forEach((v, key) => {
      const merged = mergeParsed(b.get(key), v, t.get(key));
      if (merged !== undefined) out.push(merged);
    });
    t.forEach((v, key) => {
      if (m.has(key)) return;
      const merged = mergeParsed(b.get(key), undefined, v);
      if (merged !== undefined) out.push(merged);
    });
    return out;
  }
  return mine;
}
function mergeSyncValue(base, mine, theirs) {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  if (mine === null || theirs === null) return mine;
  try {
    const m = JSON.parse(mine);
    const t = JSON.parse(theirs);
    let b;
    try { b = base === null ? undefined : JSON.parse(base); } catch (_) { b = undefined; }
    if (!m || !t || typeof m !== 'object' || typeof t !== 'object') return mine;
    return JSON.stringify(mergeParsed(b, m, t));
  } catch (_) { return mine; }
}

function notifyWorkspaceChanged() {
  // 시공팀 앱에서 올라온 청구(worker_claim:)·지급 상태(bill_claim_paid:) 등 원격 변경을
  // 메인 앱의 청구 배지·열린 청구 창이 바로 반영하도록 storage 이벤트로 알린다.
  try { window.dispatchEvent(new Event('storage')); } catch (_) {}
  if (typeof window.MM_REFRESH_TRADES === 'function') window.MM_REFRESH_TRADES();
}

// 이 기기에서 바꾼 키만, 서버의 최신 값과 합쳐서 올린다.
// 삭제한 키는 null(tombstone)로 남겨 merge:true에서도 옛 값이 되살아나지 않게 한다.
async function pushDirtyKeys() {
  const ownerId = activeWorkspaceOwnerId;
  // 다른 탭에서 로그아웃해 기기 자료가 지워진 상태다. 빈 값을 '삭제'로 올리면 안 된다.
  if (localStorage.getItem(LOCAL_OWNER_KEY) !== ownerId) { dirtyKeys = new Map(); return; }
  const sent = Array.from(dirtyKeys, ([k, base]) => ({ k, base, mine: localStorage.getItem(k) }));
  const ref = doc(db, 'workspaces', ownerId, 'data', 'main');
  let written = {};
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const remote = (snap.exists() && snap.data().kv) || {};
    written = {};
    sent.forEach(({ k, base, mine }) => {
      const theirs = typeof remote[k] === 'string' ? remote[k] : null;
      written[k] = mergeSyncValue(base, mine, theirs);
    });
    tx.set(ref, { kv: written, updatedAt: serverTimestamp() }, { merge: true });
  });
  if (activeWorkspaceOwnerId !== ownerId) return;
  let changed = false;
  sent.forEach(({ k, mine }) => {
    const saved = written[k];
    const now = localStorage.getItem(k);
    // 올리는 사이에 또 바뀐 키는 방금 저장된 값 위에 다시 합쳐 다음 번에 올린다.
    const next = now === mine ? saved : mergeSyncValue(mine, now, saved);
    if (next === saved) dirtyKeys.delete(k);
    else dirtyKeys.set(k, saved);
    if (next !== now) {
      if (next === null) origRemoveItem(k); else origSetItem(k, next);
      changed = true;
    }
  });
  saveDirtyKeys();
  if (changed) notifyWorkspaceChanged();
}
async function flushWorkspacePush() {
  while (syncPushRunning) { try { await syncPushRunning; } catch (_) {} }
  if (syncPushTimer) { clearTimeout(syncPushTimer); syncPushTimer = null; }
  if (!activeWorkspaceOwnerId || !dirtyKeys.size) return true;
  syncPushRunning = pushDirtyKeys();
  try {
    await syncPushRunning;
  } catch (err) {
    notifySyncError(err);
    if (((err && err.code) || '') !== 'permission-denied') scheduleWorkspacePush(RETRY_MS);
    throw err;
  } finally {
    syncPushRunning = null;
  }
  if (dirtyKeys.size) scheduleWorkspacePush();
  return true;
}
window.MM_FLUSH_SYNC = async () => {
  try { return await flushWorkspacePush(); } catch (_) { return false; }
};
// 로그아웃 직전에 남은 저장을 잠깐 기다린다(최대 2.5초).
// 오프라인이라 저장이 끝나지 않아도 로그아웃이 멈추지 않게 짧게 끊는다.
const LOGOUT_FLUSH_TIMEOUT_MS = 2500;
async function flushBeforeLogout() {
  try {
    await Promise.race([
      Promise.all([
        flushWorkspacePush().catch(() => false),
        saveSheetBase().catch(() => false)
      ]),
      new Promise(resolve => setTimeout(() => resolve(false), LOGOUT_FLUSH_TIMEOUT_MS))
    ]);
  } catch (_) {}
}
function scheduleWorkspacePush(delay) {
  if (!activeWorkspaceOwnerId) return;
  if (syncPushTimer) clearTimeout(syncPushTimer);
  syncPushTimer = setTimeout(async () => {
    syncPushTimer = null;
    try { await flushWorkspacePush(); } catch (_) {}
  }, delay || 450);
}
window.addEventListener('online', () => { if (dirtyKeys.size) scheduleWorkspacePush(); });
localStorage.setItem = function(k, v) {
  const before = localStorage.getItem(k);
  origSetItem(k, v);
  markDirty(k, before);
};
localStorage.removeItem = function(k) {
  const before = localStorage.getItem(k);
  origRemoveItem(k);
  markDirty(k, before);
};

// ── 로그아웃·계정 전환 때 기기의 회사 자료 비우기 ──
// 이 기기에 있는 자료가 어느 회사 것인지 적어 두고, 로그아웃하거나 다른 회사로 로그인하면 지운다.
// 아직 서버에 올리지 못한 수정만 회사별로 따로 보관했다가, 같은 회사로 다시 로그인하면 이어서 올린다.
const LOCAL_OWNER_KEY = 'mm_local_owner';
const PENDING_PREFIX = 'mm_sync_pending:';
const SHEET_META_KEY = 'mm_sheets_sync_meta'; // sheets-sync.js의 META_KEY와 같아야 한다.
const SHEET_BASE_PREFIX = 'mm_sheets_base:';
function readJsonKey(k) {
  try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; }
}
function clearLocalWorkspace(owner) {
  const entries = Array.from(loadDirtyKeys(owner), ([k, base]) => [k, base, localStorage.getItem(k)]);
  if (entries.length) {
    const kept = readJsonKey(PENDING_PREFIX + owner);
    if (Array.isArray(kept)) entries.push(...kept.filter(([k]) => !entries.some(e => e[0] === k)));
    // 보관에 실패하면(저장 공간 부족 등) 수정을 잃지 않도록 지우지 않는다.
    try { origSetItem(PENDING_PREFIX + owner, JSON.stringify(entries)); } catch (_) { return; }
  }
  // 이 표시를 맨 먼저 지워야, 열려 있는 다른 탭이 지워진 자료를 다시 쓰거나 삭제로 올리지 않는다.
  origRemoveItem(LOCAL_OWNER_KEY);
  Object.keys(readWorkspaceSnapshot()).forEach(k => origRemoveItem(k));
  origRemoveItem(DIRTY_KEY);
  // 구글 시트와 마지막으로 맞춘 기준은 서버에 보관된 것이 확인됐을 때만 지운다(saveSheetBase).
  const meta = readJsonKey(SHEET_META_KEY);
  const base = readJsonKey(SHEET_BASE_PREFIX + owner);
  if (meta && base && meta.ownerId === owner && meta.savedAt === base.savedAt) origRemoveItem(SHEET_META_KEY);
  notifyWorkspaceChanged();
}
function restorePendingEdits(ownerId) {
  const entries = readJsonKey(PENDING_PREFIX + ownerId);
  if (!Array.isArray(entries)) return;
  try {
    entries.forEach(([k, base, mine]) => {
      if (!isSyncKey(k) || dirtyKeys.has(k)) return;
      if (mine === null) origRemoveItem(k); else origSetItem(k, mine);
      dirtyKeys.set(k, base);
    });
    origSetItem(DIRTY_KEY, JSON.stringify({ ownerId, keys: Array.from(dirtyKeys) }));
    origRemoveItem(PENDING_PREFIX + ownerId);
  } catch (_) {}
  notifyWorkspaceChanged();
}
// 시트와 마지막으로 맞춘 기준이 없으면 다음 맞추기에서 시트 수정이 앱 내용으로 덮일 수 있다.
// 그래서 로그아웃 전에 서버에 맡기고, 다시 로그인하면 되찾은 뒤에만 시트와 맞춘다.
async function saveSheetBase() {
  const ownerId = activeWorkspaceOwnerId;
  const meta = readJsonKey(SHEET_META_KEY);
  if (!ownerId || !meta || meta.ownerId !== ownerId) return;
  const key = SHEET_BASE_PREFIX + ownerId;
  const prev = readJsonKey(key);
  const docId = (prev && prev.docId) || 'sheetbase_' + doc(collection(db, 'workspaces')).id;
  await setDoc(doc(db, 'workspaces', ownerId, 'data', docId), { meta: JSON.stringify(meta), updatedAt: serverTimestamp() });
  origSetItem(key, JSON.stringify({ docId, savedAt: meta.savedAt }));
}
async function restoreSheetBase(ownerId) {
  const saved = readJsonKey(SHEET_BASE_PREFIX + ownerId);
  if (!saved || !saved.docId) return;
  const ownMeta = () => { const m = readJsonKey(SHEET_META_KEY); return !!m && m.ownerId === ownerId; };
  while (activeWorkspaceOwnerId === ownerId && !ownMeta()) {
    try {
      const snap = await getDoc(doc(db, 'workspaces', ownerId, 'data', saved.docId));
      if (activeWorkspaceOwnerId !== ownerId) return;
      const meta = snap.exists() && snap.data().meta;
      if (meta && !ownMeta()) origSetItem(SHEET_META_KEY, meta);
      return;
    } catch (_) {
      await new Promise(resolve => setTimeout(resolve, RETRY_MS));
    }
  }
}

function startWorkspaceSync(ownerId) {
  if (unsubWorkspace) { try { unsubWorkspace(); } catch (_) {} unsubWorkspace = null; }
  if (syncPushTimer) { clearTimeout(syncPushTimer); syncPushTimer = null; }
  const prevOwner = activeWorkspaceOwnerId;
  activeWorkspaceOwnerId = ownerId || null;
  window.MM_WORKSPACE_READY = null; // 서버 자료를 다 받은 뒤에만 구글 시트와 맞춘다.
  const savedDirty = readJsonKey(DIRTY_KEY);
  const localOwner = localStorage.getItem(LOCAL_OWNER_KEY) || (savedDirty && savedDirty.ownerId) || prevOwner;
  if (localOwner && localOwner !== ownerId) clearLocalWorkspace(localOwner);
  dirtyKeys = ownerId ? loadDirtyKeys(ownerId) : new Map();
  if (!ownerId) return;
  try { origSetItem(LOCAL_OWNER_KEY, ownerId); } catch (_) {}
  restorePendingEdits(ownerId);
  const sheetBaseReady = restoreSheetBase(ownerId).catch(() => {});
  const markReady = () => sheetBaseReady.then(() => {
    if (activeWorkspaceOwnerId === ownerId) window.MM_WORKSPACE_READY = ownerId;
  });
  if (dirtyKeys.size) scheduleWorkspacePush();
  const ref = doc(db, 'workspaces', ownerId, 'data', 'main');
  let initialSynced = false;
  unsubWorkspace = onSnapshot(ref, async (snap) => {
    if (!snap.exists()) {
      // 연결이 끊겨 아직 못 읽은 것일 뿐, 서버에 자료가 없는 것이 아니다.
      if (snap.metadata.fromCache) return;
      if (!initialSynced) {
        initialSynced = true;
        const localData = readWorkspaceSnapshot();
        if (Object.keys(localData).length > 0) {
          try { await setDoc(ref, { kv: localData, updatedAt: serverTimestamp() }, { merge: true }); } catch (err) { notifySyncError(err); }
        }
      }
      markReady();
      return;
    }
    initialSynced = true;
    const remote = (snap.data() && snap.data().kv) || {};
    let changed = false;
    Object.entries(remote).forEach(([k, v]) => {
      // 아직 서버에 올리지 못한 이 기기의 수정·삭제는 덮어쓰지 않는다(올릴 때 서버 값과 합친다).
      if (!isSyncKey(k) || dirtyKeys.has(k)) return;
      if (v === null) {
        // 다른 기기에서 삭제된 키: 로컬에서도 제거해 부활을 막는다.
        if (localStorage.getItem(k) !== null) { origRemoveItem(k); changed = true; }
        return;
      }
      if (typeof v !== 'string') return;
      if (localStorage.getItem(k) !== v) {
        origSetItem(k, v);
        changed = true;
      }
    });
    markReady();
    if (changed) notifyWorkspaceChanged();
  }, () => {});
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const admin = initAdmin({ db, selectedSignupTrades });

const appMainWrap = document.getElementById('appMainWrap');
const gate = document.getElementById('authGate');
// 로그인 확인이 끝나지 않은 동안 감춰 둔 로그인 창을 보여 준다 (index.html 첫 스크립트와 짝).
function revealGate() {
  document.documentElement.classList.remove('auth-resuming');
}
const tabLogin = document.getElementById('authTabLogin');
const tabSignup = document.getElementById('authTabSignup');
const loginForm = document.getElementById('authLoginForm');
const signupForm = document.getElementById('authSignupForm');
const signupRoleSel = document.getElementById('signupRole');
const signupTradesWrap = document.getElementById('signupTradesWrap');
const signupPositionWrap = document.getElementById('signupPositionWrap');
const msgEl = document.getElementById('authMsg');
const accountBar = document.getElementById('authAccountBar');
const accountText = document.getElementById('authAccountText');
const logoutBtn = document.getElementById('authLogoutBtn');
const forgotBtn = document.getElementById('forgotPwBtn');

// ── 개인정보 수정 창 (로그인한 본인 정보만 수정) ──
const profileSheet = document.getElementById('profileSheet');
const profileEmail = document.getElementById('profileEmail');
const profileName = document.getElementById('profileName');
const profilePhone = document.getElementById('profilePhone');
const profilePositionWrap = document.getElementById('profilePositionWrap');
const profilePosition = document.getElementById('profilePosition');
const profileTradesWrap = document.getElementById('profileTradesWrap');
const profileTradesGrid = document.getElementById('profileTradesGrid');
const profileAddress = document.getElementById('profileAddress');
const profileAddressBtn = document.getElementById('profileAddressBtn');
const profileAddressDetail = document.getElementById('profileAddressDetail');
const profileMsg = document.getElementById('profileMsg');
const profileCloseBtn = document.getElementById('profileCloseBtn');
const profileSaveBtn = document.getElementById('profileSaveBtn');
const openProfileSheetBtn = document.getElementById('openProfileSheetBtn');
const themeSheetEl = document.getElementById('themeSheet');

let currentUser = null;
let currentUserProfile = null;
let currentUserRole = '';
let currentRoleLabel = '';
let currentUserEmail = '';
let unsubPendingWatch = null;

// ── 권한에 따른 화면 정리 ──────────────────────────────────────────────
// · 백업 저장·불러오기(#backupRow)는 관리자(owner)에게만 보여 준다.
// · 직원(staff)·시공팀(worker) 계정이 아직 대표님(관리자)과 연결되지 않았으면(ownerId 없음)
//   "관리자 연결 대기 중이에요" 안내 배너(#pendingLinkBanner)를 보여 준다.
function syncRoleUi(role, linkPending) {
  const isOwner = role === 'owner';
  window.MM_USER_ROLE = role || '';
  const backupRow = document.getElementById('backupRow');
  if (backupRow) backupRow.hidden = !isOwner;
  const banner = document.getElementById('pendingLinkBanner');
  if (banner) banner.hidden = !linkPending;
}
function stopPendingLinkWatch() {
  if (unsubPendingWatch) { try { unsubPendingWatch(); } catch (_) {} unsubPendingWatch = null; }
}
// 연결 대기 중인 계정: 대표님이 회원 관리에서 연결(ownerId)을 승인하면
// 새로고침 없이 바로 배너를 숨기고 회사 공정표 동기화를 시작한다.
function watchPendingLink(user) {
  stopPendingLinkWatch();
  try {
    unsubPendingWatch = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (!currentUser || currentUser.uid !== user.uid) return;
      if (!snap.exists()) return;
      const d = snap.data() || {};
      if (d.disabled === true) return;
      const nextRole = d.role || '';
      const nextOwnerId = d.ownerId || (nextRole === 'owner' ? user.uid : null);
      if (!nextOwnerId) {
        // 아직 연결 전: 권한만 바뀌었으면 화면에 반영
        if (nextRole && nextRole !== currentUserRole) {
          currentUserRole = nextRole;
          currentRoleLabel = ROLE_LABEL[nextRole] || '';
          currentUserProfile = d;
          admin.setSession(user, nextRole);
          syncRoleUi(nextRole, nextRole !== 'owner');
        }
        return;
      }
      stopPendingLinkWatch();
      currentUserProfile = d;
      const newRole = nextRole || currentUserRole;
      currentUserRole = newRole;
      currentRoleLabel = ROLE_LABEL[newRole] || '';
      admin.setSession(user, newRole, nextOwnerId);
      syncRoleUi(newRole, false);
      startWorkspaceSync(nextOwnerId);
      renderAccountText(d.name || user.displayName || user.email, currentRoleLabel || '회원');
      if (typeof window.MM_SCROLL_GANTT_TODAY === 'function') {
        requestAnimationFrame(() => window.MM_SCROLL_GANTT_TODAY());
      }
      notifyAuthSession();
      refreshStaffUI();
      showSyncToast('관리자 연결이 완료됐어요. 회사 공정표를 불러올게요.');
    }, () => {});
  } catch (_) { unsubPendingWatch = null; }
}
// 구글 시트 연동 모듈(sheets-sync.js)이 로그인 계정·권한을 읽어 갈 수 있게 열어 둔다.
window.MM_GET_SESSION = () => ({
  uid: currentUser ? currentUser.uid : null,
  role: currentUserRole || '',
  email: currentUserEmail || ''
});
// 공정표 윗줄에 쓸 가입 직원 명단 — 사장 앱(admin.js)이 Firestore users에서 만들어
// localStorage['staff_roster'](작업공간 동기화 키)에 두면 여기서 읽는다.
// 아직 명단이 오기 전이어도, 내가 관리자·직원이면 내 줄만큼은 바로 보이게 내 프로필을 더한다.
function readStaffRosterStorage() {
  try {
    const raw = localStorage.getItem('staff_roster');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}
window.MM_GET_STAFF_ROSTER = () => {
  const list = readStaffRosterStorage().slice();
  if (currentUserProfile && (currentUserRole === 'owner' || currentUserRole === 'staff')) {
    const myName = String(currentUserProfile.name || '').trim();
    if (myName && !list.some(e => e && String(e.name || '').trim() === myName)) {
      list.push({
        name: myName,
        position: String(currentUserProfile.position || '').trim(),
        phone: String(currentUserProfile.phone || '').trim(),
        email: String(currentUserProfile.email || currentUserEmail || '').trim(),
        role: currentUserRole,
        createdAtMs: 0
      });
    }
  }
  return list;
};
window.MM_UPDATE_STAFF_POSITION = (name, position) => admin.updateStaffPosition(name, position);
function refreshStaffUI() {
  try { if (typeof window.MM_REFRESH_STAFF === 'function') window.MM_REFRESH_STAFF(); } catch (_) {}
}
function notifyAuthSession() {
  try { window.dispatchEvent(new CustomEvent('mm-auth-changed')); } catch (_) {}
}
const selectedProfileTrades = new Set();
let profileBusy = false;
let initialProfileJson = '';

function renderAccountText(name, roleLabel) {
  const safeName = String(name || '').replace(/[<>&"]/g, '');
  const safeRole = String(roleLabel || '회원').replace(/[<>&"]/g, '');
  accountText.innerHTML = `<span class="auth-account-name">${safeName}</span><span class="auth-account-role">${safeRole}</span>`;
}
function setProfileMsg(text, kind) {
  if (!profileMsg) return;
  profileMsg.textContent = text || '';
  profileMsg.className = 'auth-msg' + (kind ? ' ' + kind : '');
}
function profileFieldValue(el) {
  return (el && el.value !== undefined && el.value !== null) ? String(el.value).trim() : '';
}
function combineProfileAddress(base, detail) {
  if (detail) return base ? base + ' ' + detail : detail;
  return base;
}
function renderProfileTrades() {
  if (typeof admin.renderTradeChipsInto === 'function') {
    admin.renderTradeChipsInto(profileTradesGrid, selectedProfileTrades);
  }
}
window.MM_REFRESH_PROFILE_TRADES = () => {
  if (profileSheet && profileSheet.classList.contains('open')) renderProfileTrades();
};
function captureProfileForm() {
  return {
    name: profileFieldValue(profileName),
    phone: profileFieldValue(profilePhone),
    position: (currentUserRole === 'staff' || currentUserRole === 'owner') ? profileFieldValue(profilePosition) : '',
    address: profileFieldValue(profileAddress),
    addressDetail: profileFieldValue(profileAddressDetail),
    trades: currentUserRole === 'worker'
      ? admin.getTradeOptionList().map(t => t.name).filter(n => selectedProfileTrades.has(n))
      : []
  };
}
function isProfileDirty() {
  if (!profileSheet || !profileSheet.classList.contains('open')) return false;
  return JSON.stringify(captureProfileForm()) !== initialProfileJson;
}
function fillProfileForm(d) {
  const role = currentUserRole;
  if (profileEmail) profileEmail.value = currentUserEmail || d.email || '';
  if (profileName) profileName.value = d.name || '';
  if (profilePhone) profilePhone.value = d.phone || '';
  if (profilePosition) profilePosition.value = d.position || '';
  if (profilePositionWrap) profilePositionWrap.style.display = (role === 'staff' || role === 'owner') ? '' : 'none';
  if (profileTradesWrap) profileTradesWrap.style.display = role === 'worker' ? '' : 'none';
  selectedProfileTrades.clear();
  const available = new Set(admin.getTradeOptionList().map(t => t.name));
  (Array.isArray(d.trades) ? d.trades : []).forEach(n => {
    if (typeof n === 'string' && available.has(n)) selectedProfileTrades.add(n);
  });
  renderProfileTrades();
  if (profileAddress) profileAddress.value = d.address || '';
  if (profileAddressDetail) profileAddressDetail.value = '';
  setProfileMsg('', '');
  initialProfileJson = JSON.stringify(captureProfileForm());
}
async function openProfileSheet() {
  if (!profileSheet || !currentUser) return false;
  let d = currentUserProfile || {};
  try {
    const snap = await getDoc(doc(db, 'users', currentUser.uid));
    if (snap.exists()) {
      d = snap.data() || {};
      currentUserProfile = d;
    }
  } catch (_) {}
  fillProfileForm(d);
  profileSheet.classList.add('open');
  if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
  if (themeSheetEl) themeSheetEl.classList.remove('open');
  if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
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
if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('profileSheet', attemptCloseProfileSheet);

async function saveProfile() {
  if (profileBusy || !currentUser) return;
  if (!profileSheet || !profileSheet.classList.contains('open')) return;
  const f = captureProfileForm();
  if (JSON.stringify(f) === initialProfileJson) {
    showSyncToast('바뀐 내용이 없어요.');
    forceCloseProfileSheet();
    return;
  }
  if (!f.name) {
    setProfileMsg('이름을 입력해 주세요.', 'err');
    if (profileName) profileName.focus();
    return;
  }
  if (!f.phone) {
    setProfileMsg('전화번호를 입력해 주세요.', 'err');
    if (profilePhone) profilePhone.focus();
    return;
  }
  if (currentUserRole === 'worker' && admin.getTradeOptionList().length > 0 && f.trades.length === 0) {
    setProfileMsg('담당 공정을 하나 이상 선택해 주세요.', 'err');
    return;
  }
  if (!window.confirm('변경된 개인정보를 저장할까요?')) return;
  profileBusy = true;
  if (profileSaveBtn) { profileSaveBtn.disabled = true; profileSaveBtn.textContent = '저장 중…'; }
  setProfileMsg('저장하는 중이에요…', '');
  try {
    const uid = currentUser.uid;
    const address = combineProfileAddress(f.address, f.addressDetail);
    // 본인이 바꿀 수 있는 항목만 명시적으로 저장한다.
    // role · disabled · ownerId · inviteCode · email · createdAt 같은 권한·계정 필드는 절대 포함하지 않는다.
    const payload = {
      name: f.name,
      phone: f.phone,
      address,
      updatedAt: serverTimestamp()
    };
    if (currentUserRole === 'staff' || currentUserRole === 'owner') payload.position = f.position;
    if (currentUserRole === 'worker') payload.trades = f.trades.slice();
    await setDoc(doc(db, 'users', uid), payload, { merge: true });
    try {
      if (currentUser.displayName !== f.name) await updateProfile(currentUser, { displayName: f.name });
    } catch (_) {}
    currentUserProfile = { ...(currentUserProfile || {}), name: f.name, phone: f.phone, address };
    if (currentUserRole === 'staff' || currentUserRole === 'owner') currentUserProfile.position = f.position;
    if (currentUserRole === 'worker') currentUserProfile.trades = f.trades.slice();
    renderAccountText(f.name, currentRoleLabel || '회원');
    refreshStaffUI();
    profileBusy = false;
    if (profileSaveBtn) { profileSaveBtn.disabled = false; profileSaveBtn.textContent = '저장'; }
    forceCloseProfileSheet();
    showSyncToast('개인정보를 저장했어요.');
  } catch (err) {
    profileBusy = false;
    if (profileSaveBtn) { profileSaveBtn.disabled = false; profileSaveBtn.textContent = '저장'; }
    const code = (err && err.code) || '';
    setProfileMsg(
      code === 'permission-denied'
        ? '권한 문제로 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.'
        : '저장에 실패했어요. 잠시 뒤 다시 시도해 주세요.',
      'err'
    );
  }
}
if (openProfileSheetBtn) {
  openProfileSheetBtn.addEventListener('click', () => { openProfileSheet(); });
}
if (profileCloseBtn) profileCloseBtn.addEventListener('click', attemptCloseProfileSheet);
if (profileSaveBtn) profileSaveBtn.addEventListener('click', saveProfile);
if (profileSheet) {
  profileSheet.addEventListener('click', (e) => { if (e.target === profileSheet) attemptCloseProfileSheet(); });
}
[profileName, profilePhone, profilePosition, profileAddressDetail].forEach((inp) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveProfile(); }
  });
  inp.addEventListener('input', () => setProfileMsg('', ''));
});
function openProfileAddressSearch() {
  if (!window.daum || !window.daum.Postcode) {
    setProfileMsg('주소 검색 창을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
    return;
  }
  openAddressSearch(profileAddress, profileAddressDetail);
}
if (profileAddress) profileAddress.addEventListener('click', openProfileAddressSearch);
if (profileAddressBtn) profileAddressBtn.addEventListener('click', openProfileAddressSearch);

// URL 초대 코드(?invite=CODE) 확인
(async () => {
  try {
    const params = new URLSearchParams(location.search);
    const code = (params.get('invite') || sessionStorage.getItem(INVITE_KEY) || '').trim().toUpperCase();
    if (!code) return;
    sessionStorage.setItem(INVITE_KEY, code);
    const snap = await getDoc(doc(db, 'invites', code));
    if (snap.exists() && snap.data().active !== false && snap.data().ownerId) {
      pendingInvite = { code, ownerId: snap.data().ownerId, team: snap.data().team || 'staff' };
      if (signupRoleSel) {
        signupRoleSel.value = pendingInvite.team === 'worker' ? 'worker' : 'staff';
        signupRoleSel.dispatchEvent(new Event('change'));
      }
      tabSignup.click();
      const label = pendingInvite.team === 'worker' ? '시공팀' : '인테리어팀(직원)';
      showAuthMsg(`사장님 초대로 ${label} 가입 중이에요! 가입하면 자동으로 연결됩니다.`, 'ok');
    }
  } catch (_) {}
})();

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
  const syncSignupRoleFields = () => {
    const isWorker = signupRoleSel.value === 'worker';
    const showPos = !isWorker;
    signupTradesWrap.style.display = isWorker ? '' : 'none';
    if (signupPositionWrap) signupPositionWrap.style.display = showPos ? '' : 'none';
    if (isWorker) admin.renderSignupTradeChips();
  };
  signupRoleSel.addEventListener('change', syncSignupRoleFields);
  syncSignupRoleFields();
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

// 이메일 가입 중에는 회원 정보 저장이 끝난 뒤에 로그인 처리를 이어 간다.
// 먼저 이어 가면 서버가 아직 권한을 몰라 회사 일정표 요청을 거절하고, 앱을 다시 열 때까지 비어 보인다.
let signupSaving = null;
signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAuthMsg();
  const name = document.getElementById('signupName').value.trim();
  const role = resolveSignupRole(document.getElementById('signupRole').value);
  const position = role === 'staff' ? (document.getElementById('signupPosition')?.value || '').trim() : '';
  const phone = document.getElementById('signupPhone').value.trim();
  const baseAddr = document.getElementById('signupAddress').value.trim();
  const detailAddr = (document.getElementById('signupAddressDetail')?.value || '').trim();
  const address = detailAddr ? `${baseAddr} ${detailAddr}` : baseAddr;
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
  let signupDone = () => {};
  signupSaving = new Promise((resolve) => { signupDone = resolve; });
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    try { await updateProfile(cred.user, { displayName: name }); } catch (_) {}
    const ownerId = pendingInvite ? pendingInvite.ownerId : null;
    try {
      await setDoc(doc(db, 'users', cred.user.uid), {
        name,
        role,
        position,
        ownerId,
        inviteCode: pendingInvite ? pendingInvite.code : null,
        phone,
        address,
        trades,
        email,
        createdAt: serverTimestamp()
      });
      sessionStorage.removeItem(INVITE_KEY);
      pendingInvite = null;
    } catch (_) {} // 저장에 실패하면 가입 정보 창이 다시 뜨므로 초대 정보는 남겨 둔다.
  } catch (err) {
    showAuthMsg(krError(err), 'err');
  } finally {
    signupSaving = null;
    signupDone();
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
  if (!window.confirm('로그아웃할까요?')) return;
  forceCloseProfileSheet();
  // 직전 0.5초 안에 바꾼 내용이 서버에 올라가기 전에 로그아웃되면 사라질 수 있어 먼저 마저 올린다.
  logoutBtn.disabled = true;
  try { await flushBeforeLogout(); } catch (_) {}
  const unsaved = dirtyKeys.size > 0;
  if (unsaved && !window.confirm('아직 서버에 저장하지 못한 수정이 있어요.\n\n지금 로그아웃하면 그 수정만 이 기기에 보관하고, 이 기기에서 같은 계정으로 다시 로그인하면 이어서 저장해요. 로그아웃할까요?')) {
    logoutBtn.disabled = false;
    return;
  }
  try { await signOut(auth); } catch (_) {}
  logoutBtn.disabled = false;
});

// 카카오(다음) 주소 검색 팝업 연결 (이메일 회원가입 + 구글 추가정보 공용)
const postcodeOverlay = document.getElementById('postcodeOverlay');
const postcodeEmbed = document.getElementById('postcodeEmbed');
const postcodeCloseBtn = document.getElementById('postcodeCloseBtn');

function openAddressSearch(targetInput, detailInput) {
  if (!window.daum || !window.daum.Postcode || !postcodeOverlay || !postcodeEmbed) {
    showAuthMsg('주소 검색 창을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
    return;
  }
  postcodeEmbed.innerHTML = '';
  postcodeOverlay.classList.add('open');
  new window.daum.Postcode({
    oncomplete(data) {
      const road = data.roadAddress || data.jibunAddress || '';
      const extra = data.buildingName ? ` (${data.buildingName})` : '';
      targetInput.value = road + extra;
      postcodeOverlay.classList.remove('open');
      if (detailInput) detailInput.focus();
    },
    width: '100%',
    height: '420px'
  }).embed(postcodeEmbed);
}

if (postcodeCloseBtn && postcodeOverlay) {
  postcodeCloseBtn.addEventListener('click', () => postcodeOverlay.classList.remove('open'));
}
if (postcodeOverlay) {
  postcodeOverlay.addEventListener('click', (e) => {
    if (e.target === postcodeOverlay) postcodeOverlay.classList.remove('open');
  });
}

const signupAddrInput = document.getElementById('signupAddress');
const signupAddrBtn = document.getElementById('signupAddressBtn');
const signupAddrDetail = document.getElementById('signupAddressDetail');
if (signupAddrInput) signupAddrInput.addEventListener('click', () => openAddressSearch(signupAddrInput, signupAddrDetail));
if (signupAddrBtn) signupAddrBtn.addEventListener('click', () => openAddressSearch(signupAddrInput, signupAddrDetail));

const spAddrInput = document.getElementById('spAddress');
const spAddrBtn = document.getElementById('spAddressBtn');
const spAddrDetail = document.getElementById('spAddressDetail');
if (spAddrInput) spAddrInput.addEventListener('click', () => openAddressSearch(spAddrInput, spAddrDetail));
if (spAddrBtn) spAddrBtn.addEventListener('click', () => openAddressSearch(spAddrInput, spAddrDetail));

const newAddrInput = document.getElementById('newAddress');
const newAddrBtn = document.getElementById('newAddressBtn');
const newAddrDetail = document.getElementById('newAddressDetail');
if (newAddrInput) newAddrInput.addEventListener('click', () => openAddressSearch(newAddrInput, newAddrDetail));
if (newAddrBtn) newAddrBtn.addEventListener('click', () => openAddressSearch(newAddrInput, newAddrDetail));

const newStatusInput = document.getElementById('newStatus');
const newStatusPills = document.getElementById('newStatusPills');
if (newStatusPills && newStatusInput) {
  newStatusPills.querySelectorAll('.status-pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      newStatusPills.querySelectorAll('.status-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      newStatusInput.value = btn.dataset.val || 'pre';
    });
  });
}

// 간편 로그인 (구글 실제 작동 / 카카오·네이버 연동 준비 안내)
const googleLoginBtn = document.getElementById('googleLoginBtn');
const kakaoLoginBtn = document.getElementById('kakaoLoginBtn');
const naverLoginBtn = document.getElementById('naverLoginBtn');
const emailToggleBtn = document.getElementById('emailToggleBtn');
const emailBackBtn = document.getElementById('emailBackBtn');
const socialQuickMenu = document.getElementById('socialQuickMenu');
const emailAuthSection = document.getElementById('emailAuthSection');

if (emailToggleBtn && socialQuickMenu && emailAuthSection) {
  emailToggleBtn.addEventListener('click', () => {
    clearAuthMsg();
    socialQuickMenu.style.display = 'none';
    emailAuthSection.style.display = 'block';
  });
}
if (emailBackBtn && socialQuickMenu && emailAuthSection) {
  emailBackBtn.addEventListener('click', () => {
    clearAuthMsg();
    emailAuthSection.style.display = 'none';
    socialQuickMenu.style.display = 'flex';
  });
}
const socialProfileSheet = document.getElementById('socialProfileSheet');
const socialProfileForm = document.getElementById('socialProfileForm');
const spName = document.getElementById('spName');
const spRole = document.getElementById('spRole');
const spPhone = document.getElementById('spPhone');
const spAddress = document.getElementById('spAddress');
const spMsg = document.getElementById('spMsg');
let pendingSocialUser = null;

if (googleLoginBtn) {
  googleLoginBtn.addEventListener('click', async () => {
    clearAuthMsg();
    googleLoginBtn.disabled = true;
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err && err.code) || '';
      if (code === 'auth/popup-closed-by-user') {
        showAuthMsg('구글 로그인 창이 닫혔어요. 다시 눌러 주세요.', 'err');
      } else if (code === 'auth/popup-blocked') {
        showAuthMsg('팝업이 차단됐어요. 브라우저 팝업 허용 후 다시 눌러 주세요.', 'err');
      } else {
        showAuthMsg(krError(err), 'err');
      }
    } finally {
      googleLoginBtn.disabled = false;
    }
  });
}
if (kakaoLoginBtn) {
  kakaoLoginBtn.addEventListener('click', () => {
    showAuthMsg('카카오 로그인은 카카오 개발자 앱 등록을 마친 뒤 바로 켜 드려요! 지금은 구글 또는 이메일 로그인을 이용해 주세요.', 'ok');
  });
}
if (naverLoginBtn) {
  naverLoginBtn.addEventListener('click', () => {
    showAuthMsg('네이버 로그인은 네이버 개발자 앱 등록을 마친 뒤 바로 켜 드려요! 지금은 구글 또는 이메일 로그인을 이용해 주세요.', 'ok');
  });
}
if (socialProfileForm) {
  socialProfileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingSocialUser) return;
    const u = pendingSocialUser;
    const name = spName.value.trim();
    const role = resolveSignupRole(spRole.value);
    const phone = spPhone.value.trim();
    const baseAddr = spAddress.value.trim();
    const detailAddr = (document.getElementById('spAddressDetail')?.value || '').trim();
    const address = detailAddr ? `${baseAddr} ${detailAddr}` : baseAddr;
    const ownerId = pendingInvite ? pendingInvite.ownerId : null;
    try {
      // 이미 가입 정보가 있는 계정(기존 관리자 등)의 권한을 덮어쓰지 않는다.
      const existing = await getDoc(doc(db, 'users', u.uid));
      if (existing.exists()) {
        location.reload();
        return;
      }
      await setDoc(doc(db, 'users', u.uid), {
        name,
        role,
        ownerId,
        inviteCode: pendingInvite ? pendingInvite.code : null,
        phone,
        address,
        trades: [],
        email: u.email || '',
        createdAt: serverTimestamp()
      }, { merge: true });
      sessionStorage.removeItem(INVITE_KEY);
      pendingInvite = null;
      pendingSocialUser = null;
      socialProfileSheet.classList.remove('open');
      location.reload();
    } catch (_) {
      spMsg.textContent = '저장에 실패했어요. 잠시 뒤 다시 시도해 주세요.';
      spMsg.className = 'auth-msg err';
    }
  });
}

onAuthStateChanged(auth, async (user) => {
  window.MM_AUTH_ACTIVE = !!user;
  try { window.dispatchEvent(new Event('storage')); } catch (_) {}
  if (!user) {
    try { localStorage.removeItem('mm_signed_in'); } catch (_) {}
    revealGate();
    currentUser = null;
    currentUserProfile = null;
    currentUserRole = '';
    currentRoleLabel = '';
    currentUserEmail = '';
    selectedProfileTrades.clear();
    forceCloseProfileSheet();
    // 명단 감시를 먼저 멈춰야, 비운 뒤에 직원 명단이 다시 저장되지 않는다.
    admin.setSession(null, null);
    startWorkspaceSync(null);
    stopPendingLinkWatch();
    syncRoleUi('', false);
    if (typeof window.MM_CLOSE_ALL_MODALS === 'function') window.MM_CLOSE_ALL_MODALS();
    if (appMainWrap) appMainWrap.style.display = 'none';
    gate.style.display = 'flex';
    accountBar.style.display = 'none';
    notifyAuthSession();
    refreshStaffUI();
    return;
  }
  let displayName = user.displayName || user.email;
  let role = '';
  let roleLabel = '';
  let ownerId = null;
  let isDisabled = false;
  let hasProfile = false;
  let profileLoadFailed = false;
  currentUser = user;
  currentUserEmail = user.email || '';
  if (signupSaving) await signupSaving;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      hasProfile = true;
      const d = snap.data();
      currentUserProfile = d || {};
      if (d.disabled === true) isDisabled = true;
      if (d.name) displayName = d.name;
      if (d.role) {
        role = d.role;
        if (ROLE_LABEL[d.role]) roleLabel = ROLE_LABEL[d.role];
      }
      if (d.ownerId) ownerId = d.ownerId;
      else if (d.role === 'owner') ownerId = user.uid;
    }
  } catch (_) { profileLoadFailed = true; }
  // 회원 정보를 못 읽은 것과 가입 정보가 없는 것은 다르다. 기존 회원에게 가입 창을 띄우지 않는다.
  if (profileLoadFailed && !hasProfile) {
    revealGate();
    showAuthMsg('회원 정보를 불러오지 못했어요. 인터넷 연결을 확인하고 화면을 새로고침해 주세요.', 'err');
    return;
  }
  currentUserRole = role;
  currentRoleLabel = roleLabel;
  syncRoleUi(role, false);
  if (!hasProfile && socialProfileSheet) {
    revealGate();
    pendingSocialUser = user;
    spName.value = user.displayName || '';
    if (pendingInvite) {
      spRole.value = pendingInvite.team === 'worker' ? 'worker' : 'staff';
      spRole.disabled = true;
    } else {
      spRole.disabled = false;
    }
    socialProfileSheet.classList.add('open');
    return;
  }
  if (isDisabled) {
    try { await signOut(auth); } catch (_) {}
    showAuthMsg('관리자에 의해 이용이 중지(탈퇴)된 계정이에요.', 'err');
    return;
  }
  if (!ownerId && pendingInvite && pendingInvite.ownerId) {
    ownerId = pendingInvite.ownerId;
    try {
      await setDoc(doc(db, 'users', user.uid), { ownerId, inviteCode: pendingInvite.code }, { merge: true });
      sessionStorage.removeItem(INVITE_KEY);
      pendingInvite = null;
    } catch (_) {}
  }
  const linkPending = role !== 'owner' && !ownerId;
  admin.setSession(user, role, ownerId);
  startWorkspaceSync(ownerId);
  syncRoleUi(role, linkPending);
  if (linkPending) watchPendingLink(user);
  else stopPendingLinkWatch();
  renderAccountText(displayName, roleLabel);
  accountBar.style.display = 'flex';
  if (appMainWrap) appMainWrap.style.display = '';
  gate.style.display = 'none';
  revealGate();
  try { localStorage.setItem('mm_signed_in', '1'); } catch (_) {}
  if (typeof window.MM_SCROLL_GANTT_TODAY === 'function') {
    requestAnimationFrame(() => window.MM_SCROLL_GANTT_TODAY());
  }
  notifyAuthSession();
  refreshStaffUI();
});
