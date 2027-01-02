// ══════════════════════════════════════════════════════════════════
//  35-manage — 관리 · 이용: 판마다 바뀐 점 · 정식 주소 안내 · 기기 옮기기 ·
//              비행 전 앱 점검(오프라인 준비 · 자료 신선도 · AIRAC) · 저장 공간
// ══════════════════════════════════════════════════════════════════

// ── 판마다 바뀐 점 ─────────────────────────────────────────────────
// 맨 위가 지금 판이다. sw.js 의 CACHE 번호를 올리면 여기에도 한 줄을 더한다(tests/check-swver.mjs 가 본다).
// 켤 때 창을 띄우지 않는다(예전 '바뀐 내용' 창은 시끄러워 없앴다) — 새 판을 처음 연 때만 위에 띠 한 줄, 설정 → 앱에 목록.
// 글은 쓰는 사람 눈으로: 무엇이 달라졌나 · 어디서 보나. 판 번호(v575)는 진단 기록의 '버전(캐시)'와 같다.
const APP_CHANGES = [
  { v: 579, d: '2027-01-02', t: [
    'VWorld 정밀 주소 검색을 앱 중계 서버를 거쳐 부릅니다 — 아이패드 Safari 에서 \'접속 거절\'로 막히던 문제를 고쳤습니다'] },
  { v: 578, d: '2027-01-02', t: [
    'VWorld 정밀 검색이 안 될 때 까닭(응답 없음 · HTTP 오류 번호 · 접속 거절)을 함께 알립니다'] },
  { v: 577, d: '2027-01-02', t: [
    'Cloudflare 주소(map.skycompass.workers.dev)용 VWorld 인증키를 넣었습니다 — 지번 · 도로명 정밀 검색과 VWorld 지도가 이 주소에서도 됩니다'] },
  { v: 576, d: '2027-01-02', t: [
    '3D 지도 라이브러리를 새 판(maplibre 6.23.1)으로 올렸습니다 — 보안 공지 해결 · 산악 지형 위 시점이 더 정확해졌습니다',
    '3D 지도는 WebGL2 가 있는 기기에서만 켜집니다(없으면 알리고 2D 지도를 그대로 씁니다)',
    '차트를 그리는 도중에 닫아도 오류가 남지 않습니다'] },
  { v: 575, d: '2027-01-02', t: [
    '비행 중에는 앱 새 판이 자리를 잡지 않습니다 — 착륙한 뒤(1분쯤) 들어오고 그때 알립니다',
    '설정 → 앱에 비행 전 앱 점검 · 저장 공간 · 기기 · 주소 옮기기 · 바뀐 점이 생겼습니다',
    '비행 전 앱 점검 — 오프라인 준비(앱 · 경로 지도 · 차트) · 자료 신선도 · AIRAC · GPS · 배터리 · 저장 공간 · 백업을 한 화면에서',
    '저장 공간 — 공항별 차트 용량을 보고, 안 쓰는 공항은 지우고 다음 차트 갱신에서도 빼 둘 수 있습니다',
    '위치 공유 — 방을 만들거나 들어갈 때 운용 보안 안내(외부 중계에 12시간 남음)를 한 번 보여 줍니다',
    '자료 신선도 기준을 수집 간격에 맞췄습니다(ATIS · METAR · TAF · 해상 2시간 · NOTAM 6시간) · AIRAC 이 끝나기 3일 전에 알립니다',
    '관리자 모드 — 📡 수집 상태(서버 자료 나이 · 수집 작업 결과 · 저장소 크기) · 🐞 오류 모음(같은 오류끼리 · 14일)',
    '차트를 받은 뒤 브라우저에 \'지워지지 않게 보호\'를 청합니다 · PDF 보기 보안 설정을 더했습니다',
  ] },
  { v: 574, d: '2027-01-01', t: ['100MB 넘는 장애물 차트(RKPK 2-7 · RKPU 2-3)도 차트 갱신으로 받습니다(조각으로 받아 잇기)'] },
  { v: 573, d: '2026-12-31', t: ['차트 갱신이 비행장 글(AD 2 TEXT)도 받습니다 — 차트 목록 맨 위 · 공항 정보(AIP)를 새 글에서 읽음'] },
  { v: 572, d: '2026-12-31', t: ['디자인 10가지 — 글자 크기 · 대비 · 모서리 · 빈 화면 안내 · 나눠 보기 끌어 나누기 · 지도 이름표'] },
];
const CHG_KEY = 'chgSeen';      // 마지막으로 본 판 번호(숫자) — 동기화하지 않는다(00-storage STORE_NO_SYNC)
function changesSeen() { const v = appStore.get(CHG_KEY, 0); return Number.isFinite(+v) ? +v : 0; }
function changesHtml(list) {
  return (list || APP_CHANGES).map(c => `<div class="br-sec"><div class="br-h">v${c.v} · ${escHtml(c.d)}</div>` +
    c.t.map(x => `<div class="br-li">${escHtml(x)}</div>`).join('') + `</div>`).join('');
}
function changesOpen() {
  appStore.set(CHG_KEY, APP_CHANGES[0].v);
  document.querySelectorAll('.app-bar[data-bar="chg"]').forEach(b => b.remove());
  uiSheetOpen('changes', '🆕 바뀐 점', changesHtml() + `<div class="br-li dim">지금 판은 설정 → 앱 → 진단 기록의 '버전(캐시)'에서도 봅니다.</div>`);
}
// 위에 띠 한 줄 — 버튼 하나(보기)와 닫기. 18초 뒤 저절로 접는다. 비행 중에는 띄우지 않는다.
function _mgBar(kind, html, btns, ms) {
  document.querySelectorAll(`.app-bar[data-bar="${kind}"]`).forEach(b => b.remove());
  const bar = document.createElement('div');
  bar.className = 'app-bar'; bar.dataset.bar = kind; bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>${html}</span>` + btns.map(([a, l]) => `<button ${act(a)}>${l}</button>`).join('') +
    `<button class="x" ${act('mgBarClose', kind)} aria-label="닫기">${icon('x', 's')}</button>`;
  document.body.appendChild(bar);
  if (ms) setTimeout(() => bar.remove(), ms);
  return bar;
}
function mgBarClose(kind) {
  document.querySelectorAll(`.app-bar[data-bar="${kind}"]`).forEach(b => b.remove());
  if (kind === 'chg') appStore.set(CHG_KEY, APP_CHANGES[0].v);
  if (kind === 'addr') appStore.set('addrNoticeAt', Date.now());
}
// 새 판을 처음 열었을 때만(처음 설치는 조용히 적기만)
function changesNotice() {
  const top = APP_CHANGES[0], seen = changesSeen();
  if (!seen) { appStore.set(CHG_KEY, top.v); return false; }
  if (seen >= top.v || _o2Flying()) return false;
  const n = APP_CHANGES.filter(c => c.v > seen).reduce((a, c) => a + c.t.length, 0);
  _mgBar('chg', `🆕 새 판 v${top.v} — 바뀐 점 ${n}가지`, [['changesOpen', '보기']], 18000);
  appStore.set(CHG_KEY, top.v);
  return true;
}

// ── 정식 주소 안내 ─────────────────────────────────────────────────
// 앱은 두 주소에서 열린다 — 정식 주소 Cloudflare(map.skycompass.workers.dev)와 GitHub Pages(…github.io/Map/).
// 주소가 다르면 브라우저가 저장 공간을 따로 준다(포인트 · 트랙 · 계획 · 설정이 주소마다 따로).
// Pages 는 저장소가 공개일 때만 열리므로, Pages 에서 열면 2주에 한 번 정식 주소와 옮기는 법을 알린다.
const APP_HOME = 'https://map.skycompass.workers.dev/';
function mgOnPages() { return /\.github\.io$/i.test(location.hostname || ''); }
function addrNotice() {
  if (!mgOnPages() || _o2Flying()) return false;
  const at = +appStore.get('addrNoticeAt', 0) || 0;
  if (Date.now() - at < 14 * 864e5) return false;
  _mgBar('addr', `정식 주소는 <b>map.skycompass.workers.dev</b> 입니다 — 이 주소(GitHub Pages)는 닫힐 수 있습니다`, [['moveGuideOpen', '옮기는 법']]);
  return true;
}

// ── 기기 옮기기 · 다른 주소로 옮기기 ───────────────────────────────
// 주소마다 · 기기마다 저장 공간이 따로다. 옮기는 길은 둘 — 백업 파일(한 번에 모두) · 기기 동기화(중계로 설정 · 자료).
// 차트 · 받아 둔 지도는 백업에 넣지 않는다(크다 — 새 곳에서 다시 받는다).
function moveGuideOpen() {
  const at = +appStore.get('keepBackupAt', 0) || 0, days = at ? Math.floor((Date.now() - at) / 864e5) : -1;
  const here = mgOnPages() ? 'GitHub Pages 주소' : (location.hostname || '이 주소');
  uiSheetOpen('move', '📦 기기 · 주소 옮기기', `
    <div class="br-sec"><div class="br-h">무엇이 어디에 있나</div>
      <div class="br-li">포인트 · 트랙 · 비행계획 보관함 · 비행 기록 · 설정은 <b>이 기기의 이 주소(${escHtml(here)})</b>에만 있습니다.
        폰을 바꾸거나 다른 주소에서 열면 빈 앱으로 보입니다.</div>
      <div class="br-li">마지막 백업 파일: <b>${days < 0 ? '없음' : days < 1 ? '오늘' : days + '일 전'}</b></div></div>
    <div class="br-sec"><div class="br-h">① 백업 파일로(한 번에 모두)</div>
      <div class="br-li">1. 지금 기기에서 <b>백업 파일 저장</b> → 파일을 새 기기로 보냅니다(메신저 · 메일 · 드라이브).</div>
      <div class="br-li">2. 새 기기(또는 정식 주소 <b>map.skycompass.workers.dev</b>)에서 앱을 열고 <b>백업 파일에서 되살리기</b>.</div>
      <div class="ui-btns"><div class="ui-btn sm primary" ${act('backupExport')}>💾 백업 파일 저장</div><div class="ui-btn sm" ${act('backupImport')}>♻ 백업 파일에서 되살리기</div></div></div>
    <div class="br-sec"><div class="br-h">② 기기 동기화로(두 기기가 함께 켜져 있을 때)</div>
      <div class="br-li">설정 → 기기 동기화에서 한 기기가 번호를 만들고 다른 기기가 그 번호로 받습니다(암호화 · 앱 전용 중계).</div>
      <div class="ui-btns"><div class="ui-btn sm" ${act('syncRequestOpen')}>🔁 기기 동기화 열기</div></div></div>
    <div class="br-sec"><div class="br-h">③ 새 곳에서 다시 받을 것</div>
      <div class="br-li">차트(CHART → 🔄 차트 갱신) · 받아 둔 지도(설정 → 받아 둔 지도) · 관리자 모드는 백업에 넣지 않습니다.</div>
      <div class="br-li">새 곳에서 <b>✈ 비행 전 앱 점검</b>으로 빠진 것이 없는지 보십시오.</div></div>` +
    (mgOnPages() ? `<div class="ui-btns"><a class="ui-btn block primary" href="${APP_HOME}" target="_blank" rel="noopener">정식 주소 열기</a></div>` : ''));
}

// ── 비행 전 앱 점검 ────────────────────────────────────────────────
// 이륙 전에 한 번 — 앱이 바다 위(오프라인)에서도 제대로 돌 준비가 됐나. 줄마다 ✓ · ⚠ 와 고치러 가는 단추.
// 기능이 되는지(권한 · 센서)는 기기 점검(28-check), 오류는 진단 기록(12-assist)이 본다 — 여기는 '오늘 비행 준비'.
const PF_STALE_CHART_D = 3;                 // AIRAC 이 바뀌기 며칠 전부터 알리나
async function _pfAppCache() {
  try {
    if (!window.caches) return { ok: false, why: '이 브라우저는 오프라인 저장(캐시)을 쓸 수 없습니다' };
    const keys = await caches.keys();
    const app = keys.filter(k => k.startsWith(APP_CACHE_PREFIX)).sort().pop();
    if (!app) return { ok: false, why: '앱 파일을 아직 받아 두지 않았습니다 — 인터넷이 될 때 한 번 다시 여십시오' };
    const c = await caches.open(app);
    const need = ['./index.html', './js/app.bundle.js'];
    const miss = [];
    for (const u of need) if (!(await c.match(u, { ignoreSearch: true }))) miss.push(u.slice(2));
    const stat = keys.some(k => k.startsWith('navaid-static-'));
    if (miss.length || !stat) return { ok: false, why: `앱 파일 한 벌이 온전하지 않습니다(${miss.concat(stat ? [] : ['라이브러리']).join(' · ')}) — 인터넷이 될 때 다시 여십시오` };
    return { ok: true, ver: app.slice(APP_CACHE_PREFIX.length) };
  } catch (e) { return { ok: false, why: '확인하지 못했습니다' }; }
}
// 계획 경로의 비행장 — 차트를 받아 두었나
function _pfPlanAirports() {
  const out = [];
  try {
    (S.wps || []).forEach(w => {
      const id = String((w && (w.id || w.name)) || '').toUpperCase();
      if (/^RK[A-Z]{2}$/.test(id) && !out.includes(id)) out.push(id);
    });
  } catch (e) { _swallow(e); }
  return out;
}
async function preflightCollect() {
  const rows = [];   // { g: 묶음, ok: true|false|null(알림만), t: 제목, d: 설명, a: [act 인자…], l: 단추 글 }
  const add = (g, ok, t, d, a, l) => rows.push({ g, ok, t, d: d || '', a: a || null, l: l || '' });
  // 오프라인 준비
  const ac = await _pfAppCache();
  add('오프라인 준비', ac.ok, '앱 파일', ac.ok ? `받아 둠(${ac.ver}) — 인터넷 없이 켜집니다` : ac.why);
  try {
    const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
    const wait = window._swReg && window._swReg.waiting;
    if (wait) add('오프라인 준비', null, '새 판 기다림', '새 판을 받아 두었습니다 — 비행이 끝나면 들어옵니다(지금 화면은 그대로 씁니다)');
    else if (!sw) add('오프라인 준비', false, '오프라인 장치(서비스 워커)', '아직 동작하지 않습니다 — 한 번 다시 여십시오');
  } catch (e) { _swallow(e); }
  if ((S.wps || []).length) {
    let m = null;
    try { m = await routeMissingTiles(); } catch (e) { m = null; }
    if (m && m.tooMany) add('오프라인 준비', null, '경로 지도', `경로가 길어 타일(${m.total.toLocaleString()}장)을 셀 수 없습니다`);
    else if (m) add('오프라인 준비', m.miss === 0, `경로 지도(${m.sat ? '위성' : '일반'})`, m.miss === 0 ? `경로 타일 ${m.total.toLocaleString()}장을 모두 받아 둠` : `경로 타일 ${m.miss.toLocaleString()}/${m.total.toLocaleString()}장이 없습니다`, m.miss ? ['routePrefetch'] : null, '경로 지도 받기');
  } else add('오프라인 준비', null, '경로 지도', '비행계획이 없습니다 — 경로를 넣으면 지도 · 차트를 함께 봅니다');
  try { localPdfKeys = new Set(await idbGetAllKeys()); } catch (e) { _swallow(e); }   // (refreshLocalPdfKeys 는 화면을 다시 그린다)
  const apts = _pfPlanAirports();
  if (apts.length) {
    const none = apts.filter(ic => ![...localPdfKeys].some(k => k.startsWith(ic + '|')));
    add('오프라인 준비', !none.length, '경로 비행장 차트', none.length ? `차트가 없는 비행장: ${none.join(' · ')}` : `${apts.join(' · ')} — 차트를 받아 둠`, none.length ? ['switchMode', 'CHART'] : null, '차트 화면');
  }
  // 차트 · AIRAC
  let A = null;
  try { A = getAiracInfo_charts(); } catch (e) { A = null; }
  const cst = _chartRelayLoad(CHART_RELAY_STATE_KEY) || {};
  const cver = cst.published ? _chartRelayAiracId(cst.published) : null;
  if (A) {
    const soon = A.daysLeft <= PF_STALE_CHART_D;
    add('차트 · AIRAC', !soon, `AIRAC ${A.id}`, `${A.start} ~ ${A.end} · ${A.daysLeft}일 남음${soon ? ' — 발효일에 새 차트를 받으십시오' : ''}`);
  }
  if (cst.at) {
    const old = A && cver && cver !== A.id;
    const pend = +cst.pending || 0;
    add('차트 · AIRAC', !(old || pend), '기기 차트',
      `${cver ? `AIRAC ${cver} 판` : '판 모름'}${pend ? ` · 새로 받을 것 ${pend}개(약 ${_chartRelayMb(+cst.bytes || 0)} MB)` : ' · 최신'}${old ? ' — 지금 주기와 다릅니다' : ''} · ${_dcAgo(Date.now() - cst.at)} 전 확인`,
      (old || pend) ? ['switchMode', 'CHART'] : null, '차트 갱신하러');
  } else add('차트 · AIRAC', null, '기기 차트', '서버 차트와 아직 견주지 않았습니다 — CHART 화면을 열면 확인합니다', ['switchMode', 'CHART'], '차트 화면');
  // 자료 신선도
  let dc = [];
  try { dc = dataCollect(); } catch (e) { dc = []; }
  const stale = dc.filter(r => r.warn), got = dc.filter(r => r.age != null);
  add('자료 신선도', !stale.length, '기상 · ATIS · NOTAM · AIP', stale.length ? stale.map(r => `${r.name}(${r.when})`).join(' · ') :
    got.length ? `받은 ${got.length}가지 모두 기준 안 — ${got.map(r => r.name.replace(/ 중계$/, '')).join(' · ')}` : '이 기기에서 아직 받은 자료가 없습니다(쓰는 기능을 켜면 받습니다)',
    ['switchMode', 'DATAV'], '자료 유효기간');
  // GPS · 배터리
  try {
    const on = typeof gpsMode !== 'undefined' && gpsMode, ageS = on && typeof lastGpsMs !== 'undefined' && lastGpsMs ? Math.round((Date.now() - lastGpsMs) / 1000) : null;
    const acc = typeof _gpsLastAcc !== 'undefined' && _gpsLastAcc != null ? Math.round(_gpsLastAcc) : null;
    add('GPS · 배터리', on && ageS != null && ageS < 10, 'GPS', on ? (ageS == null ? '켜짐 · 아직 위치 없음' : `켜짐 · ${ageS}초 전 위치${acc != null ? ` · 정확도 ${acc} m` : ''}`) : '꺼짐 — 이륙 전에 켜십시오');
  } catch (e) { _swallow(e); }
  if (typeof BAT !== 'undefined' && BAT.level != null) {
    const p = Math.round(BAT.level * 100);
    add('GPS · 배터리', p >= 50 || BAT.charging, '배터리', `${p}%${BAT.charging ? ' · 충전 중' : ''}${p < 50 && !BAT.charging ? ' — 보조 전원을 챙기십시오' : ''}`);
  }
  // 저장 공간 · 백업
  try {
    const e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    const per = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null;
    if (e && e.quota) {
      const free = Math.max(0, e.quota - (e.usage || 0));
      add('저장 공간 · 백업', free > 500 * 1048576, '남은 공간', `${_ofMB(free)} 남음(앱 ${_ofMB(e.usage || 0)} 사용)`, ['switchMode', 'STORE'], '저장 공간');
    }
    if (per != null) add('저장 공간 · 백업', per, '지워지지 않게 보호', per ? '켜짐 — 공간이 모자라도 브라우저가 지우지 않습니다' : '꺼짐 — 공간이 모자라면 브라우저가 차트 · 지도를 지울 수 있습니다', per ? null : ['storagePersistAsk'], '지키기');
  } catch (e) { _swallow(e); }
  const at = +appStore.get('keepBackupAt', 0) || 0, days = at ? Math.floor((Date.now() - at) / 864e5) : -1;
  add('저장 공간 · 백업', days >= 0 && days < TP_BACKUP_OLD_D, '백업 파일', days < 0 ? '아직 없습니다' : `${days < 1 ? '오늘' : days + '일 전'} 저장`, days >= 0 && days < TP_BACKUP_OLD_D ? null : ['backupExport'], '백업 파일 저장');
  return rows;
}
function preflightHtml(rows) {
  const bad = rows.filter(r => r.ok === false);
  const head = bad.length ? `<div class="pf-sum warn">⚠ 확인할 것 ${bad.length}가지</div>` : `<div class="pf-sum ok">✓ 준비됐습니다 — 확인할 것이 없습니다</div>`;
  const groups = [...new Set(rows.map(r => r.g))];
  return head + groups.map(g => `<div class="br-sec"><div class="br-h">${escHtml(g)}</div>` + rows.filter(r => r.g === g).map(r =>
    `<div class="br-li pf-row${r.ok === false ? ' warn' : ''}"><span class="pf-ic">${r.ok === true ? '✓' : r.ok === false ? '⚠' : '·'}</span>` +
    `<span class="pf-tx"><b>${escHtml(r.t)}</b> — ${escHtml(r.d)}</span>` +
    (r.a ? `<span class="ui-btn sm" ${act(...r.a)}>${escHtml(r.l)}</span>` : '') + `</div>`).join('') + `</div>`).join('') +
    `<div class="br-li dim">이 점검은 앱 준비만 봅니다. 기체 · 연료 · 기상 · NOTAM 판단은 공식 자료로 하십시오.</div>`;
}
function renderPreflightScreen(container, footer, title) {
  title.innerText = '비행 전 앱 점검';
  container.innerHTML = `<div id="pf-body" class="of-dim">살펴보는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')", `<div class="nav-btn" ${act('switchMode', 'PREFLT')}><span>↻</span>다시</div>`);
  preflightCollect().then(rows => {
    const el = document.getElementById('pf-body');
    if (!el) return;
    el.className = '';
    el.innerHTML = preflightHtml(rows);
    appStore.set('preflightAt', Date.now());
  }).catch(e => { const el = document.getElementById('pf-body'); if (el) el.innerHTML = uiErrorHtml('점검하지 못했습니다: ' + (e && e.message || e)); });
}
CDU_SCREENS.PREFLT = renderPreflightScreen;

// ── 저장 공간 ─────────────────────────────────────────────────────
// 무엇이 얼마나 쓰나 — 차트(공항별) · 지도 타일 · 비행 기록 · 설정. 차트는 공항별로 지우고, 다음 차트 갱신에서도 뺄 수 있다
// (chartSkipApt — 11c-charts-relay chartRelayDiff 가 본다. '다시 받기'로 되돌린다).
const CHART_SKIP_KEY = 'chartSkipApt';
function chartSkipList() { const a = appStore.get(CHART_SKIP_KEY, []); return Array.isArray(a) ? a : []; }
// IndexedDB 의 차트 PDF 크기 — 값(Blob)을 열지 않고 size 만 읽는다
async function storeChartSizes() {
  const db = await openIDB();
  return new Promise((res, rej) => {
    const out = {}, tx = db.transaction('pdfs', 'readonly'), q = tx.objectStore('pdfs').openCursor();
    q.onsuccess = () => {
      const c = q.result;
      if (!c) { res(out); return; }
      const ic = String(c.key).split('|')[0], v = c.value, n = v && (v.size || v.byteLength) || 0;
      const o = out[ic] || (out[ic] = { n: 0, bytes: 0 });
      o.n++; o.bytes += n;
      c.continue();
    };
    q.onerror = () => rej(q.error);
  });
}
async function storeCollect() {
  let est = null, per = null, charts = {}, maps = null, flights = 0;
  try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) { _swallow(e); }
  try { per = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (e) { _swallow(e); }
  try { charts = await storeChartSizes(); } catch (e) { _swallow(e); }
  try { maps = await mapCacheStats(); } catch (e) { _swallow(e); }
  try { flights = (await flogAll()).length; } catch (e) { _swallow(e); }
  let ls = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch (e) { _swallow(e); }
  return { est, per, charts, maps, flights, ls, skip: chartSkipList() };
}
function storeHtml(d) {
  const apts = Object.entries(d.charts).sort((a, b) => b[1].bytes - a[1].bytes);
  const cTot = apts.reduce((s, [, o]) => s + o.bytes, 0);
  const mTot = d.maps ? d.maps.caches.reduce((s, c) => s + c.bytes, 0) : 0;
  const name = ic => { try { const a = chartAirportList.find(x => x.icao === ic); return a ? (a.name || a.nameEn || '') : (ic === 'ENRT' ? '항로 차트' : ''); } catch (e) { return ''; } };
  return `<div class="of-sum"><div><b>${d.est && d.est.usage != null ? _ofMB(d.est.usage) : '—'}</b><span>앱 전체 사용</span></div>` +
      `<div><b>${d.est && d.est.quota ? _ofMB(Math.max(0, d.est.quota - (d.est.usage || 0))) : '—'}</b><span>남은 공간</span></div>` +
      `<div><b>${_ofMB(cTot)}</b><span>차트</span></div></div>` +
    `<div class="of-persist ${d.per ? 'ok' : ''}">${d.per ? '저장 공간 지킴 켜짐 — 브라우저가 지우지 않습니다' : `브라우저가 공간이 모자라면 지울 수 있습니다 <span class="ui-btn sm" ${act('storagePersistAsk')}>지키기</span>`}</div>` +
    `<div class="of-h">차트 — 공항 ${apts.length}곳 · ${_ofMB(cTot)}</div>` +
    (apts.length ? apts.map(([ic, o]) => `<div class="of-row"><span class="of-n"><b>${escHtml(ic)}${name(ic) ? ' · ' + escHtml(name(ic)) : ''}</b><small>${o.n}장 · ${_ofMB(o.bytes)}</small></span>` +
      `<span class="ui-btn sm danger" ${act('storeChartDrop', ic)}>지우기</span></div>`).join('') : uiEmptyHtml('받아 둔 차트가 없습니다')) +
    (d.skip.length ? `<div class="of-h">차트 갱신에서 빼 둔 공항 ${d.skip.length}곳</div>` + d.skip.map(ic =>
      `<div class="of-row"><span class="of-n"><b>${escHtml(ic)}</b><small>차트 갱신이 받지 않습니다</small></span><span class="ui-btn sm" ${act('storeChartUnskip', ic)}>다시 받기</span></div>`).join('') : '') +
    `<div class="of-h">그 밖</div>` +
    `<div class="of-row"><span class="of-n"><b>지도 타일</b><small>어림 ${_ofMB(mTot)}</small></span><span class="ui-btn sm" ${act('switchMode', 'MAPS')}>받아 둔 지도</span></div>` +
    `<div class="of-row"><span class="of-n"><b>비행 기록</b><small>${d.flights}개</small></span><span class="ui-btn sm" ${act('switchMode', 'FLIGHTLOG')}>비행 기록</span></div>` +
    `<div class="of-row"><span class="of-n"><b>설정 · 포인트 · 트랙</b><small>${_ofMB(d.ls)}(브라우저 한도 약 5 MB)</small></span><span class="ui-btn sm" ${act('moveGuideOpen')}>백업 · 옮기기</span></div>`;
}
function renderStoreScreen(container, footer, title) {
  title.innerText = '저장 공간';
  container.innerHTML = `<div id="st-body" class="of-dim">살펴보는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')");
  storeCollect().then(d => { const el = document.getElementById('st-body'); if (el) { el.className = ''; el.innerHTML = storeHtml(d); } })
    .catch(e => { const el = document.getElementById('st-body'); if (el) el.innerHTML = uiErrorHtml('살펴보지 못했습니다: ' + (e && e.message || e)); });
}
CDU_SCREENS.STORE = renderStoreScreen;
async function storeChartDrop(icao) {
  icao = String(icao || '').toUpperCase();
  let keys = [];
  try { keys = (await idbGetAllKeys()).filter(k => String(k).startsWith(icao + '|')); } catch (e) { _swallow(e); }
  if (!keys.length) { uiToast('지울 차트가 없습니다'); return false; }
  if (!(await uiConfirm(`${icao} 차트 ${keys.length}장을 기기에서 지울까요?\n\n비행 중에 이 공항 차트를 볼 수 없게 됩니다.`, { okText: '지우기', danger: true }))) return false;
  const skip = await uiConfirm(`${icao} 을(를) 다음 차트 갱신에서도 뺄까요?\n\n빼 두면 갱신이 이 공항 차트를 받지 않습니다(저장 공간 화면에서 '다시 받기'로 되돌림).`,
    { okText: '갱신에서도 빼기', cancelText: '다음 갱신에 다시 받기' });
  await _chartRelayDelete(keys);
  const ver = _chartRelayLoad(CHART_RELAY_VER_KEY);
  keys.forEach(k => { delete ver[k]; });
  _chartRelaySave(CHART_RELAY_VER_KEY, ver);
  if (skip) appStore.set(CHART_SKIP_KEY, [...new Set(chartSkipList().concat(icao))]);
  try { await refreshLocalPdfKeys(); } catch (e) { _swallow(e); }
  _chartRelaySave(CHART_RELAY_STATE_KEY, {});                  // 차트 단추의 '새로 받을 것'을 다시 세게
  uiToast(`${icao} 차트 ${keys.length}장을 지웠습니다${skip ? ' — 차트 갱신에서도 뺐습니다' : ''}`);
  if (window.currentMode === 'STORE') switchMode('STORE');
  return true;
}
function storeChartUnskip(icao) {
  appStore.set(CHART_SKIP_KEY, chartSkipList().filter(x => x !== icao));
  _chartRelaySave(CHART_RELAY_STATE_KEY, {});
  uiToast(`${icao} — 다음 차트 갱신에서 다시 받습니다`);
  if (window.currentMode === 'STORE') switchMode('STORE');
}

// ── 새 AIRAC 발효 며칠 전 알림 ───────────────────────────────────
// 주기가 바뀐 날의 알림(13-ops airacNotice)과 따로 — 발효 PF_STALE_CHART_D 일 전에 한 번 '발효일에 차트 갱신'을 알린다.
function airacSoonNotice() {
  try {
    const A = getAiracInfo_charts();
    if (A.daysLeft > PF_STALE_CHART_D || appStore.str('airacSoonSeen') === A.id) return false;
    appStore.setStr('airacSoonSeen', A.id);
    if (_o2Flying()) return false;
    uiToast(`📅 AIRAC ${A.id} 가 ${A.daysLeft}일 뒤 끝납니다 — 발효일에 CHART → 🔄 차트 갱신으로 새 차트를 받으십시오`, 'info', 8000);
    return true;
  } catch (e) { _swallow(e); return false; }
}

// ── 설정 줄 · 켤 때 ───────────────────────────────────────────────
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) =>
  ACT(act('switchMode', 'PREFLT'), '비행 전 앱 점검', '오프라인 준비 · 자료 신선도 · AIRAC · GPS · 배터리 · 저장 공간 · 백업') +
  ACT(act('switchMode', 'STORE'), '저장 공간', '공항별 차트 · 지도 · 비행 기록 용량 · 안 쓰는 공항 지우기') +
  ACT(act('moveGuideOpen'), '기기 · 주소 옮기기', '백업 파일 · 기기 동기화로 새 기기(정식 주소)로 옮기기') +
  ACT(act('changesOpen'), `바뀐 점${changesSeen() < APP_CHANGES[0].v ? ' <span class="st-warn">새</span>' : ''}`, `지금 판 v${APP_CHANGES[0].v} · 판마다 무엇이 달라졌나`) });
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'BRIEF' || container.querySelector('[data-pf-link]')) return;
  container.insertAdjacentHTML('afterbegin', `<div class="ui-btns" data-pf-link style="margin-bottom:6px;"><div class="ui-btn block sm" ${act('switchMode', 'PREFLT')}>✈ 비행 전 앱 점검 — 오프라인 준비 · 자료 신선도</div></div>`);
});
window.addEventListener('load', () => {
  if (navigator.webdriver) return;                 // 검사는 직접 부른다
  setTimeout(() => { if (!changesNotice()) addrNotice(); airacSoonNotice(); }, 6000);
});
appRegister({ changesOpen, mgBarClose, moveGuideOpen, storeChartDrop, storeChartUnskip });
