/* 2027 부부 가계부 — standalone GitHub Pages web app
 * Data lives only in this browser's localStorage: tx:<id>, cfg:budget, cfg:theme
 */
(() => {
  const CATS = [
    { name: '식비', icon: 'cat-food', tone: 'food' },
    { name: '장보기', icon: 'cat-grocery', tone: 'grocery' },
    { name: '외식', icon: 'cat-dining', tone: 'dining' },
    { name: '생활용품', icon: 'cat-household', tone: 'household' },
    { name: '교통', icon: 'cat-transit', tone: 'transit' },
    { name: '주거비', icon: 'cat-housing', tone: 'housing' },
    { name: '기타', icon: 'glyph-ellipsis', tone: 'etc' }
  ];
  const WHO_LABEL = { '남편': '인용', '아내': '별봉이' };
  const KEY_TX_PREFIX = 'tx:';
  const KEY_BUDGET = 'cfg:budget';
  const KEY_THEME = 'cfg:theme';

  let curMonth = (new Date().getFullYear() === 2026 && new Date().getMonth() === 11) ? 0 : 1; // 0 = 2026-12, 1..12 = 2027-01..12
  let filterWho = 'all';
  let filterCat = null;
  let editingId = null;
  let deleteArmed = false;
  let formWho = '남편';
  let formCat = '식비';
  let formPay = '카드';

  try {
    const savedWho = sessionStorage.getItem('lastWho');
    if (savedWho === '남편' || savedWho === '아내') formWho = savedWho;
  } catch (e) {}

  const $ = id => document.getElementById(id);
  const fmt = n => Math.round(n || 0).toLocaleString('ko-KR');
  const parseNum = s => parseInt(String(s || '').replace(/[^\d]/g, ''), 10) || 0;

  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  function loadTransactions() {
    const list = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(KEY_TX_PREFIX)) continue;
      try {
        const obj = JSON.parse(localStorage.getItem(k));
        if (obj && obj.id && obj.date && typeof obj.amount === 'number') list.push(obj);
      } catch (e) {}
    }
    list.sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
    return list;
  }

  function loadBudget() {
    const v = parseNum(localStorage.getItem(KEY_BUDGET));
    return v > 0 ? v : 0;
  }

  function monthPrefix(m) {
    if (m === 0) return '2026-12';
    return `2027-${String(m).padStart(2, '0')}`;
  }

  function monthTitle(m) {
    return m === 0 ? '2026년 12월' : `2027년 ${m}월`;
  }

  function monthNumber(m) {
    return m === 0 ? 12 : m;
  }

  function catIconHtml(cat, size) {
    const info = CATS.find(c => c.name === cat) || CATS[CATS.length - 1];
    return `<svg class="glyph cat-icon tone-${info.tone}" style="width:${size}px;height:${size}px" aria-hidden="true"><use href="#${info.icon}"></use></svg>`;
  }

  function render() {
    const monthNo = monthNumber(curMonth);
    $('monthLabel').textContent = monthTitle(curMonth);
    $('prevMonth').disabled = curMonth <= 0;
    $('nextMonth').disabled = curMonth >= 12;

    const all = loadTransactions();
    const mp = monthPrefix(curMonth);
    const inMonth = all.filter(t => t.date.startsWith(mp));

    let total = 0, sumMe = 0, sumWife = 0;
    const byCat = {};
    CATS.forEach(c => { byCat[c.name] = 0; });

    inMonth.forEach(t => {
      total += t.amount;
      if (t.who === '남편') sumMe += t.amount;
      else if (t.who === '아내') sumWife += t.amount;
      if (byCat[t.category] === undefined) byCat[t.category] = 0;
      byCat[t.category] += t.amount;
    });

    $('heroTitle').textContent = `${monthNo}월 부부 총 지출`;
    $('heroCount').textContent = `${inMonth.length}건`;
    $('heroTotal').textContent = fmt(total);
    $('sumMe').textContent = `${fmt(sumMe)}원`;
    $('sumWife').textContent = `${fmt(sumWife)}원`;

    const budget = loadBudget();
    const bar = $('heroBar');
    if (budget > 0) {
      const pct = Math.min(100, Math.round((total / budget) * 100));
      bar.style.width = `${pct}%`;
      bar.classList.toggle('over', total > budget);
      const diff = budget - total;
      if (diff >= 0) {
        $('heroBudgetLine').textContent = `예산 ${fmt(budget)}원 중 ${fmt(diff)}원 남음 (${pct}%)`;
      } else {
        $('heroBudgetLine').textContent = `예산 ${fmt(budget)}원보다 ${fmt(-diff)}원 초과`;
      }
    } else {
      bar.style.width = '0%';
      bar.classList.remove('over');
      $('heroBudgetLine').textContent = '예산 미설정 · 오른쪽 위 톱니로 정해 보세요';
    }

    // Categories
    const maxCat = Math.max(1, ...Object.values(byCat));
    $('catHint').textContent = filterCat ? `${filterCat}만 보는 중 · 다시 눌러 해제` : '누르면 모아 보기';
    $('catList').innerHTML = CATS.map(c => {
      const amt = byCat[c.name] || 0;
      const pct = Math.round((amt / maxCat) * 100);
      const selected = filterCat === c.name;
      return `
        <button type="button" class="cat-row" data-cat="${c.name}" style="${filterCat && !selected ? 'opacity:.45' : ''}">
          <span class="cat-pic">${catIconHtml(c.name, 30)}</span>
          <div class="cat-mid">
            <div class="cat-name-line">
              <span>${c.name}</span>
              ${total > 0 && amt > 0 ? `<span class="caption">${Math.round((amt / total) * 100)}%</span>` : ''}
            </div>
            <div class="cat-track"><div class="cat-fill" style="width:${pct}%"></div></div>
          </div>
          <div class="cat-amt">${fmt(amt)}원</div>
        </button>
      `;
    }).join('');

    $('catList').querySelectorAll('.cat-row').forEach(btn => {
      btn.addEventListener('click', () => {
        const c = btn.dataset.cat;
        filterCat = filterCat === c ? null : c;
        render();
      });
    });

    // Filtered list
    let filtered = inMonth;
    if (filterWho !== 'all') filtered = filtered.filter(t => t.who === filterWho);
    if (filterCat) filtered = filtered.filter(t => t.category === filterCat);

    const listSum = filtered.reduce((s, t) => s + t.amount, 0);
    const labelParts = [];
    if (filterWho !== 'all') labelParts.push(WHO_LABEL[filterWho] || filterWho);
    if (filterCat) labelParts.push(filterCat);
    $('listTitle').textContent = labelParts.length ? `${labelParts.join(' · ')} 내역` : '지출 내역';
    $('listSum').textContent = `${fmt(listSum)}원`;

    if (filtered.length === 0) {
      $('txList').innerHTML = `<div class="empty">${inMonth.length === 0 ? `아직 ${monthNo}월 기록이 없어요.<br>아래 <b>지출 기록</b> 버튼으로 첫 내역을 남겨 보세요.` : '조건에 맞는 내역이 없어요.'}</div>`;
      return;
    }

    const groups = {};
    filtered.forEach(t => {
      (groups[t.date] = groups[t.date] || []).push(t);
    });
    const dates = Object.keys(groups).sort((a, b) => b.localeCompare(a));

    $('txList').innerHTML = dates.map(d => {
      const parts = d.split('-');
      const dayTitle = `${Number(parts[1])}월 ${Number(parts[2])}일`;
      const rows = groups[d].map(t => {
        const dotColor = t.who === '남편' ? 'var(--who-me)' : 'var(--who-wife)';
        const whoText = WHO_LABEL[t.who] || t.who;
        const memoText = escapeHtml(t.memo || t.category);
        return `
          <button type="button" class="tx-row" data-id="${t.id}">
            ${catIconHtml(t.category, 32)}
            <div class="tx-main">
              <div class="tx-memo">${memoText}</div>
              <div class="tx-meta">
                <span class="dot" style="background:${dotColor}"></span>
                <span>${whoText}</span>
                <span>·</span>
                <span>${escapeHtml(t.category)}</span>
                <span>·</span>
                <span>${escapeHtml(t.pay || '카드')}</span>
              </div>
            </div>
            <div class="tx-amt">${fmt(t.amount)}원</div>
          </button>
        `;
      }).join('');
      return `<div class="tx-group-date">${dayTitle}</div>${rows}`;
    }).join('');

    $('txList').querySelectorAll('.tx-row').forEach(btn => {
      btn.addEventListener('click', () => openEdit(btn.dataset.id));
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function renderCatGrid() {
    $('catGrid').innerHTML = CATS.map(c => `
      <button type="button" class="cat-chip ${formCat === c.name ? 'active' : ''}" data-cat="${c.name}">
        ${catIconHtml(c.name, 26)}
        <span>${c.name}</span>
      </button>
    `).join('');
    $('catGrid').querySelectorAll('.cat-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        formCat = btn.dataset.cat;
        renderCatGrid();
      });
    });
  }

  function syncSeg(containerId, val) {
    $(containerId).querySelectorAll('.seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.val === val);
    });
  }

  function defaultDateForMonth(m) {
    const now = new Date();
    if (m === 0) {
      const d = (now.getFullYear() === 2026 && now.getMonth() === 11) ? now.getDate() : 1;
      return `2026-12-${String(d).padStart(2, '0')}`;
    }
    const d = (now.getFullYear() === 2027 && now.getMonth() + 1 === m) ? now.getDate() : 1;
    return `2027-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function openAdd() {
    editingId = null;
    deleteArmed = false;
    $('txSheetTitle').textContent = '지출 기록';
    $('txAmount').value = '';
    $('txMemo').value = '';
    $('txDate').value = defaultDateForMonth(curMonth);
    $('deleteTx').style.display = 'none';
    $('deleteTx').classList.remove('armed');
    $('deleteTx').textContent = '삭제';
    syncSeg('whoSeg', formWho);
    syncSeg('paySeg', formPay);
    renderCatGrid();
    $('txOverlay').classList.add('open');
    setTimeout(() => $('txAmount').focus(), 80);
  }

  function openEdit(id) {
    const raw = localStorage.getItem(KEY_TX_PREFIX + id);
    if (!raw) return;
    let obj;
    try { obj = JSON.parse(raw); } catch (e) { return; }
    editingId = id;
    deleteArmed = false;
    formWho = obj.who || '남편';
    formCat = obj.category || '기타';
    formPay = obj.pay || '카드';
    $('txSheetTitle').textContent = '지출 수정';
    $('txAmount').value = fmt(obj.amount);
    $('txMemo').value = obj.memo || '';
    $('txDate').value = obj.date || defaultDateForMonth(curMonth);
    $('deleteTx').style.display = '';
    $('deleteTx').classList.remove('armed');
    $('deleteTx').textContent = '삭제';
    syncSeg('whoSeg', formWho);
    syncSeg('paySeg', formPay);
    renderCatGrid();
    $('txOverlay').classList.add('open');
  }

  function closeTx() {
    $('txOverlay').classList.remove('open');
  }

  function saveTx() {
    const amount = parseNum($('txAmount').value);
    if (amount <= 0) {
      showToast('금액을 입력해 주세요');
      $('txAmount').focus();
      return;
    }
    const date = $('txDate').value || defaultDateForMonth(curMonth);
    const memo = $('txMemo').value.trim();
    const id = editingId || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    const obj = {
      id,
      date,
      who: formWho,
      category: formCat,
      amount,
      memo,
      pay: formPay,
      createdAt: editingId ? (JSON.parse(localStorage.getItem(KEY_TX_PREFIX + id) || '{}').createdAt || new Date().toISOString()) : new Date().toISOString()
    };
    localStorage.setItem(KEY_TX_PREFIX + id, JSON.stringify(obj));
    try { sessionStorage.setItem('lastWho', formWho); } catch (e) {}
    const savedYear = parseInt(date.split('-')[0], 10);
    const savedMonth = parseInt(date.split('-')[1], 10);
    if (savedYear === 2026 && savedMonth === 12) curMonth = 0;
    else if (savedYear === 2027 && savedMonth >= 1 && savedMonth <= 12) curMonth = savedMonth;
    closeTx();
    render();
    showToast(editingId ? '수정했어요' : '저장했어요');
  }

  function handleDelete() {
    if (!editingId) return;
    if (!deleteArmed) {
      deleteArmed = true;
      $('deleteTx').classList.add('armed');
      $('deleteTx').textContent = '정말 삭제';
      return;
    }
    localStorage.removeItem(KEY_TX_PREFIX + editingId);
    closeTx();
    render();
    showToast('삭제했어요');
  }

  function exportCsv() {
    const list = loadTransactions().slice().sort((a, b) => a.date.localeCompare(b.date));
    const header = ['날짜', '구분', '항목', '내용', '결제수단', '금액'];
    const esc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [header.join(',')].concat(
      list.map(t => [t.date, WHO_LABEL[t.who] || t.who, t.category, t.memo || '', t.pay || '', t.amount].map(esc).join(','))
    );
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '2027_부부가계부.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('엑셀용 파일을 준비했어요');
  }

  // ---- CSV import (same format as the export: 날짜,구분,항목,내용,결제수단,금액) ----
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else cell += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell); cell = '';
      } else if (ch === '\r') {
        // ignore CR
      } else if (ch === '\n') {
        row.push(cell); cell = '';
        rows.push(row); row = [];
      } else {
        cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  function importCsvText(text) {
    const rows = parseCsv(String(text || '').replace(/^\uFEFF/, ''));
    const result = { added: 0, skipped: 0, invalid: 0, lastDate: null };
    if (!rows.length) return result;

    let start = 0;
    let idx = { date: 0, who: 1, cat: 2, memo: 3, pay: 4, amount: 5 };
    const first = rows[0].map(s => String(s).trim());
    if (first.some(c => /날짜|date/i.test(c)) || first.some(c => /금액|amount/i.test(c))) {
      start = 1;
      const find = (re, fb) => { const i = first.findIndex(c => re.test(c)); return i >= 0 ? i : fb; };
      idx = {
        date: find(/날짜|date/i, 0),
        who: find(/구분|누가|who/i, 1),
        cat: find(/항목|분류|카테고리|category/i, 2),
        memo: find(/내용|메모|memo/i, 3),
        pay: find(/결제|수단|pay/i, 4),
        amount: find(/금액|amount/i, 5)
      };
    }

    const keyOf = t => [t.date, t.who, t.category, t.amount, t.memo || '', t.pay || ''].join('|');
    const existing = new Set(loadTransactions().map(keyOf));

    for (let r = start; r < rows.length; r++) {
      const cols = rows[r].map(s => String(s == null ? '' : s).trim());
      const dm = (cols[idx.date] || '').match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
      if (!dm) { result.invalid++; continue; }
      const date = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`;
      const amount = parseInt((cols[idx.amount] || '').replace(/[^\d]/g, ''), 10) || 0;
      if (amount <= 0) { result.invalid++; continue; }

      const whoRaw = cols[idx.who] || '';
      const who = /아내|별봉|wife/i.test(whoRaw) ? '아내' : '남편';

      const catRaw = cols[idx.cat] || '';
      const category = CATS.some(c => c.name === catRaw) ? catRaw : '기타';

      const memo = cols[idx.memo] || '';
      const payRaw = cols[idx.pay] || '';
      const pay = /계좌/.test(payRaw) ? '계좌이체' : (/현금/.test(payRaw) ? '현금' : '카드');

      const obj = { date, who, category, amount, memo, pay };
      const key = keyOf(obj);
      if (existing.has(key)) { result.skipped++; continue; }
      existing.add(key);

      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      localStorage.setItem(KEY_TX_PREFIX + id, JSON.stringify({
        id, date, who, category, amount, memo, pay, createdAt: new Date().toISOString()
      }));
      result.added++;
      result.lastDate = date;
    }
    return result;
  }

  function handleImportFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = importCsvText(reader.result);
        if (res.lastDate) {
          const y = parseInt(res.lastDate.split('-')[0], 10);
          const m = parseInt(res.lastDate.split('-')[1], 10);
          if (y === 2026 && m === 12) curMonth = 0;
          else if (y === 2027 && m >= 1 && m <= 12) curMonth = m;
          filterCat = null;
          render();
        }
        if (res.added === 0 && res.skipped === 0) {
          showToast(res.invalid > 0 ? '가져올 수 있는 내역이 없어요. CSV 형식을 확인해 주세요' : 'CSV에 내역이 없어요');
        } else {
          const parts = [`CSV에서 ${res.added}건을 가져왔어요`];
          if (res.skipped) parts.push(`이미 있는 ${res.skipped}건은 건너뜀`);
          if (res.invalid) parts.push(`형식이 맞지 않는 ${res.invalid}건은 건너뜀`);
          showToast(parts.join(' · '));
        }
      } catch (err) {
        showToast('CSV를 읽지 못했어요');
      }
    };
    reader.onerror = () => showToast('파일을 읽지 못했어요');
    reader.readAsText(file, 'utf-8');
  }

  // ---- Copy current month summary as plain text (to paste to 자비스) ----
  function buildSummaryText() {
    const mp = monthPrefix(curMonth);
    const inMonth = loadTransactions().filter(t => t.date.startsWith(mp));
    let total = 0, sumMe = 0, sumWife = 0;
    const byCat = {};
    CATS.forEach(c => { byCat[c.name] = 0; });
    inMonth.forEach(t => {
      total += t.amount;
      if (t.who === '남편') sumMe += t.amount;
      else if (t.who === '아내') sumWife += t.amount;
      if (byCat[t.category] === undefined) byCat[t.category] = 0;
      byCat[t.category] += t.amount;
    });

    const lines = [];
    lines.push(`[${monthTitle(curMonth)} 부부 가계부 요약]`);
    lines.push(`총 지출 ${fmt(total)}원 (${inMonth.length}건) · 인용 ${fmt(sumMe)}원 · 별봉이 ${fmt(sumWife)}원`);
    const budget = loadBudget();
    if (budget > 0) {
      const diff = budget - total;
      const pct = Math.round((total / budget) * 100);
      lines.push(diff >= 0
        ? `예산 ${fmt(budget)}원 중 ${fmt(diff)}원 남음 (${pct}%)`
        : `예산 ${fmt(budget)}원보다 ${fmt(-diff)}원 초과 (${pct}%)`);
    }
    const cats = CATS
      .map(c => ({ name: c.name, amt: byCat[c.name] || 0 }))
      .filter(c => c.amt > 0)
      .map(c => `${c.name} ${fmt(c.amt)}원`);
    if (cats.length) lines.push(`항목별: ${cats.join(' / ')}`);
    if (inMonth.length) {
      lines.push('');
      lines.push('내역:');
      inMonth.slice()
        .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || '').localeCompare(b.createdAt || ''))
        .forEach(t => {
          lines.push(`- ${t.date} ${WHO_LABEL[t.who] || t.who} · ${t.category} · ${fmt(t.amount)}원${t.memo ? ' · ' + t.memo : ''} (${t.pay || '카드'})`);
        });
    }
    return lines.join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  // Events
  $('prevMonth').addEventListener('click', () => { if (curMonth > 0) { curMonth--; filterCat = null; render(); } });
  $('nextMonth').addEventListener('click', () => { if (curMonth < 12) { curMonth++; filterCat = null; render(); } });

  $('whoFilter').querySelectorAll('.pill').forEach(btn => {
    btn.addEventListener('click', () => {
      filterWho = btn.dataset.who;
      $('whoFilter').querySelectorAll('.pill').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });
  });

  $('openAdd').addEventListener('click', openAdd);
  $('closeTx').addEventListener('click', closeTx);
  $('txOverlay').addEventListener('click', e => { if (e.target === $('txOverlay')) closeTx(); });
  $('saveTx').addEventListener('click', saveTx);
  $('deleteTx').addEventListener('click', handleDelete);

  $('whoSeg').querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      formWho = btn.dataset.val;
      syncSeg('whoSeg', formWho);
    });
  });
  $('paySeg').querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      formPay = btn.dataset.val;
      syncSeg('paySeg', formPay);
    });
  });

  $('txAmount').addEventListener('input', e => {
    const n = parseNum(e.target.value);
    e.target.value = n > 0 ? fmt(n) : '';
  });
  $('budgetInput').addEventListener('input', e => {
    const n = parseNum(e.target.value);
    e.target.value = n > 0 ? fmt(n) : '';
  });

  $('openBudget').addEventListener('click', () => {
    const b = loadBudget();
    $('budgetInput').value = b > 0 ? fmt(b) : '';
    $('budgetOverlay').classList.add('open');
    setTimeout(() => $('budgetInput').focus(), 80);
  });
  $('closeBudget').addEventListener('click', () => $('budgetOverlay').classList.remove('open'));
  $('budgetOverlay').addEventListener('click', e => { if (e.target === $('budgetOverlay')) $('budgetOverlay').classList.remove('open'); });
  $('saveBudget').addEventListener('click', () => {
    const b = parseNum($('budgetInput').value);
    if (b > 0) localStorage.setItem(KEY_BUDGET, String(b));
    else localStorage.removeItem(KEY_BUDGET);
    $('budgetOverlay').classList.remove('open');
    render();
    showToast(b > 0 ? `월 예산 ${fmt(b)}원으로 저장했어요` : '예산 설정을 해제했어요');
  });

  $('exportCsv').addEventListener('click', exportCsv);

  $('importCsv').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (file) handleImportFile(file);
    e.target.value = '';
  });

  $('copySummary').addEventListener('click', async () => {
    const ok = await copyText(buildSummaryText());
    showToast(ok ? '이번 달 내역을 복사했어요. 자비스에 붙여 보세요' : '복사에 실패했어요. 다시 한 번 눌러 주세요');
  });

  // Theme toggle (matte black default <-> white)
  function applyTheme(t) {
    const mode = t === 'white' ? 'white' : 'black';
    document.documentElement.setAttribute('data-theme', mode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'white' ? '#F2F2F7' : '#141414');
    const icon = $('themeIcon');
    if (icon) {
      icon.innerHTML = mode === 'black'
        ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    }
  }
  applyTheme(localStorage.getItem(KEY_THEME) || 'black');
  $('toggleTheme').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'white' ? 'black' : 'white';
    localStorage.setItem(KEY_THEME, next);
    applyTheme(next);
    showToast(next === 'white' ? '화이트 테마로 바꿨어요' : '매트 블랙 테마로 바꿨어요');
  });

  render();

  // Service worker (offline shell, installable PWA)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
