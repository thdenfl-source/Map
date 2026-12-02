// ══════════════════════════════════════════════════════════════════
//  23-logpdf — 로그북 PDF(월별 표) · 비행 후 요약 카드
// ══════════════════════════════════════════════════════════════════
// PDF 는 표를 캔버스에 그려 페이지마다 JPEG 그림으로 넣는다 — 한글 글꼴을 PDF 에 심지 않아도
// 기기 글꼴 그대로 나오고, 라이브러리가 필요 없다. A4 세로, 한 장에 26줄.
const _lpEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _lp2 = n => String(n).padStart(2, '0');
const _lpYmd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${_lp2(d.getMonth() + 1)}-${_lp2(d.getDate())}`; };
const _lpHm = ms => { const d = new Date(ms); return `${_lp2(d.getHours())}:${_lp2(d.getMinutes())}`; };
const _lpDur = min => { const m = Math.max(0, Math.round(min)); return `${Math.floor(m / 60)}:${_lp2(m % 60)}`; };

// ── PDF 만들기(그림 페이지) ──────────────────────────────────────
// pages: [Uint8Array(JPEG), …] · 각 그림의 픽셀 크기 → A4(595×842pt)에 꽉 채운다
function pdfFromJpegs(pages) {
  const enc = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const N = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Kids [${kids}] /Count ${N} >>`));
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, im = pg + 1, ct = pg + 2;
    obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
    obj(im, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); put(p.jpg); put('\nendstream'); });
    const cs = 'q 595 0 0 842 0 0 cm /Im0 Do Q';
    obj(ct, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
  });
  const xref = len, total = 3 + N * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) put(`${String(offs[n]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; parts.forEach(b => { out.set(b, o); o += b.length; });
  return out;
}
async function _lpCanvasJpeg(c) {
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  return { jpg: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
}

// ── 로그북 표 ────────────────────────────────────────────────────
// 이·착륙 기록(13-ops ftLog) 한 달(또는 전체) — 날짜 · 출발/도착 · 이륙/착륙 · 비행 · 야간 · 착륙 수
function logbookRows(ym) {
  return ftLog().filter(r => !ym || _lpYmd(r.off).slice(0, 7) === ym).sort((a, b) => a.off - b.off).map(r => {
    const n = typeof ftNight === 'function' ? ftNight(r) : { min: 0, ldg: 1, nightLdg: 0 };
    return { date: _lpYmd(r.off), from: r.from, to: r.to, off: _lpHm(r.off), on: _lpHm(r.on), min: r.min || Math.round((r.on - r.off) / 60000), night: n.min, ldg: n.ldg, nldg: n.nightLdg };
  });
}
const LP_COLS = [['날짜', 120], ['출발', 150], ['도착', 150], ['이륙', 80], ['착륙', 80], ['비행', 90], ['야간', 90], ['착륙 수', 80], ['야간 착륙', 90]];
async function logbookPdf(ym) {
  const rows = logbookRows(ym);
  if (!rows.length) { uiToast(`${ym || '전체'} — 이·착륙 기록이 없습니다`, 'warn'); return null; }
  let who = ''; try { who = dsAircraft().name || ''; } catch (e) { _swallow(e); }
  const W = 1240, H = 1754, M = 70, PER = 26, RH = 50;
  const pagesRows = []; for (let i = 0; i < rows.length; i += PER) pagesRows.push(rows.slice(i, i + PER));
  const tot = rows.reduce((s, r) => ({ min: s.min + r.min, night: s.night + r.night, ldg: s.ldg + r.ldg, nldg: s.nldg + r.nldg }), { min: 0, night: 0, ldg: 0, nldg: 0 });
  const pages = [];
  const scale = (W - 2 * M) / LP_COLS.reduce((s, c) => s + c[1], 0);
  for (let pi = 0; pi < pagesRows.length; pi++) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#111';
    g.font = 'bold 40px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
    g.fillText(`비행 기록부 ${ym || '전체'}`, M, M + 30);
    g.font = '24px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif'; g.fillStyle = '#444';
    g.fillText(`${who ? '기체 ' + who + ' · ' : ''}만든 날 ${_lpYmd(Date.now())} · ${pi + 1} / ${pagesRows.length}쪽`, M, M + 70);
    let y = M + 110, x = M;
    g.fillStyle = '#e8eef3'; g.fillRect(M, y, W - 2 * M, RH); g.fillStyle = '#111'; g.font = 'bold 24px sans-serif';
    LP_COLS.forEach(([t, w]) => { g.fillText(t, x + 8, y + 33); x += w * scale; });
    y += RH;
    g.font = '24px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
    pagesRows[pi].forEach((r, k) => {
      if (k % 2) { g.fillStyle = '#f6f8fa'; g.fillRect(M, y, W - 2 * M, RH); }
      g.fillStyle = '#111'; x = M;
      [r.date, r.from, r.to, r.off, r.on, _lpDur(r.min), r.night ? _lpDur(r.night) : '', String(r.ldg), r.nldg ? String(r.nldg) : ''].forEach((v, ci) => {
        let s = String(v); while (g.measureText(s).width > LP_COLS[ci][1] * scale - 12 && s.length > 2) s = s.slice(0, -2) + '…';
        g.fillText(s, x + 8, y + 33); x += LP_COLS[ci][1] * scale;
      });
      g.strokeStyle = '#d0d7de'; g.lineWidth = 1; g.beginPath(); g.moveTo(M, y + RH); g.lineTo(W - M, y + RH); g.stroke();
      y += RH;
    });
    if (pi === pagesRows.length - 1) {
      y += 20; g.fillStyle = '#e8eef3'; g.fillRect(M, y, W - 2 * M, RH + 10); g.fillStyle = '#111'; g.font = 'bold 26px sans-serif';
      g.fillText(`합계  ${rows.length}회 · 비행 ${_lpDur(tot.min)} · 야간 ${_lpDur(tot.night)} · 착륙 ${tot.ldg}회(야간 ${tot.nldg})`, M + 10, y + 40);
      y += RH + 80; g.font = '24px sans-serif'; g.fillStyle = '#444';
      g.fillText('확인  ____________________   (서명)', W - M - 560, y);
      g.font = '20px sans-serif'; g.fillStyle = '#888';
      g.fillText('GPS 로 자동 기록한 이·착륙 시각입니다 — 공식 기록부와 대조하십시오.', M, H - M);
    }
    pages.push(await _lpCanvasJpeg(c));
  }
  return { pdf: pdfFromJpegs(pages), rows: rows.length, pages: pages.length };
}
async function logbookPdfOpen() {
  const months = [...new Set(ftLog().map(r => _lpYmd(r.off).slice(0, 7)))].sort().reverse();
  if (!months.length) { uiToast('이·착륙 기록이 없습니다', 'warn'); return; }
  const v = await uiPrompt(`어느 달을 PDF 로 만들까요? (YYYY-MM · 비우면 전체)\n기록이 있는 달: ${months.slice(0, 8).join(', ')}`, months[0]);
  if (v == null) return;
  const ym = String(v).trim();
  if (ym && !/^\d{4}-\d{2}$/.test(ym)) { uiAlert('2026-12 처럼 넣어 주세요.'); return; }
  const r = await logbookPdf(ym);
  if (!r) return;
  const name = `logbook_${ym || 'all'}.pdf`;
  const blob = new Blob([r.pdf], { type: 'application/pdf' });
  try {
    const f = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return r; }
  } catch (e) { if (e && e.name === 'AbortError') return r; _swallow(e); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  uiToast(`${name} — ${r.rows}회 · ${r.pages}쪽`);
  return r;
}

// ══════════════════════════════════════════════════════════════════
//  25. 비행 후 요약 카드
// ══════════════════════════════════════════════════════════════════
// 비행 종료를 누르면(녹화가 저장된 뒤) 한 장으로: 구간 · 이·착륙 시각 · 비행 시간 · 거리 ·
// 최고 고도 · 평균/최고 속도 · 연료(기체 설정의 시간당 소모로 어림) · 야간 · 착륙 수.
// 비행 기록 목록의 '요약' 으로도 연다. 그림(PNG) · 글로 공유할 수 있다.
function flightSummary(f, ft) {
  const P = (f && f.pts) || [];
  let maxGs = 0;
  for (let i = 1; i < P.length; i++) { const dtH = (P[i][3] - P[i - 1][3]) / 3600e3; if (dtH > 0 && dtH < 0.05) maxGs = Math.max(maxGs, distance(P[i - 1][0], P[i - 1][1], P[i][0], P[i][1]) / dtH); }
  const ends = f && typeof flogEnds === 'function' ? flogEnds(f) : { from: '', to: '' };
  const off = ft ? ft.off : f ? f.start : Date.now(), on = ft ? ft.on : f ? f.end : Date.now();
  const min = Math.max(0, (on - off) / 60000);
  const night = ft && typeof ftNight === 'function' ? ftNight(ft) : null;
  let fuel = null; try { const a = dsAircraft(); if (a.burn) fuel = { used: Math.round(a.burn * min / 60), unit: a.unit || 'L' }; } catch (e) { _swallow(e); }
  const dist = f ? f.distNM || 0 : 0;
  return { from: (ft && ft.from) || ends.from || '—', to: (ft && ft.to) || ends.to || '—', off, on, min, dist,
           maxAlt: f && f.maxAltFt != null ? f.maxAltFt : null, avgGs: min > 1 ? Math.round(dist / (min / 60)) : null, maxGs: maxGs ? Math.round(maxGs) : null,
           fuel, night: night ? night.min : 0, ldg: night ? night.ldg : 1, nldg: night ? night.nightLdg : 0, n: P.length, name: f ? f.name : '' };
}
function flightSummaryText(s) {
  return [`[비행 요약] ${_lpYmd(s.off)} ${s.from} → ${s.to}`,
    `이륙 ${_lpHm(s.off)} · 착륙 ${_lpHm(s.on)} · 비행 ${_lpDur(s.min)}`,
    `거리 ${s.dist.toFixed(1)}NM${s.avgGs ? ` · 평균 ${s.avgGs}kt` : ''}${s.maxGs ? ` · 최고 ${s.maxGs}kt` : ''}${s.maxAlt != null ? ` · 최고 고도 ${s.maxAlt.toLocaleString()}ft` : ''}`,
    `${s.fuel ? `연료 약 ${s.fuel.used}${s.fuel.unit} · ` : ''}착륙 ${s.ldg}회${s.night ? ` · 야간 ${_lpDur(s.night)}` : ''}`].join('\n');
}
let _fsLast = null;
function flightSummaryOpen(s) {
  _fsLast = s;
  const T = (v, k) => `<div class="fs-c"><b>${v}</b><span>${k}</span></div>`;
  uiSheetOpen('fsum', '비행 요약', `<div class="fs-route"><b>${_lpEsc(s.from)}</b> → <b>${_lpEsc(s.to)}</b><small>${_lpYmd(s.off)} · ${_lpHm(s.off)}–${_lpHm(s.on)}</small></div>` +
    `<div class="fs-g">${T(_lpDur(s.min), '비행 시간')}${T(s.dist.toFixed(1) + '<small>NM</small>', '거리')}${T(s.maxAlt != null ? s.maxAlt.toLocaleString() + '<small>ft</small>' : '—', '최고 고도')}` +
    `${T(s.avgGs ? s.avgGs + '<small>kt</small>' : '—', '평균 속도')}${T(s.fuel ? s.fuel.used + '<small>' + _lpEsc(s.fuel.unit) + '</small>' : '—', '연료(어림)')}${T(String(s.ldg) + (s.nldg ? `<small> 야간 ${s.nldg}</small>` : ''), '착륙')}</div>` +
    (s.night ? `<div class="fs-n">야간 비행 ${_lpDur(s.night)}</div>` : '') +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('flightSummaryShare', 'img')}>그림으로 공유</div><div class="ui-btn block" ${act('flightSummaryShare', 'text')}>글로 공유</div></div>` +
    `<div class="rm-note">${s.fuel ? '연료는 기체 설정의 시간당 소모로 어림한 값입니다. ' : '기체 설정에 시간당 연료 소모를 넣으면 연료도 어림합니다. '}이·착륙 기록부(PDF)는 이·착륙 기록 화면에서.</div>`);
}
async function flightSummaryImage(s) {
  const W = 1080, H = 1080, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), F = '-apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#071a24'); grd.addColorStop(1, '#02080c'); g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = '#00e5ff'; g.font = `bold 44px ${F}`; g.fillText('비행 요약', 70, 110);
  g.fillStyle = '#8aa3b8'; g.font = `32px ${F}`; g.fillText(`${_lpYmd(s.off)}  ${_lpHm(s.off)} – ${_lpHm(s.on)}`, 70, 165);
  g.fillStyle = '#fff'; g.font = `bold 76px ${F}`; g.fillText(`${s.from}  →  ${s.to}`, 70, 290);
  const cells = [['비행 시간', _lpDur(s.min)], ['거리', `${s.dist.toFixed(1)} NM`], ['최고 고도', s.maxAlt != null ? `${s.maxAlt.toLocaleString()} ft` : '—'],
    ['평균 속도', s.avgGs ? `${s.avgGs} kt` : '—'], ['연료(어림)', s.fuel ? `${s.fuel.used} ${s.fuel.unit}` : '—'], ['착륙', `${s.ldg}${s.nldg ? ` (야간 ${s.nldg})` : ''}`]];
  cells.forEach(([k, v], i) => {
    const x = 70 + (i % 2) * 480, y = 400 + Math.floor(i / 2) * 190;
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x, y, 450, 160);
    g.fillStyle = '#8aa3b8'; g.font = `30px ${F}`; g.fillText(k, x + 28, y + 52);
    g.fillStyle = '#fff'; g.font = `bold 58px ${F}`; g.fillText(v, x + 28, y + 125);
  });
  if (s.night) { g.fillStyle = '#b39ddb'; g.font = `32px ${F}`; g.fillText(`야간 비행 ${_lpDur(s.night)}`, 70, 1010); }
  return new Promise(r => c.toBlob(r, 'image/png'));
}
async function flightSummaryShare(kind) {
  const s = _fsLast; if (!s) return;
  if (kind === 'text') { try { if (navigator.share) { await navigator.share({ title: '비행 요약', text: flightSummaryText(s) }); return; } } catch (e) { if (e && e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(flightSummaryText(s)); uiToast('요약을 복사했습니다'); } catch (e) { uiAlert(flightSummaryText(s)); } return; }
  const blob = await flightSummaryImage(s), name = `flight_${_lpYmd(s.off)}_${String(s.from).replace(/[^\w가-힣]/g, '')}.png`;
  try { const f = new File([blob], name, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: '비행 요약' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; _swallow(e); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  uiToast('요약 그림을 저장했습니다');
}
// 비행 기록 하나로(목록의 '요약')
async function flightSummaryFor(id) {
  const f = await flogGet(+id); if (!f) return null;
  const ft = ftLog().find(r => r.off <= f.end + 300e3 && r.on >= f.start - 300e3) || null;
  const s = flightSummary(f, ft); flightSummaryOpen(s); return s;
}
// 비행 종료 → 저장된 녹화로 요약
(function () {
  if (typeof flightEnd !== 'function') return;
  const base = flightEnd;
  flightEnd = async function () {
    const ok = await base.apply(this, arguments);
    if (!ok) return ok;
    try {
      const list = await flogAll(), f = list[0];
      if (f && Date.now() - f.end < 15 * 60e3) {
        const ft = ftLog().find(r => r.on >= f.start - 300e3) || null;
        setTimeout(() => flightSummaryOpen(flightSummary(f, ft)), 400);
      }
    } catch (e) { _swallow(e); }
    return ok;
  };
  try { APP_ACT.flightEnd = (...a) => flightEnd(...a); } catch (e) { _swallow(e); }   // flightToggle 은 이름으로 부르므로 그대로 이것을 쓴다
})();
// 들어가는 곳 — 이·착륙 기록에 PDF, 비행 기록 줄마다 요약
appOn('cdu:screen', (mode, container) => {
  if (mode === 'FTIMES') {
    const csv = container.querySelector('[data-act="ftExportCsv"]');
    if (csv && !container.querySelector('[data-act="logbookPdfOpen"]')) csv.insertAdjacentHTML('afterend', `<div ${act('logbookPdfOpen')} class="ui-btn block sm">${icon('download', 's')} PDF 기록부</div>`);
  }
  if (mode === 'FLIGHTLOG') {
    const addBtns = () => document.querySelectorAll('#flog-list [data-act="replayOpen"]').forEach(b => {
      if (b.parentElement.querySelector('[data-act="flightSummaryFor"]')) return;
      const id = JSON.parse(b.dataset.arg || '[0]')[0];
      b.insertAdjacentHTML('afterend', `<div ${act('flightSummaryFor', id)} class="ui-btn block sm">요약</div>`);
    });
    setTimeout(addBtns, 300); setTimeout(addBtns, 1200);
  }
});

(function lpCss() {
  const st = document.createElement('style');
  st.textContent = `
.fs-route { color:#fff; font-size:20px; margin:2px 2px 10px; } .fs-route b { color:#00e5ff; } .fs-route small { display:block; color:#8a97a5; font-size:12px; margin-top:2px; }
.fs-g { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.fs-c { border:1px solid #2a3a48; border-radius:8px; padding:8px 4px; text-align:center; background:#0a1116; }
.fs-c b { display:block; color:#fff; font-size:19px; } .fs-c b small { font-size:11px; color:#9fb3c8; margin-left:2px; } .fs-c span { color:#8a97a5; font-size:11px; }
.fs-n { color:#b39ddb; font-size:12px; margin-top:6px; }`;
  document.head.appendChild(st);
})();

appRegister({ logbookPdfOpen, flightSummaryShare, flightSummaryFor });
