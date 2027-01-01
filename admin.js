import {
  doc,
  collection,
  getDocs,
  updateDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const DEFAULT_BRAND = {
  name: '밀리미터 일정표',
  subtitle: '전체 현장 · 공정 확인 · 일당 정산 시제품',
  logoDataUrl: 'ci-logo.png'
};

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

const TRADE_PALETTE = [
  '#8B5E3C','#2563EB','#D97706','#475569','#0891B2',
  '#7C3AED','#0284C7','#059669','#DB2777','#DC2626','#65A30D','#64748B'
];

// ── 가입 직원 명단(공정표 윗줄) ──────────────────────────────────────────
// Firestore users에서 관리자(owner)·직원(staff)만 골라, 가입 순서와 상관없이
// 1번 정인용 · 2번 김기열 · 그 뒤 가입순(같으면 이름순)으로 정렬한다.
// MM_STAFF_ROSTER_PURE_START
const STAFF_ROSTER_KEY = 'staff_roster';
function staffNameKey(v) { return String(v || '').replace(/\s+/g, ''); }
function staffCreatedMs(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (v && typeof v.toMillis === 'function') { try { return v.toMillis(); } catch (_) {} }
  if (v && typeof v.seconds === 'number') return v.seconds * 1000;
  if (typeof v === 'string') { const t = Date.parse(v); if (!isNaN(t)) return t; }
  return 0;
}
function staffEntryFromUser(uid, data) {
  const d = data || {};
  if (d.disabled === true) return null;
  if (d.role !== 'owner' && d.role !== 'staff') return null;
  const name = String(d.name || '').trim();
  if (!name) return null;
  return {
    uid: String(uid || ''),
    name,
    position: String(d.position || '').trim(),
    phone: String(d.phone || '').trim(),
    email: String(d.email || '').trim(),
    role: d.role,
    createdAtMs: staffCreatedMs(d.createdAt)
  };
}
function sortStaffRoster(rows) {
  const arr = (Array.isArray(rows) ? rows : [])
    .filter(r => r && String(r.name || '').trim())
    .map(r => ({
      uid: String(r.uid || ''),
      name: String(r.name).trim(),
      position: String(r.position || '').trim(),
      phone: String(r.phone || '').trim(),
      email: String(r.email || '').trim(),
      role: r.role === 'owner' ? 'owner' : 'staff',
      createdAtMs: Number(r.createdAtMs) || 0
    }));
  arr.sort((a, b) => (a.createdAtMs - b.createdAtMs) || a.name.localeCompare(b.name, 'ko'));
  // 같은 이름의 계정이 여럿이면 먼저 가입한 하나만 남긴다.
  const uniq = [];
  arr.forEach(e => { if (!uniq.some(u => u.name === e.name)) uniq.push(e); });
  const picked = [];
  const isPicked = e => picked.indexOf(e) >= 0;
  // 1번 줄: 이름에 '정인용'이 들어간 계정, 없으면 첫 관리자(owner)
  let first = uniq.find(e => staffNameKey(e.name).includes('정인용'));
  if (!first) first = uniq.find(e => e.role === 'owner');
  if (first) picked.push(first);
  // 2번 줄: 이름에 '김기열'이 들어간 계정
  const second = uniq.find(e => !isPicked(e) && staffNameKey(e.name).includes('김기열'));
  if (second) picked.push(second);
  uniq.forEach(e => { if (!isPicked(e)) picked.push(e); });
  return picked;
}
function staffRosterForStorage(sorted) {
  return (sorted || []).map(e => ({
    name: e.name, position: e.position, phone: e.phone || '', email: e.email || '', role: e.role, createdAtMs: e.createdAtMs
  }));
}
// MM_STAFF_ROSTER_PURE_END

export function initAdmin({ db, selectedSignupTrades }) {
  let customTrades = [];
  // 삭제한 기본 공정 이름 목록. settings/trades 문서에 함께 명시 저장하고,
  // 로그인 전·오프라인에서도 유지되도록 localStorage에도 JSON 배열로 남긴다.
  let deletedBuiltins = [];
  try {
    const cachedDeleted = JSON.parse(localStorage.getItem('deleted_trades') || '[]');
    if (Array.isArray(cachedDeleted)) deletedBuiltins = cachedDeleted.filter(n => typeof n === 'string' && n);
  } catch (_) {}
  let selectedNewTradeColor = '#2563EB';
  let currentBrand = { ...DEFAULT_BRAND };
  let currentUserRole = null;
  let currentUser = null;
  // 지금 보고 있는 회사 일정표의 주인 uid. 두 번째 관리자는 자기 uid와 다르므로,
  // 초대·연결·복구는 항상 이 값으로 해야 같은 일정표에 연결된다.
  let companyId = null;
  let pendingLogoDataUrl = null;
  let unsubBrand = null;
  let unsubStaffRoster = null;
  let staffRosterRows = [];
  let staffRosterSorted = [];

  // 브랜드 수정 요소
  const topBrandArea = document.getElementById('topBrandArea');
  const topBrandLogo = document.getElementById('topBrandLogo');
  const topBrandName = document.getElementById('topBrandName');
  const topBrandDesc = document.getElementById('topBrandDesc');
  const authBrandLogo = document.getElementById('authBrandLogo');
  const authBrandName = document.getElementById('authBrandName');
  const brandSheet = document.getElementById('brandEditSheet');
  const brandLogoPreview = document.getElementById('brandLogoPreview');
  const brandLogoFile = document.getElementById('brandLogoFile');
  const brandLogoResetBtn = document.getElementById('brandLogoResetBtn');
  const brandNameInput = document.getElementById('brandNameInput');
  const brandDescInput = document.getElementById('brandDescInput');
  const brandEditMsg = document.getElementById('brandEditMsg');
  const brandEditCancelBtn = document.getElementById('brandEditCancelBtn');
  const brandEditSaveBtn = document.getElementById('brandEditSaveBtn');

  // 공정 관리 요소
  const signupTradesGrid = document.getElementById('signupTradesGrid');
  const openTradeMgrBtn = document.getElementById('openTradeMgrBtn');
  const tradeMgrSheet = document.getElementById('tradeMgrSheet');
  const tradeMgrList = document.getElementById('tradeMgrList');
  const tradeMgrColors = document.getElementById('tradeMgrColors');
  const tradeMgrNameInput = document.getElementById('tradeMgrNameInput');
  const tradeMgrMsg = document.getElementById('tradeMgrMsg');
  const tradeMgrCloseBtn = document.getElementById('tradeMgrCloseBtn');
  const tradeMgrAddBtn = document.getElementById('tradeMgrAddBtn');

  // 팀원 초대 요소
  const openInviteBtn = document.getElementById('openInviteBtn');
  const inviteSheet = document.getElementById('inviteSheet');
  const inviteStaffBtn = document.getElementById('inviteStaffBtn');
  const inviteWorkerBtn = document.getElementById('inviteWorkerBtn');
  const inviteResultBox = document.getElementById('inviteResultBox');
  const inviteResultLabel = document.getElementById('inviteResultLabel');
  const inviteLinkInput = document.getElementById('inviteLinkInput');
  const inviteCopyBtn = document.getElementById('inviteCopyBtn');
  const inviteShareBtn = document.getElementById('inviteShareBtn');
  const inviteMsg = document.getElementById('inviteMsg');
  const inviteCloseBtn = document.getElementById('inviteCloseBtn');
  let lastInviteUrl = '';
  let lastInviteTeamLabel = '';

  // 회원 관리 요소
  const openMemberMgrBtn = document.getElementById('openMemberMgrBtn');
  const memberMgrSheet = document.getElementById('memberMgrSheet');
  const memberMgrList = document.getElementById('memberMgrList');
  const memberMgrMsg = document.getElementById('memberMgrMsg');
  const memberMgrCloseBtn = document.getElementById('memberMgrCloseBtn');
  let pendingKickUid = null;

  function getAllTrades() {
    const seen = new Set();
    const out = [];
    const deletedSet = new Set(deletedBuiltins);
    BUILTIN_TRADES.forEach(t => {
      if (!deletedSet.has(t.name) && !seen.has(t.name)) { seen.add(t.name); out.push({ ...t, builtin: true }); }
    });
    customTrades.forEach(t => {
      if (t && t.name && !seen.has(t.name)) {
        seen.add(t.name);
        out.push({ name: t.name, color: t.color || '#64748B', builtin: false });
      }
    });
    return out;
  }

  function renderSignupTradeChips() {
    if (!signupTradesGrid) return;
    signupTradesGrid.innerHTML = '';
    getAllTrades().forEach(t => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trade-chip-toggle' + (selectedSignupTrades.has(t.name) ? ' selected' : '');
      btn.style.setProperty('--tc', t.color || '#64748B');
      btn.innerHTML = '<span class="dot"></span><span></span>';
      btn.lastChild.textContent = t.name;
      btn.addEventListener('click', () => {
        if (selectedSignupTrades.has(t.name)) selectedSignupTrades.delete(t.name);
        else selectedSignupTrades.add(t.name);
        btn.classList.toggle('selected', selectedSignupTrades.has(t.name));
      });
      signupTradesGrid.appendChild(btn);
    });
  }

  function renderTradeMgrColors() {
    if (!tradeMgrColors) return;
    tradeMgrColors.innerHTML = '';
    TRADE_PALETTE.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'trade-mgr-color' + (selectedNewTradeColor.toLowerCase() === c.toLowerCase() ? ' active' : '');
      b.style.background = c;
      b.setAttribute('aria-label', '색상 ' + c);
      b.addEventListener('click', () => {
        selectedNewTradeColor = c;
        renderTradeMgrColors();
      });
      tradeMgrColors.appendChild(b);
    });
  }

  function setTradeMgrMsg(text, kind) {
    if (!tradeMgrMsg) return;
    tradeMgrMsg.textContent = text;
    tradeMgrMsg.className = 'auth-msg ' + (kind || 'err');
  }

  function saveTradesDoc(nextCustom, nextDeleted) {
    // merge 없이 문서를 통째로 써서 items와 deletedBuiltins를 항상 함께 명시 저장한다.
    // (삭제한 기본 공정이 동기화 때 되살아나지 않도록 빈 배열도 그대로 저장)
    return setDoc(doc(db, 'settings', 'trades'), {
      items: nextCustom,
      deletedBuiltins: nextDeleted,
      updatedAt: serverTimestamp()
    });
  }

  function renderTradeMgrList() {
    if (!tradeMgrList) return;
    tradeMgrList.innerHTML = '';
    getAllTrades().forEach(t => {
      const el = document.createElement('span');
      el.className = 'trade-mgr-item';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = t.color || '#64748B';
      const label = document.createElement('span');
      label.textContent = t.name;
      el.appendChild(dot);
      el.appendChild(label);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'trade-mgr-del';
      del.textContent = '×';
      del.setAttribute('aria-label', t.name + ' 삭제');
      del.addEventListener('click', async () => {
        if (!window.confirm(`'${t.name}' 공정을 삭제할까요?`)) return;
        let nextCustom = customTrades;
        let nextDeleted = deletedBuiltins;
        if (t.builtin) {
          if (!deletedBuiltins.includes(t.name)) nextDeleted = [...deletedBuiltins, t.name];
        } else {
          nextCustom = customTrades.filter(x => x.name !== t.name);
        }
        try {
          await saveTradesDoc(nextCustom, nextDeleted);
          customTrades = nextCustom;
          deletedBuiltins = nextDeleted;
          syncGlobalTrades();
          setTradeMgrMsg(t.name + ' 공정을 삭제했어요.', 'ok');
        } catch (_) {
          setTradeMgrMsg('삭제 권한이 없거나 오류가 생겼어요.', 'err');
        }
      });
      el.appendChild(del);
      tradeMgrList.appendChild(el);
    });
  }

  function syncGlobalTrades() {
    window.MM_CUSTOM_TRADES = customTrades;
    window.MM_DELETED_TRADES = deletedBuiltins;
    try { localStorage.setItem('deleted_trades', JSON.stringify(deletedBuiltins)); } catch (_) {}
    renderSignupTradeChips();
    renderTradeMgrList();
    if (typeof window.MM_REFRESH_TRADES === 'function') {
      window.MM_REFRESH_TRADES();
    }
    if (typeof window.MM_REFRESH_PROFILE_TRADES === 'function') {
      window.MM_REFRESH_PROFILE_TRADES();
    }
  }

  // 개인정보 수정 창의 '담당 공정' 선택 칩 (회원가입 그리드와 같은 공정 목록·스타일)
  function renderTradeChipsInto(container, selectedSet) {
    if (!container || !selectedSet) return;
    container.innerHTML = '';
    getAllTrades().forEach(t => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trade-chip-toggle' + (selectedSet.has(t.name) ? ' selected' : '');
      btn.style.setProperty('--tc', t.color || '#64748B');
      btn.setAttribute('aria-pressed', selectedSet.has(t.name) ? 'true' : 'false');
      btn.innerHTML = '<span class="dot"></span><span></span>';
      btn.lastChild.textContent = t.name;
      btn.addEventListener('click', () => {
        if (selectedSet.has(t.name)) selectedSet.delete(t.name);
        else selectedSet.add(t.name);
        const on = selectedSet.has(t.name);
        btn.classList.toggle('selected', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      container.appendChild(btn);
    });
    if (!container.childNodes.length) {
      const empty = document.createElement('p');
      empty.className = 'profile-hint';
      empty.textContent = '설정된 공정이 없어요.';
      container.appendChild(empty);
    }
  }

  function applyBrand(b) {
    const name = (b && b.name) ? b.name : DEFAULT_BRAND.name;
    const subtitle = (b && b.subtitle) ? b.subtitle : DEFAULT_BRAND.subtitle;
    const logo = (b && b.logoDataUrl) ? b.logoDataUrl : DEFAULT_BRAND.logoDataUrl;
    currentBrand = { name, subtitle, logoDataUrl: logo };
    if (topBrandName) topBrandName.textContent = name;
    if (topBrandDesc) topBrandDesc.textContent = subtitle;
    if (topBrandLogo) topBrandLogo.src = logo;
    if (authBrandName) authBrandName.textContent = name;
    if (authBrandLogo) authBrandLogo.src = logo;
    document.title = name;
  }

  function setBrandMsg(text, kind) {
    if (!brandEditMsg) return;
    brandEditMsg.textContent = text;
    brandEditMsg.className = 'auth-msg ' + (kind || 'err');
  }

  function openBrandEditor() {
    if (currentUserRole !== 'owner') return;
    pendingLogoDataUrl = currentBrand.logoDataUrl;
    brandLogoPreview.src = pendingLogoDataUrl;
    brandNameInput.value = currentBrand.name;
    brandDescInput.value = currentBrand.subtitle;
    brandEditMsg.className = 'auth-msg';
    brandEditMsg.textContent = '';
    brandSheet.classList.add('open');
  }

  if (topBrandArea) {
    topBrandArea.addEventListener('click', () => {
      if (currentUserRole === 'owner') openBrandEditor();
    });
  }
  if (brandEditCancelBtn) {
    brandEditCancelBtn.addEventListener('click', () => brandSheet.classList.remove('open'));
  }
  if (brandSheet) {
    brandSheet.addEventListener('click', (e) => {
      if (e.target === brandSheet) brandSheet.classList.remove('open');
    });
  }
  if (brandLogoResetBtn) {
    brandLogoResetBtn.addEventListener('click', () => {
      pendingLogoDataUrl = DEFAULT_BRAND.logoDataUrl;
      brandLogoPreview.src = pendingLogoDataUrl;
      brandLogoFile.value = '';
    });
  }
  if (brandLogoFile) {
    brandLogoFile.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 200;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          pendingLogoDataUrl = canvas.toDataURL('image/png');
          brandLogoPreview.src = pendingLogoDataUrl;
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  if (brandEditSaveBtn) {
    brandEditSaveBtn.addEventListener('click', async () => {
      if (currentUserRole !== 'owner' || !currentUser) {
        setBrandMsg('관리자 계정만 수정할 수 있어요.', 'err');
        return;
      }
      const nextName = brandNameInput.value.trim();
      const nextDesc = brandDescInput.value.trim();
      if (!nextName) {
        setBrandMsg('회사 이름을 입력해 주세요.', 'err');
        return;
      }
      brandEditSaveBtn.disabled = true;
      try {
        const payload = {
          name: nextName,
          subtitle: nextDesc,
          logoDataUrl: pendingLogoDataUrl || DEFAULT_BRAND.logoDataUrl,
          updatedAt: serverTimestamp(),
          updatedBy: currentUser.uid
        };
        await setDoc(doc(db, 'settings', 'brand'), payload);
        applyBrand(payload);
        brandSheet.classList.remove('open');
      } catch (err) {
        const code = (err && err.code) || '';
        if (code === 'permission-denied') {
          setBrandMsg('수정 권한이 없어요. 관리자 계정인지 확인해 주세요.', 'err');
        } else {
          setBrandMsg('저장에 실패했어요. (' + (code || err.message || '오류') + ')', 'err');
        }
      } finally {
        brandEditSaveBtn.disabled = false;
      }
    });
  }

  // ===== 공용 모달 배경 스크롤 잠금 연결 =====
  // 초대·화면 테마·회원 관리·공정 관리 창 4개는 index.html의 공용 스크립트(MM_LOCK_MODAL_BG /
  // MM_SYNC_MODAL_LOCK / MM_REGISTER_MODAL_CLOSER)가 함께 관리한다.
  // 어느 창이 열리든 닫히든, 열려 있는 4개 모달이 0개일 때만 잠금을 해제하고 원래 scrollY로 복원한다.
  function openTradeMgrSheet() {
    if (!tradeMgrSheet) return;
    renderTradeMgrColors();
    renderTradeMgrList();
    tradeMgrMsg.className = 'auth-msg';
    tradeMgrMsg.textContent = '';
    tradeMgrNameInput.value = '';
    tradeMgrSheet.classList.add('open');
    if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
  }

  function closeTradeMgrSheet() {
    if (!tradeMgrSheet) return;
    tradeMgrSheet.classList.remove('open');
    if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
  }
  if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('tradeMgrSheet', closeTradeMgrSheet);

  if (openTradeMgrBtn && tradeMgrSheet) {
    openTradeMgrBtn.addEventListener('click', () => openTradeMgrSheet());
  }
  if (tradeMgrCloseBtn && tradeMgrSheet) {
    tradeMgrCloseBtn.addEventListener('click', () => closeTradeMgrSheet());
  }
  if (tradeMgrSheet) {
    tradeMgrSheet.addEventListener('click', (e) => {
      if (e.target === tradeMgrSheet) closeTradeMgrSheet();
    });
  }
  if (tradeMgrAddBtn) {
    tradeMgrAddBtn.addEventListener('click', async () => {
      const name = tradeMgrNameInput.value.trim();
      if (!name) { setTradeMgrMsg('공정 이름을 입력해 주세요.', 'err'); return; }
      if (getAllTrades().some(t => t.name === name)) {
        setTradeMgrMsg('이미 있는 공정 이름이에요.', 'err');
        return;
      }
      if (!window.confirm(`'${name}' 공정을 추가할까요?`)) return;
      tradeMgrAddBtn.disabled = true;
      const restoring = deletedBuiltins.includes(name);
      const nextCustom = restoring ? customTrades : [...customTrades, { name, color: selectedNewTradeColor }];
      const nextDeleted = restoring ? deletedBuiltins.filter(n => n !== name) : deletedBuiltins;
      try {
        await saveTradesDoc(nextCustom, nextDeleted);
        customTrades = nextCustom;
        deletedBuiltins = nextDeleted;
        tradeMgrNameInput.value = '';
        syncGlobalTrades();
        setTradeMgrMsg(
          restoring
            ? name + ' 공정을 다시 되살렸어요! 회원가입과 공정 추가 창에도 바로 반영됩니다.'
            : name + ' 공정을 추가했어요! 회원가입과 공정 추가 창에도 바로 반영됩니다.',
          'ok'
        );
      } catch (_) {
        setTradeMgrMsg('관리자 계정만 공정을 추가할 수 있어요.', 'err');
      } finally {
        tradeMgrAddBtn.disabled = false;
      }
    });
  }

  function setInviteMsg(text, kind) {
    if (!inviteMsg) return;
    inviteMsg.textContent = text;
    inviteMsg.className = 'auth-msg ' + (kind || 'err');
  }

  function makeInviteCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  async function generateInvite(team) {
    if (currentUserRole !== 'owner' || !currentUser || !companyId) {
      setInviteMsg('관리자 계정만 초대 링크를 만들 수 있어요.', 'err');
      return;
    }
    const isWorker = team === 'worker';
    lastInviteTeamLabel = isWorker ? '시공팀 (작업자 앱)' : '인테리어팀 (메인 앱)';
    if (inviteStaffBtn) inviteStaffBtn.classList.toggle('active', !isWorker);
    if (inviteWorkerBtn) inviteWorkerBtn.classList.toggle('active', isWorker);
    setInviteMsg('초대 링크 만드는 중...', 'ok');
    const code = makeInviteCode();
    try {
      await setDoc(doc(db, 'invites', code), {
        ownerId: companyId,
        team: isWorker ? 'worker' : 'staff',
        active: true,
        createdAt: serverTimestamp()
      });
      const base = 'https://jei840210-create.github.io/-millimeter-schedule/';
      lastInviteUrl = isWorker
        ? `${base}worker/?invite=${code}&team=worker`
        : `${base}?invite=${code}&team=staff`;
      if (inviteResultLabel) inviteResultLabel.textContent = `${lastInviteTeamLabel} 초대 링크`;
      if (inviteLinkInput) inviteLinkInput.value = lastInviteUrl;
      if (inviteResultBox) inviteResultBox.style.display = 'block';
      setInviteMsg('만들었어요! 복사하거나 바로 공유해 주세요.', 'ok');
    } catch (_) {
      setInviteMsg('초대 링크 생성에 실패했어요. 권한을 확인해 주세요.', 'err');
    }
  }

  function closeInviteSheet() {
    if (!inviteSheet) return;
    inviteSheet.classList.remove('open');
    if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
  }
  if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('inviteSheet', closeInviteSheet);

  if (openInviteBtn && inviteSheet) {
    openInviteBtn.addEventListener('click', () => {
      if (inviteResultBox) inviteResultBox.style.display = 'none';
      if (inviteStaffBtn) inviteStaffBtn.classList.remove('active');
      if (inviteWorkerBtn) inviteWorkerBtn.classList.remove('active');
      if (inviteMsg) { inviteMsg.textContent = ''; inviteMsg.className = 'auth-msg'; }
      inviteSheet.classList.add('open');
      if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
    });
  }
  if (inviteCloseBtn && inviteSheet) {
    inviteCloseBtn.addEventListener('click', closeInviteSheet);
  }
  if (inviteSheet) {
    inviteSheet.addEventListener('click', (e) => {
      if (e.target === inviteSheet) closeInviteSheet();
    });
  }
  if (inviteStaffBtn) inviteStaffBtn.addEventListener('click', () => generateInvite('staff'));
  if (inviteWorkerBtn) inviteWorkerBtn.addEventListener('click', () => generateInvite('worker'));
  if (inviteCopyBtn && inviteLinkInput) {
    inviteCopyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(inviteLinkInput.value);
        setInviteMsg('링크를 복사했어요! 카톡이나 문자로 붙여 넣어 보내세요.', 'ok');
      } catch (_) {
        inviteLinkInput.select();
        try { document.execCommand('copy'); } catch (__) {}
        setInviteMsg('주소를 선택했어요. 길게 눌러 복사해 주세요.', 'ok');
      }
    });
  }
  if (inviteShareBtn) {
    inviteShareBtn.addEventListener('click', async () => {
      if (!lastInviteUrl) return;
      const text = `${currentBrand.name} ${lastInviteTeamLabel} 초대 링크예요. 눌러서 가입하시면 자동으로 연결됩니다!`;
      if (navigator.share) {
        try {
          await navigator.share({ title: currentBrand.name, text, url: lastInviteUrl });
          return;
        } catch (_) {}
      }
      try {
        await navigator.clipboard.writeText(`${text}\n${lastInviteUrl}`);
        setInviteMsg('초대 문구와 링크를 복사했어요!', 'ok');
      } catch (_) {
        if (inviteLinkInput) inviteLinkInput.select();
        setInviteMsg('위 링크를 길게 눌러 복사해 주세요.', 'ok');
      }
    });
  }

  function setMemberMsg(text, kind) {
    if (!memberMgrMsg) return;
    memberMgrMsg.textContent = text;
    memberMgrMsg.className = 'auth-msg ' + (kind || 'err');
  }

  // ── 가입 직원 명단(공정표 윗줄) ──────────────────────────────
  // 관리자(owner) 계정만 users 전체를 읽을 수 있어(보안 규칙), 사장 앱이 명단을 만들어
  // localStorage['staff_roster'](작업공간 동기화 키)에 남기면 직원 앱도 같은 명단을 받는다.
  function readStaffRosterCache() {
    try {
      const raw = localStorage.getItem(STAFF_ROSTER_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function writeStaffRoster(sorted) {
    const json = JSON.stringify(staffRosterForStorage(sorted));
    if (localStorage.getItem(STAFF_ROSTER_KEY) === json) return false;
    try { localStorage.setItem(STAFF_ROSTER_KEY, json); } catch (_) {}
    return true;
  }
  function stopStaffRosterWatch() {
    if (unsubStaffRoster) { try { unsubStaffRoster(); } catch (_) {} unsubStaffRoster = null; }
  }
  function publishStaffRoster(rows) {
    staffRosterRows = Array.isArray(rows) ? rows : [];
    staffRosterSorted = sortStaffRoster(staffRosterRows);
    writeStaffRoster(staffRosterSorted);
    try { window.dispatchEvent(new CustomEvent('mm-staff-changed')); } catch (_) {
      try { if (typeof window.MM_REFRESH_STAFF === 'function') window.MM_REFRESH_STAFF(); } catch (_) {}
    }
  }
  function startStaffRosterWatch() {
    stopStaffRosterWatch();
    if (!currentUser || currentUserRole !== 'owner') return;
    try {
      unsubStaffRoster = onSnapshot(collection(db, 'users'), (snap) => {
        const rows = [];
        snap.forEach(d => {
          const entry = staffEntryFromUser(d.id, d.data() || {});
          if (entry) rows.push(entry);
        });
        publishStaffRoster(rows);
      }, () => {});
    } catch (_) { unsubStaffRoster = null; }
  }
  async function refreshStaffRoster() {
    if (!currentUser || currentUserRole !== 'owner') return staffRosterSorted.slice();
    try {
      const snap = await getDocs(collection(db, 'users'));
      const rows = [];
      snap.forEach(d => {
        const entry = staffEntryFromUser(d.id, d.data() || {});
        if (entry) rows.push(entry);
      });
      publishStaffRoster(rows);
    } catch (_) {}
    return staffRosterSorted.slice();
  }
  async function updateStaffPosition(name, position) {
    if (!currentUser || currentUserRole !== 'owner') return false;
    const target = String(name || '').trim();
    const hit = staffRosterRows.find(r => r.name === target);
    if (!hit || !hit.uid) return false;
    await updateDoc(doc(db, 'users', hit.uid), { position: String(position || '').trim() });
    return true;
  }
  // 사장 기기에서는 다른 기기(시공팀 앱 등)가 오래된 명단을 되돌려 쓴 경우를 바로잡는다.
  try {
    window.addEventListener('storage', () => {
      if (!currentUser || currentUserRole !== 'owner') return;
      if (!staffRosterSorted.length) return;
      const want = JSON.stringify(staffRosterForStorage(staffRosterSorted));
      if (localStorage.getItem(STAFF_ROSTER_KEY) !== want) {
        writeStaffRoster(staffRosterSorted);
        try { window.dispatchEvent(new CustomEvent('mm-staff-changed')); } catch (_) {}
      }
    });
  } catch (_) {}

  async function loadMembers() {
    if (!memberMgrList || currentUserRole !== 'owner' || !currentUser) return;
    memberMgrList.innerHTML = '<div style="font-size:12px;color:var(--quiet);padding:8px 0;">불러오는 중...</div>';
    setMemberMsg('', 'ok');
    memberMgrMsg.className = 'auth-msg';
    try {
      const snap = await getDocs(collection(db, 'users'));
      const rows = [];
      snap.forEach(d => rows.push({ uid: d.id, ...(d.data() || {}) }));
      // 현재 관리자 본인 맨 위, 그다음 인테리어팀(직원), 시공팀, 탈퇴 순서
      const order = { owner: 0, staff: 1, worker: 2 };
      rows.sort((a, b) => {
        const da = a.disabled ? 1 : 0, db2 = b.disabled ? 1 : 0;
        if (da !== db2) return da - db2;
        if (a.uid === currentUser.uid) return -1;
        if (b.uid === currentUser.uid) return 1;
        return (order[a.role] ?? 9) - (order[b.role] ?? 9);
      });
      if (rows.length === 0) {
        memberMgrList.innerHTML = '<div style="font-size:12px;color:var(--quiet);padding:12px 0;">아직 가입된 회원이 없어요.</div>';
        return;
      }
      memberMgrList.innerHTML = '';
      rows.forEach(m => {
        const card = document.createElement('div');
        card.className = 'member-card' + (m.disabled ? ' disabled' : '');
        const isMe = m.uid === currentUser.uid;
        const roleTxt = m.disabled ? '탈퇴/차단' : ({ owner: '관리자', staff: '직원', worker: '시공팀' }[m.role] || '미지정');
        // 아직 대표님(관리자) 계정에 연결되지 않은 활동 중 회원(ownerId 없음)
        // 예전에 두 번째 관리자가 초대·연결해, 회사가 아니라 그 관리자 개인에게 붙은 회원도 다시 연결할 수 있게 한다.
        const isMisLinked = !m.disabled && m.role !== 'owner' && !!m.ownerId && m.ownerId !== companyId
          && rows.some(x => x.uid === m.ownerId && x.ownerId === companyId);
        const isPendingLink = !m.disabled && m.role !== 'owner' && (!m.ownerId || isMisLinked);
        const isOtherCompanyOwner = !m.disabled && m.role === 'owner' && (m.ownerId || m.uid) !== companyId;

        const top = document.createElement('div');
        top.className = 'member-card-top';
        const nameEl = document.createElement('span');
        nameEl.className = 'member-card-name';
        nameEl.textContent = (m.name || '이름 없음') + (m.position ? ` · ${m.position}` : '') + (isMe ? ' (나)' : '');
        const badge = document.createElement('span');
        badge.className = 'member-badge ' + (m.disabled ? 'is-off' : 'role-' + (m.role || 'worker'));
        badge.textContent = roleTxt;
        top.appendChild(nameEl);
        top.appendChild(badge);
        card.appendChild(top);

        const meta = document.createElement('div');
        meta.className = 'member-card-meta';
        const lines = [];
        if (m.email) lines.push(m.email);
        if (m.phone) lines.push(m.phone);
        if (m.address) lines.push(m.address);
        if (Array.isArray(m.trades) && m.trades.length > 0) lines.push('공정: ' + m.trades.join(', '));
        meta.textContent = lines.join(' · ') || '추가 정보 없음';
        card.appendChild(meta);

        if (isPendingLink) {
          const pendingNote = document.createElement('div');
          pendingNote.className = 'member-pending-note';
          pendingNote.textContent = isMisLinked
            ? '회사 일정표가 아닌 곳에 연결돼 있어 공정표가 보이지 않아요. 연결을 누른 뒤 이 회원이 앱을 다시 열면 보입니다.'
            : '연결 대기 중 — 아직 대표님 계정에 연결되지 않아 공정표가 보이지 않아요. 연결을 누르면 바로 연결됩니다.';
          card.appendChild(pendingNote);
        } else if (isOtherCompanyOwner) {
          const ownerNote = document.createElement('div');
          ownerNote.className = 'member-pending-note';
          ownerNote.textContent = '이 관리자는 나와 다른 일정표를 보고 있어요.';
          card.appendChild(ownerNote);
        }

        if (!isMe) {
          const actions = document.createElement('div');
          actions.className = 'member-card-actions';

          if (!m.disabled) {
            if (isPendingLink) {
              const connectBtn = document.createElement('button');
              connectBtn.type = 'button';
              connectBtn.className = 'member-connect-btn';
              connectBtn.textContent = '연결';
              connectBtn.setAttribute('aria-label', `${m.name || '회원'}님을 내 회사에 연결`);
              connectBtn.addEventListener('click', async () => {
                connectBtn.disabled = true;
                try {
                  await updateDoc(doc(db, 'users', m.uid), { ownerId: companyId });
                  // loadMembers()가 안내 문구를 지우므로, 목록을 새로 그린 뒤에 성공 안내를 남긴다.
                  loadMembers();
                  setMemberMsg(`${m.name || '회원'}님을 연결했어요. 이제 이 회원에게 회사 공정표가 보여요.`, 'ok');
                } catch (_) {
                  connectBtn.disabled = false;
                  setMemberMsg('연결에 실패했어요.', 'err');
                }
              });
              actions.appendChild(connectBtn);
            }
            const sel = document.createElement('select');
            sel.className = 'member-role-sel';
            [['owner', '관리자'], ['staff', '직원 (인테리어팀)'], ['worker', '시공팀 (작업자)']].forEach(([val, label]) => {
              const opt = document.createElement('option');
              opt.value = val;
              opt.textContent = label;
              if (m.role === val) opt.selected = true;
              sel.appendChild(opt);
            });
            sel.addEventListener('change', async () => {
              const nextRole = sel.value;
              try {
                const patch = { role: nextRole };
                // 아직 연결 안 된 회원을 관리자로 바꾸면 빈 일정표가 따로 생기므로, 내 회사에 함께 연결한다.
                if (nextRole === 'owner' && !m.ownerId && m.role !== 'owner') patch.ownerId = companyId;
                await updateDoc(doc(db, 'users', m.uid), patch);
                m.role = nextRole;
                if (patch.ownerId) m.ownerId = patch.ownerId;
                badge.className = 'member-badge role-' + nextRole;
                badge.textContent = { owner: '관리자', staff: '직원', worker: '시공팀' }[nextRole] || nextRole;
                setMemberMsg(`${m.name || '회원'}님 권한을 변경했어요.`, 'ok');
              } catch (_) {
                setMemberMsg('권한 변경에 실패했어요.', 'err');
              }
            });
            actions.appendChild(sel);

            const kickBtn = document.createElement('button');
            kickBtn.type = 'button';
            kickBtn.className = 'member-kick-btn';
            kickBtn.textContent = pendingKickUid === m.uid ? '한 번 더 누르면 탈퇴' : '탈퇴';
            kickBtn.addEventListener('click', async () => {
              if (pendingKickUid !== m.uid) {
                pendingKickUid = m.uid;
                kickBtn.textContent = '한 번 더 누르면 탈퇴';
                setMemberMsg(`정말 ${m.name || '이 회원'}님을 탈퇴(접근 차단)시키시겠어요?`, 'err');
                return;
              }
              pendingKickUid = null;
              try {
                await updateDoc(doc(db, 'users', m.uid), { disabled: true, ownerId: null });
                setMemberMsg(`${m.name || '회원'}님을 탈퇴(접근 차단) 처리했어요.`, 'ok');
                loadMembers();
              } catch (_) {
                setMemberMsg('탈퇴 처리에 실패했어요.', 'err');
              }
            });
            actions.appendChild(kickBtn);
          } else {
            const restoreBtn = document.createElement('button');
            restoreBtn.type = 'button';
            restoreBtn.className = 'member-restore-btn';
            restoreBtn.textContent = '다시 허용(복구)';
            restoreBtn.addEventListener('click', async () => {
              try {
                await updateDoc(doc(db, 'users', m.uid), { disabled: false, ownerId: companyId });
                setMemberMsg(`${m.name || '회원'}님을 다시 허용했어요.`, 'ok');
                loadMembers();
              } catch (_) {
                setMemberMsg('복구에 실패했어요.', 'err');
              }
            });
            actions.appendChild(restoreBtn);
          }
          card.appendChild(actions);
        }

        memberMgrList.appendChild(card);
      });
    } catch (_) {
      memberMgrList.innerHTML = '';
      setMemberMsg('회원 목록을 불러오지 못했어요. 권한 설정을 확인해 주세요.', 'err');
    }
  }

  function closeMemberMgrSheet() {
    pendingKickUid = null;
    if (!memberMgrSheet) return;
    memberMgrSheet.classList.remove('open');
    if (window.MM_SYNC_MODAL_LOCK) window.MM_SYNC_MODAL_LOCK();
  }
  if (window.MM_REGISTER_MODAL_CLOSER) window.MM_REGISTER_MODAL_CLOSER('memberMgrSheet', closeMemberMgrSheet);

  if (openMemberMgrBtn && memberMgrSheet) {
    openMemberMgrBtn.addEventListener('click', () => {
      pendingKickUid = null;
      memberMgrSheet.classList.add('open');
      if (window.MM_LOCK_MODAL_BG) window.MM_LOCK_MODAL_BG();
      loadMembers();
    });
  }
  if (memberMgrCloseBtn && memberMgrSheet) {
    memberMgrCloseBtn.addEventListener('click', closeMemberMgrSheet);
  }
  if (memberMgrSheet) {
    memberMgrSheet.addEventListener('click', (e) => {
      if (e.target === memberMgrSheet) closeMemberMgrSheet();
    });
  }

  // 비로그인 상태에서도 회원가입 공정 목록이 실시간으로 보이도록 구독
  syncGlobalTrades();
  onSnapshot(doc(db, 'settings', 'trades'), (snap) => {
    if (!snap.exists()) return;
    const data = snap.data() || {};
    customTrades = Array.isArray(data.items) ? data.items : [];
    deletedBuiltins = Array.isArray(data.deletedBuiltins)
      ? data.deletedBuiltins.filter(n => typeof n === 'string' && n)
      : [];
    syncGlobalTrades();
  }, () => {});

  return {
    renderSignupTradeChips,
    renderTradeChipsInto,
    getTradeOptionList: getAllTrades,
    getStaffRoster: () => (staffRosterSorted.length ? staffRosterForStorage(staffRosterSorted) : readStaffRosterCache()),
    refreshStaffRoster,
    updateStaffPosition,
    setSession(user, role, ownerId) {
      currentUser = user || null;
      companyId = user ? (ownerId || (role === 'owner' ? user.uid : null)) : null;
      currentUserRole = role || null;
      if (unsubBrand) { try { unsubBrand(); } catch (_) {} unsubBrand = null; }
      stopStaffRosterWatch();
      document.body.classList.toggle('is-owner-mode', role === 'owner');
      document.body.classList.toggle('is-staff-mode', role === 'staff');
      if (!user) {
        // 다음에 로그인하는 계정에 이전 회사의 직원·회원 명단이 남지 않게 한다.
        staffRosterRows = [];
        staffRosterSorted = [];
        if (memberMgrList) memberMgrList.innerHTML = '';
        if (topBrandArea) topBrandArea.classList.remove('is-owner');
        if (brandSheet) brandSheet.classList.remove('open');
        // 로그아웃 시 초대·화면 테마·회원 관리·공정 관리 창 4개를 모두 닫고 배경 잠금 해제
        if (window.MM_CLOSE_ALL_MODALS) {
          window.MM_CLOSE_ALL_MODALS();
        } else {
          closeTradeMgrSheet();
          if (inviteSheet) inviteSheet.classList.remove('open');
          if (memberMgrSheet) memberMgrSheet.classList.remove('open');
        }
        return;
      }
      if (topBrandArea) {
        if (role === 'owner') {
          topBrandArea.classList.add('is-owner');
          topBrandArea.setAttribute('title', '눌러서 로고·회사 이름·설명 수정');
        } else {
          topBrandArea.classList.remove('is-owner');
          topBrandArea.removeAttribute('title');
        }
      }
      unsubBrand = onSnapshot(doc(db, 'settings', 'brand'), (snap) => {
        if (snap.exists()) applyBrand(snap.data());
      }, () => {});
      if (role === 'owner') startStaffRosterWatch();
    }
  };
}
