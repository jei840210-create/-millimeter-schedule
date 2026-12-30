(() => {
  // auth.js · worker/sync.js의 isSyncKey와 같은 목록을 백업·복원한다.
  const isAppKey = k => k === 'custom_site_ids' || k === 'gantt_memos' || k === 'staff_roster' ||
    /^(site|canceled|sitemeta|deletedsteps|step|customsteps|note|specialnote|bill_claim_paid|worker_claim|staff_profile|wjob):/.test(k) ||
    /^(worker_|claim)/.test(k);
  const snapshot = () => Object.fromEntries(
    Object.keys(localStorage).filter(isAppKey).map(k => [k, localStorage.getItem(k)]));
  const write = data => {
    Object.keys(snapshot()).forEach(k => localStorage.removeItem(k));
    Object.entries(data).forEach(([k, v]) => localStorage.setItem(k, v));
  };
  const file = document.getElementById('restoreFile');

  // 백업 저장·불러오기는 관리자(owner) 계정에서만 동작한다.
  // 버튼(#backupRow)도 auth.js가 관리자일 때만 보여 주지만, 프로그램으로 눌러도 막히게 한 번 더 확인한다.
  // (로그인하지 않은 로컬 미리보기 화면은 막지 않는다.)
  const canUseBackup = () => {
    const role = window.MM_USER_ROLE;
    if (role) return role === 'owner';
    if (window.MM_AUTH_ACTIVE) return false; // 로그인 세션은 있는데 아직 권한이 안 실렸으면 막는다
    return true;
  };

  document.getElementById('backupBtn').addEventListener('click', () => {
    if (!canUseBackup()) return;
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const blob = new Blob([JSON.stringify({ app: 'millimeter', data: snapshot() }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `밀리미터_백업_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  document.getElementById('restoreBtn').addEventListener('click', () => {
    if (!canUseBackup()) return;
    file.click();
  });
  file.addEventListener('change', async () => {
    if (!canUseBackup()) { file.value = ''; return; }
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    let data;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'millimeter' || !j.data || !Object.entries(j.data).every(([k, v]) => isAppKey(k) && typeof v === 'string')) throw 0;
      data = j.data;
    } catch { alert('밀리미터 백업 파일이 아니에요.'); return; }
    if (!confirm('지금 저장된 내용을 지우고 백업 파일 내용으로 바꿀까요?')) return;
    const before = snapshot();
    try { write(data); } catch { write(before); alert('불러오지 못했어요. 기존 내용은 그대로예요.'); return; }
    // 바로 새로고침하면 디바운스 푸시가 끝나기 전에 페이지가 내려가 서버(Firestore)에 복원 내용이 빠진다.
    // 동기화 푸시 완료를 기다린 뒤에 새로고침한다.
    if (typeof window.MM_FLUSH_SYNC === 'function') {
      let ok = false;
      try { ok = await window.MM_FLUSH_SYNC(); } catch (_) { ok = false; }
      if (!ok) {
        alert('복원한 내용을 서버에 저장하지 못했어요.\n인터넷 연결을 확인한 뒤 다시 복원해 주세요.');
        return;
      }
    }
    location.reload();
  });

  window.MM_REFRESH_TRADES = () => {
    try {
      // app.js 내부 함수는 IIFE 안에 있어 여기서 직접 못 부르므로 app.js가 넘겨 준 함수를 쓴다.
      if (typeof window.MM_APPLY_TRADES === 'function') window.MM_APPLY_TRADES();
    } catch (_) {}
  };

  window.MM_SCROLL_GANTT_TODAY = () => {
    try {
      const now = new Date();
      ganttYear = now.getFullYear();
      mmGanttFirstOpen = true;
      pendingGanttScroll = null;
      if (typeof render === 'function') render();
      setTimeout(() => {
        const sc = document.querySelector('.gantt-scroll');
        const todayEl = document.querySelector('.gantt-day.is-today');
        if (sc && todayEl) {
          const left = Math.max(0, todayEl.offsetLeft - 68);
          sc.scrollLeft = left;
        }
      }, 150);
    } catch (_) {}
  };
})();
