// ─────────────────────────────────────────────────────────────
// 09-session.js — 세션 저장 · 복원 · 종료 확인 · 야간 모드 · METAR/ATIS · 서비스 워커 등록
// (CDU 화면 · 액션 위임은 바로 다음의 09-cdu.js)
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════
//  세션 상태 지속/복원 — 화면 꺼짐·앱 전환으로 탭이 자동 리로드돼도
//  마지막 상태를 그대로 복원한다. (모바일 브라우저는 백그라운드에서 JS를
//  계속 돌릴 수 없으므로, "리로드 후 즉시 복원"으로 연속성을 확보)
//  ⟳ 새로고침 버튼(hardReload)만 세션을 지워 초기 상태로 시작한다.
// ═══════════════════════════════════════════════════════════════
const SESSION_KEY = 'flightSession';
const SESSION_TTL = 6 * 3600 * 1000;   // 6시간 이내 스냅샷만 복원

// 4초마다 부르지만 내용이 그대로면 적지 않는다(저장소 쓰기는 화면을 멈추게 하는 동기 작업이다).
// 그대로여도 SESSION_REFRESH_MS 마다는 다시 적어 되살림 시한(6시간)을 이어 간다.
// force — 화면을 떠날 때(숨김 · pagehide · 종료)는 바뀌지 않았어도 적는다.
const SESSION_REFRESH_MS = 10 * 60e3;
let _sessLast = '', _sessAt = 0;
let _sessOff = false;   // ⟳ 새로 시작 — 떠나는 길(pagehide)에 세션을 다시 적지 않게
// 지나온 자리(TRAIL_MAX 600점 · 05-gps-map)는 늘어날 때만 글로 바꾼다 — 종전에는 4초마다 600점을 다시 글로 바꿔 견줬다
let _sessTrSig = '', _sessTrJs = '[]';
function _sessTrailJson() {
  const tr = S.trail || [], n = tr.length, a = tr[Math.max(0, n - TRAIL_MAX)], z = tr[n - 1];
  const sig = n ? `${n}|${a[0]},${a[1]}|${z[0]},${z[1]}` : '0';
  if (sig !== _sessTrSig) {
    _sessTrSig = sig;
    _sessTrJs = JSON.stringify(tr.slice(-TRAIL_MAX).map(t => [+(+t[0]).toFixed(5), +(+t[1]).toFixed(5)]));
  }
  return _sessTrJs;
}
function saveSession(force) {
  if (_sessOff) return;
  try {
    const head = JSON.stringify({
      s: { lat:S.lat, lon:S.lon, hdg:S.hdg, spd:S.spd, alt:S.alt, pit:S.pit, bnk:S.bnk,
           crs:S.crs, vs:S.vs, wps:S.wps, awp:S.awp, fwp:S.fwp },
      gps: gpsMode,
      nav: { obsOn, navSrc, navRadios, vorObsCrs, dto: !!S.dtoLive, rnp },   // D→ 중인지 · RNP 도 — 다시 열면 그대로
      view: { mapHdgUp, followMode, screen: _soloCurrent },
    });
    // 지도 위 지나온 자리(초록 선) — 다른 화면에 갔다 와서 앱이 새로 열려도 남게
    const js = head.slice(0, -1) + ',"trail":' + _sessTrailJson() + '}', now = Date.now();
    if (force !== true && js === _sessLast && now - _sessAt < SESSION_REFRESH_MS) return;
    appStore.setStr(SESSION_KEY, `{"v":1,"ts":${now},` + js.slice(1));
    _sessLast = js; _sessAt = now;
  } catch(e) { _swallow(e); }
}

function restoreSession() {
  let snap = null;
  try { snap = appStore.get(SESSION_KEY, null); } catch(e) { _swallow(e); }
  if (!snap || snap.v !== 1 || (Date.now() - snap.ts) > SESSION_TTL) return false;
  try {
    const s = snap.s || {};
    Object.assign(S, {
      lat:s.lat, lon:s.lon, hdg:s.hdg, spd:s.spd, alt:s.alt, pit:s.pit, bnk:s.bnk,
      crs:s.crs, vs:s.vs, running:false, lastT:null,
      wps:Array.isArray(s.wps)?s.wps:[], awp:s.awp??-1, fwp:s.fwp??-1,
    });
    if (Array.isArray(snap.trail)) {
      S.trail = snap.trail.filter(t => Array.isArray(t) && isFinite(t[0]) && isFinite(t[1]));
      try { updateTrail(); } catch(e) { _swallow(e); }
    }
    const n = snap.nav || {};
    obsOn=!!n.obsOn; navSrc=n.navSrc||'FMS'; vorObsCrs=n.vorObsCrs??360;
    S.dtoLive = !!n.dto && S.awp >= 0;
    if (n.rnp != null) { try { setRnp(n.rnp); } catch(e) { _swallow(e); } }
    if (n.navRadios) { try { ['NAV1','NAV2'].forEach(k => { if (n.navRadios[k]) navRadios[k] = Object.assign({}, navRadios[k], n.navRadios[k]); }); } catch(e) { _swallow(e); } }
    const v = snap.view || {};
    mapHdgUp=!!v.mapHdgUp; followMode=!!v.followMode;
    if (v.screen) setSolo(v.screen);
    // 재적용
    try { updateCrsButtons(); } catch(e) { _swallow(e); }
    try { setNavSrc(navSrc); } catch(e) { _swallow(e); }
    try { applyPanels(); } catch(e) { _swallow(e); }
    try { updateWpMarkers(); fpRender(); updateNav(); } catch(e) { _swallow(e); }
    try { updateAcOnMap(); leafMap.setView([S.lat, S.lon]); } catch(e) { _swallow(e); }
    if (snap.gps) { try { startGPS(); } catch(e) { _swallow(e); } }   // GPS 켜져 있었으면 재개
    return true;
  } catch(e) { return false; }
}

// ── 야간 모드 ──
let nightMode = false;
try { nightMode = appStore.flag('nightMode', false); } catch(e) { _swallow(e); }
function applyNightMode() { document.body.classList.toggle('night-mode', nightMode); }
function toggleNightMode() {
  nightMode = !nightMode;
  appStore.setFlag('nightMode', nightMode);
  applyNightMode();
  appEmit('night:toggled', nightMode);   // 햇빛 모드와 엇갈리지 않게(18-design)
}

// ── 근처 공항 자동 METAR → OAT/QNH 자동 반영 ──
let autoMetarOn = true, _autoMetarLast = 0, _autoMetarIcao = '';
try { autoMetarOn = appStore.str('autoMetarOn') !== '0'; } catch(e) { _swallow(e); }
function _nearestAirport() {
  const n = nearest(WX_AIRPORTS, S.lat, S.lon);
  return n ? { a: n.x, d: n.d } : null;
}
async function _autoMetarTick() {
  if (!autoMetarOn) return;
  if (!flyLive()) return;             // 실제 비행/시뮬 중에만
  if (Date.now() - _autoMetarLast < 5 * 60 * 1000) return;   // 5분 스로틀
  const near = _nearestAirport();
  if (!near || near.d > 60) return;                // 60NM 넘으면 생략
  _autoMetarLast = Date.now();
  _autoMetarIcao = near.a.icao;
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 6000);
    let m = null;
    try { m = await metarGet(near.a.icao, ctl.signal); } catch(e) { _swallow(e); }
    if (m && !m.stale) _parseMetar(m.raw);          // _oatSurfaceC 자동 갱신 — 오래된 관측은 쓰지 않는다
  } catch(e) { _swallow(e); }
}
appEvery('autoMetar', 30000, _autoMetarTick, { visual: true });

// ── 현재 위치의 기온 — 공개 기상자료 ───────────────────────────────
// OAT 를 종전에는 가장 가까운 공항의 METAR 로만 채웠다. 60NM 안에 공항이
// 없으면(산악·해상·저고도 비행에서는 흔하다) 값이 갱신되지 않았다.
//
// 열쇠(API key)가 필요 없는 창구 세 곳을 차례로 두드려, 먼저 답하는 것을 쓴다.
// 기상청 자료를 앞에 두되, 그것이 막히면 어느 모델이든 기온만이라도 띄운다 —
// 빈 칸보다는 출처가 다른 기온이 낫고, 어느 쪽에서 왔는지는 함께 적어 둔다.
//   ① 기상청 전용 창구      LDPS 1.5km(한반도) · GDPS 10km(전 지구)
//   ② 같은 자료를 일반 창구로 지도 바람을 받는 길과 같아 확실히 열려 있다
//   ③ 모델을 가리지 않고     기상청이 안 되는 지역·시간의 마지막 수단
// 응답에는 그 격자의 표고(m)가 함께 오므로, 지면 기온에서 지금 고도까지
// 감률을 정확히 먹일 수 있다.
//
// METAR 는 그대로 둔다 — 실측이라 근처 공항 상공에서는 이쪽이 낫다.
// 다만 '지금 이 자리' 를 묻는 값이라 격자 기온을 먼저 쓴다(oatNow).
const OAT_SOURCES = [
  { src: 'KMA',   name: '기상청(LDPS·GDPS)',
    url: 'https://api.open-meteo.com/v1/kma?%LL%&current=temperature_2m' },
  { src: 'KMA',   name: '기상청(LDPS·GDPS)',
    url: 'https://api.open-meteo.com/v1/forecast?%LL%&current=temperature_2m&models=kma_seamless' },
  { src: 'MODEL', name: '전 지구 모델',
    url: 'https://api.open-meteo.com/v1/forecast?%LL%&current=temperature_2m' },
];
const OAT_FETCH_MS   = 10 * 60 * 1000;   // 받았으면 10분 뒤에 다시
const OAT_RETRY_MS   = 60 * 1000;        // 못 받았으면 1분 뒤에 다시
const OAT_MOVE_NM    = 5;                // 또는 5NM 넘게 움직였을 때
let _oatLast = 0, _oatBusy = false;
window._oatErr = '';                     // 마지막 실패 사유(oatInfo 에서 보인다)

// 다시 받는 때는 _oatTick 이 정한다(OAT_FETCH_MS · OAT_MOVE_NM) — omGet 에 기억하게 하지 않는다(ttl 0)
async function _oatFetchOne(spec, ll) {
  const d = await omGet(spec.url.replace('%LL%', ll), { ms: 8000, ttl: 0 });
  const c = d && d.current ? d.current.temperature_2m : null;
  if (typeof c !== 'number' || !isFinite(c)) throw new Error('기온 없음');
  // elevation 은 그 격자의 표고(m). 없으면 0 으로 두어도 감률 오차는 그
  // 표고만큼(1000ft 당 2°C)이라, 값을 통째로 버리는 것보다 낫다.
  const elevM = (typeof d.elevation === 'number' && isFinite(d.elevation)) ? d.elevation : 0;
  return { c, elevFt: elevM / 0.3048, src: spec.src, name: spec.name };
}

async function _oatTick() {
  if (_oatBusy) return;
  // 위치가 있어야 물어볼 수 있다. GPS 가 붙었는지는 따지지 않는다 —
  // 화면의 다른 값들도 모두 S.lat/S.lon 을 기준으로 그리므로 여기만 달리
  // 굴 이유가 없고, 종전에는 이 조건 때문에 실내·권한 거부 상태에서
  // 기온이 영영 뜨지 않았다.
  if (!isFinite(S.lat) || !isFinite(S.lon)) return;
  const k = window._oatKma;
  const moved = k ? distance(S.lat, S.lon, k.lat, k.lon) : Infinity;
  const wait = k ? OAT_FETCH_MS : OAT_RETRY_MS;
  if (Date.now() - _oatLast < wait && moved < OAT_MOVE_NM) return;
  _oatBusy = true;
  _oatLast = Date.now();
  const ll = `latitude=${S.lat.toFixed(4)}&longitude=${S.lon.toFixed(4)}`;
  const errs = [];
  try {
    for (const spec of OAT_SOURCES) {
      try {
        const r = await _oatFetchOne(spec, ll);
        window._oatKma = { ...r, lat: S.lat, lon: S.lon, at: Date.now() };
        window._oatErr = '';
        return;
      } catch (e) { errs.push(`${spec.name}: ${e && e.message ? e.message : e}`); }
    }
    // 셋 다 실패 — METAR 로 물러난다(oatNow). 왜 못 받았는지는 남겨 둔다.
    window._oatErr = errs.join('\n');
  } finally {
    _oatBusy = false;
  }
}
// 켜자마자 한 번(위치가 잡히기 전이라도 마지막으로 보던 자리 기준으로 받아 둔다),
// 그다음부터는 30초마다 살핀다. 실제로 요청이 나가는 간격은 _oatTick 이 정한다.
setTimeout(() => { try { _oatTick(); } catch(e) { _swallow(e); } }, 1500);
appEvery('oat', 30000, _oatTick, { visual: true });

// 계기의 OAT 를 누르면 이 값이 어디서 왔는지 알려 준다.
// 빈 칸('---')을 보고도 왜 그런지 알 길이 없으면 고칠 수도, 믿을 수도 없다.
function oatInfo() {
  const o = oatNow();
  const k = window._oatKma;
  const min = t => Math.round((Date.now() - t) / 60000);
  let m = 'OAT — 외기온도\n\n';
  if (o.c === null) {
    m += '지금은 받아 둔 기상자료가 없습니다.\n';
    m += '값을 지어내지 않고 비워 둡니다.\n\n';
    if (window._oatErr) m += '마지막 시도:\n' + window._oatErr + '\n\n';
    m += '· 인터넷이 끊겨 있으면 뜨지 않습니다.\n';
    m += '· 잠시 뒤 저절로 다시 받아 옵니다(1분 간격).';
  } else if (o.src === 'KMA' || o.src === 'MODEL') {
    m += `${uTemp(o.c)} (고도 ${uAlt(S.alt)})\n\n`;
    m += `출처: ${k.name}\n`;
    m += `격자 기온: ${uTemp(k.c)} (표고 ${uAlt(k.elevFt)})\n`;
    m += `받은 지: ${min(k.at)}분 전\n\n`;
    m += '격자 표고의 기온에 표준 감률(1000ft 당 2°C)을 먹여\n지금 고도의 기온을 냅니다.';
  } else {
    m += `${uTemp(o.c)} (고도 ${uAlt(S.alt)})\n\n`;
    m += `출처: ${_autoMetarIcao || '근처 공항'} METAR (실측)\n`;
    m += `지면 기온: ${uTemp(_oatSurfaceC)}\n`;
    m += `받은 지: ${min(window._oatSurfaceAt)}분 전\n\n`;
    m += '기상자료를 못 받아 가장 가까운 공항의 실측값을 씁니다.';
  }
  uiAlert(m);
}

// ── PWA 설치 프롬프트 ──
let _deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); _deferredPrompt = e; });
function pwaInstall() {
  if (_deferredPrompt) { _deferredPrompt.prompt(); _deferredPrompt = null; }
  else uiAlert('홈 화면에 추가:\n\niOS Safari — 공유 버튼 → "홈 화면에 추가"\nAndroid Chrome — 메뉴(⋮) → "앱 설치"');
}

// ── 지도 타일 프리캐시(현재 화면 주변) — 음영지역 대비 ──
// 받기는 경로 지도 받기와 같은 길(13-data tileJobRun — 네 갈래 · 진행 · 멈추기)로 한다
async function prefetchTiles() {
  if (_rtJob) return;                            // 경로 지도를 받는 중이다
  const c = leafMap.getCenter(), z0 = Math.round(leafMap.getZoom());
  const sat = !!document.getElementById('layer-btn')?.classList.contains('sat');
  if (!(await tileOfflineGate(sat))) return;   // 공급처가 허락할 때만(27-tiles)
  const tiles = [];
  for (const z of [z0, Math.min(18, z0 + 1)]) {
    const t = tileXY(c.lat, c.lng, z), cx = Math.floor(t.x), cy = Math.floor(t.y);
    for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && y >= 0 && x < t.n && y < t.n) tiles.push({ z, x, y });
    }
  }
  const job = await tileJobRun(tiles, sat, '주변 지도');
  uiAlert(`주변 지도 타일 ${job.done}개를 캐시했습니다.\n(오프라인/음영지역에서 이 영역이 표시됩니다)`);
}

// ⟳ 새로고침: 세션을 지우고 초기 상태로 리로드(백그라운드 복원 종료)
function hardReload() {
  _sessOff = true;   // 새로고침 길의 pagehide 가 방금 지운 세션을 다시 적지 않게
  appStore.del(SESSION_KEY);
  _exitConfirmed = true;   // ⟳ 는 일부러 누른 것이다 — 아래 종료 확인을 다시 띄우지 않는다
  location.reload();
}

// ═══════════════════════════════════════════════════════════════
//  종료 확인 — 비행 중 손이 스쳐 앱이 바로 닫히지 않게
// ═══════════════════════════════════════════════════════════════
// 닫는 길마다 막을 수 있는 정도가 다르다.
//   · 탭 닫기·새로고침·주소 이동 — beforeunload. 문구는 브라우저가 정한다
//     (앱이 바꿀 수 없다). 페이지를 한 번이라도 누른 뒤에만 뜬다(브라우저 규칙).
//   · 안드로이드 뒤로 버튼 — 기록(history)에 '지킴이' 한 칸을 얹어 두고, 뒤로가
//     그 칸을 걷어 내면(popstate) 앱의 확인 창을 띄운다. 크롬은 사용자가 누르지
//     않은 채 얹은 칸을 뒤로 버튼이 건너뛰게 하므로, 지킴이는 화면을 누를 때 얹는다.
//   · 최근 앱 목록에서 밀어 닫기, iOS 의 스와이프 — 웹앱이 알 길이 없어 막을 수
//     없다. 그때도 비행 상태·녹화 항적은 저장돼 있어 다시 열면 이어진다.
let _exitConfirmed = false;   // 확인을 거친 종료(또는 ⟳)는 다시 묻지 않는다
let _exitGuardArmed = false;  // 기록 맨 위에 지킴이 칸이 있는가
let _exitAsking = false;      // 종료 확인 창이 떠 있는가
let _exitLeaveAt = 0;         // '종료' 를 고른 시각 — 잠시 지킴이를 다시 얹지 않는다
const EXIT_LEAVE_MS = 4000;
// 기록 속 이 앱의 칸 깊이(맨 처음 연 칸 = 0). 앱이 새로 열려도(휴대폰이 내렸다가
// 되살리거나 새로고침) 앞 생애의 지킴이 칸은 기록에 그대로 남는다. 종료할 때는
// 그 칸들까지 한꺼번에 건너뛰어야 앱을 떠난다 — 한 칸만 물러나면 같은 앱이 다시 열린다.
const _appDepth = () => (history.state && history.state.appDepth) || 0;

window.addEventListener('beforeunload', e => {
  if (_exitConfirmed) return;
  // 떠나기 전 마지막 상태를 남긴다(확인 창에서 '나가기' 를 고를 수도 있다)
  try { saveSession(true); } catch(err) { _swallow(err); }
  try { if (typeof _trkRec !== 'undefined' && _trkRec) _trkSaveBackup(); } catch(err) { _swallow(err); }
  e.preventDefault();
  e.returnValue = '';
});

function _exitArm() {
  if (_exitGuardArmed || _exitAsking || _exitConfirmed) return;
  if (Date.now() - _exitLeaveAt < EXIT_LEAVE_MS) return;
  try {
    history.pushState({ appExitGuard: 1, appDepth: _appDepth() + 1 }, '');
    _exitGuardArmed = true;
  } catch(e) { _swallow(e); }
}
// 누를 때 얹는다 — 사용자 동작 없이 얹은 칸은 크롬이 뒤로 버튼에서 건너뛴다
window.addEventListener('pointerdown', _exitArm, true);
window.addEventListener('keydown', _exitArm, true);

// 뒤로 버튼 한 번 = 가장 안쪽 것 하나 닫기. 무엇을 닫았으면 true(종료를 묻지 않는다).
//   ① 확인 창 · 알림 → 취소 · 건의사항 창   ② 아래 시트(D→ 목록 등)   ③ 차트(PDF) 보기
//   ④ 지도 하위 창(＋ · INFO · NOTAM · 주소 검색 · 더 보기 · INHIB)   ⑤ CDU · PLAN 하위 화면 → 한 단계 뒤로
//   ⑥ 지도가 아닌 탭 → 지도(처음 화면)   — 그 밖(지도에 아무것도 안 열림)에서만 종료를 묻는다.
// (차트 보기는 화면 전체를 덮어 그 밑의 지도 창보다 안쪽이라 먼저 닫는다)
function _backStep() {
  const dlg = [...document.querySelectorAll('.ui-dlg-back')].pop();
  if (dlg) { dlg.click(); return true; }             // 배경 누름 = 취소(알림은 확인)
  if (typeof fbIsOpen === 'function' && fbIsOpen()) { fbClose(); return true; }   // 💡 건의사항 창(33-feedback)
  if (typeof uiSheetIsOpen === 'function' && uiSheetIsOpen()) { uiSheetClose(); return true; }
  if (document.getElementById('pdfViewerOverlay') && typeof closePdfViewer === 'function') { closePdfViewer(); return true; }
  const cur = typeof _soloCurrent !== 'undefined' ? (_soloCurrent || 'map') : 'map';
  if (cur === 'map') {
    if (typeof MAP_PANELS !== 'undefined' && typeof isMapPanelOpen === 'function') {
      const open = MAP_PANELS.map(([id]) => id).filter(isMapPanelOpen);
      if (open.length) { open.forEach(id => { try { _mapPanelClose(id); } catch (e) { _swallow(e); } }); return true; }
    }
    if (typeof mapMoreOpen !== 'undefined' && mapMoreOpen) { mapMoreToggle(false); return true; }
    const inh = document.getElementById('inhib-menu');
    if (inh && inh.classList.contains('open') && typeof toggleInhibMenu === 'function') { toggleInhibMenu(false); return true; }
    return false;
  }
  if (cur === 'cdu' && window.currentMode && window.currentMode !== 'HOME') {
    // 화면마다 아래 줄의 '뒤로' 가 갈 곳을 안다(cduFooter) — 그것을 누른다. 없으면 홈으로.
    const bk = [...document.querySelectorAll('#footerNav .nav-btn')].find(b => /뒤로|Back/.test(b.textContent));
    if (bk) bk.click(); else switchMode('HOME');
    return true;
  }
  if (cur === 'plan' && typeof fpMode !== 'undefined' && fpMode !== 'LIST') {
    const bk = [...document.querySelectorAll('#fp-footer-nav .fp-nav-btn')].find(b => /뒤로|Back/.test(b.textContent));
    if (bk) bk.click(); else fpGo('LIST');
    return true;
  }
  setSolo('map');                                     // PFD · CDU 홈 · PLAN 목록 → 지도
  return true;
}

window.addEventListener('popstate', async () => {
  if (!_exitGuardArmed || _exitConfirmed) return;   // 지킴이가 없을 때의 이동은 건드리지 않는다
  _exitGuardArmed = false;                           // 뒤로가 지킴이 칸을 걷어 냈다
  if (_exitAsking) return;
  // 안쪽에 닫을 것이 있으면 그것만 닫고 지킴이를 다시 얹는다 — 다음 뒤로도 여기로 온다
  let stepped = false;
  try { stepped = _backStep(); } catch (e) { _swallow(e); }
  if (stepped) { _exitArm(); return; }
  _exitAsking = true;
  let leave = false;
  try {
    leave = await uiConfirm(
      '앱을 종료할까요?\n\n비행 상태와 녹화 중인 항적은 저장돼 있어 다시 열면 이어집니다.',
      { okText: '종료', cancelText: '계속 사용' });
  } catch(e) { _swallow(e); }
  _exitAsking = false;
  if (!leave) { _exitArm(); return; }               // 계속 쓴다 — 지킴이를 다시 얹는다
  _exitConfirmed = true;
  _exitLeaveAt = Date.now();
  try { saveSession(true); } catch(e) { _swallow(e); }
  try { if (typeof _trkRec !== 'undefined' && _trkRec) _trkSaveBackup(); } catch(e) { _swallow(e); }
  // 이 앱의 칸을 모두 건너 앞 페이지로 나간다. 홈 화면에서 연 앱(앞 페이지 없음)은
  // 스크립트로 닫을 수 없다 — 그때는 뒤로를 한 번 더 누르면 닫힌다.
  try { history.go(-(_appDepth() + 1)); } catch(e) { _swallow(e); }
  setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    try { uiToast('뒤로 버튼을 한 번 더 누르면 종료됩니다', null, EXIT_LEAVE_MS); } catch(e) { _swallow(e); }
    // 그사이 마음을 바꿔 계속 쓰면 다시 지킨다
    setTimeout(() => { _exitConfirmed = false; }, EXIT_LEAVE_MS);
  }, 400);
});

// 주기적(바뀐 때만) + 이탈 시점 저장(늘)
appEvery('session', 4000, saveSession);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSession(true); });
window.addEventListener('pagehide', () => saveSession(true));

// 처음 켤 때의 자리 — 기기 위치(없으면 송도). init() 이 지난 세션을 되살리지 못했을 때만 부른다.
// 되살린 자리를 덮거나 GPS 를 켜며 따로 받는 위치와 겹쳐 두 번 묻지 않게 한다.
function startPosInit() {
  const SONGDO = { lat: 37.3895, lon: 126.6550 };

  function _applyStartPos(lat, lon) {
    if (flyLive()) return;   // 그 사이 GPS · 비행 연습을 켰다 — 그쪽 위치가 맞다
    S.lat = lat; S.lon = lon;
    leafMap.setView([lat, lon], 12, { animate: false });
    updateAcOnMap();
  }

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      pos => _applyStartPos(pos.coords.latitude, pos.coords.longitude),
      ()  => _applyStartPos(SONGDO.lat, SONGDO.lon),
      { timeout: 5000, maximumAge: 30000 }
    );
  } else {
    _applyStartPos(SONGDO.lat, SONGDO.lon);
  }
}

function init(){
  resizePFD();
  applyNightMode();   // 야간 모드 복원
  const _restored = restoreSession();   // 자동 리로드 복원(있으면 FPL 복원 생략)
  if (!_restored) _fplRestore();        // 저장된 비행계획 복원(새로고침 대비)
  if (!_restored) startPosInit();       // 처음 자리 — 되살렸으면 그 자리를 둔다(GPS 를 켜 뒀으면 GPS 가 위치를 받는다)
  fpRender();
  updateAcOnMap();
  // NAV1/NAV2 무선의 튜닝 VOR 좌표 해석(ENR_VORS 정의 이후에 실행되도록 지연)
  setTimeout(() => {
    try { ['NAV1','NAV2'].forEach(k => setNavRadio(k, navRadios[k].freq, navRadios[k].id)); } catch(e) { _swallow(e); }
    try { setNavSrc(navSrc); } catch(e) { _swallow(e); }   // 현재 소스 라벨/CDI 반영
  }, 0);
  // 처음 켤 때의 창 — 지난 세션을 되살리지 못했으면 MAP.
  if (!_restored) setSolo('map');   // 복원했으면 restoreSession 이 그 창을 이미 띄웠다
  // 창 크기가 바뀌면 14-navaid 의 _relayoutSoon → fitAppViewport 가 계기 · 지도 · CDU 를 함께 다시 잰다
  setTimeout(() => leafMap.invalidateSize(), 100);
  // 저장된 표시 포인트를 지도에 복원.
  // init()은 CDU 캡슐화 IIFE보다 먼저 실행되므로, 그 시점엔 _tpRenderMapPoints가
  // 아직 공개되지 않았다. 스크립트 전체가 끝난 뒤로 미룬다.
  setTimeout(() => { try { if (typeof _tpRenderMapPoints === 'function') _tpRenderMapPoints(); } catch(e) { _swallow(e); } }, 0);
  if (!_frameLoopRunning) { _frameLoopRunning = true; _frameSchedule(false); }

  // ── PFD 화면 누르기 ──
  // 누를 것이 하나 남았다: 나침반 왼쪽 아래의 TAS·GS·OAT 글자판.
  // 거기를 누르면 기온이 어디서 온 값인지 알려 준다(oatInfo) — 값이 '---' 일 때
  // 까닭을 알 길이 없으면 고칠 수도, 믿을 수도 없다.
  //
  // 종전에는 두 자리가 더 있었다. 자세계 맨 윗줄(FMA)을 누르면 HDG·IAS
  // 프리셀렉트를, 고도 테이프 머리글을 누르면 ALT·VS 프리셀렉트를 물었다.
  // 둘 다 자동조종에게 줄 목표값인데 이 앱에는 자동조종이 없고, 그 화면
  // 요소들도 이제 없다.
  async function onPfdTap(clientX, clientY) {
    const rect = cvs.getBoundingClientRect();
    const scX  = cvs.width  / rect.width;
    const scY  = cvs.height / rect.height;
    const px   = (clientX - rect.left) * scX;
    const py   = (clientY - rect.top)  * scY;

    // 어디를 눌렀는지는 계기를 그린 쪽이 적어 둔 판정 상자로 가른다
    // (03-pfd.js 의 hsiHitBoxes). 종전에는 여기서 나침반 칸 높이를 다시
    // 계산했는데, 계기 쪽 셈이 바뀔 때마다 이쪽이 뒤처져 엉뚱한 자리가 잡혔다.
    const boxes = (typeof hsiHitBoxes !== 'undefined' && hsiHitBoxes) ? hsiHitBoxes : [];
    const hit = boxes.find(b => px >= b.x && px <= b.x + b.w &&
                                py >= b.y && py <= b.y + b.h);
    if (!hit) return;
    if (hit.act === 'oat') {
      try { oatInfo(); } catch (e) { _swallow(e); }
    } else if (hit.act === 'navSrc') {
      // 모서리 글자판이 곧 NAV 소스 버튼이다 — 누른 것을 항법 소스로 삼는다.
      // 이미 그 소스가 골라진 채로 또 누르면(같은 자리를 두 번), 그 소스를
      // 손볼 화면으로 건너간다. FMS 는 주파수가 아니라 활성 웨이포인트가
      // 목표이므로 PLAN 화면의 웨이포인트 추가로, NAV1·NAV2 는 CDU 의 NAV 무선
      // 화면(주파수 튜닝)으로 간다.
      if (navSrc === hit.src) {
        if (hit.src === 'FMS') {
          try { setSolo('plan'); fpGo('ADD'); } catch (e) { _swallow(e); }
        } else {
          try { CDU_ACT.switchMode('NAVRADIO'); setSolo('cdu'); }
          catch (e) { _swallow(e); }
        }
      } else {
        try { setNavSrc(hit.src); drawPFD(); } catch (e) { _swallow(e); }
      }
    }
  }

  // Touch: guard against scroll drags; click: desktop support
  //
  // 터치 기기는 손가락을 뗀 뒤 touchend 에 이어 click 을 한 번 더 만들어
  // 보낸다(유령 클릭 — 마우스만 있던 시절 페이지가 그대로 돌아가게 하려는
  // 브라우저의 배려다). 그래서 한 번 누른 것이 이 캔버스에서는 두 번으로
  // 세어졌다. 종전에는 두 번째가 '같은 소스를 다시 고르기' 라 아무 일도
  // 없었지만, 두 번째 누름에 따로 할 일이 생긴 뒤로는(고른 소스를 또 누르면
  // 설정 화면으로) 폰에서 한 번만 눌러도 곧장 설정 화면으로 튀었다.
  // DeX·데스크톱은 click 만 오므로 멀쩡했다 — 폰에서만 나던 증상이다.
  //
  // touchend 를 passive 로 듣고 있어 preventDefault 로 막을 수는 없다.
  // 대신 손가락으로 만진 시각을 적어 두고, 그 직후의 click 은 유령으로 보고
  // 흘린다. 폰에서 진짜로 두 번 누르면 두 번째도 touchend 로 들어오므로
  // 이 창(700ms)에 걸려 사라지지 않는다.
  const PFD_GHOST_MS = 700;
  let pfdTouchX = 0, pfdTouchY = 0, pfdTouchAt = 0;
  cvs.addEventListener('touchstart', e => {
    pfdTouchX = e.touches[0].clientX;
    pfdTouchY = e.touches[0].clientY;
  }, { passive: true });
  cvs.addEventListener('touchend', e => {
    const t = e.changedTouches[0];
    const dx = t.clientX - pfdTouchX, dy = t.clientY - pfdTouchY;
    // 끌어서 넘긴 경우에도 유령 클릭은 뒤따른다 — 시각은 늘 적어 둔다
    pfdTouchAt = Date.now();
    if (Math.sqrt(dx*dx + dy*dy) < 10) onPfdTap(t.clientX, t.clientY);
  }, { passive: true });
  cvs.addEventListener('click', e => {
    if (Date.now() - pfdTouchAt < PFD_GHOST_MS) return;   // 방금 만진 뒤의 유령 클릭
    onPfdTap(e.clientX, e.clientY);
  });
}
// PP: 현재 항공기 위치를 Flight Plan에 웨이포인트로 추가
function togglePpMenu(force) {
  const m = document.getElementById('pp-menu');
  const open = (force !== undefined) ? force : !m.classList.contains('open');
  m.classList.toggle('open', open);
  // 자리 잡기는 mapPanelOpened → anchorMapPanel 이 맡는다(＋ 버튼에서 가지 친다)
  mapPanelOpened('pp-menu', open);
}
// 십자(지도 중앙) 위치에 웨이포인트 추가
function chAddWaypoint() {
  const c = leafMap.getCenter();
  const cnt = S.wps.filter(w => /^WP\d*$/.test(w.ident)).length;
  pushWP({ ident: 'WP' + (cnt + 1), lat: c.lat, lon: c.lng });
  const btn = document.getElementById('pp-btn');
  btn.style.background = 'rgba(0,50,10,0.95)'; btn.style.borderColor = '#00ff88'; btn.style.color = '#00ff88';
  setTimeout(() => { btn.style.background = ''; btn.style.borderColor = ''; btn.style.color = ''; }, 700);
}
function ppAddWaypoint() {
  const ppCount = S.wps.filter(w => /^PP\d*$/.test(w.ident)).length;
  const name = 'PP' + (ppCount + 1);
  pushWP({ ident: name, lat: S.lat, lon: S.lon });
  const btn = document.getElementById('pp-btn');
  btn.style.background = 'rgba(0,50,10,0.95)';
  btn.style.borderColor = '#00ff88';
  btn.style.color = '#00ff88';
  setTimeout(() => {
    btn.style.background = '';
    btn.style.borderColor = '';
    btn.style.color = '';
  }, 700);
}


// ── 남의 서버에서 글 받기(바로 · CORS 프록시) ──
// 바로 받기가 막히는 곳(CORS)은 공짜 CORS 프록시를 거친다. 종전에는 넷(바로 + 프록시 셋)을 늘 함께 던져
// 한 번에 네 번씩 요청했다. 이제는
//   · 호스트마다 지난번에 된 길을 기억해 그 길로 하나만 먼저 묻고(한도의 60%), 안 되면 나머지를 함께 던진다
//   · 하나가 되면 나머지 요청은 끊는다
//   · 같은 주소를 동시에 부르면 한 번만 받고, 받은 글은 WX_CACHE_TTL 동안 다시 받지 않는다
const _wxCache = new Map();
const WX_CACHE_TTL = 10 * 60 * 1000;
const _wxInflight = new Map();
const _corsRoute = new Map();                  // 호스트 → 지난번에 된 길(CORS_ROUTES 번호)
const CORS_ROUTES = [
  u => u,                                      // 바로(모바일 등 CORS 를 허용하는 곳)
  u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  u => 'https://corsproxy.io/?' + encodeURIComponent(u),
  u => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
];

// opt.html  — HTML 페이지를 그대로 받는다(기본은 '<' 로 시작하면 오류 페이지로 본다)
// opt.ms    — 기다리는 한도(기본 3초). 남의 웹 페이지는 프록시를 거치면 더 걸린다.
// opt.check — 받은 글이 쓸 만한지 본다(거짓이면 그 길은 안 된 것으로 치고 다른 길을 기다린다)
// sig       — 부른 쪽이 그만두면 그쪽만 그만둔다(같이 기다리던 다른 쪽과 캐시는 그대로 받는다)
function _wxGet(url, sig, opt = {}) {
  const c = _wxCache.get(url);
  if (c && Date.now() - c.ts < WX_CACHE_TTL) return Promise.resolve(c.data);
  let p = _wxInflight.get(url);
  if (!p) {
    p = _corsFetch(url, opt).then(body => { _wxCache.set(url, { data: body, ts: Date.now() }); return body; })
      .finally(() => _wxInflight.delete(url));
    _wxInflight.set(url, p);
  }
  return sigWrap(p, sig);
}

async function _corsFetch(url, opt) {
  let host = url;
  try { host = new URL(url).host; } catch (e) { _swallow(e); }
  const ms = opt.ms || 3000;
  const all = new AbortController();
  const stopAll = setTimeout(() => all.abort(), ms);
  const tryRoute = (i, budget) => {
    const c = new AbortController(), kill = () => c.abort();
    all.signal.addEventListener('abort', kill, { once: true });
    const t = budget ? setTimeout(kill, budget) : 0;
    return fetch(CORS_ROUTES[i](url), { signal: c.signal }).then(async r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.text()).trim();
      if (!body) throw new Error('empty');
      if (!opt.html && body.startsWith('<')) throw new Error('html');
      if (opt.check && !opt.check(body)) throw new Error('no match');
      _corsRoute.set(host, i);
      return body;
    }).finally(() => { clearTimeout(t); all.signal.removeEventListener('abort', kill); });
  };
  try {
    const known = _corsRoute.get(host);
    if (known != null) {
      try { return await tryRoute(known, Math.round(ms * 0.6)); } catch (e) { if (all.signal.aborted) throw e; }
      _corsRoute.delete(host);
    }
    return await Promise.any(CORS_ROUTES.map((_, i) => i).filter(i => i !== known).map(i => tryRoute(i)));
  } catch (e) {
    throw all.signal.aborted ? new Error('timeout') : e;
  } finally {
    clearTimeout(stopAll);
    all.abort();                               // 하나가 되었으면 나머지 요청을 끊는다
  }
}

function _ivaoMetar(icao, sig) {
  return _wxGet(`https://metar.ivao.aero/${icao}`, sig);
}
function _vatsimMetar(icao, sig) {
  return _wxGet(`https://metar.vatsim.net/metar.php?id=${icao}`, sig);
}

// metar-taf.com 페이지에서 METAR 한 줄을 뽑는다(그 공항 관측이 든 페이지만 쓸 만한 것으로 친다)
async function _metarTafScrape(icao, sig) {
  const re = new RegExp(icao + '\\s+\\d{6}Z\\b[^<\\n]*', 'i');
  const html = await _wxGet(`https://metar-taf.com/metar/${icao}`, sig, { html: true, ms: 8000, check: b => re.test(b) });
  const txt = html.match(re)[0].replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  if (txt.length < 8) throw new Error('too short');
  return txt;
}

// ── METAR 한 곳에서 받기 — 공식(aviationweather.gov) 먼저, 비공식은 갈음으로 ─────────────
// 수집 작업(skydata/scripts/wx_relay.py · skydata/.github/workflows/wx.yml)이 10분마다 aviationweather.gov(각국 공식 관측을
// 모은 미국 기상청 항공기상센터)의 국내 METAR 를 'wx-data' 가지 metar.json 으로 올린다. 그것을 먼저 본다.
// 그 공항이 없거나 관측이 오래됐을 때만 IVAO · VATSIM(비행 시뮬레이터 망 — 비공식) · metar-taf.com 을 본다.
// 관측 시각(DDHHMMZ)을 읽어 METAR_STALE_MS 넘게 묵은 것은 stale 로 표시한다 — 받은 시각이 아니라 관측 시각이다.
const METAR_RELAY_TTL_MS = 5 * 60e3;          // metar.json 을 다시 받는 간격
const METAR_STALE_MS = 90 * 60e3;             // 관측이 이보다 묵었으면 '오래됨'
const METAR_SRC_OFFICIAL = 'aviationweather.gov';
let _metarRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
// 'DDHHMMZ' → 밀리초(UTC). 지금보다 1시간 넘게 앞이면 지난달로 본다(달이 바뀐 직후) — 지난달에 없는 날이면 그 앞 달.
function metarObsMs(raw, now) {
  const m = /\b(\d{2})(\d{2})(\d{2})Z\b/.exec(String(raw || ''));
  if (!m) return null;
  const d = +m[1], h = +m[2], mi = +m[3];
  if (d < 1 || d > 31 || h > 23 || mi > 59) return null;
  now = now || Date.now();
  const n = new Date(now);
  let y = n.getUTCFullYear(), mo = n.getUTCMonth();
  for (let k = 0; k < 3; k++) {
    const t = Date.UTC(y, mo, d, h, mi);
    if (new Date(t).getUTCDate() === d && t <= now + 3600e3) return t;
    if (--mo < 0) { mo = 11; y--; }
  }
  return null;
}
function metarStale(obsMs, now) { return !(obsMs > 0) || (now || Date.now()) - obsMs > METAR_STALE_MS; }
// '35분 전 관측' · '2시간 10분 전 관측'
function metarAgeTxt(obsMs, now) {
  if (!(obsMs > 0)) return '관측 시각 모름';
  const min = Math.max(0, Math.round(((now || Date.now()) - obsMs) / 60000));
  if (min < 60) return `${min}분 전 관측`;
  const h = Math.floor(min / 60);
  if (h >= 48) return `${Math.floor(h / 24)}일 전 관측`;
  return `${h}시간${min % 60 && h < 6 ? ' ' + (min % 60) + '분' : ''} 전 관측`;
}
// wx-data 의 목록 파일(metar.json · taf.json) → { ICAO: … } — ttl 동안 같은 것을 쓰고, 못 받으면 1분은 다시
// 두드리지 않는다(그동안 앞 자료를 그대로 낸다). R 은 _metarRelay · _tafRelay(gen 은 수집 상태 화면이 읽는다).
function _wxListLoad(R, file, ttl, name, item) {
  const now = Date.now();
  if (R.map && now - R.at < ttl) return Promise.resolve(R.map);
  if (R.failAt && now - R.failAt < 60e3) return Promise.resolve(R.map);
  if (R.p) return R.p;
  R.p = relayJson('wx-data', file).then(({ j }) => {
    if (!j || !Array.isArray(j.list)) throw new Error('형식');
    const map = {};
    j.list.forEach(o => { if (o && o.icao && o.raw) map[String(o.icao).toUpperCase()] = item(o, j); });
    Object.assign(R, { at: Date.now(), failAt: 0, gen: Date.parse(j.generated || '') || 0, map });
    return map;
  }).catch(e => {
    appErr(name, e);
    R.failAt = Date.now();
    return R.map;
  }).finally(() => { R.p = null; });
  return R.p;
}
// metar.json → { ICAO: { raw, obs(ms) } }
function metarRelayLoad() {
  return _wxListLoad(_metarRelay, 'metar.json', METAR_RELAY_TTL_MS, 'METAR 중계', o => {
    const obs = typeof o.obs === 'number' ? (o.obs < 1e12 ? o.obs * 1000 : o.obs) : Date.parse(o.obs || '') || metarObsMs(o.raw);
    return { raw: String(o.raw).replace(/^(METAR|SPECI)\s+/, ''), obs: obs || null };
  });
}
// 한 공항의 METAR — { raw, obsMs, stale, src, official }. 공식 → IVAO → VATSIM (→ metar-taf.com) 차례로,
// 관측이 새것이면 곧장 그것을 쓴다. 모두 오래됐으면 그중 가장 새 관측을 stale 로 돌려준다. 아무것도 없으면 던진다.
// opt.scrape — metar-taf.com 긁기까지(지도 공항 창). opt.ms — 비공식 한 곳을 기다리는 한도.
async function metarGet(icao, sig, opt) {
  icao = String(icao || '').toUpperCase();
  opt = opt || {};
  const now = Date.now();
  let best = null;
  const take = (raw, src, official, obs) => {
    raw = String(raw || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
    raw = raw.replace(/^(METAR|SPECI)\s+/, '');
    if (raw.length < 8 || !raw.toUpperCase().includes(icao)) return null;
    const obsMs = obs || metarObsMs(raw, now);
    const r = { raw, obsMs, stale: metarStale(obsMs, now), src, official };
    if (!best || (r.obsMs || 0) > (best.obsMs || 0)) best = r;
    return r;
  };
  const aborted = () => sig && sig.aborted;
  try {
    const map = await metarRelayLoad();
    const e = map && map[icao];
    if (e) { const r = take(e.raw, METAR_SRC_OFFICIAL, true, e.obs); if (r && !r.stale) return r; }
  } catch (e) { _swallow(e); }
  if (aborted()) throw new DOMException('aborted', 'AbortError');
  // 비공식 길은 한꺼번에 두드리고, 앞 차례부터 본다(앞 것이 새 관측이면 뒤는 기다리지 않는다)
  const lim = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), opt.ms || 6000))]);
  const alt = [['IVAO (비공식)', () => _ivaoMetar(icao, sig)], ['VATSIM (비공식)', () => _vatsimMetar(icao, sig)]];
  if (opt.scrape) alt.push(['metar-taf.com (비공식)', () => _metarTafScrape(icao, sig)]);
  const runs = alt.map(([src, fn]) => [src, lim(Promise.resolve().then(fn)).catch(() => null)]);
  for (const [src, p] of runs) {
    const r = take(await p, src, false);
    if (aborted()) throw new DOMException('aborted', 'AbortError');
    if (r && !r.stale) return r;
  }
  if (best) return best;
  throw new Error('METAR 없음');
}
// 화면에 적을 출처 · 관측 나이 한 줄
function metarSrcHtml(m) {
  if (!m) return '';
  const col = m.stale ? '#ff8a65' : m.official ? '#7fb8a0' : '#c9a86a';
  return `<span class="metar-src" style="color:${col};">출처: ${escHtml(m.src || '알 수 없음')} · ${escHtml(metarAgeTxt(m.obsMs))}${m.stale ? ' — 오래됨' : ''}</span>`;
}

// ── TAF(공항 예보) — 공식(aviationweather.gov) 중계 ─────────────────────────────
// 수집 작업(skydata/scripts/wx_relay.py)이 METAR 와 함께 'wx-data' 가지 taf.json 을 올린다:
//   { generated, src, list: [{ icao, raw, issued(ISO), from(ISO), to(ISO) }] } — 공항마다 가장 새 발표 하나.
// 10분 동안 같은 것을 쓰고, 못 받으면 1분은 다시 두드리지 않는다(METAR 와 같은 꼴).
const TAF_RELAY_TTL_MS = 10 * 60e3;
const TAF_OLD_MS = 7 * 3600e3;                // 발표가 이보다 묵었으면 '오래됨'(TAF 는 보통 6시간마다 새로 나온다)
let _tafRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
// 'DDHH'(또는 DDHHMM) → 밀리초(UTC). 기준 시각(발표)에서 가장 가까운 달로 본다 — 'HH=24' 는 다음 날 00시.
function tafTimeMs(dd, hh, mi, ref) {
  dd = +dd; hh = +hh; mi = +(mi || 0);
  if (!(dd >= 1 && dd <= 31) || !(hh >= 0 && hh <= 24) || !(mi >= 0 && mi <= 59)) return null;
  const n = new Date(ref || Date.now());
  let best = null;
  for (const dm of [-1, 0, 1]) {
    const y = n.getUTCFullYear(), mo = n.getUTCMonth() + dm;
    const day = Date.UTC(y, mo, dd);
    if (new Date(day).getUTCDate() !== dd) continue;           // 그달에 없는 날
    const t = day + hh * 3600e3 + mi * 60e3;
    if (best == null || Math.abs(t - n.getTime()) < Math.abs(best - n.getTime())) best = t;
  }
  return best;
}
// 'TAF RKSS 012300Z 0200/0306 …' → { icao, issued, from, to, groups: [{ kind, from, to, text }] }
//   kind: BASE(본문) · FM · BECMG · TEMPO · PROB30 · PROB40 · PROB30 TEMPO …
//   본문 · FM 은 다음 FM 까지, BECMG 는 바뀐 뒤 다음 FM 까지 이어진다고 본다. TEMPO · PROB 는 적힌 동안만.
function tafParse(raw, meta) {
  const toks = String(raw || '').replace(/=+\s*$/, '').trim().split(/\s+/).filter(Boolean);
  while (toks.length && /^(TAF|AMD|COR|RTD)$/i.test(toks[0])) toks.shift();
  const icao = /^[A-Z]{4}$/i.test(toks[0] || '') ? toks.shift().toUpperCase() : '';
  let issued = meta && meta.issued || null;
  if (/^\d{6}Z$/i.test(toks[0] || '')) { const s = toks.shift(); issued = issued || metarObsMs(s, (meta && meta.now) || Date.now()); }
  const ref = issued || (meta && meta.now) || Date.now();
  let from = meta && meta.from || null, to = meta && meta.to || null;
  const per = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/;
  let validTxt = '';
  if (per.test(toks[0] || '')) {
    const m = per.exec(toks.shift());
    validTxt = m[0];
    from = from || tafTimeMs(m[1], m[2], 0, ref); to = to || tafTimeMs(m[3], m[4], 0, ref);
  }
  const groups = [];
  let cur = { kind: 'BASE', from, to: null, toks: [] };
  const push = () => { if (cur.toks.length || cur.kind === 'BASE') groups.push(cur); };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i].toUpperCase();
    let m;
    if (t === 'RMK') break;
    if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(t))) { push(); cur = { kind: 'FM', from: tafTimeMs(m[1], m[2], m[3], ref), to: null, toks: [], head: t }; continue; }
    if (/^(BECMG|TEMPO|INTER|PROB\d{2})$/.test(t)) {
      if (/^PROB/.test(cur.kind) && !cur.toks.length && !cur.from && /^(TEMPO|INTER)$/.test(t)) { cur.kind += ' ' + t; cur.head += ' ' + t; continue; }
      push(); cur = { kind: t, from: null, to: null, toks: [], head: t };
      const p = per.exec(toks[i + 1] || '');
      if (p) { cur.from = tafTimeMs(p[1], p[2], 0, ref); cur.to = tafTimeMs(p[3], p[4], 0, ref); cur.head += ' ' + toks[++i]; }
      continue;
    }
    // PROB30 TEMPO 0214/0218 — PROB 뒤 TEMPO 다음에 오는 기간
    if (/^PROB/.test(cur.kind) && !cur.from && !cur.toks.length && per.test(t)) { const p = per.exec(t); cur.from = tafTimeMs(p[1], p[2], 0, ref); cur.to = tafTimeMs(p[3], p[4], 0, ref); cur.head += ' ' + t; continue; }
    cur.toks.push(toks[i]);
  }
  push();
  // 본문 · FM · BECMG 가 이어지는 끝 — 다음 FM(없으면 TAF 끝)
  groups.forEach((g, i) => {
    if (g.kind !== 'BASE' && g.kind !== 'FM' && g.kind !== 'BECMG') return;
    const nx = groups.slice(i + 1).find(x => x.kind === 'FM' && x.from);
    g.end = nx ? nx.from : to;
    if (g.kind !== 'BECMG') g.to = g.end;
  });
  groups.forEach(g => { g.text = [g.head || '', g.toks.join(' ')].filter(Boolean).join(' '); delete g.toks; });
  return { icao, issued, from, to, validTxt, groups };
}
// 그 시각에 걸리는 묶음 번호들 — 본문 · FM 가운데 그때의 것 하나 + 그때 걸린 BECMG(바뀌는 중 · 바뀐 뒤) · TEMPO · PROB
function tafActive(tf, ms) {
  if (!tf || !(ms > 0) || (tf.from && ms < tf.from) || (tf.to && ms >= tf.to)) return [];
  const on = [];
  let base = -1;
  tf.groups.forEach((g, i) => { if ((g.kind === 'BASE' || g.kind === 'FM') && (g.from == null || g.from <= ms)) base = i; });
  if (base >= 0) on.push(base);
  tf.groups.forEach((g, i) => {
    if (g.kind === 'BASE' || g.kind === 'FM' || !(g.from > 0)) return;
    const end = g.kind === 'BECMG' ? (g.end || tf.to) : g.to;
    if (g.from <= ms && (!end || ms < end) && i > base) on.push(i);
  });
  return on;
}
// taf.json → { ICAO: { raw, issued, from, to } }
function tafRelayLoad() {
  const ms = v => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v || '') || null);
  return _wxListLoad(_tafRelay, 'taf.json', TAF_RELAY_TTL_MS, 'TAF 중계', (o, j) =>
    ({ raw: String(o.raw).replace(/\s+/g, ' ').trim(), issued: ms(o.issued), from: ms(o.from), to: ms(o.to), src: j.src || METAR_SRC_OFFICIAL }));
}
// 한 공항의 TAF — { raw, issued, from, to, src, tf(풀이) } · 없으면 null
async function tafGet(icao) {
  icao = String(icao || '').toUpperCase();
  let map = null;
  try { map = await tafRelayLoad(); } catch (e) { _swallow(e); }
  const e = map && map[icao];
  if (!e) return null;
  return Object.assign({ icao }, e, { tf: tafParse(e.raw, { issued: e.issued, from: e.from, to: e.to }) });
}
const _tafZ = ms => { const d = new Date(ms), p = v => String(v).padStart(2, '0'); return p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + 'Z'; };
// '발표 3시간 전'
function tafAgeTxt(issued, now) { return issued > 0 ? '발표 ' + metarAgeTxt(issued, now).replace(/ 관측$/, '') : '발표 시각 모름'; }
// 화면용 요약 — { tf(풀이), expired(유효 끝남), old(오래된 발표), out(그 시각이 유효 시간 밖), on: [걸리는 묶음 번호], at, valid }
function tafSummary(t, etaMs, now) {
  now = now || Date.now();
  const tf = t.tf || tafParse(t.raw, t);
  const expired = !!(tf.to && tf.to <= now), old = !(t.issued > 0) || now - t.issued > TAF_OLD_MS;
  const at = etaMs > 0 ? etaMs : now;
  const on = expired ? [] : tafActive(tf, at);
  const out = !expired && !on.length;
  const valid = tf.validTxt || (tf.from && tf.to ? `${_tafZ(tf.from).slice(0, 4)}/${_tafZ(tf.to).slice(0, 4)}` : '');
  return { tf, expired, old, out, on, at, valid };
}
// TAF 덩어리(HTML) — opt.eta: 그 시각에 걸리는 묶음을 밝힌다 · opt.etaLabel · opt.fs(글 크기 px) · opt.open(펼쳐 둠)
function tafBlockHtml(t, opt) {
  if (!t || !t.raw) return '';
  opt = opt || {};
  const fs = opt.fs || 11, S2 = tafSummary(t, opt.eta);
  const col = S2.expired ? '#ff8a65' : S2.old ? '#ffab40' : '#8fb8e0';
  const when = opt.eta > 0 ? `${opt.etaLabel || 'ETA'} ${hhmm(opt.eta)}(${_tafZ(opt.eta)})` : `지금(${_tafZ(Date.now())})`;
  const now = S2.on.map(i => S2.tf.groups[i].text).join(' · ');
  const sumTxt = S2.expired ? 'TAF 유효 시간이 끝났습니다'
    : S2.out ? `${when} — TAF 유효 시간(${S2.valid}) 밖`
    : `${when} 무렵: ${now}`;
  const meta = `출처: ${escHtml(t.src || '알 수 없음')} · ${escHtml(tafAgeTxt(t.issued))}${t.issued ? ` (${_tafZ(t.issued)})` : ''}` +
    `${S2.valid ? ` · 유효 ${S2.valid}` : ''}${S2.old && !S2.expired ? ' — 오래된 발표' : ''}`;
  const lines = S2.tf.groups.map((g, i) => {
    const hit = S2.on.includes(i);
    return `<div class="taf-g${hit ? ' on' : ''}" style="padding:1px 4px;${g.kind === 'BASE' ? '' : 'margin-left:8px;'}${hit ? 'background:rgba(0,229,255,.12);border-left:2px solid #00e5ff;color:#e6f7ff;' : 'border-left:2px solid transparent;'}">` +
      `${escHtml(g.kind === 'BASE' ? [S2.tf.icao, S2.tf.issued ? _tafZ(S2.tf.issued) : '', S2.valid, g.text].filter(Boolean).join(' ') : g.text)}</div>`;
  }).join('');
  return `<details class="taf-box"${opt.open ? ' open' : ''} style="font-size:${fs}px;line-height:1.45;color:#9fb0bf;margin-top:3px;">` +
    `<summary style="cursor:pointer;list-style-position:inside;"><b style="color:${col};">TAF</b> <span class="taf-now" style="color:${S2.expired || S2.out ? col : '#cfe8f5'};">${escHtml(sumTxt)}</span></summary>` +
    `<div class="taf-raw" style="word-break:break-word;margin:2px 0 2px;">${lines}</div>` +
    `<small class="taf-src" style="color:${col};font-size:${Math.max(9, fs - 1)}px;">${meta}</small></details>`;
}
// 글 한 줄(브리핑 글 · 공유) — 'RKSS TAF (발표 3시간 전) ETA 14:20 무렵: FM021200 30010KT CAVOK | TAF RKSS …'
function tafLineText(t, opt) {
  if (!t || !t.raw) return '';
  opt = opt || {};
  const S2 = tafSummary(t, opt.eta);
  const head = `${t.icao || S2.tf.icao} TAF (${tafAgeTxt(t.issued)}${S2.old && !S2.expired ? ', 오래됨' : ''})`;
  const at = opt.eta > 0 ? `${opt.etaLabel || 'ETA'} ${hhmm(opt.eta)}` : '지금';
  const now = S2.expired ? '유효 시간 끝남' : S2.out ? `${at} — 유효 시간(${S2.valid}) 밖` : `${at} 무렵: ${S2.on.map(i => S2.tf.groups[i].text).join(' · ')}`;
  return `${head} ${now} | ${t.raw}`;
}

// ── D-ATIS (문자로 받는 ATIS) ────────────────────────────────────
// ATIS 방송을 글자로 받는 공개 통로는 두 가지를 쓴다.
//   · FAA D-ATIS — 미국 공항(K○○○·P○○○)에 한해 공개된다(datis.clowd.io 가 중계).
//   · atis.guru — 항공기가 ACARS 로 D-ATIS 를 요청할 때 오가는 원문을 모아
//     공항별 페이지로 보여 준다. 국내(RKSI·RKSS·RKPC 등)는 사실상 이 길뿐이다.
//     다만 누군가 요청해야 들어오므로 없을 때가 있고, 몇 시간 묵은 것일 수도
//     있다 — 그래서 발표 시각과 경과 시간을 반드시 함께 보여 준다.
//     받는 길은 둘이다. ① GitHub Actions 가 10분마다 서버에서 받아 둔 JSON
//     (_atisRelay — CORS 가 열린 raw.githubusercontent.com 이라 바로 읽힌다)
//     ② 페이지를 CORS 프록시로 직접 받기(_atisGuru). 공짜 프록시는 막히기
//     일쑤라(실제로 인천·김포가 하나도 안 나왔다) ①을 앞세운다.
// 국내 기관(항공기상청·공공데이터포털)은 METAR/TAF 만 열어 두고 ATIS 원문은
// 내놓지 않는다. 아무 데도 없으면 주파수와 METAR 로 갈음한다(08-ifrdb.js showAptAtis).
// 받아 오는 길(_wxGet)은 METAR 와 같은 것을 쓴다(직접 + CORS 프록시 + 캐시).

// FAA D-ATIS. 응답은 [{airport,type,code,datis}] 이고, 공항에 따라
// 도착/출발이 따로(arr·dep) 또는 하나로(combined) 온다.
async function _faaDatis(icao, sig) {
  const body = await _wxGet(`https://datis.clowd.io/api/${encodeURIComponent(icao)}`, sig);
  let j;
  try { j = JSON.parse(body); } catch (e) { throw new Error('bad json'); }
  // 모르는 공항에는 배열 대신 {error:...} 가 온다 — 그 경우 빈 목록이 된다
  const arr = Array.isArray(j) ? j : (j && Array.isArray(j.datis) ? j.datis : []);
  const out = arr.map(d => ({
    src: 'FAA',
    type: String((d && d.type) || '').toUpperCase(),
    code: String((d && d.code) || ''),
    text: String((d && d.datis) || '').replace(/\s+/g, ' ').trim(),
  })).filter(d => d.text.length > 20);
  if (!out.length) throw new Error('no datis');
  return out;
}

// ATIS 원문처럼 보이는 글인가 — 'ATIS/INFORMATION' 이라는 말과 함께
// 활주로·QNH·바람 같은 본문이 있어야 한다. METAR 한 줄이나
// "ATIS 없음" 같은 안내문, 페이지 머리말은 여기서 걸러진다.
function _looksAtis(t) {
  return t.length >= 40 && t.length <= 3000 &&
    /\b(?:ATIS|INFO(?:RMATION)?)\b/i.test(t) &&
    /\b(?:RWY|RUNWAY|QNH|WIND|\d{5}(?:G\d{2})?KT)\b/i.test(t);
}

// 원문 한 덩어리에서 정보 부호·도착/출발·발표 시각을 읽는다
function _atisMeta(t) {
  const up = t.toUpperCase();
  // 도착/출발은 원문 머리("RKSI ARR ATIS O")로 가린다 — 본문에는 두 말이 흔히 섞인다
  const head = up.match(/^[A-Z]{4}\s+(ARR|DEP)\b/);
  const code = (up.match(/\b(?:ATIS|INFO(?:RMATION)?)\s+(?:INFO(?:RMATION)?\s+)?([A-Z])\b/) || [])[1] || '';
  const arr = /\bARR(?:IVAL)?\b/.test(up), dep = /\bDEP(?:ARTURE)?\b/.test(up);
  const type = head ? head[1] : (arr && !dep ? 'ARR' : (dep && !arr ? 'DEP' : ''));
  const hm = up.match(/\b([01]\d|2[0-3])([0-5]\d)\s?Z\b/);
  return { code, type, time: hm ? `${hm[1]}${hm[2]}Z` : '' };
}

// 페이지가 밝힌 수집 시각 — "2026-09-23 06:24 UTC"(atis.guru 의 표기),
// "12 minutes ago" 꼴, 또는 ISO 시각. 못 찾으면 null
function _stampMs(txt) {
  const m = String(txt).match(/(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::\d\d)?\s*(?:UTC|Z)/i);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}
function _agoMs(txt, attrs) {
  const st = _stampMs(txt);
  if (st !== null && st < Date.now() + 6e4) return Math.max(0, Date.now() - st);
  const m = String(txt).match(/\b(\d+)\s*(sec(?:ond)?|min(?:ute)?|h(?:ou)?r|day)s?\s+ago\b/i);
  if (m) {
    const u = m[2].toLowerCase()[0];
    return Number(m[1]) * (u === 's' ? 1e3 : u === 'm' ? 6e4 : u === 'h' ? 36e5 : 864e5);
  }
  for (const a of attrs) {
    const t = Date.parse(a);
    if (isFinite(t) && t < Date.now() + 6e4) return Math.max(0, Date.now() - t);
  }
  return null;
}

// atis.guru 페이지(HTML)에서 ATIS 원문을 골라낸다. 지금 페이지는 원문을
// <div class="atis"> 에, 수집 시각을 그 카드의 <h6 class="card-subtitle">
// 에 둔다(같은 칸 모양에 METAR·TAF 도 들어 있다). 그 모양이면 그대로 읽고,
// 짜임새가 바뀌면 'ATIS 처럼 보이는 가장 안쪽 덩어리' 를 찾는다. 지나간
// ATIS 가 아래에 줄줄이 붙으므로 도착·출발·통합별로 맨 앞(최신) 하나씩만 쓴다.
function _parseAtisGuru(body, icao) {
  const out = [];
  const push = (text, ageMs) => {
    text = String(text).replace(/\s+/g, ' ').trim();
    if (!_looksAtis(text)) return;
    const meta = _atisMeta(text);
    if (out.some(o => o.type === meta.type || o.text === text)) return;
    if (out.length >= 2) return;
    out.push({ src: 'ATIS.guru', ...meta, text, ageMs });
  };
  const s = String(body || '').trim();
  // 혹시 JSON 으로 오면(공개 API 가 생기면) 글자 값을 모두 훑는다
  if (/^[\[{]/.test(s)) {
    try {
      const walk = v => {
        if (typeof v === 'string') push(v, null);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
      };
      walk(JSON.parse(s));
      return out;
    } catch (e) { /* JSON 이 아니면 HTML 로 읽는다 */ }
  }
  // 줄바꿈·칸 경계가 글자로 붙어 버리지 않게(…IN USE<br>QNH → USEQNH) 틈을 둔다
  const doc = new DOMParser().parseFromString(
    s.replace(/<br\s*\/?>/gi, '\n').replace(/<\//g, ' </'), 'text/html');
  doc.querySelectorAll('script,style,noscript,template,title').forEach(e => e.remove());
  const norm = el => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  // ① 알려진 모양 — div.atis + 그 앞의 card-subtitle(수집 시각)
  const cards = [...doc.querySelectorAll('div.atis')];
  if (cards.length) {
    const subs = [...doc.querySelectorAll('.card-subtitle')];
    cards.forEach(el => {
      const t = norm(el);
      // METAR·TAF 칸은 건너뛴다
      if (/^(?:METAR|SPECI|TAF)\b/i.test(t) || /^[A-Z]{4}\s+\d{6}Z\b/.test(t)) return;
      if (!/\b(?:ATIS|INFORMATION)\b/i.test(t) || t.length < 30) return;
      // 이 원문보다 앞선 마지막 수집 시각
      const sub = subs.filter(s => s.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      const st = sub ? _stampMs(norm(sub)) : null;
      const meta = _atisMeta(t);
      if (out.some(o => o.type === meta.type) || out.length >= 2) return;
      out.push({ src: 'ATIS.guru', ...meta, text: t,
                 ageMs: st !== null ? Math.max(0, Date.now() - st) : null });
    });
    if (out.length) return out;
  }
  // ② 모양이 바뀌었을 때 — ATIS 처럼 보이는 가장 안쪽 덩어리
  const hits = [...doc.body.querySelectorAll('*')].filter(el => _looksAtis(norm(el)));
  // 자식 중에 이미 ATIS 덩어리가 있으면 그 자식을 쓴다(가장 안쪽만 남긴다)
  const leaf = hits.filter(el => !hits.some(o => o !== el && el.contains(o)));
  leaf.forEach(el => {
    // 수집 시각은 원문 바깥(카드 머리 등)에 붙는 일이 많다 — 세 겹 위까지 본다
    let ctx = el, ageMs = null;
    for (let i = 0; i < 4 && ctx && ageMs === null; i++, ctx = ctx.parentElement) {
      const attrs = [...ctx.querySelectorAll('time[datetime],[data-time],[data-timestamp]')]
        .map(t => t.getAttribute('datetime') || t.getAttribute('data-time') || t.getAttribute('data-timestamp'));
      // 원문 자체를 뺀 나머지 글에서 찾는다(원문 안의 숫자를 잘못 읽지 않게)
      const rest = norm(ctx).replace(norm(el), ' ');
      ageMs = _agoMs(rest, attrs);
    }
    push(norm(el), ageMs);
  });
  return out;
}

// ① GitHub Actions 가 모아 둔 국내 공항 ATIS (skydata/scripts/atis_scrape.py → atis-data 가지).
// 한 장에 모든 공항이 들어 있으므로 한 번 받아 여러 공항에 쓴다(ATIS_RELAY_TTL_MS 캐시 —
// 수집이 10분 간격이라 그보다 자주 받을 까닭이 없다. METAR 중계와 같은 5분).
const ATIS_RELAY_TTL_MS = 5 * 60e3;
// 'atis-data' 가지의 atis.json — 주소는 relayFetch(00-app.js)가 고른다(DATA_RELAY_REPOS)
let _atisRelayCache = null;   // { ts, data }
// 수집 상태(13-ops) — ATIS · METAR · TAF 는 10분마다 모은다(skydata atis · wx). 2시간(열두 번) 넘게 새것이 없으면 멈춘 것
// (GitHub 예약이 한두 시간 늦는 일이 있어 그보다 짧게 잡지 않는다)
appOn('data:collect', () => [
  { name: 'METAR 중계', gen: _metarRelay.gen || null, maxH: 2 },
  { name: 'TAF 중계', gen: _tafRelay.gen || null, maxH: 2 },
  { name: 'ATIS 중계', gen: _atisRelayCache && _atisRelayCache.data ? Date.parse(_atisRelayCache.data.generated || '') : null, maxH: 2 },
]);
async function _atisRelay(icao, sig) {
  let data = _atisRelayCache && Date.now() - _atisRelayCache.ts < ATIS_RELAY_TTL_MS ? _atisRelayCache.data : null;
  if (!data) {
    try { data = (await relayJson('atis-data', 'atis.json', { ms: 5000, sig })).j; }
    catch (e) { if (e instanceof SyntaxError) appErr('ATIS 중계', e); throw e; }
    _atisRelayCache = { ts: Date.now(), data };
  }
  const up = String(icao).toUpperCase();
  const list = (data && data.airports && data.airports[up]) || [];
  const out = (Array.isArray(list) ? list : []).map(d => {
    const text = String((d && d.text) || '').replace(/\s+/g, ' ').trim();
    const st = d && d.collected ? Date.parse(d.collected) : NaN;
    const meta = _atisMeta(text);
    return { src: 'ATIS.guru', type: String((d && d.type) || meta.type), code: String((d && d.code) || meta.code),
             time: String((d && d.time) || meta.time), text,
             ageMs: isFinite(st) ? Math.max(0, Date.now() - st) : null };
  }).filter(d => d.text.length >= 30);
  if (!out.length) {
    // 왜 없는지를 창에 적을 수 있게 수집기가 남긴 상태를 실어 보낸다
    const e = new Error('no relay atis');
    e.why = String((data && data.status && data.status[up]) || 'none');
    e.gen = data && data.generated ? Date.parse(data.generated) : NaN;
    throw e;
  }
  return out;
}

// 원문이 없을 때 창 아래에 적는 까닭 — "왜 안 나오지" 를 사용자도 알 수 있게
function _atisWhyTxt(err) {
  if (!err) return '';
  const ago = isFinite(err.gen) ? Math.max(0, Math.floor((Date.now() - err.gen) / 6e4)) : null;
  const when = ago === null ? '' : ` · 확인 ${ago < 60 ? ago + '분' : Math.floor(ago / 60) + '시간'} 전`;
  if (err.why) {
    if (err.why === 'none') return `수집 서버: atis.guru 에 이 공항의 최근 원문 없음${when}`;
    return `수집 서버: atis.guru 조회 실패 (${err.why})${when}`;
  }
  if (/HTTP 404/.test(err.message || '')) return '수집 서버: 아직 수집 자료가 없습니다(첫 수집 전)';
  return `수집 서버에 닿지 못했습니다 (${err.message || err})`;
}

// ② 페이지를 CORS 프록시로 직접 받는다(①이 없거나 늦을 때의 예비)
async function _atisGuru(icao, sig) {
  const body = await _wxGet(`https://atis.guru/atis/${encodeURIComponent(icao)}`, sig,
                            { html: true, ms: 6000 });
  const out = _parseAtisGuru(body, icao);
  if (!out.length) throw new Error('no atis.guru');
  return out;
}

// 발표 시각(HHMMZ) → 몇 분 전인가. 날짜가 없으므로 24시간 안쪽으로만 셈한다
function _atisAgeMin(d) {
  if (d && typeof d.ageMs === 'number') return Math.floor(d.ageMs / 6e4);
  const m = d && String(d.time || '').match(/^(\d\d)(\d\d)Z$/);
  if (!m) return null;
  const now = new Date();
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (nowMin - (Number(m[1]) * 60 + Number(m[2])) + 1440) % 1440;
}

// AIP 자료의 'VOR/ATIS' 칸에는 VOR 주파수 뒤 괄호에 ATIS 주파수가
// (VHF / UHF) 로 붙어 있다 — 김포 126.4 · 제주 126.8 · 인천 128.65 ·
// 대구 127.65 로 공시값과 같다. 다만 같은 괄호 자리에 VOR 식별부호(KIP)나
// TACAN 채널(CH 102X)도 들어오므로, 통신(VHF) 대역인 수만 ATIS 로 본다.
function atisFreqOf(icao) {
  try {
    const i = (typeof _afldIndexOf === 'function') ? _afldIndexOf(icao) : -1;
    if (i < 0 || typeof AIRFIELD_INFO === 'undefined') return [];
    const src = String((AIRFIELD_INFO[i] || {}).vor || '');
    const out = [];
    (src.match(/\([^)]*\)/g) || []).forEach(g => {
      (g.match(/\b1(?:1[89]|2\d|3[0-6])\.\d{1,3}\b/g) || []).forEach(f => {
        if (!out.includes(f)) out.push(f);
      });
    });
    return out;
  } catch (e) { return []; }
}

// Regex-based METAR parser — works on raw METAR string
function _parseMetar(raw) {
  const p = { time:'---', wind:'---', vis:'---', wx:'', sky:[], temp:'---', qnh:'---' };

  // Time: DDHHmmZ
  const tm = raw.match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
  if (tm) p.time = `${tm[1]}일 ${tm[2]}:${tm[3]}Z`;

  // Wind: VRB or 3-digit dir, 2-3 digit speed, optional gust, KT or MPS
  const wm = raw.match(/\b(VRB|\d{3})(\d{2,3})(G(\d{2,3}))?(KT|MPS)\b/);
  if (wm) {
    const dir = wm[1] === 'VRB' ? 'VRB' : wm[1] + '°';
    p.wind = `${dir} ${wm[2]}${wm[5]}${wm[4] ? ' G' + wm[4] + wm[5] : ''}`;
  }

  // CAVOK
  if (/\bCAVOK\b/.test(raw)) {
    p.vis = 'CAVOK (>10km, 무구름, 기상현상 없음)';
    p.sky = ['CAVOK'];
  } else {
    // Metric visibility: 4-digit (meters)
    const vm = raw.match(/\b(9999|\d{4})\b/);
    if (vm) {
      const m = parseInt(vm[1]);
      p.vis = m >= 9999 ? '10km 이상' : `${m}m`;
    }
    // SM visibility (US format)
    const sm = raw.match(/\b(\d+(?:\/\d+)?)\s*SM\b/);
    if (sm) p.vis = `${sm[1]}SM (${(parseFloat(sm[1]) * 1.852).toFixed(1)}km)`;

    // Present weather (simplified: tokens between vis and clouds)
    const wxM = raw.match(/\b([-+]?(?:VC)?(?:MI|BC|PR|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|FG|BR|SA|DU|HZ|FU|PY|VA|PO|SQ|FC|SS|DS)+)\b/g);
    if (wxM) p.wx = wxM.join(' ');

    // Cloud layers: FEW/SCT/BKN/OVC + 3-digit height + optional CB/TCU
    const skRe = /\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?\b/g;
    let sk;
    while ((sk = skRe.exec(raw)) !== null)
      p.sky.push(`${sk[1]} ${parseInt(sk[2]) * 100}ft${sk[3] ? ' ' + sk[3] : ''}`);
    if (!p.sky.length && /\b(SKC|CLR|NSC|NCD)\b/.test(raw)) p.sky.push('Clear');
  }

  // 기온 · 이슬점 · QNH — 20-wx metarTempQnh 한 곳에서 읽는다(밀도고도 · 브리핑과 같은 값).
  // 낱말 하나가 통째로 ##/## 꼴일 때만 — 종전에는 1/2SM 시정을 기온 1 · 이슬점 2 로 읽었다.
  const tq = metarTempQnh(raw);
  if (tq.t != null) {
    p.temp = `${uTemp(tq.t)} / DP ${tq.dp != null ? uTemp(tq.dp) : '---'}`;
    // PFD OAT 계산용 지면 온도 갱신(가장 최근 조회한 METAR 기준).
    // 받은 시각도 남긴다 — 자료가 아예 없는 것과 15°C 인 것을 구분해야 한다.
    _oatSurfaceC = tq.t;
    _oatSurfaceAt = Date.now();
  }
  const qm = raw.match(/\bQ(\d{4})\b/), am = !qm && raw.match(/\bA(\d{4})\b/);
  if (qm) p.qnh = `Q${qm[1]} hPa`;
  else if (am) p.qnh = `${(+am[1] / 100).toFixed(2)} inHg (≈${Math.round(tq.qnh)} hPa)`;

  return p;
}

// meta — metarGet 의 { src, obsMs, stale, official } (있으면 출처 · 관측 나이를 적는다)
function renderWxMetar(text, el, icao, meta) {
  // text may contain multiple METARs (one per line) — use the most recent
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(l => l.length > 5);
  const raw = lines[0] || '';
  const obsMs = meta && meta.obsMs || metarObsMs(raw);
  const stale = meta ? !!meta.stale : metarStale(obsMs);
  // 오래된 관측으로 PFD 바깥 기온(OAT)을 바꾸지 않는다
  const keepOat = [_oatSurfaceC, _oatSurfaceAt];
  const p = _parseMetar(raw);
  if (stale) { _oatSurfaceC = keepOat[0]; _oatSurfaceAt = keepOat[1]; }

  const ROW = (lbl, val, clr) =>
    `<div style="display:grid;grid-template-columns:60px 1fr;gap:4px;margin-bottom:4px;">` +
    `<span style="color:var(--c-text-3);font-size:18px;">${lbl}</span>` +
    `<span style="color:${clr || '#cccccc'};font-size:18px;">${val}</span></div>`;

  el.innerHTML =
    `<div style="color:#00ff88;font-size:20px;font-weight:bold;margin-bottom:5px;letter-spacing:0.5px;">${escHtml(icao)} — METAR</div>` +
    `<div style="font-size:14px;margin-bottom:5px;">${metarSrcHtml(Object.assign({ src: meta && meta.src || '알 수 없음' }, meta || {}, { obsMs, stale }))}</div>` +
    (stale ? `<div style="color:#ff8a65;font-size:15px;margin-bottom:6px;">⚠ ${escHtml(metarAgeTxt(obsMs))} — 지금 기상이 아닐 수 있습니다</div>` : '') +
    `<div style="color:#559955;font-size:16px;margin-bottom:8px;word-break:break-all;line-height:1.6;border-left:2px solid #1a3a1a;padding-left:5px;">${escHtml(raw)}</div>` +
    ROW('TIME', p.time) +
    ROW('WIND', p.wind) +
    ROW('VIS',  p.vis) +
    (p.wx ? ROW('WX', p.wx, '#ffaa44') : '') +
    ROW('SKY',  p.sky.join('  ') || '---') +
    ROW('TEMP', p.temp) +
    ROW('QNH',  p.qnh, '#66ccff') +
    (lines.length > 1
      ? `<div style="color:var(--c-text-3);font-size:16px;margin-top:5px;">+ ${lines.length - 1}건 추가 관측</div>`
      : '');
}

init();

// ── Service Worker 등록 (PWA 오프라인 지원) ──
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .catch(err => console.warn('SW 등록 실패:', err));
  });
}
