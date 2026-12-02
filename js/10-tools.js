// ─────────────────────────────────────────────────────────────
// 10-tools.js — 항적 기록 · 공역 경보
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════
//  TRACK RECORDER — 비행 항적 기록 → GPX/KML 저장
// ═══════════════════════════════════════════════════════════════
let _trkRec = false;
let _trkPts = [];        // {lat, lon, altM, t(ms)}
let _trkTimer = null;
const TRK_BAK_KEY = 'trkRecBackup';   // 새로고침/크래시 대비 진행분 백업
// ── 앱이 다시 열려도 녹화가 끊기지 않게 ──────────────────────────
// 휴대폰 브라우저는 다른 화면(홈·다른 앱)으로 나간 웹앱을 멈추고, 메모리가
// 모자라면 아예 내렸다가 돌아올 때 새로 연다. 웹앱은 백그라운드에서 돌 수가
// 없으므로, 대신 '새로 열려도 아무 일 없던 것처럼' 이어 간다.
//   · 녹화 중에는 찍을 때마다(2초) 백업한다 — 내려가는 순간을 놓쳐도 잃는 것은 한 점
//   · 다시 열리면 묻지 않고 그대로 이어서 녹화한다(TRK_RESUME_MS 안쪽이면)
//   · 녹화분은 지도에 따로 그린다 — 다시 열린 뒤에도 그때까지의 항적이 보인다
//   · 나가 있던 동안은 위치를 받을 수 없어 빈 구간이 생긴다. 그 구간을 직선으로
//     잇지 않도록 TRK_GAP_MS 넘게 끊긴 곳에서 선(GPX 의 trkseg)을 나눈다.
const TRK_RESUME_MS = 3 * 3600 * 1000;   // 마지막 점이 이보다 최근이면 묻지 않고 이어 간다
const TRK_GAP_MS = 3 * 60 * 1000;        // 이보다 오래 끊기면 다른 구간으로 본다(정지 중 기록은 60초 간격)
let _trkLine = null;                     // 지도 위 녹화 항적(구간별 여러 줄)

// 진행 중 항적을 localStorage에 백업(간이 배열 포맷으로 용량 절약).
// on: 녹화 중이었는지 — 다시 열렸을 때 묻지 않고 이어 갈지 가른다.
function _trkSaveBackup() {
  _trkSaveBackup._t = Date.now();
  try {
    localStorage.setItem(TRK_BAK_KEY, JSON.stringify({
      v: 2, on: !!_trkRec,
      pts: _trkPts.map(p => [ +p.lat.toFixed(6), +p.lon.toFixed(6), Math.round(p.altM), p.t ]),
    }));
  } catch(e) { _swallow(e); }
}
function _trkClearBackup() { try { localStorage.removeItem(TRK_BAK_KEY); } catch(e) { _swallow(e); } }
function _trkLoadBackup() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(TRK_BAK_KEY) || 'null'); } catch(e) { _swallow(e); }
  // 옛 형식(점 배열만)은 녹화 중이었는지 모른다 — 물어보는 쪽으로 둔다
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.pts) ? raw.pts : null);
  if (!arr) return null;
  const pts = arr.filter(a => Array.isArray(a) && a.length >= 4 && isFinite(a[0]) && isFinite(a[1]) && isFinite(a[3]))
                 .map(a => ({ lat: a[0], lon: a[1], altM: a[2] || 0, t: a[3] }));
  return { on: !!(raw && raw.on), pts };
}

// 시간 간격이 TRK_GAP_MS 를 넘는 곳에서 나눈 구간들
function _trkSegments(pts = _trkPts) {
  const segs = [];
  let cur = [];
  pts.forEach((p, i) => {
    if (i > 0 && p.t - pts[i - 1].t > TRK_GAP_MS && cur.length) { segs.push(cur); cur = []; }
    cur.push(p);
  });
  if (cur.length) segs.push(cur);
  return segs;
}
function _trkRedraw() {
  try {
    if (typeof leafMap === 'undefined' || typeof L === 'undefined') return;
    if (!_trkRec || !_trkPts.length) {
      if (_trkLine) { leafMap.removeLayer(_trkLine); _trkLine = null; }
      return;
    }
    // 배터리 — 녹화 중에는 2초마다 점이 하나씩 는다. 종전에는 그때마다 항적 전체(2시간이면
    // 3,600점)를 새로 넣어 선을 통째로 다시 만들었다. 새 점이 끝에 붙기만 했으면 그 점만 잇는다.
    const n = _trkPts.length, prev = _trkPts[n - 2], last = _trkPts[n - 1];
    if (_trkLine && _trkLine._trkN === n - 1 && prev && last.t - prev.t <= TRK_GAP_MS) {
      const rings = _trkLine.getLatLngs();
      const ring = Array.isArray(rings[0]) ? rings[rings.length - 1] : rings;
      _trkLine.addLatLng([last.lat, last.lon], ring);
      _trkLine._trkN = n;
      return;
    }
    const latlngs = _trkSegments().map(seg => seg.map(p => [p.lat, p.lon]));
    if (!_trkLine) {
      _trkLine = L.polyline(latlngs, { color: '#ff9d2e', weight: 2.5, opacity: 0.8, interactive: false })
        .addTo(leafMap);
    } else _trkLine.setLatLngs(latlngs);
    _trkLine._trkN = n;
  } catch(e) { _swallow(e); }
}

// REC 버튼은 지도 아래 줄과 PFD 조작부(SUSP 옆)에 하나씩 있다 — 같은 기록을
// 켜고 끄는 같은 버튼이다. 한쪽만 고치면 기록 중인데도 다른 쪽은 꺼진 얼굴로
// 남아, 어느 쪽을 믿어야 할지 알 수 없게 된다. 늘 둘을 함께 바꾼다.
// 켜졌다는 표시(●)는 글자를 갈아 끼우지 않고 CSS 로 보였다 감췄다 한다.
// 글자를 바꾸면 버튼 폭이 그만큼 넓어지는데, 조작부는 폭이 모자라면 줄을
// 바꾸는 자리라 녹화를 켜는 순간 버튼 하나가 다음 줄로 밀려났다 — 조작부가
// 한 줄 늘면 그만큼 계기가 눌린다. 자리는 늘 잡아 두고 색만 바꾼다.
function _trkSyncBtns(on) {
  document.querySelectorAll('.rec-btn').forEach(b => b.classList.toggle('active', on));
}
function _trkStartTimer() {
  if (_trkTimer) { clearInterval(_trkTimer); _trkTimer = null; }   // 이중 기동 방지
  _trkSyncBtns(true);
  _trkCapture();
  _trkSaveBackup();     // 켜자마자 '녹화 중' 을 남긴다 — 첫 점 전에 내려가도 이어 간다
  _trkRedraw();
  _trkTimer = setInterval(_trkCapture, 2000);   // 2초 간격 기록
}

function toggleTrackRec() {
  if (_trkRec) { _trkStop(); return; }
  _trkRec = true;
  _trkPts = [];
  _trkStartTimer();
}
// 지금 위치가 실제로 잰 것(또는 추측항법으로 이어 그리는 중)인가.
// 다시 열린 직후의 S 는 세션에서 되살린 '마지막 위치' 일 뿐이다 — 그것을 지금
// 시각으로 찍으면 비행기가 그 자리에 머물렀던 것처럼 가짜 점이 생긴다.
// (시뮬로 날고 있을 때는 S 가 곧 위치다)
const TRK_FIX_FRESH_MS = 30 * 1000;
function _trkPosLive() {
  if (S.running && !gpsMode) return true;
  if (typeof drActive !== 'undefined' && drActive) return true;
  return !!(gpsMode && _gpsPrev && Date.now() - _gpsPrev.ms < TRK_FIX_FRESH_MS);
}
function _trkCapture() {
  if (typeof S === 'undefined' || S.lat == null) return;
  if (!_trkPosLive()) return;
  const last = _trkPts[_trkPts.length - 1];
  // 정지 상태 중복 기록 방지(약 5m 미만 이동 시 60초에 1점만)
  if (last && distance(last.lat, last.lon, S.lat, S.lon) < 0.0027 && Date.now() - last.t < 60000) return;
  _trkPts.push({ lat: S.lat, lon: S.lon, altM: (S.alt || 0) * 0.3048, t: Date.now() });
  // 백업 — 화면을 떠나는 순간 브라우저가 언제 멈출지 알 수 없다. 처음 30점은 찍을 때마다,
  // 그 뒤에는 10초마다(항적이 길어지면 통째로 적는 일이 배터리를 먹는다). 화면을 떠날 때는
  // 곧바로 적는다(아래 pagehide · visibilitychange) — 잃어도 많아야 10초.
  if (_trkPts.length <= 30 || Date.now() - (_trkSaveBackup._t || 0) >= 10000) _trkSaveBackup();
  _trkRedraw();
}
// 화면 이탈/새로고침 직전 마지막 상태 백업
window.addEventListener('pagehide', () => { if (_trkRec) _trkSaveBackup(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && _trkRec) _trkSaveBackup();
  // 돌아오면 곧바로 한 점 — 나가 있던 동안 멈춰 있던 타이머를 기다리지 않는다
  if (document.visibilityState === 'visible' && _trkRec) { try { _trkCapture(); } catch(e) { _swallow(e); } }
});
async function _trkStop(opts) {
  _trkRec = false;
  if (_trkTimer) { clearInterval(_trkTimer); _trkTimer = null; }
  _trkSyncBtns(false);
  _trkRedraw();        // 녹화를 끝내면 지도 위 녹화선도 걷는다
  _trkClearBackup();   // 정상 종료 → 백업 불필요
  if (_trkPts.length < 2) { if (!(opts && opts.quiet)) uiAlert('기록된 항적이 없습니다 (2점 미만).'); return; }
  // 비행 기록(기기 안 IndexedDB)에 먼저 담는다 — Track & Point → ✈ 비행 기록 에서
  // 지도 위에 다시 볼 수 있다(13-logbook.js). 담지 못했으면 종전처럼 '지금 저장하지
  // 않으면 사라진다' 고 알린다.
  let saved = null;
  try { if (typeof flightLogSave === 'function') saved = await flightLogSave(_trkPts.slice()); } catch(e) { _swallow(e); }
  const mins = Math.round((_trkPts[_trkPts.length - 1].t - _trkPts[0].t) / 60000);
  const asGpx = await uiConfirm(saved
    ? `항적 ${_trkPts.length}점(${mins}분)을 비행 기록에 저장했습니다.\n\n` +
      `CDU → Track & Point → ✈ 비행 기록 에서 지도에 다시 볼 수 있습니다.`
    : `항적 ${_trkPts.length}점을 기록했습니다.\n\n` +
      `지금 저장하지 않으면 이 기록은 사라집니다.`,
    saved ? { okText: 'GPX 로도 내보내기', cancelText: '닫기' }
          : { okText: '지금 GPX 저장', cancelText: '버리기' });
  if (asGpx) {
    const d = new Date(_trkPts[0].t);
    const p2 = n => String(n).padStart(2, '0');
    const fname = `track_${d.getFullYear()}${p2(d.getMonth()+1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`;
    _trkDownload(fname + '.gpx', _trkToGpx(_trkPts), 'application/gpx+xml');
  }
}
function _trkToGpx(trkPts = _trkPts) {
  // 끊긴 곳(앱이 화면 밖에 있던 동안)은 구간을 나눈다 — 다른 앱에서 직선으로 잇지 않게
  const segs = _trkSegments(trkPts).map(seg => '<trkseg>\n' + seg.map(p =>
    `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.altM.toFixed(1)}</ele><time>${new Date(p.t).toISOString()}</time></trkpt>`
  ).join('\n') + '\n</trkseg>').join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="FlightSimulator" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>Flight Track</name>\n${segs}\n</trk>\n</gpx>`;
}
function _trkToKml(trkPts = _trkPts) {
  // gx:Track(시간 포함) — 다른 앱에서 그대로 리플레이 가능
  const whens  = trkPts.map(p => `<when>${new Date(p.t).toISOString()}</when>`).join('\n');
  const coords = trkPts.map(p => `<gx:coord>${p.lon.toFixed(6)} ${p.lat.toFixed(6)} ${p.altM.toFixed(1)}</gx:coord>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">\n<Document><Placemark><name>Flight Track</name>\n<gx:Track>\n${whens}\n${coords}\n</gx:Track>\n</Placemark></Document>\n</kml>`;
}

// 시작 시 녹화 백업이 있으면 —
//   · 녹화 중에 내려간 것이고 최근이면: 묻지 않고 그대로 이어서 녹화한다
//     (다른 화면에 갔다 왔을 뿐인데 녹화가 꺼져 있으면 그것이 곧 '항적이 사라진' 것이다)
//   · 오래됐거나 녹화 중이었는지 모르면: 종전처럼 이어 갈지 저장할지 묻는다
function _trkRestoreOnStart() {
  const bak = _trkLoadBackup();
  if (!bak || !bak.pts.length) return;
  const pts = bak.pts;
  const lastT = pts[pts.length - 1].t;
  if (bak.on && Date.now() - lastT < TRK_RESUME_MS) {
    _trkPts = pts;
    _trkRec = true;
    _trkStartTimer();
    const gapMin = Math.round((Date.now() - lastT) / 60000);
    try {
      uiToast(`항적 기록을 이어갑니다 — ${pts.length}점` +
              (gapMin >= 1 ? ` (화면 밖 ${gapMin}분은 비어 있습니다)` : ''), null, 4000);
    } catch(e) { _swallow(e); }
    return;
  }
  if (pts.length < 2) { _trkClearBackup(); return; }
  setTimeout(async () => {
    const from = new Date(pts[0].t), p2 = n => String(n).padStart(2, '0');
    const resume = await uiConfirm(
      `이전 세션에서 녹화 중이던 항적 ${pts.length}점이 복구되었습니다.\n` +
      `(시작: ${p2(from.getHours())}:${p2(from.getMinutes())})`,
      { okText: '이어서 녹화', cancelText: '저장하고 종료' }
    );
    _trkPts = pts;
    if (resume) {
      _trkRec = true;
      _trkStartTimer();
    } else {
      _trkRec = false;
      _trkStop();   // 저장 다이얼로그(GPX/KML) → 백업 정리
    }
  }, 1500);
}
_trkRestoreOnStart();

function _trkDownload(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ═══════════════════════════════════════════════════════════════
//  화면 꺼짐 방지 (Wake Lock) — GPS/비행/녹화 중 자동 유지
// ═══════════════════════════════════════════════════════════════
let _wakeLock = null;
async function _wakeAcquire() {
  try {
    if (!_wakeLock && 'wakeLock' in navigator) {
      _wakeLock = await navigator.wakeLock.request('screen');
      _wakeLock.addEventListener('release', () => { _wakeLock = null; });
    }
  } catch(e) { _swallow(e); }
}
function _wakeRelease() {
  try { if (_wakeLock) { _wakeLock.release(); _wakeLock = null; } } catch(e) { _swallow(e); }
}
function _wakeWanted() { return gpsMode || S.running || _trkRec; }
appEvery('wakeLock', 5000, () => { _wakeWanted() ? _wakeAcquire() : _wakeRelease(); });
// 백그라운드 복귀 시 OS가 해제한 락 재획득
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && _wakeWanted()) _wakeAcquire();
});

// ═══════════════════════════════════════════════════════════════
//  공역 접근/진입 경보 — 패널에서 켠(aspcOn) 구역 대상
// ═══════════════════════════════════════════════════════════════
const ASPC_WARN_NM = 3;          // 접근 경보 거리
let _aspcAlertState = {};        // id → 'in' | 'near' | undefined

// ── 경보 INHIBIT (공역경보 / HTAWS) ──
let inhibAspc = false, inhibTaws = false;
try {
  inhibAspc = localStorage.getItem('inhibAspc') === '1';
  inhibTaws = localStorage.getItem('inhibTaws') === '1';
} catch(e) { _swallow(e); }
function toggleInhibMenu(force) {
  const m = document.getElementById('inhib-menu');
  if (force === false) m.classList.remove('open');
  else m.classList.toggle('open');
  _inhibRender();
}
function toggleInhib(which) {
  if (which === 'aspc') {
    inhibAspc = !inhibAspc;
    try { localStorage.setItem('inhibAspc', inhibAspc ? '1' : '0'); } catch(e) { _swallow(e); }
    if (inhibAspc) { const el = document.getElementById('aspc-alert'); if (el) el.className = ''; _aspcAlertState = {}; }
  } else {
    inhibTaws = !inhibTaws;
    try { localStorage.setItem('inhibTaws', inhibTaws ? '1' : '0'); } catch(e) { _swallow(e); }
    if (inhibTaws) { const ta = document.getElementById('terrain-alert'); if (ta) ta.classList.remove('on'); }
  }
  _inhibRender();
}
function _inhibRender() {
  const a = document.getElementById('inhib-aspc-btn');
  const t = document.getElementById('inhib-taws-btn');
  if (a) { a.classList.toggle('inhibited', inhibAspc); a.querySelector('span').textContent = inhibAspc ? 'INHIBIT' : 'ON'; }
  if (t) { t.classList.toggle('inhibited', inhibTaws); t.querySelector('span').textContent = inhibTaws ? 'INHIBIT' : 'ON'; }
  const b = document.getElementById('inhib-btn');
  if (b) b.classList.toggle('inhib-active', inhibAspc || inhibTaws);
}
setTimeout(_inhibRender, 100);   // 초기 상태 반영

function _aspcPointIn(a, lat, lon) {
  if (a.circle) return distance(lat, lon, a.circle.c[0], a.circle.c[1]) <= a.circle.r;
  // ray casting
  const p = a.poly; let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const yi = p[i][0], xi = p[i][1], yj = p[j][0], xj = p[j][1];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function _aspcDistNM(a, lat, lon) {
  if (a.circle) return Math.max(0, distance(lat, lon, a.circle.c[0], a.circle.c[1]) - a.circle.r);
  if (_aspcPointIn(a, lat, lon)) return 0;
  // 등장방형 근사 평면에서 점-선분 최소거리(NM)
  const k = Math.cos(lat * D2R);
  const px = lon * k * 60, py = lat * 60;
  let best = Infinity;
  const p = a.poly;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const ax = p[j][1] * k * 60, ay = p[j][0] * 60;
    const bx = p[i][1] * k * 60, by = p[i][0] * 60;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + t * dx, qy = ay + t * dy;
    best = Math.min(best, Math.hypot(px - qx, py - qy));
  }
  return best;
}
// ── 공역의 고도 범위 ──────────────────────────────────────────────
// 자료의 alt 글자("FL150/GND", "SFC~1,500ft", "3 000 ft AGL/GND" …)를 읽어 { lo, hi }(ft)로.
// 위/아래 한 쌍으로 읽히지 않으면 null — 그때는 종전처럼 높이와 상관없이 경보한다.
// AGL 은 지금 자리의 지형 높이를 더해 해면 기준으로 바꾼다(모르면 넉넉히 2,000ft 를 더한다).
function _aspcAltVal(tok, terrFt) {
  const t = String(tok).trim().toUpperCase();
  if (!t) return null;
  if (/^(GND|SFC)$/.test(t)) return -Infinity;
  if (/^UNL/.test(t)) return Infinity;
  let m = t.match(/^FL\s*(\d{2,3})$/);
  if (m) return +m[1] * 100;
  m = t.match(/^([\d][\d ,]*)\s*FT\s*(AGL|AMSL|MSL)?\s*$/) || t.match(/^([\d][\d ,]*)\s*(AGL|AMSL|MSL)?$/);
  if (!m) return null;
  const v = +m[1].replace(/[ ,]/g, '');
  if (!Number.isFinite(v)) return null;
  return m[2] === 'AGL' ? v + (Number.isFinite(terrFt) ? terrFt : 2000) : v;
}
function aspcAltRange(alt, terrFt) {
  if (!alt) return null;
  const s = String(alt).replace(/\s*·.*$/, '').trim();          // 뒤에 붙은 등급(· C) 은 뗀다
  let lo, hi;
  if (s.includes('~')) {
    const p = s.split('~'); if (p.length !== 2) return null;
    lo = _aspcAltVal(p[0], terrFt); hi = _aspcAltVal(p[1], terrFt);
  } else if (s.includes('/')) {
    const p = s.split('/'); if (p.length !== 2) return null;
    hi = _aspcAltVal(p[0], terrFt); lo = _aspcAltVal(p[1], terrFt);
  } else return null;
  if (lo == null || hi == null || !(hi > lo)) return null;
  return { lo, hi };
}
const ASPC_VERT_BUF_FT = 300;      // 경계 위·아래 이만큼은 '안' 으로 본다
// 지금 고도로 이 공역의 높이 안에 드는가 — 'in' | 'above' | 'below' | 'unknown'
function aspcVertical(a, altFt) {
  let terr = null;
  try { const e = _tcElev(S.lat, S.lon); if (e != null) terr = Math.max(0, e) * 3.28084; } catch (e) { _swallow(e); }
  const r = aspcAltRange(a.alt, terr);
  if (!r) return 'unknown';
  if (altFt > r.hi + ASPC_VERT_BUF_FT) return 'above';
  if (altFt < r.lo - ASPC_VERT_BUF_FT) return 'below';
  return 'in';
}
function _aspcFmtFt(v) { return v === Infinity ? 'UNL' : v === -Infinity ? 'GND' : uAltC(v); }   // 설정 단위(ft · m)

function _aspcAlertCheck() {
  const el = document.getElementById('aspc-alert');
  if (!el) return;
  if (inhibAspc || !(gpsMode || S.running)) { el.className = ''; _aspcAlertState = {}; return; }
  let insideA = null, nearA = null, nearD = ASPC_WARN_NM, clearA = null, clearV = '';
  const alt = S.alt || 0;
  AIRSPACE_DB.forEach(a => {
    if (!aspcOn[a.id]) return;
    if (a.grp === 'FIR' || a.grp === 'KADIZ') return;   // 광역 경계는 진입 경보 제외
    const d = _aspcDistNM(a, S.lat, S.lon);
    if (d > ASPC_WARN_NM) return;
    // 높이로 비켜 가면 경보하지 않는다 — 대신 '위/아래로 통과' 만 알린다
    const v = aspcVertical(a, alt);
    if (v === 'above' || v === 'below') { if (!clearA) { clearA = a; clearV = v; } return; }
    if (d <= 0.001) { if (!insideA) insideA = a; }
    else if (d < nearD) { nearD = d; nearA = a; }
  });
  // 상태 전이 시에만 진동(반복 경보 방지)
  if (insideA) {
    if (_aspcAlertState[insideA.id] !== 'in') {
      _aspcAlertState = { [insideA.id]: 'in' };
      try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch(e) { _swallow(e); }
      try { if (typeof voiceAlert === 'function') voiceAlert('aspc-in', { id: insideA.id, name: insideA.name }); } catch(e) { _swallow(e); }
    }
    el.textContent = `${insideA.name} 진입`;
    el.className = 'inside';
  } else if (nearA) {
    if (_aspcAlertState[nearA.id] !== 'near') {
      _aspcAlertState = { [nearA.id]: 'near' };
      try { navigator.vibrate && navigator.vibrate(150); } catch(e) { _swallow(e); }
      try { if (typeof voiceAlert === 'function') voiceAlert('aspc-near', { id: nearA.id, name: nearA.name, nm: nearD }); } catch(e) { _swallow(e); }
    }
    el.textContent = `${nearA.name} 접근 ${uDist(nearD)}`;
    el.className = 'near';
  } else if (clearA) {
    _aspcAlertState = {};
    let terr = null; try { const e = _tcElev(S.lat, S.lon); if (e != null) terr = Math.max(0, e) * 3.28084; } catch (e) { _swallow(e); }
    const r = aspcAltRange(clearA.alt, terr);
    el.textContent = `${clearA.name} ${clearV === 'above' ? '위로 통과 · 상한 ' + _aspcFmtFt(r.hi) : '아래로 통과 · 하한 ' + _aspcFmtFt(r.lo)}`;
    el.className = 'clear';
  } else {
    _aspcAlertState = {};
    el.className = '';
  }
}
appEvery('aspcAlert', 5000, _aspcAlertCheck, { flying: true });

// ── NOTAM / KML / GPX overlay ──────────────────────────
// ── ENR 항로 픽스 오버레이 (AIP ENR 픽스 좌표표에서 전사) ──
// 형식: 이름 위도(DDMMSS) 경도(DDDMMSS). 교차검증: SAKTI/BIGOB/ATASO/NONOS = ENR 3.6과 일치
const ENR_FIX_RAW =
  'AGAVO 371000 1240000,AGSUS 364521 1304044,AKPON 334650 1271953,ANDOL 373958 1330000,' +
  'ANKUS 350730 1284616,ANROD 343758 1282952,ANSIM 372323 1245009,ANUBA 350746 1273523,' +
  'APARU 352442 1290932,APELA 344323 1291400,ATASO 355344 1265657,ATINA 334320 1270423,' +
  'ATOTI 300013 1251154,BASEM 365037 1275710,BEDAR 315401 1262910,BEDES 360905 1264844,' +
  'BEDOM 352513 1291754,BELTU 371218 1254759,BEPKO 333910 1265514,BESNA 343718 1290751,' +
  'BIDRI 362007 1242453,BIGOB 364325 1280952,BIKSI 374032 1283504,BILUM 334613 1270439,' +
  'BINIL 372349 1251359,BITUX 361645 1280148,BODOL 371122 1244954,BOGAN 371241 1262812,' +
  'BONSO 302840 1250851,BOPTA 364406 1263658,BULGA 355609 1294924,BULTI 364322 1264930,' +
  'BUSKO 374033 1301610,DABIK 361743 1301143,DALPO 365835 1242453,DALSU 350731 1264206,' +
  'DANPA 353036 1242453,DANTI 371806 1243929,DOMKO 322848 1255859,DOTOL 341515 1263637,' +
  'EGOBA 372915 1272246,ELAPI 362014 1285051,ELGEP 314653 1255617,ELPOS 355410 1264707,' +
  'ENGOT 344834 1282952,ENSAL 365554 1274747,ENSUM 321302 1244635,ENTEL 362311 1265705,' +
  'ESNEG 371014 1295051,GOGET 372442 1263036,GONAV 371048 1242453,GONAX 362311 1265016,' +
  'GOSBO 341517 1274734,GUKDO 370111 1273823,GUKSU 335251 1264357,GUNKU 363414 1265949,' +
  'IGDOK 353104 1274907,IGRAS 371846 1324411,IKEDO 314314 1253948,INVOK 344719 1291923,' +
  'IPDAS 341515 1264301,KAKSO 370745 1272637,KALEK 351232 1295305,KALMA 371845 1270645,' +
  'KALOD 353012 1284626,KAMIT 341514 1264618,KANKA 313155 1253504,KANSU 383800 1322830,' +
  'KARBU 373159 1273952,KIDOS 335028 1263402,LAMEN 313636 1240000,LANAT 362224 1312542,' +
  'LAPAL 355413 1290452,LESBU 374116 1294104,LIMDI 333313 1254953,LINTA 353116 1265119,' +
  'LOSNI 333315 1264153,LOSTO 362016 1292548,MAKDU 362712 1274909,MAKET 335452 1271953,' +
  'MAKSA 353011 1265422,MALSO 375440 1314904,MANGI 353011 1264432,MANOL 333629 1265514,' +
  'MASTA 352847 1283340,MEKIL 363322 1264953,MELES 355251 1271542,MONSI 371247 1265015,' +
  'MOXID 362311 1264359,MUGUS 300006 1245712,NIRAT 320354 1260329,NISAV 341519 1275835,' +
  'NOBUT 370715 1291957,NOGON 372250 1242505,NONOS 364046 1242453,NOPIK 372412 1253905,' +
  'NULDI 342514 1263739,OLBIM 371411 1240751,OLMEN 364413 1265928,OLMUD 350225 1284916,' +
  'OMKIM 331320 1264114,OMOTU 350033 1285022,ONATA 382832 1320602,ONIKU 321142 1263917,' +
  'OPEDA 355149 1273652,OROGA 364456 1272718,OSPOT 365018 1272055,OSVOM 363844 1292331,' +
  'PALDU 375813 1323625,PALSA 340131 1242453,PANSI 330014 1261225,PAPLU 333441 1270337,' +
  'PEBRI 362311 1270013,PILIT 372631 1291731,POLEG 371249 1265935,PONIK 320021 1254659,' +
  'POSAN 365615 1271316,POVEM 345523 1285416,POVOR 341520 1274400,REBIT 371203 1252913,' +
  'REMOS 332605 1262329,RILRO 371033 1241442,RIMPO 350739 1273502,RINBO 355352 1265349,' +
  'RUGMA 323012 1265753,RUNIT 350734 1282952,SABET 373829 1324019,SADLI 314948 1250000,' +
  'SAKTI 365100 1274600,SAMDO 333503 1281857,SAMLO 323223 1261536,SAMUL 350736 1265154,' +
  'SAPDI 350737 1282952,SAPRA 354926 1304325,SARAM 350736 1283147,SELPA 375515 1304911,' +
  'SOSDO 330012 1262735,TAMNA 332815 1271953,TEBEX 363341 1275929,TEDAN 350744 1271852,' +
  'TENAS 373820 1313427,TESIM 313526 1255128,TOLIS 335030 1242453,TOPAX 344555 1282952,' +
  'TORUS 373625 1280807,TOSAN 330012 1264619,UGOVI 374105 1295051,UPGOS 335733 1271953,' +
  'VASLI 364252 1273003';

let _fixMarkers = [];
let fixLayerOn = false;
try { fixLayerOn = localStorage.getItem('fixLayerOn') === '1'; } catch(e) { _swallow(e); }

function _enrFixList() {
  const dms = (d, degLen) => (+d.slice(0, degLen)) + (+d.slice(degLen, degLen + 2)) / 60 + (+d.slice(degLen + 2)) / 3600;
  return ENR_FIX_RAW.split(',').map(s => {
    const [name, la, lo] = s.trim().split(/\s+/);
    return { name, lat: dms(la, 2), lon: dms(lo, 3) };
  });
}
// ── 지도 심볼 공통 팝업: 좌표 확인·복사 / Flight Plan 추가 (+심볼별 추가 동작) ──
//   o = { title, color, name, lat, lon, sub, note, extra:[{label,onclick,fg,bg}] }
function _mapSymPopup(o) {
  const btn = 'cursor:pointer;border-radius:4px;padding:5px 8px;font-size:11px;font-weight:bold;text-align:center;flex:1;';
  // D→ 는 맨 아래 큰 단추 하나로(가장 급할 때 누르는 것) — 따로 넘긴 D→ 는 겹치지 않게 뺀다
  const dto = o.noDto ? '' : `<span class="pp-dto" onclick="mapDirectToPoint('${o.name}',${o.lat},${o.lon})">D→ Direct-To 바로 가기</span>`;
  const extra = (o.extra || []).filter(e => !/^D→/.test(e.label)).map(e =>
    `<span onclick="${e.onclick}" style="${btn}background:${e.bg};color:${e.fg};border:1px solid ${e.fg}55;">${e.label}</span>`).join('');
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;min-width:210px;">` +
    `<div style="color:${o.color};font-weight:bold;font-size:13px;margin-bottom:2px;">${o.title}</div>` +
    (o.sub ? `<div style="color:#555;font-size:10px;margin-bottom:2px;">${o.sub}</div>` : '') +
    `<div style="color:#333;">${decToDMS(o.lat, true)} ${decToDMS(o.lon, false)}</div>` +
    `<div style="color:#777;font-size:10px;">${o.lat.toFixed(5)}, ${o.lon.toFixed(5)}</div>` +
    (o.note ? `<div style="color:#b26a00;font-size:10px;margin-top:2px;">${o.note}</div>` : '') +
    `<div style="display:flex;gap:5px;margin-top:6px;">` +
      `<span onclick="fixCopyCoord(this,'${o.name}',${o.lat},${o.lon})" style="${btn}background:#eef3f7;color:#3b5a70;border:1px solid #3b5a7055;">📋 좌표 복사</span>` +
      // 이미 비행계획에 들어 있는 지점에는 '플랜 추가' 를 주지 않는다(같은 점이 둘 생긴다)
      (o.noAdd ? '' :
        `<span onclick="fixAddToPlan('${o.name}',${o.lat},${o.lon})" style="${btn}background:#e3f2ee;color:#00796b;border:1px solid #00796b55;">✈ 플랜 추가</span>`) +
    `</div>` +
    (extra ? `<div style="display:flex;gap:5px;margin-top:5px;">${extra}</div>` : '') +
    dto +
    `</div>`;
}
// ── 항로 픽스 팝업 ──
function _fixPopupHtml(name, lat, lon) {
  return _mapSymPopup({ title: `▲ ${name}`, color: '#00788a', name, lat, lon });
}
// ── 지도 공항 ↔ CDU INFO 연결 ──
// AIRFIELD_INFO는 2자리 코드에서 'RK'+code로 ICAO를 파생하는데, 군 비행장 일부는
// 이 규칙이 AIRPORTS_KR의 ICAO와 어긋난다(예: 이천 = INFO 'RN' → RKRN vs 지도 RKUC).
// 그래서 ICAO로 먼저 찾고, 실패하면 공항 명칭으로 한 번 더 찾는다.
function _afldIndexOf(icao) {
  try {
    let i = AIRFIELD_INFO.findIndex(a => _afldIcao(a) === icao);
    if (i >= 0) return i;
    const nm = (typeof APT_NAME !== 'undefined') ? APT_NAME[icao] : '';
    if (nm) i = AIRFIELD_INFO.findIndex(a => a.name === nm || a.name.startsWith(nm));
    return i;
  } catch(e) { return -1; }
}
// 지도의 비행계획 웨이포인트 → CDU 의 그 지점 카드로
// 공항·VOR 은 팝업에서 곧장 상세로 갈 수 있는데 웨이포인트만 갈 데가 없었다.
function _mapOpenWpt(i) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  if (i < 0 || i >= S.wps.length) return;
  if (leftSel !== 'cdu' && rightSel !== 'cdu') selectPanel(leftSel === 'map' ? 'right' : 'left', 'cdu');
  try { openFlightPlan(); fpWptOpen(i); } catch(e) { _swallow(e); }
}
function _mapOpenAirfield(icao) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  const i = _afldIndexOf(icao);
  if (i < 0) return;
  if (leftSel !== 'cdu' && rightSel !== 'cdu') selectPanel(leftSel === 'map' ? 'right' : 'left', 'cdu');
  try { openAirfield(i); } catch(e) { _swallow(e); }
}
// INFO 목록에 있고, 공개 비행장이거나 잠금 해제된 경우에만 '공항 정보' 버튼을 준다(보안)
function _aptInfoAvailable(icao) {
  try {
    const i = _afldIndexOf(icao);
    if (i < 0) return false;
    const a = AIRFIELD_INFO[i];
    return !!a.pub || _afldUnlocked;
  } catch(e) { return false; }
}
// 지도 팝업 → 기존 METAR/TAF 팝업으로 전환
function mapAptWx(icao, lat, lon) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  try { showAptWx(icao, APT_NAME[icao] || '', [lat, lon]); } catch(e) { _swallow(e); }
}
// 지도 팝업 → ATIS 창
function mapAptAtis(icao, lat, lon) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  try { showAptAtis(icao, APT_NAME[icao] || '', [lat, lon]); } catch(e) { _swallow(e); }
}
// 지도 VOR 팝업 → NAV1/NAV2 튜닝
function mapTuneNav(navId, freq, id) {
  try { setNavRadio(navId, freq, id); } catch(e) { _swallow(e); }
  try { if (typeof navAutoManual === 'function') navAutoManual(); if (typeof cduNavSync === 'function') cduNavSync(); } catch(e) { _swallow(e); }
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
}
// 클립보드 복사(비보안·구형 환경 폴백 포함) + 버튼 피드백
function fixCopyCoord(el, name, lat, lon) {
  const txt = `${name} ${decToDMS(lat, true)} ${decToDMS(lon, false)} (${lat.toFixed(5)}, ${lon.toFixed(5)})`;
  const done = ok => {
    if (!el) return;
    const orig = el.textContent;
    el.textContent = ok ? '✓ 복사됨' : '복사 실패';
    setTimeout(() => { try { el.textContent = orig; } catch(e) { _swallow(e); } }, 1200);
  };
  try {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(txt).then(() => done(true), () => done(false));
      return;
    }
  } catch(e) { _swallow(e); }
  try {   // 폴백: 임시 textarea + execCommand
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    done(ok);
  } catch(e) { done(false); }
}
// 픽스를 비행계획 웨이포인트로 추가
function fixAddToPlan(name, lat, lon) {
  pushWP({ ident: name, lat, lon });
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
}

// ═══════════════════════════════════════════════════════════════
//  지도 길게 누르기(1초) → 그 자리의 좌표 · 표고 · 현재 위치에서의 방위·거리,
//  그리고 PLAN 에 넣을지 묻는 창
// ═══════════════════════════════════════════════════════════════
// 손가락이 거의 움직이지 않은 채 1초를 넘기면 연다. 끌거나(지도 이동) 두 손가락
// (확대·축소)이면 열지 않는다. PC·DeX 에서는 오른쪽 클릭으로 곧바로 연다.
// 표고는 3D 지도·지형 단면과 같은 Terrarium DEM 자료를 쓰되, 한 점을 보는 일이라
// 더 촘촘한 타일(z14, 픽셀당 약 8m)을 읽고 네 픽셀 사이를 보간한다.
// ※ 지형(땅) 높이다 — 건물·송전탑 같은 장애물 높이는 들어 있지 않다.
const MAP_LP_MS = 1000;        // 이만큼 누르고 있으면 연다
const MAP_LP_MOVE_PX = 10;     // 이보다 많이 움직이면 끄는 것으로 본다
const PT_ELEV_Z = 14;
const _ptElevTiles = new Map();   // 'z/x/y' → ImageData | null(못 받음) | Promise(받는 중)

async function _ptElevTile(x, y) {
  const key = PT_ELEV_Z + '/' + x + '/' + y;
  const have = _ptElevTiles.get(key);
  if (have !== undefined) return have;   // 받은 것이거나, 받는 중인 Promise
  const job = (async () => {
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 7000);
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`, { signal: ctl.signal });
      clearTimeout(to);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const cx = c.getContext('2d'); cx.drawImage(bmp, 0, 0);
      const img = cx.getImageData(0, 0, 256, 256);
      _ptElevTiles.set(key, img);
      return img;
    } catch (e) {
      _ptElevTiles.delete(key);   // 다음에 다시 해 볼 수 있게(오프라인이었을 수 있다)
      return null;
    }
  })();
  _ptElevTiles.set(key, job);
  return job;
}
// 한 점의 지형 표고(m). 못 받으면 null
async function pointElevM(lat, lon) {
  if (!(Math.abs(lat) < 85)) return null;
  const n = 1 << PT_ELEV_Z;
  const xf = (lon + 180) / 360 * n * 256;
  const latR = lat * Math.PI / 180;
  const yf = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n * 256;
  // 픽셀 중심 기준으로 둘레 네 픽셀을 보간한다(타일 경계를 넘을 수 있다)
  const px = xf - 0.5, py = yf - 0.5;
  const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
  const at = async (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const img = await _ptElevTile(((tx % n) + n) % n, ty);
    if (!img) return null;
    const i = ((gy - ty * 256) * 256 + (gx - tx * 256)) * 4, d = img.data;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  if ([a, b, c, d].some(v => v === null || !Number.isFinite(v))) return null;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

let _mapLpPopup = null, _mapLpMark = null;
function _mapLpClose() {
  try { if (_mapLpMark) { leafMap.removeLayer(_mapLpMark); _mapLpMark = null; } } catch (e) { _swallow(e); }
}
function mapLongPressAt(lat, lon) {
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  _mapLpClose();
  const btn = 'cursor:pointer;border-radius:4px;padding:6px 8px;font-size:12px;font-weight:bold;text-align:center;flex:1;';
  // 현재 위치(항공기)에서 이 점까지 — 자북 방위·거리
  let fromAc = '';
  try {
    if (Number.isFinite(S.lat) && Number.isFinite(S.lon)) {
      const d = distance(S.lat, S.lon, lat, lon);
      const b = Math.round(toMag(bearing(S.lat, S.lon, lat, lon))) % 360 || 360;
      fromAc = `현재 위치에서 ${String(b).padStart(3, '0')}°M · ${d < 10 ? d.toFixed(1) : Math.round(d)}NM`;
    }
  } catch (e) { _swallow(e); }
  const div = document.createElement('div');
  div.className = 'map-lp-pop';
  div.style.cssText = 'font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:12px;color:#333;line-height:1.5;min-width:220px;';
  div.innerHTML =
    `<div style="color:#b8860b;font-weight:bold;font-size:14px;margin-bottom:2px;">📍 지도 지점</div>` +
    `<div style="color:#222;font-size:13px;">${decToDMS(lat, true)} ${decToDMS(lon, false)}</div>` +
    `<div style="color:#777;font-size:11px;">${lat.toFixed(5)}, ${lon.toFixed(5)}</div>` +
    `<div class="map-lp-elev" style="margin-top:3px;font-size:13px;color:#555;">표고 조회 중…</div>` +
    (fromAc ? `<div style="color:#555;font-size:11px;">${fromAc}</div>` : '') +
    `<div style="display:flex;gap:5px;margin-top:7px;">` +
      `<span class="map-lp-copy" style="${btn}background:#eef3f7;color:#3b5a70;border:1px solid #3b5a7055;">📋 좌표 복사</span>` +
      `<span class="map-lp-add" style="${btn}background:#e3f2ee;color:#00796b;border:1px solid #00796b55;">✈ PLAN 추가</span>` +
    `</div>`;
  div.querySelector('.map-lp-copy').onclick = ev => fixCopyCoord(ev.currentTarget, '지도 지점', lat, lon);
  div.querySelector('.map-lp-add').onclick = () => mapLpAddToPlan(lat, lon);

  // 누른 자리 표시(창을 닫으면 걷는다)
  _mapLpMark = L.circleMarker([lat, lon], { radius: 7, color: '#000', weight: 2, fillColor: '#ffee00',
                                            fillOpacity: 0.9, interactive: false }).addTo(leafMap);
  _mapLpPopup = L.popup({ maxWidth: 280, offset: [0, -6], className: 'map-lp-popup' })
    .setLatLng([lat, lon]).setContent(div).openOn(leafMap);
  _mapLpPopup.on('remove', _mapLpClose);

  const elEl = div.querySelector('.map-lp-elev');
  pointElevM(lat, lon).then(m => {
    if (!elEl.isConnected) return;
    if (m === null) { elEl.textContent = '표고를 받지 못했습니다(연결 확인)'; elEl.style.color = '#b26a00'; return; }
    const ft = Math.round(m * 3.28084);
    elEl.innerHTML = `표고 <b style="color:#111;">${ft.toLocaleString()} ft</b> ` +
      `<span style="color:#777;">(${Math.round(m).toLocaleString()} m)</span>` +
      `<div style="color:#999;font-size:10px;">지형 자료(DEM) — 건물·장애물 높이는 들어 있지 않습니다</div>`;
    div.dataset.elevFt = String(ft);
  });
  return _mapLpPopup;
}
// PLAN 에 넣는다 — 이름은 십자위치(＋)와 같은 WP 번호를 이어 쓴다
function mapLpAddToPlan(lat, lon) {
  const cnt = S.wps.filter(w => /^WP\d*$/.test(w.ident)).length;
  const ident = 'WP' + (cnt + 1);
  pushWP({ ident, lat, lon });
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  try { uiToast(`${ident} 을(를) 비행계획에 넣었습니다`); } catch (e) { _swallow(e); }
  return ident;
}

// 화면 좌표 → 지도 위도·경도. HDG↑ 에서는 #map 이 자기 중심을 축으로 -HDG 만큼
// 돌아가 있으므로, 누른 점을 그만큼 되돌려 놓고 셈한다(Leaflet 은 회전을 모른다).
function mapClientToLatLng(clientX, clientY) {
  const el = leafMap.getContainer();
  const r = el.getBoundingClientRect();           // 돌아간 요소의 바깥 상자 — 중심은 같다
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let vx = clientX - cx, vy = clientY - cy;
  if (mapHdgUp) {
    const a = (Number(S.hdg) || 0) * Math.PI / 180;   // rotate(-HDG) 를 되돌리는 rotate(+HDG)
    const ux = vx * Math.cos(a) - vy * Math.sin(a);
    const uy = vx * Math.sin(a) + vy * Math.cos(a);
    vx = ux; vy = uy;
  }
  return leafMap.containerPointToLatLng([el.offsetWidth / 2 + vx, el.offsetHeight / 2 + vy]);
}

// ── 누르기 감지 ──────────────────────────────────────────────
// 손가락은 touch 이벤트로 본다. 안드로이드 크롬은 길게 누르면 contextmenu 를 띄우며
// pointer 이벤트를 취소(pointercancel)하기도 해서, 손을 뗐는지 알 수 없게 된다.
(function initMapLongPress() {
  const el = leafMap.getContainer();
  let timer = null, sx = 0, sy = 0, firedAt = 0;
  const skip = t => !!(t && t.closest && t.closest(
    '.leaflet-marker-icon, .leaflet-popup, .leaflet-control, button, input, select, textarea'));
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const start = (x, y, target) => {
    cancel();
    if (skip(target)) return;
    sx = x; sy = y;
    timer = setTimeout(() => {
      timer = null;
      try {
        const ll = mapClientToLatLng(sx, sy);
        firedAt = Date.now();
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { _swallow(e); } }
        mapLongPressAt(ll.lat, ll.lng);
      } catch (e) { _swallow(e); }
    }, MAP_LP_MS);
  };
  const moved = (x, y) => { if (timer && Math.hypot(x - sx, y - sy) > MAP_LP_MOVE_PX) cancel(); };

  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { cancel(); return; }      // 두 손가락 = 확대·축소
    const t = e.touches[0];
    start(t.clientX, t.clientY, e.target);
  }, { passive: true });
  el.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) moved(t.clientX, t.clientY); }, { passive: true });
  el.addEventListener('touchend', cancel, { passive: true });
  el.addEventListener('touchcancel', cancel, { passive: true });

  // 마우스(PC·DeX): 왼쪽 단추를 누른 채 1초, 또는 오른쪽 클릭
  el.addEventListener('mousedown', e => {
    if (e.button !== 0 || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) return;
    start(e.clientX, e.clientY, e.target);
  });
  el.addEventListener('mousemove', e => moved(e.clientX, e.clientY));
  el.addEventListener('mouseup', cancel);
  el.addEventListener('mouseleave', cancel);
  el.addEventListener('contextmenu', e => {
    e.preventDefault();                      // 브라우저 메뉴(이미지 저장 등)를 띄우지 않는다
    if (timer || Date.now() - firedAt < 1500) return;   // 손가락 길게 누르기 중이면 1초 타이머에 맡긴다
    if (skip(e.target)) return;
    const ll = mapClientToLatLng(e.clientX, e.clientY);
    firedAt = Date.now();
    mapLongPressAt(ll.lat, ll.lng);
  });
  // 지도가 움직이기 시작하면(끌기·확대) 길게 누르기가 아니다
  leafMap.on('movestart zoomstart', cancel);
  // 길게 누른 뒤 손을 떼면 click 이 따라온다 — 지도 click(자 재기 등)으로 새지 않게 삼킨다
  el.addEventListener('click', e => {
    if (Date.now() - firedAt < 700 && !(e.target.closest && e.target.closest('.leaflet-popup'))) {
      e.stopPropagation(); e.preventDefault();
    }
  }, true);
})();

function _drawFixLayer() {
  _clearFixLayer();
  _enrFixList().forEach(f => {
    const icon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="position:absolute;left:-10px;top:-11px;width:30px;height:30px;"></div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:9px solid #26c6da;filter:drop-shadow(0 0 1.5px #000);"></div>
        <div class="fix-lbl" style="position:absolute;left:11px;top:-2px;color:#4dd0e1;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${f.name}</div>
      </div>`,
      iconSize: [10, 9], iconAnchor: [5, 5], className: ''
    });
    const mk = L.marker([f.lat, f.lon], { icon, interactive: true });
    mk.bindPopup(_fixPopupHtml(f.name, f.lat, f.lon), { maxWidth: 260 });
    mk.addTo(leafMap);
    _fixMarkers.push(mk);
  });
}
function _clearFixLayer() {
  _fixMarkers.forEach(m => { try { leafMap.removeLayer(m); } catch(e){ _swallow(e); } });
  _fixMarkers = [];
}
// ── 접근절차 픽스 ─────────────────────────────────────────────
// 한서대학교 태안비행장 비행절차(2025-09-01) 별첨 7 "주요 Point 좌표" 기재값.
// 문서에 함께 적힌 기준점 라디얼/거리와 대조해 검증했다(거리 오차 0.01NM 이내,
// 방위차 +0.7°는 앱의 자편차 -9° 와 현지 실제 편차의 차이).
//   MAGUM = RWY16 시단, GOSUM = RWY34 시단 (제2장 제1절 6항과 일치)
// ※ RNP 접근절차 자체는 문서상 "훈련 목적용이며 공식 인가 절차가 아님" 이라
//   IFR_DB(절차)에는 넣지 않고, 지도 표시용 좌표로만 둔다.
const APP_FIX_DB = [
  { grp:'태안 RNP 16', name:'BACKA', lat:36.784667, lon:126.286167, note:'SOWON 070R 5NM' },
  { grp:'태안 RNP 16', name:'SOWON', lat:36.745167, lon:126.194500, note:'MAGUM 340R 10NM' },
  { grp:'태안 RNP 16', name:'MOSAN', lat:36.671833, lon:126.244000, note:'MAGUM 340R 5NM · FAF 1500ft' },
  { grp:'태안 RNP 16', name:'MAGUM', lat:36.598500, lon:126.293167, note:'RWY 16 시단' },
  { grp:'태안 RNP 34', name:'KWANG', lat:36.482000, lon:126.489333, note:'YUMOK 070R 5NM' },
  { grp:'태안 RNP 34', name:'YUMOK', lat:36.442500, lon:126.398000, note:'GOSUM 160R 10NM' },
  { grp:'태안 RNP 34', name:'CASLE', lat:36.516000, lon:126.349000, note:'GOSUM 160R 5NM · FAF 1500ft' },
  { grp:'태안 RNP 34', name:'GOSUM', lat:36.589333, lon:126.299833, note:'RWY 34 시단' },
  { grp:'태안 IFR',    name:'KODOK', lat:36.782806, lon:126.695472, note:'SOT 229R 24.7D' },
  { grp:'태안 IFR',    name:'NAMPO', lat:36.386111, lon:126.759722, note:'SAN 154R 23.4D' },
  { grp:'태안 IFR',    name:'SAN',   lat:36.710000, lon:126.482333, note:'서산 TACAN · ILS I-SAN 111.50' },
  // NOROO(N37°17'46" E127°19'09", KSM 141R 13.5D)는 문서 표에 취소선이 그어져 있어 제외.
  // PDF 벡터 검사에서 그 행의 모든 셀에만 가로 취소선이 걸린 것을 확인했다.
];
let _appFixMarkers = [];
let appFixOn = {};
try { appFixOn = JSON.parse(localStorage.getItem('appFixOn') || '{}') || {}; } catch(e) { appFixOn = {}; }
const _appFixGrps = () => { const g = []; APP_FIX_DB.forEach(f => { if (!g.includes(f.grp)) g.push(f.grp); }); return g; };
const _appFixAnyOn = () => _appFixGrps().some(g => appFixOn[g]);

function _drawAppFixLayer() {
  _clearAppFixLayer();
  APP_FIX_DB.filter(f => appFixOn[f.grp]).forEach(f => {
    const icon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="position:absolute;left:-10px;top:-11px;width:30px;height:30px;"></div>
        <div style="width:9px;height:9px;border:1.6px solid #ffb74d;transform:rotate(45deg);filter:drop-shadow(0 0 1.5px #000);"></div>
        <div class="fix-lbl" style="position:absolute;left:13px;top:-3px;color:#ffb74d;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${f.name}</div>
      </div>`,
      iconSize: [12, 12], iconAnchor: [6, 6], className: ''
    });
    const mk = L.marker([f.lat, f.lon], { icon, interactive: true });
    mk.bindPopup(_mapSymPopup({ title: `◇ ${f.name}`, color: '#b26a00', name: f.name,
      lat: f.lat, lon: f.lon, sub: f.grp, note: f.note }), { maxWidth: 260 });
    mk.addTo(leafMap);
    _appFixMarkers.push(mk);
  });
}
function _clearAppFixLayer() {
  _appFixMarkers.forEach(m => { try { leafMap.removeLayer(m); } catch(e){ _swallow(e); } });
  _appFixMarkers = [];
}

// ── FIX 패널 (ENR 항로 픽스 / 접근절차 픽스) ──
function toggleFixPanel() {
  const p = document.getElementById('fix-panel');
  const open = !p.classList.contains('open');
  p.classList.toggle('open', open);
  if (open) _fixRenderPanel();
  mapPanelOpened('fix-panel', open);
  _fixUpdateBtn();
}
function _fixUpdateBtn() {
  const p = document.getElementById('fix-panel');
  document.getElementById('fix-btn')
    .classList.toggle('active', fixLayerOn || _appFixAnyOn() || (p && p.classList.contains('open')));
}
function toggleFixLayer() {
  fixLayerOn = !fixLayerOn;
  if (fixLayerOn) _drawFixLayer(); else _clearFixLayer();
  try { localStorage.setItem('fixLayerOn', fixLayerOn ? '1' : '0'); } catch(e) { _swallow(e); }
  _fixRenderPanel(); _fixUpdateBtn();
}
function toggleAppFixGrp(grp) {
  appFixOn[grp] = !appFixOn[grp];
  _drawAppFixLayer();
  try { localStorage.setItem('appFixOn', JSON.stringify(appFixOn)); } catch(e) { _swallow(e); }
  _fixRenderPanel(); _fixUpdateBtn();
}
function _fixRenderPanel() {
  const p = document.getElementById('fix-panel');
  if (!p || !p.classList.contains('open')) return;
  let html = `<div class="fixp-hdr">항로 픽스</div>
    <label><input type="checkbox" ${fixLayerOn ? 'checked' : ''} onchange="toggleFixLayer()">
      <span style="color:#26c6da;">▲</span> ENR 항로 픽스 <span style="color:#678;">(${_enrFixList().length})</span></label>
    <div class="fixp-hdr" style="margin-top:6px;">접근절차 픽스</div>`;
  _appFixGrps().forEach(g => {
    const n = APP_FIX_DB.filter(f => f.grp === g).length;
    html += `<label><input type="checkbox" ${appFixOn[g] ? 'checked' : ''} onchange="toggleAppFixGrp('${g}')">
      <span style="color:#ffb74d;">◇</span> ${g} <span style="color:#678;">(${n})</span></label>`;
  });
  html += `<div style="color:#5a7a80;font-size:11px;line-height:1.5;padding:6px 3px 0;">
    태안 접근절차 픽스는 한서대 태안비행장 비행절차(2025-09-01) 별첨 7 기재 좌표입니다.
    RNP 절차는 문서상 훈련 목적용이라 IFR 절차 DB에는 넣지 않았습니다.</div>`;
  p.innerHTML = html;
}
// 저장된 상태 복원
if (fixLayerOn) { try { _drawFixLayer(); } catch(e) { _swallow(e); } }
try { if (_appFixAnyOn()) _drawAppFixLayer(); } catch(e) { _swallow(e); }
try { _fixUpdateBtn(); } catch(e) { _swallow(e); }

// AIRFIELD_INFO 는 js/data/airfield-info.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// ENR_ROUTES 는 js/data/enr-routes.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

let _awyLayers = [];
// 카테고리별 표시 상태: Conventional 항로 / RNAV 항로 / VOR 표지소
let awyCat = { conv: false, rnav: false, vor: false, aptvor: false, loc: false };
try {
  const s = JSON.parse(localStorage.getItem('awyCat') || 'null');
  // 이전 버전은 VOR이 한 항목이었으므로, 저장값에 aptvor가 없으면 vor 상태를 물려받는다
  if (s) awyCat = { conv: !!s.conv, rnav: !!s.rnav, vor: !!s.vor, loc: !!s.loc,
                    aptvor: s.aptvor === undefined ? !!s.vor : !!s.aptvor };
} catch(e) { _swallow(e); }

// 경유점 → 좌표 (VOR는 id 참조, 그 외는 내장 좌표)
function _awyWpCoord(w) {
  if (w.vor) {
    const v = ENR_VORS.find(x => x.id === w.n);
    return v ? [v.lat, v.lon] : null;
  }
  return (w.lat != null && w.lon != null) ? [w.lat, w.lon] : null;
}
function _drawAwyLayer() {
  _clearAwyLayer();
  // 항로선 (CONV=녹색, RNAV=하늘색) — 카테고리별 표시
  ENR_ROUTES.forEach(r => {
    if (r.type === 'RNAV' ? !awyCat.rnav : !awyCat.conv) return;
    const coordsAll = r.wps.map(_awyWpCoord);   // 경유점 인덱스 보존(미해결=null)
    const coords = coordsAll.filter(Boolean);
    if (coords.length < 2) return;
    const color = r.type === 'RNAV' ? '#4dd0e1' : '#8bc34a';
    const pl = L.polyline(coords, { color, weight: 2, opacity: 0.85 });
    pl.bindTooltip(`${r.route} (${r.type}) · ${r.wps.map(w => w.n).join(' – ')}`, { sticky: true });
    pl.bindPopup(`<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-size:12px;"><b style="color:${r.type === 'RNAV' ? '#00838f' : '#558b2f'};">${r.route}</b> <span style="color:#888;font-size:10px;">(${r.type})</span><br>${r.wps.map(w => w.n).join(' → ')}</div>`, { maxWidth: 280 });
    pl.addTo(leafMap); _awyLayers.push(pl);
    // 항로명 라벨 — 모든 구간 중앙에 표시(어느 구간에서 봐도 항로명 확인 가능)
    for (let i = 0; i < coords.length - 1; i++) {
      const midLat = (coords[i][0] + coords[i + 1][0]) / 2;
      const midLon = (coords[i][1] + coords[i + 1][1]) / 2;
      const lbl = L.marker([midLat, midLon], {
        icon: L.divIcon({
          html: `<div style="color:${color};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;background:rgba(0,0,0,0.55);padding:0 3px;border-radius:3px;transform:translate(-50%,-50%);">${r.route}</div>`,
          iconSize: [0, 0], className: ''
        }), interactive: false
      });
      lbl.addTo(leafMap); _awyLayers.push(lbl);
    }
    // 경유 픽스 점 + 이름 (FIX 레이어를 켜지 않아도 항로 경유점 확인 가능)
    r.wps.forEach((w, i) => {
      if (!coordsAll[i] || w.vor) return;   // VOR은 별도 육각형 심볼로 표시됨
      const mk = L.circleMarker(coordsAll[i], {
        radius: 3.5, color: '#fff', weight: 1, fillColor: color, fillOpacity: 1
      });
      mk.bindTooltip(`${w.n} (${r.route})`, { sticky: true });
      mk.bindPopup(_mapSymPopup({
        title: `▲ ${w.n}`, color: '#00788a', name: w.n,
        lat: coordsAll[i][0], lon: coordsAll[i][1], sub: `항로 ${r.route}`
      }), { maxWidth: 260 });
      mk.addTo(leafMap); _awyLayers.push(mk);
      const nmLbl = L.marker(coordsAll[i], {
        icon: L.divIcon({
          html: `<div class="fix-lbl" style="color:#eee;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;transform:translate(7px,-11px);">${w.n}</div>`,
          iconSize: [0, 0], className: ''
        }), interactive: false
      });
      nmLbl.addTo(leafMap); _awyLayers.push(nmLbl);
    });
  });
  // VOR 표지소 — 항로(ENR 4.1) VOR과 비행장 VOR을 각각 제어
  _drawVorGroup(enrVorList(),  '#8bc34a', '#aed581');   // 항로 VOR (연두)
  _drawVorGroup(aptVorList(),  '#ffb74d', '#ffcc80');   // 비행장 VOR (호박색)
  _drawLocGroup(locList());                             // 로컬라이저 (분홍)
}
function locList() { return awyCat.loc ? (typeof LOC_STATIONS !== 'undefined' ? LOC_STATIONS : []) : []; }
// 로컬라이저 — VOR 처럼 심볼 + 식별부호를 띄운다. 다만 LOC 는 '방향을 가진'
// 시설이라 접근 코스 쪽으로 뾰족한 삼각형으로 그려 VOR 육각형과 구별한다.
// 안테나는 접근하는 쪽의 반대편 끝(활주로 너머)에 있다 — 그림에서 그렇게 보인다.
function _drawLocGroup(list) {
  const col = '#f06292', lblCol = '#f8bbd0';
  list.forEach(v => {
    // 삼각형이 '항공기가 들어오는 쪽' 을 가리키도록 코스의 반대로 돌린다
    const rot = normA(toTrue(v.crs) + 180);
    const icon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="width:12px;height:12px;background:${col};filter:drop-shadow(0 0 1.5px #000);
                    clip-path:polygon(50% 0,100% 100%,0 100%);transform:rotate(${rot}deg);"></div>
        <div class="vor-lbl" style="position:absolute;left:15px;top:-1px;color:${lblCol};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${v.id} ${v.freq}</div>
      </div>`,
      iconSize: [12, 12], iconAnchor: [6, 6], className: ''
    });
    const mk = L.marker([v.lat, v.lon], { icon });
    mk.bindTooltip(`${v.name} RWY ${v.rwy} LOC (${v.id})<br>${v.freq} MHz · 접근 ` +
                   `${String(v.crs).padStart(3,'0')}°M${v.crsSrc ? '(산출)' : ''}`, { sticky: true });
    const dmeTxt = v.dme ? ` · DME CH ${v.dme.ch}` : '';
    // 접근 코스가 AIP 게재값이 아니면 어디서 낸 값인지 밝힌다
    const SRC = { pair: '반대편 LOC 안테나로 산출(±1°)',
                  gp:   'GP 안테나로 산출(±3°)',
                  rwy:  '활주로 표기값' };
    const crsNote = v.crsSrc ? ` · 접근 코스는 ${SRC[v.crsSrc] || '산출값'}` : '';
    mk.bindPopup(_mapSymPopup({
      title: `◮ ${v.id}`, color: col, name: v.id, lat: v.lat, lon: v.lon,
      sub: `${v.name} RWY ${v.rwy} LOC · ${v.freq} MHz · 접근 ${String(v.crs).padStart(3,'0')}°M` +
           (v.crsSrc ? '(산출)' : '') + (v.cat ? ` · ILS CAT ${v.cat}` : '') + dmeTxt,
      note: '※ 안테나는 활주로 반대편 끝에 있습니다' + crsNote,
      extra: [
        { label: 'NAV1 튜닝', onclick: `mapTuneNav('NAV1','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
        { label: 'NAV2 튜닝', onclick: `mapTuneNav('NAV2','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
      ]
    }), { maxWidth: 280 });
    mk.addTo(leafMap); _awyLayers.push(mk);
  });
}
// AWY 패널 분류용 목록
function enrVorList() { return awyCat.vor    ? ENR_VORS.filter(v => !v.apt) : []; }
// 비행장 VOR은 AIP 게재 항행표지이므로 잠금 없이 모두 표시(군 비행장 포함).
// CDU INFO 화면의 ALL 코드 게이트는 비행장 상세정보에만 적용되며 이 레이어와 무관하다.
function _aptVorVisible(v) { return !!v.apt; }
function aptVorList() { return awyCat.aptvor ? ENR_VORS.filter(_aptVorVisible) : []; }
// 육각형 심볼 + ID·주파수 라벨. 좌표가 공항 기준점 근사값(src:'ARP')이면 속을 비워 구분한다.
function _drawVorGroup(list, col, lblCol) {
  list.forEach(v => {
    const approx = v.src === 'ARP';
    const body = approx
      ? `<div style="width:13px;height:13px;background:${col};clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);opacity:0.35;filter:drop-shadow(0 0 1.5px #000);"></div>`
      : `<div style="width:13px;height:13px;background:${col};clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);filter:drop-shadow(0 0 1.5px #000);"></div>`;
    const icon = L.divIcon({
      html: `<div style="position:relative;">${body}
        <div style="position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;background:#0a0a0a;border-radius:50%;"></div>
        <div class="vor-lbl" style="position:absolute;left:16px;top:-1px;color:${lblCol};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${v.id}${v.freq ? ' ' + v.freq : ''}</div>
      </div>`,
      iconSize: [13, 13], iconAnchor: [6, 6], className: ''
    });
    const mk = L.marker([v.lat, v.lon], { icon });
    mk.bindTooltip(`${v.name} (${v.id})${v.freq ? '<br>' + v.freq + ' MHz' : ''}`, { sticky: true });
    mk.bindPopup(_mapSymPopup({
      title: `⬡ ${v.id}`, color: col, name: v.id, lat: v.lat, lon: v.lon,
      sub: `${v.name}${v.freq ? ' · ' + v.freq + ' MHz' : ''}`,
      note: approx ? '※ 좌표는 공항 기준점 근사값' : '',
      extra: v.freq ? [
        { label: 'NAV1 튜닝', onclick: `mapTuneNav('NAV1','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
        { label: 'NAV2 튜닝', onclick: `mapTuneNav('NAV2','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
      ] : []
    }), { maxWidth: 280 });
    mk.addTo(leafMap); _awyLayers.push(mk);
  });
}
function _clearAwyLayer() {
  _awyLayers.forEach(l => { try { leafMap.removeLayer(l); } catch(e){ _swallow(e); } });
  _awyLayers = [];
}
function _awySave() { try { localStorage.setItem('awyCat', JSON.stringify(awyCat)); } catch(e) { _swallow(e); } }
function _awyUpdateBtn() {
  const any = awyCat.conv || awyCat.rnav || awyCat.vor || awyCat.aptvor || awyCat.loc;
  const p = document.getElementById('awy-panel');
  document.getElementById('awy-btn').classList.toggle('active', any || (p && p.classList.contains('open')));
}
function toggleAwyCat(k) {
  awyCat[k] = !awyCat[k];
  _drawAwyLayer(); _awySave(); _awyUpdateBtn(); _awyRenderPanel();
}
function _awySetAll(on) {
  awyCat = { conv: on, rnav: on, vor: on, aptvor: on, loc: on };
  _drawAwyLayer(); _awySave(); _awyUpdateBtn(); _awyRenderPanel();
}
function _awyRenderPanel() {
  const p = document.getElementById('awy-panel'); if (!p) return;
  const rows = [
    ['conv', 'Conventional 항로', '#8bc34a', ENR_ROUTES.filter(r=>r.type==='CONV').length + '개'],
    ['rnav', 'RNAV(Area) 항로',   '#4dd0e1', ENR_ROUTES.filter(r=>r.type==='RNAV').length + '개'],
    ['vor',    '항로(ENR) VOR', '#aed581', ENR_VORS.filter(v=>!v.apt).length + '개소'],
    ['aptvor', '비행장 VOR',    '#ffb74d', ENR_VORS.filter(_aptVorVisible).length + '개소'],
    ['loc',    '로컬라이저(LOC)', '#f06292',
      (typeof LOC_STATIONS !== 'undefined' ? LOC_STATIONS.length : 0) + '개소'],
  ];
  p.innerHTML = `<div class="aspc-grp" style="color:#8bc34a;">항로(AWY) 표시
      <div style="flex-shrink:0;"><span onclick="_awySetAll(true)">모두</span><span onclick="_awySetAll(false)">해제</span></div></div>` +
    rows.map(([k, nm, col, cnt]) =>
      `<label class="aspc-item"><input type="checkbox" ${awyCat[k] ? 'checked' : ''} onchange="toggleAwyCat('${k}')">
        <span style="color:${col};">■</span> ${nm} <span style="color:#666;font-size:11px;">${cnt}</span></label>`).join('') +
    (typeof _lyPanelRows === 'function' ? _lyPanelRows() : '');   // NDB · 활주로 (12-layers.js)
}
function toggleAwyLayer() {   // AWY 버튼 → 카테고리 패널 열기/닫기
  const p = document.getElementById('awy-panel');
  const open = !p.classList.contains('open');
  p.classList.toggle('open', open);
  if (open) _awyRenderPanel();
  mapPanelOpened('awy-panel', open);
  _awyUpdateBtn();
}
// 저장된 상태 복원
try { _drawAwyLayer(); _awyUpdateBtn(); } catch(e) { _swallow(e); }

// AIRSPACE_DB 는 js/data/airspace.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// ── 공역(Airspace) 오버레이 — 항목별 시현/미시현 ──
const _aspcColors={};
(function(){ const pal=['#26a69a','#ef5350','#42a5f5','#ffa726','#ab47bc','#66bb6a','#ec407a','#8d6e63','#78909c','#d4e157','#5c6bc0','#ff7043','#29b6f6','#9ccc65','#f06292','#ffca28','#26c6da','#7e57c2','#c0ca33','#8bc34a','#e57373'];
  let i=0; AIRSPACE_DB.forEach(a=>{ if(!(a.grp in _aspcColors)) _aspcColors[a.grp]=pal[i++%pal.length]; });})();
const _aspcLayers={};   // id -> [layers]
let aspcOn={};
try { aspcOn=JSON.parse(localStorage.getItem('aspcOn')||'{}'); } catch(e){ aspcOn={}; }

function _aspcDraw(item){
  _aspcClear(item.id);
  const color=_aspcColors[item.grp];
  const tip=`${item.grp} · ${item.name}`+(item.alt?`<br>${item.alt}`:'');
  const ls=[];
  // 모든 공역은 테두리만 그린다 — 내부를 채우면 그 위의 심볼(FIX·VOR·공항)을 터치할 수 없다.
  // 테두리 선 자체는 터치 가능하게 두어 공역 정보 툴팁을 유지한다.
  // 단 FIR·KADIZ는 경계선이 워낙 길어 다른 요소와 겹치므로 선까지 클릭 통과시킨다.
  const lineOnly = (item.grp === 'FIR' || item.grp === 'KADIZ');
  const style = { color, weight:1.5, opacity:0.9, fill:false, interactive: !lineOnly };
  let sh = null;
  if(item.poly)        sh = L.polygon(item.poly, style);
  else if(item.circle) sh = L.circle(item.circle.c, Object.assign({ radius:item.circle.r*1852 }, style));
  if(sh){
    if(!lineOnly) sh.bindTooltip(tip,{sticky:true});
    sh.addTo(leafMap); ls.push(sh);
  }
  _aspcLayers[item.id]=ls;
}
function _aspcClear(id){ (_aspcLayers[id]||[]).forEach(l=>{try{leafMap.removeLayer(l);}catch(e){ _swallow(e); }}); _aspcLayers[id]=[]; }
function _aspcSave(){ try{ localStorage.setItem('aspcOn',JSON.stringify(aspcOn)); }catch(e){ _swallow(e); } }
function toggleAspcItem(id){
  aspcOn[id]=!aspcOn[id];
  const item=AIRSPACE_DB.find(a=>a.id===id);
  if(aspcOn[id]&&item) _aspcDraw(item); else _aspcClear(id);
  _aspcSave(); _aspcUpdateBtn();
}
function _aspcGroupSet(grp,on){
  AIRSPACE_DB.filter(a=>a.grp===grp).forEach(a=>{
    aspcOn[a.id]=on;
    if(on)_aspcDraw(a); else _aspcClear(a.id);
    const cb=document.getElementById('aspc-cb-'+a.id); if(cb)cb.checked=on;
  });
  _aspcSave(); _aspcUpdateBtn();
  _aspcRenderPanel();   // 헤더 ON 카운트 갱신
}
function _aspcUpdateBtn(){
  const any=AIRSPACE_DB.some(a=>aspcOn[a.id]);
  document.getElementById('aspc-btn').classList.toggle('active',any||document.getElementById('aspc-panel').classList.contains('open'));
}
const _aspcOpen = {};   // 그룹 펼침 상태 (기본: 모두 접힘)
function _aspcToggleGrp(g){
  _aspcOpen[g] = !_aspcOpen[g];
  _aspcRenderPanel();
}
function _aspcRenderPanel(){
  const p=document.getElementById('aspc-panel');
  const grps=[]; AIRSPACE_DB.forEach(a=>{ if(!grps.includes(a.grp)) grps.push(a.grp); });
  let html='';
  grps.forEach(g=>{
    const col=_aspcColors[g];
    const open=!!_aspcOpen[g];
    const onCnt=AIRSPACE_DB.filter(a=>a.grp===g&&aspcOn[a.id]).length;
    html+=`<div class="aspc-grp" style="color:#fff;cursor:pointer;" onclick="_aspcToggleGrp('${g}')">
      <span style="border:none;background:none;padding:0;margin:0;color:#fff;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${open?'▼':'▶'} <span style="color:${col};">■</span> ${g}${onCnt?` <b style=\"color:#fff;\">(${onCnt})</b>`:''}</span>
      <div style="flex-shrink:0;" onclick="event.stopPropagation()"><span onclick="_aspcGroupSet('${g}',true)">모두</span><span onclick="_aspcGroupSet('${g}',false)">해제</span></div></div>`;
    if(open){
      AIRSPACE_DB.filter(a=>a.grp===g).forEach(a=>{
        html+=`<label class="aspc-item"><input type="checkbox" id="aspc-cb-${a.id}" ${aspcOn[a.id]?'checked':''} onchange="toggleAspcItem('${a.id}')">
          <span style="color:${col};">■</span> ${a.name}${a.alt?` <span style=\"color:#666;font-size:11px;\">${a.alt}</span>`:''}</label>`;
      });
    }
  });
  p.innerHTML=html;
}
function toggleAspcPanel(){
  const p=document.getElementById('aspc-panel');
  const open=!p.classList.contains('open');
  p.classList.toggle('open',open);
  if(open)_aspcRenderPanel();
  mapPanelOpened('aspc-panel', open);
  _aspcUpdateBtn();
}
// 저장된 표시 상태 복원
try { AIRSPACE_DB.forEach(a=>{ if(aspcOn[a.id]) _aspcDraw(a); }); _aspcUpdateBtn(); } catch(e){ _swallow(e); }

// ── Flight Plan IFR DB를 AIP ENR 데이터로 동기화 (항로·픽스 단일 소스) ──
(function syncIfrDbFromAip() {
  try {
    // ① 픽스: AIP 픽스 149개 + VOR id → IFR_FIXES 갱신/추가 (기존 오류 좌표 덮어씀)
    _enrFixList().forEach(f => { IFR_FIXES[f.name] = { lat: +f.lat.toFixed(5), lon: +f.lon.toFixed(5) }; });
    ENR_VORS.forEach(v => { IFR_FIXES[v.id] = { lat: v.lat, lon: v.lon }; });
    // ② 항로: 임시 항로망 전면 교체 → AIP ENR 3.1/3.2의 53개 항로
    Object.keys(IFR_AIRWAYS).forEach(k => delete IFR_AIRWAYS[k]);
    ENR_ROUTES.forEach(r => { IFR_AIRWAYS[r.route] = r.wps.map(w => w.n); });
    // ②-b 터미널 픽스 등록(항로 픽스에 없는 SID 전용 지점)
    Object.entries(TERMINAL_FIXES).forEach(([k,v]) => { if (!IFR_FIXES[k]) IFR_FIXES[k] = { lat:v[0], lon:v[1] }; });
    // ③ SID/STAR/APP 절차 경유점 좌표를 AIP 픽스와 동기화(이름 일치 시)
    Object.values(IFR_DB).forEach(ap => {
      ['sids', 'stars', 'approaches'].forEach(k => (ap[k] || []).forEach(proc => {
        (proc.wps || []).forEach(wp => {
          const f = IFR_FIXES[wp.ident];
          if (f) { wp.lat = f.lat; wp.lon = f.lon; }
        });
      }));
    });
  } catch(e) { console.warn('IFR DB 동기화 실패:', e); }
})();

// ══════════════════════════════════════════════════════════════════
//  NOTAM — 단추 하나로 '국내 유효 고시보' 를 지도에 그린다
// ══════════════════════════════════════════════════════════════════
// GitHub Actions 가 2시간마다 항공정보통합관리(aim.koca.go.kr)에서 국내 유효 NOTAM 과
// 그 도형을 받아 notam.json 한 장으로 올려 둔다(scripts/notam_scrape.py → 'notam-data'
// 가지). 앱은 그것을 raw.githubusercontent.com(CORS 허용)에서 읽는다 — ATIS 와 같은 길.
//
//  · 누르면 받아서 곧바로 그리고, 다시 누르면 걷는다. 지도는 옮기지 않는다(비행 중).
//  · 이미 끝난 고시보는 거른다. 아직 시작 전(24시간 안)인 것은 점선으로 그린다.
//  · 받은 자료는 기기에 남겨 둔다 — 못 받으면(오프라인) 그것으로 그리고 그렇다고 알린다.
//  · 자료가 오래됐으면(수집이 멈춘 것) 알린다.
//  · 종전처럼 사이트에서 내려받은 KML/GPX 파일로 그리는 길은 '파일로 불러오기' 로 남긴다.
const NOTAM_RELAY_URL = 'https://raw.githubusercontent.com/thdenfl-source/Map/notam-data/notam.json';
const NOTAM_CACHE_KEY = 'notamRelayCache';
const NOTAM_STALE_MS = 6 * 3600 * 1000;      // 수집은 2시간 간격 — 6시간 넘으면 멈춘 것
const NOTAM_FETCH_MS = 9000;
const NOTAM_MAX_Q_NM = 100;                  // Q줄 반경만 있는 것은 이보다 넓으면 그리지 않는다

let _notamLayers = [];
let _notamActive = false;
let _notamSrc = '';          // 'relay' | 'file'
let _notamLoadSeq = 0;       // 받는 사이에 끄면 늦게 온 답은 버린다
let _notamState = null;      // 창에 적을 것 — { gen, fromCache, err, shown, upcoming, expired, undrawn, total }

function _notamClear() {
  _notamLayers.forEach(l => { try { leafMap.removeLayer(l); } catch(e){ _swallow(e); } });
  _notamLayers = [];
}
function _notamSetActive(on) {
  _notamActive = !!on;
  const b = document.getElementById('notam-btn');
  if (b) { b.classList.toggle('active', _notamActive); b.classList.remove('loading'); }
}

function toggleNotamLayer() {
  if (_notamActive || document.getElementById('notam-btn')?.classList.contains('loading')) {
    _notamLoadSeq++;
    _notamClear();
    _notamSrc = '';
    _notamSetActive(false);
    closeNotamPanel();
    return;
  }
  loadNotamRelay();
}

function openNotamFile() {
  const inp = document.getElementById('notamFileInput');
  if (inp) inp.click();
}

function _notamCacheGet() {
  try {
    const s = localStorage.getItem(NOTAM_CACHE_KEY);
    if (!s) return null;
    const d = JSON.parse(s);
    return d && Array.isArray(d.notams) ? d : null;
  } catch (e) { _swallow(e); return null; }
}
function _notamCachePut(text) {
  try { localStorage.setItem(NOTAM_CACHE_KEY, text); } catch (e) { _swallow(e); }
}

async function _notamFetch() {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), NOTAM_FETCH_MS);
  try {
    const r = await fetch(NOTAM_RELAY_URL, { signal: ctl.signal, cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    const d = JSON.parse(text);
    if (!d || !Array.isArray(d.notams)) throw new Error('자료 형식이 다릅니다');
    return { d, text };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('응답이 없습니다(시간 초과)');
    throw e;
  } finally { clearTimeout(to); }
}

// 받아서 그린다. 못 받으면 기기에 남은 마지막 자료로, 그것도 없으면 알린다.
async function loadNotamRelay() {
  const seq = ++_notamLoadSeq;
  const btn = document.getElementById('notam-btn');
  if (btn) btn.classList.add('loading');
  let data = null, err = null, fromCache = false;
  try {
    const { d, text } = await _notamFetch();
    data = d;
    _notamCachePut(text);
  } catch (e) {
    err = e;
    data = _notamCacheGet();
    fromCache = !!data;
  }
  if (seq !== _notamLoadSeq) return;            // 받는 사이에 껐다
  if (btn) btn.classList.remove('loading');
  if (!data) {
    _notamState = { err: _notamErrTxt(err), none: true };
    _notamSetActive(false);
    _notamRenderPanel(true);
    uiToast('NOTAM 자료를 받지 못했습니다', 'warn', 3500);
    return;
  }
  _notamSrc = 'relay';
  _notamDraw(data, { fromCache, err: err ? _notamErrTxt(err) : '' });
}

function _notamErrTxt(e) {
  const m = String((e && e.message) || e || '');
  if (/HTTP 404/.test(m)) return '수집 자료가 아직 없습니다(첫 수집 전)';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return '인터넷에 닿지 않습니다';
  return m || '알 수 없는 오류';
}

// 고시보의 종류에 따라 색 — 공역 제한(R) · 경고(W) · 공역 구성(A) · 나머지(비행장·항법시설 등)
function _notamColor(q) {
  const c = String(q || '').toUpperCase();
  if (/^QR/.test(c)) return '#ff3b30';
  if (/^QW/.test(c)) return '#ff9800';
  if (/^QA/.test(c)) return '#b388ff';
  return '#ffd54f';
}

// 이름만 적힌 공역(RK R108D 등)은 앱의 공역 자료에서 경계를 찾는다
function _notamAreaShapes(ident) {
  if (typeof AIRSPACE_DB === 'undefined') return [];
  const id = String(ident).toUpperCase();
  return AIRSPACE_DB.filter(a => {
    const first = String(a.name || '').toUpperCase().split(/\s+/)[0];
    return first === id || String(a.id || '').toUpperCase().endsWith('_' + id);
  });
}

// 지금 기준 상태 — 'active' | 'upcoming' | 'expired'
function _notamPhase(n, now) {
  const to = n.to ? Date.parse(n.to) : NaN;
  if (isFinite(to) && to <= now) return 'expired';
  const fr = n.from ? Date.parse(n.from) : NaN;
  if (isFinite(fr) && fr > now) return 'upcoming';
  return 'active';
}

function _notamDur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return m + '분';
  const h = Math.floor(m / 60);
  if (h < 48) return h + '시간' + (m % 60 && h < 6 ? ' ' + (m % 60) + '분' : '');
  return Math.floor(h / 24) + '일' + (h % 24 ? ' ' + (h % 24) + '시간' : '');
}

function _notamPhaseHtml(n, now) {
  const ph = _notamPhase(n, now);
  const st = n.est ? ' (EST)' : '';
  if (ph === 'upcoming')
    return `<div class="ntm-ph up">예정 · ${_notamDur(Date.parse(n.from) - now)} 뒤 시작 (${_fmtNotamDt(_notamYmd(n.from))})</div>`;
  if (!n.to) return '<div class="ntm-ph on">발효 중 · 종료 없음(PERM)</div>';
  return `<div class="ntm-ph on">발효 중 · ${_notamDur(Date.parse(n.to) - now)} 남음${st}</div>`;
}
// ISO → NOTAM 표기(yymmddhhmm) — 팝업의 시각 형식을 하나로 맞춘다
function _notamYmd(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = v => String(v).padStart(2, '0');
  return p(d.getUTCFullYear() % 100) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes());
}

function _notamDraw(data, meta) {
  _notamClear();
  const now = Date.now();
  const list = Array.isArray(data.notams) ? data.notams : [];
  let shown = 0, upcoming = 0, expired = 0, undrawn = 0;
  const flat = [];                             // 도형 없는 것(FIR 전역 안내 등) — 창에 글로 늘어놓는다
  const popOpts = { maxWidth: 320 };
  list.forEach(n => {
    if (!n || typeof n !== 'object') return;
    const ph = _notamPhase(n, now);
    if (ph === 'expired') { expired++; return; }
    if (ph === 'upcoming') upcoming++;
    const col = _notamColor(n.qcode);
    const base = { color: col, weight: 1.5, opacity: 0.95, fillColor: col, fillOpacity: 0.07 };
    if (ph === 'upcoming') Object.assign(base, { dashArray: '6 5', opacity: 0.7, fillOpacity: 0.03 });
    const title = `${n.no || ''}${n.loc ? ' · ' + n.loc : ''}`;
    const html = _notamPopupHtml(title, n.raw || n.text || '', _notamPhaseHtml(n, now));
    const add = l => { l.bindPopup(html, popOpts); l.addTo(leafMap); l._notam = n.no; _notamLayers.push(l); };
    let drew = 0;
    const ok = p => Array.isArray(p) && p.length && p.every(x => Array.isArray(x) && isFinite(x[0]) && isFinite(x[1]));
    (n.polys || []).forEach(p => { if (ok(p) && p.length >= 3) { add(L.polygon(p, base)); drew++; } });
    (n.circles || []).forEach(c => {
      if (!c || !ok([c.c]) || !(c.r > 0)) return;
      const st = c.exc ? Object.assign({}, base, { color: '#9e9e9e', dashArray: '3 4', fillOpacity: 0 }) : base;
      add(L.circle(c.c, Object.assign({ radius: c.r * 1852 }, st))); drew++;
    });
    (n.lines || []).forEach(p => {
      if (!ok(p) || p.length < 2) return;
      add(L.polyline(p, Object.assign({}, base, { weight: 1, dashArray: '2 4', fill: false }))); drew++;
    });
    if (!drew && n.areas) n.areas.forEach(a => _notamAreaShapes(a).forEach(s => {
      if (s.poly) { add(L.polygon(s.poly, base)); drew++; }
      else if (s.circle) { add(L.circle(s.circle.c, Object.assign({ radius: s.circle.r * 1852 }, base))); drew++; }
    }));
    if (!drew && ok([n.center]) && n.radiusNm > 0 && n.radiusNm <= NOTAM_MAX_Q_NM) {
      add(L.circle(n.center, Object.assign({ radius: n.radiusNm * 1852 }, base))); drew++;
    }
    if (drew) shown++;
    else { undrawn++; if (!/^QKKKK/i.test(n.qcode || '')) flat.push(n); }
  });
  const gen = Date.parse(data.generated || '');
  _notamState = { gen, fromCache: !!meta.fromCache, err: meta.err || '', shown, upcoming, expired, undrawn,
                  total: list.length - expired, file: !!meta.file, name: meta.name || '', flat };
  _notamSetActive(true);
  _notamRenderPanel(true);
  // 알림 — 오래됐거나 마지막 자료로 그렸으면 경고로
  const age = isFinite(gen) ? now - gen : NaN;
  if (meta.fromCache) uiToast(`오프라인 — 기기에 남은 NOTAM(${isFinite(age) ? _notamDur(age) + ' 전' : '시각 모름'})으로 그렸습니다`, 'warn', 4500);
  else if (isFinite(age) && age > NOTAM_STALE_MS) uiToast(`NOTAM 자료가 ${_notamDur(age)} 전 것입니다 — 수집이 멈췄을 수 있습니다`, 'warn', 4500);
  else uiToast(`NOTAM ${shown}건 표시${upcoming ? ` (예정 ${upcoming})` : ''}`);
}

// ── NOTAM 창 — 받은 시각 · 건수 · 새로 받기 · 파일로 불러오기 · 끄기 ──
function _notamRenderPanel(open) {
  const p = document.getElementById('notam-panel');
  if (!p) return;
  const s = _notamState || {};
  const now = Date.now();
  let h = '<div class="ntm-hdr">NOTAM — 국내 유효 고시보</div>';
  if (s.none) {
    h += `<div class="ntm-warn">자료를 받지 못했습니다<br><small>${_escHtml(s.err || '')}</small></div>`;
    h += '<div class="ntm-dim">기기에 남은 자료도 없습니다. 사이트에서 내려받은 KML/GPX 파일로 그릴 수 있습니다.</div>';
  } else if (s.file) {
    h += `<div class="ntm-row">파일: <b>${_escHtml(s.name || '')}</b> · ${s.shown}개 도형</div>`;
    h += '<div class="ntm-dim">파일 자료는 기간을 거르지 않습니다 — 내려받은 시점의 것입니다.</div>';
  } else {
    const age = isFinite(s.gen) ? now - s.gen : NaN;
    const stale = isFinite(age) && age > NOTAM_STALE_MS;
    const at = isFinite(s.gen) ? new Date(s.gen).toISOString().slice(5, 16).replace('T', ' ') + 'Z' : '모름';
    h += `<div class="ntm-row">수집 <b>${at}</b> <span class="${stale ? 'ntm-bad' : 'ntm-ok'}">(${isFinite(age) ? _notamDur(age) + ' 전' : '?'})</span></div>`;
    if (s.fromCache) h += `<div class="ntm-warn">오프라인 — 기기에 남은 마지막 자료입니다<br><small>${_escHtml(s.err || '')}</small></div>`;
    else if (stale) h += '<div class="ntm-warn">자료가 오래됐습니다 — 수집이 멈췄을 수 있습니다. 비행 전 AIM 에서 확인하십시오.</div>';
    h += `<div class="ntm-row">지도 표시 <b>${s.shown}</b>건` +
         (s.upcoming ? ` · <span class="ntm-up">예정 ${s.upcoming}</span>` : '') + '</div>';
    h += `<div class="ntm-dim">유효 ${s.total}건 중 도형 없음 ${s.undrawn}건(체크리스트 · FIR 전역 등)` +
         (s.expired ? ` · 기간 지나 거름 ${s.expired}건` : '') + '</div>';
    if (s.flat && s.flat.length) {
      h += `<details class="ntm-more"><summary>지도에 없는 고시보 ${s.flat.length}건 (FIR 전역 안내 등)</summary>` +
           s.flat.map((n, i) => `<div class="ntm-li" onclick="_notamShowFlat(${i})"><b>${_escHtml(n.no || '')}</b> ` +
             `${_escHtml(String(n.text || '').replace(/\s+/g, ' ').slice(0, 90))}</div>`).join('') + '</details>';
    }
    h += '<div class="ntm-legend"><span style="color:#ff3b30">■</span>공역 제한 <span style="color:#ff9800">■</span>경고 ' +
         '<span style="color:#b388ff">■</span>공역·항로 <span style="color:#ffd54f">■</span>비행장·시설 <span class="ntm-dash">┅</span>예정</div>';
  }
  h += '<div class="ntm-btns">' +
       '<button type="button" onclick="loadNotamRelay()">새로 받기</button>' +
       '<button type="button" onclick="openNotamFile()">파일로 불러오기</button>' +
       (_notamActive ? '<button type="button" onclick="toggleNotamLayer()">끄기</button>' : '') +
       '<button type="button" onclick="closeNotamPanel()">닫기</button></div>';
  h += '<div class="ntm-dim">참고용입니다. 비행 전에는 AIM Korea 의 최신 NOTAM 을 확인하십시오.</div>';
  p.innerHTML = h;
  if (open && !p.classList.contains('open')) {
    p.classList.add('open');
    mapPanelOpened('notam-panel', true);
  } else if (p.classList.contains('open')) {
    requestAnimationFrame(() => { try { anchorMapPanel('notam-panel'); } catch (e) { _swallow(e); } });
  }
}
function _notamShowFlat(i) {
  const n = _notamState && _notamState.flat && _notamState.flat[i];
  if (n) uiAlert(`${n.no || ''}${n.loc ? ' · ' + n.loc : ''}\n\n${n.raw || n.text || ''}`);
}
function closeNotamPanel() {
  const p = document.getElementById('notam-panel');
  if (!p || !p.classList.contains('open')) return;
  p.classList.remove('open');
  mapPanelOpened('notam-panel', false);
  // 창을 닫아도 레이어가 켜져 있으면 단추는 켜진 채로
  _notamSetActive(_notamActive);
}

function loadNotamFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const text = e.target.result;
    const isKml = file.name.toLowerCase().endsWith('.kml');
    try {
      const features = isKml ? _parseKml(text) : _parseGpx2(text);
      _notamLoadSeq++;
      _notamClear();
      features.forEach(f => {
        const popup = _notamPopupHtml(f.name, f.desc);
        const popupOpts = { maxWidth: 320 };
        let layer;
        if (f.type === 'point') {
          layer = L.circleMarker([f.lat, f.lon], {
            radius: 6, color: '#ff9800', fillColor: '#ff9800', fillOpacity: 0.8, weight: 2
          }).bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
          // 폴리곤/다각형 영역 추가 (텍스트 좌표열 파싱)
          const notamText = f.name + '\n' + (f.desc || '');
          const polyCoords = _extractNotamPolygon(notamText);
          if (polyCoords) {
            const poly = L.polygon(polyCoords, {
              color: '#ff0000', weight: 0.5, opacity: 1, fill: false
            }).bindPopup(popup, popupOpts);
            poly.addTo(leafMap);
            _notamLayers.push(poly);
          } else {
            // 폴리곤 없으면 반경 원 표시
            const radiusM = _extractNotamRadius(notamText);
            if (radiusM) {
              const circle = L.circle([f.lat, f.lon], {
                radius: radiusM,
                color: '#ff0000', weight: 0.5, opacity: 1,
                fill: false
              }).bindPopup(popup, popupOpts);
              circle.addTo(leafMap);
              _notamLayers.push(circle);
            }
          }
        } else if (f.type === 'line') {
          layer = L.polyline(f.coords, { color: '#ff0000', weight: 0.5, opacity: 1 })
            .bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
        } else if (f.type === 'polygon') {
          layer = L.polygon(f.coords, { color: '#ff0000', weight: 0.5, fill: false })
            .bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
        }
      });
      if (_notamLayers.length === 0) {
        const hasPm = isKml ? _xmlAll(new DOMParser().parseFromString(text, 'application/xml'), 'Placemark').length : 0;
        const hasWpt = !isKml ? _xmlAll(new DOMParser().parseFromString(text, 'application/xml'), 'wpt').length + _xmlAll(new DOMParser().parseFromString(text, 'application/xml'), 'trkpt').length : 0;
        _notamSetActive(false);
        if (isKml && hasPm === 0)
          uiAlert('표시할 지형지물이 없습니다.\n\n이 KML 파일에 Placemark(위치/도형) 데이터가 없습니다.\nNOTAM 좌표 정보가 포함된 KML 파일을 사용해 주세요.');
        else if (!isKml && hasWpt === 0)
          uiAlert('표시할 지형지물이 없습니다.\n\n이 GPX 파일에 wpt/trkpt 데이터가 없습니다.');
        else
          uiAlert('표시할 지형지물이 없습니다.\n(좌표가 누락되었거나 지원하지 않는 형식입니다)');
        return;
      }
      _notamSrc = 'file';
      _notamState = { file: true, name: file.name, shown: _notamLayers.length };
      _notamSetActive(true);
      _notamRenderPanel(false);
      const group = L.featureGroup(_notamLayers);
      leafMap.fitBounds(group.getBounds().pad(0.1));
    } catch(err) {
      uiAlert('파일 파싱 오류: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ── NOTAM 텍스트 좌표 파싱 ───────────────────────────────
// DMS 좌표 한 토큰을 십진도로 변환
// 지원: 3700N / 12700E / 370000N / 1270000E / N3700 / E12700 / N370000 / E1270000
function _parseDms(s) {
  s = s.trim().toUpperCase().replace(/\s/g,'');
  let m;
  // 접미사형: digits + 반구
  m = s.match(/^(\d{4,7})([NS])$/);
  if (m) {
    const d = m[1];
    const [deg, min, sec] = d.length >= 6
      ? [+d.slice(0,2), +d.slice(2,4), +d.slice(4,6)]
      : [+d.slice(0,2), +d.slice(2,4), 0];
    const v = deg + min/60 + sec/3600;
    return m[2]==='N' ? v : -v;
  }
  m = s.match(/^(\d{5,8})([EW])$/);
  if (m) {
    const d = m[1];
    const [deg, min, sec] = d.length >= 7
      ? [+d.slice(0,3), +d.slice(3,5), +d.slice(5,7)]
      : [+d.slice(0,3), +d.slice(3,5), 0];
    const v = deg + min/60 + sec/3600;
    return m[2]==='E' ? v : -v;
  }
  // 접두사형: 반구 + digits
  m = s.match(/^([NS])(\d{4,7})$/);
  if (m) {
    const d = m[2];
    const [deg, min, sec] = d.length >= 6
      ? [+d.slice(0,2), +d.slice(2,4), +d.slice(4,6)]
      : [+d.slice(0,2), +d.slice(2,4), 0];
    const v = deg + min/60 + sec/3600;
    return m[1]==='N' ? v : -v;
  }
  m = s.match(/^([EW])(\d{5,8})$/);
  if (m) {
    const d = m[2];
    const [deg, min, sec] = d.length >= 7
      ? [+d.slice(0,3), +d.slice(3,5), +d.slice(5,7)]
      : [+d.slice(0,3), +d.slice(3,5), 0];
    const v = deg + min/60 + sec/3600;
    return m[1]==='E' ? v : -v;
  }
  return null;
}

// NOTAM 설명 텍스트에서 위경도 쌍 목록을 추출 → 3점 이상이면 폴리곤 반환
// 한국 NOTAM E) 항목 형식 예:
//   370000N 1270000E - 370000N 1273000E - 373000N 1273000E - ...
//   N3700 E12700 TO N3730 E12730
function _extractNotamPolygon(text) {
  if (!text) return null;
  const t = text.toUpperCase();
  const pairs = [];

  // 접미사형: DDMM(SS)N DDDMM(SS)E (공백 0~3개로 분리)
  const re1 = /(\d{4,7}[NS])[\s]{0,3}(\d{5,8}[EW])/g;
  let m;
  while ((m = re1.exec(t)) !== null) {
    const lat = _parseDms(m[1]), lon = _parseDms(m[2]);
    if (lat !== null && lon !== null) pairs.push([lat, lon]);
  }

  // 접두사형: N/SDDMM(SS) E/WDDDMM(SS)
  if (pairs.length === 0) {
    const re2 = /([NS]\d{4,7})[\s]{1,3}([EW]\d{5,8})/g;
    while ((m = re2.exec(t)) !== null) {
      const lat = _parseDms(m[1]), lon = _parseDms(m[2]);
      if (lat !== null && lon !== null) pairs.push([lat, lon]);
    }
  }

  if (pairs.length < 3) return null;

  // 첫 점과 마지막 점이 같으면(닫힌 링) 마지막 제거
  const [f, l] = [pairs[0], pairs[pairs.length-1]];
  if (Math.abs(f[0]-l[0]) < 0.0001 && Math.abs(f[1]-l[1]) < 0.0001) pairs.pop();

  return pairs.length >= 3 ? pairs : null;
}

// NOTAM 텍스트에서 반경(미터) 추출
// 우선순위: ① Q라인 좌표+반경 필드(가장 권위 있음) → ② 본문 자유 텍스트 패턴
function _extractNotamRadius(text) {
  if (!text) return null;
  const t = text.toUpperCase();

  // ① Q라인 마지막 필드: <lat><lon><radius>
  //    좌표 = DDMM[N/S]DDDMM[E/W] (초 단위 없음), 반경 = 3자리 NM
  const qm = t.match(/Q\)[^\n]*?(\d{4}[NS]\d{5}[EW])(\d{3})\b/);
  if (qm) {
    const r = parseInt(qm[2], 10);
    if (r > 0 && r < 1000) return r * 1852;   // 999NM 미만이면 유효
  }

  // ② 본문 자유 텍스트 — NM 단위
  const num = '(\\d+(?:\\.\\d+)?)';
  const nmPats = [
    new RegExp(`RADIUS\\s+OF\\s+${num}\\s*NM`),
    new RegExp(`RADIUS[:\\s]+${num}\\s*NM`),
    new RegExp(`${num}\\s*NM\\s+RADIUS`),
    new RegExp(`WITHIN\\s+(?:A\\s+)?${num}\\s*NM`),
    new RegExp(`${num}\\s*NM\\s+(?:OF|FROM)\\b`),
    new RegExp(`CIRCLE[^,\\n]*?${num}\\s*NM`),
    new RegExp(`반경\\s*${num}\\s*(?:NM|해리)`),
  ];
  for (const p of nmPats) {
    const m = t.match(p);
    if (m) return parseFloat(m[1]) * 1852;
  }

  // ③ 미터/킬로미터 단위 (드물지만 일부 NOTAM 사용)
  let m = t.match(new RegExp(`RADIUS[:\\s]+${num}\\s*KM`)) || t.match(new RegExp(`${num}\\s*KM\\s+RADIUS`));
  if (m) return parseFloat(m[1]) * 1000;
  m = t.match(new RegExp(`RADIUS[:\\s]+${num}\\s*M\\b`)) || t.match(new RegExp(`반경\\s*${num}\\s*(?:M|미터)\\b`));
  if (m) return parseFloat(m[1]);

  return null;
}

// NOTAM 팝업 HTML 생성
function _notamPopupHtml(name, desc, statusHtml) {
  const raw = (desc || '').trim();
  const interp = _interpretNotam(raw || name || '');
  let html = '<div class="ntm-pop" style="max-height:220px;overflow-y:auto;font-size:11px;line-height:1.5">';
  if (name) html += `<div style="font-weight:bold;color:#ffcc00;margin-bottom:4px">${_escHtml(name)}</div>`;
  if (statusHtml) html += statusHtml;
  if (interp) {
    html += `<div style="background:rgba(0,60,120,0.7);border-radius:4px;padding:4px 6px;color:#a8d8ff;margin-bottom:5px">${interp.replace(/\n/g,'<br>')}</div>`;
  }
  if (raw) {
    html += `<div style="color:#ccc;white-space:pre-wrap;font-size:10px">${_escHtml(raw)}</div>`;
  }
  html += '</div>';
  return html;
}

function _escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// NOTAM 텍스트 자동 해석
function _interpretNotam(text) {
  if (!text) return '';
  const lines = [];
  // Q라인 파싱
  const qm = text.match(/Q\)\s*([^\n\r]+)/);
  if (qm) {
    const parts = qm[1].split('/');
    if (parts.length >= 2) {
      const subj = _notamSubject(parts[1] || '');
      if (subj) lines.push('종류: ' + subj);
    }
    if (parts.length >= 3) {
      const tr = { 'IV':'IFR+VFR', 'I':'IFR만', 'V':'VFR만', 'K':'체크리스트' };
      const tv = tr[(parts[2]||'').trim()];
      if (tv) lines.push('해당: ' + tv);
    }
    // 고도 범위 (하한/상한 FL — Q라인 6·7번째 필드)
    if (parts.length >= 7) {
      const lo = (parts[5]||'').trim(), hi = (parts[6]||'').trim();
      if (/^\d{3}$/.test(lo) && /^\d{3}$/.test(hi)) {
        const fl = v => v === '000' ? 'GND/SFC' : 'FL' + v;
        lines.push(`고도: ${fl(lo)} – ${hi==='999'?'무제한':fl(hi)}`);
      }
    }
  }
  // 시작/종료
  const bm = text.match(/B\)\s*(\d{10})/);
  const cm = text.match(/C\)\s*(\d{10}|PERM)/i);
  if (bm) lines.push('시작: ' + _fmtNotamDt(bm[1]));
  if (cm) lines.push('종료: ' + (cm[1].toUpperCase()==='PERM'?'영구':_fmtNotamDt(cm[1])));
  // E라인 (본문)
  const em = text.match(/E\)\s*([\s\S]+?)(?=\r?\n[A-Z]\)|$)/);
  if (em) {
    const body = em[1].trim();
    if (body) lines.push('내용: ' + body.substring(0, 300) + (body.length > 300 ? '…' : ''));
  }
  // 반경 정보 표시
  const rm = _extractNotamRadius(text);
  if (rm) lines.push(`반경: ${(rm/1852).toFixed(1)} NM (${Math.round(rm)} m)`);
  return lines.join('\n');
}

function _notamSubject(code) {
  const c = code.toUpperCase();
  const map = [
    ['QRTCA','임시비행제한구역(TFR)'], ['QRDCA','위험구역(D)'], ['QRPCA','금지구역(P)'],
    ['QRACA','제한구역(R)'], ['QWWXX','경고'], ['QLCAS','착륙구역 폐쇄'],
    ['QFAXX','공항 운영정보'], ['QNVAS','항법장비 운용 중단'],
    ['QOBCE','장애물 신설'], ['QOBCL','조명 장애물'],
    ['QPICH','PIC 주의'], ['QSPAH','공역 변경'],
  ];
  for (const [k, v] of map) if (c.includes(k)) return v;
  return code;
}

function _fmtNotamDt(s) {
  if (!s || s.length < 10) return s;
  return `20${s.slice(0,2)}-${s.slice(2,4)}-${s.slice(4,6)} ${s.slice(6,8)}:${s.slice(8,10)}Z`;
}

// ── 공통 GPX 헬퍼 ──────────────────────────────────────
// getElementsByTagName은 네임스페이스를 무시 → xmlns 선언된 KML/GPX에서도 동작
function _gpxLatLon(el) {
  return [parseFloat(el.getAttribute('lat')), parseFloat(el.getAttribute('lon'))];
}
// XML 조회는 네임스페이스 접두사(gpx:trkpt 등)와 무관하게 로컬명으로 찾는다.
// getElementsByTagName은 XML 문서에서 접두사까지 일치해야 하므로 기기·도구별
// 내보내기 형식에 따라 조회가 통째로 실패한다.
function _xmlAll(parent, tag) { return Array.from(parent.getElementsByTagNameNS('*', tag)); }
function _xml1(parent, tag)   { return parent.getElementsByTagNameNS('*', tag)[0] ?? null; }

function _parseGpx2(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const features = [];
  _xmlAll(doc, 'wpt').forEach(w => {
    const [lat, lon] = _gpxLatLon(w);
    features.push({ type: 'point', lat, lon,
      name: _xml1(w, 'name')?.textContent || '',
      desc: _xml1(w, 'desc')?.textContent || '' });
  });
  _xmlAll(doc, 'trk').forEach(trk => {
    const name = _xml1(trk, 'name')?.textContent || '';
    const desc = _xml1(trk, 'desc')?.textContent  || '';
    _xmlAll(trk, 'trkseg').forEach(seg => {
      const coords = _xmlAll(seg, 'trkpt').map(_gpxLatLon);
      if (coords.length > 1) features.push({ type: 'line', coords, name, desc });
    });
  });
  _xmlAll(doc, 'rte').forEach(rte => {
    const name = _xml1(rte, 'name')?.textContent || '';
    const desc = _xml1(rte, 'desc')?.textContent  || '';
    const coords = _xmlAll(rte, 'rtept').map(_gpxLatLon);
    if (coords.length > 1) features.push({ type: 'line', coords, name, desc });
  });
  return features;
}

function _parseKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const features = [];
  const parseCoordStr = s => s.trim().split(/\s+/).map(c => {
    const [lon, lat] = c.split(',').map(Number);
    return [lat, lon];
  }).filter(([lat, lon]) => !isNaN(lat) && !isNaN(lon));

  // Placemark 하나에서 도형 목록 추출 (MultiGeometry 포함)
  function extractGeoms(pm) {
    const geoms = [];
    // MultiGeometry 내 자식 도형들 재귀 처리
    const mgEl = _xml1(pm, 'MultiGeometry');
    if (mgEl) {
      _xmlAll(mgEl, 'Point').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'Point',el:c}); });
      _xmlAll(mgEl, 'LineString').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'LineString',el:c}); });
      _xmlAll(mgEl, 'Polygon').forEach(el => geoms.push({tag:'Polygon',el}));
      _xmlAll(mgEl, 'LinearRing').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'LinearRing',el:c}); });
      return geoms;
    }
    const ptEl = _xml1(pm, 'Point');
    if (ptEl) { const c = _xml1(ptEl,'coordinates'); if(c) geoms.push({tag:'Point',el:c}); return geoms; }
    const lsEl = _xml1(pm, 'LineString');
    if (lsEl) { const c = _xml1(lsEl,'coordinates'); if(c) geoms.push({tag:'LineString',el:c}); return geoms; }
    const pgEl = _xml1(pm, 'Polygon');
    if (pgEl) { geoms.push({tag:'Polygon',el:pgEl}); return geoms; }
    // LinearRing이 Placemark 바로 아래 있는 경우 (비표준이지만 일부 앱이 생성)
    const lrEl = _xml1(pm, 'LinearRing');
    if (lrEl) { const c = _xml1(lrEl,'coordinates'); if(c) geoms.push({tag:'LinearRing',el:c}); }
    return geoms;
  }

  _xmlAll(doc, 'Placemark').forEach(pm => {
    const name = _xml1(pm, 'name')?.textContent || '';
    const descEl = _xml1(pm, 'description');
    const desc   = descEl ? (descEl.textContent || '') : '';
    const extPairs = _xmlAll(pm, 'Data').map(d =>
      `${d.getAttribute('name')}: ${_xml1(d, 'value')?.textContent || ''}`).join('\n');
    const fullDesc = [desc, extPairs].filter(Boolean).join('\n');

    const geoms = extractGeoms(pm);
    geoms.forEach(g => {
      if (g.tag === 'Point') {
        const [lon, lat] = g.el.textContent.trim().split(',').map(Number);
        if (!isNaN(lat) && !isNaN(lon)) features.push({ type: 'point', lat, lon, name, desc: fullDesc });
      } else if (g.tag === 'LineString') {
        const coords = parseCoordStr(g.el.textContent);
        if (coords.length > 1) features.push({ type: 'line', coords, name, desc: fullDesc });
      } else if (g.tag === 'LinearRing') {
        const coords = parseCoordStr(g.el.textContent);
        if (coords.length > 2) features.push({ type: 'polygon', coords, name, desc: fullDesc });
      } else if (g.tag === 'Polygon') {
        const obEl = _xml1(g.el, 'outerBoundaryIs') || g.el;
        const lrEl = _xml1(obEl, 'LinearRing') || obEl;
        const cEl  = _xml1(lrEl, 'coordinates');
        if (cEl) {
          const coords = parseCoordStr(cEl.textContent);
          if (coords.length > 2) features.push({ type: 'polygon', coords, name, desc: fullDesc });
        }
      }
    });
  });
  return features;
}

// ══════════════════════════════════════════════════════════════
//  주소 · 지명 검색 (지도 ＋ 메뉴 · PLAN 의 주소 검색)
//  찾은 자리를 그대로 웨이포인트로 넣는다. 사용자가 검색을 누를 때만 부른다
//  (자동 완성처럼 글자마다 부르지 않는다). 같은 말은 다시 묻지 않게 담아 둔다.
//
//  찾는 곳은 둘이다.
//   · VWorld(국토교통부 공간정보 오픈플랫폼) — 지번(산 번지 포함)·도로명 주소를
//     필지·건물 좌표로 바꿔 준다. 국내 주소는 이것이 정확하다. 인증키는 이 앱
//     주소(서비스 URL)로 등록한 기본 키(VW_DEFAULT_KEY)를 쓴다 — 브라우저에서 부르는
//     키라 배포된 페이지에도 어차피 드러나며, VWorld 는 등록한 주소에서 온 요청만
//     받는다. 기본 키가 비어 있거나 사용자가 다른 키를 쓰고 싶으면 검색창에서 넣는다
//     (이 기기에만 둔다. 'off' 를 넣으면 끈다).
//   · OpenStreetMap(Nominatim) — 키 없이 쓴다. 지명·건물명은 잘 찾지만 지번(특히
//     '산 ○○-○○')은 거의 없다. 번지를 못 찾으면 그 리·동 중심을 '대략' 이라고
//     밝혀 준다(없는 정확도를 있는 척하지 않는다).
//  우편번호(5자리)는 VWorld 로 그 우편번호의 주소들을 모아 가운데를 잡고, 키가
//  없거나 못 찾으면 Nominatim 의 우편번호 검색으로 찾는다.
//  ※ 항법용 자료가 아니다. 안내 문구를 패널에 함께 적어 둔다.
// ══════════════════════════════════════════════════════════════
const GEO_URL = 'https://nominatim.openstreetmap.org/search';
const VW_BASE = 'https://api.vworld.kr/req/';
const VW_KEY_LS = 'vworldKey';
// ↓ 기본 인증키 — VWorld 에서 발급받은 키를 따옴표 안에 넣는다(서비스 URL: thdenfl-source.github.io).
//   비워 두면 기기마다 검색창의 '정밀 검색(VWorld)' 버튼으로 키를 넣어 쓴다.
let VW_DEFAULT_KEY = '87A3DC1E-7F8C-4BCE-A2F6-1A76DE643D75';
const GEO_TIMEOUT_MS = 7000;
const _geoCache = new Map();

// 이 기기에 넣은 키 → 없으면 기본 키. 'off' 를 넣었으면 정밀 검색을 쓰지 않는다.
function _vwUserKey() {
  try { return String(localStorage.getItem(VW_KEY_LS) || '').trim(); } catch (e) { return ''; }
}
function vworldKey() {
  const u = _vwUserKey();
  if (u.toLowerCase() === 'off') return '';
  return u || VW_DEFAULT_KEY;
}

// "37.5665, 126.978" 처럼 좌표를 그대로 넣은 경우 — 검색 없이 그 자리로 간다
function geoParseLatLon(q) {
  const m = String(q || '').trim()
    .match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  return { name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, detail: '좌표 입력', lat, lon };
}

// 무엇을 찾는 말인가 — 우편번호 / 지번(산 포함) / 도로명 / 그 밖의 지명
//   '양평군 용문면 덕촌리 산 12-3' · '덕촌리산12-3번지' · '역삼동 123-4' ·
//   '테헤란로 152' · '06236' · '우편번호 06236'
function geoParseQuery(q) {
  const s = String(q || '').trim().replace(/\s+/g, ' ');
  let m = s.match(/^(?:우편번호\s*:?\s*)?(\d{5})$/);
  if (m) return { kind: 'zip', zip: m[1], text: s };
  const lot = (main, sub) => main + (sub ? '-' + sub : '');
  // 산 번지 — 앞말이 리·동 등으로 끝나거나, 띄어 쓴 '산' 이어야 한다(부산·남산 같은 지명과 가르려고)
  m = s.match(/^(.*?[동리가읍면])\s*산\s*(\d{1,5})(?:\s*-\s*(\d{1,5}))?\s*(?:번지)?$/) ||
      s.match(/^(.*\S)\s+산\s*(\d{1,5})(?:\s*-\s*(\d{1,5}))?\s*(?:번지)?$/);
  if (m) return { kind: 'parcel', mountain: true, base: m[1].trim(),
                  lot: '산' + lot(m[2], m[3]), text: `${m[1].trim()} 산${lot(m[2], m[3])}` };
  m = s.match(/^(.*?[동리가읍면])\s*(\d{1,5})(?:\s*-\s*(\d{1,5}))?\s*(?:번지)?$/);
  if (m) return { kind: 'parcel', mountain: false, base: m[1].trim(),
                  lot: lot(m[2], m[3]), text: `${m[1].trim()} ${lot(m[2], m[3])}` };
  m = s.match(/^(.*?(?:로|길))\s*(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/);
  if (m) return { kind: 'road', base: m[1].trim(), lot: lot(m[2], m[3]),
                  text: `${m[1].trim()} ${lot(m[2], m[3])}` };
  return { kind: 'text', text: s };
}

// ── VWorld 부르기 ────────────────────────────────────────────────
// 브라우저에서 바로 부를 수 있으면(fetch) 그렇게, 막히면(CORS) JSONP 로 받는다.
// 한 번 통한 길을 기억해 두고 다음부터는 그 길로 간다.
let _vwMode = 'fetch';
let _vwSeq = 0;
function _vwJsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = '__vwcb' + (++_vwSeq) + '_' + Date.now();
    const el = document.createElement('script');
    const done = () => { clearTimeout(to); try { delete window[cb]; } catch (e) { window[cb] = undefined; } el.remove(); };
    const to = setTimeout(() => { done(); reject(new Error('timeout')); }, GEO_TIMEOUT_MS);
    window[cb] = data => { done(); resolve(data); };
    el.onerror = () => { done(); reject(new Error('VWorld 에 닿지 못했습니다')); };
    el.src = url + '&callback=' + cb;
    document.head.appendChild(el);
  });
}
async function _vwFetch(url) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), GEO_TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}
async function _vwCall(service, params) {
  const key = vworldKey();
  if (!key) throw new Error('no key');
  const qs = new URLSearchParams(Object.assign({
    service, version: '2.0', format: 'json', errorformat: 'json', crs: 'EPSG:4326', key,
  }, params));
  const url = VW_BASE + (service === 'search' ? 'search' : 'address') + '?' + qs.toString();
  let data;
  if (_vwMode === 'fetch') {
    try { data = await _vwFetch(url); }
    catch (e) {
      // CORS 로 막힌 것(TypeError)이면 JSONP 로 다시 — 그 길이 통하면 그쪽을 기억한다
      if (!(e instanceof TypeError)) throw e;
      data = await _vwJsonp(url);
      _vwMode = 'jsonp';
    }
  } else data = await _vwJsonp(url);
  const res = data && data.response;
  const st = res && res.status;
  if (st === 'OK') return res;
  if (st === 'NOT_FOUND') return null;
  const code = (res && res.error && (res.error.code || res.error.text)) || st || '응답 없음';
  const err = new Error('VWorld ' + code);
  err.vworld = String(code);
  throw err;
}
const _vwNum = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : NaN; };

// 주소 한 줄 → 좌표 하나(필지·건물 자리). type: 'PARCEL' | 'ROAD'
async function _vwGeocode(addr, type) {
  const res = await _vwCall('address', { request: 'getcoord', type, address: addr, refine: 'true', simple: 'false' });
  const pt = res && res.result && res.result.point;
  if (!pt) return null;
  const lat = _vwNum(pt.y), lon = _vwNum(pt.x);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const refined = (res.refined && res.refined.text) || addr;
  return { name: refined, detail: (type === 'PARCEL' ? '지번' : '도로명') + ' 주소 · VWorld', lat, lon, src: 'vworld' };
}
// 검색 — 후보 여럿. type: 'ADDRESS'(category: PARCEL|ROAD) | 'PLACE'
async function _vwSearch(query, type, category) {
  const p = { request: 'search', query, type, size: '10', page: '1' };
  if (category) p.category = category;
  const res = await _vwCall('search', p);
  const items = (res && res.result && Array.isArray(res.result.items)) ? res.result.items : [];
  return items.map(it => {
    const ad = it.address || {};
    const lat = _vwNum(it.point && it.point.y), lon = _vwNum(it.point && it.point.x);
    const main = type === 'PLACE' ? (it.title || ad.road || ad.parcel)
               : (category === 'PARCEL' ? (ad.parcel || ad.road) : (ad.road || ad.parcel));
    const other = type === 'PLACE' ? (ad.road || ad.parcel || '')
                : (category === 'PARCEL' ? (ad.road || '') : (ad.parcel || ''));
    return { name: String(main || '').trim(), lat, lon, src: 'vworld', zip: String(ad.zipcode || ''),
             detail: [other, ad.zipcode ? '우편 ' + ad.zipcode : '', 'VWorld'].filter(Boolean).join(' · ') };
  }).filter(x => x.name && Number.isFinite(x.lat) && Number.isFinite(x.lon));
}

// ── Nominatim(OpenStreetMap) ─────────────────────────────────────
async function _nomFetch(params) {
  const qs = new URLSearchParams(Object.assign({ format: 'jsonv2', limit: '8', 'accept-language': 'ko' }, params));
  const res = await fetch(`${GEO_URL}?${qs.toString()}`, { headers: { 'Accept': 'application/json' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const raw = await res.json();
  return (Array.isArray(raw) ? raw : []).map(r => {
    const full = String(r.display_name || '');
    return { name: (r.name && r.name.trim()) || full.split(',')[0] || full,
             detail: full, lat: parseFloat(r.lat), lon: parseFloat(r.lon), src: 'osm' };
  }).filter(x => Number.isFinite(x.lat) && Number.isFinite(x.lon));
}
const _hasHangul = s => /[가-힣]/.test(s);
function _nomText(q) {
  const p = { q };
  if (_hasHangul(q)) p.countrycodes = 'kr';   // 한글 주소는 국내에서만 찾는다(엉뚱한 나라로 새지 않게)
  return _nomFetch(p);
}

// 같은 자리(약 30m 안)가 두 번 나오면 하나만 남긴다 — 앞의 것(더 정확한 곳)을 남긴다
function _geoDedupe(list) {
  const out = [];
  list.forEach(r => {
    if (!out.some(o => Math.abs(o.lat - r.lat) < 0.0003 && Math.abs(o.lon - r.lon) < 0.0003 && o.name === r.name)) out.push(r);
  });
  return out.slice(0, 10);
}

// 검색 한 번. 결과는 [{name, detail, lat, lon, src, approx?}] 로 다듬어 돌려준다.
// 배열에 notice(안내 한 줄)를 붙여 줄 때가 있다 — 키 오류, 대략 위치 등.
async function geoSearch(q) {
  const raw = String(q || '').trim();
  if (!raw) return [];
  const direct = geoParseLatLon(raw);
  if (direct) return [direct];
  const key = vworldKey();
  const ck = (key ? 'vw:' : 'osm:') + raw;
  if (_geoCache.has(ck)) return _geoCache.get(ck);

  const pq = geoParseQuery(raw);
  let out = [];
  let notice = '';
  let vwErr = null;

  // ① VWorld — 국내 주소를 필지·건물 자리로
  if (key) {
    try {
      if (pq.kind === 'zip') {
        // 그 우편번호를 쓰는 주소들의 가운데. 우편번호가 맞는 것만 모은다
        const items = (await _vwSearch(pq.zip, 'ADDRESS', 'ROAD')).filter(x => x.zip === pq.zip);
        if (items.length) {
          const lat = items.reduce((a, x) => a + x.lat, 0) / items.length;
          const lon = items.reduce((a, x) => a + x.lon, 0) / items.length;
          out.push({ name: `우편번호 ${pq.zip}`, lat, lon, src: 'vworld',
                     detail: `이 우편번호 주소 ${items.length}곳의 가운데 · 예: ${items[0].name} · VWorld` });
          out.push(...items.slice(0, 5));
        }
      } else if (pq.kind === 'parcel' || pq.kind === 'road') {
        const type = pq.kind === 'parcel' ? 'PARCEL' : 'ROAD';
        const one = await _vwGeocode(pq.text, type);
        if (one) out.push(one);
        out.push(...await _vwSearch(pq.text, 'ADDRESS', type));
      } else {
        out.push(...await _vwSearch(pq.text, 'PLACE'));
        if (out.length < 3) {
          out.push(...await _vwSearch(pq.text, 'ADDRESS', 'ROAD').catch(() => []));
        }
      }
    } catch (e) {
      vwErr = e;
      if (e && e.vworld) notice = `VWorld 정밀 검색 오류(${e.vworld}) — 인증키·등록한 서비스 주소를 확인하십시오. OpenStreetMap 으로 찾았습니다.`;
      else notice = 'VWorld 에 닿지 못해 OpenStreetMap 으로 찾았습니다.';
    }
  }

  // ② OpenStreetMap — 키가 없거나 VWorld 가 못 찾았을 때, 그리고 지명 검색은 함께
  if (!out.length || pq.kind === 'text') {
    let osm = [];
    let osmErr = null;
    try {
      if (pq.kind === 'zip') osm = await _nomFetch({ postalcode: pq.zip, countrycodes: 'kr' });
      else osm = await _nomText(pq.kind === 'text' ? raw : pq.text);
    } catch (e) { osmErr = e; }
    // 번지까지는 못 찾았으면 그 리·동(도로) 중심 — 대략임을 밝힌다
    if (!osm.length && !osmErr && (pq.kind === 'parcel' || pq.kind === 'road')) {
      try {
        osm = (await _nomText(pq.base)).map(r => Object.assign(r, {
          approx: true,
          detail: `대략 — ${pq.lot} 번지는 찾지 못해 ${pq.base} 중심입니다 · ${r.detail}` }));
      } catch (e) { osmErr = e; }
      if (osm.length && !notice) {
        notice = key ? `${pq.lot} 번지 좌표를 찾지 못해 ${pq.base} 중심으로 찾았습니다.`
                     : `번지(${pq.lot})까지 정확히 찍으려면 VWorld 정밀 검색을 켜십시오. 지금은 ${pq.base} 중심입니다.`;
      }
    }
    if (osmErr && !out.length) throw osmErr;
    out.push(...osm);
  }

  out = _geoDedupe(out);
  if (!key && !notice && (pq.kind === 'parcel' || pq.kind === 'zip') && out.length)
    notice = '지번·우편번호는 VWorld 정밀 검색을 켜면 더 정확합니다.';
  if (notice) out.notice = notice;
  if (!vwErr) _geoCache.set(ck, out);   // 오류 난 결과는 담아 두지 않는다(다시 해 볼 수 있게)
  return out;
}

// 정밀 검색(VWorld) 인증키 — 이 기기에만 둔다
async function setVworldKey() {
  const cur = _vwUserKey();
  const v = await uiPrompt(
    'VWorld 정밀 주소 검색 인증키\n\n' +
    '지번(산 ○○-○○)·도로명·우편번호를 정확한 자리에 찍는 국토교통부 ' +
    '공간정보 오픈플랫폼(vworld.kr) 인증키입니다. 기본 키가 들어 있어 따로 넣지 ' +
    '않아도 됩니다.\n' +
    '· 다른 키를 쓰려면: vworld.kr → 오픈API → 인증키 발급, 서비스 URL 에 ' +
    location.origin + ' 등록\n\n' +
    '넣은 키는 이 기기에만 저장됩니다. 비우면 기본 키, off 를 넣으면 정밀 검색을 끕니다.', cur);
  if (v === null) return;
  try {
    if (String(v).trim()) localStorage.setItem(VW_KEY_LS, String(v).trim());
    else localStorage.removeItem(VW_KEY_LS);
  } catch (e) { _swallow(e); }
  _geoCache.clear();
  _vwMode = 'fetch';
  _geoKeyStatus();
  const msg = !vworldKey() ? 'VWorld 정밀 검색을 껐습니다'
            : _vwUserKey() ? 'VWorld 정밀 검색 — 넣은 키를 씁니다' : 'VWorld 정밀 검색 — 기본 키를 씁니다';
  try { uiToast(msg); } catch (e) { _swallow(e); }
}
function geoKeyLabel() {
  if (!vworldKey()) return '정밀 검색(VWorld) 꺼짐 · 켜기';
  return _vwUserKey() ? '정밀 검색(VWorld) 켜짐 · 넣은 키' : '정밀 검색(VWorld) 켜짐 · 기본 키';
}
function _geoKeyStatus() {
  const on = !!vworldKey();
  document.querySelectorAll('.geo-key-btn').forEach(b => {
    b.classList.toggle('on', on);
    b.textContent = geoKeyLabel();
  });
}
setTimeout(_geoKeyStatus, 0);

let _geoResults = [];
function openGeoSearch() {
  const p = document.getElementById('geo-panel');
  if (!p) return;
  p.classList.add('open');
  mapPanelOpened('geo-panel', true);
  const q = document.getElementById('geo-q');
  if (q) { try { q.focus(); q.select(); } catch (e) { _swallow(e); } }
}
function closeGeoSearch() {
  const p = document.getElementById('geo-panel');
  if (p) p.classList.remove('open');
  mapPanelOpened('geo-panel', false);
}
function _geoMsg(txt, col) {
  const el = document.getElementById('geo-list');
  if (el) el.innerHTML = `<div id="geo-msg" style="color:${col || '#8a97a5'};">${txt}</div>`;
}
// 결과 한 줄 — 지도 ＋ 검색과 PLAN 의 주소 검색이 함께 쓴다
function geoItemHtml(r, act, i) {
  return `<div class="geo-item${r.approx ? ' approx' : ''}" data-act="${act}" data-arg='[${i}]'>` +
    `<b>${_geoEsc(r.name)}${r.approx ? ' <em>대략</em>' : ''}</b><span>${_geoEsc(r.detail)}</span>` +
    `<span style="color:#4a7a8a;">${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</span></div>`;
}
function geoNoticeHtml(list) {
  return list && list.notice ? `<div class="geo-notice">${_geoEsc(list.notice)}</div>` : '';
}
function _geoRender() {
  const el = document.getElementById('geo-list');
  if (!el) return;
  if (!_geoResults.length) {
    _geoMsg('찾은 곳이 없습니다. 다른 말로 찾아보십시오.' +
      (vworldKey() ? '' : ' 지번·우편번호는 아래 정밀 검색을 켜면 더 잘 찾습니다.'));
    return;
  }
  el.innerHTML = geoNoticeHtml(_geoResults) + _geoResults.map((r, i) => geoItemHtml(r, 'geoPick', i)).join('');
}
function _geoEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
async function runGeoSearch() {
  const q = (document.getElementById('geo-q') || {}).value || '';
  if (!q.trim()) { _geoMsg('찾을 주소나 지명을 넣으십시오.'); return; }
  _geoMsg('찾는 중…');
  try {
    _geoResults = await geoSearch(q);
    _geoRender();
  } catch (e) {
    _geoResults = [];
    _geoMsg('찾지 못했습니다 — 연결을 확인하십시오(오프라인에서는 검색이 안 됩니다).', '#ff8a80');
  }
}
// 결과를 고르면 그 자리에 웨이포인트를 넣고 지도를 옮긴다
function geoPick(i) {
  const r = _geoResults[i];
  if (!r) return;
  const n = S.wps.filter(w => /^AD\d*$/.test(w.ident)).length + 1;
  pushWP({ ident: 'AD' + n, name: r.name, lat: r.lat, lon: r.lon });
  try { leafMap.setView([r.lat, r.lon], Math.max(leafMap.getZoom(), 12)); } catch (e) { _swallow(e); }
  closeGeoSearch();
  const btn = document.getElementById('pp-btn');
  if (btn) {
    btn.style.background = 'rgba(0,50,10,0.95)'; btn.style.borderColor = '#00ff88'; btn.style.color = '#00ff88';
    setTimeout(() => { btn.style.background = ''; btn.style.borderColor = ''; btn.style.color = ''; }, 700);
  }
}
// 입력창에서 엔터로도 찾는다
(function initGeoSearch() {
  const q = document.getElementById('geo-q');
  if (!q) return;
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); runGeoSearch(); }
  });
})();

// ══════════════════════════════════════════════════════
// 지도 하위 창 — 누른 버튼에서 가지 치듯 붙인다
// ══════════════════════════════════════════════════════
// 상단 툴바를 좌·우 라인 셀렉터로 세운 뒤, 하위 창들이 제자리를 잃었다.
// top:44px · right:8px 처럼 옛 가로 툴바 시절 좌표에 못 박혀 있어서, 지금은
// 버튼 열을 그대로 덮어 버린다(＋ 메뉴가 WX·NOTAM 을 가리는 식이다).
//
// 창을 누른 버튼 옆에 붙이고, 그 사이를 짧은 줄기로 잇는다. 어느 버튼에서
// 나온 창인지 눈으로 바로 읽히고, 버튼도 가려지지 않는다.
//   · 왼쪽 열 버튼 → 창은 오른쪽(화면 안쪽)으로
//   · 오른쪽 열 버튼 → 창은 왼쪽(화면 안쪽)으로
// 창이 지도 밖으로 나가지 않게 가장자리에서 물린다.
const MAP_PANELS = [
  ['pp-menu',    'pp-btn'],
  ['wx-panel',   'wx-btn'],
  ['fix-panel',  'fix-btn'],
  ['awy-panel',  'awy-btn'],
  ['aspc-panel', 'aspc-btn'],
  ['geo-panel',  'pp-btn'],     // 주소 검색은 ＋ 메뉴에서 열린다
  ['notam-panel', 'notam-btn'],
];
const MAP_BRANCH_GAP = 14;      // 줄기 길이(px)
const MAP_BRANCH_EDGE = 6;      // 지도 가장자리 여백

function _mapPanelBtn(panelId) {
  const pair = MAP_PANELS.find(p => p[0] === panelId);
  return pair ? document.getElementById(pair[1]) : null;
}

function isMapPanelOpen(panelId) {
  const el = document.getElementById(panelId);
  if (!el) return false;
  // wx-panel 만 style.display 로 여닫는다(나머지는 .open 클래스)
  return panelId === 'wx-panel' ? el.style.display === 'block'
                                : el.classList.contains('open');
}

function anchorMapPanel(panelId) {
  const panel = document.getElementById(panelId);
  // 하위 창은 이제 지도 아래에서 올라오는 시트다(15-mapui.js) — 버튼 옆 가지는 그 전의 자리 잡기
  if (typeof mapSheetDock === 'function' && mapSheetDock(panel, panelId)) return;
  const btn   = _mapPanelBtn(panelId);
  const wrap  = document.getElementById('map-wrap');
  if (!panel || !btn || !wrap) return;
  const B = btn.getBoundingClientRect();
  if (!B.width) return;                      // 버튼이 숨겨져 있으면 손대지 않는다
  const W = wrap.getBoundingClientRect();
  // 버튼이 어느 쪽 열에 있는가 — 창은 늘 화면 안쪽으로 편다
  const rightCol = (B.left + B.width / 2 - W.left) > W.width / 2;
  // 두 버튼 열 사이의 빈 띠 — 창은 이 안에 들어가야 어느 쪽 열도 덮지 않는다.
  // 폰(390px)에서는 WX(380px)·공역(290px) 처럼 넓은 창이 통째로는 못 들어가서,
  // 그냥 두면 가장자리에 밀려 반대쪽 열을 덮는다. 띠 폭에 맞춰 좁힌다 —
  // 안이 접히거나 스크롤되는 창들이라 좁아도 읽힌다.
  let colL = W.left, colR = W.right;
  document.querySelectorAll('#map-top-bar button, #map-sim-bar .sim-btn').forEach(x => {
    const q = x.getBoundingClientRect();
    if (!q.width) return;                    // 숨긴 버튼(폰의 FULL 등)은 셈에서 뺀다
    if (q.left + q.width / 2 - W.left > W.width / 2) colR = Math.min(colR, q.left);
    else colL = Math.max(colL, q.right);
  });
  const avail = Math.max(150, (colR - MAP_BRANCH_GAP) - (colL + MAP_BRANCH_GAP));
  panel.style.maxWidth = Math.round(avail) + 'px';
  const P = panel.getBoundingClientRect();
  if (!P.width) return;
  // style.left/top 은 창의 offsetParent 기준이다. 지도 기준으로 잰 값을 그대로
  // 넣으면 그 둘이 어긋난 만큼 밀린다 — 기준점을 맞춰 둔다.
  const O = (panel.offsetParent || wrap).getBoundingClientRect();

  let left = rightCol ? (B.left - W.left) - MAP_BRANCH_GAP - P.width
                      : (B.right - W.left) + MAP_BRANCH_GAP;
  left = Math.max(MAP_BRANCH_EDGE, Math.min(W.width - P.width - MAP_BRANCH_EDGE, left));
  let top = B.top - W.top;
  top = Math.max(MAP_BRANCH_EDGE, Math.min(W.height - P.height - MAP_BRANCH_EDGE, top));

  panel.style.right = 'auto';
  panel.style.left  = Math.round(left + (W.left - O.left)) + 'px';
  panel.style.top   = Math.round(top  + (W.top  - O.top))  + 'px';
  panel.dataset.branch = rightCol ? 'right' : 'left';
  // 줄기는 버튼 한가운데 높이에 맞춘다. 창이 가장자리에서 밀렸으면 그만큼
  // 어긋나므로 창 기준으로 다시 잰다.
  const stemY = (B.top + B.height / 2) - (W.top + top);
  panel.style.setProperty('--branch-y',
    Math.max(8, Math.min(P.height - 8, Math.round(stemY))) + 'px');
}

function _mapPanelClose(panelId) {
  switch (panelId) {
    case 'pp-menu':    togglePpMenu(false); break;
    case 'wx-panel':   closeWxPanel(); break;
    case 'fix-panel':  toggleFixPanel(); break;
    case 'awy-panel':  toggleAwyLayer(); break;
    case 'aspc-panel': toggleAspcPanel(); break;
    case 'geo-panel':  closeGeoSearch(); break;
    case 'notam-panel': closeNotamPanel(); break;
  }
}

// 하위 창을 여닫을 때마다 부른다. 여는 쪽이면 다른 창을 먼저 닫는다 —
// 같은 열의 두 창이 겹치면 어느 버튼에서 나온 것인지 알 수 없다.
function mapPanelOpened(panelId, open) {
  const panel = document.getElementById(panelId);
  const btn   = _mapPanelBtn(panelId);
  if (open) appEmit('panel:opening', panelId);   // 접힌 레이어 묶음을 먼저 편다(12-design)
  if (btn) btn.classList.toggle('branch-open', !!open);
  if (!panel) return;
  if (open) {
    // 줄이 접혀 있으면 먼저 편다. 창은 자기를 연 버튼에서 가지를 뻗은 모양으로
    // 자리를 잡는데(anchorMapPanel), 그 버튼이 감춰져 있으면 붙을 데가 없다.
    // 지도의 공항을 눌러 WX 를 여는 길처럼 버튼을 거치지 않는 경로가 있다.
    try { if (typeof mapRailOpen !== 'undefined' && !mapRailOpen) toggleMapRail(true); }
    catch (e) { _swallow(e); }
    MAP_PANELS.forEach(([id]) => {
      if (id !== panelId && isMapPanelOpen(id)) { try { _mapPanelClose(id); } catch(e) { _swallow(e); } }
    });
    // 크기가 잡힌 뒤에 재야 폭·높이가 0 이 아니다
    requestAnimationFrame(() => { try { anchorMapPanel(panelId); } catch(e) { _swallow(e); } });
  } else {
    panel.style.left = ''; panel.style.top = ''; panel.style.right = '';
    panel.style.maxWidth = '';
    panel.style.removeProperty('--branch-y');
    delete panel.dataset.branch;
    if (typeof mapSheetUndock === 'function') mapSheetUndock(panel);
  }
}

// 화면이 바뀌면(회전·분할 조절·전체화면 전환) 열려 있는 창을 다시 붙인다
(function reanchorOnResize() {
  let t = null;
  const again = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      MAP_PANELS.forEach(([id]) => { if (isMapPanelOpen(id)) anchorMapPanel(id); });
    }, 160);
  };
  window.addEventListener('resize', again);
  window.addEventListener('orientationchange', again);
})();

// ══════════════════════════════════════════════════════
// 지도 버튼 줄 — 왼쪽 한 줄, 넘치면 굴려 본다
// ══════════════════════════════════════════════════════
// 종전에는 여기에 layoutMapLsk() 가 있었다. 버튼을 좌·우 두 칸으로 갈라
// 세우느라 버튼 수를 세어 컨테이너 높이를 넣고, 세로가 모자라면 버튼 높이를
// 34px 에서 26px 까지 낮췄다. 화면 크기·버튼 수·시뮬 모드가 바뀔 때마다
// 다시 재야 해서 부르는 자리가 세 곳이었고, 그중 하나만 빠져도 칸이 어긋났다.
//
// 지금은 왼쪽 한 줄이고, 넘치면 그 줄을 굴린다(#map-lsk 의 overflow-y).
// 브라우저가 알아서 하는 일이라 잴 것도, 다시 부를 자리도 없다.
//
// ── 접기 · 펼치기 ────────────────────────────────────────────────
// 버튼과 글씨를 1.5 배로 키운 뒤로 줄이 지도 왼쪽을 넉넉히 가린다. 지형을
// 볼 때는 걷어내고, 만질 때만 펴는 편이 낫다 — 그래서 줄 맨 위에 여닫는
// 버튼 하나를 둔다. 접으면 그 버튼만 남는다.
//
// 접을 때 열려 있던 하위 창(WX·FIX·AWY·공역·＋)은 함께 닫는다. 그 창들은
// 자기를 연 버튼에서 가지를 뻗은 모양으로 자리를 잡는데(anchorMapPanel),
// 그 버튼이 사라지면 가지가 허공에서 나온다.
let mapRailOpen = true;
try { mapRailOpen = localStorage.getItem('mapRailOpen') !== '0'; } catch (e) { _swallow(e); }

function _mapRailRender() {
  const rail = document.getElementById('map-lsk');
  const btn  = document.getElementById('map-lsk-toggle');
  if (!rail || !btn) return;
  rail.classList.toggle('collapsed', !mapRailOpen);
  btn.textContent = mapRailOpen ? '접기' : '펼치기';
  btn.title = mapRailOpen ? '지도 버튼 줄 접기' : '지도 버튼 줄 펼치기';
}

function toggleMapRail(force) {
  mapRailOpen = (force === undefined) ? !mapRailOpen : !!force;
  if (!mapRailOpen) {
    // 열려 있던 하위 창부터 닫는다 — 가지를 뻗어 나온 버튼이 사라지므로
    MAP_PANELS.forEach(([id]) => { if (isMapPanelOpen(id)) _mapPanelClose(id); });
  }
  try { localStorage.setItem('mapRailOpen', mapRailOpen ? '1' : '0'); } catch (e) { _swallow(e); }
  _mapRailRender();
}
_mapRailRender();
