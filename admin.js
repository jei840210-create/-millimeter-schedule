import {
  doc,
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

export function initAdmin({ db, selectedSignupTrades }) {
  let customTrades = [];
  let selectedNewTradeColor = '#2563EB';
  let currentBrand = { ...DEFAULT_BRAND };
  let currentUserRole = null;
  let currentUser = null;
  let pendingLogoDataUrl = null;
  let unsubBrand = null;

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

  function getAllTrades() {
    const seen = new Set();
    const out = [];
    BUILTIN_TRADES.forEach(t => {
      if (!seen.has(t.name)) { seen.add(t.name); out.push({ ...t, builtin: true }); }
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
      if (!t.builtin) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'trade-mgr-del';
        del.textContent = '×';
        del.setAttribute('aria-label', t.name + ' 삭제');
        del.addEventListener('click', async () => {
          const next = customTrades.filter(x => x.name !== t.name);
          try {
            await setDoc(doc(db, 'settings', 'trades'), { items: next, updatedAt: serverTimestamp() });
            customTrades = next;
            syncGlobalTrades();
            setTradeMgrMsg(t.name + ' 공정을 삭제했어요.', 'ok');
          } catch (_) {
            setTradeMgrMsg('삭제 권한이 없거나 오류가 생겼어요.', 'err');
          }
        });
        el.appendChild(del);
      }
      tradeMgrList.appendChild(el);
    });
  }

  function syncGlobalTrades() {
    window.MM_CUSTOM_TRADES = customTrades;
    renderSignupTradeChips();
    renderTradeMgrList();
    if (typeof window.MM_REFRESH_TRADES === 'function') {
      window.MM_REFRESH_TRADES();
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

  if (openTradeMgrBtn && tradeMgrSheet) {
    openTradeMgrBtn.addEventListener('click', () => {
      renderTradeMgrColors();
      renderTradeMgrList();
      tradeMgrMsg.className = 'auth-msg';
      tradeMgrMsg.textContent = '';
      tradeMgrNameInput.value = '';
      tradeMgrSheet.classList.add('open');
    });
  }
  if (tradeMgrCloseBtn && tradeMgrSheet) {
    tradeMgrCloseBtn.addEventListener('click', () => tradeMgrSheet.classList.remove('open'));
  }
  if (tradeMgrSheet) {
    tradeMgrSheet.addEventListener('click', (e) => {
      if (e.target === tradeMgrSheet) tradeMgrSheet.classList.remove('open');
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
      tradeMgrAddBtn.disabled = true;
      const next = [...customTrades, { name, color: selectedNewTradeColor }];
      try {
        await setDoc(doc(db, 'settings', 'trades'), { items: next, updatedAt: serverTimestamp() });
        customTrades = next;
        tradeMgrNameInput.value = '';
        syncGlobalTrades();
        setTradeMgrMsg(name + ' 공정을 추가했어요! 회원가입과 공정 추가 창에도 바로 반영됩니다.', 'ok');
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
    if (currentUserRole !== 'owner' || !currentUser) {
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
        ownerId: currentUser.uid,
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

  if (openInviteBtn && inviteSheet) {
    openInviteBtn.addEventListener('click', () => {
      if (inviteResultBox) inviteResultBox.style.display = 'none';
      if (inviteStaffBtn) inviteStaffBtn.classList.remove('active');
      if (inviteWorkerBtn) inviteWorkerBtn.classList.remove('active');
      if (inviteMsg) { inviteMsg.textContent = ''; inviteMsg.className = 'auth-msg'; }
      inviteSheet.classList.add('open');
    });
  }
  if (inviteCloseBtn && inviteSheet) {
    inviteCloseBtn.addEventListener('click', () => inviteSheet.classList.remove('open'));
  }
  if (inviteSheet) {
    inviteSheet.addEventListener('click', (e) => {
      if (e.target === inviteSheet) inviteSheet.classList.remove('open');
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

  // 비로그인 상태에서도 회원가입 공정 목록이 실시간으로 보이도록 구독
  syncGlobalTrades();
  onSnapshot(doc(db, 'settings', 'trades'), (snap) => {
    if (snap.exists() && Array.isArray(snap.data().items)) {
      customTrades = snap.data().items;
      syncGlobalTrades();
    }
  }, () => {});

  return {
    renderSignupTradeChips,
    setSession(user, role) {
      currentUser = user || null;
      currentUserRole = role || null;
      if (unsubBrand) { try { unsubBrand(); } catch (_) {} unsubBrand = null; }
      document.body.classList.toggle('is-owner-mode', role === 'owner');
      if (!user) {
        if (topBrandArea) topBrandArea.classList.remove('is-owner');
        if (brandSheet) brandSheet.classList.remove('open');
        if (tradeMgrSheet) tradeMgrSheet.classList.remove('open');
        if (inviteSheet) inviteSheet.classList.remove('open');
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
    }
  };
}
