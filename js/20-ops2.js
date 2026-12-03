// ══════════════════════════════════════════════════════════════════
//  20-ops2 — 새 버전 알림 · 바뀐 내용 · 주기 점검 알림 · 위치 보고 · 로그북 야간·최근 경험
//            · 비행 도우미(새 기능 모음 화면)
// ══════════════════════════════════════════════════════════════════
const _o2P2 = n => String(n).padStart(2, '0');
const _o2Hm = ms => { const d = new Date(ms); return `${_o2P2(d.getHours())}:${_o2P2(d.getMinutes())}`; };
const _o2Get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const _o2Set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { _swallow(e); } };
const _o2Flying = () => { try { return (typeof gpsMode !== 'undefined' && gpsMode && _flGsKt() > 30) || (typeof ftCurrent === 'function' && !!ftCurrent()); } catch (e) { return false; } };

// ══════════════════════════════════════════════════════════════════
//  3. 새 버전 알림 · 바뀐 내용
// ══════════════════════════════════════════════════════════════════
// 서비스 워커가 새 파일을 받아 바뀌면(controllerchange) 띠를 띄운다 — 지금 화면은 옛 코드라
// 다시 열어야 새 기능이 돈다. 날고 있을 때는 '착륙한 뒤' 를 권한다.
// 새로 열리면 APP_CHANGES 의 맨 위가 본 적 없는 것일 때 한 번 '바뀐 내용' 을 보여 준다.
// 새 기능을 올릴 때 맨 위에 한 줄 묶음을 보탠다(id 는 겹치지 않게 — 날짜-순번).
const APP_CHANGES = [
  { id: '2026-12-03a', title: '지도 종류 — 항공도 · 해도', items: [
    '지도 단추(⋯ 더보기)를 누르면 일반 · 위성 · 항공도 · 해도 중에서 고릅니다(고른 것을 기억)',
    '항공도 — 옅은 바탕 + 국토교통부 공역(비행금지 · 비행제한 · 위험구역 · 관제권 · 초경량비행장치공역, VWorld)',
    '해도 — 해저 지형 바탕(Esri Ocean) + 항로표지 · 등부표(OpenSeaMap). 항해용 해도가 아닌 참고용',
    'openAIP · 국립해양조사원 전자해도 등은 키 · 주소를 넣어 겹침 층으로 직접 추가' ] },
  { id: '2026-12-02k', title: '지도 공급처 · 동의 · 경로 예보 · 동반 비행 · 설치형 앱', items: [
    '지도 공급처 고르기(설정 → 표시) — OpenStreetMap 공개 서버 · Esri 위성은 사용 조건상 보기만, 미리 받기는 VWorld · 계약한 공급처처럼 허락한 곳에서만',
    '처음 켤 때 동의(약관 · 개인정보 · 위치정보) — 동의 전에는 GPS 를 저절로 붙이지 않습니다. 설정 → 앱에서 보기 · 철회',
    '출발 시각 경로 예보(PLAN) — 지날 때의 바람 · 구름 · 시정 · 뇌우와 바람 반영 소요 시간',
    '동반 비행 위치 공유(설정 → 항법 보조) — 팀 QR 로 묶은 기기끼리 암호화해 서로의 위치를 지도에',
    '비행 다시 보기에 고도 · 속도 그래프 · 3D 보기',
    '항공기 · 선박이 많을 때 지도가 끊기지 않게(먼 것은 점으로)',
    '기기 점검(설정 → 앱) · 오류 보고(켰을 때만, 위치 · 숫자는 지우고)',
    '설치형 앱(안드로이드) 준비 — 화면이 꺼져도 위치 기록 · Wi-Fi ADS-B 수신기(GDL90)' ] },
  { id: '2026-12-02j', title: '인터넷 AIS — 키 없이 · 지도 출처 표기', items: [
    '주변 선박을 키 없이 받습니다 — Open Waters(열린 AIS 수신망 · AISHub 전 세계 육상 수신 포함, 출처 표기 함께). aisstream.io 는 새 키 발급이 막히고 브라우저 연결을 허용하지 않아 뺐습니다',
    '바다 · 지역에 따라 비어 있을 수 있습니다 — 하늘에서는 USB AIS 수신기가 가장 확실합니다',
    '지도 왼쪽 아래에 출처 표기 — OpenStreetMap(늘) · 위성 Esri · 지형 · 낙뢰(기상청) · 항공기 · 선박 자료(켰을 때)' ] },
  { id: '2026-12-02i', title: '수신기 · 주변 선박 · 화면 끄기(기록 계속)', items: [
    '주변 선박(AIS) — 지도에 위치 · 침로 · 속도, 교통 칩을 누르면 항공기 · 선박을 합친 가까운 순 목록',
    'USB 수신기 연결(설정 → 경보 → 수신기) — ADS-B(GDL90) · AIS(NMEA). 수신기 항공기는 1초마다 지도 · TRAFFIC 경고에',
    '인터넷 AIS — Open Waters(키 없음 · 열린 수신망)에서 둘레 약 30NM 선박을 받습니다',
    '⋯ 더보기 → 화면 끄기(기록 계속) — 검은 화면으로 두고 GPS · 기록 · 경보는 계속, 두 번 누르면 켜짐' ] },
  { id: '2026-12-02h', title: '정리 · 사용 안내 새로', items: [
    '사용 안내(설정 → 사용 안내 다시 보기)를 지금 앱에 맞게 새로 썼습니다 — 예전 시뮬레이터 · 체크리스트 · 조이스틱 설명을 걷었습니다',
    '비행계획 · CDU 에서 옆으로 밀기: PFD ↔ MAP ↔ CDU (PLAN 탭을 뺀 것에 맞춤)',
    '쓰이지 않던 화면 조각(예전 날씨 창 · REC 단추 모양 등)과 코드를 걷어 냈습니다' ] },
  { id: '2026-12-02g', title: '새 디자인(SkyCompass)', items: [
    '화면 전체를 새 디자인으로 — 짙은 남색 카드 · 둥근 모서리 · 한 벌의 글꼴과 간격',
    'CDU 홈 · 아래 단추 · 지도 버튼 · 시트 · 알림 · 대화상자를 같은 모양으로 맞췄습니다',
    '비행계획 지점 목록이 한 줄로 눌려 보이던 것을 고쳐, 화면 반 남짓까지 늘 보입니다',
    '앱 이름을 SkyCompass 로 통일했습니다' ] },
  { id: '2026-12-02f', title: '경로 위험 · 따라가기 · 랜드마크 · QR 동기화', items: [
    '선회 중이면 이대로 돌 때의 앞길을 지도에 초록 · 노랑 · 빨강으로 — 지형 · 장애물에 닿기 전 미리 알림',
    'PLAN 에 경로 위험 — 송전선 횡단 지점(지도에 ⚡)과 계획 고도 기준 500ft 미만 저고도 구간(지도에 빨간 띠)',
    '바람 급변 감지 — 몇 분 사이 바람이 크게 바뀌면 난류 · 윈드시어 주의 알림',
    '비행계획 → "도로 · 강 따라가기" — 구간을 고속도로 · 강 · 철길을 따라가는 지점들로 바꿉니다',
    '지도에 IC · 저수지 · 댐 · 다리 · 도시 이름을 또렷하게(레이어에서 끄기)',
    '설정 → QR 동기화 — 요청 QR 을 다른 기기로 비추면 그 기기의 설정 · 포인트 · 트랙 · 비행계획을 골라 받습니다' ] },
  { id: '2026-12-02e', title: '시작 화면', items: [
    '앱을 열면 SkyCompass 시작 화면 — START 를 누르면 앱으로 들어갑니다',
    '설정 → 앱에서 시작 화면을 끌 수 있습니다(받은 링크 · 바로가기로 열 때는 건너뜁니다)' ] },
  { id: '2026-12-02d', title: 'TAWS · 경로 단면 · 비행 요약 · 기록부 PDF', items: [
    '지도 레이어에 TAWS 단추 — 내 고도 기준 지형 색칠(빨강 · 노랑) 또는 지형 높이 색',
    '경로 단면 크게 — 지형 · 장애물 · 공역 바닥/천장, 손가락으로 짚어 읽기(T-CUT 의 "크게" · PLAN)',
    'ATIS 를 열면 맨 위에 정보 부호 · 활주로 · 바람 · QNH 를 큰 글씨로',
    '비행 종료 뒤 비행 요약 카드(그림 · 글 공유), 이·착륙 기록부 PDF(월별)',
    '글자 · 대비 묶음(기본 · 크게 · 햇빛 · 야간), 기기 성능 진단, 새 기능 둘러보기' ] },
  { id: '2026-12-02c', title: 'QR 로 주고받기', items: [
    '비행계획 · 포인트 폴더 · 트랙 폴더를 QR 로 — 인터넷 · 같은 와이파이 없이도',
    '큰 폴더는 QR 여러 장이 차례로 넘어가고, 받는 쪽은 순서와 상관없이 비추면 모입니다',
    'QR 그림을 카톡으로 보내면 받는 쪽은 "사진에서 읽기"로',
    '"QR · 링크로 받기" — 카메라 · 사진 · 받은 링크 붙여 넣기(카톡 안 브라우저 대신 이 앱에 바로)' ] },
  { id: '2026-12-02b', title: '정리 · 절전 · 공유', items: [
    'REC 단추를 비행 시작에 합쳤습니다 — 지도 ⋯ 더 보기와 PFD 조작부의 "비행 시작/종료"',
    'PLAN 탭을 없앴습니다 — 비행계획은 CDU 홈의 "비행계획" 단추로',
    '체크리스트(기종 전용)와 지도의 WX 단추(공항 기호로 METAR/TAF)를 뺐습니다',
    '배터리 — 계기 그리기를 필요할 때만, 항적 저장을 덜 자주, 절전 모드(배터리 30% 이하 자동), 착륙 뒤 GPS 끄기 권유',
    '포인트 · 트랙 폴더를 링크 · GPX 로 공유(이름 · 모양까지), 파일로 폴더 가져오기',
    '비행계획 공유 — 링크 · GPX · 글 · QR',
    '트랙 파일을 열어 비행계획으로(녹화 항적은 웨이포인트 몇십 개로 줄이고 원래 선은 지도에 함께)' ] },
  { id: '2026-12-02a', title: '기상 · 교통 · 비상 · 오프라인 보강', items: [
    '지도 레이어에 기상 레이더 · 낙뢰 · SIGMET · 주변 항공기(ADS-B) · 드론·초경량 비행구역 · 경로 비상 착륙 후보',
    'PLAN 기상 줄에 활주로별 정풍 · 측풍과 밀도고도(높으면 호버 성능 확인)',
    '브리핑에 SIGMET · 밀도고도 · 비상 착륙 후보가 없는 구간 · 최근 경험',
    '비행 도우미 — 주기 점검 알림 · 위치 보고 보내기 · 받아 둔 지도 관리 · 3D 경로 미리 날기',
    '이·착륙 기록에 야간 시간 · 최근 90일 이·착륙 경험, 차트에 ★ 즐겨찾기와 기기 보관 확인',
    '새 버전이 오면 띠로 알리고, 다시 열면 바뀐 내용을 한 번 보여 줍니다' ] },
  { id: '2026-12-01a', title: 'NOTAM 단추 하나로', items: ['국내 유효 NOTAM 을 2시간마다 모아 지도에 바로 그립니다 · 기간 거르기 · 오프라인 대비'] },
  { id: '2026-11-30a', title: '포인트 기호 모음', items: ['가민 스타일 · 기본 포인트 기호 346개 · GPX 기호 이름 주고받기'] },
  { id: '2026-11-29a', title: '디자인 20가지', items: ['제목 · 단추 한국어 · 햇빛 모드 · 밝기 · ＋/− · 레이어 묶음 · 즐겨찾기 · 내 기체 · 처음 설정 · 탭 아래로'] },
  { id: '2026-11-28a', title: '편의성 20가지', items: ['GPS 상태 흐림 · 비행 시작 단추 · PLAN 빠른 검색 · 설정 검색 · RNP 단추 하나'] },
];
const CHG_KEY = 'chgSeen';
let chgForce = false;     // 검사용 — 자동화 브라우저에서도 띄운다
function whatsNewList(seen) {
  const i = APP_CHANGES.findIndex(c => c.id === seen);
  return i < 0 ? APP_CHANGES.slice(0, 1) : APP_CHANGES.slice(0, i);
}
function whatsNewHtml(list) {
  return list.map(c => `<div class="wn-sec"><div class="wn-h">${escHtml(c.title)} <small>${escHtml(c.id.slice(0, 10))}</small></div>` +
    `<ul>${c.items.map(x => `<li>${escHtml(x)}</li>`).join('')}</ul></div>`).join('') +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn primary block" ${act('uiSheetClose')}>확인</div></div>`;
}
function whatsNewOpen(all) {
  const list = all === true ? APP_CHANGES : whatsNewList(_o2Get(CHG_KEY, ''));
  uiSheetOpen('whatsnew', '바뀐 내용', whatsNewHtml(list.length ? list : APP_CHANGES.slice(0, 1)));
  _o2Set(CHG_KEY, APP_CHANGES[0].id);
}
function whatsNewCheck() {
  const seen = _o2Get(CHG_KEY, null);
  if (seen === APP_CHANGES[0].id) return false;
  // 처음 쓰는 기기에는 띄우지 않는다(처음 설정이 먼저다) — 본 것으로만 적는다
  let fresh = seen == null;
  try { fresh = fresh && !localStorage.getItem('fplSave') && !localStorage.getItem('dsSetupDone'); } catch (e) { _swallow(e); }
  if (fresh) { _o2Set(CHG_KEY, APP_CHANGES[0].id); return false; }
  if (navigator.webdriver && !chgForce) return false;
  if (_o2Flying()) return false;              // 날 때는 가리지 않는다 — 다음에 열 때
  whatsNewOpen();
  return true;
}
setTimeout(() => { try { whatsNewCheck(); } catch (e) { _swallow(e); } }, 2500);

let _updShown = false;
function appUpdateReady() {
  if (_updShown) return;
  _updShown = true;
  const bar = document.createElement('div');
  bar.id = 'upd-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `${icon('download', 's')}<span>${_o2Flying() ? '새 버전을 받았습니다 — 착륙한 뒤 다시 여세요' : '새 버전을 받았습니다 — 다시 열면 적용됩니다'}</span>` +
    `<button data-act="appUpdateReload">다시 열기</button><button class="x" data-act="appUpdateLater" aria-label="나중에">${icon('x', 's')}</button>`;
  document.body.appendChild(bar);
}
function appUpdateReload() { try { location.reload(); } catch (e) { _swallow(e); } }
function appUpdateLater() { const b = document.getElementById('upd-bar'); if (b) b.remove(); }
(function swWatch() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) appUpdateReady(); });
  navigator.serviceWorker.ready.then(reg => { window._swReg = reg; }).catch(_swallow);
  // 오래 켜 둔 화면도 새 버전을 알아채게 — 30분마다 한 번 묻는다
  appEvery('swUpdate', 30 * 60e3, () => { if (navigator.onLine !== false && window._swReg) window._swReg.update().catch(() => {}); });
})();

// ══════════════════════════════════════════════════════════════════
//  13. 주기 점검 알림
// ══════════════════════════════════════════════════════════════════
// 비행이 시작되면(비행 시작 단추 · 자동 이륙 기록) 시계를 돌려, 항목마다 정해 둔 간격으로
// 알림 · 목소리 · 진동을 낸다. 비행이 끝나면 멈춘다.
const RM_DEF = [
  { id: 'eng', name: '연료 · 엔진 계기 점검', min: 30, on: true },
  { id: 'tank', name: '연료 탱크 전환', min: 60, on: false },
  { id: 'pos', name: '위치 보고', min: 20, on: false },
  { id: 'wx', name: '기상 다시 확인', min: 60, on: false },
];
const RM_MIN = 5, RM_MAX = 180, RM_STEP = 5;
function rmList() { const a = _o2Get('rmList', null); return Array.isArray(a) && a.length ? a : RM_DEF.map(x => Object.assign({}, x)); }
function _rmSave(a) { _o2Set('rmList', a); }
function rmState() { return _o2Get('rmRun', null); }            // { start, fired:{id:k} }
let rmAuto = _o2Get('rmAuto', true) !== false;
function rmStart(at) {
  _o2Set('rmRun', { start: at || Date.now(), fired: {} });
  if (window.currentMode === 'REMIND') switchMode('REMIND');
}
function rmStop() { try { localStorage.removeItem('rmRun'); } catch (e) { _swallow(e); } if (window.currentMode === 'REMIND') switchMode('REMIND'); }
function rmToggleRun() { if (rmState()) { rmStop(); uiToast('주기 점검 알림을 멈췄습니다'); } else { rmStart(); uiToast('주기 점검 알림을 시작했습니다'); } }
function rmNext(it, st, now) {
  if (!st || !it.on) return null;
  const per = it.min * 60000, k = Math.floor(((now || Date.now()) - st.start) / per) + 1;
  return st.start + k * per;
}
function rmFire(it) {
  const pos = it.id === 'pos';
  uiToast(`${it.name} — ${_o2Hm(Date.now())}`, 'warn', 15000, { action: { label: pos ? '보고 열기' : '확인', fn: () => { if (pos) posReportOpen(); } } });
  try { voiceSay(it.name + '.', 'rm-' + it.id, 60000); } catch (e) { _swallow(e); }
  try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) { _swallow(e); }
  appEmit('remind:fire', it);
}
let _rmWasFlying = false;
function rmTick(nowMs) {
  const now = nowMs || Date.now();
  // 저절로 시작 · 멈춤 — 비행 시작 단추나 이륙 기록을 따른다
  const fl = (typeof uxFlightOn !== 'undefined' && uxFlightOn) || (typeof ftCurrent === 'function' && !!ftCurrent());
  if (rmAuto && fl && !_rmWasFlying && !rmState()) { const c = typeof ftCurrent === 'function' ? ftCurrent() : null; rmStart(c && c.off ? c.off : now); }
  if (rmAuto && !fl && _rmWasFlying && rmState()) rmStop();
  _rmWasFlying = fl;
  const st = rmState();
  if (!st) return;
  let dirty = false;
  rmList().forEach(it => {
    if (!it.on) return;
    const k = Math.floor((now - st.start) / (it.min * 60000));
    if (k >= 1 && (st.fired[it.id] || 0) < k) { st.fired[it.id] = k; dirty = true; rmFire(it); }
  });
  if (dirty) _o2Set('rmRun', st);
}
appEvery('remind', 1000, rmTick);
function rmSet(id, key, val) {
  const a = rmList(), it = a.find(x => x.id === id);
  if (!it) return;
  if (key === 'on') it.on = !it.on;
  if (key === 'min') it.min = Math.max(RM_MIN, Math.min(RM_MAX, it.min + (+val) * RM_STEP));
  _rmSave(a);
  if (window.currentMode === 'REMIND') switchMode('REMIND');
}
async function rmAdd() {
  const v = await uiPrompt('새 알림 — 이름 / 간격(분)\n예: 산소 점검 / 15', '');
  if (!v) return;
  const [name, min] = String(v).split('/').map(s => s.trim());
  if (!name) return;
  const a = rmList();
  a.push({ id: 'u' + Date.now().toString(36), name: name.slice(0, 30), min: Math.max(RM_MIN, Math.min(RM_MAX, Math.round(+min || 30))), on: true, user: true });
  _rmSave(a); switchMode('REMIND');
}
function rmDelete(id) { _rmSave(rmList().filter(x => x.id !== id)); switchMode('REMIND'); }
function rmAutoToggle() { rmAuto = !rmAuto; _o2Set('rmAuto', rmAuto); if (window.currentMode === 'REMIND') switchMode('REMIND'); }
function renderRemindScreen(container, footer, title) {
  title.innerText = '주기 점검 알림';
  const st = rmState(), now = Date.now();
  const mm = ms => { const m = Math.max(0, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
  container.innerHTML =
    `<div class="rm-top ${st ? 'on' : ''}"><b>${st ? `돌고 있음 · ${_o2Hm(st.start)} 부터` : '멈춰 있음'}</b>` +
      `<div ${act('rmToggleRun')} class="ui-btn sm ${st ? '' : 'primary'}">${st ? '멈추기' : '지금 시작'}</div></div>` +
    `<div class="rm-auto" ${act('rmAutoToggle')}><span class="rm-chk${rmAuto ? ' on' : ''}"></span>비행이 시작되면 저절로 시작 · 끝나면 멈춤</div>` +
    rmList().map(it => {
      const nx = rmNext(it, st, now);
      return `<div class="rm-row${it.on ? '' : ' off'}" data-rm="${escHtml(it.id)}">` +
        `<span class="rm-chk${it.on ? ' on' : ''}" ${act('rmSet', it.id, 'on')} role="switch" aria-checked="${it.on}"></span>` +
        `<span class="rm-n"><b>${escHtml(it.name)}</b><small>${nx ? `다음 ${_o2Hm(nx)} (${mm(nx - now)} 뒤)` : it.on ? '시작하면 돕니다' : '꺼짐'}</small></span>` +
        `<span class="rm-step"><span class="ui-btn sm" ${act('rmSet', it.id, 'min', -1)} aria-label="줄이기">−</span><b>${it.min}분</b><span class="ui-btn sm" ${act('rmSet', it.id, 'min', 1)} aria-label="늘리기">＋</span></span>` +
        (it.user ? `<span class="ui-btn sm" ${act('rmDelete', it.id)} aria-label="지우기">${icon('x', 's')}</span>` : '') + `</div>`;
    }).join('') +
    `<div class="ui-btns" style="margin-top:6px;"><div ${act('rmAdd')} class="ui-btn block sm">＋ 알림 보태기</div>` +
      `<div ${act('posReportOpen')} class="ui-btn block sm">위치 보고 열기</div></div>` +
    `<div class="rm-note">알림은 화면 위 띠 · 목소리(설정의 음성 안내) · 진동으로 옵니다. 앱이 화면에 떠 있어야 울립니다.</div>`;
  footer.innerHTML = cduFooter("switchMode('XTRA')");
}
CDU_SCREENS.REMIND = renderRemindScreen;

// ══════════════════════════════════════════════════════════════════
//  15. 위치 보고 보내기
// ══════════════════════════════════════════════════════════════════
// 지금 위치 · 기준 공항에서의 방위·거리 · 고도 · 다음 지점과 예정 시각 · 목적지 도착 예정 ·
// 남은 연료를 한 덩어리 글로. 공유(카카오톡 · 문자 …) · 복사 · 문자 앱.
function posReportInfo() {
  const e = emergencyInfo();
  const ref = e.ref || (e.apt ? { icao: e.apt.icao, name: e.apt.name, d: e.apt.d, radial: toMag(bearing(e.apt.lat, e.apt.lon, S.lat, S.lon)),
    dir: EM_DIR8[Math.round(normA(bearing(e.apt.lat, e.apt.lon, S.lat, S.lon)) / 45) % 8] } : null);
  const o = { e, ref, ac: '', next: null, dest: null, fuel: null };
  try { const a = dsAircraft(); o.ac = a.name || ''; } catch (er) { _swallow(er); }
  try {
    if (S.wps.length) {
      const LT = fpLegTimes(), i = S.awp >= 0 ? S.awp : 0, w = S.wps[i], r = LT.rows[i];
      if (w && r && r.etaMs) o.next = { ident: w.ident, eta: r.etaMs, nm: r.toNm };
      const last = S.wps[S.wps.length - 1];
      if (S.wps.length > 1 && LT.etaEnd) o.dest = { ident: last.ident, eta: LT.etaEnd, nm: LT.toEndNm };
      if (LT.fuel && LT.fuelEnd != null) o.fuel = { end: Math.round(LT.fuelEnd), unit: LT.fuel.unit || '' };
    }
  } catch (er) { _swallow(er); }
  return o;
}
function posReportText(o) {
  const x = o || posReportInfo(), e = x.e, f3 = v => String(Math.round(normA(v)) || 360).padStart(3, '0');
  const L = [`[위치 보고] ${_o2Hm(e.at)}${x.ac ? ' · ' + x.ac : ''}`];
  if (x.ref) L.push(`${x.ref.icao}(${x.ref.name}) 기준 ${f3(x.ref.radial)}° ${x.ref.d.toFixed(1)}NM — ${x.ref.dir}쪽`);
  L.push(`좌표 ${e.dms}`);
  L.push(`고도 ${e.altFt.toLocaleString()}ft · GS ${e.gs}kt${e.trk != null ? ' · 기수 ' + f3(e.trk) + '°' : ''}`);
  if (x.next) L.push(`다음 ${x.next.ident} ${_o2Hm(x.next.eta)} (${x.next.nm.toFixed(0)}NM)`);
  if (x.dest && (!x.next || x.dest.ident !== x.next.ident)) L.push(`목적지 ${x.dest.ident} 도착 예정 ${_o2Hm(x.dest.eta)}`);
  if (x.fuel) L.push(`도착 시 연료 ${x.fuel.end}${x.fuel.unit}`);
  return L.join('\n');
}
function posReportOpen() {
  const t = posReportText();
  uiSheetOpen('posrep', '위치 보고', `<pre class="pr-txt" id="pr-txt">${escHtml(t)}</pre>` +
    `<div class="ui-btns">${navigator.share ? `<div class="ui-btn primary block" ${act('posReportShare')}>공유(카톡 · 문자 …)</div>` : ''}` +
    `<div class="ui-btn block" ${act('posReportCopy')}>복사</div><a class="ui-btn block" id="pr-sms" href="sms:?&body=${encodeURIComponent(t)}">문자</a></div>` +
    `<div class="rm-note">운항관리 · 가족에게 보낼 때 씁니다. 관제 보고는 무선으로 하십시오. 기준 공항은 비상 화면에서 고릅니다.</div>`);
  return t;
}
function posReportShare() { const t = posReportText(); try { navigator.share({ title: '위치 보고', text: t }).catch(() => {}); } catch (e) { _swallow(e); } }
async function posReportCopy() {
  const t = posReportText();
  try { await navigator.clipboard.writeText(t); uiToast('위치 보고를 복사했습니다'); } catch (e) { uiAlert(t); }
}

// ══════════════════════════════════════════════════════════════════
//  17. 로그북 — 야간 시간 · 이·착륙 횟수 · 최근 경험
// ══════════════════════════════════════════════════════════════════
// 이·착륙 기록(13-ops ftLog)마다 야간 비행 시간과 야간 착륙을 계산한다.
//   야간 기준: '일몰 ~ 일출'(국내 법령의 야간) 또는 '시민박명 끝 ~ 시작'
// 최근 경험: 최근 90일 이·착륙 3회(야간 3회). 법령 · 회사 기준과 맞는지는 직접 확인한다.
const CUR_DAYS = 90, CUR_N = 3;
let nightRule = _o2Get('nightRule', 'sun') === 'civil' ? 'civil' : 'sun';
function _ftPlaceLL(p) {
  const a = AIRPORTS_KR.find(x => x.icao === p);
  if (a) return [a.lat, a.lon];
  const m = String(p || '').match(/^(-?\d+\.\d+),(-?\d+\.\d+)$/);
  return m ? [+m[1], +m[2]] : [36.5, 127.8];
}
// [t0, t1] 안에서 밤인 시간(분) — 해 뜨고 지는 때를 앞뒤 하루씩 모아 훑는다
function nightMinutes(t0, t1, lat, lon, rule) {
  if (!(t1 > t0)) return 0;
  const ev = [];
  for (let d = -1; d <= Math.ceil((t1 - t0) / 86400e3) + 1; d++) {
    let st = null; try { st = _sunTimes(lat, lon, new Date(t0 + d * 86400e3)); } catch (e) { _swallow(e); }
    if (!st) continue;
    const up = rule === 'civil' ? st.dawn : st.rise, dn = rule === 'civil' ? st.dusk : st.set;
    if (up) ev.push({ t: up.getTime(), night: false });
    if (dn) ev.push({ t: dn.getTime(), night: true });
  }
  ev.sort((a, b) => a.t - b.t);
  if (!ev.length) return 0;
  let cur = ev.filter(x => x.t <= t0).pop(), night = cur ? cur.night : !ev[0].night, t = t0, sum = 0;
  ev.filter(x => x.t > t0 && x.t < t1).forEach(x => { if (night) sum += x.t - t; t = x.t; night = x.night; });
  if (night) sum += t1 - t;
  return Math.round(sum / 60000);
}
function isNightAt(t, lat, lon, rule) { return nightMinutes(t - 60000, t, lat, lon, rule) >= 1; }
function ftNight(r) {
  const [la, lo] = _ftPlaceLL(r.from), [lb, lob] = _ftPlaceLL(r.to);
  const ldg = Number.isFinite(r.ldg) ? r.ldg : 1;
  return { min: nightMinutes(r.off, r.on, (la + lb) / 2, (lo + lob) / 2, nightRule), ldg, nightLdg: isNightAt(r.on, lb, lob, nightRule) ? ldg : 0 };
}
// 최근 경험 — { n, nNight, ok, okNight, until, untilNight }
function currencyCalc(list, now) {
  const t = now || Date.now(), from = t - CUR_DAYS * 86400e3;
  const ldgs = [], night = [];
  (list || ftLog()).forEach(r => {
    if (!(r.on >= from)) return;
    const n = ftNight(r);
    for (let k = 0; k < n.ldg; k++) ldgs.push(r.on);
    for (let k = 0; k < n.nightLdg; k++) night.push(r.on);
  });
  const until = a => { const s = a.slice().sort((x, y) => y - x); return s.length >= CUR_N ? s[CUR_N - 1] + CUR_DAYS * 86400e3 : null; };
  return { n: ldgs.length, nNight: night.length, ok: ldgs.length >= CUR_N, okNight: night.length >= CUR_N, until: until(ldgs), untilNight: until(night) };
}
function _curHtml(c) {
  const d = ms => { const x = new Date(ms); return `${x.getMonth() + 1}/${x.getDate()}`; };
  const cell = (ok, n, lab, until) => `<div class="cur-c ${ok ? 'ok' : 'bad'}"><b>${n}/${CUR_N}</b><span>${lab}</span><small>${ok ? `${d(until)}까지` : '부족'}</small></div>`;
  return `<div class="cur-box" id="cur-box"><div class="cur-h">최근 ${CUR_DAYS}일 경험 <small>야간 기준: ${nightRule === 'civil' ? '시민박명' : '일몰~일출'} · <u ${act('nightRuleToggle')}>바꾸기</u></small></div>` +
    `<div class="cur-g">${cell(c.ok, c.n, '이·착륙', c.until)}${cell(c.okNight, c.nNight, '야간 착륙', c.untilNight)}</div>` +
    (!c.ok || !c.okNight ? `<div class="cur-w">${!c.ok ? `이·착륙 ${CUR_N - c.n}회 더 필요` : ''}${!c.ok && !c.okNight ? ' · ' : ''}${!c.okNight ? `야간 착륙 ${CUR_N - c.nNight}회 더 필요(야간 비행 전)` : ''} — 법령 · 회사 기준을 확인하세요</div>` : '') + `</div>`;
}
function nightRuleToggle() {
  nightRule = nightRule === 'civil' ? 'sun' : 'civil';
  _o2Set('nightRule', nightRule);
  if (window.currentMode === 'FTIMES') switchMode('FTIMES');
}
function ftLdgAdd(id, n) {
  const a = ftLog(), r = a.find(x => x.id === +id);
  if (!r) return;
  r.ldg = Math.max(1, Math.min(50, (Number.isFinite(r.ldg) ? r.ldg : 1) + (+n || 1)));
  _ftSave(a);
  if (window.currentMode === 'FTIMES') switchMode('FTIMES');
}
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'FTIMES') return;
  const a = ftLog();
  const sum = container.querySelector('.ft-sum');
  if (sum) {
    const nm = a.reduce((s, r) => s + ftNight(r).min, 0);
    sum.insertAdjacentHTML('beforeend', `<div><b>${(nm / 60).toFixed(1)}</b><span>야간(h)</span></div>`);
    sum.insertAdjacentHTML('afterend', _curHtml(currencyCalc(a)));
  }
  container.querySelectorAll('.ft-row').forEach((row, i) => {
    const r = a[i];
    if (!r) return;
    const n = ftNight(r);
    const m = row.querySelector('.ft-m span');
    if (m) m.insertAdjacentHTML('beforeend', ` · 착륙 ${n.ldg}${n.min ? ` · 야간 ${_opDur(n.min)}` : ''}${n.nightLdg ? ' (야간 착륙)' : ''}`);
    const d = row.querySelector('.ft-d');
    if (d) d.insertAdjacentHTML('afterend', `<div ${act('ftLdgAdd', r.id, 1)} class="ui-btn sm" title="같은 비행의 착륙(연습 이·착륙) 보태기">＋착륙</div>`);
  });
});
// CSV 에 야간 · 착륙 열
(function () {
  const base = ftCsv;
  ftCsv = function () {
    const a = ftLog(), lines = base().split('\n');
    return lines.map((l, i) => i === 0 ? l + ',착륙,야간(분),야간 착륙' : (r => { const n = ftNight(r); return `${l},${n.ldg},${n.min},${n.nightLdg}`; })(a[i - 1])).join('\n');
  };
})();
appOn('brief:data', B => { B.cur = currencyCalc(); B.curNight = !!(B.sun && B.sun.etaAfterSet); });
appOn('brief:secs', (B, sec, li) => {
  const c = B.cur;
  if (!c) return '';
  const lv = !c.ok || (B.curNight && !c.okNight) ? 'warn' : '';
  return sec('cur', '최근 경험', li(`최근 ${CUR_DAYS}일 이·착륙 ${c.n}회 · 야간 착륙 ${c.nNight}회${!c.ok ? ' — 이·착륙 경험 부족' : ''}${B.curNight && !c.okNight ? ' — 일몰 뒤 도착인데 야간 경험 부족' : ''}`, lv));
});
appOn('brief:text', B => B.cur ? `\n최근 ${CUR_DAYS}일 이·착륙 ${B.cur.n}회 · 야간 착륙 ${B.cur.nNight}회${!B.cur.ok ? ' (경험 부족)' : ''}` : '');
// 하루 한 번 — 경험이 모자라면 알린다(기록이 있는 사람에게만)
setTimeout(() => {
  try {
    if (navigator.webdriver || !ftLog().length) return;
    const day = new Date().toDateString();
    if (_o2Get('curNoticed', '') === day) return;
    _o2Set('curNoticed', day);
    const c = currencyCalc();
    if (!c.ok) uiToast(`최근 ${CUR_DAYS}일 이·착륙 ${c.n}회 — 최근 경험(${CUR_N}회)이 부족합니다`, 'warn', 7000);
  } catch (e) { _swallow(e); }
}, 6000);

// ══════════════════════════════════════════════════════════════════
//  비행 도우미 — 새 기능을 한 화면에
// ══════════════════════════════════════════════════════════════════
function renderXtraScreen(container, footer, title) {
  title.innerText = '비행 도우미';
  const row = (attrs, ic, name, sub) => `<div class="xt-row" ${attrs}>${icon(ic)}<span><b>${name}</b><small>${sub}</small></span></div>`;
  const tog = (fn, on, name, sub) => `<div class="xt-row tog" ${act(fn)}><span class="rm-chk${on ? ' on' : ''}"></span><span><b>${name}</b><small>${sub}</small></span></div>`;
  const st = rmState();
  container.innerHTML =
    `<div class="xt-h">비행 중</div>` +
    row(act('switchMode', 'REMIND'), 'clock', '주기 점검 알림', st ? `돌고 있음 · ${_o2Hm(st.start)} 부터` : '연료 · 엔진 점검, 탱크 전환, 위치 보고 …') +
    row(act('posReportOpen'), 'phone', '위치 보고 보내기', '기준 공항 방위 · 거리 · 고도 · 예정 시각을 카톡 · 문자로') +
    row(act('switchMode', 'EMERG'), 'shield', '비상 — 가까운 착륙 후보', '공항 · 헬기장 · 공터, D→ 한 번에') +
    `<div class="xt-h">지도에 겹쳐 보기</div>` +
    tog('radarToggle', radarOn, '기상 레이더', 'RainViewer · 5분마다') +
    tog('lightningToggle', lgtOn, '낙뢰', '최근 1시간 · 가까우면 알림') +
    tog('sigmetToggle', sigmetOn, 'SIGMET', '뇌우 · 난류 · 착빙 구역') +
    tog('adsbToggle', adsbOn, '주변 항공기 (ADS-B)', '공개 수신망 · 참고용 · 2NM 안이면 알림') +
    tog('droneToggle', droneOn, '드론 · 초경량 비행구역', '가까워지면 알림') +
    tog('elcLayerToggle', elcLayerOn, '경로 비상 착륙 후보', '헬기장 · 골프장 · 운동장 (OSM)') +
    `<div class="xt-h">출발 전</div>` +
    row(act('elcPrefetch'), 'download', '비상 착륙 후보 받기', '경로 양옆 5NM — 인터넷 될 때 한 번') +
    row(act('fly3dStart'), 'cube', '3D 경로 미리 날기', '지형 위로 계획 경로를 따라 날아 봅니다') +
    row(act('switchMode', 'MAPS'), 'folder', '받아 둔 지도', '지역 · 용량 · 지우기 · 경로에서 빠진 곳') +
    row(act('switchMode', 'FTIMES'), 'logbook', '이·착륙 기록 · 최근 경험', '야간 시간 · 최근 90일 이·착륙') +
    row(act('whatsNewOpen', true), 'info', '바뀐 내용', APP_CHANGES[0].title);
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.XTRA = renderXtraScreen;
function xtraOpen() { try { setSolo('cdu'); } catch (e) { _swallow(e); } switchMode('XTRA'); try { mapMoreToggle(false); } catch (e) { _swallow(e); } }
// 레이어를 켜고 끄면 도우미 화면을 다시 그린다
['radarToggle', 'lightningToggle', 'sigmetToggle', 'adsbToggle', 'droneToggle', 'elcLayerToggle'].forEach(n => {
  const f = APP_ACT[n];
  if (f) APP_ACT[n] = (...a) => { const r = f(...a); if (window.currentMode === 'XTRA') switchMode('XTRA'); return r; };
});
// 들어가는 곳 — 홈 아래 줄 · 지도 '더 보기' 서랍 · 설정
appOn('cdu:screen', (mode, container, footer) => {
  if (mode !== 'HOME' || !footer || footer.querySelector('[data-act="xtraOpen"]')) return;
  footer.insertAdjacentHTML('beforeend', `<div class="nav-btn" data-act="xtraOpen">${icon('wrench', 's')}도우미</div>`);
});
(function () {
  const more = document.getElementById('map-more');
  if (!more || document.getElementById('xtra-btn')) return;
  const b = document.createElement('button');
  b.id = 'xtra-btn'; b.className = 'sim-btn'; b.setAttribute('data-act', 'xtraOpen');
  b.innerHTML = `${icon('wrench')}<span>도우미</span>`;
  more.appendChild(b);
})();
_SETTINGS_EXTRA.push({ grp: 'log', fn: (TOG, ACT) => ACT(act('xtraOpen'), '비행 도우미', '주기 점검 알림 · 위치 보고 · 기상 · 교통 · 받아 둔 지도 · 3D 미리 날기') });
_SETTINGS_EXTRA.push({ grp: 'log', fn: (TOG, ACT) => ACT(act('whatsNewOpen', true), '바뀐 내용', APP_CHANGES[0].title) });

(function o2Css() {
  const st = document.createElement('style');
  st.textContent = `
#upd-bar { position:fixed; left:50%; transform:translateX(-50%); top:calc(env(safe-area-inset-top,0px) + 8px); z-index:4000; display:flex; align-items:center; gap:8px;
  background:#0d2233; border:1px solid #29b6f6; color:#e1f5fe; border-radius:10px; padding:6px 8px 6px 10px; font:600 12px/1.3 -apple-system,Segoe UI,Roboto,sans-serif;
  box-shadow:0 6px 18px rgba(0,0,0,.5); max-width:calc(100vw - 24px); }
#upd-bar button { background:#29b6f6; color:#001018; border:0; border-radius:6px; font:700 12px sans-serif; padding:6px 10px; min-height:32px; }
#upd-bar button.x { background:none; color:#9fb3c8; padding:4px; }
.wn-sec { margin-bottom:8px; } .wn-h { color:#00e5ff; font-weight:700; font-size:13px; } .wn-h small { color:#6b7a88; font-weight:400; }
.wn-sec ul { margin:4px 0 0 18px; padding:0; color:#cdd6df; font-size:12px; line-height:1.5; }
.rm-top { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 8px; border:1px solid #3a4653; border-radius:6px; margin-bottom:6px; color:#9fb3c8; font-size:12px; }
.rm-top.on { border-color:#00e07a; color:#7fe0b0; }
.rm-auto, .xt-row.tog { cursor:pointer; }
.rm-auto { display:flex; align-items:center; gap:8px; color:#9fb3c8; font-size:11px; margin:0 2px 6px; }
.rm-row { display:flex; align-items:center; gap:6px; padding:6px 2px; border-top:1px solid #1e2c3a; } .rm-row.off .rm-n b { color:#6b7a88; }
.rm-n { flex:1; min-width:0; color:#cdd6df; font-size:12px; } .rm-n small { display:block; color:#8a97a5; font-size:10px; }
.rm-step { display:flex; align-items:center; gap:4px; color:#fff; font-size:12px; } .rm-step b { min-width:40px; text-align:center; }
.rm-chk { width:34px; height:20px; border-radius:10px; background:#2a3640; position:relative; flex-shrink:0; cursor:pointer; }
.rm-chk::after { content:''; position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#8a97a5; transition:left .15s; }
.rm-chk.on { background:#00704a; } .rm-chk.on::after { left:16px; background:#7fe0b0; }
.rm-note { color:#6b7a88; font-size:10px; line-height:1.4; margin-top:8px; }
.pr-txt { background:#0a1116; border:1px solid #1e2c3a; border-radius:6px; padding:8px; color:#e0f7fa; font:13px/1.5 ui-monospace,Menlo,monospace; white-space:pre-wrap; margin:0 0 8px; }
.cur-box { border:1px solid #2a3a48; border-radius:6px; padding:6px; margin:0 0 6px; }
.cur-h { color:#cdd6df; font-size:12px; font-weight:700; margin-bottom:4px; } .cur-h small { color:#6b7a88; font-weight:400; } .cur-h u { cursor:pointer; color:#8ac6ff; }
.cur-g { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
.cur-c { border:1px solid; border-radius:6px; padding:4px; text-align:center; } .cur-c b { display:block; font-size:16px; }
.cur-c span, .cur-c small { display:block; font-size:10px; } .cur-c.ok { border-color:#2e7d55; color:#7fe0b0; } .cur-c.bad { border-color:#ff5252; color:#ff8a80; }
.cur-w { color:#ffab40; font-size:11px; margin-top:4px; }
.xt-h { color:#8ac6ff; font-size:11px; font-weight:700; margin:8px 2px 2px; letter-spacing:.5px; }
.xt-row { display:flex; align-items:center; gap:10px; padding:8px 6px; border-top:1px solid #1e2c3a; cursor:pointer; min-height:40px; color:#cdd6df; }
.xt-row svg.ic { width:20px; height:20px; flex-shrink:0; color:#8ac6ff; }
.xt-row span b { display:block; font-size:13px; color:#fff; } .xt-row span small { display:block; font-size:10px; color:#8a97a5; }`;
  document.head.appendChild(st);
})();

appRegister({ whatsNewOpen, appUpdateReload, appUpdateLater, rmToggleRun, rmSet, rmAdd, rmDelete, rmAutoToggle,
  posReportOpen, posReportShare, posReportCopy, nightRuleToggle, ftLdgAdd, xtraOpen });
