(() => {
  const DEFAULT_TRADES = [
    '철거', '전기', '목공', '금속', '타일', '도장', '전기조명', '가구', '마감'
  ];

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
  const PICKER_EXTRA_TRADES = ['AS', '방수', '청소', '에어컨'];

  // 공정 관리에서 삭제한 기본 공정 이름(admin.js가 settings/trades에서 읽어 넘겨 준다)
  function getDeletedTradeSet() {
    return new Set(Array.isArray(window.MM_DELETED_TRADES) ? window.MM_DELETED_TRADES : []);
  }

  // 공정 추가 창에 보여 줄 공정 목록: 삭제한 기본 공정은 빼고, 추가 공정은 더한다.
  // 삭제된 공정 이름으로 이미 등록된 현장 공정·청구는 여기와 무관하게 그대로 표시된다.
  function getVisibleTrades() {
    const deleted = getDeletedTradeSet();
    const extraCustom = Array.isArray(window.MM_CUSTOM_TRADES) ? window.MM_CUSTOM_TRADES : [];
    const seen = new Set();
    const list = [];
    [...DEFAULT_TRADES, ...PICKER_EXTRA_TRADES].forEach(t => {
      if (!deleted.has(t) && !seen.has(t)) { seen.add(t); list.push({ name: t, color: TRADE_COLOR[t] || '#64748B' }); }
    });
    extraCustom.forEach(item => {
      if (item && item.name && !seen.has(item.name)) {
        seen.add(item.name);
        list.push({ name: item.name, color: item.color || '#64748B' });
        if (!TRADE_COLOR[item.name]) TRADE_COLOR[item.name] = item.color || '#64748B';
      }
    });
    return list;
  }

  const STATUS_LABEL = {
    wait: '대기',
    confirm: '확인',
    ready: '준비 완료',
    done: '작업 완료'
  };

  const SITE_STATUS_LABEL = {
    pre: '계약 전',
    contracted: '계약 완료',
    active: '진행 중',
    plan: '계약 전',
    past: '완료'
  };

  function make20DaySteps(startMonth, startDay, statuses, memoMap = {}) {
    const spans = [
      ['철거', '두리용역', 2, 220000],
      ['전기', '진영전기', 2, 300000],
      ['목공', '목공 김팀장', 4, 320000],
      ['금속', '지우기업', 2, 350000],
      ['타일', '타일 박팀장', 3, 330000],
      ['도장', '윤페인트', 2, 280000],
      ['전기조명', '진영전기', 1, 300000],
      ['가구', '가구 이팀장', 2, 320000],
      ['마감', '마감 최팀장', 2, 250000]
    ];
    let cur = new Date(2026, startMonth - 1, startDay);
    return spans.map(([trade, worker, days, rate], i) => {
      const s = new Date(cur);
      const e = new Date(cur);
      e.setDate(e.getDate() + days - 1);
      const fmt = d => `${d.getMonth() + 1}/${d.getDate()}`;
      const dateStr = days === 1 ? fmt(s) : `${fmt(s)}~${fmt(e)}`;
      cur.setDate(cur.getDate() + days);
      return {
        trade, worker, date: dateStr, days, rate,
        status: statuses[i] || 'wait',
        memo: memoMap[i] || ''
      };
    });
  }

  // 예시 현장 8곳은 제거했다. 실제 현장은 구글 시트에서 가져오거나 [새 현장 추가]로 등록한다.
  const BASE_SITES = [];

  // State stored per-key in localStorage so concurrent edits don't overwrite each other
  const UI_TAB_KEY = 'mm_ui_tab';
  const UI_WORKER_KEY = 'mm_ui_worker';
  const CUSTOM_IDS_KEY = 'custom_site_ids';

  let activeTab = sessionStorage.getItem(UI_TAB_KEY) || 'calendar';
  if (activeTab === 'worker') activeTab = 'calendar';
  let statusFilter = 'all';
  let searchQuery = '';
  let selectedSiteId = null;
  let ledgerYear = 'all';
  let ledgerPage = 1;
  const LEDGER_PAGE_SIZE = 10;
  // 전체 현장 목록: 매출 목록과 같은 10곳씩 페이지 이동 + 좌우 드래그
  let sitesPage = 1;
  const SITES_PAGE_SIZE = 10;
  function sitePageCount(total) {
    return Math.max(1, Math.ceil((Number(total) || 0) / SITES_PAGE_SIZE));
  }
  function ledgerPageCount(total) {
    return Math.max(1, Math.ceil((Number(total) || 0) / LEDGER_PAGE_SIZE));
  }
  // 페이지 번호 창: 현재 페이지를 가운데 둔 최대 5개 (예: 1 2 3 4 5 / 4 5 6 7 8 ...)
  function ledgerPageWindow(cur, total, maxButtons) {
    const max = Math.max(1, maxButtons || 5);
    const size = Math.min(max, Math.max(1, total || 1));
    const center = Math.floor(size / 2);
    let start = Math.max(1, (cur || 1) - center);
    if (start + size - 1 > total) start = Math.max(1, total - size + 1);
    const out = [];
    for (let i = 0; i < size; i++) out.push(start + i);
    return out;
  }
  // 전체 현장 목록의 마우스 좌우 드래그: 목록은 render()마다 새로 만들어지므로 window 리스너는 한 번만 건다.
  let sitesMouseDrag = null;
  let sitesDragMoved = false;
  window.addEventListener('mousemove', (e) => {
    if (!sitesMouseDrag) return;
    const dx = e.clientX - sitesMouseDrag.x;
    const dy = e.clientY - sitesMouseDrag.y;
    if (!sitesDragMoved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      sitesDragMoved = true;
      sitesMouseDrag.listEl.classList.add('is-dragging');
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (!sitesMouseDrag) return;
    const d = sitesMouseDrag;
    sitesMouseDrag = null;
    d.listEl.classList.remove('is-dragging');
    const dx = (e.clientX || 0) - d.x;
    const dy = (e.clientY || 0) - d.y;
    if (sitesDragMoved && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) d.next(); else d.prev();
    }
    setTimeout(() => { sitesDragMoved = false; }, 0);
  });
  let selectedWorker = sessionStorage.getItem(UI_WORKER_KEY) || '진영전기';
  const NOW = new Date();
  let calYear = NOW.getFullYear();
  let calMonth = NOW.getMonth() + 1; // 1-12
  let calSelectedDay = NOW.getDate();
  let calViewMode = 'gantt'; // 'gantt' | 'month'
  let editingRef = null;
  let editingStatus = 'wait';

  const appEl = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function fmtNumInput(v) {
    const digits = String(v ?? '').replace(/[^\d]/g, '');
    return digits ? Number(digits).toLocaleString('ko-KR') : '';
  }

  function parseNumInput(v) {
    const digits = String(v ?? '').replace(/[^\d]/g, '');
    return digits ? Number(digits) : 0;
  }

  function won(n) {
    return Number(n || 0).toLocaleString('ko-KR') + '원';
  }

  function shortWon(n) {
    const v = Number(n || 0);
    if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (v >= 10000) return Math.round(v / 10000).toLocaleString('ko-KR') + '만';
    return v.toLocaleString('ko-KR') + '원';
  }

  function getCustomSites() {
    try {
      const ids = JSON.parse(localStorage.getItem(CUSTOM_IDS_KEY) || '[]');
      return ids.map(id => {
        const raw = localStorage.getItem('site:' + id);
        return raw ? JSON.parse(raw) : null;
      }).filter(Boolean);
    } catch { return []; }
  }

  // ── 시공팀 앱의 공정 상태(wjob:<jobId>)를 메인 앱 공정에 바로 반영 ──
  // worker/app.js의 BASE_JOBS id(기본 5개 현장)와 sync:<siteId>:<tag> 일감 id를 메인 공정에 연결한다.
  const WORKER_BASE_JOB_MAP = {
    'wooji-ilsan-2611': { '전기': 'j-ilsan-elec', '전기조명': 'j-ilsan-light' },
    'wooji-baekseok-2611': { '전기': 'j-baekseok-elec', '전기조명': 'j-baekseok-light' },
    'wooji-jeongbal-2611': { '전기': 'j-jeongbal-elec', '전기조명': 'j-jeongbal-light' },
    'wooji-tanhyeon-2611': { '전기': 'j-tanhyeon-elec', '전기조명': 'j-tanhyeon-light' },
    'wooji-paju-2611': { '전기': 'j-paju-elec', '전기조명': 'j-paju-light' }
  };
  function readWorkerJobPatches() {
    const map = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf('wjob:') !== 0) continue;
      try {
        const p = JSON.parse(localStorage.getItem(k) || 'null');
        if (p && typeof p === 'object') map[k.slice(5)] = p;
      } catch (_) {}
    }
    return map;
  }
  function workerJobIdsForStep(siteId, st, idx, baseCount) {
    const ids = [];
    const m = WORKER_BASE_JOB_MAP[siteId];
    if (m && st && st.trade && m[st.trade]) ids.push(m[st.trade]);
    let tag;
    if (st && st.cid) tag = st.cid;
    else if (idx >= baseCount) tag = 'c' + (idx - baseCount);
    else tag = idx;
    ids.push('sync:' + siteId + ':' + tag);
    return ids;
  }
  function applyWorkerJobPatch(siteId, st, idx, baseCount, patches) {
    const ids = workerJobIdsForStep(siteId, st, idx, baseCount);
    let jobId = null;
    for (let i = 0; i < ids.length; i++) {
      if (patches[ids[i]]) { jobId = ids[i]; break; }
    }
    if (!jobId) return;
    const patch = patches[jobId];
    st._workerJobId = jobId;
    if (!patch.status) return;
    const pTs = Number(patch.updatedAt) || 0;
    const sTs = Number(st.updatedAt) || 0;
    st.workerStatus = patch.status;
    // 시공팀 체크가 메인 앱 자체 수정보다 최신이거나, 메인 쪽 수정 시각이 없으면 시공팀 상태를 그대로 보여 준다.
    if (!sTs || pTs > sTs) {
      st.status = patch.status;
      st.workerSynced = true;
    }
  }
  // 메인 앱에서 공정 상태를 바꾸면, 시공팀 앱이 이미 쓰고 있는 같은 일감(wjob:)에도 반영해 서로 어긋나지 않게 한다.
  function mirrorStatusToWorkerJob(jobId, status) {
    if (!jobId) return;
    const key = 'wjob:' + jobId;
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    try {
      const prev = JSON.parse(raw) || {};
      localStorage.setItem(key, JSON.stringify({ ...prev, status, updatedAt: Date.now() }));
    } catch (_) {}
  }

  function getAllSites() {
    const workerPatches = readWorkerJobPatches();
    return [...getCustomSites(), ...BASE_SITES]
      .filter(site => localStorage.getItem('canceled:' + site.id) !== '1')
      .map(site => {
      const savedMeta = localStorage.getItem('sitemeta:' + site.id);
      const merged = savedMeta ? { ...site, ...JSON.parse(savedMeta) } : { ...site };
      let deletedSet = new Set();
      try {
        const dRaw = localStorage.getItem('deletedsteps:' + site.id);
        if (dRaw) deletedSet = new Set(JSON.parse(dRaw));
      } catch {}
      const baseSteps = [];
      site.steps.forEach((st, idx) => {
        if (deletedSet.has(idx)) return;
        const raw = localStorage.getItem(`step:${site.id}:${idx}`);
        const obj = raw ? { ...st, ...JSON.parse(raw) } : { ...st };
        obj.origIdx = idx;
        baseSteps.push(obj);
      });
      let customSteps = [];
      try {
        const cRaw = localStorage.getItem('customsteps:' + site.id);
        if (cRaw) customSteps = JSON.parse(cRaw);
      } catch {}
      merged.steps = [...baseSteps, ...customSteps];
      merged.steps.forEach((st, i) => applyWorkerJobPatch(site.id, st, i, baseSteps.length, workerPatches));
      const savedNote = localStorage.getItem('note:' + site.id);
      if (savedNote !== null) merged.note = savedNote;
      return merged;
    });
  }

  function getWorkers(sites) {
    const set = new Set();
    sites.forEach(s => s.steps.forEach(st => { if (st.worker) set.add(st.worker); }));
    return [...set];
  }

  const DEFAULT_COORDS = {
    'wooji-ilsan-2611': { address: '경기 고양시 일산동구 중앙로 지하 1180 (마두역)', lat: 37.652241, lng: 126.777611 },
    'wooji-baekseok-2611': { address: '경기 고양시 일산동구 중앙로 지하 1042 (백석역)', lat: 37.642962, lng: 126.788132 },
    'wooji-jeongbal-2611': { address: '경기 고양시 일산동구 중앙로 지하 1270 (정발산역)', lat: 37.659481, lng: 126.773406 },
    'wooji-tanhyeon-2611': { address: '경기 고양시 일산서구 경의로 856 (탄현역)', lat: 37.693989, lng: 126.761078 },
    'wooji-paju-2611': { address: '경기 파주시 운정역길 368 (운정역)', lat: 37.725602, lng: 126.767163 },
    'c-1798005469335': { address: '충남 천안시 (천안 CGV 일대)', lat: 36.813585, lng: 127.141690 }
  };

  function osmEmbedUrl(lat, lng) {
    const dLon = 0.008, dLat = 0.005;
    return `https://www.openstreetmap.org/export/embed.html?bbox=${(lng - dLon).toFixed(6)},${(lat - dLat).toFixed(6)},${(lng + dLon).toFixed(6)},${(lat + dLat).toFixed(6)}&layer=mapnik&marker=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }
  // 시트에서 가져온 현장은 좌표(lat/lng) 없이 주소(address)만 있는 경우가 대부분이라,
  // 주소만 있는 현장은 구글 지도 주소 검색 임베드로 그 현장 위치를 보여 준다. (좌표를 지어내지 않음)
  function googleMapsEmbedUrl(address) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(String(address || '').trim())}&hl=ko&z=16&output=embed`;
  }
  let activeMapSiteId = sessionStorage.getItem('mm_map_site') || '';
  let lastRenderedMapSrc = '';

  function getSiteGeo(site) {
    const def = DEFAULT_COORDS[site.id] || null;
    return {
      address: site.address || (def ? def.address : ''),
      lat: (typeof site.lat === 'number' && !isNaN(site.lat)) ? site.lat : (def ? def.lat : null),
      lng: (typeof site.lng === 'number' && !isNaN(site.lng)) ? site.lng : (def ? def.lng : null)
    };
  }

  function parsePeriodToDates(period, fallbackYear) {
    const fy = Number(fallbackYear) || new Date().getFullYear();
    const s = String(period || '').trim();
    const m = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})\s*~\s*(?:(\d{4})[.\-/])?(\d{1,2})[.\-/](\d{1,2})/);
    if (m) {
      const y1 = m[1], m1 = String(m[2]).padStart(2, '0'), d1 = String(m[3]).padStart(2, '0');
      const y2 = m[4] || y1, m2 = String(m[5]).padStart(2, '0'), d2 = String(m[6]).padStart(2, '0');
      return { start: `${y1}-${m1}-${d1}`, end: `${y2}-${m2}-${d2}` };
    }
    const m2 = s.match(/(\d{1,2})[.\-/](\d{1,2})\s*~\s*(\d{1,2})[.\-/](\d{1,2})/);
    if (m2) {
      return {
        start: `${fy}-${String(m2[1]).padStart(2, '0')}-${String(m2[2]).padStart(2, '0')}`,
        end: `${fy}-${String(m2[3]).padStart(2, '0')}-${String(m2[4]).padStart(2, '0')}`
      };
    }
    const single = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
    if (single) {
      const d = `${single[1]}-${String(single[2]).padStart(2, '0')}-${String(single[3]).padStart(2, '0')}`;
      return { start: d, end: d };
    }
    return { start: '', end: '' };
  }

  function formatPeriodFromDates(startIso, endIso) {
    if (!startIso && !endIso) return '일정 미정';
    const s = startIso || endIso;
    const e = endIso || startIso;
    const sd = new Date(s + 'T00:00:00');
    const ed = new Date(e + 'T00:00:00');
    if (isNaN(sd) || isNaN(ed)) return s === e ? s : `${s}~${e}`;
    const p2 = n => String(n).padStart(2, '0');
    const sStr = `${sd.getFullYear()}.${p2(sd.getMonth() + 1)}.${p2(sd.getDate())}`;
    const eStr = sd.getFullYear() === ed.getFullYear()
      ? `${p2(ed.getMonth() + 1)}.${p2(ed.getDate())}`
      : `${ed.getFullYear()}.${p2(ed.getMonth() + 1)}.${p2(ed.getDate())}`;
    const days = Math.max(1, Math.round((ed - sd) / 86400000) + 1);
    return s === e ? `${sStr} (1일)` : `${sStr}~${eStr} (${days}일)`;
  }

  function updatePeriodPreview(startId, endId, previewId) {
    const se = document.getElementById(startId);
    const ee = document.getElementById(endId);
    const pe = document.getElementById(previewId);
    if (!pe) return;
    pe.textContent = '표시 기간: ' + formatPeriodFromDates(se ? se.value : '', ee ? ee.value : '');
  }

  function getSiteStartKey(s) {
    const first = s.steps && s.steps.length ? expandDates(s.steps[0].date, s.year)[0] : null;
    if (first) return first;
    const p = parsePeriodToDates(s.period, s.year);
    return p.start || `${s.year || 9999}-12-31`;
  }

  function updateHero(sites) {
    const isPreStatus = s => s.status === 'pre' || s.status === 'plan';
    const mapSites = sites
      .filter(s => s.status === 'active' || s.status === 'contracted' || s.status === 'pre' || s.status === 'plan')
      .filter(s => !(s.steps && s.steps.length > 0 && s.steps.every(st => st.status === 'done')))
      .sort((a, b) => {
        const ap = isPreStatus(a) ? 1 : 0;
        const bp = isPreStatus(b) ? 1 : 0;
        if (ap !== bp) return ap - bp;
        return getSiteStartKey(a).localeCompare(getSiteStartKey(b));
      });
    const countEl = document.getElementById('mapSiteCount');
    const chipsEl = document.getElementById('mapChips');
    const frameEl = document.getElementById('siteMapFrame');
    const addrEl = document.getElementById('mapAddrText');
    const carBtnEl = document.getElementById('mapCarNaviBtn');
    const linkEl = document.getElementById('mapOpenLink');
    const naviRow = document.getElementById('mapNaviRow');
    const kakaoLink = document.getElementById('naviKakaoLink');
    const naverLink = document.getElementById('naviNaverLink');
    const tmapAppLink = document.getElementById('naviTmapAppLink');
    const tmapBtn = document.getElementById('naviTmapCopyBtn');
    const tmapInput = document.getElementById('naviTmapCopyInput');
    const specWrap = document.getElementById('mapSpecialWrap');
    const specInput = document.getElementById('mapSpecialInput');
    const specSaveBtn = document.getElementById('mapSpecialSaveBtn');
    if (!chipsEl || !frameEl) return;

    const solidCount = mapSites.filter(s => s.status === 'active' || s.status === 'contracted').length;
    const preCount = mapSites.length - solidCount;
    countEl.innerHTML = preCount > 0 ? `확정 ${solidCount} · <span class="pre-count">계약 전 ${preCount}</span>` : `확정 ${solidCount}곳`;
    if (!mapSites.length) {
      chipsEl.innerHTML = '';
      addrEl.textContent = '진행 중·계약 완료·계약 전 현장이 없어요';
      linkEl.style.display = 'none';
      if (naviRow) naviRow.style.display = 'none';
      if (specWrap) specWrap.style.display = 'none';
      if (carBtnEl) carBtnEl.style.display = 'none';
      if (lastRenderedMapSrc !== '') { frameEl.src = 'about:blank'; lastRenderedMapSrc = ''; }
      return;
    }
    if (carBtnEl) carBtnEl.style.display = '';
    if (specWrap) specWrap.style.display = 'flex';

    let current = mapSites.find(s => s.id === activeMapSiteId) || mapSites[0];
    activeMapSiteId = current.id;
    sessionStorage.setItem('mm_map_site', activeMapSiteId);

    chipsEl.innerHTML = '';
    mapSites.forEach(s => {
      const isPre = s.status === 'pre' || s.status === 'plan';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-chip ' + (isPre ? 'pre' : 'solid') + (s.id === activeMapSiteId ? ' active' : '');
      b.textContent = s.name.replace('우지커피 ', '').replace('우지 ', '');
      b.addEventListener('click', () => {
        activeMapSiteId = s.id;
        sessionStorage.setItem('mm_map_site', activeMapSiteId);
        updateHero(getAllSites());
      });
      chipsEl.appendChild(b);
    });

    const geo = getSiteGeo(current);
    const shortName = current.shortName || current.name.replace('우지커피 ', '').replace('우지 ', '');
    // 지도 iframe: 좌표가 있으면 OSM 마커 지도, 주소만 있으면 구글 지도 주소 임베드,
    // 둘 다 없으면 이전 현장 지도가 남지 않도록 비운다.
    let resolvedMapSrc = '';
    if (geo.lat !== null && geo.lng !== null) resolvedMapSrc = osmEmbedUrl(geo.lat, geo.lng);
    else if (geo.address) resolvedMapSrc = googleMapsEmbedUrl(geo.address);
    if (resolvedMapSrc !== lastRenderedMapSrc) {
      frameEl.src = resolvedMapSrc || 'about:blank';
      lastRenderedMapSrc = resolvedMapSrc;
    }
    const mapWrap = frameEl.closest ? frameEl.closest('.map-frame-wrap') : frameEl.parentElement;
    if (mapWrap) mapWrap.classList.toggle('is-empty', !resolvedMapSrc);
    if (geo.lat !== null && geo.lng !== null) {
      const encName = encodeURIComponent(current.name);
      const latS = geo.lat.toFixed(6);
      const lngS = geo.lng.toFixed(6);
      const appNameEnc = encodeURIComponent('https://jei840210-create.github.io/-millimeter-schedule/');
      const kakaoAppUrl = `kakaomap://route?ep=${latS},${lngS}&by=car`;
      const naverAppUrl = `nmap://navigation?dlat=${latS}&dlng=${lngS}&dname=${encName}&appname=${appNameEnc}`;
      const tmapAppUrl = `tmap://route?goalname=${encName}&goalx=${lngS}&goaly=${latS}`;
      const kakaoWebUrl = `https://map.kakao.com/link/to/${encName},${latS},${lngS}`;
      addrEl.innerHTML = `<b>${esc(shortName)}</b> · ${esc(geo.address || '대략 위치 표시')}`;
      linkEl.href = kakaoWebUrl;
      linkEl.textContent = '웹 지도';
      linkEl.style.display = '';
      if (kakaoLink) { kakaoLink.href = kakaoAppUrl; kakaoLink.style.display = ''; }
      if (naverLink) { naverLink.href = naverAppUrl; naverLink.style.display = ''; }
      if (tmapAppLink) { tmapAppLink.href = tmapAppUrl; tmapAppLink.style.display = ''; }
      if (naviRow) naviRow.style.display = 'none';
    } else if (geo.address) {
      const encAddr = encodeURIComponent(geo.address);
      const appNameEnc = encodeURIComponent('https://jei840210-create.github.io/-millimeter-schedule/');
      const kakaoAppUrl = `kakaomap://search?q=${encAddr}`;
      const naverAppUrl = `nmap://search?query=${encAddr}&appname=${appNameEnc}`;
      const tmapAppUrl = `tmap://search?name=${encAddr}`;
      const kakaoWebUrl = `https://map.kakao.com/link/search/${encAddr}`;
      addrEl.innerHTML = `<b>${esc(shortName)}</b> · ${esc(geo.address)}`;
      linkEl.href = kakaoWebUrl;
      linkEl.textContent = '웹 지도';
      linkEl.style.display = '';
      if (kakaoLink) { kakaoLink.href = kakaoAppUrl; kakaoLink.style.display = ''; }
      if (naverLink) { naverLink.href = naverAppUrl; naverLink.style.display = ''; }
      if (tmapAppLink) { tmapAppLink.href = tmapAppUrl; tmapAppLink.style.display = ''; }
      if (naviRow) naviRow.style.display = 'none';
    } else {
      addrEl.innerHTML = `<b>${esc(shortName)}</b> · 주소가 아직 없어요 (현장 수정에서 입력)`;
      linkEl.style.display = 'none';
      if (naviRow) naviRow.style.display = 'none';
    }

    if (naviRow) {
      addrEl.onclick = () => {
        if (!geo.address && geo.lat === null) return;
        const isOpen = naviRow.style.display !== 'none';
        naviRow.style.display = isOpen ? 'none' : 'flex';
        if (isOpen && tmapInput) tmapInput.style.display = 'none';
      };
      if (carBtnEl) carBtnEl.onclick = () => { addrEl.click(); };
      if (tmapBtn && tmapInput) {
        tmapInput.value = geo.address || current.name;
        tmapBtn.onclick = () => {
          tmapInput.style.display = 'block';
          tmapInput.focus();
          tmapInput.select();
          showToast('주소를 길게 눌러 복사한 뒤 티맵에 붙여 넣으세요.');
        };
      }
    }

    if (specInput && specSaveBtn) {
      const savedSpec = localStorage.getItem('specialnote:' + current.id) || '';
      if (specInput.dataset.siteId !== current.id) {
        specInput.value = savedSpec;
        specInput.dataset.siteId = current.id;
      }
      specSaveBtn.onclick = () => {
        localStorage.setItem('specialnote:' + current.id, specInput.value.trim());
        showToast(`${shortName} 특이사항을 저장했어요.`);
      };
      specInput.onblur = () => {
        if (specInput.dataset.siteId === current.id) {
          localStorage.setItem('specialnote:' + current.id, specInput.value.trim());
        }
      };
    }
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderSitesList(sites) {
    const q = searchQuery.trim().toLowerCase();
    const filtered = sites.filter(s => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'pre') {
          if (s.status !== 'pre' && s.status !== 'plan') return false;
        } else if (s.status !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      const hay = [
        s.name, s.brand, s.year, s.manager, s.note,
        ...s.steps.map(st => st.trade + ' ' + st.worker)
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0;';

    // Search + Filter pills
    const ctrl = document.createElement('div');
    ctrl.className = 'controls';
    ctrl.innerHTML = `
      <div class="search-wrap">
        <svg class="glyph" aria-hidden="true"><use href="#glyph-search"></use></svg>
        <input class="search-input" id="searchBox" type="search" value="${esc(searchQuery)}" placeholder="공사명, 연도(2025), 업체, 작업자 검색">
      </div>
      <div class="chips" role="tablist" aria-label="현장 상태">
        <button class="chip ${statusFilter==='all'?'active':''}" data-f="all" type="button">전체 ${sites.length}</button>
        <button class="chip pre ${statusFilter==='pre'?'active':''}" data-f="pre" type="button">계약 전 ${sites.filter(s=>s.status==='pre'||s.status==='plan').length}</button>
        <button class="chip ${statusFilter==='contracted'?'active':''}" data-f="contracted" type="button">계약 완료 ${sites.filter(s=>s.status==='contracted').length}</button>
        <button class="chip ${statusFilter==='active'?'active':''}" data-f="active" type="button">진행 중 ${sites.filter(s=>s.status==='active').length}</button>
        <button class="chip ${statusFilter==='past'?'active':''}" data-f="past" type="button">완료 ${sites.filter(s=>s.status==='past').length}</button>
      </div>
    `;
    wrap.appendChild(ctrl);

    // 전체 현장 목록: 매출 하단 목록과 같은 10곳씩 페이지 이동 + 좌우 드래그(이 목록만)
    const totalPages = sitePageCount(filtered.length);
    if (sitesPage > totalPages) sitesPage = totalPages;
    if (sitesPage < 1) sitesPage = 1;

    const grid = document.createElement('div');
    grid.className = 'site-grid site-paged-list';
    grid.id = 'sitesList';
    grid.setAttribute('aria-live', 'polite');

    const pagerEl = document.createElement('div');
    pagerEl.className = 'ledger-pager site-pager';
    pagerEl.id = 'sitesPager';
    pagerEl.setAttribute('role', 'navigation');
    pagerEl.setAttribute('aria-label', '전체 현장 페이지');

    function buildSiteItem(s) {
      const doneCount = s.steps.filter(st => st.status === 'done').length;
      const pct = s.steps.length ? doneCount / s.steps.length : 0;
      const waitCount = s.steps.filter(st => st.status === 'wait').length;
      const btn = document.createElement('button');
      btn.className = 'site-item tap';
      btn.type = 'button';
      btn.innerHTML = `
        <div class="site-head">
          <div>
            <p class="site-name">${esc(s.name)}</p>
            <p class="site-sub">${s.year}년 · ${esc(s.brand)} · ${esc(s.manager)}</p>
          </div>
          <span class="badge ${s.status}">${SITE_STATUS_LABEL[s.status]}</span>
        </div>
        <div class="progress-row">
          <div class="track"><div class="bar" style="transform:scaleX(${pct})"></div></div>
          <span style="font-size:13px;font-weight:700;white-space:nowrap;">${doneCount}/${s.steps.length}</span>
        </div>
        <div class="site-meta">
          <span>${esc(s.period)}</span>
          <span>${waitCount > 0 ? `확인 대기 ${waitCount}건` : esc(s.paidStage)}</span>
        </div>
      `;
      btn.addEventListener('click', () => {
        selectedSiteId = s.id;
        render();
      });
      return btn;
    }
    function goSitesPage(p) {
      const n = Math.max(1, Math.min(totalPages, p));
      if (n === sitesPage) return;
      sitesPage = n;
      paintSitesPage();
    }
    function paintSitesPage() {
      const cur = Math.max(1, Math.min(totalPages, sitesPage));
      sitesPage = cur;
      grid.innerHTML = '';
      if (filtered.length === 0) {
        grid.innerHTML = '<div class="card empty">검색 조건에 맞는 현장이 없어요.</div>';
      } else {
        filtered.slice((cur - 1) * SITES_PAGE_SIZE, cur * SITES_PAGE_SIZE).forEach(s => grid.appendChild(buildSiteItem(s)));
      }
      pagerEl.innerHTML = '';
      pagerEl.style.display = filtered.length ? '' : 'none';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'ledger-pager-btn ledger-pager-arrow';
      prev.setAttribute('aria-label', '이전 페이지');
      prev.textContent = '<';
      prev.disabled = cur <= 1;
      prev.addEventListener('click', () => goSitesPage(cur - 1));
      pagerEl.appendChild(prev);
      ledgerPageWindow(cur, totalPages, 5).forEach(p => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ledger-pager-btn' + (p === cur ? ' active' : '');
        b.setAttribute('aria-label', `${p}페이지`);
        if (p === cur) b.setAttribute('aria-current', 'page');
        b.textContent = String(p);
        b.addEventListener('click', () => goSitesPage(p));
        pagerEl.appendChild(b);
      });
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'ledger-pager-btn ledger-pager-arrow';
      next.setAttribute('aria-label', '다음 페이지');
      next.textContent = '>';
      next.disabled = cur >= totalPages;
      next.addEventListener('click', () => goSitesPage(cur + 1));
      pagerEl.appendChild(next);
    }
    paintSitesPage();

    // 좌우 드래그(터치·마우스): 가로로 민 경우에만 페이지를 넘기고 세로 스크롤은 그대로 둔다.
    let sTouchX = null, sTouchY = null;
    grid.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      sTouchX = e.touches[0].clientX;
      sTouchY = e.touches[0].clientY;
    }, { passive: true });
    grid.addEventListener('touchmove', (e) => {
      if (sTouchX === null || !e.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - sTouchX;
      const dy = e.touches[0].clientY - sTouchY;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        if (e.cancelable) e.preventDefault();
        grid.classList.add('is-dragging');
      }
    }, { passive: false });
    const endSitesTouch = (e) => {
      if (sTouchX === null) return;
      const t = (e.changedTouches && e.changedTouches[0]) || null;
      grid.classList.remove('is-dragging');
      if (t) {
        const dx = t.clientX - sTouchX;
        const dy = t.clientY - sTouchY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) goSitesPage(sitesPage + 1); else goSitesPage(sitesPage - 1);
        }
      }
      sTouchX = null; sTouchY = null;
    };
    grid.addEventListener('touchend', endSitesTouch);
    grid.addEventListener('touchcancel', endSitesTouch);
    grid.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      sitesDragMoved = false;
      sitesMouseDrag = {
        listEl: grid,
        x: e.clientX, y: e.clientY,
        prev: () => goSitesPage(sitesPage - 1),
        next: () => goSitesPage(sitesPage + 1),
      };
    });
    grid.addEventListener('click', (e) => {
      if (sitesDragMoved) {
        e.preventDefault();
        e.stopPropagation();
        sitesDragMoved = false;
      }
    }, true);

    wrap.appendChild(grid);
    wrap.appendChild(pagerEl);
    appEl.appendChild(wrap);

    const sb = document.getElementById('searchBox');
    sb.addEventListener('input', e => {
      searchQuery = e.target.value;
      sitesPage = 1;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('searchBox');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    ctrl.querySelectorAll('.chip').forEach(ch => {
      ch.addEventListener('click', () => {
        statusFilter = ch.dataset.f;
        sitesPage = 1;
        render();
      });
    });
  }

  function renderSiteDetail(sites) {
    const site = sites.find(s => s.id === selectedSiteId);
    if (!site) { selectedSiteId = null; return renderSitesList(sites); }

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0;';

    const back = document.createElement('button');
    back.className = 'back-btn tap';
    back.type = 'button';
    back.innerHTML = `<svg class="glyph" aria-hidden="true"><use href="#glyph-arrow-left"></use></svg>전체 현장`;
    back.addEventListener('click', () => { selectedSiteId = null; inlineEditSiteId = null; render(); });
    wrap.appendChild(back);

    const geoInfo = getSiteGeo(site);
    const infoCard = document.createElement('div');
    infoCard.className = 'card';
    infoCard.innerHTML = `
      <div class="site-head">
        <div>
          <h2 class="card-title" style="font-size:20px;">${esc(site.name)}${site.shortName ? ` <span style="font-size:13px;font-weight:600;color:var(--quiet);">(${esc(site.shortName)})</span>` : ''}</h2>
          <p class="site-sub">${site.year}년 · ${esc(site.company || site.brand)}${site.customerName ? ` · ${esc(site.customerName)}` : ''}${site.customerPhone ? ` (${esc(site.customerPhone)})` : ''} · ${esc(site.manager)} · ${esc(site.period)}</p>
          ${geoInfo.address ? `<p class="site-sub" style="margin-top:4px;">주소: ${esc(geoInfo.address)}</p>` : ''}
        </div>
        <span class="badge ${site.status}">${SITE_STATUS_LABEL[site.status]}</span>
      </div>
      <div class="money-grid">
        <div class="stat-tile"><div class="k">총 계약금액</div><div class="v">${fmtNumInput(site.totalAmount || 0)}원</div></div>
        <div class="stat-tile"><div class="k">계약금 (${site.totalAmount > 0 ? Math.round(((site.deposit || 0) / site.totalAmount) * 100) : 50}%)</div><div class="v">${fmtNumInput(site.deposit || 0)}원</div></div>
        <div class="stat-tile"><div class="k">중도금 (${site.totalAmount > 0 ? Math.round(((site.midPay || 0) / site.totalAmount) * 100) : 40}%)</div><div class="v">${fmtNumInput(site.midPay || 0)}원</div></div>
        <div class="stat-tile"><div class="k">잔금 (${site.totalAmount > 0 ? Math.round(((site.balance || 0) / site.totalAmount) * 100) : 10}%)</div><div class="v">${fmtNumInput(site.balance || 0)}원</div></div>
      </div>
      <div class="btn-row two">
        <button class="btn ${site.status==='pre'||site.status==='plan'?'active-state':''}" data-ss="pre" type="button">계약 전</button>
        <button class="btn ${site.status==='contracted'?'active-state':''}" data-ss="contracted" type="button">계약 완료</button>
        <button class="btn ${site.status==='active'?'active-state':''}" data-ss="active" type="button">진행 중</button>
        <button class="btn ${site.status==='past'?'active-state':''}" data-ss="past" type="button">완료</button>
      </div>
      <button class="btn" id="openEditSiteBtn" type="button" style="width:100%;">
        <svg class="glyph" aria-hidden="true"><use href="#glyph-pencil"></use></svg>${inlineEditSiteId === site.id ? '수정 창 닫기' : '현장 정보 수정'}
      </button>
      ${(site.status === 'pre' || site.status === 'plan') ? `
        <button class="btn" id="cancelPreSiteBtn" type="button" style="width:100%;color:#B91C1C;border:1px solid #FCA5A5;background:#FEF2F2;">공사 취소</button>
        <div id="cancelConfirmBox" style="display:none;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:#FEF2F2;border:1px solid #FCA5A5;">
          <div style="font-size:13px;font-weight:700;color:#991B1B;">계약 전 공사를 취소할까요?</div>
          <div style="font-size:12px;color:#7F1D1D;">취소하면 공정표·지도·전체 현장·매출 목록에서 빠집니다.</div>
          <div class="btn-row two">
            <button class="btn" id="cancelKeepBtn" type="button">그대로 두기</button>
            <button class="btn" id="cancelConfirmBtn" type="button" style="background:#DC2626;color:#FFFFFF;">취소 확정</button>
          </div>
        </div>
      ` : ''}
      <div id="inlineEditWrap" style="display:${inlineEditSiteId === site.id ? 'flex' : 'none'};flex-direction:column;gap:10px;padding-top:10px;border-top:1px solid rgb(127 127 127 / .14);"></div>
    `;
    wrap.appendChild(infoCard);

    const cancelPreBtn = infoCard.querySelector('#cancelPreSiteBtn');
    const cancelBox = infoCard.querySelector('#cancelConfirmBox');
    if (cancelPreBtn && cancelBox) {
      cancelPreBtn.addEventListener('click', () => {
        cancelBox.style.display = cancelBox.style.display === 'none' ? 'flex' : 'none';
      });
      infoCard.querySelector('#cancelKeepBtn').addEventListener('click', () => {
        cancelBox.style.display = 'none';
      });
      infoCard.querySelector('#cancelConfirmBtn').addEventListener('click', () => {
        localStorage.setItem('canceled:' + site.id, '1');
        const nm = site.name;
        selectedSiteId = null;
        inlineEditSiteId = null;
        showToast(`'${nm}' 공사를 취소했어요.`);
        render();
      });
    }

    infoCard.querySelector('#openEditSiteBtn').addEventListener('click', () => {
      inlineEditSiteId = (inlineEditSiteId === site.id) ? null : site.id;
      render();
    });

    const siteEditModalEl = document.getElementById('siteEditModal');
    const siteEditModalBody = document.getElementById('siteEditModalBody');
    const closeSiteEditModalBtn = document.getElementById('closeSiteEditModalBtn');
    if (inlineEditSiteId === site.id && siteEditModalEl && siteEditModalBody) {
      const ie = siteEditModalBody;
      siteEditModalEl.classList.add('open');
      const parsedDates = parsePeriodToDates(site.period, site.year);
      ie.innerHTML = `
        <div class="field-2">
          <div class="field"><label for="ieName">현장명</label><input class="input-field" id="ieName" type="text" value="${esc(site.name || '')}"></div>
          <div class="field"><label for="ieShortName">막대 표시명 (약칭)</label><input class="input-field" id="ieShortName" type="text" value="${esc(site.shortName || '')}" placeholder="예: OO점"></div>
        </div>
        <div class="field-2">
          <div class="field"><label for="ieCompany">업체</label><input class="input-field" id="ieCompany" type="text" value="${esc(site.company || site.brand || '')}"></div>
          <div class="field"><label for="ieCustomer">고객명</label><input class="input-field" id="ieCustomer" type="text" value="${esc(site.customerName || '')}"></div>
        </div>
        <div class="field-2">
          <div class="field"><label for="ieCustomerPhone">고객번호</label><input class="input-field" id="ieCustomerPhone" type="tel" value="${esc(site.customerPhone || '')}" placeholder="010-1234-5678"></div>
          <div class="field"><label for="ieManager">담당자</label><input class="input-field" id="ieManager" type="text" lang="ko" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(site.manager || '')}"></div>
        </div>
        <div class="field"><label for="ieYear">연도</label><input class="input-field" id="ieYear" type="number" min="2020" max="2035" value="${esc(site.year || 2026)}"></div>
        <div class="field-2">
          <div class="field"><label for="ieStart">시작일</label><input class="input-field" id="ieStart" type="date" value="${esc(parsedDates.start)}"></div>
          <div class="field"><label for="ieEnd">종료일</label><input class="input-field" id="ieEnd" type="date" value="${esc(parsedDates.end)}"></div>
        </div>
        <p class="note-box" id="iePeriodPreview" style="margin-top:-4px;">표시 기간: ${esc(formatPeriodFromDates(parsedDates.start, parsedDates.end))}</p>
        <div class="field"><label for="ieAddress">현장 주소 (지도 표시용)</label><input class="input-field" id="ieAddress" type="text" value="${esc(geoInfo.address || '')}" placeholder="예: 경기 고양시 일산동구 마두동"></div>
        <div class="field-2">
          <div class="field"><label for="ieTotal">총 계약금액 (원)</label><input class="input-field" id="ieTotal" type="text" inputmode="numeric" value="${esc(fmtNumInput(site.totalAmount || 0))}"></div>
          <div class="field"><label for="ieDeposit" id="ieDepositLabel">계약금 (${site.totalAmount > 0 ? Math.round(((site.deposit || 0) / site.totalAmount) * 100) : 50}%, 원)</label><input class="input-field" id="ieDeposit" type="text" inputmode="numeric" value="${esc(fmtNumInput(site.deposit || 0))}"></div>
        </div>
        <div class="field-2">
          <div class="field"><label for="ieMidPay" id="ieMidPayLabel">중도금 (${site.totalAmount > 0 ? Math.round(((site.midPay || 0) / site.totalAmount) * 100) : 40}%, 원)</label><input class="input-field" id="ieMidPay" type="text" inputmode="numeric" value="${esc(fmtNumInput(site.midPay || 0))}"></div>
          <div class="field"><label for="ieBalance" id="ieBalanceLabel">잔금 (${site.totalAmount > 0 ? Math.round(((site.balance || 0) / site.totalAmount) * 100) : 10}%, 원)</label><input class="input-field" id="ieBalance" type="text" inputmode="numeric" value="${esc(fmtNumInput(site.balance || 0))}"></div>
        </div>
        <div class="field"><label for="iePaidStage">수금 상태</label><input class="input-field" id="iePaidStage" type="text" value="${esc(site.paidStage || '')}"></div>
        <div class="field"><label for="ieNote">메모</label><textarea class="input-field" id="ieNote" rows="2">${esc(site.note || '')}</textarea></div>
        <div class="btn-row two">
          <button class="btn" id="ieCancelBtn" type="button">취소</button>
          <button class="btn primary" id="ieSaveBtn" type="button">완료</button>
        </div>
      `;
      ['ieStart', 'ieEnd'].forEach(id => {
        ie.querySelector('#' + id).addEventListener('change', () => updatePeriodPreview('ieStart', 'ieEnd', 'iePeriodPreview'));
      });
      function formatKrPhone(raw) {
        const d = String(raw || '').replace(/\D/g, '').slice(0, 11);
        if (d.startsWith('02')) {
          if (d.length <= 2) return d;
          if (d.length <= 5) return `${d.slice(0,2)}-${d.slice(2)}`;
          if (d.length <= 9) return `${d.slice(0,2)}-${d.slice(2,5)}-${d.slice(5)}`;
          return `${d.slice(0,2)}-${d.slice(2,6)}-${d.slice(6)}`;
        }
        if (d.length <= 3) return d;
        if (d.length <= 7) return `${d.slice(0,3)}-${d.slice(3)}`;
        return `${d.slice(0,3)}-${d.slice(3,7)}-${d.slice(7)}`;
      }
      const iePhoneEl = ie.querySelector('#ieCustomerPhone');
      if (iePhoneEl) {
        iePhoneEl.addEventListener('input', () => {
          const f = formatKrPhone(iePhoneEl.value);
          if (iePhoneEl.value !== f) iePhoneEl.value = f;
        });
      }
      function updatePayPctLabels(depLbl, midLbl, balLbl, total, dep, mid, bal) {
        if (!depLbl || !midLbl || !balLbl) return;
        if (total > 0) {
          depLbl.textContent = `계약금 (${Math.round((dep / total) * 100)}%, 원)`;
          midLbl.textContent = `중도금 (${Math.round((mid / total) * 100)}%, 원)`;
          balLbl.textContent = `잔금 (${Math.round((bal / total) * 100)}%, 원)`;
        } else {
          depLbl.textContent = '계약금 (50%, 원)';
          midLbl.textContent = '중도금 (40%, 원)';
          balLbl.textContent = '잔금 (10%, 원)';
        }
      }
      function bindPaymentSplit(totalEl, depEl, midEl, balEl, depLbl, midLbl, balLbl) {
        if (!totalEl || !depEl || !midEl || !balEl) return;
        const setFmt = (el, n) => { el.value = n > 0 ? fmtNumInput(String(Math.round(n))) : (n === 0 ? '0' : ''); };
        totalEl.addEventListener('input', () => {
          const total = parseNumInput(totalEl.value);
          totalEl.value = total > 0 ? fmtNumInput(String(total)) : '';
          const dep = Math.round(total * 0.5);
          const mid = Math.round(total * 0.4);
          const bal = Math.max(0, total - dep - mid);
          setFmt(depEl, dep);
          setFmt(midEl, mid);
          setFmt(balEl, bal);
          updatePayPctLabels(depLbl, midLbl, balLbl, total, dep, mid, bal);
        });
        [depEl, midEl].forEach(el => {
          el.addEventListener('input', () => {
            el.value = fmtNumInput(el.value);
            const total = parseNumInput(totalEl.value);
            const dep = parseNumInput(depEl.value);
            const mid = parseNumInput(midEl.value);
            const bal = Math.max(0, total - dep - mid);
            setFmt(balEl, bal);
            updatePayPctLabels(depLbl, midLbl, balLbl, total, dep, mid, bal);
          });
        });
        balEl.addEventListener('input', () => {
          balEl.value = fmtNumInput(balEl.value);
          const total = parseNumInput(totalEl.value);
          const dep = parseNumInput(depEl.value);
          const bal = parseNumInput(balEl.value);
          const mid = Math.max(0, total - dep - bal);
          setFmt(midEl, mid);
          updatePayPctLabels(depLbl, midLbl, balLbl, total, dep, mid, bal);
        });
      }
      bindPaymentSplit(
        ie.querySelector('#ieTotal'),
        ie.querySelector('#ieDeposit'),
        ie.querySelector('#ieMidPay'),
        ie.querySelector('#ieBalance'),
        ie.querySelector('#ieDepositLabel'),
        ie.querySelector('#ieMidPayLabel'),
        ie.querySelector('#ieBalanceLabel')
      );
      const getIeSnap = () => Array.from(ie.querySelectorAll('input, textarea, select')).map(el => el.value).join('\u0001');
      const ieInitialSnap = getIeSnap();
      const closeSiteModalSafe = () => {
        if (getIeSnap() !== ieInitialSnap) {
          const dm = document.getElementById('discardConfirmModal');
          if (dm) {
            dm.classList.add('open');
            const keepBtn = document.getElementById('discardKeepEditingBtn');
            const dropBtn = document.getElementById('discardCloseBtn');
            if (keepBtn) keepBtn.onclick = () => dm.classList.remove('open');
            if (dropBtn) dropBtn.onclick = () => {
              dm.classList.remove('open');
              siteEditModalEl.classList.remove('open');
              inlineEditSiteId = null;
              render();
            };
            return;
          }
        }
        siteEditModalEl.classList.remove('open');
        inlineEditSiteId = null;
        render();
      };
      if (closeSiteEditModalBtn) closeSiteEditModalBtn.onclick = closeSiteModalSafe;
      siteEditModalEl.onclick = e => { if (e.target === siteEditModalEl) closeSiteModalSafe(); };
      ie.querySelector('#ieCancelBtn').addEventListener('click', closeSiteModalSafe);
      ie.querySelector('#ieSaveBtn').addEventListener('click', () => {
        const name = ie.querySelector('#ieName').value.trim();
        if (!name) { showToast('현장명을 입력해 주세요.'); return; }
        const oldPeriodObj = parsePeriodToDates(site.period, site.year);
        const oldStart = oldPeriodObj.start;
        const oldEnd = oldPeriodObj.end;
        const newStart = ie.querySelector('#ieStart').value;
        const newEnd = ie.querySelector('#ieEnd').value;
        const prevRaw = localStorage.getItem('sitemeta:' + site.id);
        const prevMeta = prevRaw ? JSON.parse(prevRaw) : {};
        const nextYear = newStart ? Number(newStart.slice(0, 4)) : (Number(ie.querySelector('#ieYear').value) || 2026);
        const ieCompanyVal = ie.querySelector('#ieCompany').value.trim();
        const patch = {
          ...prevMeta,
          name,
          shortName: ie.querySelector('#ieShortName').value.trim(),
          company: ieCompanyVal,
          brand: ieCompanyVal || site.brand || '기타',
          customerName: ie.querySelector('#ieCustomer').value.trim(),
          customerPhone: ie.querySelector('#ieCustomerPhone').value.trim(),
          year: nextYear,
          manager: ie.querySelector('#ieManager').value.trim() || '정인용 실장',
          period: formatPeriodFromDates(newStart, newEnd),
          address: ie.querySelector('#ieAddress').value.trim(),
          totalAmount: parseNumInput(ie.querySelector('#ieTotal').value),
          deposit: parseNumInput(ie.querySelector('#ieDeposit').value),
          midPay: parseNumInput(ie.querySelector('#ieMidPay').value),
          balance: parseNumInput(ie.querySelector('#ieBalance').value),
          paidStage: ie.querySelector('#iePaidStage').value.trim() || '확인 중'
        };
        const note = ie.querySelector('#ieNote').value.trim();
        localStorage.setItem('sitemeta:' + site.id, JSON.stringify(patch));
        localStorage.setItem('note:' + site.id, note);
        // Also keep custom site object in sync so every tab reads fresh fields immediately
        try {
          const customKey = 'site:' + site.id;
          const customRaw = localStorage.getItem(customKey);
          if (customRaw) {
            const customObj = JSON.parse(customRaw);
            localStorage.setItem(customKey, JSON.stringify({ ...customObj, ...patch, note }));
          }
        } catch {}
        ganttYear = nextYear;
        sessionStorage.setItem('mm_gantt_year', String(ganttYear));

        let shifted = false;
        if (oldStart && newStart && oldStart !== newStart) {
          const oldD = new Date(oldStart + 'T00:00:00');
          const newD = new Date(newStart + 'T00:00:00');
          const deltaDays = Math.round((newD - oldD) / 86400000);
          if (!isNaN(deltaDays) && deltaDays !== 0) {
            const shiftStr = (str, baseYear) => {
              const ds = expandDates(str, baseYear);
              if (!ds || !ds.length) return str;
              const sd = new Date(ds[0] + 'T00:00:00');
              const ed = new Date(ds[ds.length - 1] + 'T00:00:00');
              sd.setDate(sd.getDate() + deltaDays);
              ed.setDate(ed.getDate() + deltaDays);
              const fmt = d => `${d.getMonth() + 1}/${d.getDate()}`;
              return ds.length === 1 ? fmt(sd) : `${fmt(sd)}~${fmt(ed)}`;
            };
            site.steps.forEach(st => {
              if (!st.cid && st.origIdx !== undefined && st.date && st.date !== '미정') {
                const k = `step:${site.id}:${st.origIdx}`;
                let cur = {};
                try { const r = localStorage.getItem(k); if (r) cur = JSON.parse(r); } catch {}
                const nextDate = shiftStr(st.date, site.year);
                localStorage.setItem(k, JSON.stringify({ ...cur, date: nextDate }));
              }
            });
            try {
              const cRaw = localStorage.getItem('customsteps:' + site.id);
              if (cRaw) {
                const list = JSON.parse(cRaw);
                const updated = list.map(cs => ({
                  ...cs,
                  date: (cs.date && cs.date !== '미정') ? shiftStr(cs.date, site.year) : cs.date
                }));
                localStorage.setItem('customsteps:' + site.id, JSON.stringify(updated));
              }
            } catch {}
            shifted = true;
          }
        }
        if (newEnd && newEnd !== oldEnd) {
          const endDt = new Date(newEnd + 'T00:00:00');
          if (!isNaN(endDt.getTime())) {
            const endFmt = `${endDt.getMonth() + 1}/${endDt.getDate()}`;
            let foundEndStep = false;
            site.steps.forEach(st => {
              if (st.trade === '마감' && !st.cid && st.origIdx !== undefined) {
                const k = `step:${site.id}:${st.origIdx}`;
                let cur = {};
                try { const r = localStorage.getItem(k); if (r) cur = JSON.parse(r); } catch {}
                localStorage.setItem(k, JSON.stringify({ ...cur, date: endFmt, days: 1 }));
                foundEndStep = true;
              }
            });
            try {
              const cRaw = localStorage.getItem('customsteps:' + site.id);
              if (cRaw) {
                const list = JSON.parse(cRaw);
                const updated = list.map(cs => cs.trade === '마감' ? { ...cs, date: endFmt, days: 1 } : cs);
                localStorage.setItem('customsteps:' + site.id, JSON.stringify(updated));
                if (list.some(cs => cs.trade === '마감')) foundEndStep = true;
              }
            } catch {}
            try {
              const customKey = 'site:' + site.id;
              const customRaw = localStorage.getItem(customKey);
              if (customRaw) {
                const customObj = JSON.parse(customRaw);
                if (Array.isArray(customObj.steps)) {
                  let touched = false;
                  customObj.steps = customObj.steps.map(cs => {
                    if (cs.trade === '마감') { touched = true; return { ...cs, date: endFmt, days: 1 }; }
                    return cs;
                  });
                  if (!touched && !foundEndStep && customObj.steps.length) {
                    customObj.steps[customObj.steps.length - 1] = {
                      ...customObj.steps[customObj.steps.length - 1],
                      date: endFmt,
                      days: 1
                    };
                  }
                  localStorage.setItem(customKey, JSON.stringify(customObj));
                }
              }
            } catch {}
            shifted = true;
          }
        }
        if (siteEditModalEl) siteEditModalEl.classList.remove('open');
        inlineEditSiteId = null;
        showToast(shifted ? `'${name}' 정보와 공정표 날짜를 함께 옮겼어요.` : `'${name}' 현장 정보를 저장했어요.`);
        render();
      });
    }

    infoCard.querySelectorAll('[data-ss]').forEach(b => {
      b.addEventListener('click', () => {
        const nextSt = b.dataset.ss;
        const prevRaw = localStorage.getItem('sitemeta:' + site.id);
        const prevMeta = prevRaw ? JSON.parse(prevRaw) : {};
        localStorage.setItem('sitemeta:' + site.id, JSON.stringify({ ...prevMeta, status: nextSt }));
        showToast(`현장 상태를 '${SITE_STATUS_LABEL[nextSt]}'으로 바꿨어요.`);
        render();
      });
    });

    // 2026-12-30: 전체 현장 → 공사현장 상세에서는 아래 '공정 순서표'를 표시하지 않는다.
    // (공정 데이터·공정표는 그대로 두고 이 화면의 순서표 카드만 뺀다)
    const noteCard = document.createElement('div');
    noteCard.className = 'card';
    noteCard.innerHTML = `
      <h2 class="card-title">전달사항 · 하자보수 메모</h2>
      <textarea class="textarea-field" id="siteNote" placeholder="현장 주의사항이나 하자보수 이력을 남겨 두세요">${esc(site.note || '')}</textarea>
      <button class="btn primary" id="saveNoteBtn" type="button">메모 저장</button>
    `;
    wrap.appendChild(noteCard);

    noteCard.querySelector('#saveNoteBtn').addEventListener('click', () => {
      localStorage.setItem('note:' + site.id, noteCard.querySelector('#siteNote').value);
      showToast('현장 메모를 저장했어요.');
    });

    appEl.appendChild(wrap);
  }

  function renderWorkerView(sites) {
    const workers = getWorkers(sites);
    if (!workers.includes(selectedWorker) && workers.length) selectedWorker = workers[0];

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0;';

    const jobs = [];
    sites.forEach(s => {
      s.steps.forEach((st, idx) => {
        if (st.worker === selectedWorker) {
          jobs.push({ site: s, step: st, idx });
        }
      });
    });

    const currentJobs = jobs.filter(j => j.site.status !== 'past');
    const pastJobs = jobs.filter(j => j.site.status === 'past');
    const totalEarned = jobs.reduce((a, j) => a + (Number(j.step.days)||0)*(Number(j.step.rate)||0), 0);
    const doneEarned = jobs.filter(j => j.step.status === 'done').reduce((a, j) => a + (Number(j.step.days)||0)*(Number(j.step.rate)||0), 0);

    const topCard = document.createElement('div');
    topCard.className = 'card';
    topCard.innerHTML = `
      <h2 class="card-title">작업자 화면 미리보기</h2>
      <p class="note-box">실제 배포할 때는 앱 설치 없이 카톡·문자 링크로 열어서, 자기 일정만 보고 [확인] · [준비 완료]를 누르게 합니다.</p>
      <div class="field">
        <label for="workerPick">작업자 선택</label>
        <div class="select-wrap">
          <select class="select-field" id="workerPick">
            ${workers.map(w => `<option value="${esc(w)}" ${w===selectedWorker?'selected':''}>${esc(w)}</option>`).join('')}
          </select>
          <svg class="glyph" aria-hidden="true"><use href="#glyph-chevron-down"></use></svg>
        </div>
      </div>
      <div class="money-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));">
        <div class="stat-tile"><div class="k">예정·진행 포함 총액</div><div class="v">${won(totalEarned)}</div></div>
        <div class="stat-tile"><div class="k">작업 완료 확정액</div><div class="v">${won(doneEarned)}</div></div>
      </div>
    `;
    wrap.appendChild(topCard);

    topCard.querySelector('#workerPick').addEventListener('change', e => {
      selectedWorker = e.target.value;
      sessionStorage.setItem(UI_WORKER_KEY, selectedWorker);
      render();
    });

    const curCard = document.createElement('div');
    curCard.className = 'card';
    curCard.innerHTML = `<h2 class="card-title">진행·예정 일정 <span style="font-size:13px;color:var(--quiet);font-weight:600;">${currentJobs.length}건</span></h2>`;
    if (currentJobs.length === 0) {
      curCard.innerHTML += '<p class="note-box">배정된 새 일정이 없어요.</p>';
    } else {
      currentJobs.forEach(j => {
        const amt = (Number(j.step.days)||0)*(Number(j.step.rate)||0);
        const box = document.createElement('div');
        box.className = 'worker-job';
        box.innerHTML = `
          <div class="site-head">
            <div>
              <p class="site-name" style="font-size:16px;">${esc(j.site.name)} · ${esc(j.step.trade)}</p>
              <p class="site-sub">${esc(j.step.date)} · ${j.step.days}일 · ${won(amt)}</p>
            </div>
            <span class="badge ${j.step.status}">${STATUS_LABEL[j.step.status]}</span>
          </div>
          ${j.step.memo ? `<p class="note-box">${esc(j.step.memo)}</p>` : ''}
          <div class="btn-row">
            <button class="btn ${j.step.status==='confirm'?'active-state':''}" data-act="confirm" type="button">확인</button>
            <button class="btn ${j.step.status==='ready'?'active-state':''}" data-act="ready" type="button">준비 완료</button>
            <button class="btn ${j.step.status==='done'?'active-state':''}" data-act="done" type="button">작업 완료</button>
          </div>
        `;
        box.querySelectorAll('[data-act]').forEach(btn => {
          btn.addEventListener('click', () => {
            const next = btn.dataset.act;
            const prevRaw = localStorage.getItem(`step:${j.site.id}:${j.idx}`);
            const prev = prevRaw ? JSON.parse(prevRaw) : {};
            localStorage.setItem(`step:${j.site.id}:${j.idx}`, JSON.stringify({ ...prev, status: next, updatedAt: Date.now() }));
            mirrorStatusToWorkerJob(j.step._workerJobId, next);
            showToast(`${j.site.name} ${j.step.trade} → '${STATUS_LABEL[next]}' 반영됐어요.`);
            render();
          });
        });
        curCard.appendChild(box);
      });
    }
    wrap.appendChild(curCard);

    const pastCard = document.createElement('div');
    pastCard.className = 'card';
    pastCard.innerHTML = `<h2 class="card-title">이전 작업·일당 내역 <span style="font-size:13px;color:var(--quiet);font-weight:600;">${pastJobs.length}건</span></h2>`;
    if (pastJobs.length === 0) {
      pastCard.innerHTML += '<p class="note-box">이전 작업 기록이 없어요.</p>';
    } else {
      pastJobs.forEach(j => {
        const amt = (Number(j.step.days)||0)*(Number(j.step.rate)||0);
        const line = document.createElement('div');
        line.className = 'row-line';
        line.innerHTML = `
          <div>
            <div class="name">${esc(j.site.name)} (${esc(j.step.trade)})</div>
            <div class="sub">${j.site.year}년 · ${esc(j.step.date)} · ${j.step.days}일</div>
          </div>
          <div class="amt">${won(amt)}</div>
        `;
        pastCard.appendChild(line);
      });
    }
    wrap.appendChild(pastCard);
    appEl.appendChild(wrap);
  }

  function getSiteStartYear(site) {
    const p = String(site.period || '');
    const m = p.match(/(20\d{2})/);
    if (m) return Number(m[1]);
    return Number(site.year) || 2026;
  }

  function renderLedger(allSites) {
    // 매출은 계약된 현장만 센다. '계약 전' 현장은 합계·건수·목록에서 모두 뺀다.
    const isPre = s => s.status === 'pre' || s.status === 'plan';
    const sites = allSites.filter(s => !isPre(s));
    const preCount = allSites.filter(s => isPre(s) && (ledgerYear === 'all' || String(getSiteStartYear(s)) === ledgerYear)).length;
    const withYear = sites.map(s => ({ site: s, sy: getSiteStartYear(s) }));
    const _lNow = new Date();
    const _lCurY = _lNow.getFullYear();
    const _lSet = new Set(withYear.map(x => String(x.sy)));
    _lSet.add(String(_lCurY));
    if (_lNow.getMonth() === 11) _lSet.add(String(_lCurY + 1));
    const yearSet = [..._lSet].sort((a,b) => b.localeCompare(a));
    const years = ['all', ...yearSet];
    const filtered = ledgerYear === 'all'
      ? withYear
      : withYear.filter(x => String(x.sy) === ledgerYear);

    const sumContract = filtered.reduce((a, x) => a + (Number(x.site.totalAmount) || 0), 0);

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0;';

    const chips = document.createElement('div');
    chips.className = 'chips';
    chips.innerHTML = years.map(y => `
      <button class="chip ${ledgerYear===y?'active':''}" data-y="${y}" type="button">${y==='all'?'전체 연도':y+'년'}</button>
    `).join('');
    wrap.appendChild(chips);
    chips.querySelectorAll('.chip').forEach(ch => {
      ch.addEventListener('click', () => { ledgerYear = ch.dataset.y; ledgerPage = 1; render(); });
    });

    const sumCard = document.createElement('div');
    sumCard.className = 'card';
    sumCard.innerHTML = `
      <h2 class="card-title">${ledgerYear==='all'?'전체 연도 매출 요약':ledgerYear+'년 매출 요약'}</h2>
      <div class="money-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));">
        <div class="stat-tile"><div class="k">매출 합계 (부가세 포함)</div><div class="v">${won(sumContract)}</div></div>
        <div class="stat-tile"><div class="k">공사 건수</div><div class="v">${filtered.length}건</div></div>
      </div>
      <p class="note-box">공사 시작일 기준으로 해당 연도 매출에 잡힙니다.${preCount ? ` 계약 전 현장 ${preCount}곳은 넣지 않았어요.` : ''}</p>
    `;
    wrap.appendChild(sumCard);

    if (ledgerYear === 'all') {
      const yrCard = document.createElement('div');
      yrCard.className = 'card';
      yrCard.innerHTML = '<h2 class="card-title">연도별 매출 합계</h2>';
      yearSet.forEach(y => {
        const items = withYear.filter(x => String(x.sy) === y);
        const ySum = items.reduce((a, x) => a + (Number(x.site.totalAmount) || 0), 0);
        const row = document.createElement('div');
        row.className = 'row-line';
        row.style.cursor = 'pointer';
        row.innerHTML = `
          <div>
            <div class="name">${y}년</div>
            <div class="sub">${items.length}건</div>
          </div>
          <div class="amt">${won(ySum)}</div>
        `;
        row.addEventListener('click', () => { ledgerYear = y; ledgerPage = 1; render(); });
        yrCard.appendChild(row);
      });
      wrap.appendChild(yrCard);
    }

    // 매출 하단 '전체 현장별 매출': 10곳씩 페이지 이동 + 좌우 드래그(이 목록만)
    const siteCard = document.createElement('div');
    siteCard.className = 'card';
    const sortedLedger = filtered.slice().sort((a, b) => getSiteStartKey(a.site).localeCompare(getSiteStartKey(b.site)));
    const totalPages = ledgerPageCount(sortedLedger.length);
    if (ledgerPage > totalPages) ledgerPage = totalPages;
    if (ledgerPage < 1) ledgerPage = 1;
    siteCard.innerHTML = `
      <h2 class="card-title">${ledgerYear==='all'?'전체 현장별 매출':ledgerYear+'년 현장별 매출'}</h2>
      <div class="ledger-site-list" id="ledgerSiteList" aria-live="polite"></div>
      <div class="ledger-pager" id="ledgerPager" role="navigation" aria-label="현장별 매출 페이지"></div>
    `;
    const listEl = siteCard.querySelector('#ledgerSiteList');
    const pagerEl = siteCard.querySelector('#ledgerPager');
    function buildLedgerRow({ site: s, sy }) {
      // '계약 전'으로 등록한 현장은 계약한 뒤에도 입금 단계에 그 문구가 남아 있어, 지금 상태로 바꿔 보여 준다.
      const stage = s.paidStage === '계약 전' ? (SITE_STATUS_LABEL[s.status] || '확인 중') : (s.paidStage || '확인 중');
      const row = document.createElement('div');
      row.className = 'row-line';
      row.style.cursor = 'pointer';
      row.innerHTML = `
        <div>
          <div class="name">${esc(s.name)}</div>
          <div class="sub">${sy}년 · ${esc(s.period || '일정 미정')} · <span>${esc(stage)}</span></div>
        </div>
        <div class="amt">${won(s.totalAmount)}</div>
      `;
      row.addEventListener('click', () => { activeTab = 'sites'; selectedSiteId = s.id; render(); });
      return row;
    }
    function goLedgerPage(p) {
      const n = Math.max(1, Math.min(totalPages, p));
      if (n === ledgerPage) return;
      ledgerPage = n;
      paintLedgerPage();
    }
    function paintLedgerPage() {
      const cur = Math.max(1, Math.min(totalPages, ledgerPage));
      ledgerPage = cur;
      listEl.innerHTML = '';
      sortedLedger.slice((cur - 1) * LEDGER_PAGE_SIZE, cur * LEDGER_PAGE_SIZE).forEach(item => listEl.appendChild(buildLedgerRow(item)));
      pagerEl.innerHTML = '';
      pagerEl.style.display = sortedLedger.length ? '' : 'none';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'ledger-pager-btn ledger-pager-arrow';
      prev.setAttribute('aria-label', '이전 페이지');
      prev.textContent = '<';
      prev.disabled = cur <= 1;
      prev.addEventListener('click', () => goLedgerPage(cur - 1));
      pagerEl.appendChild(prev);
      ledgerPageWindow(cur, totalPages, 5).forEach(p => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ledger-pager-btn' + (p === cur ? ' active' : '');
        b.setAttribute('aria-label', `${p}페이지`);
        if (p === cur) b.setAttribute('aria-current', 'page');
        b.textContent = String(p);
        b.addEventListener('click', () => goLedgerPage(p));
        pagerEl.appendChild(b);
      });
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'ledger-pager-btn ledger-pager-arrow';
      next.setAttribute('aria-label', '다음 페이지');
      next.textContent = '>';
      next.disabled = cur >= totalPages;
      next.addEventListener('click', () => goLedgerPage(cur + 1));
      pagerEl.appendChild(next);
    }
    paintLedgerPage();

    // 좌우 드래그(터치·마우스): 가로로 민 경우에만 페이지를 넘기고 세로 스크롤은 그대로 둔다.
    let lTouchX = null, lTouchY = null;
    listEl.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      lTouchX = e.touches[0].clientX;
      lTouchY = e.touches[0].clientY;
    }, { passive: true });
    listEl.addEventListener('touchmove', (e) => {
      if (lTouchX === null || !e.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - lTouchX;
      const dy = e.touches[0].clientY - lTouchY;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        if (e.cancelable) e.preventDefault();
        listEl.classList.add('is-dragging');
      }
    }, { passive: false });
    const endLedgerTouch = (e) => {
      if (lTouchX === null) return;
      const t = (e.changedTouches && e.changedTouches[0]) || null;
      listEl.classList.remove('is-dragging');
      if (t) {
        const dx = t.clientX - lTouchX;
        const dy = t.clientY - lTouchY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) goLedgerPage(ledgerPage + 1); else goLedgerPage(ledgerPage - 1);
        }
      }
      lTouchX = null; lTouchY = null;
    };
    listEl.addEventListener('touchend', endLedgerTouch);
    listEl.addEventListener('touchcancel', endLedgerTouch);
    let lMouseDown = false, lMouseX = 0, lMouseY = 0, lMouseMoved = false;
    listEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      lMouseDown = true; lMouseMoved = false;
      lMouseX = e.clientX; lMouseY = e.clientY;
    });
    window.addEventListener('mousemove', (e) => {
      if (!lMouseDown) return;
      const dx = e.clientX - lMouseX;
      const dy = e.clientY - lMouseY;
      if (!lMouseMoved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        lMouseMoved = true;
        listEl.classList.add('is-dragging');
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!lMouseDown) return;
      lMouseDown = false;
      listEl.classList.remove('is-dragging');
      const dx = (e.clientX || 0) - lMouseX;
      const dy = (e.clientY || 0) - lMouseY;
      if (lMouseMoved && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) goLedgerPage(ledgerPage + 1); else goLedgerPage(ledgerPage - 1);
      }
      setTimeout(() => { lMouseMoved = false; }, 0);
    });
    listEl.addEventListener('click', (e) => {
      if (lMouseMoved) {
        e.preventDefault();
        e.stopPropagation();
        lMouseMoved = false;
      }
    }, true);
    wrap.appendChild(siteCard);

    appEl.appendChild(wrap);
  }

  // Parse "12/26", "12/28~12/29", "12/30~01/02", "01/04" into list of YYYY-MM-DD strings
  function expandDates(dateStr, baseYear) {
    if (!dateStr || dateStr === '미정') return [];
    const s = String(dateStr).trim();
    const parts = s.split('~').map(x => x.trim());
    const parseMD = (token, fallbackMonth) => {
      if (/^\d{1,2}\/\d{1,2}$/.test(token)) {
        const [m, d] = token.split('/').map(Number);
        return { m, d };
      }
      if (/^\d{1,2}$/.test(token) && fallbackMonth) {
        return { m: fallbackMonth, d: Number(token) };
      }
      return null;
    };
    const start = parseMD(parts[0], null);
    if (!start) return [];
    const end = parts[1] ? parseMD(parts[1], start.m) : start;
    if (!end) return [];
    const y1 = Number(baseYear) || 2026;
    const d1 = new Date(y1, start.m - 1, start.d);
    let y2 = y1;
    if (end.m < start.m) y2 = y1 + 1;
    const d2 = new Date(y2, end.m - 1, end.d);
    const out = [];
    const cur = new Date(d1);
    let guard = 0;
    while (cur <= d2 && guard < 45) {
      const yy = cur.getFullYear();
      const mm = String(cur.getMonth() + 1).padStart(2, '0');
      const dd = String(cur.getDate()).padStart(2, '0');
      out.push(`${yy}-${mm}-${dd}`);
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return out;
  }

  const GANTT_CELL_W = 46;
  // 공정표 윗줄(직원·결제일·설계팀·비고)은 하루에 3줄까지 보여 준다. 그보다 많으면 칸 아래에 ··· 표시만 하고, 칸을 누르면 모두 보인다.
  const MEMO_SLOTS = 3;
  const MEMO_MORE_H = 7;
  // 줄 이름 → 그 줄의 날짜 창을 여는 함수(공정표를 그릴 때마다 새로 채운다)
  let memoDayOpeners = {};
  let ganttYear = new Date().getFullYear();
  let ganttOlderYearsOpen = false;
  let mmGanttFirstOpen = true;
  let pendingGanttScroll = null;

  // 한국 공휴일 (2025~2027): 양력 공휴일 + 설날·부처님오신날·추석 연휴 + 대체공휴일·임시공휴일·선거일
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

  function expandStepDatesForSite(site, dateStr) {
    const baseYear = Number(site && site.year) || 2026;
    const raw = expandDates(dateStr, baseYear);
    if (!raw.length) return raw;
    const p = String((site && site.period) || '');
    const mCross = p.match(/(\d{4})\.(\d{1,2})\.\d{1,2}\s*~\s*(\d{4})\.(\d{1,2})\.\d{1,2}/);
    if (mCross && Number(mCross[3]) > Number(mCross[1])) {
      const startMonth = Number(mCross[2]);
      const stepMonth = Number(raw[0].slice(5, 7));
      if (stepMonth < startMonth) {
        return expandDates(dateStr, Number(mCross[3]));
      }
    }
    return raw;
  }

  // 공정표 연도 줄: 현재 연도·전년도(및 다음 해)까지만 기본 표시, 그 이전 과거 연도는 ⋯ 버튼 안으로 접는다
  // (매년 new Date() 기준으로 자동 동작 — 2026년에는 2027·2026·2025 표시, 2024 이하는 접힘)
  function ganttYearChipsHtml(availYears, curYear) {
    const visibleYears = availYears.filter(y => y >= curYear - 1);
    const olderYears = availYears.filter(y => y < curYear - 1);
    const olderOpen = ganttOlderYearsOpen || ganttYear < curYear - 1;
    const chipHtml = y => `<button class="chip ${y===ganttYear?'active':''}" data-gy="${y}" type="button">${y}년</button>`;
    const moreHtml = olderYears.length
      ? `<button class="gantt-year-more${olderOpen ? ' active' : ''}" data-gy-more type="button" aria-label="지난 연도 더 보기" aria-expanded="${olderOpen}" aria-pressed="${olderOpen}"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"></circle><circle cx="12" cy="12" r="1.9"></circle><circle cx="19" cy="12" r="1.9"></circle></svg></button>`
      : '';
    return visibleYears.map(chipHtml).join('') + moreHtml + (olderOpen ? olderYears.map(chipHtml).join('') : '');
  }

  function wireGanttYearChips(card, curYear, rerender) {
    card.querySelectorAll('[data-gy]').forEach(b => {
      b.addEventListener('click', () => {
        const y = Number(b.dataset.gy);
        ganttOlderYearsOpen = y < curYear - 1;
        ganttYear = y;
        sessionStorage.setItem('mm_gantt_year', String(ganttYear));
        pendingGanttScroll = null;
        rerender();
      });
    });
    const moreBtn = card.querySelector('[data-gy-more]');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        const olderOpen = ganttOlderYearsOpen || ganttYear < curYear - 1;
        ganttOlderYearsOpen = !olderOpen;
        rerender();
      });
    }
  }

  // ── 가입한 관리자·직원(owner·staff) 명단으로 공정표 윗줄을 만든다 ──────────
  // · 사장 앱(admin.js)이 Firestore users에서 만든 명단을 localStorage['staff_roster']에 두고
  //   작업공간으로 동기화한다. auth.js의 window.MM_GET_STAFF_ROSTER()가 있으면 그것을 쓴다.
  // · 순서는 가입 순서와 상관없이 항상 1번 정인용, 2번 김기열, 그 뒤 가입순(같으면 이름순).
  const STAFF_ROSTER_KEY = 'staff_roster';
  const MEMO_ROW_KEY = '비고';
  // 직원 줄들 바로 아래, 비고 위에 늘 보이는 고정 메모 줄(순서: 결제일 → 설계팀 → 비고).
  const FIXED_MEMO_ROWS = ['결제일', '설계팀'];
  const FIXED_MEMO_ROW_SET = new Set(FIXED_MEMO_ROWS);
  const STAFF_COLOR_PALETTE = [
    '#7C3AED', '#0891B2', '#DB2777', '#059669', '#0284C7',
    '#DC2626', '#65A30D', '#4F46E5', '#0D9488', '#9333EA', '#B45309', '#1D4ED8'
  ];
  const STAFF_FIXED_COLORS = { '정인용': '#2563EB', '김기열': '#D97706', '비고': '#0F766E' };
  function staffNameKey(v) { return String(v || '').replace(/\s+/g, ''); }
  function staffColorFor(name) {
    const key = String(name || '').trim();
    if (!key) return STAFF_FIXED_COLORS[MEMO_ROW_KEY];
    if (STAFF_FIXED_COLORS[key]) return STAFF_FIXED_COLORS[key];
    let h = 0;
    for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return STAFF_COLOR_PALETTE[h % STAFF_COLOR_PALETTE.length];
  }
  function sortStaffRoster(list) {
    const arr = (Array.isArray(list) ? list : [])
      .filter(e => e && String(e.name || '').trim())
      .map(e => ({
        name: String(e.name).trim(),
        position: String(e.position || '').trim(),
        phone: String(e.phone || '').trim(),
        email: String(e.email || '').trim(),
        role: e.role === 'owner' ? 'owner' : 'staff',
        createdAtMs: Number(e.createdAtMs) || 0
      }));
    arr.sort((a, b) => (a.createdAtMs - b.createdAtMs) || a.name.localeCompare(b.name, 'ko'));
    const uniq = [];
    arr.forEach(e => { if (!uniq.some(u => u.name === e.name)) uniq.push(e); });
    const picked = [];
    const isPicked = e => picked.indexOf(e) >= 0;
    let first = uniq.find(e => staffNameKey(e.name).includes('정인용'));
    if (!first) first = uniq.find(e => e.role === 'owner');
    if (first) picked.push(first);
    const second = uniq.find(e => !isPicked(e) && staffNameKey(e.name).includes('김기열'));
    if (second) picked.push(second);
    uniq.forEach(e => { if (!isPicked(e)) picked.push(e); });
    return picked;
  }
  function readStaffRosterStorage() {
    try {
      const raw = localStorage.getItem(STAFF_ROSTER_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function getStaffRoster() {
    let list = null;
    try {
      if (typeof window.MM_GET_STAFF_ROSTER === 'function') {
        const fromAuth = window.MM_GET_STAFF_ROSTER();
        if (Array.isArray(fromAuth)) list = fromAuth;
      }
    } catch (_) { list = null; }
    if (!list) list = readStaffRosterStorage();
    return sortStaffRoster(list);
  }
  function isFixedMemoRow(name) { return name === MEMO_ROW_KEY || FIXED_MEMO_ROW_SET.has(name); }
  function stripFixedMemoPrefix(name, text) {
    if (!FIXED_MEMO_ROW_SET.has(name)) return String(text || '');
    const escName = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return String(text || '').trim().replace(new RegExp('^\\[' + escName + '\\]\\s*'), '');
  }
  // 메모 한 건이 어느 줄에, 어떤 제목으로 보일지 정한다.
  // · 결제일·설계팀은 직원 줄 바로 아래, 비고 위의 고정 줄로 보낸다.
  // · 예전에 비고 줄로 들어온 메모('시트 줄: 결제일', '[결제일] …')도 원래 고정 줄로 옮기고 [결제일] 꼬리표는 뗀다.
  // · 가입하지 않은 다른 이름(장세미·전달사항 등)은 비고 줄에 [이름]을 붙여 그대로 보여 준다.
  function resolveMemoMeta(mm) {
    const staffNameSet = new Set(getStaffRoster().map(s => s.name));
    let owner = String((mm && mm.owner) || MEMO_ROW_KEY).trim() || MEMO_ROW_KEY;
    let title = String((mm && mm.title) || '');
    const memo = String((mm && mm.memo) || '');
    if (owner === MEMO_ROW_KEY) {
      // 예전 시트 가져오기(비고 줄 + memo '시트 줄: 이름')로 저장된 메모도 원래 이름을 붙여 보여 준다.
      const legacy = memo.trim().match(/^시트 줄:\s*(.+)$/);
      const legacyName = legacy ? legacy[1].trim() : '';
      if (legacyName && legacyName !== MEMO_ROW_KEY && !staffNameSet.has(legacyName)) {
        owner = legacyName;
      } else {
        // 예전에 비고 줄에 '[결제일] …'·'[설계팀] …' 처럼 붙여 저장된 메모는 원래 고정 줄로 옮긴다.
        const pfx = title.trim().match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
        const pfxName = pfx ? pfx[1].trim() : '';
        if (pfxName && FIXED_MEMO_ROW_SET.has(pfxName)) {
          owner = pfxName;
          title = pfx[2];
        }
      }
    }
    if (FIXED_MEMO_ROW_SET.has(owner)) {
      title = stripFixedMemoPrefix(owner, title);
      return { owner, rowKey: owner, rawOwner: owner, matched: true, title, memo };
    }
    if (owner === MEMO_ROW_KEY) return { owner, rowKey: MEMO_ROW_KEY, rawOwner: owner, matched: true, title, memo };
    if (staffNameSet.has(owner)) return { owner, rowKey: owner, rawOwner: owner, matched: true, title, memo };
    return { owner, rowKey: MEMO_ROW_KEY, rawOwner: owner, matched: false, title, memo };
  }
  let lastGanttFingerprint = null;
  // 공정표에 보이는 자료가 바뀌었는지 가리는 지문.
  // 현장(site:)뿐 아니라 공정 추가·수정·삭제(customsteps:·step:·deletedsteps:), 현장 정보(sitemeta:·canceled:·note:),
  // 특이사항(specialnote:), 직원 정보(staff_profile:), 시공팀 체크(wjob:), 메모·명단까지 전부 넣는다.
  // 같은 길이로 값만 바뀐 경우(날짜만 다른 날로 수정 등)도 잡도록 키와 값을 정렬해 해시한다.
  function ganttDisplayFingerprint() {
    const keys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k === STAFF_ROSTER_KEY || k === 'gantt_memos' || k === 'custom_site_ids' ||
            /^(site|customsteps|step|deletedsteps|sitemeta|canceled|note|specialnote|staff_profile|wjob):/.test(k)) {
          keys.push(k);
        }
      }
    } catch (_) { return 'err'; }
    keys.sort();
    let count = 0, bytes = 0, h1 = 2166136261, h2 = 5381;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = localStorage.getItem(k) || '';
      count++; bytes += v.length;
      const s = k + '\u0001' + v + '\u0002';
      for (let j = 0; j < s.length; j++) {
        const c = s.charCodeAt(j);
        h1 ^= c; h1 = Math.imul(h1, 16777619);
        h2 = ((h2 * 33) + c) | 0;
      }
    }
    return [count, bytes, h1 >>> 0, h2 >>> 0].join('§');
  }
  // 명단·메모·현장이 바뀌었을 때만 다시 그린다(같으면 아무 일도 하지 않음).
  function refreshGanttIfChanged(force) {
    const fp = ganttDisplayFingerprint();
    if (force !== true && fp === lastGanttFingerprint) return;
    render();
  }

  // 2026-12-30: 공정표 왼쪽에서 공사현장 이름을 누르면 전체 현장 탭으로 넘어가지 않고,
  // 그 현장 정보만 담은 깔끔한 창(우상단 ×, 흰 테두리 없음, '완료' 버튼 없음)으로 띄운다.
  function openGanttSiteModal(site) {
    const modal = document.getElementById('ganttSiteModal');
    const body = document.getElementById('ganttSiteModalBody');
    const closeBtn = document.getElementById('closeGanttSiteModalBtn');
    if (!modal || !body) return;
    const s = site;
    const geoInfo = getSiteGeo(s);
    body.innerHTML = `
      <div class="site-head">
        <div>
          <h3 class="card-title" style="font-size:19px;margin:0;">${esc(s.name)}${s.shortName ? ` <span style="font-size:13px;font-weight:600;color:var(--quiet);">(${esc(s.shortName)})</span>` : ''}</h3>
          <p class="site-sub">${s.year}년 · ${esc(s.company || s.brand)}${s.customerName ? ` · ${esc(s.customerName)}` : ''}${s.customerPhone ? ` (${esc(s.customerPhone)})` : ''} · ${esc(s.manager)} · ${esc(s.period)}</p>
          ${geoInfo.address ? `<p class="site-sub" style="margin-top:4px;">주소: ${esc(geoInfo.address)}</p>` : ''}
        </div>
        ${s.status === 'past' ? '' : `<span class="badge ${s.status}">${SITE_STATUS_LABEL[s.status]}</span>`}
      </div>
      <div class="money-grid">
        <div class="stat-tile"><div class="k">총 계약금액</div><div class="v">${fmtNumInput(s.totalAmount || 0)}원</div></div>
        <div class="stat-tile"><div class="k">계약금 (${s.totalAmount > 0 ? Math.round(((s.deposit || 0) / s.totalAmount) * 100) : 50}%)</div><div class="v">${fmtNumInput(s.deposit || 0)}원</div></div>
        <div class="stat-tile"><div class="k">중도금 (${s.totalAmount > 0 ? Math.round(((s.midPay || 0) / s.totalAmount) * 100) : 40}%)</div><div class="v">${fmtNumInput(s.midPay || 0)}원</div></div>
        <div class="stat-tile"><div class="k">잔금 (${s.totalAmount > 0 ? Math.round(((s.balance || 0) / s.totalAmount) * 100) : 10}%)</div><div class="v">${fmtNumInput(s.balance || 0)}원</div></div>
      </div>
      <div class="btn-row gantt-site-status-row" role="group" aria-label="현장 상태 변경">
        <button class="btn ${s.status==='pre'||s.status==='plan'?'active-state':''}" data-ss="pre" type="button">계약 전</button>
        <button class="btn ${s.status==='contracted'?'active-state':''}" data-ss="contracted" type="button">계약 완료</button>
        <button class="btn ${s.status==='active'?'active-state':''}" data-ss="active" type="button">진행 중</button>
      </div>
      ${s.note ? `<div class="note-box">${esc(s.note)}</div>` : ''}
    `;
    body.querySelectorAll('[data-ss]').forEach(b => {
      b.addEventListener('click', () => {
        const nextSt = b.dataset.ss;
        const prevRaw = localStorage.getItem('sitemeta:' + s.id);
        const prevMeta = prevRaw ? JSON.parse(prevRaw) : {};
        localStorage.setItem('sitemeta:' + s.id, JSON.stringify({ ...prevMeta, status: nextSt }));
        showToast(`현장 상태를 '${SITE_STATUS_LABEL[nextSt]}'으로 바꿨어요.`);
        modal.classList.remove('open');
        render();
      });
    });
    modal.classList.add('open');
    const close = () => modal.classList.remove('open');
    if (closeBtn) closeBtn.onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
  }

  function renderGantt(sites) {
    const _nowY = new Date();
    const _curYear = _nowY.getFullYear();
    const yearSet = new Set([_curYear]);
    if (_nowY.getMonth() === 11) yearSet.add(_curYear + 1);
    sites.forEach(s => {
      if (s.year) yearSet.add(Number(s.year));
      const p = String(s.period || '');
      const mCross = p.match(/(\d{4})\.\d{1,2}\.\d{1,2}\s*~\s*(\d{4})\.\d{1,2}\.\d{1,2}/);
      if (mCross) yearSet.add(Number(mCross[2]));
    });
    const availYears = [...yearSet].sort((a, b) => b - a);
    if (!yearSet.has(ganttYear)) ganttYear = _curYear;

    const listSites = sites.filter(s => {
      if (!s.steps.some(st => st.date && st.date !== '미정')) return false;
      if (Number(s.year) === ganttYear) return true;
      const p = String(s.period || '');
      const mCross = p.match(/(\d{4})\.\d{1,2}\.\d{1,2}\s*~\s*(\d{4})\.\d{1,2}\.\d{1,2}/);
      if (mCross && Number(mCross[1]) <= ganttYear && ganttYear <= Number(mCross[2])) return true;
      return false;
    });

    // Full 12-month timeline for the selected year (Jan 1 ~ Dec 31)
    const startDate = new Date(ganttYear, 0, 1);
    const endDate = new Date(ganttYear, 11, 31);
    const totalDays = Math.round((endDate - startDate) / 86400000) + 1;
    const cellW = GANTT_CELL_W;
    const dows = ['일','월','화','수','목','금','토'];
    const days = [];
    const monthStartIdx = {};
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      const m = d.getMonth() + 1;
      const day = d.getDate();
      if (day === 1) monthStartIdx[m] = i;
      const key = `${d.getFullYear()}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      days.push({ d, key, dow: d.getDay(), m, day });
    }
    const dayIndex = {};
    days.forEach((x, i) => { dayIndex[x.key] = i; });

    const monthGroups = [];
    days.forEach(x => {
      const label = `${x.d.getFullYear()}년 ${x.m}월`;
      if (!monthGroups.length || monthGroups[monthGroups.length - 1].label !== label) {
        monthGroups.push({ label, short: `${x.m}월`, count: 1 });
      } else {
        monthGroups[monthGroups.length - 1].count++;
      }
    });

    const card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '16px 10px';
    card.style.setProperty('--gantt-cell-w', cellW + 'px');
    card.innerHTML = `
      <div class="cal-head" style="padding:0 6px">
        <h2>현장별 공정표</h2>
        <span id="ganttVisibleCount" style="font-size:12px;color:var(--quiet);font-weight:600;">좌우로 밀어 보기</span>
      </div>
      <div class="chips gantt-year-chips" id="ganttYearChips" style="padding:0 6px 2px;" aria-label="공정표 연도 선택">
        ${ganttYearChipsHtml(availYears, _curYear)}
      </div>
      <div class="chips" id="ganttMonthChips" style="padding:0 6px 2px;" aria-label="월 바로 이동">
        ${Array.from({length: 12}, (_, i) => i + 1).map(m => `<button class="chip" data-gm="${m}" type="button" style="padding:5px 9px;font-size:11px;">${m}월</button>`).join('')}
      </div>
      <div class="gantt-shell">
        <div class="gantt-head-sticky">
          <div class="gantt-left-head">현장</div>
          <div class="gantt-head-view">
            <div class="gantt-head-inner" style="width:${totalDays * cellW}px">
              <div class="gantt-months">
                ${monthGroups.map(g => `<div class="gantt-month-span" style="flex:0 0 ${g.count * cellW}px;width:${g.count * cellW}px"><span class="gantt-month-label">${g.count >= 4 ? g.label : g.short}</span></div>`).join('')}
              </div>
              <div class="gantt-dates">
                ${(() => { const _n = new Date(); const _tk = `${_n.getFullYear()}-${String(_n.getMonth()+1).padStart(2,'0')}-${String(_n.getDate()).padStart(2,'0')}`; return days.map(x => { const _hol = isKoreanHoliday(x.key); const _sat = x.dow === 6 && !_hol; const _sun = x.dow === 0; const _cls = ['gantt-day', (x.dow===0||x.dow===6)?'wknd':'', _sat?'is-sat':'', _sun?'is-sun':'', _hol?'is-holiday':'', x.key===_tk?'is-today':''].filter(Boolean).join(' '); return `<div class="${_cls}" style="flex:0 0 ${cellW}px;width:${cellW}px;"><span>${dows[x.dow]}</span><b>${x.day}</b></div>`; }).join(''); })()}
              </div>
            </div>
          </div>
        </div>
        <div class="gantt-body">
          <div class="gantt-left">
            <div id="ganttLeftRows"></div>
          </div>
          <div class="gantt-scroll">
            <div class="gantt-inner" style="width:${totalDays * cellW}px">
              <div id="ganttTracks"></div>
            </div>
          </div>
        </div>
      </div>
      <div class="cal-legend" aria-label="색상 안내">
        <span class="cal-legend-item pre"><span class="cal-dot" style="background:transparent;border:1px dashed #FCA5A5;"></span>계약 전(테두리)</span>
        <span class="cal-legend-item"><span class="cal-dot status-ready" style="--dot-color:#2563EB"></span>준비 완료(테두리 강조)</span>
        <span class="cal-legend-item"><span class="cal-dot status-done"></span>완료(무채색)</span>
      </div>
    `;

    function openBarPreview(text, onDetail) {
      const modal = document.getElementById('barPreviewModal');
      const txtEl = document.getElementById('barPreviewText');
      const closeBtn = document.getElementById('barPreviewCloseBtn');
      const detailBtn = document.getElementById('barPreviewDetailBtn');
      if (!modal || !txtEl || !closeBtn || !detailBtn) { onDetail(); return; }
      txtEl.textContent = text;
      modal.classList.add('open');
      const close = () => modal.classList.remove('open');
      closeBtn.onclick = close;
      modal.onclick = (ev) => { if (ev.target === modal) close(); };
      detailBtn.onclick = () => { close(); onDetail(); };
    }

    const scrollEl = card.querySelector('.gantt-scroll');
    const headView = card.querySelector('.gantt-head-view');
    const leftRows = card.querySelector('#ganttLeftRows');
    const tracks = card.querySelector('#ganttTracks');
    const visCountEl = card.querySelector('#ganttVisibleCount');
    const rowItems = [];
    const gridBg = `linear-gradient(to right, rgb(127 127 127 / .08) 0.5px, transparent 0.5px)`;

    // Always-visible top rows directly under dates: 가입한 관리자·직원(owner·staff) + 결제일 · 설계팀 · 비고
    // (순서: 정인용 → 김기열 → 나머지 가입순 → 결제일 → 설계팀 → 비고. 아직 가입하지 않은 사람의 메모는 비고 줄에 [이름]을 붙여 표시)
    const ganttMemos = getGanttMemos();
    const staffRows = getStaffRoster();
    lastGanttFingerprint = ganttDisplayFingerprint();
    const staffNameSet = new Set(staffRows.map(s => s.name));
    const pinnedRows = staffRows
      .map(s => ({ key: s.name, sub: s.position || '', defColor: staffColorFor(s.name) }))
      .concat(FIXED_MEMO_ROWS.map(k => ({ key: k, sub: '', defColor: STAFF_FIXED_COLORS[k] || STAFF_FIXED_COLORS[MEMO_ROW_KEY] })))
      .concat([{ key: MEMO_ROW_KEY, sub: '', defColor: STAFF_FIXED_COLORS[MEMO_ROW_KEY] }]);
    function memoRowInfo(mm) {
      const r = resolveMemoMeta(mm);
      return { rowKey: r.rowKey, rawOwner: r.rawOwner, matched: r.matched, title: r.title };
    }
    function memoBarText(mm, info) {
      const title = String(info.title || '').trim();
      if (info.matched) return title;
      const prefix = `[${info.rawOwner}]`;
      return title.indexOf(prefix) === 0 ? title : `${prefix} ${title}`.trim();
    }
    const pinRowStates = [];
    memoDayOpeners = {};
    pinnedRows.forEach((pr, pIdx) => {
      const isLastPinned = pIdx === pinnedRows.length - 1;
      const bBottom = isLastPinned ? '1.5px solid rgb(127 127 127 / .28)' : '1px solid rgb(127 127 127 / .12)';
      const isStaff = !isFixedMemoRow(pr.key);
      const prof = isStaff ? getStaffProfile(pr.key, pr.defColor) : null;
      const displayName = pr.key;
      const displaySub = isStaff ? (pr.sub || (prof && prof.role) || '') : '';
      // 이름 옆(직원·비고) 막대는 기본이 '글씨만'(색 없음).
      // · 이 줄 담당자가 직원 정보 창에서 직접 색을 고른 경우(prof.colorExplicit)에만 그 색을 기본으로 쓰고
      // · 막대마다 일정 창에서 고른 색(mm.colorExplicit)이 있으면 그 색이 우선한다.
      // · 예전에 자동으로 정해지던 색(colorExplicit 없음)은 글씨만으로 보여 준다.
      const displayColor = (prof && prof.colorExplicit === true && prof.color && prof.color !== 'none') ? prof.color : 'none';

      // 이 줄에 표시할 메모를 모으고, 날짜가 겹치면 위아래로 쌓는다(비고 줄에 여러 이름이 모여도 깔끔하게).
      const rowMemoPlaced = [];
      ganttMemos.forEach(mm => {
        const info = memoRowInfo(mm);
        if (info.rowKey !== pr.key) return;
        const sIso = mm.start || '';
        const eIso = mm.end || sIso;
        const i0 = dayIndex[sIso];
        const i1 = dayIndex[eIso];
        if (i0 === undefined && i1 === undefined) return;
        const sIdx = i0 !== undefined ? i0 : 0;
        const eIdx = i1 !== undefined ? i1 : totalDays - 1;
        if (eIdx < sIdx) return;
        rowMemoPlaced.push({ mm, info, sIdx, eIdx });
      });
      rowMemoPlaced.sort((a, b) => a.sIdx - b.sIdx || a.eIdx - b.eIdx);
      const memoLaneEnds = [];
      rowMemoPlaced.forEach(p => {
        let lane = memoLaneEnds.findIndex(endIdx => p.sIdx > endIdx);
        if (lane === -1) { lane = memoLaneEnds.length; memoLaneEnds.push(p.eIdx); }
        else memoLaneEnds[lane] = p.eIdx;
        p.lane = lane;
      });
      const memoLaneH = 13;
      const memoLaneGap = 1;
      const memoPad = 2;
      const rowH = memoPad * 2 + MEMO_SLOTS * memoLaneH + (MEMO_SLOTS - 1) * memoLaneGap;

      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.style.cssText = `height:${rowH}px;border-bottom:${bBottom};background:var(--fill);`;
      const main = document.createElement('div');
      main.className = 'gantt-left-main';
      main.style.cursor = 'pointer';
      main.title = isStaff ? `${displayName} 정보 보기·수정` : `${displayName} · 일정 추가`;
      main.innerHTML = `<span class="gn" style="color:var(--text);">${escHtml(displayName)}</span>${displaySub ? `<span class="g-role">${escHtml(displaySub)}</span>` : ''}`;
      main.addEventListener('click', () => {
        if (isStaff) openStaffSheet(pr.key, pr.defColor);
        else openMemoSheet(null, pr.key);
      });
      lr.appendChild(main);
      leftRows.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.cssText = `height:${rowH}px;border-bottom:${bBottom};background-image:${gridBg};background-size:${cellW}px 100%;background-repeat:repeat-x;cursor:pointer;`;
      tr.title = `${displayName} 빈 날짜 칸을 눌러 일정 추가`;
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.gantt-seg')) return;
        const rect = tr.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const dayIdx = Math.max(0, Math.min(totalDays - 1, Math.floor(x / cellW)));
        openMemoDay(dayIdx);
      });
      // 누른 날짜의 일정을 모두 펼쳐 전체 글씨를 보여 주는 창
      const openMemoDay = (dayIdx) => {
        const day = days[dayIdx];
        if (!day) return;
        const items = rowMemoPlaced
          .filter(p => p.sIdx <= dayIdx && dayIdx <= p.eIdx)
          .sort((a, b) => a.lane - b.lane)
          .map(p => ({ mm: p.mm, text: memoBarText(p.mm, p.info) || displayName, owner: p.info.matched ? pr.key : MEMO_ROW_KEY }));
        openMemoDaySheet(pr.key, day.key, items);
      };
      memoDayOpeners[pr.key] = iso => openMemoDay(dayIndex[iso]);
      const moreDayList = [];
      const moreDays = new Set();
      rowMemoPlaced.forEach(({ mm, info, sIdx, eIdx, lane }) => {
        if (lane >= MEMO_SLOTS) {
          for (let i = sIdx; i <= eIdx; i++) moreDays.add(i);
          return;
        }
        const barW = (eIdx - sIdx + 1) * cellW - 3;
        const mseg = document.createElement('button');
        const mmColor = (mm.colorExplicit === true) ? ((mm.color && mm.color !== 'none') ? mm.color : 'none') : displayColor;
        const memoTextOnly = !mmColor || mmColor === 'none';
        mseg.className = 'gantt-seg' + (memoTextOnly ? ' is-text-only' : '');
        mseg.type = 'button';
        const memoFullText = memoBarText(mm, info) || displayName;
        const memoChars = Array.from(memoFullText);
        const estW = chars => chars.reduce((w, ch) => w + (ch === ' ' ? 0.2 : ch.charCodeAt(0) > 127 ? 0.82 : 0.58), 0);
        // 한 줄에 다 안 들어가면 '…' 없이 앞 5글자(띄어쓰기 제외)만 보여 준다.
        const innerW = barW - 4;
        const memoClipped = estW(memoChars) * 9.5 > innerW;
        let shown = memoChars;
        if (memoClipped) {
          const fitCount = barW > cellW ? Math.floor(innerW / (0.82 * 9.5)) : 5;
          let n = 0;
          shown = [];
          for (const ch of memoChars) {
            if (ch !== ' ' && ++n > fitCount) break;
            shown.push(ch);
          }
          if (shown[shown.length - 1] === ' ') shown.pop();
        }
        const memoFont = Math.max(8, Math.min(9.5, Math.floor(innerW / estW(shown) * 10) / 10));
        mseg.style.cssText = `top:${memoPad + lane * (memoLaneH + memoLaneGap)}px;height:${memoLaneH}px;line-height:${memoLaneH - 2}px;left:${sIdx * cellW + 2}px;width:${barW}px;font-size:${memoFont}px;padding:0 1px;letter-spacing:-0.05em;` + (memoTextOnly ? '' : `background:${mmColor};color:#FFFFFF;`);
        mseg.textContent = shown.join('');
        mseg.title = `${info.matched ? displayName : info.rawOwner + ' · 비고'} · ${mm.title || ''}${mm.memo ? ' · ' + mm.memo : ''}`;
        if (memoClipped) mseg.classList.add('is-clipped');
        mseg.addEventListener('click', (e) => {
          // 여러 날에 걸친 막대는 실제로 누른 날짜의 칸을 연다(키보드로 누르면 첫날).
          const x = e.detail ? e.clientX - tr.getBoundingClientRect().left : 0;
          openMemoDay(Math.max(sIdx, Math.min(eIdx, Math.floor(x / cellW))));
        });
        tr.appendChild(mseg);
      });
      moreDays.forEach(i => {
        const more = document.createElement('span');
        more.className = 'gantt-memo-more';
        more.style.cssText = `top:${memoPad + MEMO_SLOTS * (memoLaneH + memoLaneGap) - 1}px;left:${i * cellW}px;width:${cellW}px;height:${MEMO_MORE_H}px;`;
        more.title = '일정이 더 있어요';
        tr.appendChild(more);
        moreDayList.push(i);
      });
      tracks.appendChild(tr);
      pinRowStates.push({ lr, tr, moreDays: moreDayList, baseH: rowH });
    });

    wireGanttYearChips(card, _curYear, render);

    const monthBtns = Array.from(card.querySelectorAll('#ganttMonthChips [data-gm]'));
    function setActiveMonthChip(m) {
      monthBtns.forEach(b => b.classList.toggle('active', Number(b.dataset.gm) === m));
    }
    card.querySelectorAll('[data-gm]').forEach(b => {
      b.addEventListener('click', () => {
        const m = Number(b.dataset.gm);
        setActiveMonthChip(m);
        const idx = monthStartIdx[m] || 0;
        scrollEl.scrollLeft = Math.max(0, idx * cellW - 8);
        if (headView) headView.scrollLeft = scrollEl.scrollLeft;
        sessionStorage.setItem('mm_gantt_scroll_' + ganttYear, String(scrollEl.scrollLeft));
        updateVisibleRows();
      });
    });

    listSites.forEach(s => {
      const shortName = s.shortName || s.name.replace('우지커피 ', '').replace('우지 ', '');
      const rowSep = '1.5px solid rgb(127 127 127 / .28)';
      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.style.borderBottom = rowSep;
      const firstD = expandStepDatesForSite(s, s.steps[0]?.date || '');
      const lastD = expandStepDatesForSite(s, s.steps[s.steps.length - 1]?.date || '');
      const pDates = parsePeriodToDates(s.period, s.year);
      const spanTxt = (pDates.start && pDates.end)
        ? `${Number(pDates.start.slice(5,7))}/${Number(pDates.start.slice(8,10))}~${Number(pDates.end.slice(5,7))}/${Number(pDates.end.slice(8,10))}`
        : ((firstD.length && lastD.length)
          ? `${Number(firstD[0].slice(5,7))}/${Number(firstD[0].slice(8,10))}~${Number(lastD[lastD.length-1].slice(8,10))}`
          : s.year + '년');
      const isPre = s.status === 'pre' || s.status === 'plan';
      const mainBtn = document.createElement('button');
      mainBtn.className = 'gantt-left-main tap';
      mainBtn.type = 'button';
      mainBtn.innerHTML = `<span class="gn">${esc(shortName)}</span><span class="gp${isPre ? ' pre' : ''}">${isPre ? '계약 전' : esc(spanTxt)}</span>`;
      mainBtn.addEventListener('click', () => { openGanttSiteModal(s); });
      lr.appendChild(mainBtn);
      leftRows.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.borderBottom = rowSep;
      tr.style.backgroundImage = gridBg;
      tr.style.backgroundSize = `${cellW}px 100%`;
      tr.style.backgroundRepeat = 'repeat-x';
      tr.style.cursor = 'pointer';
      tr.title = `${s.name} 빈 날짜 칸을 눌러 공정 추가`;
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.gantt-seg')) return;
        const rect = tr.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const dayIdx = Math.max(0, Math.min(totalDays - 1, Math.floor(x / cellW)));
        const dObj = days[dayIdx];
        openAddStepSheet(s, dObj ? dObj.key : null);
      });

      const placed = [];
      let minIdx = 99999, maxIdx = -1;
      s.steps.forEach((st, idx) => {
        const list = expandStepDatesForSite(s, st.date);
        if (!list.length) return;
        const r0 = dayIndex[list[0]];
        const r1 = dayIndex[list[list.length - 1]];
        if (r0 === undefined && r1 === undefined) return;
        const i0 = r0 !== undefined ? r0 : 0;
        const i1 = r1 !== undefined ? r1 : totalDays - 1;
        if (i0 > i1) return;
        if (i0 < minIdx) minIdx = i0;
        if (i1 > maxIdx) maxIdx = i1;
        placed.push({ st, idx, i0, i1 });
      });
      const laneEnds = [];
      placed.sort((a, b) => a.i0 - b.i0 || a.i1 - b.i1);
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
      const laneCount = Math.max(1, laneEnds.length);
      const laneH = 17;
      const laneGap = 2;
      const rowPad = 3;
      // Always reserve 1 blank row below existing bars so users can tap any day to add another trade
      const totalLanes = laneCount + 1;
      const dynRowH = Math.max(44, rowPad * 2 + totalLanes * laneH + (totalLanes - 1) * laneGap);
      tr.style.height = dynRowH + 'px';
      lr.style.height = dynRowH + 'px';
      placed.forEach(({ st, idx, i0, i1, lane }) => {
        const seg = document.createElement('button');
        const isPreSite = s.status === 'pre' || s.status === 'plan';
        const stCls = isPreSite ? 'status-pre' : (st.status === 'ready' ? 'status-ready' : (st.status === 'done' ? 'status-done' : ''));
        const segColor = st.color || TRADE_COLOR[st.trade] || '#64748B';
        const barW = (i1 - i0 + 1) * cellW - 4;
        seg.className = `gantt-seg ${stCls}`;
        seg.type = 'button';
        seg.style.left = (i0 * cellW + 2.5) + 'px';
        seg.style.top = (rowPad + lane * (laneH + laneGap)) + 'px';
        seg.style.height = laneH + 'px';
        seg.style.width = barW + 'px';
        seg.style.setProperty('--seg-color', segColor);
        seg.style.background = isPreSite ? 'transparent' : segColor;
        const shortTrade = st.trade === '전기조명' ? '조명' : st.trade;
        const barLabel = (barW < 42 && shortTrade.length > 2) ? shortTrade.slice(0, 2) : shortTrade;
        const padL = 2;
        const padR = 2;
        const availW = Math.max(12, barW - padL - padR);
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
          const twoLineSize = Math.max(7.5, Math.min(8, Math.floor((availW / Math.ceil(textW / 2)) * 10) / 10));
          seg.style.fontSize = `${twoLineSize}px`;
          seg.style.letterSpacing = '-0.04em';
          seg.style.whiteSpace = 'normal';
          seg.style.lineHeight = '1';
          seg.style.textAlign = 'center';
          seg.style.wordBreak = 'break-all';
        } else {
          seg.style.fontSize = `${Math.max(7, Math.floor(oneLineSize * 10) / 10)}px`;
          seg.style.letterSpacing = '-0.06em';
        }
        seg.title = `${s.name} (${isPreSite ? '계약 전' : SITE_STATUS_LABEL[s.status]}) · ${st.trade} (${st.date}) · ${STATUS_LABEL[st.status]}${st.workerSynced ? ' · 시공팀 체크' : ''}`;
        const stageClipped = barLabel !== shortTrade || (textW * 11 > availW);
        seg.addEventListener('click', () => {
          if (stageClipped) openBarPreview(shortTrade, () => openStepSheet(s, idx));
          else openStepSheet(s, idx);
        });
        tr.appendChild(seg);
      });

      if (minIdx <= maxIdx) {
        tracks.appendChild(tr);
        rowItems.push({ minIdx, maxIdx, leftEl: lr, trackEl: tr });
      } else {
        lr.remove();
      }
    });

    const emptyRow = document.createElement('div');
    emptyRow.style.cssText = 'display:none;padding:18px 12px;font-size:13px;color:var(--quiet);';
    emptyRow.textContent = '이 기간에는 잡힌 공사가 없어요. 위쪽 월 버튼으로 이동해 보세요.';
    tracks.appendChild(emptyRow);

    // 직원·비고 줄은 늘 3줄 높이. 보이는 날짜에 4건 이상인 날이 있으면 ··· 표시 자리만큼만 늘린다.
    // 왼쪽 이름 칸(lr)과 오른쪽 트랙(tr)을 항상 같은 높이로 맞춰 어긋남을 없앤다.
    function updatePinnedRowHeights(visStart, visEnd) {
      pinRowStates.forEach(({ lr, tr, moreDays, baseH }) => {
        const rowH = baseH + (moreDays.some(i => i >= visStart && i <= visEnd) ? MEMO_MORE_H : 0);
        lr.style.height = rowH + 'px';
        tr.style.height = rowH + 'px';
      });
    }

    function updateVisibleRows() {
      const vw = scrollEl.clientWidth || 300;
      const sl = scrollEl.scrollLeft;
      const visStart = Math.floor(sl / cellW);
      const visEnd = Math.ceil((sl + vw) / cellW);
      // 좌우 스크롤이 끝에 닿기 직전에 다음 메모 줄이 미리 자리 잡도록 2일 여유를 둔다.
      updatePinnedRowHeights(Math.max(0, visStart - 2), Math.min(totalDays - 1, visEnd + 2));
      let shown = 0;
      rowItems.forEach(item => {
        const ok = item.maxIdx >= visStart && item.minIdx <= visEnd;
        item.leftEl.style.display = ok ? 'flex' : 'none';
        item.trackEl.style.display = ok ? 'flex' : 'none';
        if (ok) shown++;
      });
      emptyRow.style.display = shown === 0 ? 'block' : 'none';
      if (visCountEl) visCountEl.textContent = shown ? `현재 ${shown}곳` : '일정 없음';
      const focusIdx = Math.min(totalDays - 1, Math.max(0, Math.floor((sl + 8) / cellW)));
      setActiveMonthChip(days[focusIdx].m);
    }

    let rafId = null;
    scrollEl.addEventListener('scroll', () => {
      sessionStorage.setItem('mm_gantt_scroll_' + ganttYear, String(scrollEl.scrollLeft));
      // 고정된 날짜 머리줄(월·날짜 칸)을 본문 가로 스크롤과 같은 위치로 맞춰 칸이 어긋나지 않게 한다.
      if (headView) headView.scrollLeft = scrollEl.scrollLeft;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        updateVisibleRows();
      });
    }, { passive: true });

    // Mouse wheel horizontal scroll + click-and-drag pan for desktop
    scrollEl.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        scrollEl.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
    let dragDown = false, dragMoved = false, dragStartX = 0, dragStartLeft = 0;
    const startGanttDrag = (e) => {
      if (e.button !== 0) return;
      dragDown = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartLeft = scrollEl.scrollLeft;
    };
    scrollEl.addEventListener('mousedown', startGanttDrag);
    if (headView) headView.addEventListener('mousedown', startGanttDrag);
    window.addEventListener('mousemove', (e) => {
      if (!dragDown) return;
      const dx = e.clientX - dragStartX;
      if (!dragMoved && Math.abs(dx) > 5) {
        dragMoved = true;
        scrollEl.classList.add('is-dragging');
        if (headView) headView.classList.add('is-dragging');
      }
      if (dragMoved) {
        scrollEl.scrollLeft = dragStartLeft - dx;
      }
    });
    const endMouseDrag = () => {
      if (!dragDown) return;
      dragDown = false;
      scrollEl.classList.remove('is-dragging');
      if (headView) headView.classList.remove('is-dragging');
    };
    window.addEventListener('mouseup', endMouseDrag);
    scrollEl.addEventListener('click', (e) => {
      if (dragMoved) {
        e.preventDefault();
        e.stopPropagation();
        dragMoved = false;
      }
    }, true);

    // 날짜 머리줄 위에서도 손가락으로 밀거나 가로 휠을 굴리면 본문 가로 스크롤이 따라 움직이게 한다.
    if (headView) {
      let headTouchId = null, headTouchX = 0, headTouchY = 0, headTouchLeft = 0;
      headView.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        headTouchId = e.touches[0].identifier;
        headTouchX = e.touches[0].clientX;
        headTouchY = e.touches[0].clientY;
        headTouchLeft = scrollEl.scrollLeft;
      }, { passive: true });
      headView.addEventListener('touchmove', (e) => {
        if (headTouchId === null || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - headTouchX;
        const dy = e.touches[0].clientY - headTouchY;
        // 가로로 민 경우에만 머리줄을 좌우로 옮기고, 세로로 문지르면 그대로 화면 스크롤에 맡긴다.
        if (Math.abs(dx) > 4 && Math.abs(dx) >= Math.abs(dy)) {
          e.preventDefault();
          scrollEl.scrollLeft = headTouchLeft - dx;
        }
      }, { passive: false });
      const endHeadTouch = () => { headTouchId = null; };
      headView.addEventListener('touchend', endHeadTouch);
      headView.addEventListener('touchcancel', endHeadTouch);
      headView.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          scrollEl.scrollLeft += e.deltaX;
          e.preventDefault();
        }
      }, { passive: false });
    }

    let initScroll = null;
    if (pendingGanttScroll !== null) {
      initScroll = pendingGanttScroll;
      pendingGanttScroll = null;
      mmGanttFirstOpen = false;
    } else if (mmGanttFirstOpen) {
      const appWrapEl = document.getElementById('appMainWrap');
      const isVisible = !appWrapEl || appWrapEl.style.display !== 'none';
      if (isVisible) mmGanttFirstOpen = false;
      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
      const todayIdx = dayIndex[todayKey];
      const latestMin = rowItems.length ? Math.min(...rowItems.map(r => r.minIdx)) : 0;
      const targetIdx = todayIdx !== undefined ? Math.max(0, todayIdx - 1) : (ganttYear === now.getFullYear() ? (monthStartIdx[now.getMonth()+1] ?? latestMin) : latestMin);
      initScroll = Math.max(0, targetIdx * cellW - 8);
      sessionStorage.setItem('mm_gantt_scroll_' + ganttYear, String(initScroll));
    } else {
      const saved = sessionStorage.getItem('mm_gantt_scroll_' + ganttYear);
      if (saved !== null) {
        initScroll = Number(saved);
      } else if (rowItems.length) {
        const latestMin = Math.min(...rowItems.map(r => r.minIdx));
        const now = new Date();
        const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
        const todayIdx = dayIndex[todayKey];
        const targetIdx = todayIdx !== undefined ? Math.max(0, todayIdx - 1) : (ganttYear === now.getFullYear() ? (monthStartIdx[now.getMonth()+1] ?? latestMin) : latestMin);
        initScroll = Math.max(0, targetIdx * cellW - 8);
      } else {
        initScroll = 0;
      }
    }

    wrap_gantt_init(card, scrollEl, initScroll, updateVisibleRows);
    return card;
  }

  // 왼쪽 칸 글씨가 줄바꿈·직책 때문에 줄 높이보다 커지면 왼쪽 줄과 오른쪽 트랙을 같은 높이로 늘려
  // 줄이 서로 어긋나지 않게 한다.
  function fitGanttLeftRowHeights(card) {
    const leftRowsEl = card.querySelector('#ganttLeftRows');
    const tracksEl = card.querySelector('#ganttTracks');
    if (!leftRowsEl || !tracksEl) return;
    const lefts = leftRowsEl.children;
    const tracks = tracksEl.children;
    const n = Math.min(lefts.length, tracks.length);
    for (let i = 0; i < n; i++) {
      const lr = lefts[i];
      const tr = tracks[i];
      if (!lr || !tr || !lr.classList || !lr.classList.contains('gantt-left-row')) continue;
      const main = lr.firstElementChild;
      if (!main) continue;
      const mainH = main.getBoundingClientRect().height;
      if (!mainH) continue;
      const cs = window.getComputedStyle(lr);
      const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const need = Math.ceil(mainH + padV);
      const cur = parseFloat(lr.style.height) || 0;
      if (need > cur) {
        lr.style.height = need + 'px';
        tr.style.height = need + 'px';
      }
    }
  }

  function wrap_gantt_init(card, scrollEl, initScroll, updateVisibleRows) {
    const target = initScroll || 0;
    const headView = card.querySelector('.gantt-head-view');
    const applyScroll = (left) => {
      scrollEl.scrollLeft = left;
      if (headView) headView.scrollLeft = scrollEl.scrollLeft;
      updateVisibleRows();
    };
    requestAnimationFrame(() => {
      fitGanttLeftRowHeights(card);
      applyScroll(target);
    });
    setTimeout(() => {
      if (Math.abs((scrollEl.scrollLeft || 0) - target) > 4) {
        applyScroll(target);
      }
      fitGanttLeftRowHeights(card);
    }, 90);
  }

  function renderCalendar(sites) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0;';
    wrap.appendChild(renderGantt(sites));
    appEl.appendChild(wrap);
    return;

    const dayMap = {};
    sites.forEach(s => {
      s.steps.forEach((st, idx) => {
        const dates = expandDates(st.date, s.year);
        dates.forEach(key => {
          if (!dayMap[key]) dayMap[key] = [];
          dayMap[key].push({ site: s, step: st, idx });
        });
      });
    });

    const first = new Date(calYear, calMonth - 1, 1);
    const startDow = first.getDay();
    const lastDay = new Date(calYear, calMonth, 0).getDate();

    const calCard = document.createElement('div');
    calCard.className = 'card';
    const dows = ['일','월','화','수','목','금','토'];
    let cellsHtml = dows.map(d => `<div class="cal-dow">${d}</div>`).join('');
    for (let i = 0; i < startDow; i++) cellsHtml += `<div class="cal-cell blank"></div>`;
    for (let d = 1; d <= lastDay; d++) {
      const key = `${calYear}-${String(calMonth).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const items = dayMap[key] || [];
      const now = new Date();
      const isToday = (calYear === now.getFullYear() && calMonth === now.getMonth() + 1 && d === now.getDate());
      const isSel = (d === calSelectedDay);
      const dots = items.slice(0, 4).map(it => {
        const cls = it.step.status === 'ready' ? 'status-ready' : (it.step.status === 'done' ? 'status-done' : '');
        const col = TRADE_COLOR[it.step.trade] || '#64748B';
        return `<span class="cal-dot ${cls}" style="--dot-color:${col}"></span>`;
      }).join('');
      const extra = items.length > 4 ? `<span class="cal-count">+${items.length - 4}</span>` : '';
      cellsHtml += `
        <button class="cal-cell tap ${isToday?'today':''} ${isSel?'selected':''}" data-day="${d}" type="button">
          <span>${d}</span>
          ${items.length ? `<span class="cal-dots">${dots}${extra}</span>` : ''}
        </button>
      `;
    }

    calCard.innerHTML = `
      <div class="cal-head">
        <h2>${calYear}년 ${calMonth}월</h2>
        <div class="cal-nav">
          <button id="prevMonth" type="button" aria-label="이전 달">
            <svg class="glyph" aria-hidden="true"><use href="#glyph-chevron-left"></use></svg>
          </button>
          <button id="nextMonth" type="button" aria-label="다음 달">
            <svg class="glyph" aria-hidden="true"><use href="#glyph-chevron-right"></use></svg>
          </button>
        </div>
      </div>
      <div class="cal-grid">${cellsHtml}</div>
      <div class="cal-legend" aria-label="점 색상 안내">
        <span class="cal-legend-item"><span class="cal-dot status-ready" style="--dot-color:#2563EB"></span>준비 완료(테두리 강조)</span>
        <span class="cal-legend-item"><span class="cal-dot status-done"></span>완료(무채색)</span>
        ${[...DEFAULT_TRADES.filter(t => !getDeletedTradeSet().has(t)), ...(Array.isArray(window.MM_CUSTOM_TRADES) ? window.MM_CUSTOM_TRADES.map(x => x.name).filter(n => n && !DEFAULT_TRADES.includes(n)) : [])].map(t => `<span class="cal-legend-item"><span class="cal-dot" style="--dot-color:${TRADE_COLOR[t] || '#64748B'}"></span>${esc(t)}</span>`).join('')}
      </div>
      <p class="note-box">날짜를 누르면 그날 들어가는 현장과 공정·작업자가 아래에 바로 뜹니다. 11월 15일~20일은 일산·탄현·파주 세 현장이 모두 겹쳐 보여요.</p>
    `;
    wrap.appendChild(calCard);

    calCard.querySelector('#prevMonth').addEventListener('click', () => {
      calMonth--;
      if (calMonth < 1) { calMonth = 12; calYear--; }
      calSelectedDay = 1;
      render();
    });
    calCard.querySelector('#nextMonth').addEventListener('click', () => {
      calMonth++;
      if (calMonth > 12) { calMonth = 1; calYear++; }
      calSelectedDay = 1;
      render();
    });
    calCard.querySelectorAll('[data-day]').forEach(btn => {
      btn.addEventListener('click', () => {
        calSelectedDay = Number(btn.dataset.day);
        render();
      });
    });

    const selKey = `${calYear}-${String(calMonth).padStart(2,'0')}-${String(calSelectedDay).padStart(2,'0')}`;
    const dayItems = dayMap[selKey] || [];
    const dayCard = document.createElement('div');
    dayCard.className = 'card';
    dayCard.innerHTML = `<h2 class="card-title">${calMonth}월 ${calSelectedDay}일 일정 <span style="font-size:13px;font-weight:600;color:var(--quiet);">${dayItems.length}건</span></h2>`;

    if (dayItems.length === 0) {
      dayCard.innerHTML += '<p class="note-box">이 날 잡힌 공정이 없어요. 다른 날짜를 눌러 확인해 보세요.</p>';
    } else {
      const list = document.createElement('div');
      list.className = 'step-list';
      dayItems.forEach(({ site, step, idx }) => {
        const amt = (Number(step.days)||0) * (Number(step.rate)||0);
        const btn = document.createElement('button');
        btn.className = 'step-row tap';
        btn.type = 'button';
        btn.innerHTML = `
          <div class="step-left">
            <div class="step-main">
              <p class="step-trade">${esc(site.name)} · ${esc(step.trade)}</p>
              <p class="step-sub">${esc(step.worker)} · ${esc(step.date)}</p>
            </div>
          </div>
          <div class="step-right">
            <span class="badge ${step.status}">${STATUS_LABEL[step.status]}</span>
            <span class="step-wage">${shortWon(amt)}</span>
          </div>
        `;
        btn.addEventListener('click', () => openStepSheet(site, idx));
        list.appendChild(btn);
      });
      dayCard.appendChild(list);
    }
    wrap.appendChild(dayCard);
    appEl.appendChild(wrap);
  }

  function render() {
    const prevScroll = appEl.querySelector('.gantt-scroll')?.scrollLeft || 0;
    const sites = getAllSites();
    updateHero(sites);
    updateClaimBadge();
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === activeTab));
    appEl.innerHTML = '';
    if (activeTab === 'calendar') {
      renderCalendar(sites);
    } else if (activeTab === 'sites') {
      if (selectedSiteId) renderSiteDetail(sites);
      else renderSitesList(sites);
    } else {
      renderLedger(sites);
    }
    const nextScroll = appEl.querySelector('.gantt-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollLeft = prevScroll;
    const nextHeadView = appEl.querySelector('.gantt-head-view');
    if (nextScroll && nextHeadView) nextHeadView.scrollLeft = nextScroll.scrollLeft;
  }

  // Step sheet
  const stepSheet = document.getElementById('stepSheet');
  const CUSTOM_COLOR_PALETTE = [
    '#8B5E3C','#2563EB','#D97706','#475569','#0891B2',
    '#7C3AED','#0284C7','#059669','#DB2777','#DC2626','#65A30D','#64748B'
  ];
  let editingStepColor = '#2563EB';

  function renderAddStepPickers(selectedTrade) {
    const chipsEl = document.getElementById('stTradeChips');
    chipsEl.innerHTML = '';
    const list = getVisibleTrades();
    list.forEach(({ name: t, color }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'trade-pick-btn' + (selectedTrade === t ? ' active' : '');
      b.style.setProperty('--pick-color', color || TRADE_COLOR[t] || '#64748B');
      b.textContent = t;
      b.addEventListener('click', () => {
        document.getElementById('stTradeInput').value = t;
        editingStepColor = color || TRADE_COLOR[t] || '#64748B';
        renderAddStepPickers(t);
      });
      chipsEl.appendChild(b);
    });
    const colorEl = document.getElementById('stColorRow');
    colorEl.innerHTML = '';
    CUSTOM_COLOR_PALETTE.forEach(c => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'color-dot-btn' + (editingStepColor.toLowerCase() === c.toLowerCase() ? ' active' : '');
      dot.style.background = c;
      dot.setAttribute('aria-label', `색상 ${c}`);
      dot.addEventListener('click', () => {
        editingStepColor = c;
        renderAddStepPickers(document.getElementById('stTradeInput').value.trim());
      });
      colorEl.appendChild(dot);
    });
  }

  document.getElementById('stTradeInput').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (TRADE_COLOR[val]) editingStepColor = TRADE_COLOR[val];
    renderAddStepPickers(val);
  });

  function openAddStepSheet(site, presetDateIso) {
    let presetDateStr = '';
    let presetYear = site.year;
    if (presetDateIso && /^\d{4}-\d{2}-\d{2}$/.test(presetDateIso)) {
      const [yy, mm, dd] = presetDateIso.split('-').map(Number);
      presetDateStr = `${mm}/${dd}`;
      presetYear = yy;
    }
    editingRef = { site, idx: -1, mode: 'add', stepObj: null };
    editingStatus = 'wait';
    editingStepColor = TRADE_COLOR['목공'] || '#D97706';
    document.getElementById('stepSheetTitle').textContent = `${site.name} · 공정 추가`;
    document.getElementById('stepAddMeta').style.display = 'flex';
    document.getElementById('stTradeInput').value = '';
    renderAddStepPickers('');
    document.getElementById('stWorker').value = '';
    document.getElementById('stDate').value = presetDateStr;
    document.getElementById('stDays').value = 1;
    // 일당을 몰래 기본값으로 채우지 않고 빈칸(플레이스홀더 "예: 300,000")으로 두어 직접 입력하게 한다.
    document.getElementById('stRate').value = '';
    document.getElementById('stMemo').value = '';
    document.getElementById('copyWorkerMsg').style.display = 'none';
    document.getElementById('deleteStepBtn').style.display = 'none';
    document.getElementById('deleteStepConfirm').style.display = 'none';
    stepSheet.querySelectorAll('[data-st]').forEach(b => {
      b.classList.toggle('active-state', b.dataset.st === editingStatus);
    });
    document.getElementById('copyPreviewBox').style.display = 'none';
    initDragCalForStep(presetDateStr, presetYear);
    window.__stepInitialSnap = JSON.stringify({
      t: document.getElementById('stTradeInput').value,
      w: document.getElementById('stWorker').value,
      d: document.getElementById('stDate').value,
      dy: document.getElementById('stDays').value,
      r: document.getElementById('stRate').value,
      m: document.getElementById('stMemo').value,
      s: editingStatus
    });
    stepSheet.classList.add('open');
  }

  function openStepSheet(site, idx) {
    const st = site.steps[idx];
    editingRef = { site, idx, mode: 'edit', stepObj: st };
    editingStatus = st.status;
    document.getElementById('stepSheetTitle').textContent = `${site.name} · ${st.trade}`;
    document.getElementById('stepAddMeta').style.display = 'none';
    document.getElementById('stWorker').value = st.worker || '';
    document.getElementById('stDate').value = st.date || '';
    document.getElementById('stDays').value = st.days ?? 1;
    document.getElementById('stRate').value = (st.rate !== undefined && st.rate !== null && st.rate !== '') ? fmtNumInput(st.rate) : '';
    document.getElementById('stMemo').value = st.memo || '';
    document.getElementById('copyWorkerMsg').style.display = '';
    document.getElementById('deleteStepBtn').style.display = '';
    document.getElementById('deleteStepConfirm').style.display = 'none';
    stepSheet.querySelectorAll('[data-st]').forEach(b => {
      b.classList.toggle('active-state', b.dataset.st === editingStatus);
    });
    document.getElementById('copyPreviewBox').style.display = 'none';
    initDragCalForStep(st.date, site.year, site);
    window.__stepInitialSnap = JSON.stringify({
      t: '',
      w: document.getElementById('stWorker').value,
      d: document.getElementById('stDate').value,
      dy: document.getElementById('stDays').value,
      r: document.getElementById('stRate').value,
      m: document.getElementById('stMemo').value,
      s: editingStatus
    });
    stepSheet.classList.add('open');
  }

  let dcYear = 2026;
  let dcMonth = 11;
  let dcStartKey = null;
  let dcEndKey = null;
  let dcDragging = false;

  function dcFormatKey(y, m, d) {
    return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  }
  function dcParseKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function dcApplyRangeToInputs() {
    if (!dcStartKey) return;
    const a = dcStartKey <= (dcEndKey || dcStartKey) ? dcStartKey : dcEndKey;
    const b = dcStartKey <= (dcEndKey || dcStartKey) ? (dcEndKey || dcStartKey) : dcStartKey;
    const da = dcParseKey(a);
    const db = dcParseKey(b);
    const days = Math.round((db - da) / 86400000) + 1;
    const fmtMD = (dt) => `${dt.getMonth() + 1}/${dt.getDate()}`;
    const txt = days === 1 ? fmtMD(da) : `${fmtMD(da)}~${fmtMD(db)}`;
    document.getElementById('stDate').value = txt;
    document.getElementById('stDays').value = String(days);
    document.getElementById('dcHint').textContent = days === 1
      ? `선택됨: ${fmtMD(da)} (1일)`
      : `선택됨: ${fmtMD(da)} ~ ${fmtMD(db)} (${days}일)`;
  }
  function renderDragCal() {
    document.getElementById('dcTitle').textContent = `${dcYear}년 ${dcMonth}월`;
    const grid = document.getElementById('dcGrid');
    const dows = ['일','월','화','수','목','금','토'];
    const firstDow = new Date(dcYear, dcMonth - 1, 1).getDay();
    const daysInMonth = new Date(dcYear, dcMonth, 0).getDate();
    const lo = (dcStartKey && dcEndKey) ? (dcStartKey <= dcEndKey ? dcStartKey : dcEndKey) : dcStartKey;
    const hi = (dcStartKey && dcEndKey) ? (dcStartKey <= dcEndKey ? dcEndKey : dcStartKey) : dcStartKey;

    let html = dows.map((d, i) => `<div class="drag-cal-dow ${(i===0||i===6)?'wknd':''}">${d}</div>`).join('');
    for (let i = 0; i < firstDow; i++) html += '<div class="drag-cal-day empty"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const k = dcFormatKey(dcYear, dcMonth, d);
      const dow = (firstDow + d - 1) % 7;
      const cls = ['drag-cal-day'];
      if (dow === 0 || dow === 6) cls.push('wknd');
      if (lo && hi && k >= lo && k <= hi) cls.push(k === lo || k === hi ? 'edge' : 'in-range');
      html += `<div class="${cls.join(' ')}" data-dk="${k}">${d}</div>`;
    }
    grid.innerHTML = html;
  }
  function initDragCalForStep(dateStr, baseYear, site) {
    const expanded = site ? expandStepDatesForSite(site, dateStr) : expandDates(dateStr, baseYear);
    if (expanded.length) {
      dcStartKey = expanded[0];
      dcEndKey = expanded[expanded.length - 1];
      dcYear = Number(dcStartKey.slice(0, 4));
      dcMonth = Number(dcStartKey.slice(5, 7));
      const days = expanded.length;
      const da = dcParseKey(dcStartKey);
      const db = dcParseKey(dcEndKey);
      const fmtMD = (dt) => `${dt.getMonth() + 1}/${dt.getDate()}`;
      document.getElementById('dcHint').textContent = days === 1
        ? `선택됨: ${fmtMD(da)} (1일)`
        : `선택됨: ${fmtMD(da)} ~ ${fmtMD(db)} (${days}일)`;
    } else {
      dcStartKey = null;
      dcEndKey = null;
      dcYear = Number(baseYear) || 2026;
      dcMonth = 11;
      document.getElementById('dcHint').textContent = '하루는 톡 누르고, 2~3일 이상은 손가락으로 쭉 드래그하세요.';
    }
    renderDragCal();
  }
  // 공정 날짜는 '1/5'처럼 연도 없이 저장되고 연도는 현장 기간으로 정해진다.
  // 달력에서 고른 연도가 현장 기간으로 나오지 않으면, 그 날짜까지 현장 기간을 늘려 연도를 맞춘다.
  // 반환: 바꿀 것 없음 null · 늘릴 기간 { period, year } · 맞출 수 없음 { error: true }
  function periodPatchForPickedDate(site, dateText, self) {
    if (!dcStartKey) return null;
    const a = dcEndKey && dcEndKey < dcStartKey ? dcEndKey : dcStartKey;
    const b = dcEndKey && dcEndKey > dcStartKey ? dcEndKey : dcStartKey;
    const md = k => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
    // 날짜 칸에 직접 적은 경우에는 고른 연도를 알 수 없으므로 현장 기간을 그대로 따른다.
    if (dateText !== (a === b ? md(a) : `${md(a)}~${md(b)}`)) return null;
    if (expandStepDatesForSite(site, dateText)[0] === a) return null;
    const p = parsePeriodToDates(site.period, site.year);
    const start = p.start && p.start < a ? p.start : a;
    const end = p.end && p.end > b ? p.end : b;
    const next = { period: formatPeriodFromDates(start, end), year: Number(start.slice(0, 4)) };
    const moved = { ...site, ...next };
    const othersKept = site.steps.every(st => st === self ||
      expandStepDatesForSite(site, st.date)[0] === expandStepDatesForSite(moved, st.date)[0]);
    if (!othersKept || expandStepDatesForSite(moved, dateText)[0] !== a) return { error: true };
    return next;
  }
  function savePeriodPatch(site, patch) {
    if (!patch) return;
    let prev = {};
    try { prev = JSON.parse(localStorage.getItem('sitemeta:' + site.id) || '{}') || {}; } catch {}
    localStorage.setItem('sitemeta:' + site.id, JSON.stringify({ ...prev, ...patch }));
  }
  const dcGridEl = document.getElementById('dcGrid');
  document.getElementById('dcPrev').addEventListener('click', () => {
    dcMonth--; if (dcMonth < 1) { dcMonth = 12; dcYear--; }
    renderDragCal();
  });
  document.getElementById('dcNext').addEventListener('click', () => {
    dcMonth++; if (dcMonth > 12) { dcMonth = 1; dcYear++; }
    renderDragCal();
  });
  dcGridEl.addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('[data-dk]');
    if (!cell) return;
    e.preventDefault();
    dcDragging = true;
    dcStartKey = cell.dataset.dk;
    dcEndKey = cell.dataset.dk;
    try { dcGridEl.setPointerCapture(e.pointerId); } catch {}
    renderDragCal();
    dcApplyRangeToInputs();
  });
  dcGridEl.addEventListener('pointermove', (e) => {
    if (!dcDragging) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el && el.closest ? el.closest('[data-dk]') : null;
    if (!cell || cell.dataset.dk === dcEndKey) return;
    dcEndKey = cell.dataset.dk;
    renderDragCal();
    dcApplyRangeToInputs();
  });
  const endDragCal = () => {
    if (!dcDragging) return;
    dcDragging = false;
    dcApplyRangeToInputs();
  };
  dcGridEl.addEventListener('pointerup', endDragCal);
  dcGridEl.addEventListener('pointercancel', endDragCal);
  const closeStepSheetSafe = () => {
    const curSnap = JSON.stringify({
      t: (editingRef && editingRef.mode === 'add') ? (document.getElementById('stTradeInput')?.value || '') : '',
      w: document.getElementById('stWorker')?.value || '',
      d: document.getElementById('stDate')?.value || '',
      dy: document.getElementById('stDays')?.value || '',
      r: document.getElementById('stRate')?.value || '',
      m: document.getElementById('stMemo')?.value || '',
      s: editingStatus
    });
    if (window.__stepInitialSnap && curSnap !== window.__stepInitialSnap) {
      const dm = document.getElementById('discardConfirmModal');
      if (dm) {
        dm.classList.add('open');
        const keepBtn = document.getElementById('discardKeepEditingBtn');
        const dropBtn = document.getElementById('discardCloseBtn');
        if (keepBtn) keepBtn.onclick = () => dm.classList.remove('open');
        if (dropBtn) dropBtn.onclick = () => { dm.classList.remove('open'); stepSheet.classList.remove('open'); };
        return;
      }
    }
    stepSheet.classList.remove('open');
  };
  document.getElementById('closeStepSheet').addEventListener('click', closeStepSheetSafe);
  stepSheet.addEventListener('click', e => { if (e.target === stepSheet) closeStepSheetSafe(); });
  stepSheet.querySelectorAll('[data-st]').forEach(b => {
    b.addEventListener('click', () => {
      editingStatus = b.dataset.st;
      stepSheet.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('active-state', x.dataset.st === editingStatus));
    });
  });
  document.getElementById('saveStepBtn').addEventListener('click', () => {
    if (!editingRef) return;
    const { site, idx, mode, stepObj } = editingRef;
    if (mode === 'add' && !document.getElementById('stTradeInput').value.trim()) {
      showToast('공정을 선택하거나 이름을 입력해 주세요.');
      return;
    }
    const rateEl = document.getElementById('stRate');
    const rateVal = parseNumInput(rateEl ? rateEl.value : '');
    // 일당 0원은 직접 0을 적었거나 원래 일당이 없던 공정일 때만 그대로 저장한다(빈칸 실수는 막는다).
    const rateBlank = !String(rateEl ? rateEl.value : '').trim();
    if (rateBlank && !(mode === 'edit' && stepObj && !Number(stepObj.rate))) {
      showToast('1일 일당을 입력해 주세요.');
      if (rateEl) { try { rateEl.focus(); } catch (_) {} }
      return;
    }
    const periodPatch = periodPatchForPickedDate(site, document.getElementById('stDate').value.trim(), stepObj);
    if (periodPatch && periodPatch.error) {
      showToast('현장 기간과 너무 떨어진 날짜예요. 현장 기간을 먼저 고쳐 주세요.');
      return;
    }
    const periodNote = periodPatch ? ` 현장 기간도 ${periodPatch.period}로 늘렸어요.` : '';
    if (mode === 'add') {
      const trade = document.getElementById('stTradeInput').value.trim();
      if (!trade) { showToast('공정을 선택하거나 이름을 입력해 주세요.'); return; }
      const newStep = {
        cid: 'cs-' + Date.now(),
        trade,
        color: editingStepColor || TRADE_COLOR[trade] || '#64748B',
        status: editingStatus,
        worker: document.getElementById('stWorker').value.trim() || (trade + '팀'),
        date: document.getElementById('stDate').value.trim() || '미정',
        days: Number(document.getElementById('stDays').value) || 0,
        rate: rateVal,
        memo: document.getElementById('stMemo').value.trim()
      };
      let list = [];
      try { list = JSON.parse(localStorage.getItem('customsteps:' + site.id) || '[]'); } catch {}
      list.push(newStep);
      localStorage.setItem('customsteps:' + site.id, JSON.stringify(list));
      savePeriodPatch(site, periodPatch);
      stepSheet.classList.remove('open');
      showToast(`'${trade}' 공정을 추가했어요.${periodNote}`);
      render();
      return;
    }
    const payload = {
      status: editingStatus,
      worker: document.getElementById('stWorker').value.trim() || stepObj.worker,
      date: document.getElementById('stDate').value.trim() || '미정',
      days: Number(document.getElementById('stDays').value) || 0,
      rate: rateVal,
      memo: document.getElementById('stMemo').value.trim(),
      updatedAt: Date.now()
    };
    if (stepObj && stepObj.cid) {
      let list = [];
      try { list = JSON.parse(localStorage.getItem('customsteps:' + site.id) || '[]'); } catch {}
      const ci = list.findIndex(x => x.cid === stepObj.cid);
      if (ci >= 0) {
        list[ci] = { ...list[ci], ...payload };
        localStorage.setItem('customsteps:' + site.id, JSON.stringify(list));
      }
    } else {
      const saveIdx = (stepObj && stepObj.origIdx !== undefined) ? stepObj.origIdx : idx;
      localStorage.setItem(`step:${site.id}:${saveIdx}`, JSON.stringify(payload));
    }
    if (stepObj && stepObj._workerJobId) mirrorStatusToWorkerJob(stepObj._workerJobId, editingStatus);
    savePeriodPatch(site, periodPatch);
    stepSheet.classList.remove('open');
    showToast(`${stepObj.trade} 공정을 저장했어요.${periodNote}`);
    render();
  });
  document.getElementById('deleteStepBtn').addEventListener('click', () => {
    document.getElementById('deleteStepConfirm').style.display = 'flex';
  });
  document.getElementById('deleteStepCancelBtn').addEventListener('click', () => {
    document.getElementById('deleteStepConfirm').style.display = 'none';
  });
  document.getElementById('deleteStepConfirmBtn').addEventListener('click', () => {
    if (!editingRef || editingRef.mode !== 'edit') return;
    const { site, idx, stepObj } = editingRef;
    if (stepObj && stepObj.cid) {
      let list = [];
      try { list = JSON.parse(localStorage.getItem('customsteps:' + site.id) || '[]'); } catch {}
      list = list.filter(x => x.cid !== stepObj.cid);
      localStorage.setItem('customsteps:' + site.id, JSON.stringify(list));
    } else {
      const delIdx = (stepObj && stepObj.origIdx !== undefined) ? stepObj.origIdx : idx;
      let dels = [];
      try { dels = JSON.parse(localStorage.getItem('deletedsteps:' + site.id) || '[]'); } catch {}
      if (!dels.includes(delIdx)) dels.push(delIdx);
      localStorage.setItem('deletedsteps:' + site.id, JSON.stringify(dels));
    }
    stepSheet.classList.remove('open');
    showToast(`'${stepObj.trade}' 공정을 삭제했어요.`);
    render();
  });
  document.getElementById('copyWorkerMsg').addEventListener('click', () => {
    if (!editingRef) return;
    const { site, idx } = editingRef;
    const trade = site.steps[idx].trade;
    const worker = document.getElementById('stWorker').value.trim() || site.steps[idx].worker;
    const date = document.getElementById('stDate').value.trim() || '미정';
    const memo = document.getElementById('stMemo').value.trim();
    const addr = (typeof getSiteGeo === 'function' ? (getSiteGeo(site)?.address || '') : '') || site.address || '';
    const text = `[밀리미터제이케이] ${worker}님 안녕하세요.\n현장: ${site.name}${addr ? `\n주소: ${addr}` : ''}\n공정: ${trade}\n예정일: ${date}${memo ? `\n전달사항: ${memo}` : ''}\n일정 괜찮으시면 확인/준비 부탁드립니다!`;
    const box = document.getElementById('copyPreviewBox');
    const ta = document.getElementById('copyPreviewText');
    ta.value = text;
    box.style.display = 'flex';
    if (typeof navigator !== 'undefined' && navigator.share) {
      navigator.share({ title: `${site.name} · ${trade} 안내`, text }).catch(() => {
        ta.focus();
        ta.select();
      });
    } else {
      ta.focus();
      ta.select();
      showToast('문구를 길게 눌러 복사해 카톡·문자에 붙여 넣어 주세요.');
    }
  });

  // Add site sheet
  const addSheet = document.getElementById('addSheet');
  (function bindNewSitePayments() {
    const typeInput = document.getElementById('newSiteType');
    const typePills = document.getElementById('newSiteTypePills');
    if (typePills && typeInput) {
      typePills.querySelectorAll('.status-pill-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          typePills.querySelectorAll('.status-pill-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          typeInput.value = btn.dataset.val || 'store';
        });
      });
    }
    const newPhoneEl = document.getElementById('newCustomerPhone');
    if (newPhoneEl) {
      newPhoneEl.addEventListener('input', () => {
        const d = String(newPhoneEl.value || '').replace(/\D/g, '').slice(0, 11);
        let f = d;
        if (d.startsWith('02')) {
          if (d.length > 5 && d.length <= 9) f = `${d.slice(0,2)}-${d.slice(2,5)}-${d.slice(5)}`;
          else if (d.length > 9) f = `${d.slice(0,2)}-${d.slice(2,6)}-${d.slice(6)}`;
          else if (d.length > 2) f = `${d.slice(0,2)}-${d.slice(2)}`;
        } else {
          if (d.length > 7) f = `${d.slice(0,3)}-${d.slice(3,7)}-${d.slice(7)}`;
          else if (d.length > 3) f = `${d.slice(0,3)}-${d.slice(3)}`;
        }
        if (newPhoneEl.value !== f) newPhoneEl.value = f;
      });
    }
    const totalEl = document.getElementById('newAmount');
    const depEl = document.getElementById('newDeposit');
    const midEl = document.getElementById('newMidPay');
    const balEl = document.getElementById('newBalance');
    const depLbl = document.getElementById('newDepositLabel');
    const midLbl = document.getElementById('newMidPayLabel');
    const balLbl = document.getElementById('newBalanceLabel');
    if (!totalEl || !depEl || !midEl || !balEl) return;
    const setFmt = (el, n) => { el.value = n > 0 ? fmtNumInput(String(Math.round(n))) : (n === 0 ? '0' : ''); };
    const updLbl = (total, dep, mid, bal) => {
      if (!depLbl || !midLbl || !balLbl) return;
      if (total > 0) {
        depLbl.textContent = `계약금 (${Math.round((dep / total) * 100)}%, 원)`;
        midLbl.textContent = `중도금 (${Math.round((mid / total) * 100)}%, 원)`;
        balLbl.textContent = `잔금 (${Math.round((bal / total) * 100)}%, 원)`;
      } else {
        depLbl.textContent = '계약금 (50%, 원)';
        midLbl.textContent = '중도금 (40%, 원)';
        balLbl.textContent = '잔금 (10%, 원)';
      }
    };
    totalEl.addEventListener('input', () => {
      const total = parseNumInput(totalEl.value);
      totalEl.value = total > 0 ? fmtNumInput(String(total)) : '';
      const dep = Math.round(total * 0.5);
      const mid = Math.round(total * 0.4);
      const bal = Math.max(0, total - dep - mid);
      setFmt(depEl, dep);
      setFmt(midEl, mid);
      setFmt(balEl, bal);
      updLbl(total, dep, mid, bal);
    });
    [depEl, midEl].forEach(el => {
      el.addEventListener('input', () => {
        el.value = fmtNumInput(el.value);
        const total = parseNumInput(totalEl.value);
        const dep = parseNumInput(depEl.value);
        const mid = parseNumInput(midEl.value);
        const bal = Math.max(0, total - dep - mid);
        setFmt(balEl, bal);
        updLbl(total, dep, mid, bal);
      });
    });
    balEl.addEventListener('input', () => {
      balEl.value = fmtNumInput(balEl.value);
      const total = parseNumInput(totalEl.value);
      const dep = parseNumInput(depEl.value);
      const bal = parseNumInput(balEl.value);
      const mid = Math.max(0, total - dep - bal);
      setFmt(midEl, mid);
      updLbl(total, dep, mid, bal);
    });
  })();
  document.getElementById('openAddBtn').addEventListener('click', () => addSheet.classList.add('open'));
  document.getElementById('closeAddSheet').addEventListener('click', () => addSheet.classList.remove('open'));
  addSheet.addEventListener('click', e => { if (e.target === addSheet) addSheet.classList.remove('open'); });
  document.getElementById('createSiteBtn').addEventListener('click', () => {
    const name = document.getElementById('newName').value.trim();
    if (!name) { showToast('공사명을 입력해 주세요.'); return; }
    const id = 'c-' + Date.now();
    const shortName = (document.getElementById('newShortName')?.value || '').trim();
    const company = (document.getElementById('newCompany')?.value || '').trim();
    const brand = company || '기타';
    const customerName = (document.getElementById('newCustomer')?.value || '').trim();
    const customerPhone = (document.getElementById('newCustomerPhone')?.value || '').trim();
    const manager = document.getElementById('newManager').value.trim() || '정인용 실장';
    const status = document.getElementById('newStatus').value;
    const newS = document.getElementById('newStartDate').value;
    const newE = document.getElementById('newEndDate').value;
    const yearMatch = (newS || newE || '').match(/20\d{2}/);
    const year = yearMatch ? Number(yearMatch[0]) : 2026;
    let builtSteps;
    let period;
    const siteType = (document.getElementById('newSiteType')?.value || 'store');
    const APT_STEPS = [
      ['철거', 2], ['설비', 2], ['전기', 2], ['창호', 1], ['설비', 1],
      ['목공', 4], ['바닥샌딩', 1], ['타일양중', 1], ['타일', 2], ['메지', 1],
      ['필름', 2], ['가구', 2], ['대리석', 1], ['마루', 1], ['보양', 1],
      ['탄성코트', 1], ['도배', 2], ['조명', 2], ['마감', 3], ['청소', 1]
    ];
    const fmtMD = (dt) => `${dt.getMonth() + 1}/${dt.getDate()}`;
    const fmtRange = (a, b) => a.getTime() === b.getTime() ? fmtMD(a) : `${fmtMD(a)}~${fmtMD(b)}`;
    function buildStepsByType(type, sIso, eIso) {
      if (type === 'office' || type === 'partial') {
        if (!sIso) {
          return [
            { trade: '공사시작', worker: '관리팀', date: '미정', days: 1, rate: 0, status: 'wait', memo: '' },
            { trade: '마감', worker: '마감팀', date: '미정', days: 1, rate: 0, status: 'wait', memo: '' }
          ];
        }
        const sd = new Date(sIso + 'T00:00:00');
        const ed = eIso ? new Date(eIso + 'T00:00:00') : sd;
        return [
          { trade: '공사시작', worker: '관리팀', date: fmtMD(sd), days: 1, rate: 0, status: 'wait', memo: '' },
          { trade: '마감', worker: '마감팀', date: fmtMD(ed), days: 1, rate: 0, status: 'wait', memo: '' }
        ];
      }
      if (type === 'apt') {
        if (!sIso) {
          return APT_STEPS.map(([t, d]) => ({ trade: t, worker: t + '팀', date: '미정', days: d, rate: 300000, status: 'wait', memo: '' }));
        }
        const sd = new Date(sIso + 'T00:00:00');
        const ed = eIso ? new Date(eIso + 'T00:00:00') : new Date(sd.getTime() + 31 * 86400000);
        const totalDays = Math.max(1, Math.round((ed - sd) / 86400000) + 1);
        const nonEndSteps = APT_STEPS.filter(([t]) => t !== '마감');
        const steps = [];
        let cursor = 0;
        const maxBeforeEnd = Math.max(0, totalDays - 1);
        for (const [t, d] of APT_STEPS) {
          if (t === '마감') {
            const endDt = new Date(ed.getTime());
            steps.push({ trade: '마감', worker: '마감팀', date: fmtMD(endDt), days: 1, rate: 300000, status: 'wait', memo: '' });
            continue;
          }
          if (cursor >= maxBeforeEnd) continue;
          const take = Math.min(d, maxBeforeEnd - cursor);
          if (take <= 0) continue;
          const a = new Date(sd.getTime() + cursor * 86400000);
          const b = new Date(sd.getTime() + (cursor + take - 1) * 86400000);
          steps.push({ trade: t, worker: t + '팀', date: fmtRange(a, b), days: take, rate: 300000, status: 'wait', memo: '' });
          cursor += take;
        }
        return steps;
      }
      // store (default 9 steps)
      if (!sIso) {
        return DEFAULT_TRADES.map(t => ({ trade: t, worker: t + '팀', date: '미정', days: 1, rate: 300000, status: 'wait', memo: '' }));
      }
      const sd = new Date(sIso + 'T00:00:00');
      const ed = eIso ? new Date(eIso + 'T00:00:00') : new Date(sd.getTime() + 19 * 86400000);
      const rawSteps = make20DaySteps(sd.getMonth() + 1, sd.getDate(), DEFAULT_TRADES.map(() => 'wait'));
      const totalDays = Math.max(1, Math.round((ed - sd) / 86400000) + 1);
      // 기본 20일 일정보다 짧은 공사는 마감 전 공정들을 비율대로 줄여 종료일 안에 넣는다(겹치는 날은 층으로 쌓인다).
      const beforeEnd = rawSteps.slice(0, -1);
      const baseDays = beforeEnd.reduce((sum, st) => sum + st.days, 0);
      const room = Math.max(1, totalDays - 1);
      if (room < baseDays) {
        let used = 0;
        beforeEnd.forEach(st => {
          const from = Math.floor(used * room / baseDays);
          used += st.days;
          const to = Math.max(from, Math.floor(used * room / baseDays) - 1);
          const day = n => new Date(sd.getFullYear(), sd.getMonth(), sd.getDate() + n);
          st.date = fmtRange(day(from), day(to));
          st.days = to - from + 1;
        });
      }
      if (rawSteps.length && totalDays >= 1) {
        // Always ensure 마감 sits on the ending date
        const last = rawSteps[rawSteps.length - 1];
        if (last && last.trade === '마감') {
          last.date = fmtMD(ed);
          last.days = 1;
        }
      }
      return rawSteps;
    }
    if (newS) {
      const sDate = new Date(newS + 'T00:00:00');
      const defaultSpan = siteType === 'apt' ? 31 : 19;
      const eDate = newE ? new Date(newE + 'T00:00:00') : new Date(sDate.getTime() + defaultSpan * 86400000);
      const eIso = `${eDate.getFullYear()}-${String(eDate.getMonth()+1).padStart(2,'0')}-${String(eDate.getDate()).padStart(2,'0')}`;
      period = formatPeriodFromDates(newS, eIso);
      builtSteps = buildStepsByType(siteType, newS, eIso);
    } else {
      period = formatPeriodFromDates(newS, newE);
      builtSteps = buildStepsByType(siteType, '', '');
    }
    const baseAddr = document.getElementById('newAddress').value.trim();
    const detailAddr = (document.getElementById('newAddressDetail')?.value || '').trim();
    const address = detailAddr ? `${baseAddr} ${detailAddr}` : baseAddr;
    const totalAmount = parseNumInput(document.getElementById('newAmount').value);
    const depInput = document.getElementById('newDeposit');
    const midInput = document.getElementById('newMidPay');
    const balInput = document.getElementById('newBalance');
    const deposit = depInput && depInput.value !== '' ? parseNumInput(depInput.value) : Math.round(totalAmount * 0.5);
    const midPay = midInput && midInput.value !== '' ? parseNumInput(midInput.value) : Math.round(totalAmount * 0.4);
    const balance = balInput && balInput.value !== '' ? parseNumInput(balInput.value) : Math.max(0, totalAmount - deposit - midPay);
    const newSite = {
      id, name, shortName, company, brand, customerName, customerPhone, siteType, year, status, manager, period,
      totalAmount,
      deposit,
      midPay,
      balance,
      address,
      paidStage: status === 'pre' ? '계약 전' : '등록 완료',
      note: '',
      steps: builtSteps
    };
    const ids = JSON.parse(localStorage.getItem(CUSTOM_IDS_KEY) || '[]');
    ids.unshift(id);
    localStorage.setItem(CUSTOM_IDS_KEY, JSON.stringify(ids));
    localStorage.setItem('site:' + id, JSON.stringify(newSite));
    document.getElementById('newName').value = '';
    const newShortEl = document.getElementById('newShortName');
    if (newShortEl) newShortEl.value = '';
    const newCompanyEl = document.getElementById('newCompany');
    if (newCompanyEl) newCompanyEl.value = '';
    const newCustomerEl = document.getElementById('newCustomer');
    if (newCustomerEl) newCustomerEl.value = '';
    const newCustomerPhoneEl = document.getElementById('newCustomerPhone');
    if (newCustomerPhoneEl) newCustomerPhoneEl.value = '';
    const newDepEl = document.getElementById('newDeposit');
    if (newDepEl) newDepEl.value = '';
    const newMidEl = document.getElementById('newMidPay');
    if (newMidEl) newMidEl.value = '';
    const newBalEl = document.getElementById('newBalance');
    if (newBalEl) newBalEl.value = '';
    const dL = document.getElementById('newDepositLabel'); if (dL) dL.textContent = '계약금 (50%, 원)';
    const mL = document.getElementById('newMidPayLabel'); if (mL) mL.textContent = '중도금 (40%, 원)';
    const bL = document.getElementById('newBalanceLabel'); if (bL) bL.textContent = '잔금 (10%, 원)';
    document.getElementById('newStartDate').value = '';
    document.getElementById('newEndDate').value = '';
    updatePeriodPreview('newStartDate', 'newEndDate', 'newPeriodPreview');
    document.getElementById('newAddress').value = '';
    const newAddrDetailEl = document.getElementById('newAddressDetail');
    if (newAddrDetailEl) newAddrDetailEl.value = '';
    document.getElementById('newAmount').value = '';
    addSheet.classList.remove('open');
    if (status === 'pre' && newS) {
      ganttYear = year;
      sessionStorage.setItem('mm_gantt_year', String(ganttYear));
      const sd = new Date(newS + 'T00:00:00');
      const doy = Math.round((sd - new Date(year, 0, 1)) / 86400000);
      pendingGanttScroll = Math.max(0, (doy - 1) * GANTT_CELL_W);
      activeTab = 'calendar';
      selectedSiteId = null;
      showToast(`'${name}' 계약 전 테두리 일정으로 ${year}년 공정표에 올렸어요.`);
    } else {
      activeTab = 'sites';
      selectedSiteId = id;
      showToast(`'${name}' 현장을 등록했어요.`);
    }
    render();
  });

  let inlineEditSiteId = null;

  const BASE_CLAIMS = [
    {
      id: 'clm-baekseok-elec',
      worker: '진영전기',
      site: '우지커피 백석점',
      trade: '전기',
      workDate: '11/6~11/7 (2일)',
      requestedAt: '2026.11.08',
      amount: 600000,
      memo: '배관·배선 작업 완료분 청구드립니다.'
    },
    {
      id: 'clm-jeongbal-wood',
      worker: '목공 김팀장',
      site: '우지커피 정발점',
      trade: '목공',
      workDate: '11/11~11/14 (4일)',
      requestedAt: '2026.11.15',
      amount: 1280000,
      memo: '카운터·벽체 목공 완료 청구'
    }
  ];

  // 상태 필터(전체·완료·대기)와 공정 필터(⋯)는 서로 독립적으로 동작한다.
  // 공정이 선택되면 상태 필터는 무시되고 그 공정의 완료·대기 청구가 모두 보인다.
  let claimFilter = 'all'; // 'all' | 'pending' | 'paid'
  let claimTradeFilter = ''; // '' = 전체 공정, 그 외에는 공정명
  let claimTradeOpen = false; // 공정 선택 줄 펼침 여부

  // ── 시공팀(작업자) 앱에서 보낸 실제 청구('worker_claim:<claimId>') 읽기 ──
  // worker/sync.js · auth.js가 workspaces/{ownerId}/data/main의 kv로 함께 동기화하는
  // localStorage 값을 모두 모아 메인 앱 청구 카드와 같은 모양으로 돌려준다.
  function getWorkerClaims() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf('worker_claim:') !== 0) continue;
      let p = null;
      try { p = JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { p = null; }
      if (!p || typeof p !== 'object') continue;
      const id = String(p.id || k.slice('worker_claim:'.length));
      out.push({
        id,
        worker: String(p.workerName || p.worker || '시공팀'),
        workerUid: String(p.workerUid || ''),
        site: String(p.site || ''),
        trade: String(p.trade || ''),
        jobId: String(p.jobId || ''),
        workDate: String(p.workDate || (p.days ? (p.days + '일') : '')),
        requestedAt: String(p.requestedAt || ''),
        requestedIso: String(p.requestedIso || ''),
        amount: Number(p.amount) || 0,
        memo: String(p.note || p.memo || ''),
        bankAccount: String(p.bankAccount || ''),
        days: Number(p.days) || 0,
        fromWorker: true
      });
    }
    // 최신 요청이 맨 위: requestedIso 내림차순(없으면 requestedAt로 비교)
    out.sort((a, b) => {
      const ta = Date.parse(a.requestedIso) || Date.parse(String(a.requestedAt || '').replace(/\./g, '-')) || 0;
      const tb = Date.parse(b.requestedIso) || Date.parse(String(b.requestedAt || '').replace(/\./g, '-')) || 0;
      return tb - ta;
    });
    return out;
  }

  // 청구 목록 전체 = 실제 시공팀 청구(최신순).
  // 실제 청구가 있거나 로그인 상태이면 예시 청구(BASE_CLAIMS)를 합치지 않는다.
  // (예시 데이터로 배지·합계가 부풀려지지 않게 분리. 비로그인 화면 미리보기에서만 예시를 보여 준다.)
  function getAllClaims() {
    const real = getWorkerClaims();
    if (real.length) return real;
    if (window.MM_AUTH_ACTIVE) return [];
    return BASE_CLAIMS.slice();
  }

  // 청구 창 공정 필터(⋯)에 보여 줄 공정: 기본·커스텀 표시 공정 전체(삭제한 기본 공정 제외).
  // 이미 청구 내역에 남아 있는 공정(삭제된 기본 공정 포함)은 빠지지 않도록 뒤에 덧붙인다.
  // 순서: 기본 공정 -> 추가 커스텀 공정 -> 청구에만 남은 기타 공정 (중복 없이)
  function getClaimTrades() {
    const seen = new Set();
    const list = [];
    getVisibleTrades().forEach(item => {
      const t = ((item && item.name) || '').trim();
      if (t && !seen.has(t)) { seen.add(t); list.push(t); }
    });
    getAllClaims().forEach(c => {
      const t = (c.trade || '').trim();
      if (t && !seen.has(t)) { seen.add(t); list.push(t); }
    });
    return list;
  }

  function isClaimPaid(id) {
    return localStorage.getItem('bill_claim_paid:' + id) === '1';
  }

  // 되돌림(대기)도 키를 지우지 않고 '0'으로 남긴다.
  // removeItem으로 지우면 작업공간 동기화(auth.js)의 setDoc({ kv }, { merge: true })가
  // Firestore에서 옛 '1' 키를 지우지 못해, onSnapshot이 곧바로 '1'을 localStorage에 되살린다.
  // 그 결과 여러 건을 '지급 대기'로 바꿔도 마지막 한 건만 남고 앞의 건이 빠지는 것처럼 보였다.
  function setClaimPaid(id, paid) {
    localStorage.setItem('bill_claim_paid:' + id, paid ? '1' : '0');
  }

  function updateClaimBadge() {
    const pending = getAllClaims().filter(c => !isClaimPaid(c.id)).length;
    const badge = document.getElementById('claimBadge');
    if (!badge) return;
    badge.textContent = String(pending);
    badge.classList.toggle('zero', pending === 0);
  }

  function renderClaimsSheet() {
    const listEl = document.getElementById('claimsList');
    const filterEl = document.getElementById('claimsFilterBar');
    const tradeEl = document.getElementById('claimsTradeBar');
    const tradeToggle = document.getElementById('claimsTradeToggle');
    if (!listEl) return;
    const allClaims = getAllClaims();
    const paidList = allClaims.filter(c => isClaimPaid(c.id));
    const pendingList = allClaims.filter(c => !isClaimPaid(c.id));
    const counts = { all: allClaims.length, pending: pendingList.length, paid: paidList.length };

    // 공정 선택 줄: 기본·커스텀 공정 전체 (완료·대기 상관없이, 점 3개 버튼으로 여닫음)
    const trades = getClaimTrades();
    if (claimTradeFilter && !trades.includes(claimTradeFilter)) claimTradeFilter = '';
    const tradeSelected = !!claimTradeFilter;

    if (filterEl) {
      filterEl.querySelectorAll('[data-claim-filter]').forEach(btn => {
        const key = btn.dataset.claimFilter;
        // 공정 필터가 켜져 있으면 상태 필터(전체·완료·대기)는 모두 비활성(회색)으로 보여 준다
        const active = !tradeSelected && key === claimFilter;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        const cnt = btn.querySelector('.claim-filter-count');
        if (cnt) cnt.textContent = String(counts[key] ?? 0);
      });
    }

    // '전체 공정' 버튼은 두지 않는다. 선택한 공정을 다시 누르면 해제되어 전체 공정이 보인다.
    if (tradeEl) {
      const opts = trades.map(t => ({ value: t, label: t }));
      tradeEl.innerHTML = opts.map(o => {
        const active = claimTradeFilter === o.value;
        return `<button type="button" class="claim-trade-btn${active ? ' active' : ''}" data-claim-trade="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}">${esc(o.label)}</button>`;
      }).join('');
      tradeEl.classList.toggle('open', claimTradeOpen);
      tradeEl.setAttribute('aria-hidden', claimTradeOpen ? 'false' : 'true');
    }
    if (tradeToggle) {
      const on = claimTradeOpen || tradeSelected;
      tradeToggle.classList.toggle('active', on);
      tradeToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      tradeToggle.setAttribute('aria-expanded', claimTradeOpen ? 'true' : 'false');
    }

    // 공정이 선택되어 있으면 상태와 무관하게 그 공정의 완료·대기 청구를 모두 보여 주고,
    // 아니면 선택된 상태 필터(전체·완료·대기)의 모든 공정 청구를 보여 준다.
    const items = allClaims.filter(c => {
      if (tradeSelected) return (c.trade || '').trim() === claimTradeFilter;
      const paid = isClaimPaid(c.id);
      if (claimFilter === 'pending' && paid) return false;
      if (claimFilter === 'paid' && !paid) return false;
      return true;
    });
    listEl.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'claim-empty';
      empty.textContent = tradeSelected
        ? `'${claimTradeFilter}' 공정의 청구가 없어요.`
        : claimFilter === 'pending' ? '지급 대기 중인 청구가 없어요.' : claimFilter === 'paid' ? '지급 완료된 청구가 없어요.' : '청구 내역이 없어요.';
      listEl.appendChild(empty);
      return;
    }

    items.forEach(c => {
      const paid = isClaimPaid(c.id);
      const item = document.createElement('div');
      item.className = 'claim-item' + (paid ? ' paid' : '');
      item.dataset.claimId = c.id;
      item.innerHTML = `
        <div class="claim-top">
          <span class="claim-who">${esc(c.worker)} · ${esc(c.trade)}</span>
          <span class="claim-amt">${won(c.amount)}</span>
        </div>
        <div class="claim-meta">${esc(c.site)} · 작업일 ${esc(c.workDate || '-')}<br>요청일 ${esc(c.requestedAt)}${c.bankAccount ? `<br>입금 계좌: ${esc(c.bankAccount)}` : ''}</div>
        <div class="claim-detail-row">
          <div class="claim-meta">${c.memo ? esc(c.memo) : ''}</div>
          <button class="claim-pay-toggle ${paid ? 'paid' : 'pending'}" type="button" aria-pressed="${paid ? 'true' : 'false'}" aria-label="${esc(c.worker)} 청구 지급 상태 바꾸기">${paid ? '지급 완료' : '지급 대기'}</button>
        </div>
      `;
      item.querySelector('button').addEventListener('click', () => {
        if (paid) {
          setClaimPaid(c.id, false);
          showToast(`${c.worker} 청구를 '지급 대기'로 되돌렸어요.`);
        } else {
          setClaimPaid(c.id, true);
          showToast(`${c.worker} ${won(c.amount)} 지급 완료 처리했어요.`);
        }
        updateClaimBadge();
        renderClaimsSheet();
      });
      listEl.appendChild(item);
    });
  }

  const claimsSheet = document.getElementById('claimsSheet');
  const claimsFilterBar = document.getElementById('claimsFilterBar');
  const claimsTradeBar = document.getElementById('claimsTradeBar');
  const claimsTradeToggle = document.getElementById('claimsTradeToggle');
  if (claimsFilterBar) {
    claimsFilterBar.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-claim-filter]') : null;
      if (!btn) return;
      // 상태 필터를 누르면 공정 필터를 해제하고 해당 상태의 모든 공정 청구를 보여 준다
      claimFilter = btn.dataset.claimFilter || 'all';
      claimTradeFilter = '';
      claimTradeOpen = false;
      renderClaimsSheet();
    });
  }
  if (claimsTradeToggle) {
    claimsTradeToggle.addEventListener('click', () => {
      claimTradeOpen = !claimTradeOpen;
      renderClaimsSheet();
    });
  }
  if (claimsTradeBar) {
    claimsTradeBar.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-claim-trade]') : null;
      if (!btn) return;
      const val = btn.dataset.claimTrade || '';
      // 이미 선택된 공정을 다시 누르면 해제되어 전체(전체 상태)로 복귀한다
      if (claimTradeFilter === val) {
        claimTradeFilter = '';
        claimFilter = 'all';
      } else {
        claimTradeFilter = val;
      }
      renderClaimsSheet();
    });
  }
  document.getElementById('openClaimsBtn').addEventListener('click', () => {
    claimFilter = 'all';
    claimTradeFilter = '';
    claimTradeOpen = false;
    renderClaimsSheet();
    claimsSheet.classList.add('open');
  });
  document.getElementById('closeClaimsSheet').addEventListener('click', () => claimsSheet.classList.remove('open'));
  claimsSheet.addEventListener('click', e => { if (e.target === claimsSheet) claimsSheet.classList.remove('open'); });
  // 다른 탭·Firestore 스냅샷(시공팀 앱에서 올라온 청구·지급 상태, 가입 직원 명단·시트에서 가져온 메모)이 반영되면
  // 청구 배지·열린 청구 창·공정표를 즉시 다시 그린다.
  window.addEventListener('storage', () => {
    try {
      updateClaimBadge();
      if (claimsSheet && claimsSheet.classList.contains('open')) renderClaimsSheet();
      refreshGanttIfChanged();
    } catch (_) {}
  });
  window.addEventListener('mm-staff-changed', () => {
    try { refreshGanttIfChanged(); } catch (_) {}
  });
  // Gantt "비고" memo sheet
  const GANTT_MEMOS_KEY = 'gantt_memos';
  const MEMO_COLORS = CUSTOM_COLOR_PALETTE;
  const NO_COLOR = 'none';
  // 색 고르기 줄: 맨 앞에 '글씨만'(색 없음) 버튼을 두고, 그 뒤에 색 동그라미를 둔다.
  function colorChoiceButtonsHtml(colors, current, attr) {
    const cur = String(current || NO_COLOR).toLowerCase();
    const noneBtn = `<button class="color-dot-btn color-none-btn ${cur === NO_COLOR ? 'active' : ''}" type="button" data-${attr}="none" aria-label="글씨만 (색 없음)" title="글씨만 (색 없음)">글씨만</button>`;
    return noneBtn + colors.map(c => `<button class="color-dot-btn ${c.toLowerCase()===cur?'active':''}" type="button" data-${attr}="${c}" style="background:${c};" aria-label="색상 ${c}" title="색상 ${c}"></button>`).join('');
  }
  let editingMemoId = null;
  let editingMemoColor = NO_COLOR;
  let editingMemoColorExplicit = false;
  let editingMemoColorTouched = false;
  function getGanttMemos() {
    try {
      const raw = localStorage.getItem(GANTT_MEMOS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }
  function saveGanttMemos(list) {
    localStorage.setItem(GANTT_MEMOS_KEY, JSON.stringify(list));
  }
  const memoSheet = document.getElementById('memoSheet');
  function renderMemoColors() {
    const row = document.getElementById('memoColorRow');
    if (!row) return;
    row.innerHTML = colorChoiceButtonsHtml(MEMO_COLORS, editingMemoColor, 'mc');
    row.querySelectorAll('[data-mc]').forEach(b => {
      b.addEventListener('click', () => {
        editingMemoColor = b.dataset.mc;
        editingMemoColorTouched = true;
        renderMemoColors();
      });
    });
  }
  // 담당자 선택 칸: 직원 줄 + 결제일 · 설계팀 + 비고(같은 순서).
  // 이미 저장된 메모가 아직 가입하지 않은 이름이면 그 이름을 임시 항목으로 남겨 고쳐 저장해도 이름이 사라지지 않게 한다.
  function populateMemoOwnerOptions(currentOwner) {
    const sel = document.getElementById('memoOwner');
    if (!sel) return;
    const names = getStaffRoster().map(s => s.name);
    const cur = String(currentOwner || '').trim();
    const isFixed = isFixedMemoRow(cur);
    const extra = (cur && !isFixed && names.indexOf(cur) < 0) ? cur : '';
    let html = names.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
    if (extra) html += `<option value="${escHtml(extra)}">${escHtml(extra)} (미가입 · 비고 줄에 표시)</option>`;
    html += FIXED_MEMO_ROWS.map(k => `<option value="${escHtml(k)}">${escHtml(k)}</option>`).join('');
    html += `<option value="${MEMO_ROW_KEY}">${MEMO_ROW_KEY} (할 일·메모)</option>`;
    sel.innerHTML = html;
    sel.value = (cur && (names.indexOf(cur) >= 0 || isFixed || cur === extra)) ? cur : MEMO_ROW_KEY;
  }
  // 공정표에서 직원·결제일·설계팀·비고 칸을 누르면 뜨는 창: 그날 일정의 전체 글씨 + 수정 · 일정 추가 · 닫기(줄 수 제한 없음)
  const memoDaySheet = document.getElementById('memoDaySheet');
  const closeMemoDaySheet = () => memoDaySheet.classList.remove('open');
  // 날짜 창에서 수정·추가로 들어갔으면 저장·삭제 뒤 그 날짜 창으로 돌아와 이어서 넣을 수 있게 한다.
  let memoReturnDay = null;
  function reopenMemoDay(owner, start, end) {
    const back = memoReturnDay;
    memoReturnDay = null;
    if (!back) return;
    const rowKey = !owner ? back.rowKey : (memoDayOpeners[owner] ? owner : MEMO_ROW_KEY);
    const iso = !start || (start <= back.dateIso && back.dateIso <= end) ? back.dateIso : start;
    if (memoDayOpeners[rowKey]) memoDayOpeners[rowKey](iso);
  }
  function openMemoDaySheet(rowKey, dateIso, items) {
    const [y, m, d] = dateIso.split('-').map(Number);
    const dow = ['일','월','화','수','목','금','토'][new Date(y, m - 1, d).getDay()];
    document.getElementById('memoDayTitle').textContent = rowKey;
    document.getElementById('memoDayDate').textContent = `${m}월 ${d}일 (${dow})`;
    const list = document.getElementById('memoDayList');
    list.innerHTML = '';
    const openEditor = (mm, owner) => { closeMemoDaySheet(); openMemoSheet(mm, owner, dateIso); memoReturnDay = { rowKey, dateIso }; };
    const md = iso => iso.split('-').slice(1).map(Number).join('/');
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'memo-day-slot';
      const txt = document.createElement('div');
      txt.className = 'memo-day-text';
      txt.textContent = item.text;
      const start = item.mm.start || '', end = item.mm.end || start;
      const memo = String(item.mm.memo || '').trim();
      const subText = [start && end !== start ? `${md(start)} ~ ${md(end)}` : '', /^시트 줄:/.test(memo) ? '' : memo].filter(Boolean).join(' · ');
      if (subText) {
        const sub = document.createElement('div');
        sub.className = 'memo-day-sub';
        sub.textContent = subText;
        txt.appendChild(sub);
      }
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn memo-day-edit';
      edit.textContent = '수정';
      edit.setAttribute('aria-label', `${item.text} 수정`);
      edit.addEventListener('click', () => openEditor(item.mm, item.owner));
      row.append(txt, edit);
      list.appendChild(row);
    });
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'memo-day-slot is-empty';
      empty.textContent = '아직 일정이 없어요.';
      list.appendChild(empty);
    }
    document.getElementById('memoDayAddBtn').onclick = () => openEditor(null, rowKey);
    memoDaySheet.classList.add('open');
  }
  document.getElementById('memoDayCloseBtn').addEventListener('click', closeMemoDaySheet);
  memoDaySheet.addEventListener('click', e => { if (e.target === memoDaySheet) closeMemoDaySheet(); });
  function openMemoSheet(mm, presetOwner, presetDate) {
    memoReturnDay = null;
    const n = new Date();
    const p2 = x => String(x).padStart(2, '0');
    const todayIso = presetDate || `${n.getFullYear()}-${p2(n.getMonth()+1)}-${p2(n.getDate())}`;
    const meta = mm ? resolveMemoMeta(mm) : null;
    const owner = meta ? meta.owner : (presetOwner || MEMO_ROW_KEY);
    editingMemoId = mm ? mm.id : null;
    // 새 일정은 '글씨만'이 기본. 이미 저장된 일정에 직접 고른 색(mm.colorExplicit)이 있을 때만 그 색을 골라 둔다.
    const memoHasExplicit = !!(mm && mm.colorExplicit === true && mm.color && mm.color !== 'none');
    editingMemoColor = memoHasExplicit ? mm.color : NO_COLOR;
    editingMemoColorExplicit = !!(mm && mm.colorExplicit === true);
    editingMemoColorTouched = false;
    populateMemoOwnerOptions(owner);
    document.getElementById('memoSheetTitle').textContent = mm ? `${owner} 일정 수정` : `${owner} 일정 추가`;
    document.getElementById('memoOwner').value = owner;
    document.getElementById('memoTitle').value = meta ? (meta.title || '') : '';
    document.getElementById('memoStart').value = mm ? (mm.start || todayIso) : todayIso;
    document.getElementById('memoEnd').value = mm ? (mm.end || mm.start || todayIso) : todayIso;
    // '시트 줄: …' 꼬리표는 예전 가져오기 표시용이라 수정 창에는 빈 칸으로 보여 준다.
    const metaMemo = meta ? String(meta.memo || '') : '';
    document.getElementById('memoDetail').value = /^시트 줄:/.test(metaMemo.trim()) ? '' : metaMemo;
    document.getElementById('memoDeleteBtn').style.display = mm ? 'inline-flex' : 'none';
    document.getElementById('memoDeleteConfirm').style.display = 'none';
    renderMemoColors();
    memoSheet.classList.add('open');
  }
  document.getElementById('closeMemoSheet').addEventListener('click', () => memoSheet.classList.remove('open'));
  memoSheet.addEventListener('click', e => { if (e.target === memoSheet) memoSheet.classList.remove('open'); });
  document.getElementById('memoSaveBtn').addEventListener('click', () => {
    const owner = document.getElementById('memoOwner').value || '비고';
    const title = document.getElementById('memoTitle').value.trim();
    const start = document.getElementById('memoStart').value;
    const end = document.getElementById('memoEnd').value || start;
    const memo = document.getElementById('memoDetail').value.trim();
    if (!title) { showToast('일정 내용을 입력해 주세요.'); return; }
    if (!start) { showToast('시작일을 골라 주세요.'); return; }
    const list = getGanttMemos();
    // 색을 직접 고르면(글씨만 포함) colorExplicit=true로 이 막대만의 색이 되고,
    // 아무것도 안 고르면 담당자의 기본(기본도 '글씨만'이면 글씨만)을 따른다.
    const memoColorExplicit = editingMemoColorExplicit || editingMemoColorTouched;
    const memoColor = editingMemoColor === NO_COLOR ? NO_COLOR : editingMemoColor;
    if (editingMemoId) {
      const idx = list.findIndex(x => x.id === editingMemoId);
      if (idx >= 0) list[idx] = { ...list[idx], owner, title, start, end: end < start ? start : end, color: memoColor, colorExplicit: memoColorExplicit, memo };
    } else {
      list.push({ id: 'gm-' + Date.now(), owner, title, start, end: end < start ? start : end, color: memoColor, colorExplicit: memoColorExplicit, memo });
    }
    saveGanttMemos(list);
    memoSheet.classList.remove('open');
    // 날짜 창으로 돌아가면 목록에 바로 보이므로, 아래쪽 버튼을 가리는 알림은 띄우지 않는다.
    if (!memoReturnDay) showToast(editingMemoId ? `'${owner} · ${title}' 일정을 수정했어요.` : `'${owner} · ${title}' 일정을 추가했어요.`);
    render();
    reopenMemoDay(owner, start, end < start ? start : end);
  });
  document.getElementById('memoDeleteBtn').addEventListener('click', () => {
    document.getElementById('memoDeleteConfirm').style.display = 'flex';
  });
  document.getElementById('memoDelCancelBtn').addEventListener('click', () => {
    document.getElementById('memoDeleteConfirm').style.display = 'none';
  });
  document.getElementById('memoDelConfirmBtn').addEventListener('click', () => {
    if (!editingMemoId) return;
    const list = getGanttMemos().filter(x => x.id !== editingMemoId);
    // 지운 표시를 남겨(모든 기기에 동기화) 구글 시트에 줄이 남아 있어도 다시 들어오지 않게 한다.
    localStorage.setItem('canceled:memo:' + editingMemoId, '1');
    saveGanttMemos(list);
    memoSheet.classList.remove('open');
    if (!memoReturnDay) showToast('비고 일정을 삭제했어요.');
    render();
    reopenMemoDay();
  });

  // Staff profile sheet (가입한 관리자·직원 줄에서 열림 — 직책·연락처·색은 staff_profile:<이름>에 저장)
  function escHtml(v) {
    return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));
  }
  function getStaffProfile(key, defColor) {
    const entry = getStaffRoster().find(s => s.name === key) || null;
    const rosterPos = (entry && entry.position) ? entry.position : '';
    const rosterPhone = (entry && entry.phone) ? entry.phone : '';
    const rosterEmail = (entry && entry.email) ? entry.email : '';
    try {
      const raw = localStorage.getItem('staff_profile:' + key);
      const parsed = raw ? JSON.parse(raw) : {};
      // 기본 일정 색상은 '글씨만'(none). 직원 정보 창에서 색을 직접 고른 colorExplicit만 그 색을 쓰고,
      // 예전에 자동으로 정해지던 색(parsed.color만 있고 colorExplicit 없음)은 글씨만으로 보여 준다.
      const explicit = !!(parsed.colorExplicit === true && parsed.color && parsed.color !== NO_COLOR);
      return {
        name: key,
        role: rosterPos || parsed.role || '',
        phone: rosterPhone || parsed.phone || '',
        email: rosterEmail || parsed.email || '',
        memo: parsed.memo || '',
        color: explicit ? parsed.color : NO_COLOR,
        colorExplicit: explicit
      };
    } catch {
      return { name: key, role: rosterPos, phone: rosterPhone, email: rosterEmail, memo: '', color: NO_COLOR, colorExplicit: false };
    }
  }
  function saveStaffProfile(key, data) {
    localStorage.setItem('staff_profile:' + key, JSON.stringify(data));
  }
  const staffSheet = document.getElementById('staffSheet');
  let editingStaffKey = null;
  let editingStaffColor = NO_COLOR;
  function renderStaffColors() {
    const row = document.getElementById('staffColorRow');
    if (!row) return;
    row.innerHTML = colorChoiceButtonsHtml(MEMO_COLORS, editingStaffColor, 'sc');
    row.querySelectorAll('[data-sc]').forEach(b => {
      b.addEventListener('click', () => { editingStaffColor = b.dataset.sc; renderStaffColors(); });
    });
  }
  function openStaffSheet(key, defColor) {
    const prof = getStaffProfile(key, defColor);
    editingStaffKey = key;
    editingStaffColor = prof.color;
    document.getElementById('staffSheetTitle').textContent = `${prof.name} 세부 정보`;
    document.getElementById('staffName').value = prof.name;
    document.getElementById('staffRole').value = prof.role;
    document.getElementById('staffPhone').value = prof.phone;
    document.getElementById('staffEmail').value = prof.email;
    document.getElementById('staffMemo').value = prof.memo;
    renderStaffColors();
    staffSheet.classList.add('open');
  }
  document.getElementById('closeStaffSheet').addEventListener('click', () => staffSheet.classList.remove('open'));
  staffSheet.addEventListener('click', e => { if (e.target === staffSheet) staffSheet.classList.remove('open'); });
  document.getElementById('staffSaveBtn').addEventListener('click', () => {
    if (!editingStaffKey) return;
    const name = document.getElementById('staffName').value.trim() || editingStaffKey;
    const role = document.getElementById('staffRole').value.trim();
    const phone = document.getElementById('staffPhone').value.trim();
    const email = document.getElementById('staffEmail').value.trim();
    const memo = document.getElementById('staffMemo').value.trim();
    saveStaffProfile(editingStaffKey, { name, role, phone, email, memo, color: editingStaffColor, colorExplicit: editingStaffColor !== NO_COLOR });
    // 직책이 바뀌었으면 계정 프로필(users 문서)의 직책도 사장 계정에서 같이 바꿔 준다(모든 기기에 반영).
    const entry = getStaffRoster().find(s => s.name === editingStaffKey) || null;
    const prevPos = (entry && entry.position) ? entry.position : '';
    if (role !== prevPos && typeof window.MM_UPDATE_STAFF_POSITION === 'function') {
      try {
        Promise.resolve(window.MM_UPDATE_STAFF_POSITION(editingStaffKey, role)).catch(() => {});
      } catch (_) {}
    }
    staffSheet.classList.remove('open');
    showToast(`'${name}' 정보를 저장했어요.`);
    render();
  });

  // 공정 관리(추가·삭제)가 바뀌면 backup.js의 window.MM_REFRESH_TRADES가 이 함수를 불러
  // 공정 추가 창과 공정표를 다시 그린다.
  window.MM_APPLY_TRADES = () => {
    try {
      const curVal = (document.getElementById('stTradeInput') || {}).value || '';
      renderAddStepPickers(curVal.trim());
      render();
    } catch (_) {}
  };
  // 가입 직원 명단·시트에서 가져온 메모·현장이 바뀌면 auth.js가 이 함수를 부른다.
  window.MM_REFRESH_STAFF = () => { try { refreshGanttIfChanged(); } catch (_) {} };

  updateClaimBadge();

  // 공정표 현장 정보 창: ESC 키로도 닫기
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    const ganttSiteModal = document.getElementById('ganttSiteModal');
    if (ganttSiteModal && ganttSiteModal.classList.contains('open')) ganttSiteModal.classList.remove('open');
    closeMemoDaySheet();
  });

  // Tab switcher
  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => {
      activeTab = t.dataset.tab;
      sessionStorage.setItem(UI_TAB_KEY, activeTab);
      if (activeTab !== 'sites') selectedSiteId = null;
      render();
    });
  });

  render();
})();
