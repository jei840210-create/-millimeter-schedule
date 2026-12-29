(() => {
  const STATUS_LABEL = { wait: '대기', confirm: '확인', ready: '준비 완료', done: '작업 완료' };
  const BILL_LABEL = { unbilled: '미청구', billed: '청구 요청됨', paid: '입금 완료' };
  const DEFAULT_TRADES = ['철거','전기','목공','금속','타일','도장','전기조명','가구','마감'];
  const TRADE_COLOR = {
    '철거': '#8B5E3C',
    '전기': '#2563EB',
    '목공': '#D97706',
    '금속': '#475569',
    '타일': '#0891B2',
    '도장': '#7C3AED',
    '전기조명': '#0284C7',
    '가구': '#059669',
    '마감': '#DB2777',
    'AS': '#DC2626',
    '방수': '#0D9488',
    '청소': '#65A30D',
    '에어컨': '#4F46E5'
  };
  // 내 시공 공정: 로그인한 작업자의 users/{uid}.trades(window.MM_WORKER_TRADES)와 연동.
  // 로그인 전이거나 저장된 공정이 없으면 기존 기본값(전기·전기조명)을 그대로 쓴다.
  const DEFAULT_MY_TRADES = ['전기', '전기조명'];
  let MY_TRADES = new Set(DEFAULT_MY_TRADES);
  function refreshMyTrades() {
    const arr = window.MM_WORKER_TRADES;
    const list = Array.isArray(arr) ? arr.filter(n => typeof n === 'string' && n) : [];
    MY_TRADES = new Set(list.length ? list : DEFAULT_MY_TRADES);
  }
  // 화면에 보여 주는 내 공정 이름: 실제 설정값이 없으면 '미설정'을 표시한다.
  function getMyTradesLabel() {
    const arr = window.MM_WORKER_TRADES;
    const list = Array.isArray(arr) ? arr.filter(n => typeof n === 'string' && n) : [];
    return list.length ? list.join('·') : '미설정';
  }
  refreshMyTrades();

  // 비로그인(예시 모드) 안내 배너: 예시 현장·금액이 실제 화면처럼 보이지 않도록 상단에 분명히 알린다.
  function updateExampleBanner() {
    const el = document.getElementById('exampleModeBanner');
    if (!el) return;
    const loggedIn = !!window.MM_WORKER_PROFILE;
    const connected = !!window.MM_WORKER_CONNECTED;
    if (!loggedIn) {
      el.textContent = '예시 화면입니다 · 로그인하면 실제 현장이 표시됩니다';
      el.classList.add('is-on');
    } else if (!connected) {
      el.textContent = '연결 대기 중입니다 · 사장님 초대 링크로 연결하면 실제 현장이 표시됩니다';
      el.classList.add('is-on');
    } else {
      el.classList.remove('is-on');
    }
  }

  // 한국 공휴일 (2025~2027): 메인 앱 KR_HOLIDAYS와 동일한 목록
  const KR_HOLIDAYS = new Set([
    // 2025
    '2025-01-01', '2025-01-27', '2025-01-28', '2025-01-29', '2025-01-30',
    '2025-03-01', '2025-03-03', '2025-05-05', '2025-05-06', '2025-06-03',
    '2025-06-06', '2025-08-15', '2025-10-03', '2025-10-05', '2025-10-06',
    '2025-10-07', '2025-10-08', '2025-10-09', '2025-12-25',
    // 2026
    '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01',
    '2026-03-02', '2026-05-01', '2026-05-05', '2026-05-24', '2026-05-25',
    '2026-06-03', '2026-06-06', '2026-07-17', '2026-08-15', '2026-08-17',
    '2026-09-24', '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05',
    '2026-10-09', '2026-12-25',
    // 2027
    '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09',
    '2027-03-01', '2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13',
    '2027-06-06', '2027-07-17', '2027-07-19', '2027-08-15', '2027-08-16',
    '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04',
    '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27'
  ]);
  function isKoreanHoliday(key) {
    return KR_HOLIDAYS.has(key);
  }

  function make20DaySteps(startMonth, startDay, statuses) {
    const spans = [
      ['철거', 2], ['전기', 2], ['목공', 4], ['금속', 2],
      ['타일', 3], ['도장', 2], ['전기조명', 1], ['가구', 2], ['마감', 2]
    ];
    let cur = new Date(2026, startMonth - 1, startDay);
    return spans.map(([trade, days], i) => {
      const s = new Date(cur);
      const e = new Date(cur);
      e.setDate(e.getDate() + days - 1);
      const fmt = d => `${d.getMonth() + 1}/${d.getDate()}`;
      const dateStr = days === 1 ? fmt(s) : `${fmt(s)}~${fmt(e)}`;
      cur.setDate(cur.getDate() + days);
      return { trade, date: dateStr, status: statuses[i] || 'wait' };
    });
  }

  const ALL_SITE_SCHEDULES = [
    { name: '우지커피 일산점', contractStatus: 'active', period: '11/1~11/20', year: 2026, steps: make20DaySteps(11, 1, ['done','done','done','done','done','done','done','done','done']), jobMap: { '전기': 'j-ilsan-elec', '전기조명': 'j-ilsan-light' } },
    { name: '우지커피 백석점', contractStatus: 'active', period: '11/4~11/23', year: 2026, steps: make20DaySteps(11, 4, ['done','done','done','done','done','ready','confirm','wait','wait']), jobMap: { '전기': 'j-baekseok-elec', '전기조명': 'j-baekseok-light' } },
    { name: '우지커피 정발점', contractStatus: 'active', period: '11/7~11/26', year: 2026, steps: make20DaySteps(11, 7, ['done','done','done','ready','confirm','wait','wait','wait','wait']), jobMap: { '전기': 'j-jeongbal-elec', '전기조명': 'j-jeongbal-light' } },
    { name: '우지커피 탄현점', contractStatus: 'active', period: '11/10~11/29', year: 2026, steps: make20DaySteps(11, 10, ['done','done','ready','confirm','wait','wait','wait','wait','wait']), jobMap: { '전기': 'j-tanhyeon-elec', '전기조명': 'j-tanhyeon-light' } },
    { name: '우지커피 파주점', contractStatus: 'active', period: '11/15~12/4', year: 2026, steps: make20DaySteps(11, 15, ['done','ready','confirm','wait','wait','wait','wait','wait','wait']), jobMap: { '전기': 'j-paju-elec', '전기조명': 'j-paju-light' } }
  ];

  const BASE_JOBS = [
    {
      id: 'j-ilsan-elec',
      site: '우지커피 일산점',
      trade: '전기',
      year: 2026,
      date: '11/3~11/4',
      days: 2,
      rate: 300000,
      status: 'done',
      bill: 'paid',
      memo: '정산 완료',
      past: true
    },
    {
      id: 'j-ilsan-light',
      site: '우지커피 일산점',
      trade: '전기조명',
      year: 2026,
      date: '11/16',
      days: 1,
      rate: 300000,
      status: 'done',
      bill: 'paid',
      memo: '정산 완료',
      past: true
    },
    {
      id: 'j-baekseok-elec',
      site: '우지커피 백석점',
      trade: '전기',
      year: 2026,
      date: '11/6~11/7',
      days: 2,
      rate: 300000,
      status: 'done',
      bill: 'unbilled',
      memo: '배선 완료 · 청구 대기',
      past: false
    },
    {
      id: 'j-baekseok-light',
      site: '우지커피 백석점',
      trade: '전기조명',
      year: 2026,
      date: '11/19',
      days: 1,
      rate: 300000,
      status: 'ready',
      bill: 'unbilled',
      memo: '레일 조명 설치 준비',
      past: false
    },
    {
      id: 'j-jeongbal-elec',
      site: '우지커피 정발점',
      trade: '전기',
      year: 2026,
      date: '11/9~11/10',
      days: 2,
      rate: 300000,
      status: 'done',
      bill: 'unbilled',
      memo: '분전반 작업 완료 · 청구 대기',
      past: false
    },
    {
      id: 'j-jeongbal-light',
      site: '우지커피 정발점',
      trade: '전기조명',
      year: 2026,
      date: '11/22',
      days: 1,
      rate: 300000,
      status: 'confirm',
      bill: 'unbilled',
      memo: '일정 확인됨',
      past: false
    },
    {
      id: 'j-tanhyeon-elec',
      site: '우지커피 탄현점',
      trade: '전기',
      year: 2026,
      date: '11/12~11/13',
      days: 2,
      rate: 300000,
      status: 'done',
      bill: 'unbilled',
      memo: '분전반 증설 완료 · 청구 대기',
      past: false
    },
    {
      id: 'j-tanhyeon-light',
      site: '우지커피 탄현점',
      trade: '전기조명',
      year: 2026,
      date: '11/25',
      days: 1,
      rate: 300000,
      status: 'ready',
      bill: 'unbilled',
      memo: '레일·펜던트 설치 준비',
      past: false
    },
    {
      id: 'j-paju-elec',
      site: '우지커피 파주점',
      trade: '전기',
      year: 2026,
      date: '11/17~11/18',
      days: 2,
      rate: 300000,
      status: 'ready',
      bill: 'unbilled',
      memo: '간선 배선 확인 필요',
      past: false
    },
    {
      id: 'j-paju-light',
      site: '우지커피 파주점',
      trade: '전기조명',
      year: 2026,
      date: '11/30',
      days: 1,
      rate: 300000,
      status: 'wait',
      bill: 'unbilled',
      memo: '일정 가능하시면 확인 눌러 주세요',
      past: false
    }
  ];

  let activeTab = 'gantt';
  let claimingJob = null;

  const appEl = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; }
  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function saveJobPatch(id, patch) {
    const raw = localStorage.getItem('wjob:' + id);
    const prev = raw ? JSON.parse(raw) : {};
    // updatedAt: 메인 앱이 자기 수정과 시공팀 체크 중 어느 것이 최신인지 비교할 수 있게 남긴다.
    localStorage.setItem('wjob:' + id, JSON.stringify({ ...prev, ...patch, updatedAt: Date.now() }));
  }

  // ── 메인 앱(사장님)과 실시간으로 주고받는 비용 청구 키 ──
  // worker_claim:<claimId> : 이 작업자가 보낸 청구 내용(JSON). 메인 앱 getAllClaims()가 읽는다.
  // bill_claim_paid:<claimId> : 사장님이 지급 완료를 누르면 '1', 지급 대기로 되돌리면 '0'.
  // 같은 현장·공정에 여러 작업자가 청구해도 덮어쓰지 않도록 claimId에 작업자 고유 키를 붙인다:
  //   본인      worker_claim:wc_<jobId>__<workerKey>
  //   팀원 추가 worker_claim:wc_<jobId>__<workerKey>__m_<memberId>  (팀장 한 계정으로 팀원 여러 명분을 각각 따로)
  // 옛 형식 worker_claim:wc_<jobId>도 계속 읽고 수정(지급 토글 포함)한다.
  function safeKeyPart(v) { return String(v || '').replace(/[^A-Za-z0-9_-]/g, '_'); }
  function getWorkerDeviceId() {
    try {
      let id = localStorage.getItem('mm_worker_device_id');
      if (!id) {
        id = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        localStorage.setItem('mm_worker_device_id', id);
      }
      return id;
    } catch (_) { return 'dev-node'; }
  }
  function hashStr(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function getWorkerKey() {
    const prof = window.MM_WORKER_PROFILE || {};
    const uid = String(prof.workerUid || prof.uid || '').trim();
    if (uid) return 'u_' + safeKeyPart(uid).slice(0, 48);
    const name = String(prof.workerName || prof.name || '').replace(/\s+/g, '').trim();
    if (name) return 'n_' + hashStr(name);
    return 'd_' + safeKeyPart(getWorkerDeviceId()).slice(0, 40);
  }
  function makeLegacyClaimId(jobId) {
    const safe = String(jobId || 'job').replace(/[^A-Za-z0-9_-]/g, '_');
    return 'wc_' + safe;
  }
  function makeClaimId(jobId, workerKey) {
    const safe = String(jobId || 'job').replace(/[^A-Za-z0-9_-]/g, '_');
    return 'wc_' + safe + '__' + (workerKey || getWorkerKey());
  }
  // 팀원 한 명분의 고유 id: 'm_' + 영문·숫자(키에 쓸 수 있는 안전한 문자만)
  function makeMemberId() {
    const rnd = (Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5)).replace(/[^a-z0-9]/g, '');
    return 'm_' + (rnd || 'x');
  }
  function makeMemberClaimId(jobId, workerKey, memberId) {
    return makeClaimId(jobId, workerKey) + '__' + safeKeyPart(memberId || makeMemberId());
  }
  // 같은 현장·공정·계정 안에서 팀원 키가 겹치지 않는 새 memberId를 만든다.
  function makeUniqueMemberId(jobId, workerKey) {
    let id = makeMemberId();
    let guard = 0;
    while (guard++ < 30 && localStorage.getItem('worker_claim:' + makeMemberClaimId(jobId, workerKey, id)) !== null) {
      id = makeMemberId();
    }
    return id;
  }
  function isMemberClaimId(claimId) {
    return /__m_[A-Za-z0-9_-]+$/.test(String(claimId || ''));
  }
  // 같은 공정 안에서 키가 'wc_<jobId>__<workerKey>__m_...' 형식인지(팀원 청구인지) 판별
  function isMemberClaimKey(claimId, safeJob) {
    const prefix = 'wc_' + String(safeJob || 'job').replace(/[^A-Za-z0-9_-]/g, '_') + '__';
    const cid = String(claimId || '');
    if (cid.indexOf(prefix) !== 0) return false;
    const rest = cid.slice(prefix.length);
    const i = rest.indexOf('__m_');
    return i > 0 && rest.length > i + 4;
  }
  function claimMemberIdOf(claimId, payload, safeJob) {
    if (payload && typeof payload.memberId === 'string' && payload.memberId) {
      return safeKeyPart(payload.memberId);
    }
    const prefix = 'wc_' + String(safeJob || 'job').replace(/[^A-Za-z0-9_-]/g, '_') + '__';
    const rest = String(claimId || '').slice(prefix.length);
    const i = rest.indexOf('__m_');
    if (i >= 0) return rest.slice(i + 2);
    return 'm_' + hashStr(String(claimId || ''));
  }
  function normalizeWorkerName(v) { return String(v || '').replace(/\s+/g, '').trim(); }
  function parseJsonSafe(raw) {
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }
  // 이 청구(worker_claim 값)가 지금 로그인한 작업자 계정이 올린 것인지 판별한다.
  // 다른 작업자 계정의 청구 키가 동기화로 이 기기에 내려와도 절대 내 청구로 취급하지 않는다.
  // 팀원 추가 청구는 팀장 계정의 uid·workerKey·submittedByName을 그대로 쓰므로 팀장 화면에만 보인다.
  function isOwnClaimPayload(p, claimId) {
    if (!p || typeof p !== 'object') return false;
    const prof = window.MM_WORKER_PROFILE || {};
    const myUid = String(prof.workerUid || prof.uid || '').trim();
    const myName = normalizeWorkerName(prof.workerName || prof.name || '');
    const pUid = String(p.workerUid || p.submittedByUid || '').trim();
    const pName = normalizeWorkerName(p.submittedByName || p.workerName || p.worker || '');
    if (myUid && pUid) return myUid === pUid;
    if (myName && pName) return myName === pName;
    const pKey = String(p.workerKey || '').trim();
    if (!myUid && !myName) {
      // 비로그인 미리보기: 옛 형식 키이거나 이 기기(device workerKey)로 만든 청구만 내 것으로 본다
      if (claimId === makeLegacyClaimId(p.jobId || '')) return true;
      return !!pKey && pKey === getWorkerKey();
    }
    if (pKey) return pKey === getWorkerKey();
    if (pUid || pName) return false; // 남의 작성자 정보가 있으면 내 것이 아니다
    // 작성자 정보가 없는 아주 옛 청구는 옛 형식 키일 때만 이 기기 주인 것으로 본다
    return claimId === makeLegacyClaimId(p.jobId || '');
  }
  // 한 공정(job)에 이 계정으로 올린 내 청구 전부(본인 + 추가한 팀원 건들)를 저장된 키마다 따로 찾는다.
  // 옛 형식 worker_claim:wc_<jobId> · 본인 고유 키 · 팀원 키(__m_...)를 모두 포함한다.
  function getClaimEntries(j) {
    const workerKey = getWorkerKey();
    const safeJob = String(j.id || 'job').replace(/[^A-Za-z0-9_-]/g, '_');
    const selfNewId = makeClaimId(j.id, workerKey);
    const legacyId = makeLegacyClaimId(j.id);
    const prefix = 'wc_' + safeJob + '__';
    const selfCandidates = [];
    const members = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf('worker_claim:') !== 0) continue;
      const claimId = k.slice('worker_claim:'.length);
      if (claimId !== legacyId && claimId.indexOf(prefix) !== 0) continue;
      const p = parseJsonSafe(localStorage.getItem(k));
      if (!p || typeof p !== 'object') continue;
      if (p.jobId && p.jobId !== j.id) continue;
      if (!isOwnClaimPayload(p, claimId)) continue;
      const memberByKey = isMemberClaimKey(claimId, safeJob);
      const isMember = memberByKey || p.isTeamMember === true || p.claimKind === 'member';
      const entry = {
        claimId,
        kind: isMember ? 'member' : 'self',
        legacy: !isMember && claimId === legacyId,
        memberId: isMember ? claimMemberIdOf(claimId, p, safeJob) : '',
        paid: localStorage.getItem('bill_claim_paid:' + claimId) === '1',
        workerName: String(p.workerName || p.worker || '').trim(),
        amount: Number(p.amount) || 0,
        days: Number(p.days) || 0,
        note: String(p.note || p.memo || '').trim(),
        bankAccount: String(p.bankAccount || '').trim(),
        requestedAt: String(p.requestedAt || ''),
        requestedIso: String(p.requestedIso || ''),
        payload: p
      };
      if (isMember) members.push(entry);
      else selfCandidates.push(entry);
    }
    // 본인 청구는 기존과 같은 우선순위(새 고유 키 → 옛 형식 → 그 밖의 내 키)로 1건만 대표로 쓴다.
    selfCandidates.sort((a, b) => {
      const rank = e => (e.claimId === selfNewId ? 0 : (e.claimId === legacyId ? 1 : 2));
      return rank(a) - rank(b);
    });
    const entries = [];
    if (selfCandidates.length) entries.push(selfCandidates[0]);
    members.forEach(m => entries.push(m));
    return entries;
  }
  function getClaimState(j) {
    const entries = getClaimEntries(j);
    const self = entries.find(e => e.kind === 'self') || null;
    const members = entries.filter(e => e.kind === 'member');
    const hasClaim = entries.length > 0;
    const paidCount = entries.filter(e => e.paid).length;
    const paid = hasClaim && paidCount === entries.length;
    const totalAmount = entries.reduce((a, e) => a + (e.amount > 0 ? e.amount : 0), 0);
    const totalDays = entries.reduce((a, e) => a + (e.days > 0 ? e.days : 0), 0);
    const pendingAmount = entries.reduce((a, e) => a + (!e.paid && e.amount > 0 ? e.amount : 0), 0);
    return {
      claimId: self ? self.claimId : (members[0] ? members[0].claimId : makeClaimId(j.id, getWorkerKey())),
      hasClaim, paid, paidCount, pendingCount: entries.length - paidCount,
      totalAmount, totalDays, pendingAmount,
      legacy: !!(self && self.legacy),
      workerKey: getWorkerKey(),
      entries, self, members,
      amount: self ? self.amount : totalAmount,
      days: self ? self.days : totalDays,
      note: self ? self.note : '',
      requestedAt: self ? self.requestedAt : (entries[0] ? entries[0].requestedAt : '')
    };
  }
  function findClaimEntryById(entries, id) {
    return (entries || []).find(e => e.claimId === id) || null;
  }
  function localIsoNow() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
  }

  // "12/26", "12/28~12/29", "12/30~01/02", "1/2~1/3" 같은 날짜를 YYYY-MM-DD 목록으로 펼친다 (메인 앱과 동일 규칙)
  function expandDates(dateStr, baseYear) {
    if (!dateStr || dateStr === '미정') return [];
    const parts = String(dateStr).trim().split('~').map(x => x.trim());
    const parse = (t, fm) => {
      if (/^\d{1,2}\/\d{1,2}$/.test(t)) { const [m,d] = t.split('/').map(Number); return { m, d }; }
      if (/^\d{1,2}$/.test(t) && fm) return { m: fm, d: Number(t) };
      return null;
    };
    const st = parse(parts[0], null);
    if (!st) return [];
    const ed = parts[1] ? parse(parts[1], st.m) : st;
    if (!ed) return [];
    const y1 = Number(baseYear) || 2026;
    const d1 = new Date(y1, st.m - 1, st.d);
    const y2 = ed.m < st.m ? y1 + 1 : y1;
    const d2 = new Date(y2, ed.m - 1, ed.d);
    const out = [];
    const cur = new Date(d1);
    let g = 0;
    while (cur <= d2 && g < 45) {
      out.push(`${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,'0')}-${String(cur.getDate()).padStart(2,'0')}`);
      cur.setDate(cur.getDate() + 1);
      g++;
    }
    return out;
  }

  const SITE_GEO = {
    '우지커피 일산점': { lat: 37.652241, lng: 126.777611, address: '경기 고양시 일산동구 중앙로 지하 1180 (마두역)' },
    '우지커피 백석점': { lat: 37.642962, lng: 126.788132, address: '경기 고양시 일산동구 중앙로 지하 1042 (백석역)' },
    '우지커피 정발점': { lat: 37.659481, lng: 126.773406, address: '경기 고양시 일산동구 중앙로 지하 1270 (정발산역)' },
    '우지커피 탄현점': { lat: 37.693989, lng: 126.761078, address: '경기 고양시 일산서구 경의로 856 (탄현역)' },
    '우지커피 파주점': { lat: 37.725602, lng: 126.767163, address: '경기 파주시 운정역길 368 (운정역)' }
  };
  // 메인 앱의 기본 현장 id (동기화된 sitemeta:·step:·specialnote: 값을 찾을 때 사용)
  const SITE_MAIN_ID = {
    '우지커피 일산점': 'wooji-ilsan-2611',
    '우지커피 백석점': 'wooji-baekseok-2611',
    '우지커피 정발점': 'wooji-jeongbal-2611',
    '우지커피 탄현점': 'wooji-tanhyeon-2611',
    '우지커피 파주점': 'wooji-paju-2611'
  };
  const MAIN_DEFAULT_COORDS = {
    'wooji-ilsan-2611': { address: '경기 고양시 일산동구 중앙로 지하 1180 (마두역)', lat: 37.652241, lng: 126.777611 },
    'wooji-baekseok-2611': { address: '경기 고양시 일산동구 중앙로 지하 1042 (백석역)', lat: 37.642962, lng: 126.788132 },
    'wooji-jeongbal-2611': { address: '경기 고양시 일산동구 중앙로 지하 1270 (정발산역)', lat: 37.659481, lng: 126.773406 },
    'wooji-tanhyeon-2611': { address: '경기 고양시 일산서구 경의로 856 (탄현역)', lat: 37.693989, lng: 126.761078 },
    'wooji-paju-2611': { address: '경기 파주시 운정역길 368 (운정역)', lat: 37.725602, lng: 126.767163 },
    // 메인 앱 DEFAULT_COORDS와 동일한 좌표 조회 전용 항목. 실제로 이 id의 현장이 동기화 데이터(custom_site_ids·site:)에 있을 때만 쓰이며, 목록에는 나타나지 않는다.
    'c-1798005469335': { address: '충남 천안시 (천안 CGV 일대)', lat: 36.813585, lng: 127.141690 }
  };
  const WORKER_APP_URL = 'https://jei840210-create.github.io/-millimeter-schedule/worker/';
  let selectedMapSiteName = null;
  let ganttYear = (() => {
    try { const y = Number(sessionStorage.getItem('wk_gantt_year')); return y || new Date().getFullYear(); }
    catch (_) { return new Date().getFullYear(); }
  })();
  let ganttOlderYearsOpen = false;
  function buildOsmUrl(lat, lng) { const d = 0.012; return `https://www.openstreetmap.org/export/embed.html?bbox=${(lng-d).toFixed(6)}%2C${(lat-d).toFixed(6)}%2C${(lng+d).toFixed(6)}%2C${(lat+d).toFixed(6)}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lng.toFixed(6)}`; }
  let lastRenderedWorkerMapSrc = 'https://www.openstreetmap.org/export/embed.html?bbox=126.765611%2C37.640241%2C126.789611%2C37.664241&layer=mapnik&marker=37.652241%2C126.777611';

  // ── 동기화된 공정(settings/trades)과 메인 앱 현장 데이터 읽기 ──
  function readJson(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
    catch (_) { return fallback; }
  }
  function getCustomTrades() {
    let list = Array.isArray(window.MM_CUSTOM_TRADES) ? window.MM_CUSTOM_TRADES : readJson('custom_trades', []);
    if (!Array.isArray(list)) list = [];
    // 공정 관리에서 삭제한 추가 공정은 items에서 빠지므로 여기 목록이 곧 현재 추가 공정이다
    return list.filter(t => t && typeof t.name === 'string' && t.name);
  }
  function getDeletedTradeSet() {
    let list = Array.isArray(window.MM_DELETED_TRADES) ? window.MM_DELETED_TRADES : readJson('deleted_trades', []);
    if (!Array.isArray(list)) list = [];
    return new Set(list.filter(n => typeof n === 'string' && n));
  }
  function tradeColor(name) {
    if (TRADE_COLOR[name]) return TRADE_COLOR[name];
    const custom = getCustomTrades().find(t => t.name === name);
    return (custom && custom.color) || '#64748B';
  }
  // 범례에 보여 줄 공정 목록: 삭제한 기본 공정은 빼고, 추가한 공정은 더한다.
  // (삭제한 기본 공정 이름으로 이미 잡혀 있는 현장 공정 막대는 색·이름 그대로 안전하게 표시된다)
  function getVisibleTrades() {
    const deleted = getDeletedTradeSet();
    const seen = new Set();
    const out = [];
    [...DEFAULT_TRADES, 'AS', '방수', '청소', '에어컨'].forEach(name => {
      if (deleted.has(name) || seen.has(name)) return;
      seen.add(name);
      out.push({ name, color: tradeColor(name) });
    });
    getCustomTrades().forEach(t => {
      if (seen.has(t.name)) return;
      seen.add(t.name);
      out.push({ name: t.name, color: t.color || '#64748B' });
    });
    return out;
  }

  function parsePeriodToDates(period, fallbackYear) {
    const fy = Number(fallbackYear) || new Date().getFullYear();
    const s = String(period || '').trim();
    const m = s.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})\s*~\s*(?:(\d{4})[.\-\/])?(\d{1,2})[.\-\/](\d{1,2})/);
    if (m) {
      const y1 = m[1], m1 = String(m[2]).padStart(2, '0'), d1 = String(m[3]).padStart(2, '0');
      const y2 = m[4] || y1, m2 = String(m[5]).padStart(2, '0'), d2 = String(m[6]).padStart(2, '0');
      return { start: `${y1}-${m1}-${d1}`, end: `${y2}-${m2}-${d2}` };
    }
    const m2 = s.match(/(\d{1,2})[.\-\/](\d{1,2})\s*~\s*(\d{1,2})[.\-\/](\d{1,2})/);
    if (m2) {
      const sm = Number(m2[1]), em = Number(m2[3]);
      const ey = em < sm ? fy + 1 : fy;
      return {
        start: `${fy}-${String(m2[1]).padStart(2, '0')}-${String(m2[2]).padStart(2, '0')}`,
        end: `${ey}-${String(m2[3]).padStart(2, '0')}-${String(m2[4]).padStart(2, '0')}`
      };
    }
    const single = s.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (single) {
      const d = `${single[1]}-${String(single[2]).padStart(2, '0')}-${String(single[3]).padStart(2, '0')}`;
      return { start: d, end: d };
    }
    return { start: '', end: '' };
  }

  // 해를 넘기는 현장(예: 2026.12.15~2027.01.03)에서 1월 공정은 다음 해로 계산한다 (메인 앱 expandStepDatesForSite와 동일)
  function expandStepDatesForSite(site, dateStr) {
    const baseYear = Number(site && site.year) || 2026;
    const raw = expandDates(dateStr, baseYear);
    if (!raw.length) return raw;
    const p = String((site && site.period) || '');
    const mCross = p.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})\s*~\s*(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (mCross && Number(mCross[4]) > Number(mCross[1])) {
      const startMonth = Number(mCross[2]);
      const stepMonth = Number(raw[0].slice(5, 7));
      if (stepMonth < startMonth) {
        return expandDates(dateStr, Number(mCross[4]));
      }
    }
    return raw;
  }

  function getSchedulePeriodText(s) {
    const p = parsePeriodToDates(s.period, s.year);
    if (p.start && p.end) {
      const a = p.start.split('-').map(Number);
      const b = p.end.split('-').map(Number);
      return `${a[1]}/${a[2]}~${b[1]}/${b[2]}`;
    }
    return s.period || '';
  }

  function scheduleStartKey(s) {
    const p = parsePeriodToDates(s.period, s.year);
    if (p.start) return p.start;
    for (const st of (s.steps || [])) {
      const ds = expandStepDatesForSite(s, st.date);
      if (ds.length) return ds[0];
    }
    return `${s.year || 9999}-12-31`;
  }
  function getScheduleYearRange(s) {
    const p = parsePeriodToDates(s.period, s.year);
    let y1 = p.start ? Number(p.start.slice(0, 4)) : (Number(s.year) || null);
    let y2 = p.end ? Number(p.end.slice(0, 4)) : y1;
    (s.steps || []).forEach(st => {
      const ds = expandStepDatesForSite(s, st.date);
      if (!ds.length) return;
      const a = Number(ds[0].slice(0, 4));
      const b = Number(ds[ds.length - 1].slice(0, 4));
      if (y1 === null || a < y1) y1 = a;
      if (y2 === null || b > y2) y2 = b;
    });
    return { y1, y2 };
  }

  function cloneSchedule(base) {
    return {
      ...base,
      steps: (base.steps || []).map(st => ({ ...st })),
      jobMap: base.jobMap ? { ...base.jobMap } : null
    };
  }

  // 메인 앱과 같은 규칙으로 기본 공정 단계 + localStorage 덮어쓰기(step:·deletedsteps:·customsteps:)를 합친다
  function mergeMainSteps(id, baseSteps) {
    const delRaw = readJson('deletedsteps:' + id, []);
    const delSet = new Set(Array.isArray(delRaw) ? delRaw : []);
    const out = [];
    (baseSteps || []).forEach((st, idx) => {
      if (!st || delSet.has(idx)) return;
      const ov = readJson(`step:${id}:${idx}`, null);
      out.push(ov && typeof ov === 'object' ? { ...st, ...ov } : { ...st });
    });
    const cs = readJson('customsteps:' + id, []);
    if (Array.isArray(cs)) {
      cs.forEach((c, i) => {
        if (!c || !c.trade) return;
        out.push({ ...c, _cid: c.cid || ('c' + i) });
      });
    }
    return out;
  }

  function applySiteFields(s, merged, id) {
    if (merged.name) s.name = String(merged.name);
    if (merged.shortName !== undefined) s.shortName = String(merged.shortName || '');
    if (merged.period) s.period = String(merged.period);
    if (merged.year) s.year = Number(merged.year) || s.year;
    if (merged.address !== undefined) s.address = String(merged.address || '');
    if (typeof merged.lat === 'number' && !isNaN(merged.lat)) s.lat = merged.lat;
    if (typeof merged.lng === 'number' && !isNaN(merged.lng)) s.lng = merged.lng;
    if (merged.status) {
      s.mainStatus = merged.status;
      s.contractStatus = (merged.status === 'pre' || merged.status === 'plan') ? 'pre' : (merged.status === 'past' ? 'past' : 'active');
    }
  }

  // 단계마다 '내 공정' 일감 id를 붙인다. 기본 현장은 기존 jobMap(j-...), 동기화로 새로 생긴 현장·단계는 sync:id:태그 일감을 만든다.
  function assignJobIds(s) {
    const used = new Set();
    (s.steps || []).forEach((st, idx) => {
      delete st.jobId;
      delete st._syncJob;
      if (!MY_TRADES.has(st.trade)) return;
      const mapped = s.jobMap && s.jobMap[st.trade];
      if (mapped && !used.has(mapped)) { st.jobId = mapped; used.add(mapped); return; }
      if (s._mainId) {
        const tag = st._cid || idx;
        st.jobId = `sync:${s._mainId}:${tag}`;
        st._syncJob = true;
      }
    });
  }

  function makeScheduleFromMainSite(id, merged) {
    const startIso = parsePeriodToDates(merged.period, merged.year).start;
    const year = startIso ? Number(startIso.slice(0, 4)) : (Number(merged.year) || new Date().getFullYear());
    const def = MAIN_DEFAULT_COORDS[id] || null;
    const s = {
      mainId: id, _mainId: id, _baseName: null,
      name: String(merged.name),
      shortName: merged.shortName || '',
      contractStatus: 'active',
      period: merged.period || '',
      year,
      steps: mergeMainSteps(id, Array.isArray(merged.steps) ? merged.steps : []),
      jobMap: null,
      address: merged.address || (def ? def.address : ''),
      lat: (typeof merged.lat === 'number' && !isNaN(merged.lat)) ? merged.lat : (def ? def.lat : null),
      lng: (typeof merged.lng === 'number' && !isNaN(merged.lng)) ? merged.lng : (def ? def.lng : null)
    };
    applySiteFields(s, merged, id);
    return s;
  }

  // 작업자 앱이 보여 줄 현장 일정 목록: 기본 5개 현장(메인 앱의 최신 수정·동기화값 덮어쓰기) + 동기화로 추가된 새 현장
  function getSchedules() {
    const list = [];
    const byId = {};
    const byName = {};
    ALL_SITE_SCHEDULES.forEach(base => {
      const id = base.mainId || SITE_MAIN_ID[base.name] || null;
      if (id && localStorage.getItem('canceled:' + id) === '1') return;
      const s = cloneSchedule(base);
      s._mainId = id;
      s._baseName = base.name;
      if (id) {
        const meta = readJson('sitemeta:' + id, null);
        if (meta && typeof meta === 'object') applySiteFields(s, meta, id);
        s.steps = mergeMainSteps(id, base.steps);
      }
      assignJobIds(s);
      list.push(s);
      if (id) byId[id] = s;
      byName[s.name] = s;
      byName[base.name] = s;
    });
    const ids = readJson('custom_site_ids', []);
    if (Array.isArray(ids)) {
      ids.forEach(id => {
        if (!id || localStorage.getItem('canceled:' + id) === '1') return;
        const raw = readJson('site:' + id, null);
        if (!raw || !raw.name) return;
        const meta = readJson('sitemeta:' + id, null);
        const merged = (meta && typeof meta === 'object') ? { ...raw, ...meta } : { ...raw };
        if (!merged.name) merged.name = raw.name;
        const existing = byId[id] || byName[merged.name] || byName[raw.name];
        if (existing) {
          applySiteFields(existing, merged, id);
          if (Array.isArray(merged.steps)) existing.steps = mergeMainSteps(id, merged.steps);
          else existing.steps = mergeMainSteps(id, existing.steps);
          existing._mainId = existing._mainId || id;
          assignJobIds(existing);
          byId[id] = existing;
          byName[existing.name] = existing;
          return;
        }
        const s = makeScheduleFromMainSite(id, merged);
        assignJobIds(s);
        list.push(s);
        byId[id] = s;
        byName[s.name] = s;
      });
    }
    return list;
  }

  function getJobs(schedules) {
    const nameByBase = {};
    const stepByJobId = {};
    schedules.forEach(s => {
      if (s._baseName) nameByBase[s._baseName] = s.name;
      (s.steps || []).forEach(st => { if (st.jobId) stepByJobId[st.jobId] = { st, s }; });
    });
    const out = BASE_JOBS.filter(j => MY_TRADES.has(j.trade)).map(j => {
      const siteName = nameByBase[j.site] || j.site;
      const base = { ...j, site: siteName };
      const linked = stepByJobId[j.id];
      if (linked) {
        const ds = expandStepDatesForSite(linked.s, linked.st.date);
        if (linked.st.date) base.date = linked.st.date;
        if (linked.st.trade) base.trade = linked.st.trade;
        if (ds.length) { base.days = ds.length; base.dateKeys = ds; }
      }
      return applyJobPatch(base, 'wjob:' + j.id);
    });
    schedules.forEach(s => {
      (s.steps || []).forEach(st => {
        if (!st._syncJob || !st.jobId) return;
        const ds = expandStepDatesForSite(s, st.date);
        const base = {
          id: st.jobId,
          site: s.name,
          trade: st.trade,
          year: s.year,
          date: st.date || '미정',
          dateKeys: ds,
          days: ds.length || Number(st.days) || 1,
          rate: Number(st.rate) || 0,
          status: st.status || 'wait',
          bill: 'unbilled',
          memo: st.memo || '',
          past: s.contractStatus === 'past' || s.mainStatus === 'past'
        };
        out.push(applyJobPatch(base, 'wjob:' + st.jobId));
      });
    });
    return out;
  }

  // wjob:<jobId>는 여러 작업자가 함께 읽는 공용 값이라 상태(status)만 반영한다.
  // 청구 금액·메모·청구 상태·청구 일수는 작업자마다 다르므로 공용 패치에서 읽지 않고
  // 본인 worker_claim(작업자 고유 키)에서만 읽는다(getClaimState).
  function applyJobPatch(base, key) {
    const raw = localStorage.getItem(key);
    if (!raw) return base;
    const patch = parseJsonSafe(raw);
    if (!patch || typeof patch !== 'object') return base;
    const clean = { ...patch };
    delete clean.bill;
    delete clean.claimAmount;
    delete clean.claimNote;
    delete clean.days;
    return { ...base, ...clean };
  }

  function getScheduleGeo(s) {
    const def = SITE_GEO[s.name] || (s._mainId ? MAIN_DEFAULT_COORDS[s._mainId] : null) || null;
    const lat = (typeof s.lat === 'number' && !isNaN(s.lat)) ? s.lat : (def ? def.lat : null);
    const lng = (typeof s.lng === 'number' && !isNaN(s.lng)) ? s.lng : (def ? def.lng : null);
    const address = s.address || (def ? def.address : '') || '';
    return { lat, lng, address };
  }

  function getSiteShortName(s) {
    return s.shortName || s.name.replace('우지커피 ', '').replace('우지 ', '');
  }

  function updateHero(jobs, schedules) {
    const mySiteNames = new Set(jobs.map(j => j.site));
    const mapSites = schedules
      .filter(s => mySiteNames.has(s.name) && s.contractStatus !== 'past')
      .map(s => ({ s, geo: getScheduleGeo(s) }))
      .filter(x => x.geo.lat !== null || x.geo.address)
      .sort((a, b) => {
        // 계약 전 현장은 항상 맨 뒤로
        const ap = a.s.contractStatus === 'pre' ? 1 : 0;
        const bp = b.s.contractStatus === 'pre' ? 1 : 0;
        if (ap !== bp) return ap - bp;
        return scheduleStartKey(a.s).localeCompare(scheduleStartKey(b.s));
      });

    const countEl = document.getElementById('workerMapCount');
    const frameEl = document.getElementById('workerMapFrame');
    const chipsEl = document.getElementById('workerMapChips');
    const capEl = document.getElementById('workerMapCaption');
    const carBtn = document.getElementById('workerMapCarNaviBtn');
    const naviRow = document.getElementById('workerMapNaviRow');
    const kakaoLink = document.getElementById('workerNaviKakao');
    const naverLink = document.getElementById('workerNaviNaver');
    const tmapAppLink = document.getElementById('workerNaviTmapApp');
    const tmapBtn = document.getElementById('workerNaviTmapBtn');
    const tmapInput = document.getElementById('workerNaviTmapInput');
    const specWrap = document.getElementById('workerMapSpecialWrap');
    const specBox = document.getElementById('workerMapSpecialBox');
    if (!countEl || !frameEl || !chipsEl || !capEl) return;

    function closeNaviRow() {
      if (naviRow) naviRow.style.display = 'none';
      if (tmapInput) tmapInput.style.display = 'none';
    }

    countEl.textContent = mapSites.length + '곳';
    if (!mapSites.length) {
      chipsEl.innerHTML = '';
      capEl.textContent = '배정된 현장이 없어요.';
      capEl.onclick = null;
      closeNaviRow();
      if (carBtn) carBtn.style.display = 'none';
      if (specWrap) specWrap.style.display = 'none';
      return;
    }
    if (specWrap) specWrap.style.display = 'flex';

    if (!selectedMapSiteName || !mapSites.some(x => x.s.name === selectedMapSiteName)) {
      selectedMapSiteName = mapSites[0].s.name;
    }
    const curEntry = mapSites.find(x => x.s.name === selectedMapSiteName) || mapSites[0];
    const cur = curEntry.s;
    const geo = curEntry.geo;
    const isPre = cur.contractStatus === 'pre';
    const shortName = getSiteShortName(cur);

    if (geo.lat !== null && geo.lng !== null) {
      const nextSrc = buildOsmUrl(geo.lat, geo.lng);
      if (nextSrc !== lastRenderedWorkerMapSrc) {
        frameEl.src = nextSrc;
        lastRenderedWorkerMapSrc = nextSrc;
      }
    }

    capEl.textContent = `${shortName}${isPre ? ' (계약 전)' : ''} · ${geo.address || (geo.lat !== null ? '대략 위치 표시' : '주소가 아직 없어요')}`;

    // 내비 버튼은 고정 HTML이 아니라 지금 고른 현장의 좌표·이름·주소로 매번 새로 만든다
    // (동기화로 새로 생긴 현장도 바로 동작)
    const encName = encodeURIComponent(cur.name);
    const appNameEnc = encodeURIComponent(WORKER_APP_URL);
    let hasNavi = false;
    if (geo.lat !== null && geo.lng !== null) {
      const latS = geo.lat.toFixed(6);
      const lngS = geo.lng.toFixed(6);
      if (kakaoLink) { kakaoLink.href = `kakaomap://route?ep=${latS},${lngS}&by=car`; kakaoLink.style.display = ''; }
      if (naverLink) { naverLink.href = `nmap://navigation?dlat=${latS}&dlng=${lngS}&dname=${encName}&appname=${appNameEnc}`; naverLink.style.display = ''; }
      if (tmapAppLink) { tmapAppLink.href = `tmap://route?goalname=${encName}&goalx=${lngS}&goaly=${latS}`; tmapAppLink.style.display = ''; }
      hasNavi = true;
    } else if (geo.address) {
      const encAddr = encodeURIComponent(geo.address);
      if (kakaoLink) { kakaoLink.href = `kakaomap://search?q=${encAddr}`; kakaoLink.style.display = ''; }
      if (naverLink) { naverLink.href = `nmap://search?query=${encAddr}&appname=${appNameEnc}`; naverLink.style.display = ''; }
      if (tmapAppLink) tmapAppLink.style.display = 'none';
      hasNavi = true;
    } else {
      if (kakaoLink) kakaoLink.style.display = 'none';
      if (naverLink) naverLink.style.display = 'none';
      if (tmapAppLink) tmapAppLink.style.display = 'none';
    }
    closeNaviRow();
    if (carBtn) carBtn.style.display = hasNavi ? '' : 'none';
    if (tmapBtn && tmapInput) {
      tmapInput.value = geo.address || cur.name;
      tmapBtn.style.display = hasNavi ? '' : 'none';
      tmapBtn.onclick = () => {
        tmapInput.style.display = 'block';
        tmapInput.focus();
        tmapInput.select();
        showToast('주소를 길게 눌러 복사한 뒤 티맵에 붙여 넣으세요.');
      };
    }
    if (naviRow) {
      capEl.onclick = () => {
        if (!hasNavi) return;
        const isOpen = naviRow.style.display !== 'none';
        naviRow.style.display = isOpen ? 'none' : 'flex';
        if (isOpen && tmapInput) tmapInput.style.display = 'none';
      };
      if (carBtn) carBtn.onclick = () => { capEl.click(); };
    } else {
      capEl.onclick = null;
    }

    if (specBox) {
      const byId = cur._mainId ? localStorage.getItem('specialnote:' + cur._mainId) : null;
      const savedSpec = ((byId !== null ? byId : localStorage.getItem('specialnote:' + cur.name)) || '').trim();
      if (savedSpec) {
        specBox.textContent = savedSpec;
        specBox.classList.remove('empty');
      } else {
        specBox.textContent = '등록된 특이사항이 없어요. (사장 앱과 실시간 연결 시 자동 표시됩니다)';
        specBox.classList.add('empty');
      }
    }

    chipsEl.innerHTML = mapSites.map(({ s }) => {
      const short = getSiteShortName(s);
      const pre = s.contractStatus === 'pre';
      const active = s.name === cur.name;
      return `<button class="map-site-chip ${pre ? 'is-pre' : ''} ${active ? 'active' : ''}" data-ms="${esc(s.name)}" type="button">${esc(short)}${pre ? ' (전)' : ''}</button>`;
    }).join('');
    chipsEl.querySelectorAll('[data-ms]').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedMapSiteName = btn.dataset.ms;
        updateHero(jobs, schedules);
      });
    });
  }

  function claimStatusBadge(paid) {
    return paid ? { cls: 'paid', text: '지급 완료' } : { cls: 'billed', text: '청구 중 (지급 대기)' };
  }
  // 지급 완료(bill_claim_paid:<claimId> === '1')된 청구는 수정·삭제를 막는다.
  // 화면 잠금은 submitClaim의 저장 시점 가드와 함께 두 겹으로 동작한다(개발자도구 우회 방지).
  const CLAIM_LOCK_STATE_TEXT = '지급 완료 · 수정 불가';
  const CLAIM_LOCK_NOTE = '지급 완료된 청구는 수정·삭제할 수 없어요. 정정이 필요하면 관리자에게 요청해 주세요.';
  function isClaimPaidNow(claimId) {
    return !!claimId && localStorage.getItem('bill_claim_paid:' + claimId) === '1';
  }

  function renderJobCard(j, allowClaim) {
    const cs = getClaimState(j);
    const entries = cs.entries;
    // 금액·메모·청구 일수는 내 청구(worker_claim, 작업자 고유 키·팀원 키)가 있을 때만 그 값을 쓴다.
    // 다른 작업자 계정이 같은 공정에 청구한 금액·메모·상태는 내 화면에 절대 보이지 않는다.
    const baseAmt = (Number(j.days) || 0) * (Number(j.rate) || 0);
    const totalClaim = cs.totalAmount;
    const amt = cs.hasClaim ? (totalClaim > 0 ? totalClaim : baseAmt) : baseAmt;
    // 비용 청구 탭에서는 사장님이 지급 완료('1')했는지, 청구만 올라가 대기 중인지 배지로 보여 준다.
    const claimBadgeText = cs.paid ? '지급 완료' : (cs.paidCount > 0 ? `일부 지급 (${cs.paidCount}/${entries.length})` : '청구 중 (지급 대기)');
    const claimBadgeCls = cs.paid ? 'paid' : 'billed';
    const settled = !cs.hasClaim && j.bill === 'paid'; // 기본 예시의 정산 완료 공정
    const badgeCls = allowClaim ? (cs.hasClaim ? claimBadgeCls : (settled ? 'paid' : 'unbilled')) : j.status;
    const badgeText = allowClaim ? (cs.hasClaim ? claimBadgeText : (settled ? BILL_LABEL.paid : BILL_LABEL.unbilled)) : STATUS_LABEL[j.status];
    const showClaimBtn = allowClaim && !cs.paid && !settled;
    const hasExistingClaim = cs.hasClaim;
    // 작업 완료(done) 상태일 때만 새로 청구할 수 있다. 이미 올린 청구는 수정할 수 있다.
    const claimAllowed = j.status === 'done' || hasExistingClaim;
    const claimBtnLabel = hasExistingClaim ? '청구 내역 수정' : '비용 청구하기';
    const amtText = amt > 0 ? won(amt) : '일당 미정';
    const jobSubText = cs.hasClaim
      ? `${esc(j.date)} · 청구 ${entries.length}건 · 합계 ${won(totalClaim)}`
      : `${esc(j.date)} · ${j.days}일 · ${amtText}`;
    const claimNote = cs.self ? cs.self.note : '';
    // 비용 청구 탭: 내가 올린 모든 건(본인 + 추가한 팀원 건들)을 건별로 상태·금액과 함께 따로 보여 준다.
    const entryListHtml = (allowClaim && entries.length) ? `
      <div class="claim-entry-list">
        ${entries.map(e => {
          const st = claimStatusBadge(e.paid);
          const who = (e.kind === 'member' ? '팀원' : '본인') + (e.workerName ? ' · ' + esc(e.workerName) : '');
          const metaParts = [];
          if (e.days > 0) metaParts.push(e.days + '일');
          if (e.bankAccount) metaParts.push('입금 계좌: ' + esc(e.bankAccount));
          return `<div class="claim-entry" data-entry-id="${esc(e.claimId)}">
            <div class="claim-entry-top">
              <span class="claim-entry-who">${who}</span>
              <span class="claim-entry-amt">${won(e.amount)}</span>
            </div>
            <div class="claim-entry-meta">
              <span class="claim-entry-info">${metaParts.join(' · ')}</span>
              <span class="badge ${st.cls}">${st.text}</span>
            </div>
            ${e.note ? `<p class="claim-entry-note">청구 메모: ${esc(e.note)}</p>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${entries.length > 1 ? `<div class="claim-entry-total"><span>합계</span><b>${won(totalClaim)}</b></div>` : ''}
    ` : '';
    // 다른 탭(전체 공정표·내 공정)에서는 기존처럼 청구 상태 줄만 간단히 보여 준다.
    const stateLineHtml = (!allowClaim && cs.hasClaim)
      ? (entries.length === 1
          ? `<p class="claim-state-line"><span class="badge ${claimBadgeCls}">${claimBadgeText}</span></p>`
          : `<p class="claim-state-line"><span class="badge ${claimBadgeCls}">${claimBadgeText}</span><span class="claim-count-text">청구 ${entries.length}건 · 합계 ${won(totalClaim)}</span></p>`)
      : '';
    const selfNoteHtml = (!allowClaim && claimNote) ? `<p class="note-box">청구 메모: ${esc(claimNote)}</p>` : '';
    const jobMemoHtml = (j.memo && !(cs.hasClaim && entries.some(e => e.note))) ? `<p class="note-box">${esc(j.memo)}</p>` : '';
    const box = document.createElement('div');
    box.className = 'job-box';
    box.innerHTML = `
      <div class="job-head">
        <div>
          <p class="job-name">${esc(j.site)} · ${esc(j.trade)}</p>
          <p class="job-sub">${jobSubText}</p>
        </div>
        <span class="badge ${badgeCls}">${badgeText}</span>
      </div>
      ${stateLineHtml}
      ${entryListHtml}
      ${selfNoteHtml}
      ${jobMemoHtml}
      ${allowClaim
        ? (showClaimBtn
            ? (claimAllowed
                ? `<button class="btn ${hasExistingClaim?'':'primary'}" data-claim="1" type="button">${claimBtnLabel}</button>`
                : `<button class="btn" type="button" disabled aria-disabled="true" style="opacity:.5;cursor:not-allowed;" data-claim-locked="1">완료 후 청구 가능</button>
                   <p class="note-box" style="margin-top:2px;">'작업 완료'로 바꾸면 청구할 수 있어요.</p>`)
            : '')
        : `<div class="btn-row">
            <button class="btn ${j.status==='confirm'?'active-state':''}" data-st="confirm" type="button">확인</button>
            <button class="btn ${j.status==='ready'?'active-state':''}" data-st="ready" type="button">준비 완료</button>
            <button class="btn ${j.status==='done'?'active-state':''}" data-st="done" type="button">작업 완료</button>
          </div>`
      }
    `;
    if (showClaimBtn && claimAllowed) {
      box.querySelector('[data-claim]').addEventListener('click', () => openClaim(j));
    }
    if (!allowClaim) {
      box.querySelectorAll('[data-st]').forEach(btn => {
        btn.addEventListener('click', () => {
          saveJobPatch(j.id, { status: btn.dataset.st });
          showToast(`'${STATUS_LABEL[btn.dataset.st]}'으로 표시했어요.`);
          render();
        });
      });
    }
    return box;
  }

  function buildMonthGroupsHtml(days, cellW) {
    const groups = [];
    days.forEach(x => {
      const label = `${x.y}년 ${x.m}월`;
      if (!groups.length || groups[groups.length - 1].label !== label) {
        groups.push({ label, short: `${x.m}월`, count: 1 });
      } else {
        groups[groups.length - 1].count++;
      }
    });
    return `<div class="gantt-months">${groups.map(g => `<div class="gantt-month-span" style="flex:0 0 ${g.count * cellW}px;width:${g.count * cellW}px"><span class="gantt-month-label">${g.count >= 4 ? g.label : g.short}</span></div>`).join('')}</div>`;
  }

  function buildYearDays(year) {
    const startDate = new Date(year, 0, 1);
    const endDate = new Date(year, 11, 31);
    const totalDays = Math.round((endDate - startDate) / 86400000) + 1;
    const days = [];
    const dayIndex = {};
    const monthStartIdx = {};
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      const m = d.getMonth() + 1;
      const day = d.getDate();
      if (day === 1) monthStartIdx[m] = i;
      const key = `${d.getFullYear()}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      days.push({ key, y: d.getFullYear(), dow: d.getDay(), m, day });
      dayIndex[key] = i;
    }
    return { days, dayIndex, monthStartIdx, totalDays };
  }

  // 연도 칩 목록: 지금 연도(12월이면 내년도 자동) + 현장 기간·공정 날짜가 걸친 모든 해
  function getGanttYears(schedules, jobs) {
    const now = new Date();
    const curY = now.getFullYear();
    const set = new Set([curY]);
    if (now.getMonth() === 11) set.add(curY + 1);
    (schedules || []).forEach(s => {
      const r = getScheduleYearRange(s);
      if (r.y1) set.add(r.y1);
      if (r.y2) set.add(r.y2);
    });
    (jobs || []).forEach(j => {
      const keys = (Array.isArray(j.dateKeys) && j.dateKeys.length) ? j.dateKeys : expandDates(j.date, j.year);
      keys.forEach(k => { const y = Number(String(k).slice(0, 4)); if (y) set.add(y); });
    });
    return [...set].sort((a, b) => b - a);
  }

  function pickGanttYear(years) {
    const curY = new Date().getFullYear();
    if (years.includes(ganttYear)) return ganttYear;
    ganttYear = years.includes(curY) ? curY : years[0];
    return ganttYear;
  }

  // 공정표 연도 줄: 현재 연도·전년도(및 다음 해)까지만 기본 표시, 그 이전 과거 연도는 ⋯ 버튼 안으로 접는다
  // (매년 new Date() 기준으로 자동 동작)
  function buildYearChipsHtml(years) {
    const curY = new Date().getFullYear();
    const visibleYears = years.filter(y => y >= curY - 1);
    const olderYears = years.filter(y => y < curY - 1);
    const olderOpen = ganttOlderYearsOpen || ganttYear < curY - 1;
    const chipHtml = y => `<button class="chip ${y===ganttYear?'active':''}" data-gy="${y}" type="button">${y}년</button>`;
    const moreHtml = olderYears.length
      ? `<button class="gantt-year-more${olderOpen ? ' active' : ''}" data-gy-more type="button" aria-label="지난 연도 더 보기" aria-expanded="${olderOpen}" aria-pressed="${olderOpen}"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"></circle><circle cx="12" cy="12" r="1.9"></circle><circle cx="19" cy="12" r="1.9"></circle></svg></button>`
      : '';
    return `<div class="chips gantt-year-chips" style="padding:0 6px 2px;" aria-label="공정표 연도 선택">
      ${visibleYears.map(chipHtml).join('')}${moreHtml}${olderOpen ? olderYears.map(chipHtml).join('') : ''}
    </div>`;
  }
  function wireYearChips(card) {
    const curY = new Date().getFullYear();
    card.querySelectorAll('[data-gy]').forEach(b => {
      b.addEventListener('click', () => {
        const y = Number(b.dataset.gy);
        ganttOlderYearsOpen = y < curY - 1;
        ganttYear = y;
        try { sessionStorage.setItem('wk_gantt_year', String(ganttYear)); } catch (_) {}
        render();
      });
    });
    const moreBtn = card.querySelector('[data-gy-more]');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        const olderOpen = ganttOlderYearsOpen || ganttYear < curY - 1;
        ganttOlderYearsOpen = !olderOpen;
        render();
      });
    }
  }

  // 같은 현장에서 겹치는 공정을 사선 대신 위아래 층(lane)으로 쌓는다 (메인 앱과 같은 계산)
  function stackLanes(placed) {
    placed.sort((a, b) => a.i0 - b.i0 || a.i1 - b.i1);
    const laneEnds = [];
    placed.forEach(p => {
      let lane = laneEnds.findIndex(endIdx => p.i0 > endIdx);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(p.i1);
      } else {
        laneEnds[lane] = p.i1;
      }
      p.lane = lane;
    });
    return laneEnds.length;
  }

  // 막대 글씨 크기·두 글자 약칭: 메인 앱 renderGantt과 동일 규칙
  function decorateSegLabel(seg, tradeName, barW) {
    const shortTrade = tradeName === '전기조명' ? '조명' : tradeName;
    const barLabel = (barW < 52 && shortTrade.length > 2) ? shortTrade.slice(0, 2) : shortTrade;
    const availW = Math.max(12, barW - 6);
    let textW = 0;
    for (const ch of barLabel) textW += ch.charCodeAt(0) > 127 ? 1 : 0.6;
    seg.textContent = barLabel;
    const oneLineSize = availW / Math.max(textW, 1);
    if (oneLineSize >= 12) {
      seg.style.fontSize = '12px';
    } else if (oneLineSize >= 8.5) {
      seg.style.fontSize = `${Math.floor(oneLineSize * 10) / 10}px`;
      seg.style.letterSpacing = '-0.04em';
    } else if (shortTrade.length >= 3) {
      const twoLineSize = Math.max(7.5, Math.min(10.5, Math.floor((availW / Math.ceil(textW / 2)) * 10) / 10));
      seg.style.fontSize = `${twoLineSize}px`;
      seg.style.letterSpacing = '-0.04em';
      seg.style.whiteSpace = 'normal';
      seg.style.lineHeight = '1.08';
      seg.style.textAlign = 'center';
      seg.style.wordBreak = 'break-all';
    } else {
      seg.style.fontSize = `${Math.max(7, Math.floor(oneLineSize * 10) / 10)}px`;
      seg.style.letterSpacing = '-0.06em';
    }
    return { shortTrade, barLabel };
  }

  function wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, storageKey, visCountEl, dayIndex, days) {
    const emptyRow = document.createElement('div');
    emptyRow.style.cssText = 'display:none;padding:18px 12px;font-size:13px;color:var(--quiet);';
    emptyRow.textContent = '이 기간에는 잡힌 공사가 없어요. 위쪽 월 버튼으로 이동해 보세요.';
    const tracksParent = rowItems.length ? rowItems[0].trackEl.parentNode : card.querySelector('.gantt-inner');
    tracksParent.appendChild(emptyRow);

    function updateVisibleRows() {
      const vw = scrollEl.clientWidth || 300;
      const sl = scrollEl.scrollLeft;
      const visStart = Math.floor(sl / cellW);
      const visEnd = Math.ceil((sl + vw) / cellW);
      let shown = 0;
      rowItems.forEach(item => {
        const ok = item.maxIdx >= visStart && item.minIdx <= visEnd;
        item.leftEl.style.display = ok ? 'flex' : 'none';
        item.trackEl.style.display = ok ? 'flex' : 'none';
        if (ok) shown++;
      });
      emptyRow.style.display = shown === 0 ? 'block' : 'none';
      if (visCountEl) visCountEl.textContent = shown ? `현재 ${shown}곳` : '일정 없음';
      // 지금 보이는 달에 맞춰 월 칩(순수 텍스트)의 선택 상태를 갱신
      const firstIdx = Math.min(days.length - 1, Math.max(0, Math.floor((sl + 8) / cellW)));
      const curMonth = days[firstIdx] ? days[firstIdx].m : 1;
      card.querySelectorAll('[data-gm]').forEach(b => b.classList.toggle('active', Number(b.dataset.gm) === curMonth));
    }

    card.querySelectorAll('[data-gm]').forEach(b => {
      b.addEventListener('click', () => {
        const m = Number(b.dataset.gm);
        const idx = monthStartIdx[m] || 0;
        scrollEl.scrollLeft = Math.max(0, idx * cellW - 8);
        sessionStorage.setItem(storageKey, String(scrollEl.scrollLeft));
        updateVisibleRows();
      });
    });

    let rafId = null;
    scrollEl.addEventListener('scroll', () => {
      sessionStorage.setItem(storageKey, String(scrollEl.scrollLeft));
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        updateVisibleRows();
      });
    }, { passive: true });

    scrollEl.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        scrollEl.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
    let dragDown = false, dragMoved = false, dragStartX = 0, dragStartLeft = 0;
    scrollEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      dragDown = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartLeft = scrollEl.scrollLeft;
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragDown) return;
      const dx = e.clientX - dragStartX;
      if (!dragMoved && Math.abs(dx) > 5) {
        dragMoved = true;
        scrollEl.classList.add('is-dragging');
      }
      if (dragMoved) {
        scrollEl.scrollLeft = dragStartLeft - dx;
      }
    });
    window.addEventListener('mouseup', () => {
      if (!dragDown) return;
      dragDown = false;
      scrollEl.classList.remove('is-dragging');
    });
    scrollEl.addEventListener('click', (e) => {
      if (dragMoved) {
        e.preventDefault();
        e.stopPropagation();
        dragMoved = false;
      }
    }, true);

    const saved = sessionStorage.getItem(storageKey);
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    const todayIdx = (dayIndex && dayIndex[todayKey] !== undefined) ? dayIndex[todayKey] : undefined;
    const latestMin = rowItems.length ? Math.min(...rowItems.map(r => r.minIdx)) : 0;
    const isCurYear = !!(days && days.length && days[0].y === now.getFullYear());
    const fallbackIdx = todayIdx !== undefined
      ? Math.max(0, todayIdx - 1)
      : (isCurYear ? (monthStartIdx[now.getMonth() + 1] ?? latestMin) : latestMin);
    const firstFlagKey = '_wkInit_' + storageKey;
    const isFresh = !window[firstFlagKey];
    window[firstFlagKey] = true;
    const initScroll = (!isFresh && saved !== null)
      ? Number(saved)
      : Math.max(0, fallbackIdx * cellW - 8);
    if (isFresh) sessionStorage.setItem(storageKey, String(initScroll));

    requestAnimationFrame(() => {
      scrollEl.scrollLeft = initScroll;
      updateVisibleRows();
    });
    if (isFresh) {
      setTimeout(() => {
        if (Math.abs((scrollEl.scrollLeft || 0) - initScroll) > 4) {
          scrollEl.scrollLeft = initScroll;
          updateVisibleRows();
        }
      }, 90);
    }
  }

  function renderWorkerGantt(jobs, schedules) {
    const cellW = 34;
    const dows = ['일','월','화','수','목','금','토'];
    const years = getGanttYears(schedules, jobs);
    pickGanttYear(years);
    const { days, dayIndex, monthStartIdx, totalDays } = buildYearDays(ganttYear);
    const gridBg = `linear-gradient(to right, var(--t-gantt-grid) 1px, transparent 1px)`;

    const jobById = {};
    jobs.forEach(j => { jobById[j.id] = j; });
    const legendTrades = getVisibleTrades();

    const card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '16px 10px';
    card.innerHTML = `
      <div class="cal-head" style="padding:0 6px">
        <h2>현장별 공정표</h2>
        <span id="wgVisCount" style="font-size:12px;color:var(--quiet);font-weight:600;">좌우로 밀어 보기</span>
      </div>
      ${buildYearChipsHtml(years)}
      <div class="chips" style="padding:0 6px 2px;" aria-label="월 바로 이동">
        ${Array.from({length: 12}, (_, i) => i + 1).map(m => `<button class="chip" data-gm="${m}" type="button">${m}월</button>`).join('')}
      </div>
      <div class="gantt-shell">
        <div class="gantt-left">
          <div class="gantt-left-head">현장</div>
          <div id="wgLeft"></div>
        </div>
        <div class="gantt-scroll">
          <div class="gantt-inner" style="width:${totalDays * cellW}px">
            ${buildMonthGroupsHtml(days, cellW)}
            <div class="gantt-dates">
              ${(() => { const _n = new Date(); const _tk = `${_n.getFullYear()}-${String(_n.getMonth()+1).padStart(2,'0')}-${String(_n.getDate()).padStart(2,'0')}`; return days.map(x => { const _hol = isKoreanHoliday(x.key); const _sat = x.dow === 6 && !_hol; const _sun = x.dow === 0; const _cls = ['gantt-day', (x.dow===0||x.dow===6)?'wknd':'', _sat?'is-sat':'', _sun?'is-sun':'', _hol?'is-holiday':'', x.key===_tk?'is-today':''].filter(Boolean).join(' '); return `<div class="${_cls}"><span>${dows[x.dow]}</span><b>${x.day}</b></div>`; }).join(''); })()}
            </div>
            <div id="wgTracks"></div>
          </div>
        </div>
      </div>
      <div class="cal-legend">
        <span class="cal-legend-item"><span class="cal-dot" style="background:transparent;border:2px dashed #2563EB;"></span>계약 전(테두리)</span>
        <span class="cal-legend-item"><span class="cal-dot status-ready" style="--dot-color:#2563EB"></span>준비 완료(테두리 강조)</span>
        <span class="cal-legend-item"><span class="cal-dot status-done"></span>완료(무채색)</span>
        ${legendTrades.map(t => `<span class="cal-legend-item"><span class="cal-dot" style="--dot-color:${esc(t.color)}"></span>${esc(t.name)}</span>`).join('')}
      </div>
      <p class="note-box"><b>${ganttYear}년 1년 치</b>가 한 줄로 펼쳐져 있고, <b>지금 화면에 보이는 달에 내 공정이 걸린 현장만</b> 왼쪽에 뜹니다. <b>계약 전</b> 현장은 점선 테두리로 보여요. 본인 공정(${esc(getMyTradesLabel())}) 칸만 눌러 상태를 바꿀 수 있습니다.${getMyTradesLabel() === '미설정' ? ' 로그인하면 내 공정만 표시됩니다.' : ''}</p>
    `;
    wireYearChips(card);

    const scrollEl = card.querySelector('.gantt-scroll');
    const leftEl = card.querySelector('#wgLeft');
    const tracksEl = card.querySelector('#wgTracks');
    const rowItems = [];
    const visibleSchedules = schedules.filter(s =>
      (s.steps || []).some(st => MY_TRADES.has(st.trade) && st.jobId && jobById[st.jobId])
    );
    visibleSchedules.forEach(s => {
      const isPreSite = s.contractStatus === 'pre';
      const short = getSiteShortName(s);
      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.innerHTML = `<span>${esc(short)}</span><span class="gp">${isPreSite ? '계약 전' : esc(getSchedulePeriodText(s))}</span>`;
      leftEl.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.backgroundImage = gridBg;
      tr.style.backgroundSize = `${cellW}px 100%`;
      tr.style.backgroundRepeat = 'repeat-x';

      const placed = [];
      let minIdx = 99999, maxIdx = -1;
      (s.steps || []).forEach((st, idx) => {
        const all = expandStepDatesForSite(s, st.date);
        if (!all.length) return;
        const inYear = all.filter(k => dayIndex[k] !== undefined);
        if (!inYear.length) return;
        const i0 = dayIndex[inYear[0]];
        const i1 = dayIndex[inYear[inYear.length - 1]];
        if (i0 === undefined || i1 === undefined || i1 < i0) return;
        if (i0 < minIdx) minIdx = i0;
        if (i1 > maxIdx) maxIdx = i1;
        placed.push({ st, idx, i0, i1 });
      });
      const laneCount = Math.max(1, stackLanes(placed));
      const laneH = 28;
      const laneGap = 4;
      const rowPad = 6;
      // 공정을 더 넣을 빈 줄 1줄을 항상 남긴다 (메인 앱과 동일)
      const totalLanes = laneCount + 1;
      const dynRowH = Math.max(66, rowPad * 2 + totalLanes * laneH + (totalLanes - 1) * laneGap);
      tr.style.height = dynRowH + 'px';
      lr.style.height = dynRowH + 'px';

      placed.forEach(({ st, i0, i1, lane }) => {
        const isMine = MY_TRADES.has(st.trade);
        const linkedJob = isMine && st.jobId ? jobById[st.jobId] : null;
        const status = linkedJob ? linkedJob.status : st.status;
        const segColor = st.color || tradeColor(st.trade);
        const seg = document.createElement('button');
        const classes = ['gantt-seg'];
        if (isPreSite) classes.push('status-pre');
        else if (status === 'ready') classes.push('status-ready');
        else if (status === 'done') classes.push('status-done');
        if (!isMine) classes.push('other-trade');
        seg.className = classes.join(' ');
        seg.type = 'button';
        const barW = (i1 - i0 + 1) * cellW - 1;
        seg.style.left = (i0 * cellW + 0.5) + 'px';
        seg.style.top = (rowPad + lane * (laneH + laneGap)) + 'px';
        seg.style.height = laneH + 'px';
        seg.style.width = barW + 'px';
        seg.style.setProperty('--seg-color', segColor);
        seg.style.background = isPreSite ? 'transparent' : segColor;
        decorateSegLabel(seg, st.trade, barW);
        const statusLabel = STATUS_LABEL[status] || status || '';
        const fullText = `${s.name} · ${st.trade} (${st.date || '미정'}) · ${isPreSite ? '계약 전' : statusLabel}`;
        seg.title = fullText;
        seg.setAttribute('aria-label', fullText);
        seg.dataset.full = fullText;
        if (linkedJob) {
          seg.addEventListener('click', () => {
            const next = status === 'wait' ? 'confirm' : (status === 'confirm' ? 'ready' : (status === 'ready' ? 'done' : 'wait'));
            saveJobPatch(linkedJob.id, { status: next });
            showToast(`${st.trade} (${st.date || '미정'}) → '${STATUS_LABEL[next]}'`);
            render();
          });
        } else {
          seg.addEventListener('click', () => showToast(fullText));
        }
        tr.appendChild(seg);
      });
      tracksEl.appendChild(tr);
      if (minIdx <= maxIdx) rowItems.push({ minIdx, maxIdx, leftEl: lr, trackEl: tr });
      else { lr.remove(); tr.remove(); }
    });
    wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, 'wk_gantt_scroll_all_' + ganttYear, card.querySelector('#wgVisCount'), dayIndex, days);
    return card;
  }

  function renderMineOnlyGantt(jobs, schedules) {
    const cellW = 34;
    const dows = ['일','월','화','수','목','금','토'];
    const years = getGanttYears(schedules, jobs);
    pickGanttYear(years);
    const { days, dayIndex, monthStartIdx, totalDays } = buildYearDays(ganttYear);
    const gridBg = `linear-gradient(to right, var(--t-gantt-grid) 1px, transparent 1px)`;

    const contractBySite = {};
    const orderBySite = {};
    schedules.forEach((s, i) => { contractBySite[s.name] = s.contractStatus; orderBySite[s.name] = i; });

    const bySite = {};
    const siteOrder = [];
    jobs.forEach(j => {
      if (!bySite[j.site]) { bySite[j.site] = []; siteOrder.push(j.site); }
      bySite[j.site].push(j);
    });
    siteOrder.sort((a, b) => {
      const ap = contractBySite[a] === 'pre' ? 1 : 0;
      const bp = contractBySite[b] === 'pre' ? 1 : 0;
      if (ap !== bp) return ap - bp;
      return (orderBySite[a] ?? 999) - (orderBySite[b] ?? 999);
    });

    const card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '16px 10px';
    card.innerHTML = `
      <div class="cal-head" style="padding:0 6px">
        <h2>내 공정만 보기 (${esc(getMyTradesLabel())})</h2>
        <span id="myVisCount" style="font-size:12px;color:var(--quiet);font-weight:600;">좌우로 밀어 보기</span>
      </div>
      ${buildYearChipsHtml(years)}
      <div class="chips" style="padding:0 6px 2px;" aria-label="월 바로 이동">
        ${Array.from({length: 12}, (_, i) => i + 1).map(m => `<button class="chip" data-gm="${m}" type="button">${m}월</button>`).join('')}
      </div>
      <div class="gantt-shell">
        <div class="gantt-left">
          <div class="gantt-left-head">현장</div>
          <div id="myLeft"></div>
        </div>
        <div class="gantt-scroll">
          <div class="gantt-inner" style="width:${totalDays * cellW}px">
            ${buildMonthGroupsHtml(days, cellW)}
            <div class="gantt-dates">
              ${(() => { const _n = new Date(); const _tk = `${_n.getFullYear()}-${String(_n.getMonth()+1).padStart(2,'0')}-${String(_n.getDate()).padStart(2,'0')}`; return days.map(x => { const _hol = isKoreanHoliday(x.key); const _sat = x.dow === 6 && !_hol; const _sun = x.dow === 0; const _cls = ['gantt-day', (x.dow===0||x.dow===6)?'wknd':'', _sat?'is-sat':'', _sun?'is-sun':'', _hol?'is-holiday':'', x.key===_tk?'is-today':''].filter(Boolean).join(' '); return `<div class="${_cls}"><span>${dows[x.dow]}</span><b>${x.day}</b></div>`; }).join(''); })()}
            </div>
            <div id="myTracks"></div>
          </div>
        </div>
      </div>
      <div class="cal-legend">
        <span class="cal-legend-item"><span class="cal-dot" style="background:transparent;border:2px dashed #2563EB;"></span>계약 전(테두리)</span>
        <span class="cal-legend-item"><span class="cal-dot status-ready" style="--dot-color:#2563EB"></span>준비 완료(테두리 강조)</span>
        <span class="cal-legend-item"><span class="cal-dot status-done"></span>완료(무채색)</span>
        ${[...MY_TRADES].map(name => `<span class="cal-legend-item"><span class="cal-dot" style="--dot-color:${esc(tradeColor(name))}"></span>${esc(name)}</span>`).join('')}
      </div>
      <p class="note-box"><b>${ganttYear}년</b> 내 공정만 쏙 골라 보여 줍니다. 막대 칸을 누르면 바로 상태가 바뀌어요.</p>
    `;
    wireYearChips(card);

    const scrollEl = card.querySelector('.gantt-scroll');
    const leftEl = card.querySelector('#myLeft');
    const tracksEl = card.querySelector('#myTracks');
    const rowItems = [];
    siteOrder.forEach(siteName => {
      const list = bySite[siteName];
      const isPreSite = contractBySite[siteName] === 'pre';
      const short = siteName.replace('우지커피 ', '').replace('우지 ', '');
      const placed = [];
      let minIdx = 99999, maxIdx = -1;
      list.forEach(j => {
        const keys = (Array.isArray(j.dateKeys) && j.dateKeys.length) ? j.dateKeys : expandDates(j.date, j.year);
        const inYear = keys.filter(k => dayIndex[k] !== undefined);
        if (!inYear.length) return;
        const i0 = dayIndex[inYear[0]];
        const i1 = dayIndex[inYear[inYear.length - 1]];
        if (i0 === undefined || i1 === undefined || i1 < i0) return;
        if (i0 < minIdx) minIdx = i0;
        if (i1 > maxIdx) maxIdx = i1;
        placed.push({ j, i0, i1 });
      });
      if (!placed.length) return;

      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.innerHTML = `<span>${esc(short)}</span><span class="gp">${isPreSite ? '계약 전' : placed.length + '건'}</span>`;
      leftEl.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.backgroundImage = gridBg;
      tr.style.backgroundSize = `${cellW}px 100%`;
      tr.style.backgroundRepeat = 'repeat-x';

      const laneCount = Math.max(1, stackLanes(placed));
      const laneH = 28;
      const laneGap = 4;
      const rowPad = 6;
      const totalLanes = laneCount + 1;
      const dynRowH = Math.max(66, rowPad * 2 + totalLanes * laneH + (totalLanes - 1) * laneGap);
      tr.style.height = dynRowH + 'px';
      lr.style.height = dynRowH + 'px';

      placed.forEach(({ j, i0, i1, lane }) => {
        const segColor = j.color || tradeColor(j.trade);
        const seg = document.createElement('button');
        const cls = isPreSite ? 'status-pre' : (j.status === 'ready' ? 'status-ready' : (j.status === 'done' ? 'status-done' : ''));
        seg.className = `gantt-seg ${cls}`;
        seg.type = 'button';
        const barW = (i1 - i0 + 1) * cellW - 1;
        seg.style.left = (i0 * cellW + 0.5) + 'px';
        seg.style.top = (rowPad + lane * (laneH + laneGap)) + 'px';
        seg.style.height = laneH + 'px';
        seg.style.width = barW + 'px';
        seg.style.setProperty('--seg-color', segColor);
        seg.style.background = isPreSite ? 'transparent' : segColor;
        decorateSegLabel(seg, j.trade, barW);
        const fullText = `${short} ${j.trade} (${j.date || '미정'}) · ${isPreSite ? '계약 전' : (STATUS_LABEL[j.status] || j.status || '')}`;
        seg.title = fullText;
        seg.setAttribute('aria-label', fullText);
        seg.dataset.full = fullText;
        seg.addEventListener('click', () => {
          const next = j.status === 'wait' ? 'confirm' : (j.status === 'confirm' ? 'ready' : (j.status === 'ready' ? 'done' : 'wait'));
          saveJobPatch(j.id, { status: next });
          showToast(`${j.trade} (${j.date || '미정'}) → '${STATUS_LABEL[next]}'`);
          render();
        });
        tr.appendChild(seg);
      });
      tracksEl.appendChild(tr);
      rowItems.push({ minIdx, maxIdx, leftEl: lr, trackEl: tr });
    });
    wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, 'wk_gantt_scroll_mine_' + ganttYear, card.querySelector('#myVisCount'), dayIndex, days);
    return card;
  }

  function renderMineTab(jobs, schedules) {
    appEl.appendChild(renderMineOnlyGantt(jobs, schedules));
    const upCard = document.createElement('div');
    upCard.className = 'card';
    upCard.innerHTML = '<h2 class="card-title">내 공정 확인 · 준비</h2>';
    jobs.filter(j => !j.past).forEach(j => upCard.appendChild(renderJobCard(j, false)));
    appEl.appendChild(upCard);
  }

  function renderGanttTab(jobs, schedules) {
    appEl.appendChild(renderWorkerGantt(jobs, schedules));
    const upCard = document.createElement('div');
    upCard.className = 'card';
    upCard.innerHTML = '<h2 class="card-title">내 공정 확인 · 준비</h2>';
    jobs.filter(j => !j.past).forEach(j => upCard.appendChild(renderJobCard(j, false)));
    appEl.appendChild(upCard);
  }

  function ownClaimAmount(j, cs) {
    const baseAmt = (Number(j.days) || 0) * (Number(j.rate) || 0);
    return cs.hasClaim ? (cs.amount > 0 ? cs.amount : baseAmt) : baseAmt;
  }
  function renderBill(jobs) {
    // 청구 대기 금액: 아직 청구하지 않았고 실제로 청구할 수 있는 완료(done) 공정만 합산한다.
    // 미완료(대기·확인·준비 완료) 공정은 청구할 수 없으므로 합계에서 제외한다.
    // 본인·팀원 청구 중 하나라도 올라간 공정은 '청구함'으로 보고 청구 대기 금액에서 뺀다.
    let unbilled = 0;
    let billed = 0;
    jobs.forEach(j => {
      const cs = getClaimState(j);
      if (!j.past && j.bill !== 'paid' && j.status === 'done' && !cs.hasClaim) {
        unbilled += ownClaimAmount(j, cs);
      }
      // 청구 요청 중: 내가 제출한 청구 중 아직 지급 대기인 것만 건별로 합산(다른 작업자 청구는 제외)
      billed += cs.pendingAmount;
    });

    const sumCard = document.createElement('div');
    sumCard.className = 'card';
    sumCard.innerHTML = `
      <h2 class="card-title">청구 금액 요약</h2>
      <div class="bill-sum-grid">
        <div class="bill-sum-tile primary">
          <div class="k">청구 대기 금액</div>
          <div class="v">${won(unbilled)}</div>
        </div>
        <div class="bill-sum-tile">
          <div class="k">청구 요청 중</div>
          <div class="v">${won(billed)}</div>
        </div>
      </div>
      <p class="note-box" style="margin-top:8px;">청구 대기 금액은 <b>작업 완료</b>된 공정 중 아직 청구하지 않은 금액만 합산합니다.</p>
    `;
    appEl.appendChild(sumCard);

    const curCard = document.createElement('div');
    curCard.className = 'card';
    curCard.innerHTML = '<h2 class="card-title">일한 비용 청구하기</h2><p class="note-box">작업이 끝나면 일한 날짜·금액을 확인하고 청구 버튼을 누르세요.</p>';
    jobs.filter(j => !j.past).forEach(j => curCard.appendChild(renderJobCard(j, true)));
    appEl.appendChild(curCard);

    const pastCard = document.createElement('div');
    pastCard.className = 'card';
    pastCard.innerHTML = '<h2 class="card-title">이전 정산 내역</h2>';
    jobs.filter(j => j.past).forEach(j => pastCard.appendChild(renderJobCard(j, true)));
    appEl.appendChild(pastCard);
  }

  function render() {
    refreshMyTrades();
    updateExampleBanner();
    const prevScroll = appEl.querySelector('.gantt-scroll')?.scrollLeft || 0;
    const schedules = getSchedules();
    const jobs = getJobs(schedules);
    updateHero(jobs, schedules);
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === activeTab));
    appEl.innerHTML = '';
    if (activeTab === 'gantt') renderGanttTab(jobs, schedules);
    else if (activeTab === 'mine') renderMineTab(jobs, schedules);
    else renderBill(jobs);
    const nextScroll = appEl.querySelector('.gantt-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollLeft = prevScroll;
  }

  const claimSheet = document.getElementById('claimSheet');
  let claimMemberRows = []; // 청구 창의 팀원 행들: [{ memberId, claimId, paid, name, days, amount, bank, note }]
  let removedMemberClaimIds = []; // 이번 수정에서 삭제한 기존 팀원 청구 키
  function syncModalBgLock() {
    if (typeof window.MM_SYNC_MODAL_LOCK === 'function') window.MM_SYNC_MODAL_LOCK();
  }

  function updateClaimTotal() {
    const el = document.getElementById('claimTotal');
    if (!el) return;
    let total = Number(document.getElementById('clAmount').value) || 0;
    claimMemberRows.forEach(r => { total += Number(r.amount) || 0; });
    el.textContent = won(total);
  }

  function isMemberRowLocked(r) {
    return !!(r && (r.paid || isClaimPaidNow(r.claimId)));
  }
  function bindMemberRowEvents() {
    claimMemberRows.forEach((r, i) => {
      if (isMemberRowLocked(r)) {
        // 지급 완료된 팀원 행: 입력칸 비활성·읽기 전용, 삭제 버튼 없음, 입력 이벤트도 붙이지 않는다.
        r.paid = true;
        ['memName_', 'memDays_', 'memAmount_', 'memBank_', 'memNote_'].forEach(p => {
          const el = document.getElementById(p + i);
          if (el) { el.disabled = true; el.readOnly = true; }
        });
        return;
      }
      const bind = (id, field) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = false;
        el.readOnly = false;
        el.oninput = () => { r[field] = String(el.value || ''); updateClaimTotal(); };
      };
      bind('memName_' + i, 'name');
      bind('memDays_' + i, 'days');
      bind('memAmount_' + i, 'amount');
      bind('memBank_' + i, 'bank');
      bind('memNote_' + i, 'note');
      const rm = document.getElementById('memRemove_' + i);
      if (rm) rm.onclick = () => removeMemberRow(i);
    });
  }

  // 본인 청구 입력칸 잠금/해제 (지급 완료 본인 건은 수정 불가)
  function setSelfClaimLock(locked) {
    ['clName', 'clDays', 'clAmount', 'clBank', 'clNote'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.disabled = !!locked;
      el.readOnly = !!locked;
      try { if (el.classList) el.classList.toggle('is-locked', !!locked); } catch (_) {}
    });
    const note = document.getElementById('clSelfLockNote');
    if (note) {
      note.hidden = !locked;
      note.textContent = locked ? CLAIM_LOCK_NOTE : '';
    }
  }

  function renderMemberRows() {
    const host = document.getElementById('memberRows');
    if (!host) return;
    host.innerHTML = claimMemberRows.map((r, i) => {
      const locked = isMemberRowLocked(r);
      if (locked) r.paid = true;
      const stateText = r.claimId ? (locked ? CLAIM_LOCK_STATE_TEXT : '청구 중 (지급 대기)') : '';
      const lockAttr = locked ? ' disabled readonly' : '';
      return `<div class="claim-block claim-member-block${locked ? ' is-locked' : ''}" data-member-idx="${i}" data-locked="${locked ? '1' : '0'}">
        <div class="claim-block-head">
          <span class="claim-block-title">팀원 ${i + 1}</span>
          <span class="claim-row-state">${esc(stateText)}</span>
          ${locked ? '' : `<button class="claim-row-remove" id="memRemove_${i}" type="button" aria-label="팀원 ${i + 1} 삭제">삭제</button>`}
        </div>
        ${locked ? `<p class="claim-lock-note">${esc(CLAIM_LOCK_NOTE)}</p>` : ''}
        <div class="field">
          <label for="memName_${i}">이름</label>
          <input class="input-field${locked ? ' is-locked' : ''}" id="memName_${i}" type="text" value="${esc(r.name)}" placeholder="팀원 이름"${lockAttr}>
        </div>
        <div class="field-2">
          <div class="field">
            <label for="memDays_${i}">일수</label>
            <input class="input-field${locked ? ' is-locked' : ''}" id="memDays_${i}" type="number" min="0" step="0.5" value="${esc(r.days)}" placeholder="예: 2"${lockAttr}>
          </div>
          <div class="field">
            <label for="memAmount_${i}">청구 금액(원)</label>
            <input class="input-field${locked ? ' is-locked' : ''}" id="memAmount_${i}" type="number" min="0" step="10000" value="${esc(r.amount)}" placeholder="예: 240,000"${lockAttr}>
          </div>
        </div>
        <div class="field">
          <label for="memBank_${i}">입금 계좌 <span class="opt">선택</span></label>
          <input class="input-field${locked ? ' is-locked' : ''}" id="memBank_${i}" type="text" value="${esc(r.bank)}" placeholder="팀원 본인 계좌 (선택)"${lockAttr}>
        </div>
        <div class="field">
          <label for="memNote_${i}">메모 <span class="opt">선택</span></label>
          <input class="input-field${locked ? ' is-locked' : ''}" id="memNote_${i}" type="text" value="${esc(r.note)}" placeholder="예: 추가 자재비, 주차비, 특이사항"${lockAttr}>
        </div>
      </div>`;
    }).join('');
    bindMemberRowEvents();
    updateClaimTotal();
  }

  function addMemberRow() {
    if (!claimingJob) return;
    const workerKey = getWorkerKey();
    claimMemberRows.push({
      memberId: makeUniqueMemberId(claimingJob.id, workerKey),
      claimId: '', paid: false,
      name: '', days: '', amount: '', bank: '', note: ''
    });
    renderMemberRows();
    try { const el = document.getElementById('memName_' + (claimMemberRows.length - 1)); if (el && el.focus) el.focus(); } catch (_) {}
  }

  function removeMemberRow(idx) {
    if (idx < 0 || idx >= claimMemberRows.length) return;
    // 지급 완료된 팀원 청구는 삭제할 수 없다(저장 시점 가드에서도 한 번 더 막는다).
    if (isMemberRowLocked(claimMemberRows[idx])) {
      showToast('지급 완료된 청구는 삭제할 수 없어요. 정정이 필요하면 관리자에게 요청해 주세요.');
      return;
    }
    const removed = claimMemberRows.splice(idx, 1)[0];
    if (removed && removed.claimId) {
      removedMemberClaimIds.push(removed.claimId);
      showToast('청구 요청을 보내면 이 팀원 청구는 삭제돼요.');
    }
    renderMemberRows();
  }

  ['clAmount', 'clDays'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateClaimTotal);
  });
  document.getElementById('addMemberBtn').addEventListener('click', addMemberRow);

  function openClaim(j) {
    const cs = getClaimState(j);
    if (j.status !== 'done' && !cs.hasClaim) {
      showToast('작업 완료 후 청구할 수 있어요.');
      return;
    }
    claimingJob = j;
    document.getElementById('claimTitle').textContent = `${j.site} · ${j.trade}`;
    const prof = window.MM_WORKER_PROFILE || {};
    const myName = String(prof.workerName || prof.name || '').trim();
    const myBank = String(prof.bankAccount || '').trim();
    const self = cs.self;
    const baseAmt = (Number(j.days) || 0) * (Number(j.rate) || 0);

    // 본인 행: 이미 올린 본인 청구가 있으면 그 내용으로, 없으면 로그인한 본인 이름·계좌를 자동으로 채운다.
    const nameEl = document.getElementById('clName');
    nameEl.value = (self && self.workerName) ? self.workerName : myName;
    nameEl.placeholder = myName || '이름';
    const daysEl = document.getElementById('clDays');
    const amtEl = document.getElementById('clAmount');
    if (self) {
      daysEl.value = self.days > 0 ? self.days : (j.days ?? 1);
      amtEl.value = self.amount > 0 ? self.amount : '';
    } else if (cs.hasClaim) {
      // 이미 팀원 청구만 올라간 공정: 본인 청구를 새로 만들지 않도록 빈칸으로 둔다.
      daysEl.value = '';
      amtEl.value = '';
    } else {
      daysEl.value = j.days ?? 1;
      // 일당이 미정(0)이면 금액을 아무 값(300,000원 등)으로 채우지 않고 빈칸으로 둔다.
      amtEl.value = baseAmt > 0 ? baseAmt : '';
    }
    amtEl.placeholder = '예: 300,000';
    const bankEl = document.getElementById('clBank');
    bankEl.value = self ? String(self.bankAccount || '') : myBank;
    bankEl.placeholder = myBank ? myBank : '예: 기업 000-000000-00-000 홍길동';
    document.getElementById('clNote').value = self ? self.note : '';
    const selfPaid = !!(self && self.paid);
    setSelfClaimLock(selfPaid);
    const selfState = document.getElementById('clSelfState');
    if (selfState) selfState.textContent = self ? (selfPaid ? CLAIM_LOCK_STATE_TEXT : claimStatusBadge(false).text) : '';

    // 이미 올린 팀원 청구들을 각각 자기 키·이름·금액 그대로 불러온다.
    claimMemberRows = cs.members.map(m => ({
      memberId: m.memberId,
      claimId: m.claimId,
      paid: m.paid,
      name: m.workerName || '',
      days: m.days > 0 ? m.days : '',
      amount: m.amount > 0 ? m.amount : '',
      bank: m.bankAccount || '',
      note: m.note || ''
    }));
    removedMemberClaimIds = [];
    renderMemberRows();

    claimSheet.classList.add('open');
    syncModalBgLock();
  }
  function closeClaimSheet() {
    claimSheet.classList.remove('open');
    syncModalBgLock();
  }
  document.getElementById('closeClaim').addEventListener('click', closeClaimSheet);
  claimSheet.addEventListener('click', e => { if (e.target === claimSheet) closeClaimSheet(); });
  document.getElementById('submitClaim').addEventListener('click', () => {
    if (!claimingJob) return;
    const j = claimingJob;
    const cs = getClaimState(j);
    if (j.status !== 'done' && !cs.hasClaim) {
      showToast('작업 완료 후 청구할 수 있어요.');
      closeClaimSheet();
      return;
    }
    const prof = window.MM_WORKER_PROFILE || {};
    const myUid = String(prof.workerUid || prof.uid || '').trim();
    const myName = String(prof.workerName || prof.name || '').trim();
    const workerKey = cs.workerKey || getWorkerKey();

    const selfName = String(document.getElementById('clName').value || '').trim() || myName;
    const selfDays = Number(document.getElementById('clDays').value) || 0;
    const selfAmount = Number(document.getElementById('clAmount').value) || 0;
    const selfBank = String(document.getElementById('clBank').value || '').trim();
    const selfNote = String(document.getElementById('clNote').value || '').trim();

    // 지급 완료된 기존 건은 저장 시점에 localStorage의 bill_claim_paid:<claimId>를 다시 확인해
    // 입력값이 달라졌거나 행이 빠졌어도 payload 갱신·삭제·bill_claim_paid 변경을 절대 하지 않는다.
    const blockedPaidIds = [];
    const markBlockedPaid = id => { if (id && blockedPaidIds.indexOf(id) < 0) blockedPaidIds.push(id); };

    // 본인 청구: 지급 완료면 무시·보존. 기존 청구가 있거나 값을 하나라도 넣었으면 검증한다.
    const selfLockedPaid = !!(cs.self && isClaimPaidNow(cs.self.claimId));
    const selfTouchedRaw = !!cs.self || selfDays > 0 || selfAmount > 0 || !!selfNote;
    if (selfLockedPaid) {
      const ex = cs.self;
      if (ex.workerName !== selfName || ex.days !== selfDays || ex.amount !== selfAmount || ex.bankAccount !== selfBank || ex.note !== selfNote) {
        markBlockedPaid(ex.claimId);
      }
    } else if (selfTouchedRaw) {
      if (!(selfDays > 0)) { showToast('실제 일한 일수를 입력해 주세요.'); try { document.getElementById('clDays').focus(); } catch (_) {} return; }
      if (!(selfAmount > 0)) { showToast('청구 금액을 입력해 주세요.'); try { document.getElementById('clAmount').focus(); } catch (_) {} return; }
    }
    const selfTouched = !selfLockedPaid && selfTouchedRaw;

    // 팀원 청구: 행마다 이름·일수·금액을 따로 검증한다.
    const memberInputs = [];
    for (let i = 0; i < claimMemberRows.length; i++) {
      const r = claimMemberRows[i];
      const name = String(r.name || '').trim();
      const days = Number(r.days) || 0;
      const amount = Number(r.amount) || 0;
      const bank = String(r.bank || '').trim();
      const note = String(r.note || '').trim();
      const existingRow = r.claimId ? findClaimEntryById(cs.entries, r.claimId) : null;
      if (existingRow && isClaimPaidNow(existingRow.claimId)) {
        // 지급 완료 팀원 행: 값이 달라졌어도 저장하지 않고 원본을 보존한다.
        r.paid = true;
        if (existingRow.workerName !== name || existingRow.days !== days || existingRow.amount !== amount || existingRow.bankAccount !== bank || existingRow.note !== note) {
          markBlockedPaid(existingRow.claimId);
        }
        continue;
      }
      const blank = !r.claimId && !name && !days && !amount && !bank && !note;
      if (blank) continue; // 추가만 하고 아무것도 안 넣은 빈 행은 건너뛴다
      if (!name) { showToast('팀원 이름을 입력해 주세요.'); try { document.getElementById('memName_' + i).focus(); } catch (_) {} return; }
      if (!(days > 0)) { showToast('팀원의 일수를 입력해 주세요.'); try { document.getElementById('memDays_' + i).focus(); } catch (_) {} return; }
      if (!(amount > 0)) { showToast('팀원의 청구 금액을 입력해 주세요.'); try { document.getElementById('memAmount_' + i).focus(); } catch (_) {} return; }
      memberInputs.push({ row: r, name, days, amount, bank, note });
    }
    // 지급 완료된 팀원 청구가 행 목록에서 빠진 채 제출돼도 삭제하지 않고 보존한다.
    cs.members.forEach(e => {
      if (!isClaimPaidNow(e.claimId)) return;
      if (!claimMemberRows.some(r => r.claimId === e.claimId)) markBlockedPaid(e.claimId);
    });

    if (!selfTouched && !memberInputs.length && !removedMemberClaimIds.length && !blockedPaidIds.length) {
      showToast('청구할 내용을 입력해 주세요.');
      return;
    }

    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const requestedAt = `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}`;
    const requestedIso = localIsoNow();
    const basePayload = {
      jobId: j.id,
      site: j.site,
      trade: j.trade,
      workerUid: myUid,
      workerKey,
      requestedAt,
      requestedIso,
      workDate: j.date || '',
      submittedBy: myName || myUid,
      submittedByUid: myUid,
      submittedByName: myName
    };

    let savedCount = 0;
    let savedTotal = 0;

    // 1) 본인 청구: 기존과 같은 키(worker_claim:wc_<jobId>__<workerKey>, 옛 형식은 옛 키 그대로)로 저장
    if (selfTouched) {
      const existing = cs.self;
      if (existing && isClaimPaidNow(existing.claimId)) {
        markBlockedPaid(existing.claimId); // 지급 완료 본인 건은 절대 덮어쓰지 않는다
      } else {
        const changed = !existing
          || existing.workerName !== selfName
          || existing.days !== selfDays
          || existing.amount !== selfAmount
          || existing.bankAccount !== selfBank
          || existing.note !== selfNote;
        if (changed) {
          const claimId = existing ? existing.claimId : makeClaimId(j.id, workerKey);
          const payload = {
            ...basePayload,
            id: claimId,
            workerName: selfName,
            bankAccount: selfBank,
            days: selfDays,
            amount: selfAmount,
            note: selfNote,
            claimKind: 'self',
            isTeamMember: false
          };
          localStorage.setItem('worker_claim:' + claimId, JSON.stringify(payload));
          savedCount++;
          savedTotal += selfAmount;
        }
      }
    }

    // 2) 팀원 청구: 팀원마다 자기 키(worker_claim:wc_<jobId>__<workerKey>__m_<memberId>)로 각각 저장
    memberInputs.forEach(m => {
      const r = m.row;
      const existing = r.claimId ? findClaimEntryById(cs.entries, r.claimId) : null;
      if (existing && isClaimPaidNow(existing.claimId)) { markBlockedPaid(existing.claimId); return; } // 지급 완료 팀원 건은 절대 덮어쓰지 않는다
      const changed = !existing
        || existing.workerName !== m.name
        || existing.days !== m.days
        || existing.amount !== m.amount
        || existing.bankAccount !== m.bank
        || existing.note !== m.note;
      if (!changed) return;
      const memberId = r.memberId || makeUniqueMemberId(j.id, workerKey);
      r.memberId = memberId;
      const claimId = existing ? existing.claimId : makeMemberClaimId(j.id, workerKey, memberId);
      r.claimId = claimId;
      const payload = {
        ...basePayload,
        id: claimId,
        workerName: m.name,
        bankAccount: m.bank,
        days: m.days,
        amount: m.amount,
        note: m.note,
        isTeamMember: true,
        claimKind: 'member',
        memberId
      };
      localStorage.setItem('worker_claim:' + claimId, JSON.stringify(payload));
      savedCount++;
      savedTotal += m.amount;
    });

    // 3) 팀원 행에서 삭제한 기존 팀원 청구는 저장할 때 함께 지운다(본인 청구 키는 절대 지우지 않는다).
    //    지급 완료된 청구는 삭제하지 않고 보존하며 안내한다.
    let removedCount = 0;
    removedMemberClaimIds.forEach(id => {
      if (!isMemberClaimId(id)) return;
      if (isClaimPaidNow(id)) { markBlockedPaid(id); return; }
      if (localStorage.getItem('worker_claim:' + id) !== null) removedCount++;
      localStorage.removeItem('worker_claim:' + id);
      if (localStorage.getItem('bill_claim_paid:' + id) !== null) localStorage.removeItem('bill_claim_paid:' + id);
    });

    const blockedPaidCount = blockedPaidIds.length;
    const blockedMsg = blockedPaidCount
      ? ` 지급 완료된 청구 ${blockedPaidCount}건은 수정·삭제할 수 없어 원래대로 두었어요. 정정은 관리자에게 요청해 주세요.`
      : '';
    if (!savedCount && !removedCount) {
      if (blockedPaidCount) {
        showToast('지급 완료된 청구는 수정·삭제할 수 없어요. 정정이 필요하면 관리자에게 요청해 주세요.');
        return;
      }
      showToast('변경된 청구 내용이 없어요.');
      return;
    }
    closeClaimSheet();
    if (savedCount > 1 || removedCount > 0) {
      showToast(`청구 ${savedCount}건(합계 ${won(savedTotal)})을 보냈어요.` + (removedCount ? ` 팀원 청구 ${removedCount}건을 삭제했어요.` : '') + blockedMsg);
    } else {
      showToast('비용 청구 요청을 보냈어요.' + blockedMsg);
    }
    render();
  });

  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => { activeTab = t.dataset.tab; render(); });
  });

  // sync.js가 설정/동기화 데이터를 반영하면 화면을 다시 그린다
  window.MM_WORKER_TOAST = showToast;
  window.addEventListener('storage', () => {
    try { render(); } catch (_) {}
  });

  render();
})();
