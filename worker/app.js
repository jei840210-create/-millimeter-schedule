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
    '마감': '#DB2777'
  };
  const MY_TRADES = new Set(['전기', '전기조명']);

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
    { name: '우지커피 파주점', contractStatus: 'active', period: '11/15~12/4', year: 2026, steps: make20DaySteps(11, 15, ['done','ready','confirm','wait','wait','wait','wait','wait','wait']), jobMap: { '전기': 'j-paju-elec', '전기조명': 'j-paju-light' } },
    { name: '우지커피 천안점', contractStatus: 'pre', period: '12/5~12/24', year: 2026, steps: make20DaySteps(12, 5, ['wait','wait','wait','wait','wait','wait','wait','wait','wait']), jobMap: { '전기': 'j-cheonan-elec', '전기조명': 'j-cheonan-light' } }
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
    },
    {
      id: 'j-cheonan-elec',
      site: '우지커피 천안점',
      trade: '전기',
      year: 2026,
      date: '12/7~12/8',
      days: 2,
      rate: 300000,
      status: 'wait',
      bill: 'unbilled',
      memo: '계약 전 예정 일정 (테두리 표시)',
      past: false
    },
    {
      id: 'j-cheonan-light',
      site: '우지커피 천안점',
      trade: '전기조명',
      year: 2026,
      date: '12/20',
      days: 1,
      rate: 300000,
      status: 'wait',
      bill: 'unbilled',
      memo: '계약 전 예정 일정 (테두리 표시)',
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

  function getJobs() {
    return BASE_JOBS.map(j => {
      const raw = localStorage.getItem('wjob:' + j.id);
      return raw ? { ...j, ...JSON.parse(raw) } : { ...j };
    });
  }
  function saveJobPatch(id, patch) {
    const raw = localStorage.getItem('wjob:' + id);
    const prev = raw ? JSON.parse(raw) : {};
    localStorage.setItem('wjob:' + id, JSON.stringify({ ...prev, ...patch }));
  }

  function expandDates(dateStr, baseYear) {
    if (!dateStr || dateStr === '미정') return [];
    const parts = String(dateStr).split('~').map(x => x.trim());
    const parse = (t, fm) => {
      if (/^\d{1,2}\/\d{1,2}$/.test(t)) { const [m,d] = t.split('/').map(Number); return { m, d }; }
      if (/^\d{1,2}$/.test(t) && fm) return { m: fm, d: Number(t) };
      return null;
    };
    const st = parse(parts[0], null);
    if (!st) return [];
    const ed = parts[1] ? parse(parts[1], st.m) : st;
    const d1 = new Date(baseYear, st.m - 1, st.d);
    const y2 = ed.m < st.m ? baseYear + 1 : baseYear;
    const d2 = new Date(y2, ed.m - 1, ed.d);
    const out = [];
    const cur = new Date(d1);
    let g = 0;
    while (cur <= d2 && g < 35) {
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
    '우지커피 파주점': { lat: 37.725602, lng: 126.767163, address: '경기 파주시 운정역길 368 (운정역)' },
    '우지커피 천안점': { lat: 36.813585, lng: 127.141690, address: '충남 천안시 (천안 CGV 일대)' }
  };
  let selectedMapSiteName = null;
  function buildOsmUrl(lat, lng) { const d = 0.012; return `https://www.openstreetmap.org/export/embed.html?bbox=${(lng-d).toFixed(6)}%2C${(lat-d).toFixed(6)}%2C${(lng+d).toFixed(6)}%2C${(lat+d).toFixed(6)}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lng.toFixed(6)}`; }
let lastRenderedWorkerMapSrc = 'https://www.openstreetmap.org/export/embed.html?bbox=126.765611%2C37.640241%2C126.789611%2C37.664241&layer=mapnik&marker=37.652241%2C126.777611';

  function scheduleStartKey(s) {
    const m = String(s.period || '').match(/(\d{1,2})\/(\d{1,2})/);
    const mm = m ? String(m[1]).padStart(2, '0') : '99';
    const dd = m ? String(m[2]).padStart(2, '0') : '99';
    return `${s.year || 2026}-${mm}-${dd}`;
  }

  function updateHero(jobs) {
    const mySiteNames = new Set(jobs.map(j => j.site));
    const mapSites = ALL_SITE_SCHEDULES
      .filter(s => mySiteNames.has(s.name) && SITE_GEO[s.name])
      .sort((a, b) => scheduleStartKey(a).localeCompare(scheduleStartKey(b)));

    const countEl = document.getElementById('workerMapCount');
    const frameEl = document.getElementById('workerMapFrame');
    const chipsEl = document.getElementById('workerMapChips');
    const capEl = document.getElementById('workerMapCaption');
    const naviRow = document.getElementById('workerMapNaviRow');
    const kakaoLink = document.getElementById('workerNaviKakao');
    const naverLink = document.getElementById('workerNaviNaver');
    const tmapBtn = document.getElementById('workerNaviTmapBtn');
    const tmapInput = document.getElementById('workerNaviTmapInput');
    const specWrap = document.getElementById('workerMapSpecialWrap');
    const specBox = document.getElementById('workerMapSpecialBox');
    if (!countEl || !frameEl || !chipsEl || !capEl) return;

    countEl.textContent = mapSites.length + '곳';
    if (!mapSites.length) {
      chipsEl.innerHTML = '';
      capEl.textContent = '배정된 현장이 없어요.';
      if (naviRow) naviRow.style.display = 'none';
      if (specWrap) specWrap.style.display = 'none';
      return;
    }
    if (specWrap) specWrap.style.display = 'flex';
    if (!selectedMapSiteName || !mapSites.some(s => s.name === selectedMapSiteName)) {
      selectedMapSiteName = mapSites[0].name;
    }
    const cur = mapSites.find(s => s.name === selectedMapSiteName) || mapSites[0];
    const geo = SITE_GEO[cur.name];
    const nextSrc = buildOsmUrl(geo.lat, geo.lng);
    if (nextSrc !== lastRenderedWorkerMapSrc) {
      frameEl.src = nextSrc;
      lastRenderedWorkerMapSrc = nextSrc;
    }
    capEl.textContent = `${cur.name}${cur.contractStatus === 'pre' ? ' (계약 전)' : ''} · ${geo.address}`;
    if (naviRow) {
      naviRow.style.display = 'none';
      naviRow.querySelectorAll('[data-worker-navi-site]').forEach(el => {
        el.style.display = el.getAttribute('data-worker-navi-site') === cur.name ? 'inline-flex' : 'none';
      });
      capEl.onclick = () => {
        if (tmapInput) {
          tmapInput.value = geo.address || cur.name;
          tmapInput.style.display = tmapInput.style.display === 'block' ? 'none' : 'block';
        }
      };
      if (tmapBtn && tmapInput) {
        tmapInput.value = geo.address || cur.name;
        tmapBtn.onclick = () => {
          tmapInput.style.display = 'block';
          tmapInput.focus();
          tmapInput.select();
          showToast('주소를 길게 눌러 복사한 뒤 티맵에 붙여 넣으세요.');
        };
      }
    }
    if (specBox) {
      const savedSpec = (localStorage.getItem('specialnote:' + cur.name) || '').trim();
      if (savedSpec) {
        specBox.textContent = savedSpec;
        specBox.classList.remove('empty');
      } else {
        specBox.textContent = '등록된 특이사항이 없어요. (사장 앱과 실시간 연결 시 자동 표시됩니다)';
        specBox.classList.add('empty');
      }
    }

    chipsEl.innerHTML = mapSites.map(s => {
      const short = s.name.replace('우지커피 ', '').replace('우지 ', '');
      const isPre = s.contractStatus === 'pre';
      const active = s.name === cur.name;
      return `<button class="map-site-chip ${isPre ? 'is-pre' : ''} ${active ? 'active' : ''}" data-ms="${esc(s.name)}" type="button">${esc(short)}${isPre ? ' (전)' : ''}</button>`;
    }).join('');
    chipsEl.querySelectorAll('[data-ms]').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedMapSiteName = btn.dataset.ms;
        updateHero(jobs);
      });
    });
  }

  function renderJobCard(j, allowClaim) {
    const amt = Number(j.claimAmount) || (Number(j.days)||0)*(Number(j.rate)||0);
    const box = document.createElement('div');
    box.className = 'job-box';
    box.innerHTML = `
      <div class="job-head">
        <div>
          <p class="job-name">${esc(j.site)} · ${esc(j.trade)}</p>
          <p class="job-sub">${esc(j.date)} · ${j.days}일 · ${won(amt)}</p>
        </div>
        <span class="badge ${allowClaim ? j.bill : j.status}">${allowClaim ? BILL_LABEL[j.bill] : STATUS_LABEL[j.status]}</span>
      </div>
      ${j.claimNote ? `<p class="note-box">청구 메모: ${esc(j.claimNote)}</p>` : (j.memo ? `<p class="note-box">${esc(j.memo)}</p>` : '')}
      ${allowClaim
        ? (j.bill === 'paid' ? '' : `<button class="btn ${j.bill==='billed'?'':'primary'}" data-claim="1" type="button">${j.bill==='billed'?'청구 내역 수정':'비용 청구하기'}</button>`)
        : `<div class="btn-row">
            <button class="btn ${j.status==='confirm'?'active-state':''}" data-st="confirm" type="button">확인</button>
            <button class="btn ${j.status==='ready'?'active-state':''}" data-st="ready" type="button">준비 완료</button>
            <button class="btn ${j.status==='done'?'active-state':''}" data-st="done" type="button">작업 완료</button>
          </div>`
      }
    `;
    if (allowClaim && j.bill !== 'paid') {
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

  function wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, storageKey, visCountEl, dayIndex) {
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
      const firstIdx = Math.max(0, Math.floor((sl + 8) / cellW));
      const curMonth = new Date(2026, 0, 1 + firstIdx).getMonth() + 1;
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
    const fallbackIdx = todayIdx !== undefined ? Math.max(0, todayIdx - 1) : (monthStartIdx[now.getMonth()+1] || 0);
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

  function renderWorkerGantt(jobs) {
    const cellW = 34;
    const dows = ['일','월','화','수','목','금','토'];
    const { days, dayIndex, monthStartIdx, totalDays } = buildYearDays(2026);
    const gridBg = `linear-gradient(to right, var(--t-gantt-grid) 1px, transparent 1px)`;

    const jobById = {};
    jobs.forEach(j => { jobById[j.id] = j; });

    const card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '16px 10px';
    card.innerHTML = `
      <div class="cal-head" style="padding:0 6px">
        <h2>현장별 공정표</h2>
        <span id="wgVisCount" style="font-size:12px;color:var(--quiet);font-weight:600;">좌우로 밀어 보기</span>
      </div>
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
        ${DEFAULT_TRADES.map(t => `<span class="cal-legend-item"><span class="cal-dot" style="--dot-color:${TRADE_COLOR[t]}"></span>${t}</span>`).join('')}
      </div>
      <p class="note-box"><b>2026년 1년 치</b>가 한 줄로 펼쳐져 있고, <b>지금 화면에 보이는 달에 내 공정이 걸린 현장만</b> 왼쪽에 뜹니다. <b>계약 전</b> 현장은 점선 테두리로 보여요. 본인 공정(전기·전기조명) 칸만 눌러 상태를 바꿀 수 있습니다.</p>
    `;
    const scrollEl = card.querySelector('.gantt-scroll');
    const leftEl = card.querySelector('#wgLeft');
    const tracksEl = card.querySelector('#wgTracks');
    const rowItems = [];
    const mySiteNames = new Set(jobs.map(j => j.site));
    const visibleSchedules = ALL_SITE_SCHEDULES.filter(s =>
      mySiteNames.has(s.name) && s.steps.some(st => MY_TRADES.has(st.trade) && s.jobMap && s.jobMap[st.trade] && jobById[s.jobMap[st.trade]])
    );
    visibleSchedules.forEach(s => {
      const isPreSite = s.contractStatus === 'pre';
      const short = s.name.replace('우지커피 ', '').replace('우지 ', '');
      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.innerHTML = `<span>${esc(short)}</span><span class="gp">${isPreSite ? '계약 전' : esc(s.period)}</span>`;
      leftEl.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.backgroundImage = gridBg;
      tr.style.backgroundSize = `${cellW}px 100%`;
      tr.style.backgroundRepeat = 'repeat-x';

      const placed = [];
      let minIdx = 99999, maxIdx = -1;
      s.steps.forEach(st => {
        const ds = expandDates(st.date, s.year);
        if (!ds.length) return;
        const i0 = dayIndex[ds[0]];
        const i1 = dayIndex[ds[ds.length - 1]];
        if (i0 === undefined || i1 === undefined) return;
        if (i0 < minIdx) minIdx = i0;
        if (i1 > maxIdx) maxIdx = i1;
        placed.push({ st, i0, i1, ovLeft: 0, ovRight: 0 });
      });
      for (let k = 0; k < placed.length - 1; k++) {
        const a = placed[k];
        const b = placed[k + 1];
        if (b.i0 <= a.i1) {
          const ovDays = Math.min(a.i1, b.i1) - b.i0 + 1;
          const ovPx = ovDays * cellW;
          a.ovRight = Math.max(a.ovRight, ovPx);
          b.ovLeft = Math.max(b.ovLeft, ovPx);
        }
      }
      placed.forEach(({ st, i0, i1, ovLeft, ovRight }) => {
        const isMine = MY_TRADES.has(st.trade);
        const linkedJob = isMine && s.jobMap[st.trade] ? jobById[s.jobMap[st.trade]] : null;
        const status = linkedJob ? linkedJob.status : st.status;
        const segColor = TRADE_COLOR[st.trade] || '#64748B';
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
        seg.style.width = barW + 'px';
        if (ovLeft > 0 || ovRight > 0) {
          const pBotRight = ovRight > 0 ? `calc(100% - ${ovRight}px)` : '100%';
          const pTopLeft = ovLeft > 0 ? `${ovLeft}px` : '0%';
          seg.style.clipPath = `polygon(${pTopLeft} 0%, 100% 0%, ${pBotRight} 100%, 0% 100%)`;
          if (ovLeft > 0) {
            seg.style.borderTopLeftRadius = '0';
            seg.style.borderBottomLeftRadius = '0';
            seg.style.paddingLeft = `${Math.round(ovLeft * 0.52) + 4}px`;
          }
          if (ovRight > 0) {
            seg.style.borderTopRightRadius = '0';
            seg.style.borderBottomRightRadius = '0';
            seg.style.paddingRight = `${Math.round(ovRight * 0.52) + 4}px`;
          }
          seg.style.zIndex = ovLeft > 0 ? '3' : '2';
        }
        seg.style.setProperty('--seg-color', segColor);
        seg.style.background = isPreSite ? 'transparent' : segColor;
        const shortTrade = st.trade === '전기조명' ? '조명' : st.trade;
        const padL = ovLeft > 0 ? Math.round(ovLeft * 0.52) + 4 : 3;
        const padR = ovRight > 0 ? Math.round(ovRight * 0.52) + 4 : 3;
        const availW = Math.max(12, barW - padL - padR);
        let textW = 0;
        for (const ch of shortTrade) textW += ch.charCodeAt(0) > 127 ? 1 : 0.6;
        seg.textContent = shortTrade;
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
        if (linkedJob) {
          seg.addEventListener('click', () => {
            const next = status === 'wait' ? 'confirm' : (status === 'confirm' ? 'ready' : (status === 'ready' ? 'done' : 'wait'));
            saveJobPatch(linkedJob.id, { status: next });
            showToast(`${short} ${st.trade} → '${STATUS_LABEL[next]}'`);
            render();
          });
        } else {
          seg.addEventListener('click', () => showToast(`${short} ${st.trade} (${st.date}) · ${STATUS_LABEL[status]}`));
        }
        tr.appendChild(seg);
      });
      tracksEl.appendChild(tr);
      if (minIdx <= maxIdx) rowItems.push({ minIdx, maxIdx, leftEl: lr, trackEl: tr });
      else { lr.remove(); tr.remove(); }
    });
    wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, 'wk_gantt_scroll_all', card.querySelector('#wgVisCount'), dayIndex);
    return card;
  }

  function renderMineOnlyGantt(jobs) {
    const cellW = 34;
    const dows = ['일','월','화','수','목','금','토'];
    const { days, dayIndex, monthStartIdx, totalDays } = buildYearDays(2026);
    const gridBg = `linear-gradient(to right, var(--t-gantt-grid) 1px, transparent 1px)`;

    const contractBySite = {};
    ALL_SITE_SCHEDULES.forEach(s => { contractBySite[s.name] = s.contractStatus; });

    const bySite = {};
    jobs.forEach(j => {
      if (!bySite[j.site]) bySite[j.site] = [];
      bySite[j.site].push(j);
    });

    const card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '16px 10px';
    card.innerHTML = `
      <div class="cal-head" style="padding:0 6px">
        <h2>내 공정만 보기 (전기·전기조명)</h2>
        <span id="myVisCount" style="font-size:12px;color:var(--quiet);font-weight:600;">좌우로 밀어 보기</span>
      </div>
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
        <span class="cal-legend-item"><span class="cal-dot" style="--dot-color:#2563EB"></span>전기</span>
        <span class="cal-legend-item"><span class="cal-dot" style="--dot-color:#0284C7"></span>전기조명</span>
      </div>
      <p class="note-box">본인 공정만 쏙 골라 보여 줍니다. 막대 칸을 누르면 바로 상태가 바뀌어요.</p>
    `;

    const scrollEl = card.querySelector('.gantt-scroll');
    const leftEl = card.querySelector('#myLeft');
    const tracksEl = card.querySelector('#myTracks');
    const rowItems = [];
    Object.entries(bySite).forEach(([siteName, list]) => {
      const isPreSite = contractBySite[siteName] === 'pre';
      const short = siteName.replace('우지커피 ', '').replace('우지 ', '');
      const lr = document.createElement('div');
      lr.className = 'gantt-left-row';
      lr.innerHTML = `<span>${esc(short)}</span><span class="gp">${isPreSite ? '계약 전' : list.length + '건'}</span>`;
      leftEl.appendChild(lr);

      const tr = document.createElement('div');
      tr.className = 'gantt-track';
      tr.style.backgroundImage = gridBg;
      tr.style.backgroundSize = `${cellW}px 100%`;
      tr.style.backgroundRepeat = 'repeat-x';
      let minIdx = 99999, maxIdx = -1;
      list.forEach(j => {
        const ds = expandDates(j.date, j.year);
        if (!ds.length) return;
        const i0 = dayIndex[ds[0]];
        const i1 = dayIndex[ds[ds.length - 1]];
        if (i0 === undefined || i1 === undefined) return;
        if (i0 < minIdx) minIdx = i0;
        if (i1 > maxIdx) maxIdx = i1;
        const segColor = TRADE_COLOR[j.trade] || '#2563EB';
        const seg = document.createElement('button');
        const cls = isPreSite ? 'status-pre' : (j.status === 'ready' ? 'status-ready' : (j.status === 'done' ? 'status-done' : ''));
        seg.className = `gantt-seg ${cls}`;
        seg.type = 'button';
        const barW = (i1 - i0 + 1) * cellW - 1;
        seg.style.left = (i0 * cellW + 0.5) + 'px';
        seg.style.width = barW + 'px';
        seg.style.setProperty('--seg-color', segColor);
        seg.style.background = isPreSite ? 'transparent' : segColor;
        const shortTrade = j.trade === '전기조명' ? '조명' : j.trade;
        const availW = Math.max(12, barW - 6);
        let textW = 0;
        for (const ch of shortTrade) textW += ch.charCodeAt(0) > 127 ? 1 : 0.6;
        seg.textContent = shortTrade;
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
        seg.addEventListener('click', () => {
          const next = j.status === 'wait' ? 'confirm' : (j.status === 'confirm' ? 'ready' : (j.status === 'ready' ? 'done' : 'wait'));
          saveJobPatch(j.id, { status: next });
          showToast(`${short} ${j.trade} → '${STATUS_LABEL[next]}'`);
          render();
        });
        tr.appendChild(seg);
      });
      tracksEl.appendChild(tr);
      if (minIdx <= maxIdx) rowItems.push({ minIdx, maxIdx, leftEl: lr, trackEl: tr });
      else { lr.remove(); tr.remove(); }
    });
    wireDynamicGanttScroll(card, scrollEl, rowItems, monthStartIdx, cellW, 'wk_gantt_scroll_mine', card.querySelector('#myVisCount'), dayIndex);
    return card;
  }

  function renderMineTab(jobs) {
    appEl.appendChild(renderMineOnlyGantt(jobs));
    const upCard = document.createElement('div');
    upCard.className = 'card';
    upCard.innerHTML = '<h2 class="card-title">내 공정 확인 · 준비</h2>';
    jobs.filter(j => !j.past).forEach(j => upCard.appendChild(renderJobCard(j, false)));
    appEl.appendChild(upCard);
  }

  function renderGanttTab(jobs) {
    appEl.appendChild(renderWorkerGantt(jobs));
    const upCard = document.createElement('div');
    upCard.className = 'card';
    upCard.innerHTML = '<h2 class="card-title">내 공정 확인 · 준비</h2>';
    jobs.filter(j => !j.past).forEach(j => upCard.appendChild(renderJobCard(j, false)));
    appEl.appendChild(upCard);
  }

  function renderBill(jobs) {
    const unbilled = jobs.filter(j => j.bill === 'unbilled' && !j.past)
      .reduce((a, j) => a + (Number(j.claimAmount) || (Number(j.days)||0)*(Number(j.rate)||0)), 0);
    const billed = jobs.filter(j => j.bill === 'billed')
      .reduce((a, j) => a + (Number(j.claimAmount) || (Number(j.days)||0)*(Number(j.rate)||0)), 0);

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
    const prevScroll = appEl.querySelector('.gantt-scroll')?.scrollLeft || 0;
    const jobs = getJobs();
    updateHero(jobs);
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === activeTab));
    appEl.innerHTML = '';
    if (activeTab === 'gantt') renderGanttTab(jobs);
    else if (activeTab === 'mine') renderMineTab(jobs);
    else renderBill(jobs);
    const nextScroll = appEl.querySelector('.gantt-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollLeft = prevScroll;
  }

  const claimSheet = document.getElementById('claimSheet');
  function syncModalBgLock() {
    if (typeof window.MM_SYNC_MODAL_LOCK === 'function') window.MM_SYNC_MODAL_LOCK();
  }
  function openClaim(j) {
    claimingJob = j;
    document.getElementById('claimTitle').textContent = `${j.site} · ${j.trade}`;
    document.getElementById('clDays').value = j.days ?? 1;
    document.getElementById('clAmount').value = j.claimAmount || (Number(j.days)||0)*(Number(j.rate)||0);
    document.getElementById('clNote').value = j.claimNote || '';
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
    saveJobPatch(claimingJob.id, {
      days: Number(document.getElementById('clDays').value) || 0,
      claimAmount: Number(document.getElementById('clAmount').value) || 0,
      claimNote: document.getElementById('clNote').value.trim(),
      bill: 'billed'
    });
    closeClaimSheet();
    showToast('비용 청구 요청을 보냈어요.');
    render();
  });

  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => { activeTab = t.dataset.tab; render(); });
  });

  render();
})();
