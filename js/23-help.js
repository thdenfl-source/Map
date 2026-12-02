// ══════════════════════════════════════════════════════════════════
//  23-help — 기기 성능 진단 · 글자/대비 묶음 · 새 기능 둘러보기
// ══════════════════════════════════════════════════════════════════
const _hpEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ══════════════════════════════════════════════════════════════════
//  28. 기기 성능 진단 — 몇 분 재서 보고서로
// ══════════════════════════════════════════════════════════════════
// GPS 가 얼마나 자주 · 정확히 들어오는지, 앱이 멈칫하는지(이벤트 지연 · 긴 작업), 계기를 몇 번
// 그리는지, 일(스케줄러)마다 얼마를 쓰는지, 배터리가 얼마나 주는지. 결과는 복사해 보낼 수 있다.
const PERF = { on: false, t0: 0, dur: 0, gps: [], acc: [], lag: [], long: 0, longMs: 0, draws: 0, jobs0: null, bat0: null, timers: [], obs: null, res: null };
function _pct(a, p) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
function perfStart(min) {
  if (PERF.on) return false;
  const dur = Math.max(0.1, +min || 3) * 60e3;
  Object.assign(PERF, { on: true, t0: Date.now(), dur, gps: [], acc: [], lag: [], long: 0, longMs: 0, draws: 0, res: null,
    jobs0: typeof appJobs === 'function' ? appJobs() : [], bat0: typeof BAT !== 'undefined' && BAT.level != null ? { t: Date.now(), level: BAT.level, charging: BAT.charging } : null });
  // GPS — lastGpsMs 가 바뀌는 간격
  let lastG = typeof lastGpsMs !== 'undefined' ? lastGpsMs : 0;
  PERF.timers.push(setInterval(() => {
    const g = typeof lastGpsMs !== 'undefined' ? lastGpsMs : 0;
    if (g && g !== lastG) { if (lastG) PERF.gps.push(g - lastG); lastG = g; if (typeof _gpsLastAcc !== 'undefined' && _gpsLastAcc != null) PERF.acc.push(_gpsLastAcc); }
  }, 250));
  // 이벤트 지연 — 0.5초 타이머가 얼마나 늦게 오나
  let exp = performance.now() + 500;
  PERF.timers.push(setInterval(() => { const n = performance.now(); PERF.lag.push(Math.max(0, n - exp)); exp = n + 500; }, 500));
  // 긴 작업(50ms 넘게 막은 것) — 크롬만
  try { PERF.obs = new PerformanceObserver(l => l.getEntries().forEach(e => { PERF.long++; PERF.longMs += e.duration; })); PERF.obs.observe({ type: 'longtask', buffered: false }); } catch (e) { PERF.obs = null; }
  // 계기 그리기 수
  if (typeof drawPFD === 'function' && !drawPFD._perf) { const d0 = drawPFD; drawPFD = function () { if (PERF.on) PERF.draws++; return d0.apply(this, arguments); }; drawPFD._perf = d0; }
  PERF.timers.push(setTimeout(() => perfStop(), dur));
  PERF.timers.push(setInterval(_perfProgress, 1000));
  _perfProgress();
  return true;
}
function perfStop() {
  if (!PERF.on) return PERF.res;
  PERF.on = false;
  PERF.timers.forEach(t => { clearInterval(t); clearTimeout(t); }); PERF.timers = [];
  try { if (PERF.obs) PERF.obs.disconnect(); } catch (e) { _swallow(e); }
  if (drawPFD._perf) { drawPFD = drawPFD._perf; }
  PERF.res = perfReport();
  _perfShow();
  return PERF.res;
}
function perfReport() {
  const sec = Math.max(1, (Date.now() - PERF.t0) / 1000);
  const j0 = new Map((PERF.jobs0 || []).map(j => [j.name, j]));
  const jobs = (typeof appJobs === 'function' ? appJobs() : []).map(j => { const a = j0.get(j.name) || { runs: 0, avgMs: 0 }; const runs = j.runs - a.runs; const ms = j.runs * j.avgMs - a.runs * a.avgMs; return { name: j.name, runs, ms }; })
    .filter(j => j.runs > 0).sort((a, b) => b.ms - a.ms).slice(0, 5);
  let drain = null;
  if (PERF.bat0 && typeof BAT !== 'undefined' && BAT.level != null && !BAT.charging && !PERF.bat0.charging) { const h = (Date.now() - PERF.bat0.t) / 3600e3; if (h > 0.03) drain = Math.round((PERF.bat0.level - BAT.level) * 100 / h); }
  const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
  const gpsAvg = PERF.gps.length ? PERF.gps.reduce((s, x) => s + x, 0) / PERF.gps.length / 1000 : null;
  const r = { sec: Math.round(sec), gpsN: PERF.gps.length + (PERF.gps.length ? 1 : 0), gpsAvg, gpsMax: PERF.gps.length ? Math.max(...PERF.gps) / 1000 : null,
    acc: _pct(PERF.acc, 0.5), lag95: _pct(PERF.lag, 0.95), lagMax: PERF.lag.length ? Math.max(...PERF.lag) : null, long: PERF.long, longMs: Math.round(PERF.longMs), longOk: !!PERF.obs,
    fps: +(PERF.draws / sec).toFixed(1), jobs, drain, mem, saver: typeof batSaverOn === 'function' && batSaverOn(), ua: navigator.userAgent.replace(/\s*\(KHTML[^)]*\)/, '').slice(0, 120) };
  r.verdict = [];
  if (r.gpsAvg == null) r.verdict.push(['warn', 'GPS 위치가 한 번도 들어오지 않았습니다 — GPS 를 켜고 하늘이 보이는 곳에서 다시 재세요']);
  else if (r.gpsMax > 10) r.verdict.push(['warn', `GPS 가 ${r.gpsMax.toFixed(0)}초까지 끊겼습니다 — 기기 위치 설정(정확도 높음) · 거치 자리를 확인하세요`]);
  else r.verdict.push(['ok', `GPS 는 평균 ${r.gpsAvg.toFixed(1)}초마다 들어옵니다(앱은 3초마다 씁니다)`]);
  if (r.acc != null) r.verdict.push([r.acc > 50 ? 'warn' : 'ok', `GPS 정확도 중앙값 ${Math.round(r.acc)}m`]);
  if (r.lag95 != null) r.verdict.push([r.lag95 > 200 ? 'bad' : r.lag95 > 60 ? 'warn' : 'ok', `앱 멈칫함(지연 95%) ${Math.round(r.lag95)}ms${r.lagMax ? ` · 최대 ${Math.round(r.lagMax)}ms` : ''}`]);
  if (r.longOk) r.verdict.push([r.long > sec / 10 ? 'warn' : 'ok', `긴 작업 ${r.long}번 · ${r.longMs}ms`]);
  r.verdict.push(['ok', `계기 그리기 초당 ${r.fps}번${r.saver ? '(절전 중)' : ''}`]);
  if (r.drain != null) r.verdict.push([r.drain > 25 ? 'warn' : 'ok', `배터리 ${r.drain}%/시간${r.drain > 25 ? ' — 화면 밝기 · 3D · 기상 레이어를 줄여 보세요' : ''}`]);
  return r;
}
function perfText(r) {
  return [`[성능 진단] ${new Date().toLocaleString()} · ${r.sec}초`, ...r.verdict.map(v => `${v[0] === 'ok' ? '✓' : v[0] === 'warn' ? '▲' : '✖'} ${v[1]}`),
    `일(스케줄러) 상위: ${r.jobs.map(j => `${j.name} ${j.ms.toFixed(0)}ms/${j.runs}회`).join(', ') || '—'}`,
    r.mem ? `메모리 ${r.mem}MB` : '', `기기 ${r.ua}`].filter(Boolean).join('\n');
}
function _perfProgress() {
  const el = document.getElementById('perf-prog');
  if (!el || !PERF.on) return;
  const s = Math.round((Date.now() - PERF.t0) / 1000), tot = Math.round(PERF.dur / 1000);
  el.innerHTML = `재는 중 ${s} / ${tot}초 · GPS ${PERF.gps.length}번 · 계기 ${PERF.draws}번 <span class="ui-btn sm" ${act('perfStop')}>지금 끝내기</span>`;
}
function _perfShow() {
  const r = PERF.res;
  const body = r ? `<div class="pf-list">${r.verdict.map(v => `<div class="pf-v ${v[0]}"><i>${v[0] === 'ok' ? '✓' : v[0] === 'warn' ? '▲' : '✖'}</i>${_hpEsc(v[1])}</div>`).join('')}</div>` +
      `<div class="pf-jobs"><b>일마다 쓴 시간</b>${r.jobs.map(j => `<span>${_hpEsc(j.name)} ${j.ms.toFixed(0)}ms · ${j.runs}회</span>`).join('') || '<span>—</span>'}</div>` +
      `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('perfCopy')}>결과 복사</div><div class="ui-btn block" ${act('perfOpen')}>다시 재기</div></div>`
    : '';
  if (uiSheetIsOpen('perf') || r) uiSheetOpen('perf', '기기 성능 진단', body);
}
function perfOpen() {
  if (PERF.on) { uiSheetOpen('perf', '기기 성능 진단', `<div id="perf-prog" class="pf-prog"></div>`); _perfProgress(); return; }
  const b = m => `<div class="ui-btn block" ${act('perfGo', m)}>${m < 1 ? Math.round(m * 60) + '초' : m + '분'}</div>`;
  uiSheetOpen('perf', '기기 성능 진단', `<div class="sh-sub">GPS 가 들어오는 간격 · 정확도, 앱이 멈칫하는지, 계기를 그리는 횟수, 배터리 소모를 잽니다. 평소 비행처럼 GPS 를 켜고 지도 · PFD 를 띄운 채 두세요.</div>` +
    `<div class="ui-btns">${b(1)}${b(3)}${b(10)}</div>`);
}
function perfGo(m) { perfStart(m); uiSheetOpen('perf', '기기 성능 진단', `<div id="perf-prog" class="pf-prog"></div><div class="rm-note">재는 동안 다른 화면으로 가도 됩니다 — 끝나면 결과가 뜹니다.</div>`); _perfProgress(); }
async function perfCopy() { const t = perfText(PERF.res); try { await navigator.clipboard.writeText(t); uiToast('진단 결과를 복사했습니다'); } catch (e) { uiAlert(t); } }
appOn('cdu:screen', (mode, container) => {
  if (mode === 'DIAG' && !container.querySelector('[data-act="perfOpen"]')) container.insertAdjacentHTML('afterbegin', `<div ${act('perfOpen')} class="ui-btn block primary" style="margin-bottom:6px;">${icon('pulse', 's')} 기기 성능 진단(1 · 3 · 10분)</div>`);
});

// ══════════════════════════════════════════════════════════════════
//  29. 글자 · 대비 묶음
// ══════════════════════════════════════════════════════════════════
// 화면(밝기 · 글자) 창 맨 위에 한 번에 바꾸는 묶음 넷.
const TXT_PRESETS = {
  base:  { t: '기본',   d: '보통 글자',                mode: 'day',   scale: 1,    dim: 0,    bold: false },
  big:   { t: '크게',   d: '노안 — 글자 130% · 굵게',   mode: 'day',   scale: 1.3,  dim: 0,    bold: true },
  sun:   { t: '햇빛',   d: '직사광선 — 고대비 · 굵게',  mode: 'sun',   scale: 1.15, dim: 0,    bold: true },
  night: { t: '야간',   d: '어둡게 · 붉은 딤',          mode: 'night', scale: 1,    dim: 0.3,  bold: false },
};
let txtPreset = 'base', txtBold = false;
try { const v = localStorage.getItem('txtPreset'); if (TXT_PRESETS[v]) txtPreset = v; txtBold = localStorage.getItem('txtBold') === '1'; } catch (e) { _swallow(e); }
function _txtBoldApply() { document.body.classList.toggle('txt-bold', !!txtBold); }
function txtPresetSet(k) {
  const p = TXT_PRESETS[k]; if (!p) return;
  txtPreset = k; txtBold = p.bold;
  try { localStorage.setItem('txtPreset', k); localStorage.setItem('txtBold', txtBold ? '1' : '0'); } catch (e) { _swallow(e); }
  try { dsMode(p.mode); } catch (e) { _swallow(e); }
  try { uiScaleSet(p.scale); } catch (e) { _swallow(e); }
  try { dsDimSet(p.dim); } catch (e) { _swallow(e); }
  _txtBoldApply();
  try { _dsSheetRefresh(); } catch (e) { _swallow(e); }
  uiToast(`글자 · 대비 — ${p.t}`);
}
function txtBoldToggle() { txtBold = !txtBold; try { localStorage.setItem('txtBold', txtBold ? '1' : '0'); } catch (e) { _swallow(e); } _txtBoldApply(); try { _dsSheetRefresh(); } catch (e) { _swallow(e); } }
(function () {
  if (typeof dsDisplayHtml !== 'function') return;
  const base = dsDisplayHtml;
  dsDisplayHtml = function () {
    return `<div class="ds-h">한 번에 바꾸기</div><div class="ds-row txp">` +
      Object.entries(TXT_PRESETS).map(([k, p]) => `<div class="ds-seg${txtPreset === k ? ' on' : ''}" ${act('txtPresetSet', k)}><b>${p.t}</b><span>${p.d}</span></div>`).join('') + `</div>` +
      base.apply(this, arguments) +
      `<div class="ds-h">글자 굵게</div><div class="ds-row"><div class="ds-seg sm${txtBold ? ' on' : ''}" ${act('txtBoldToggle')}><b>${txtBold ? '굵게 켬' : '굵게 끔'}</b><span>CDU · PLAN · 시트 · 값 줄</span></div></div>`;
  };
})();
_txtBoldApply();
_SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('dsDisplayOpen'), `글자 · 대비 — ${TXT_PRESETS[txtPreset].t}`, '기본 · 크게(노안) · 햇빛 · 야간을 한 번에, 글자 굵게') });

// ══════════════════════════════════════════════════════════════════
//  30. 새 기능 둘러보기
// ══════════════════════════════════════════════════════════════════
// 화면을 차례로 옮기며 그 단추를 밝히고 말풍선으로 짧게 알린다. 바뀐 내용 창 · 설정 · 도우미에서 연다.
const TOUR_STEPS = [
  { go: () => { navGo('map'); try { mapMoreToggle(true); } catch (e) { _swallow(e); } }, sel: '#flight-start-btn', t: '비행 시작', d: 'GPS · 항적 녹화 · 따라가기를 한 번에. 비행 종료를 누르면 녹화가 저장되고 비행 요약이 뜹니다.' },
  { go: () => { navGo('map'); try { mapMoreToggle(true); } catch (e) { _swallow(e); } }, sel: '#xtra-btn', t: '비행 도우미', d: '주기 점검 알림 · 위치 보고 · 받아 둔 지도 · 3D 미리 날기 · QR 받기를 한 곳에.' },
  { go: () => { navGo('map'); try { mapMoreToggle(false); toggleLayerGroup(true); } catch (e) { _swallow(e); } }, sel: '#taws-btn', t: 'TAWS 지형 색칠', d: '내 고도보다 높은 지형은 빨강, 1,000ft 안은 노랑. 지형 높이 색으로도 바꿀 수 있습니다.' },
  { go: () => { navGo('map'); try { toggleLayerGroup(true); } catch (e) { _swallow(e); } }, sel: '#lyr-btn', t: '레이어', d: '바람 · NOTAM · FIX · 공역, 아래 목록에서 기상 레이더 · 낙뢰 · SIGMET · 주변 항공기 · 드론 구역.' },
  { go: () => navGo('pfd'), sel: '#pfd-flight-btn', skip: true, t: 'PFD 에서도 비행 시작', d: 'REC 자리를 이어받았습니다 — 계기를 보면서 시작 · 종료.' },
  { go: () => { navGo('cdu'); switchMode('HOME'); }, sel: '[data-home="emerg"]', t: '위치보고', d: '무전으로 위치를 불러 주기 좋게 — 기준 공항에서의 방위 · 거리, 가까운 착륙 후보.' },
  { go: () => { navGo('cdu'); switchMode('HOME'); }, sel: '[data-home="fpl"]', t: '비행계획', d: 'PLAN 탭 대신 여기서. 경로 단면 · 공유(링크 · GPX · QR) · 트랙 파일 → 비행계획.' },
  { go: () => { navGo('cdu'); switchMode('SETTINGS'); }, sel: null, t: '설정', d: '절전 모드(배터리 30% 이하 자동) · 글자 · 대비 묶음 · 밀도고도 기준 · 내 기체 ADS-B 코드.' },
];
let _tourI = -1;
function tourStart() { try { uiSheetClose(); } catch (e) { _swallow(e); } _tourI = -1; tourNext(); return TOUR_STEPS.length; }
function tourNext() {
  _tourI++;
  if (_tourI >= TOUR_STEPS.length) { tourEnd(); uiToast('둘러보기를 마쳤습니다 — 설정 · 도우미에서 다시 볼 수 있습니다'); return; }
  const s = TOUR_STEPS[_tourI];
  try { s.go(); } catch (e) { _swallow(e); }
  setTimeout(() => _tourShow(s), 350);
}
function _tourShow(s) {
  let ov = document.getElementById('tour');
  if (!ov) { ov = document.createElement('div'); ov.id = 'tour'; document.body.appendChild(ov); }
  const el = s.sel ? document.querySelector(s.sel) : null;
  const r = el && el.getBoundingClientRect();
  const vis = r && r.width > 0 && r.height > 0;
  if (!vis && s.skip) { tourNext(); return; }      // 좁은 화면에서 접힌 단추는 건너뛴다
  const hole = vis ? `<div class="tour-hole" style="left:${r.left - 6}px;top:${r.top - 6}px;width:${r.width + 12}px;height:${r.height + 12}px;"></div>` : '';
  const below = vis ? r.bottom + 170 < innerHeight : true;
  const bTop = vis ? (below ? r.bottom + 14 : Math.max(10, r.top - 160)) : innerHeight / 2 - 80;
  ov.className = vis ? '' : 'dim';
  ov.innerHTML = hole + `<div class="tour-b" style="top:${Math.round(bTop)}px"><div class="tour-n">${_tourI + 1} / ${TOUR_STEPS.length}</div><b>${_hpEsc(s.t)}</b><p>${_hpEsc(s.d)}</p>` +
    `<div class="tour-btns"><button data-act="tourEnd">그만</button><button class="pri" data-act="tourNext">${_tourI === TOUR_STEPS.length - 1 ? '마치기' : '다음'}</button></div></div>`;
}
function tourEnd() { _tourI = -1; const o = document.getElementById('tour'); if (o) o.remove(); try { mapMoreToggle(false); } catch (e) { _swallow(e); } }
// 바뀐 내용 창에 '둘러보기' 단추
(function () {
  if (typeof whatsNewHtml !== 'function') return;
  const base = whatsNewHtml;
  whatsNewHtml = function () { return base.apply(this, arguments).replace(/<div class="ui-btns" style="margin-top:8px;">/, `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block" ${act('tourStart')}>둘러보기</div>`); };
})();
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('tourStart'), '새 기능 둘러보기', '비행 시작 · 도우미 · TAWS · 레이어 · 위치보고 · 공유를 화면에서 짚어 줍니다') });
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('perfOpen'), '기기 성능 진단', 'GPS 간격 · 정확도 · 멈칫함 · 계기 그리기 · 배터리를 몇 분 재서 보고서로') });
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'XTRA' || container.querySelector('[data-act="tourStart"]')) return;
  container.insertAdjacentHTML('beforeend', `<div class="xt-h">도움</div>` +
    `<div class="xt-row" data-act="tourStart">${icon('info')}<span><b>새 기능 둘러보기</b><small>화면에서 단추를 짚어 줍니다</small></span></div>` +
    `<div class="xt-row" data-act="perfOpen">${icon('pulse')}<span><b>기기 성능 진단</b><small>GPS · 멈칫함 · 배터리를 몇 분 재서</small></span></div>`);
});

(function hpCss() {
  const st = document.createElement('style');
  st.textContent = `
.pf-prog { color:#cdd6df; font-size:13px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:8px 2px; }
.pf-v { display:flex; gap:8px; padding:6px 2px; border-top:1px solid #1e2c3a; color:#cdd6df; font-size:13px; } .pf-v i { font-style:normal; font-weight:800; width:16px; }
.pf-v.ok i { color:#7fe0b0; } .pf-v.warn i { color:#ffab40; } .pf-v.bad i { color:#ff5252; }
.pf-jobs { margin-top:6px; color:#8a97a5; font-size:11px; display:flex; flex-wrap:wrap; gap:4px 10px; } .pf-jobs b { width:100%; color:#cdd6df; }
.ds-row.txp { flex-wrap:wrap; } .ds-row.txp .ds-seg { flex:1 1 40%; }
body.txt-bold #mainContentArea, body.txt-bold #fp-wrap, body.txt-bold #ui-sheet, body.txt-bold #map-databar, body.txt-bold .ui-toast { font-weight:700; }
body.txt-bold #mainContentArea *, body.txt-bold #fp-wrap * { font-weight:inherit; }
#tour { position:fixed; inset:0; z-index:6000; } #tour.dim { background:rgba(0,0,0,.6); }
#tour .tour-hole { position:fixed; border-radius:10px; border:2px solid #00e5ff; box-shadow:0 0 0 4000px rgba(0,0,0,.6); pointer-events:none; }
#tour .tour-b { position:fixed; left:12px; right:12px; max-width:420px; margin:0 auto; background:#0d2233; border:1px solid #29b6f6; border-radius:12px; padding:10px 12px; color:#e1f5fe; box-shadow:0 8px 24px rgba(0,0,0,.6); }
#tour .tour-n { color:#7ab8f5; font-size:11px; } #tour b { font-size:16px; } #tour p { margin:4px 0 8px; font-size:13px; line-height:1.45; color:#cfe6f5; }
#tour .tour-btns { display:flex; justify-content:flex-end; gap:8px; } #tour button { background:#1c2630; color:#fff; border:1px solid #3a4653; border-radius:8px; padding:8px 14px; font:700 13px sans-serif; }
#tour button.pri { background:#29b6f6; color:#001018; border-color:#29b6f6; }`;
  document.head.appendChild(st);
})();

// ── 단추가 넘치는 줄은 두 칸 격자로(포인트·트랙 위 줄 · PLAN 아래 줄) ──
function _btnRowsTwo(root) {
  if (!root) return;
  ['folderImportFile', 'routePrefetch', 'trackFileToPlan', 'qrReceiveOpen'].forEach(a => root.querySelectorAll(`[data-act="${a}"]`).forEach(b => {
    const row = b.closest('.ui-btns'); if (row && row.children.length >= 3) row.classList.add('two');
  }));
}
appOn('cdu:screen', (mode, container) => { if (mode === 'TRACKPOINT') _btnRowsTwo(container); });
appOn('fp:screen', (mode, area) => { if (mode === 'LIST' || mode === 'LIB') _btnRowsTwo(area); });

appRegister({ perfOpen, perfGo, perfStop, perfCopy, txtPresetSet, txtBoldToggle, tourStart, tourNext, tourEnd });
