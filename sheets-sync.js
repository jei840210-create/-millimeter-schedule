// 구글 시트 양방향 연동 (관리자 전용 · 설정 창 안 '구글 시트 연동' 칸)
// ---------------------------------------------------------------------------
// · 실제 회사 자료(현장·금액·주소·시트 ID·Apps Script 주소·토큰)는 이 공개 저장소 파일에 없습니다.
//   연결 주소와 토큰은 파이어베이스 Firestore 의 settings/sheetsSync 문서(관리자만 읽기/쓰기)에만 저장합니다.
// · 시트 쪽 다리는 Google Apps Script(Code.gs)이고, 여기서는 그 웹 앱 주소로 JSON 요청을 보냅니다.
// · 앱의 localStorage 자료 모델(site:<id>, custom_site_ids, gantt_memos 등)과
//   시트의 깔끔한 표(현장목록·공정일정·직원일정) 사이를 바꿔 주고, 양방향 맞추기 때 더 최근에 고친 쪽을 골라요.
import { getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const CFG_DOC_ID = 'sheetsSync';
const META_KEY = 'mm_sheets_sync_meta';       // 이 기기에만 남는 마지막 동기화 기준(동기화 키 아님)
const REQUEST_TIMEOUT_MS = 90000;            // 막대 탭을 다시 그리는 데 시간이 걸릴 수 있다
const AUTO_SYNC_MS = 60000;

const SITE_HEAD = ['site_id', 'name', 'brand', 'year', 'status', 'manager', 'period', 'totalAmount', 'deposit', 'midPay', 'balance', 'paidStage', 'address', 'note', 'updated_at'];
const STEP_HEAD = ['site_id', 'site_name', 'trade', 'worker', 'date', 'days', 'rate', 'status', 'memo', 'updated_at'];
const MEMO_HEAD = ['memo_id', 'row_label', 'date', 'text', 'updated_at'];

const SITE_STATUS_KO = { pre: '계약 전', plan: '계약 전', contracted: '계약 완료', active: '진행 중', past: '완료' };
const SITE_STATUS_CODE = { '계약 전': 'pre', '계약 완료': 'contracted', '진행 중': 'active', '완료': 'past' };
const STEP_STATUS_KO = { wait: '대기', confirm: '확인', ready: '준비 완료', done: '작업 완료' };
const STEP_STATUS_CODE = { '대기': 'wait', '확인': 'confirm', '준비 완료': 'ready', '작업 완료': 'done' };
// 직원일정 줄 이름: 앱이 쓰는 가입 직원 명단(localStorage['staff_roster'] · MM_GET_STAFF_ROSTER)을 그대로 쓴다.
// 아직 가입하지 않은 이름(장세미·전달사항·설계팀·결제일 등)도 줄 이름을 바꾸지 않고 보존한다.
const MEMO_ROW_KEY = '비고';
// 직원 줄 아래, 비고 위의 고정 메모 줄. 시트에서도 같은 줄 이름(row_label)으로 왕복한다.
const FIXED_MEMO_ROWS = ['결제일', '설계팀'];
function stripFixedMemoPrefix(label, text) {
  if (FIXED_MEMO_ROWS.indexOf(label) < 0) return String(text || '');
  const escName = String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(text || '').trim().replace(new RegExp('^\\[' + escName + '\\]\\s*'), '');
}
const STAFF_COLOR_PALETTE = [
  '#7C3AED', '#0891B2', '#DB2777', '#059669', '#0284C7',
  '#DC2626', '#65A30D', '#4F46E5', '#0D9488', '#9333EA', '#B45309', '#1D4ED8'
];
const STAFF_FIXED_COLORS = { '비고': '#0F766E', '정인용': '#2563EB', '김기열': '#D97706' };
function staffColorForLabel(name) {
  const key = String(name || '').trim();
  if (!key) return STAFF_FIXED_COLORS[MEMO_ROW_KEY];
  if (STAFF_FIXED_COLORS[key]) return STAFF_FIXED_COLORS[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STAFF_COLOR_PALETTE[h % STAFF_COLOR_PALETTE.length];
}

class UserError extends Error {}

// ── 화면 요소 ──────────────────────────────────────────────
const els = {
  divider: document.getElementById('sheetsSyncDivider'),
  section: document.getElementById('sheetsSyncSection'),
  url: document.getElementById('sheetsSyncUrl'),
  token: document.getElementById('sheetsSyncToken'),
  save: document.getElementById('sheetsSyncSaveBtn'),
  ping: document.getElementById('sheetsSyncPingBtn'),
  pull: document.getElementById('sheetsSyncPullBtn'),
  push: document.getElementById('sheetsSyncPushBtn'),
  merge: document.getElementById('sheetsSyncMergeBtn'),
  diff: document.getElementById('sheetsSyncDiffBtn'),
  diffBox: document.getElementById('sheetsSyncDiff'),
  auto: document.getElementById('sheetsSyncAuto'),
  status: document.getElementById('sheetsSyncStatus'),
  last: document.getElementById('sheetsSyncLast')
};

let db = null;
function getDb() {
  if (db) return db;
  try { db = getFirestore(getApp()); } catch (_) { db = null; }
  return db;
}
function getSession() {
  try {
    if (typeof window.MM_GET_SESSION === 'function') return window.MM_GET_SESSION() || {};
  } catch (_) {}
  return {};
}

let config = { url: '', token: '', autoSync: false, lastSyncedAt: '' };
let configLoaded = false;
let configLoading = null;
let busy = false;
let autoTimer = null;
let applyingSheet = false;

// ── 상태 문구 ───────────────────────────────────────────────
function setStatus(text, kind) {
  if (!els.status) return;
  els.status.textContent = text || '';
  els.status.className = 'sheets-sync-status' + (kind ? ' ' + kind : '');
}
function updateLastText() {
  if (!els.last) return;
  els.last.textContent = config.lastSyncedAt
    ? '마지막으로 맞춘 시각: ' + formatLocalTime(config.lastSyncedAt)
    : '아직 시트와 맞춘 적이 없어요.';
}
function formatLocalTime(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return String(iso);
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function setBusy(on) {
  busy = !!on;
  [els.save, els.ping, els.pull, els.push, els.merge, els.diff].forEach(b => { if (b) b.disabled = busy; });
}

// ── 설정 저장소(파이어베이스 · 관리자만) ─────────────────────
function cfgRef() {
  const d = getDb();
  if (!d) throw new UserError('파이어베이스 연결을 찾지 못했어요. 앱을 새로고침한 뒤 다시 시도해 주세요.');
  return doc(d, 'settings', CFG_DOC_ID);
}
async function loadConfig(force) {
  if (configLoaded && !force) return config;
  if (configLoading && !force) return configLoading;
  const s = getSession();
  if (s.role !== 'owner' || !s.uid) return config;
  configLoading = (async () => {
    try {
      const snap = await getDoc(cfgRef());
      if (snap.exists()) {
        const d = snap.data() || {};
        config = {
          url: String(d.url || ''),
          token: String(d.token || ''),
          autoSync: d.autoSync === true,
          lastSyncedAt: String(d.lastSyncedAt || '')
        };
      }
      configLoaded = true;
      fillConfigInputs();
      updateLastText();
      updateAutoTimer();
      return config;
    } catch (err) {
      const code = (err && err.code) || '';
      if (code === 'permission-denied') {
        setStatus('관리자 전용 보안 규칙(settings/sheetsSync)이 아직 없어요. 설치안내.md 의 규칙을 넣은 뒤 다시 열어 주세요.', 'err');
      } else {
        setStatus('연동 설정을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.', 'err');
      }
      return config;
    } finally {
      configLoading = null;
    }
  })();
  return configLoading;
}
function fillConfigInputs() {
  if (els.url) els.url.value = config.url || '';
  if (els.token) els.token.value = config.token || '';
  if (els.auto) els.auto.checked = config.autoSync === true;
}
function normalizeUrl(u) {
  return String(u || '').trim();
}
function isValidScriptUrl(u) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/(exec|dev)$/.test(u);
}
async function saveConfig() {
  const s = getSession();
  if (s.role !== 'owner' || !s.uid) { setStatus('관리자 계정만 시트를 연결할 수 있어요.', 'err'); return; }
  const url = normalizeUrl(els.url && els.url.value);
  const token = String((els.token && els.token.value) || '').trim();
  const autoSync = !!(els.auto && els.auto.checked);
  if (url && !isValidScriptUrl(url)) {
    setStatus('시트 연결 주소가 올바르지 않아요. https://script.google.com/macros/s/…/exec 형태를 넣어 주세요.', 'err');
    return;
  }
  if (url && token.length < 16) {
    setStatus('연결 토큰이 너무 짧아요. setupSyncToken 실행 기록에 나온 긴 값을 그대로 넣어 주세요.', 'err');
    return;
  }
  setBusy(true);
  setStatus('저장하는 중이에요…', '');
  try {
    await setDoc(cfgRef(), { url, token, autoSync, updatedAt: serverTimestamp(), updatedBy: s.uid }, { merge: true });
    config = { ...config, url, token, autoSync };
    configLoaded = true;
    updateAutoTimer();
    setStatus(url && token ? '저장했어요. [연결 확인]을 눌러 연결을 시험해 보세요.' : '저장했어요.', 'ok');
  } catch (err) {
    const code = (err && err.code) || '';
    if (code === 'permission-denied') {
      setStatus('저장 권한이 없어요. 관리자 계정인지, settings/sheetsSync 보안 규칙이 있는지 확인해 주세요.', 'err');
    } else {
      setStatus('저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', 'err');
    }
  } finally {
    setBusy(false);
  }
}
async function markSynced(iso) {
  config = { ...config, lastSyncedAt: iso };
  updateLastText();
  try {
    const s = getSession();
    if (s.role === 'owner' && s.uid) {
      await setDoc(cfgRef(), { lastSyncedAt: iso, updatedBy: s.uid }, { merge: true });
    }
  } catch (_) { /* 마지막 시각 저장은 실패해도 동기화 결과는 유효 */ }
}

// ── 시트 서버(Apps Script 웹 앱) 호출 ─────────────────────────
async function callApi(payload) {
  const url = config.url;
  const token = config.token;
  if (!url || !token) throw new UserError('먼저 시트 연결 주소와 연결 토큰을 넣고 [저장]을 눌러 주세요.');
  let res;
  try {
    res = await Promise.race([
      fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token, ...payload })
      }),
      new Promise((_, reject) => setTimeout(() => reject(new UserError('시트 서버 응답이 느려서 멈췄어요(90초). 잠시 뒤 다시 눌러 주세요.')), REQUEST_TIMEOUT_MS))
    ]);
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError('시트 서버에 연결하지 못했어요. 인터넷 연결과 웹 앱 배포 주소를 확인해 주세요.');
  }
  let text = '';
  try { text = await res.text(); } catch (_) {}
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = null; }
  if (!data) {
    throw new UserError('시트 서버 응답을 읽지 못했어요. 웹 앱 배포의 액세스 권한이 "모든 사용자"인지, 주소가 /exec 로 끝나는지 확인해 주세요.');
  }
  if (data.ok !== true) {
    throw new UserError(data.message || '시트 서버가 요청을 거절했어요.');
  }
  return data;
}

// ── 앱 날짜 ↔ 시트 날짜(YYYY-MM-DD) ───────────────────────────
function pad2(n) { return String(n).padStart(2, '0'); }
function isoToMD(iso) {
  const p = String(iso).split('-');
  return `${Number(p[1])}/${Number(p[2])}`;
}
function addDaysIso(iso, add) {
  const p = String(iso).split('-').map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + add));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
function datesToAppDate(isoStart, days) {
  if (!isoStart) return '미정';
  const d = Math.max(1, Number(days) || 1);
  if (d <= 1) return isoToMD(isoStart);
  return `${isoToMD(isoStart)}~${isoToMD(addDaysIso(isoStart, d - 1))}`;
}
// app.js 의 expandDates 와 같은 규칙: "12/7", "12/7~12/9" → ISO 날짜 배열
function expandDates(dateStr, baseYear) {
  if (!dateStr || dateStr === '미정') return [];
  const s = String(dateStr).trim();
  const parts = s.split('~').map(x => x.trim());
  const parseMD = (token, fallbackMonth) => {
    if (/^\d{1,2}\/\d{1,2}$/.test(token)) {
      const [m, d] = token.split('/').map(Number);
      return { m, d };
    }
    if (/^\d{1,2}$/.test(token) && fallbackMonth) return { m: fallbackMonth, d: Number(token) };
    return null;
  };
  const start = parseMD(parts[0], null);
  if (!start) return [];
  const end = parts[1] ? parseMD(parts[1], start.m) : start;
  if (!end) return [];
  const y1 = Number(baseYear) || 2026;
  const d1 = new Date(Date.UTC(y1, start.m - 1, start.d));
  let y2 = y1;
  if (end.m < start.m) y2 = y1 + 1;
  const d2 = new Date(Date.UTC(y2, end.m - 1, end.d));
  const out = [];
  let cur = d1;
  let guard = 0;
  while (cur <= d2 && guard < 60) {
    out.push(`${cur.getUTCFullYear()}-${pad2(cur.getUTCMonth() + 1)}-${pad2(cur.getUTCDate())}`);
    cur = new Date(cur.getTime() + 86400000);
    guard++;
  }
  return out;
}
// app.js 의 expandStepDatesForSite 와 같은 규칙(연도 걸친 현장 기간 보정)
function expandStepDatesForSite(site, dateStr) {
  const baseYear = Number(site && site.year) || 2026;
  const raw = expandDates(dateStr, baseYear);
  if (!raw.length) return raw;
  const p = String((site && site.period) || '');
  const mCross = p.match(/(\d{4})\.(\d{1,2})\.\d{1,2}\s*~\s*(\d{4})\.(\d{1,2})\.\d{1,2}/);
  if (mCross && Number(mCross[3]) > Number(mCross[1])) {
    const startMonth = Number(mCross[2]);
    const stepMonth = Number(raw[0].slice(5, 7));
    if (stepMonth < startMonth) return expandDates(dateStr, Number(mCross[3]));
  }
  return raw;
}

// ── 행 정규화(시트·앱 양쪽 공통 모양) ─────────────────────────
const SITE_NUM = new Set(['year', 'totalAmount', 'deposit', 'midPay', 'balance']);
const STEP_NUM = new Set(['days', 'rate']);
function toNum(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(String(v).replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}
function normSiteStatus(v) {
  const s = String(v || '').trim();
  if (SITE_STATUS_KO[s]) return SITE_STATUS_KO[s];
  if (SITE_STATUS_CODE[s]) return s;
  return '진행 중';
}
function normStepStatus(v) {
  const s = String(v || '').trim();
  if (STEP_STATUS_KO[s]) return STEP_STATUS_KO[s];
  if (STEP_STATUS_CODE[s]) return s;
  return '대기';
}
function normSiteRow(o) {
  const r = {};
  SITE_HEAD.forEach(h => {
    if (SITE_NUM.has(h)) r[h] = toNum(o && o[h]);
    else r[h] = String((o && o[h]) !== undefined && o[h] !== null ? o[h] : '').trim();
  });
  r.status = normSiteStatus(r.status);
  return r;
}
function normStepRow(o) {
  const r = {};
  STEP_HEAD.forEach(h => {
    if (STEP_NUM.has(h)) r[h] = toNum(o && o[h]);
    else r[h] = String((o && o[h]) !== undefined && o[h] !== null ? o[h] : '').trim();
  });
  r.status = normStepStatus(r.status);
  if (r.days < 1) r.days = 1;
  return r;
}
function normMemoRow(o) {
  const r = {};
  MEMO_HEAD.forEach(h => { r[h] = String((o && o[h]) !== undefined && o[h] !== null ? o[h] : '').trim(); });
  return r;
}
function normalizePull(data) {
  const sites = (Array.isArray(data.sites) ? data.sites : []).map(normSiteRow).filter(r => r.site_id);
  const steps = (Array.isArray(data.steps) ? data.steps : []).map(normStepRow).filter(r => r.site_id && r.date);
  const staffMemos = (Array.isArray(data.staffMemos) ? data.staffMemos : []).map(normMemoRow)
    .filter(r => r.memo_id && localStorage.getItem('canceled:memo:' + r.memo_id) !== '1'); // 앱에서 지운 일정은 다시 들이지 않는다.
  return { sites, steps, staffMemos };
}

const isCanceledKey = id => localStorage.getItem('canceled:' + id) === '1';
/** 앱에서 지웠는데 시트에 아직 남은 현장·일정 번호 */
function pendingDeletes(raw) {
  const ids = (rows, key) => (Array.isArray(rows) ? rows : []).map(o => String((o && o[key]) || '').trim()).filter(Boolean);
  return {
    sites: ids(raw.sites, 'site_id').filter(isCanceledKey),
    memos: ids(raw.staffMemos, 'memo_id').filter(id => isCanceledKey('memo:' + id))
  };
}
function dropCanceledSites(snap) {
  return {
    ...snap,
    sites: snap.sites.filter(s => !isCanceledKey(s.site_id)),
    steps: snap.steps.filter(s => !isCanceledKey(s.site_id))
  };
}
/** 시트에서 지운 직원일정을 앱에서도 지운다. 그 뒤 앱에서 고친 일정은 남긴다. */
function applySheetMemoDeletes(ids, meta) {
  const gone = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!gone.size) return 0;
  const list = readJson('gantt_memos', []);
  if (!Array.isArray(list)) return 0;
  const keep = list.filter(m => {
    if (!m || !gone.has(String(m.id))) return true;
    const base = meta.memos[m.id];
    return !!base && base.sig !== sigMemo(localMemoToRow(m, ''));
  });
  if (keep.length !== list.length) localStorage.setItem('gantt_memos', JSON.stringify(keep));
  return list.length - keep.length;
}

// ── 앱 localStorage → 시트 행 ────────────────────────────────
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (_) { return fallback; }
}
function readCustomIds() {
  const ids = readJson('custom_site_ids', []);
  return Array.isArray(ids) ? ids.filter(x => typeof x === 'string' && x) : [];
}
function localEffectiveSite(id) {
  const raw = localStorage.getItem('site:' + id);
  if (!raw) return null;
  let base;
  try { base = JSON.parse(raw); } catch (_) { return null; }
  if (!base || typeof base !== 'object') return null;
  if (localStorage.getItem('canceled:' + id) === '1') return null;
  const meta = readJson('sitemeta:' + id, {}) || {};
  const merged = { ...base, ...meta };
  const note = localStorage.getItem('note:' + id);
  if (note !== null) merged.note = note;
  let deleted = new Set();
  const dRaw = localStorage.getItem('deletedsteps:' + id);
  if (dRaw) { try { deleted = new Set(JSON.parse(dRaw)); } catch (_) {} }
  const baseSteps = [];
  (Array.isArray(base.steps) ? base.steps : []).forEach((st, idx) => {
    if (deleted.has(idx)) return;
    let obj = { ...st };
    const r = localStorage.getItem(`step:${id}:${idx}`);
    if (r) { try { obj = { ...st, ...JSON.parse(r) }; } catch (_) {} }
    baseSteps.push(obj);
  });
  const customSteps = readJson('customsteps:' + id, []);
  const steps = [...baseSteps, ...(Array.isArray(customSteps) ? customSteps : [])];
  return { merged, steps };
}
// 앱 날짜에는 연도가 없다. 시트에서 온 공정은 시트 날짜(sheetDate)에 가장 가까운 해로 되돌린다.
function stepStartIso(iso, sheetDate) {
  const ref = Date.parse(sheetDate || '');
  if (isNaN(ref)) return iso;
  const y = Number(iso.slice(0, 4));
  return [y - 1, y, y + 1].map(n => n + iso.slice(4))
    .sort((a, b) => Math.abs(Date.parse(a) - ref) - Math.abs(Date.parse(b) - ref))[0];
}
function groupBy(rows, key) {
  const m = new Map();
  rows.forEach(r => {
    const k = r[key] || '';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  return m;
}
function localSiteToRows(id, eff, updatedAt) {
  const m = eff.merged;
  const siteRow = normSiteRow({
    site_id: id,
    name: m.name || '',
    brand: m.brand || '',
    year: m.year || 2026,
    status: SITE_STATUS_KO[m.status] || (SITE_STATUS_CODE[m.status] ? m.status : '진행 중'),
    manager: m.manager || '',
    period: m.period || '',
    totalAmount: m.totalAmount || 0,
    deposit: m.deposit || 0,
    midPay: m.midPay || 0,
    balance: m.balance || 0,
    paidStage: m.paidStage || '',
    address: m.address || '',
    note: m.note || '',
    updated_at: updatedAt
  });
  const stepRows = [];
  eff.steps.forEach(st => {
    const iso = expandStepDatesForSite(m, st.date);
    if (!iso.length) return;
    const days = Math.max(1, Number(st.days) || iso.length);
    stepRows.push(normStepRow({
      site_id: id,
      site_name: siteRow.name,
      trade: st.trade || '',
      worker: st.worker || '',
      date: stepStartIso(iso[0], st.sheetDate),
      days,
      rate: st.rate || 0,
      status: STEP_STATUS_KO[st.status] || (STEP_STATUS_CODE[st.status] ? st.status : '대기'),
      memo: st.memo || '',
      updated_at: updatedAt
    }));
  });
  return { siteRow, stepRows };
}
function appMemoText(m) {
  const title = String(m.title || '').trim();
  const memo = String(m.memo || '').trim();
  const extra = memo && memo.indexOf('시트 줄:') !== 0 ? memo : '';
  return [title, extra].filter(Boolean).join(' / ');
}
function memoRowLabel(m) {
  const owner = String(m && m.owner || '').trim();
  if (owner && owner !== MEMO_ROW_KEY) return owner;
  // 예전에 '비고' 줄로 가져온 메모(memo에 '시트 줄: 이름'이 남아 있음)도 원래 줄 이름을 살린다.
  const legacy = String(m && m.memo || '').trim().match(/^시트 줄:\s*(.+)$/);
  if (legacy && legacy[1].trim()) return legacy[1].trim();
  // 예전에 비고 줄에 '[결제일] …'·'[설계팀] …' 처럼 붙어 저장된 메모도 원래 고정 줄로 보낸다.
  const pfx = String(m && m.title || '').trim().match(/^\[([^\]]+)\]/);
  if (pfx && FIXED_MEMO_ROWS.indexOf(pfx[1].trim()) >= 0) return pfx[1].trim();
  return MEMO_ROW_KEY;
}
function localMemoToRow(m, updatedAt) {
  const label = memoRowLabel(m);
  return normMemoRow({
    memo_id: m.id,
    row_label: label,
    date: m.start || '',
    // 고정 줄 제목에 붙어 있던 [결제일]·[설계팀] 꼬리표는 시트로 내보낼 때 뗀다(중복 방지).
    text: stripFixedMemoPrefix(label, appMemoText(m)),
    updated_at: updatedAt
  });
}

// ── 내용 서명(updated_at 제외) ────────────────────────────────
function sigStep(r) {
  return JSON.stringify([r.trade, r.worker, r.date, Number(r.days) || 0, Number(r.rate) || 0, r.status, r.memo]);
}
function sigSite(siteRow, stepRows) {
  const fields = SITE_HEAD.filter(h => h !== 'updated_at').map(h => {
    return SITE_NUM.has(h) ? Number(siteRow[h]) || 0 : String(siteRow[h] || '');
  });
  const steps = stepRows.map(sigStep).sort();
  return JSON.stringify([fields, steps]);
}
function sigMemo(r) {
  // 줄 이름을 그대로 비교한다(가입 안 한 이름도 비고로 바꾸지 않고 보존).
  const label = String(r && r.row_label || '').trim() || MEMO_ROW_KEY;
  return JSON.stringify([label, r.date, r.text]);
}
function makeSnapshotSigs(sites, steps, memos) {
  const sBy = groupBy(steps, 'site_id');
  const siteSigs = {};
  sites.forEach(s => { siteSigs[s.site_id] = { sig: sigSite(s, sBy.get(s.site_id) || []), updated_at: s.updated_at || '' }; });
  const memoSigs = {};
  memos.forEach(m => { memoSigs[m.memo_id] = { sig: sigMemo(m), updated_at: m.updated_at || '' }; });
  return { sites: siteSigs, memos: memoSigs };
}
function workspaceOwner() { return window.MM_WORKSPACE_READY || ''; }
function readMeta() {
  const m = readJson(META_KEY, null);
  if (!m || typeof m !== 'object') return { sites: {}, memos: {} };
  // 같은 기기에서 다른 회사 일정표로 로그인했으면 이전 기준을 쓰지 않는다.
  if (m.ownerId && m.ownerId !== workspaceOwner()) return { sites: {}, memos: {} };
  return { sites: m.sites && typeof m.sites === 'object' ? m.sites : {}, memos: m.memos && typeof m.memos === 'object' ? m.memos : {} };
}
function writeMeta(snapshotSigs) {
  if (!workspaceOwner()) return; // 맞추는 사이에 로그아웃했으면 회사 자료를 기기에 남기지 않는다.
  try {
    localStorage.setItem(META_KEY, JSON.stringify({ savedAt: new Date().toISOString(), ownerId: workspaceOwner(), sites: snapshotSigs.sites || {}, memos: snapshotSigs.memos || {} }));
  } catch (_) {}
}

/**
 * 지금 이 기기의 앱 자료를 시트 행 모양으로 만든다.
 * 마지막으로 맞춘 기준(readMeta)과 내용이 같은 줄은 그때의 updated_at 을 유지하고,
 * 이 기기에서 바뀐 줄은 지금 시각을 updated_at 으로 붙인다.
 */
function buildLocalSnapshot(nowIso) {
  const now = nowIso || new Date().toISOString();
  const meta = readMeta();
  const ids = readCustomIds();
  const order = [];
  const siteRows = [];
  const allSteps = [];
  const seen = new Set();
  ids.forEach(id => {
    if (seen.has(id)) return;
    seen.add(id);
    const eff = localEffectiveSite(id);
    if (!eff) return;
    const probe = localSiteToRows(id, eff, now);
    const sig = sigSite(probe.siteRow, probe.stepRows);
    const base = meta.sites[id];
    const updatedAt = (base && base.sig === sig && base.updated_at) ? base.updated_at : now;
    probe.siteRow.updated_at = updatedAt;
    probe.stepRows.forEach(r => { r.updated_at = updatedAt; });
    order.push(id);
    siteRows.push(probe.siteRow);
    probe.stepRows.forEach(r => allSteps.push(r));
  });
  const memoList = readJson('gantt_memos', []);
  const memos = [];
  (Array.isArray(memoList) ? memoList : []).forEach(m => {
    if (!m || !m.id) return;
    const probe = localMemoToRow(m, now);
    if (!probe.memo_id || !probe.date) return;
    const base = meta.memos[m.id];
    probe.updated_at = (base && base.sig === sigMemo(probe) && base.updated_at) ? base.updated_at : now;
    memos.push(probe);
  });
  return { sites: siteRows, steps: allSteps, staffMemos: memos, order };
}

// ── 시트 행 → 앱 localStorage ────────────────────────────────
function siteRowToAppObj(r, steps) {
  return {
    id: r.site_id,
    name: r.name,
    brand: r.brand,
    year: Number(r.year) || 2026,
    status: SITE_STATUS_CODE[r.status] || 'active',
    manager: r.manager,
    period: r.period,
    totalAmount: Number(r.totalAmount) || 0,
    deposit: Number(r.deposit) || 0,
    midPay: Number(r.midPay) || 0,
    balance: Number(r.balance) || 0,
    paidStage: r.paidStage,
    address: r.address,
    note: r.note,
    updated_at: r.updated_at,
    steps: steps.map(st => ({
      trade: st.trade,
      worker: st.worker,
      date: datesToAppDate(st.date, st.days),
      days: Math.max(1, Number(st.days) || 1),
      rate: Number(st.rate) || 0,
      status: STEP_STATUS_CODE[st.status] || 'wait',
      memo: st.memo,
      updated_at: st.updated_at
    }))
  };
}
/** 시트 공정 줄마다 같은 공정으로 볼 앱 공정(existing)의 번호를 찾는다. 없으면 -1. */
function matchSteps(rows, existing) {
  const result = rows.map(() => -1);
  const used = new Set();
  const start = st => String(st.date || '').split('~')[0].trim();
  const rules = [
    (r, st) => r.trade === st.trade && r.worker === (st.worker || '') && isoToMD(r.date) === start(st),
    (r, st) => r.trade === st.trade && r.worker === (st.worker || ''),
    (r, st) => r.trade === st.trade && isDated(st),
    (r, st) => r.worker === (st.worker || '') && isoToMD(r.date) === start(st)
  ];
  rules.forEach(rule => rows.forEach((r, i) => {
    if (result[i] >= 0) return;
    const hit = existing.findIndex((st, j) => !used.has(j) && rule(r, st));
    if (hit >= 0) { result[i] = hit; used.add(hit); }
  }));
  return result;
}
function isDated(st) { return expandDates(st.date, 2026).length > 0; }
/**
 * 시트 현장 한 곳을 앱에 쓴다. 시트에 칸이 없는 정보(고객 정보·좌표·공정 색 등)와
 * 날짜가 미정이라 시트에 없는 공정은 그대로 두고, 공정 번호·cid 도 유지한다(시공팀 일감 연결용).
 */
function writeSiteFromSheet(siteRow, stepRows) {
  const id = siteRow.site_id;
  if (localStorage.getItem('canceled:' + id) === '1') return; // 앱에서 삭제한 현장은 건드리지 않는다.
  const obj = siteRowToAppObj(siteRow, stepRows);
  obj.steps.forEach((st, i) => { st.sheetDate = stepRows[i].date; });
  const eff = localEffectiveSite(id);
  if (!eff) {
    clearSiteOverrides(id);
    localStorage.setItem('site:' + id, JSON.stringify(obj));
    return;
  }
  const base = readJson('site:' + id, {});
  const baseSteps = Array.isArray(base.steps) ? base.steps : [];
  const deleted = new Set(readJson('deletedsteps:' + id, []) || []);
  const liveIdx = baseSteps.map((_, i) => i).filter(i => !deleted.has(i));
  const matched = matchSteps(stepRows, eff.steps);
  const rowOf = new Map();
  matched.forEach((j, i) => { if (j >= 0) rowOf.set(j, i); });
  const combine = (old, next) => {
    const out = { ...old, ...next };
    if (old.trade !== next.trade) delete out.color;
    if (old.status !== next.status) out.updatedAt = Date.now();
    return out;
  };
  const nextBase = baseSteps.slice();
  const nextCustom = [];
  eff.steps.forEach((old, j) => {
    const isBase = j < liveIdx.length;
    if (rowOf.has(j)) {
      const st = combine(old, obj.steps[rowOf.get(j)]);
      if (isBase) nextBase[liveIdx[j]] = st; else nextCustom.push(st);
    } else if (!isDated(old)) {
      if (isBase) nextBase[liveIdx[j]] = old; else nextCustom.push(old);
    } else if (isBase) {
      deleted.add(liveIdx[j]); // 시트에서 지운 공정
    }
  });
  const stamp = Date.now();
  obj.steps.forEach((st, i) => {
    if (matched[i] < 0) nextCustom.push({ cid: `cs-${stamp}-${i}`, ...st });
  });
  const next = { ...eff.merged, ...obj, steps: nextBase };
  if (String(eff.merged.address || '') !== obj.address) { delete next.lat; delete next.lng; }
  clearSiteOverrides(id);
  localStorage.setItem('site:' + id, JSON.stringify(next));
  if (deleted.size) localStorage.setItem('deletedsteps:' + id, JSON.stringify(Array.from(deleted)));
  if (nextCustom.length) localStorage.setItem('customsteps:' + id, JSON.stringify(nextCustom));
}
function memoRowToAppObj(r) {
  if (!r || !r.memo_id || !r.date) return null;
  // 줄 이름(row_label)을 그대로 앱의 owner로 보존한다. 가입 전 이름은 앱에서 비고 줄에 [이름]으로 보이고,
  // 그 사람이 가입하면 바로 자기 줄로 옮겨 보인다.
  const label = String(r.row_label || '').trim() || MEMO_ROW_KEY;
  // 시트에는 막대 색 칸이 없다. 이 기기에 이미 저장된 같은 메모가 직접 고른 색(색·글씨만)을 갖고 있으면
  // 시트에서 다시 읽어 온 뒤에도 그 색을 그대로 살린다. 나머지 막대는 기본대로 '글씨만'이다.
  let prev = null;
  try {
    const cur = readJson('gantt_memos', []);
    prev = (Array.isArray(cur) ? cur : []).find(m => m && m.id === r.memo_id) || null;
  } catch (_) {}
  if (prev && sigMemo(localMemoToRow(prev, '')) === sigMemo(r)) return prev; // 바뀐 게 없으면 기간·상세까지 그대로 둔다.
  const text = stripFixedMemoPrefix(label, r.text || '');
  const sameText = !!prev && localMemoToRow(prev, '').text === text;
  // 시트에는 시작일만 있다. 여러 날 일정은 옮겨도 길이를 유지한다.
  const span = prev && prev.start && prev.end ? Math.max(0, Math.round((Date.parse(prev.end) - Date.parse(prev.start)) / 86400000) || 0) : 0;
  const keepColor = !!(prev && prev.colorExplicit === true && prev.color);
  return {
    id: r.memo_id,
    owner: label,
    title: sameText ? prev.title : text,
    start: r.date,
    end: addDaysIso(r.date, span),
    color: keepColor ? prev.color : 'none',
    colorExplicit: keepColor,
    memo: sameText ? (prev.memo || '') : ''
  };
}
function clearSiteOverrides(id) {
  ['sitemeta:', 'note:', 'deletedsteps:', 'customsteps:'].forEach(p => localStorage.removeItem(p + id));
  const prefix = 'step:' + id + ':';
  const hit = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf(prefix) === 0) hit.push(k);
  }
  hit.forEach(k => localStorage.removeItem(k));
}
function siteKeysInStorage() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf('site:') === 0) out.push(k.slice(5));
  }
  return out;
}
/**
 * 시트(또는 합친 결과)를 앱 localStorage에 반영한다.
 * onlySiteIds 를 주면 그 현장들만 다시 쓴다(양방향 맞추기에서 시트가 이긴 현장만 반영할 때).
 */
function applySnapshotToLocal(snap, opts) {
  opts = opts || {};
  const onlyIds = opts.onlySiteIds || null;
  const nextIds = snap.sites.map(s => s.site_id).filter(Boolean);
  const nextSet = new Set(nextIds);
  applyingSheet = true;
  try {
    if (!onlyIds) {
      const oldIds = new Set([...readCustomIds(), ...siteKeysInStorage()]);
      oldIds.forEach(id => {
        if (!nextSet.has(id)) {
          localStorage.removeItem('site:' + id);
          clearSiteOverrides(id);
        }
      });
    }
    localStorage.setItem('custom_site_ids', JSON.stringify(nextIds));
    const stepsBySite = groupBy(snap.steps, 'site_id');
    snap.sites.forEach(siteRow => {
      if (onlyIds && !onlyIds.has(siteRow.site_id)) return;
      writeSiteFromSheet(siteRow, stepsBySite.get(siteRow.site_id) || []);
    });
    const memos = snap.staffMemos.map(memoRowToAppObj).filter(Boolean);
    localStorage.setItem('gantt_memos', JSON.stringify(memos));
  } finally {
    applyingSheet = false;
  }
  try { window.dispatchEvent(new Event('storage')); } catch (_) {}
  try { if (typeof window.MM_SCROLL_GANTT_TODAY === 'function') window.MM_SCROLL_GANTT_TODAY(); } catch (_) {}
}

// ── 양방향 합치기 ─────────────────────────────────────────────
const SITE_SIG_HEAD = SITE_HEAD.filter(h => h !== 'updated_at');
/** 둘 중 늦은 시각. 기기 시계가 늦어도 시트가 '더 최신'이라며 거절하지 않게 한다. */
function laterIso(a, b) { return (Date.parse(b) || 0) > (Date.parse(a) || 0) ? b : a; }
/**
 * 앱과 시트가 같은 현장을 둘 다 고쳤을 때, 마지막으로 맞춘 내용(baseSig)을 기준으로 합친다.
 * 한쪽만 고친 칸·공정은 그대로 살리고, 같은 것을 둘 다 고쳤을 때만 앱 내용을 쓴다.
 */
function mergeBothSite(baseSig, lRow, lSteps, sRow, sSteps) {
  let base;
  try { base = JSON.parse(baseSig); } catch (_) { return null; }
  if (!Array.isArray(base) || !Array.isArray(base[0]) || !Array.isArray(base[1])) return null;
  const clash = [];
  const row = { ...sRow };
  SITE_SIG_HEAD.forEach((h, i) => {
    const val = r => SITE_NUM.has(h) ? Number(r[h]) || 0 : String(r[h] || '');
    if (val(lRow) === base[0][i]) return;
    if (val(sRow) !== base[0][i] && val(sRow) !== val(lRow)) clash.push(SITE_LABEL[h] || h);
    row[h] = lRow[h];
  });
  const minus = (list, other) => { // 여러 번 나오는 같은 공정은 개수까지 센다
    const rest = other.slice();
    return list.filter(x => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; });
  };
  const lSig = lSteps.map(sigStep), sSig = sSteps.map(sigStep);
  const lDel = minus(base[1], lSig), sDel = minus(base[1], sSig);
  const lAdd = minus(lSig, base[1]);
  let sAdd = minus(sSig, base[1]);
  // sig 순서: [공정, 작업자, 날짜, …]. 이름이 같은 것을 먼저, 없으면 같은 날·같은 작업자의 것을 고친 결과로 본다.
  const revisedOf = (b, list) => {
    const y = JSON.parse(b);
    const by = test => list.findIndex(a => test(JSON.parse(a)));
    const near = by(x => x[0] === y[0] && (x[1] === y[1] || x[2] === y[2]));
    return near >= 0 ? near : by(x => x[1] === y[1] && x[2] === y[2]);
  };
  // 같은 공정을 양쪽에서 다르게 고친 경우: 앱 것을 남긴다.
  const lAddLeft = lAdd.slice();
  const bothDel = lDel.filter(x => sDel.indexOf(x) >= 0);
  sAdd = minus(sAdd, lAdd); // 양쪽이 똑같이 고친 것은 한 번만
  bothDel.forEach(b => {
    const mine = revisedOf(b, lAddLeft);
    const theirs = revisedOf(b, sAdd);
    if (mine < 0 || theirs < 0) return;
    clash.push('공정 ' + JSON.parse(b)[0]);
    lAddLeft.splice(mine, 1);
    sAdd.splice(theirs, 1);
  });
  const want = minus(base[1], [...lDel, ...minus(sDel, lDel)]).concat(sAdd, lAdd);
  const pool = [...sSteps, ...lSteps];
  const steps = want.map(sig => ({ ...pool.find(st => sigStep(st) === sig), site_name: row.name })).filter(st => st.trade !== undefined);
  return { row, steps, clash };
}
function mergeBothMemo(baseSig, lRow, sRow) {
  let base;
  try { base = JSON.parse(baseSig); } catch (_) { return null; }
  const row = { ...sRow };
  let clash = false;
  ['row_label', 'date', 'text'].forEach((h, i) => {
    if (lRow[h] === base[i]) return;
    if (sRow[h] !== base[i] && sRow[h] !== lRow[h]) clash = true;
    row[h] = lRow[h];
  });
  return { row, clash };
}
function mergeSnapshots(sheet, local, meta, nowIso) {
  const now = nowIso || new Date().toISOString();
  const sheetSites = new Map(sheet.sites.map(s => [s.site_id, s]));
  const localSites = new Map(local.sites.map(s => [s.site_id, s]));
  const sheetSteps = groupBy(sheet.steps, 'site_id');
  const localSteps = groupBy(local.steps, 'site_id');
  const order = [];
  local.sites.forEach(s => order.push(s.site_id));
  sheet.sites.forEach(s => { if (!localSites.has(s.site_id)) order.push(s.site_id); });

  const outSites = [];
  const outSteps = [];
  const sheetWinnerIds = new Set();
  const localWinnerIds = new Set();
  const bothIds = new Set();
  const conflicts = [];
  let fromSheet = 0, fromLocal = 0, same = 0;

  order.forEach(id => {
    const sRow = sheetSites.get(id) || null;
    const lRow = localSites.get(id) || null;
    const sSteps = sRow ? (sheetSteps.get(id) || []) : [];
    const lSteps = lRow ? (localSteps.get(id) || []) : [];
    const b = meta.sites[id] || null;

    let winner = '';
    let both = null;
    if (lRow && !sRow) {
      winner = 'local';
    } else if (!lRow && sRow) {
      winner = 'sheet';
    } else {
      const sSig = sigSite(sRow, sSteps);
      const lSig = sigSite(lRow, lSteps);
      if (sSig === lSig) {
        winner = 'same';
      } else {
        const bSig = b ? b.sig : null;
        const localChanged = !bSig || lSig !== bSig;
        const sheetChanged = !bSig || sSig !== bSig;
        if (localChanged && !sheetChanged) {
          winner = 'local';
        } else if (!localChanged && sheetChanged) {
          winner = 'sheet';
        } else if (bSig && (both = mergeBothSite(bSig, lRow, lSteps, sRow, sSteps))) {
          winner = 'both';
          if (both.clash.length) {
            conflicts.push({ type: 'site', id, name: `${both.row.name}(${both.clash.join('·')})`, chosen: '앱', localAt: lRow.updated_at || '', sheetAt: sRow.updated_at || '' });
          }
        } else {
          const lt = Date.parse(lRow.updated_at) || 0;
          const st = Date.parse(sRow.updated_at) || 0;
          const useLocal = lt > st;
          winner = useLocal ? 'local' : 'sheet';
          conflicts.push({
            type: 'site', id, name: useLocal ? lRow.name : sRow.name,
            chosen: useLocal ? '앱' : '시트',
            localAt: lRow.updated_at || '', sheetAt: sRow.updated_at || ''
          });
        }
      }
    }
    if (winner === 'both') {
      const upd = laterIso(now, sRow.updated_at);
      outSites.push({ ...both.row, updated_at: upd });
      both.steps.forEach(st => outSteps.push({ ...st, updated_at: upd }));
      sheetWinnerIds.add(id);
      localWinnerIds.add(id);
      bothIds.add(id);
    } else if (winner === 'local') {
      const upd = laterIso(lRow.updated_at || now, sRow && sRow.updated_at);
      outSites.push({ ...lRow, updated_at: upd });
      lSteps.forEach(st => outSteps.push({ ...st, updated_at: upd }));
      localWinnerIds.add(id);
      fromLocal++;
    } else if (winner === 'sheet') {
      outSites.push({ ...sRow });
      sSteps.forEach(st => outSteps.push({ ...st }));
      sheetWinnerIds.add(id);
      fromSheet++;
    } else {
      outSites.push({ ...sRow });
      sSteps.forEach(st => outSteps.push({ ...st }));
      same++;
    }
  });

  // 직원일정 메모: memo_id 기준
  const sMemos = new Map(sheet.staffMemos.map(m => [m.memo_id, m]));
  const lMemos = new Map(local.staffMemos.map(m => [m.memo_id, m]));
  const memoOrder = [];
  local.staffMemos.forEach(m => memoOrder.push(m.memo_id));
  sheet.staffMemos.forEach(m => { if (!lMemos.has(m.memo_id)) memoOrder.push(m.memo_id); });
  const outMemos = [];
  let memosFromSheet = 0, memosFromLocal = 0, memosSame = 0;
  memoOrder.forEach(id => {
    const sRow = sMemos.get(id) || null;
    const lRow = lMemos.get(id) || null;
    const b = meta.memos[id] || null;
    let winner = '';
    if (lRow && !sRow) winner = 'local';
    else if (!lRow && sRow) winner = 'sheet';
    else if (sigMemo(lRow) === sigMemo(sRow)) winner = 'same';
    else {
      const bSig = b ? b.sig : null;
      const localChanged = !bSig || sigMemo(lRow) !== bSig;
      const sheetChanged = !bSig || sigMemo(sRow) !== bSig;
      if (localChanged && !sheetChanged) winner = 'local';
      else if (!localChanged && sheetChanged) winner = 'sheet';
      else if (bSig && mergeBothMemo(bSig, lRow, sRow)) {
        const m = mergeBothMemo(bSig, lRow, sRow);
        outMemos.push({ ...m.row, updated_at: laterIso(now, sRow.updated_at) });
        if (m.clash) conflicts.push({ type: 'memo', id, name: lRow.text || sRow.text || '', chosen: '앱', localAt: lRow.updated_at || '', sheetAt: sRow.updated_at || '' });
        memosFromLocal++;
        return;
      }
      else {
        const lt = Date.parse(lRow.updated_at) || 0;
        const st = Date.parse(sRow.updated_at) || 0;
        const useLocal = lt > st;
        winner = useLocal ? 'local' : 'sheet';
        conflicts.push({
          type: 'memo', id, name: lRow.text || sRow.text || '',
          chosen: useLocal ? '앱' : '시트',
          localAt: lRow.updated_at || '', sheetAt: sRow.updated_at || ''
        });
      }
    }
    if (winner === 'local') { outMemos.push({ ...lRow, updated_at: laterIso(lRow.updated_at || now, sRow && sRow.updated_at) }); memosFromLocal++; }
    else if (winner === 'sheet') { outMemos.push({ ...sRow }); memosFromSheet++; }
    else { outMemos.push({ ...sRow }); memosSame++; }
  });

  return {
    snapshot: { sites: outSites, steps: outSteps, staffMemos: outMemos },
    report: {
      fromSheet, fromLocal, same, conflicts,
      memosFromSheet, memosFromLocal, memosSame,
      sheetWinnerIds, localWinnerIds, bothIds
    }
  };
}

// ── 차이 보기(읽기만 함) ──────────────────────────────────────
const SITE_LABEL = {
  name: '현장명', brand: '브랜드', year: '연도', status: '상태', manager: '담당', period: '기간', totalAmount: '총액',
  deposit: '계약금', midPay: '중도금', balance: '잔금', paidStage: '입금 단계', address: '주소', note: '메모'
};
function stepText(r) {
  return [r.date, `${Number(r.days) || 1}일`, r.trade, r.worker, r.status, (Number(r.rate) || 0).toLocaleString('ko-KR') + '원', r.memo].filter(Boolean).join(' ');
}
function memoText(r) { return `${r.date} ${r.row_label || MEMO_ROW_KEY}: ${r.text}`; }
/** 앱과 시트의 차이를 글로 만든다. 앱·시트 어느 쪽에도 쓰지 않는다. */
function describeDiff(sheet, local, meta) {
  const isCanceled = id => localStorage.getItem('canceled:' + id) === '1';
  const lSites = new Map(local.sites.map(s => [s.site_id, s]));
  const sSites = new Map(sheet.sites.map(s => [s.site_id, s]));
  const lSteps = groupBy(local.steps, 'site_id');
  const sSteps = groupBy(sheet.steps, 'site_id');
  const { report } = mergeSnapshots(sheet, local, meta);
  const title = s => s.name || s.site_id;
  const onlyApp = local.sites.filter(s => !sSites.has(s.site_id)).map(s => '· ' + title(s));
  const onlySheetRows = sheet.sites.filter(s => !lSites.has(s.site_id));
  const onlySheet = onlySheetRows.filter(s => !isCanceled(s.site_id)).map(s => '· ' + title(s));
  const deletedInApp = onlySheetRows.filter(s => isCanceled(s.site_id)).map(s => '· ' + title(s));
  const changed = [];
  local.sites.forEach(l => {
    const s = sSites.get(l.site_id);
    if (!s) return;
    const ls = lSteps.get(l.site_id) || [];
    const ss = sSteps.get(l.site_id) || [];
    if (sigSite(l, ls) === sigSite(s, ss)) return;
    const lines = [`· ${title(l)} (맞추면 ${report.bothIds.has(l.site_id) ? '양쪽을 합친' : report.localWinnerIds.has(l.site_id) ? '앱' : '시트'} 내용으로)`];
    Object.keys(SITE_LABEL).forEach(h => {
      const a = SITE_NUM.has(h) ? Number(l[h]) || 0 : String(l[h] || '');
      const b = SITE_NUM.has(h) ? Number(s[h]) || 0 : String(s[h] || '');
      if (a !== b) lines.push(`   ${SITE_LABEL[h]}: 앱 ${a.toLocaleString('ko-KR') || '(빈칸)'} / 시트 ${b.toLocaleString('ko-KR') || '(빈칸)'}`);
    });
    // 똑같은 공정이 두 줄이어도 개수까지 비교한다.
    const rest = ss.map(sigStep);
    ls.forEach(r => {
      const i = rest.indexOf(sigStep(r));
      if (i >= 0) rest.splice(i, 1); else lines.push('   앱 공정: ' + stepText(r));
    });
    const restL = ls.map(sigStep);
    ss.forEach(r => {
      const i = restL.indexOf(sigStep(r));
      if (i >= 0) restL.splice(i, 1); else lines.push('   시트 공정: ' + stepText(r));
    });
    changed.push(lines.join('\n'));
  });
  const lMemos = new Map(local.staffMemos.map(m => [m.memo_id, m]));
  const sMemos = new Map(sheet.staffMemos.map(m => [m.memo_id, m]));
  const memoOnlyApp = local.staffMemos.filter(m => !sMemos.has(m.memo_id)).map(m => '· ' + memoText(m));
  const memoOnlySheet = sheet.staffMemos.filter(m => !lMemos.has(m.memo_id)).map(m => '· ' + memoText(m));
  const memoChanged = local.staffMemos.filter(m => sMemos.has(m.memo_id) && sigMemo(m) !== sigMemo(sMemos.get(m.memo_id)))
    .map(m => `· 앱 ${memoText(m)}\n   시트 ${memoText(sMemos.get(m.memo_id))}`);
  const groups = [
    ['앱에만 있는 현장', onlyApp], ['시트에만 있는 현장', onlySheet], ['앱에서 지웠지만 시트에 남은 현장', deletedInApp],
    ['내용이 다른 현장', changed],
    ['앱에만 있는 직원일정', memoOnlyApp], ['시트에만 있는 직원일정', memoOnlySheet], ['내용이 다른 직원일정', memoChanged]
  ].filter(g => g[1].length);
  const head = `앱: 현장 ${local.sites.length}곳 · 공정 ${local.steps.length}줄 · 직원일정 ${local.staffMemos.length}건\n` +
    `시트: 현장 ${sheet.sites.length}곳 · 공정 ${sheet.steps.length}줄 · 직원일정 ${sheet.staffMemos.length}건`;
  return {
    same: !groups.length,
    summary: groups.map(g => `${g[0]} ${g[1].length}`).join(' · '),
    text: [head, ...groups.map(g => `[${g[0]} ${g[1].length}]\n${g[1].join('\n')}`)].join('\n\n')
  };
}
async function doDiff() {
  setBusy(true);
  setStatus('앱과 시트를 비교하는 중이에요…', '');
  if (els.diffBox) els.diffBox.hidden = true;
  try {
    const sheet = normalizePull(await callApi({ action: 'pull' }));
    const d = describeDiff(sheet, buildLocalSnapshot(), readMeta());
    if (els.diffBox) { els.diffBox.textContent = d.text; els.diffBox.hidden = false; }
    setStatus(d.same ? '앱과 시트 내용이 같아요.' : '비교만 했고 아무것도 바꾸지 않았어요. ' + d.summary, 'ok');
  } catch (err) {
    setStatus(err instanceof UserError ? err.message : '비교하는 중 문제가 생겼어요.', 'err');
  } finally { setBusy(false); }
}

/** 예전 시트 코드는 공정표(막대)에 직접 쓴 글을 읽지 않고 지우므로, 그 코드가 연결돼 있으면 시트에 쓰지 않는다. */
const OLD_SCRIPT_TEXT = '시트의 연결 코드가 아직 예전 버전이에요. Apps Script의 [배포 관리]에서 새 버전으로 배포한 뒤 다시 눌러 주세요.';
function requireBarScript(ok) {
  if (!ok) throw new UserError(OLD_SCRIPT_TEXT);
}

// ── 동작: 연결 확인 / 가져오기 / 내보내기 / 양방향 맞추기 ──────
async function doPing() {
  setBusy(true);
  setStatus('연결을 확인하는 중이에요…', '');
  try {
    const d = await callApi({ action: 'ping' });
    const t = d.tabs || {};
    const parts = [];
    if (typeof t.sites === 'number') parts.push('현장 ' + t.sites + '곳');
    if (typeof t.steps === 'number') parts.push('공정 ' + t.steps + '줄');
    if (typeof t.memos === 'number') parts.push('직원일정 ' + t.memos + '건');
    const found = `시트: ${d.spreadsheetTitle || '이름 없음'}${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    if (d.scriptVersion) setStatus(`연결되었어요! ${found} · 시트 코드 ${d.scriptVersion}`, 'ok');
    else setStatus(`연결은 되었어요. ${found}\n${OLD_SCRIPT_TEXT}`, 'err');
  } catch (err) {
    setStatus(err instanceof UserError ? err.message : '연결 확인 중 문제가 생겼어요.', 'err');
  } finally { setBusy(false); }
}

async function doPull() {
  setBusy(true);
  setStatus('시트에서 가져오는 중이에요…', '');
  try {
    const raw = await callApi({ action: 'pull' });
    const snap = dropCanceledSites(normalizePull(raw));
    if (!snap.sites.length && readCustomIds().length) {
      setStatus('시트에 현장이 하나도 없어서 가져오지 않았어요. 앱 일정표는 그대로예요. 먼저 [시트로 내보내기]를 눌러 주세요.', 'err');
      return;
    }
    const ok = window.confirm(
      `시트 내용으로 이 앱의 일정표를 바꿀까요?\n\n현장 ${snap.sites.length}곳 · 공정 ${snap.steps.length}줄 · 직원일정 ${snap.staffMemos.length}건\n\n앱에서 아직 시트에 올리지 않은 변경은 사라져요.`
    );
    if (!ok) { setStatus('가져오기를 취소했어요.', ''); return; }
    applySnapshotToLocal(snap);
    writeMeta(makeSnapshotSigs(snap.sites, snap.steps, snap.staffMemos));
    try { if (typeof window.MM_FLUSH_SYNC === 'function') await window.MM_FLUSH_SYNC(); } catch (_) {}
    const now = new Date().toISOString();
    await markSynced(now);
    setStatus(`시트에서 가져왔어요. 현장 ${snap.sites.length}곳 · 공정 ${snap.steps.length}줄 · 직원일정 ${snap.staffMemos.length}건`, 'ok');
  } catch (err) {
    setStatus(err instanceof UserError ? err.message : '가져오기 중 문제가 생겼어요.', 'err');
  } finally { setBusy(false); }
}

function summarizePush(c) {
  c = c || {};
  const parts = [];
  parts.push(`현장: 새로 ${c.sitesCreated || 0} · 수정 ${c.sitesUpdated || 0} · 그대로 ${c.sitesUnchanged || 0} · 건너뜀 ${c.sitesSkipped || 0}`);
  parts.push(`공정: ${c.stepsWritten || 0}줄`);
  parts.push(`직원일정: 새로 ${c.memosCreated || 0} · 수정 ${c.memosUpdated || 0} · 그대로 ${c.memosUnchanged || 0} · 건너뜀 ${c.memosSkipped || 0}`);
  return parts.join(' / ');
}
function conflictNames(conflicts) {
  if (!conflicts || !conflicts.length) return '';
  const names = conflicts.slice(0, 3).map(c => c.name || c.id).join(', ');
  return conflicts.length > 3 ? `${names} 외 ${conflicts.length - 3}건` : names;
}

async function doPush() {
  setBusy(true);
  try {
    let local = buildLocalSnapshot();
    if (!local.sites.length && !local.staffMemos.length) {
      setStatus('내보낼 현장이나 직원일정이 없어요.', '');
      return;
    }
    setStatus('시트에 쓸 내용을 미리 확인하는 중이에요…', '');
    requireBarScript((await callApi({ action: 'ping' })).scriptVersion);
    const dryRun = snap => callApi({
      action: 'push', dryRun: true,
      sites: snap.sites, steps: snap.steps, stepSiteIds: snap.order, staffMemos: snap.staffMemos
    });
    let preview = await dryRun(local);
    const newerInSheet = conflictNames(preview.conflicts);
    if (newerInSheet && window.confirm(
      `시트에서 더 나중에 고친 줄이 있어요: ${newerInSheet}\n\n이 줄도 앱 내용으로 덮을까요?\n\n[확인] 앱이 맞아요. 시트를 앱 내용으로 바꿔요.\n[취소] 이 줄은 시트 내용을 그대로 둬요.`
    )) {
      // 시트 서버는 수정 시각이 더 늦은 쪽을 남기므로, 앱 줄의 수정 시각을 지금으로 올려 다시 확인한다.
      const now = new Date().toISOString();
      const stamp = rows => rows.map(row => ({ ...row, updated_at: now }));
      local = { sites: stamp(local.sites), steps: stamp(local.steps), staffMemos: stamp(local.staffMemos), order: local.order };
      preview = await dryRun(local);
    }
    const c = preview.counts || {};
    const changed = (c.sitesCreated || 0) + (c.sitesUpdated || 0) + (c.stepsWritten || 0) + (c.memosCreated || 0) + (c.memosUpdated || 0);
    const conflictLine = conflictNames(preview.conflicts);
    if (!changed) {
      setStatus('내보낼 변경이 없어요. 시트가 이미 최신이에요.' + (conflictLine ? ` (시트가 더 최신인 줄: ${conflictLine})` : ''), conflictLine ? '' : 'ok');
      return;
    }
    const ok = window.confirm(
      `시트로 내보낼까요?\n\n${summarizePush(c)}` +
      (conflictLine ? `\n\n시트가 더 최신이라 건너뛸 줄: ${conflictLine}` : '') +
      `\n\n앱 내용으로 시트의 현장목록·공정일정·직원일정을 덮어써요. 시트에만 있는 줄은 지워지지 않아요.`
    );
    if (!ok) { setStatus('내보내기를 취소했어요.', ''); return; }
    const res = await callApi({
      action: 'push', dryRun: false,
      sites: local.sites, steps: local.steps, stepSiteIds: local.order, staffMemos: local.staffMemos
    });
    writeMeta(makeSnapshotSigs(local.sites, local.steps, local.staffMemos));
    const now = new Date().toISOString();
    await markSynced(now);
    const cf = conflictNames(res.conflicts);
    setStatus(`시트로 내보냈어요. ${summarizePush(res.counts)}` + (cf ? ` · 시트가 더 최신이라 건너뜀: ${cf}` : ''), 'ok');
  } catch (err) {
    setStatus(err instanceof UserError ? err.message : '내보내기 중 문제가 생겼어요.', 'err');
  } finally { setBusy(false); }
}

/** 앱의 회사 자료를 서버에서 다 받기 전에 맞추면 옛 자료가 섞이므로 기다린다. */
function requireWorkspace() {
  if (!workspaceOwner()) throw new UserError('앱 자료를 아직 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요.');
}
async function runMerge(opts) {
  opts = opts || {};
  const silent = !!opts.silent;
  if (busy) return;
  if (silent && !workspaceOwner()) return;
  setBusy(true);
  if (!silent) setStatus('시트와 앱을 비교하는 중이에요…', '');
  try {
    requireWorkspace();
    const owner = workspaceOwner();
    const raw = await callApi({ action: 'pull' });
    if (workspaceOwner() !== owner) throw new UserError('로그인한 계정이 바뀌어 맞추기를 멈췄어요.');
    requireBarScript(raw.bar);
    const deletes = pendingDeletes(raw);
    const sheet = normalizePull(raw);
    const meta = readMeta();

    if (!silent) {
      const d = describeDiff(sheet, buildLocalSnapshot(), meta);
      if (!d.same && !window.confirm(`앱과 시트를 맞출까요?\n\n${d.summary}\n\n한쪽에서만 고친 것은 다른 쪽에 반영하고, 같은 것을 둘 다 고쳤으면 앱 내용을 써요. 자세한 내용은 [차이 보기]에서 볼 수 있어요.`)) {
        setStatus('맞추기를 취소했어요. 앱은 바뀌지 않았어요.', '');
        return;
      }
    }

    const removed = applySheetMemoDeletes(raw.deletedMemoIds, meta);
    const live = dropCanceledSites(sheet);
    const local = buildLocalSnapshot();
    const now = new Date().toISOString();
    const merged = mergeSnapshots(live, local, meta, now);
    const rep = merged.report;
    const mergedSnap = merged.snapshot;

    // 시트에서 바뀐 현장만 앱에 다시 쓴다(앱에서만 바뀐 현장은 앱의 기존 자료를 그대로 둔다).
    if (rep.sheetWinnerIds.size > 0) {
      applySnapshotToLocal(mergedSnap, { onlySiteIds: rep.sheetWinnerIds });
    } else {
      const next = JSON.stringify(mergedSnap.staffMemos.map(memoRowToAppObj).filter(Boolean));
      if (next !== localStorage.getItem('gantt_memos')) {
        applyingSheet = true;
        try { localStorage.setItem('gantt_memos', next); } finally { applyingSheet = false; }
        try { window.dispatchEvent(new Event('storage')); } catch (_) {}
      }
    }
    // 시트에서 가져온 변경이 파이어베이스 작업공간(팀원 앱)에도 바로 퍼지게 한다.
    try { if (typeof window.MM_FLUSH_SYNC === 'function') await window.MM_FLUSH_SYNC(); } catch (_) {}

    // 앱에서 바뀐 것이 있을 때만 시트에 쓴다. 바뀐 것이 없는데 쓰면 막대 탭이 괜히 다시 확인된다.
    const needPush = rep.localWinnerIds.size > 0 || rep.memosFromLocal > 0 || deletes.sites.length > 0 || deletes.memos.length > 0;
    let pushRes = null;
    if (needPush) {
      pushRes = await callApi({
        action: 'push', dryRun: false,
        sites: mergedSnap.sites.filter(s => rep.localWinnerIds.has(s.site_id)),
        steps: mergedSnap.steps.filter(s => rep.localWinnerIds.has(s.site_id)),
        stepSiteIds: Array.from(rep.localWinnerIds),
        staffMemos: mergedSnap.staffMemos,
        deletedSiteIds: deletes.sites,
        deletedMemoIds: deletes.memos
      });
    }
    // 그 사이 시트에서 또 고쳐 거절된 것은 예전 기준을 남겨, 다음 번에 양쪽 수정을 합친다.
    const sigs = makeSnapshotSigs(mergedSnap.sites, mergedSnap.steps, mergedSnap.staffMemos);
    ((pushRes && pushRes.conflicts) || []).forEach(c => {
      const kind = c && c.type === 'memo' ? 'memos' : 'sites';
      if (!c || !sigs[kind][c.id]) return;
      if (meta[kind][c.id]) sigs[kind][c.id] = meta[kind][c.id]; else delete sigs[kind][c.id];
    });
    writeMeta(sigs);
    const changed = needPush || rep.fromSheet > 0 || rep.memosFromSheet > 0 || removed > 0;
    if (changed || !silent) await markSynced(new Date().toISOString());

    const cf = rep.conflicts || [];
    const cfNames = conflictNames(cf);
    const warn = ((raw.bar && raw.bar.warnings) || []).concat((pushRes && pushRes.gantt && pushRes.gantt.warnings) || []).filter((w, i, all) => all.indexOf(w) === i);
    const delCount = removed + ((pushRes && pushRes.counts && ((pushRes.counts.memosDeleted || 0) + (pushRes.counts.sitesDeleted || 0))) || 0);
    const summary = `맞추기 완료 (${formatLocalTime(new Date().toISOString()).slice(-5)}) — 현장: 시트→앱 ${rep.fromSheet} · 앱→시트 ${rep.fromLocal} · 합침 ${rep.bothIds.size}` +
      ` / 직원일정: 시트→앱 ${rep.memosFromSheet} · 앱→시트 ${rep.memosFromLocal}` +
      (delCount ? ` / 지움 ${delCount}` : '') +
      (cf.length ? ` · 같은 것을 둘 다 고쳐 한쪽을 쓴 곳: ${cfNames}` : '') +
      (warn.length ? ` · 확인: ${warn.slice(0, 2).join(' ')}` : '');
    setStatus(summary, 'ok');
  } catch (err) {
    if (!silent) setStatus(err instanceof UserError ? err.message : '양방향 맞추기 중 문제가 생겼어요.', 'err');
    else setStatus('자동 맞추기 실패: ' + (err instanceof UserError ? err.message : '알 수 없는 오류'), 'err');
  } finally { setBusy(false); }
}

// ── 화면 표시·자동 맞추기 ─────────────────────────────────────
function updateAutoTimer() {
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
  if (!config.autoSync) return;
  autoTimer = setInterval(autoMerge, AUTO_SYNC_MS);
  setTimeout(autoMerge, 3000); // 앱을 열면 1분을 기다리지 않고 바로 맞춘다.
}
let lastAutoAt = 0;
let waitTimer = null;
function autoMerge() {
  if (busy || !config.autoSync) return;
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  const s = getSession();
  if (s.role !== 'owner' || !config.url || !config.token) return;
  if (!workspaceOwner()) {
    clearTimeout(waitTimer);
    waitTimer = setTimeout(autoMerge, 3000);
    return;
  }
  if (Date.now() - lastAutoAt < 10000) return;
  lastAutoAt = Date.now();
  runMerge({ silent: true });
}
document.addEventListener('visibilitychange', autoMerge); // 다른 앱을 보다가 돌아왔을 때
function refreshSection() {
  const s = getSession();
  const isOwner = s.role === 'owner' && !!s.uid;
  if (els.divider) els.divider.style.display = isOwner ? '' : 'none';
  if (els.section) els.section.style.display = isOwner ? '' : 'none';
  if (!isOwner) {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    if (els.diffBox) { els.diffBox.textContent = ''; els.diffBox.hidden = true; }
    return;
  }
  loadConfig(false).then(() => updateLastText());
}

if (els.save) els.save.addEventListener('click', () => saveConfig());
if (els.ping) els.ping.addEventListener('click', () => doPing());
if (els.pull) els.pull.addEventListener('click', () => doPull());
if (els.push) els.push.addEventListener('click', () => doPush());
if (els.diff) els.diff.addEventListener('click', () => doDiff());
if (els.merge) els.merge.addEventListener('click', () => runMerge({}));
if (els.auto) els.auto.addEventListener('change', () => {
  config = { ...config, autoSync: !!(els.auto && els.auto.checked) };
  updateAutoTimer();
  if (!configLoaded) return;
  const s = getSession();
  if (s.role !== 'owner' || !s.uid) return;
  setDoc(cfgRef(), { autoSync: config.autoSync, updatedAt: serverTimestamp(), updatedBy: s.uid }, { merge: true }).catch(() => {
    setStatus('자동 맞추기 설정을 저장하지 못했어요. [저장]을 다시 눌러 주세요.', 'err');
  });
});

window.addEventListener('mm-auth-changed', refreshSection);
document.addEventListener('click', (e) => {
  const t = e && e.target;
  if (t && typeof t.closest === 'function' && t.closest('#openThemeSheetBtn')) {
    refreshSection();
  }
});

updateLastText();
refreshSection();
