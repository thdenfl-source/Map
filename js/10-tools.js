// ─────────────────────────────────────────────────────────────
// 10-tools.js — 항적 기록 · 화면 꺼짐 방지 · 공역 경보 · 오버레이(픽스 자료 · 지도 팝업)
// 이어서 10-mapinfo(INFO 창) · 10-notam · 10-geo(주소 검색) · 10-mappanel(하위 창) 차례로 읽힌다.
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
    appStore.setStr(TRK_BAK_KEY, JSON.stringify({
      v: 2, on: !!_trkRec,
      pts: _trkPts.map(p => [ +p.lat.toFixed(6), +p.lon.toFixed(6), Math.round(p.altM), p.t ]),
    }));
  } catch(e) { _swallow(e); }
}
function trkBackupGapMs(n) { return n > 1500 ? 30000 : 10000; }
function _trkClearBackup() { appStore.del(TRK_BAK_KEY); }
function _trkLoadBackup() {
  let raw = null;
  try { raw = appStore.get(TRK_BAK_KEY, null); } catch(e) { _swallow(e); }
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

function _trkStartTimer() {
  if (_trkTimer) { clearInterval(_trkTimer); _trkTimer = null; }   // 이중 기동 방지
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
  if (S.lat == null) return;
  if (!_trkPosLive()) return;
  const last = _trkPts[_trkPts.length - 1];
  // 정지 상태 중복 기록 방지(약 5m 미만 이동 시 60초에 1점만)
  if (last && distance(last.lat, last.lon, S.lat, S.lon) < 0.0027 && Date.now() - last.t < 60000) return;
  _trkPts.push({ lat: S.lat, lon: S.lon, altM: (S.alt || 0) * 0.3048, t: Date.now() });
  // 백업 — 화면을 떠나는 순간 브라우저가 언제 멈출지 알 수 없다. 처음 30점은 찍을 때마다,
  // 그 뒤에는 10초마다, 1500점(약 1시간)을 넘으면 30초마다 — 항적 전체를 통째로 적고
  // 기기 저장소(IDB)에도 옮겨 적으므로 길어질수록 드물게 적는다. 화면을 떠날 때는
  // 곧바로 적는다(아래 pagehide · visibilitychange) — 잃어도 많아야 10~30초.
  if (_trkPts.length <= 30 || Date.now() - (_trkSaveBackup._t || 0) >= trkBackupGapMs(_trkPts.length)) _trkSaveBackup();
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
// ── GPX · KML 쓰기 한 벌 — 항적(여기) · 포인트 · 트랙(13-trackpoint) · 비행계획(13-logbook) · 폴더 공유(21-share) ──
//   좌표는 소수 6자리(약 10cm) · 이름은 escHtml 로 막는다 · 고도(altM)가 있으면 <ele>
function gpxDoc(body, meta) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPS Navaid" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    (meta ? meta + '\n' : '') + body + `\n</gpx>`;
}
function gpxPt(tag, p, inner) {
  const ele = p.altM != null && isFinite(p.altM) ? `<ele>${(+p.altM).toFixed(1)}</ele>` : '';
  return `<${tag} lat="${(+p.lat).toFixed(6)}" lon="${(+p.lon).toFixed(6)}">${ele}${inner || ''}</${tag}>`;
}
// 경로 하나(rte) — 지점 이름은 ident
function gpxRte(name, pts) {
  return `<rte><name>${escHtml(name)}</name>\n` + pts.map(p => gpxPt('rtept', p, `<name>${escHtml(p.ident || '')}</name>`)).join('\n') + `\n</rte>`;
}
// 지점 하나(wpt) — ic 는 앱 기호(가민 기호가 있으면 <sym>) · desc 는 덧붙일 설명
function gpxWpt(p, ic, desc) {
  const gx = ic && typeof ptSymGarmin === 'function' ? ptSymGarmin(ic) : null;
  return gpxPt('wpt', p, `<name>${escHtml(p.name)}</name>${desc || ''}${gx ? `<sym>${escHtml(gx)}</sym>` : ''}`);
}
function kmlDoc(name, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document><name>${escHtml(name)}</name>\n${body}\n</Document></kml>`;
}
function _trkToGpx(trkPts = _trkPts) {
  // 끊긴 곳(앱이 화면 밖에 있던 동안)은 구간을 나눈다 — 다른 앱에서 직선으로 잇지 않게
  const segs = _trkSegments(trkPts).map(seg => '<trkseg>\n' +
    seg.map(p => gpxPt('trkpt', p, `<time>${new Date(p.t).toISOString()}</time>`)).join('\n') + '\n</trkseg>').join('\n');
  return gpxDoc(`<trk><name>Flight Track</name>\n${segs}\n</trk>`);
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
// 파일 보내기 — 기기가 받아 주면 공유 창, 아니면 내려받기(글 · Blob 모두). 'shared' · 'cancel' · 'download'
//   GPX · 동기화 파일 · QR 그림 · 비행 기록부 PDF · 비행 요약 그림 · 팀 사진이 함께 쓴다. saved: 내려받았을 때 알릴 말
async function shareFile(name, data, mime, title, saved) {
  mime = mime || 'application/gpx+xml';
  try {
    const f = new File([data], name, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], title: title || name });
      return 'shared';
    }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); }
  _trkDownload(name, data, mime);
  if (saved) uiToast(saved); else uiToast(`${name}을(를) 내려받았습니다 — 카톡 · 메일에 첨부해 보내세요`, '', 5000);
  return 'download';
}
// 글 파일 하나 고르기(GPX · KML · JSON) — cb(글, 파일 이름)
// iOS 파일앱은 accept 의 UTI 가 안 맞으면 GPX/KML 을 고를 수 없게 막는다 — 제한 없이 받고 읽는 쪽이 가린다
// 너무 큰 파일은 읽지 않는다(글로 다 읽으면 화면이 멈추거나 앱이 닫힌다) · 못 읽으면 알린다
// 큰 GPX 항적(비행 기록 · 트랙 가져오기)은 글로 다 읽지 않고 나눠 읽는다(13-logbook gpxStreamTrkpts — 300MB 까지)
const PICK_TEXT_MAXB = 20 * 1024 * 1024;
// 파일 하나 고르기 — cb(File)
function pickFile(cb) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = () => {
    const f = inp.files[0];
    inp.remove();
    if (f) cb(f);
  };
  inp.click();
}
function readTextFile(f, cb) {
  if (f.size > PICK_TEXT_MAXB) { uiToast(`파일이 너무 큽니다(${(f.size / 1048576).toFixed(0)}MB) — 20MB 까지 읽습니다`, 'warn'); return; }
  const r = new FileReader();
  r.onload = e => cb(String(e.target.result), f.name);
  r.onerror = () => uiToast('파일을 읽지 못했습니다 — 다시 골라 보세요', 'warn');
  r.readAsText(f);
}
function pickTextFile(cb) { pickFile(f => readTextFile(f, cb)); }

// ═══════════════════════════════════════════════════════════════
//  화면 꺼짐 방지 (Wake Lock) — GPS/비행/녹화 중 자동 유지
// ═══════════════════════════════════════════════════════════════
// 청하는 중(_wakeAsk)이면 또 청하지 않는다 — 5초 점검과 화면 복귀가 겹치면 잠금이 둘 생겨 하나가 풀리지 않았다.
// 풀림 알림은 그 잠금이 지금 것일 때만 비운다(새로 받은 것을 옛 알림이 지우지 않게).
let _wakeLock = null, _wakeAsk = null;
async function _wakeAcquire() {
  if (_wakeLock || _wakeAsk || !('wakeLock' in navigator)) return;
  try {
    _wakeAsk = navigator.wakeLock.request('screen');
    const lk = await _wakeAsk;
    lk.addEventListener('release', () => { if (_wakeLock === lk) _wakeLock = null; });
    if (_wakeWanted()) _wakeLock = lk; else lk.release().catch(_swallow);   // 청하는 사이 필요 없어졌다
  } catch(e) { _swallow(e); }
  finally { _wakeAsk = null; }
}
function _wakeRelease() {
  try { if (_wakeLock) { const lk = _wakeLock; _wakeLock = null; lk.release().catch(_swallow); } } catch(e) { _swallow(e); }
}
function _wakeWanted() { return flyLive() || _trkRec || (typeof appDark === 'function' && appDark()); }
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
  inhibAspc = appStore.flag('inhibAspc', false);
  inhibTaws = appStore.flag('inhibTaws', false);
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
    appStore.setFlag('inhibAspc', inhibAspc);
    if (inhibAspc) { const el = document.getElementById('aspc-alert'); if (el) el.className = ''; _aspcAlertState = {}; }
  } else {
    inhibTaws = !inhibTaws;
    appStore.setFlag('inhibTaws', inhibTaws);
    if (inhibTaws) { const ta = document.getElementById('terrain-alert'); if (ta) ta.classList.remove('on'); try { _tawsNaShow(''); } catch (e) { _swallow(e); } }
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

// 공역까지 거리(NM, 안이면 0) — 원은 중심 거리 − 반지름, 다각형은 테두리까지(02-math).
// maxNm 을 주면 '그 안쪽인가' 만 묻는 것 — 둘레 상자까지가 이미 그보다 멀면 테두리를 하나하나 재지 않고
// 상자까지 거리(maxNm 보다 크다)를 돌려준다. 공역 경보 · 브리핑 · 주파수 · VFR 안내가 수백 공역을 매번 다 쟀다.
function _aspcDistNM(a, lat, lon, maxNm) {
  if (a.circle) return Math.max(0, distance(lat, lon, a.circle.c[0], a.circle.c[1]) - a.circle.r);
  if (maxNm != null) { const bd = boxDistNM(polyBox(a.poly), lat, lon); if (bd > maxNm) return bd; }
  if (pointInPoly(a.poly, lat, lon)) return 0;
  return polyEdgeNM(a.poly, lat, lon);
}
// ── 공역의 고도 범위 ──────────────────────────────────────────────
// 자료의 alt 글자("FL150/GND", "SFC~1,500ft", "3 000 ft AGL/GND" …)를 읽어 { lo, hi }(ft)로.
// 위/아래 한 쌍으로 읽히지 않으면 null — 그때는 종전처럼 높이와 상관없이 경보한다.
// AGL 은 지금 자리의 지형 높이를 더해 해면 기준으로 바꾼다. 지형을 모르면(terrFt 가 null)
//   · 하한(바닥)은 지형 0 으로 본다 — 바닥을 낮게 잡아야 '안에 있을 수 있다' 로 경보한다.
//     (종전에는 2,000ft 를 더해 바닥이 높아져, 실제로는 안에 있어도 '아래로 통과' 라 했다)
//   · 상한(천장)은 넉넉히 2,000ft 를 더한다 — 천장을 높게 잡아야 '위로 통과' 라고 섣불리 말하지 않는다.
// '1,000~3,000ft AGL' 처럼 끝에만 붙은 AGL · AMSL 은 두 값 모두에 쓴다. 'AGL1)' 같은 각주 번호는 뗀다.
const ASPC_AGL_UNK_FT = 2000;
function _aspcAltVal(tok, terrFt, role, refDef) {
  const t = String(tok).trim().toUpperCase().replace(/(AGL|AMSL|MSL)\s*\d\)/, '$1');
  if (!t) return null;
  if (/^(GND|SFC)$/.test(t)) return -Infinity;
  if (/^UNL/.test(t)) return Infinity;
  let m = t.match(/^FL\s*(\d{2,3})$/);
  if (m) return +m[1] * 100;
  m = t.match(/^([\d][\d ,]*)\s*FT\s*(AGL|AMSL|MSL)?\s*$/) || t.match(/^([\d][\d ,]*)\s*(AGL|AMSL|MSL)?$/);
  if (!m) return null;
  const v = +m[1].replace(/[ ,]/g, '');
  if (!Number.isFinite(v)) return null;
  const ref = m[2] || refDef || '';
  if (ref !== 'AGL') return v;
  if (Number.isFinite(terrFt)) return v + terrFt;
  return role === 'lo' ? v : v + ASPC_AGL_UNK_FT;
}
function aspcAltRange(alt, terrFt) {
  if (!alt) return null;
  const s = String(alt).replace(/\s*·.*$/, '').trim();          // 뒤에 붙은 등급(· C) 은 뗀다
  let lo, hi;
  if (s.includes('~')) {
    const p = s.split('~'); if (p.length !== 2) return null;
    // 끝에만 붙은 기준(AGL · AMSL)은 앞 값에도 — '1,000~3,000ft AGL'
    const tail = (String(p[1]).toUpperCase().match(/\b(AGL|AMSL|MSL)\b/) || [])[1];
    lo = _aspcAltVal(p[0], terrFt, 'lo', tail); hi = _aspcAltVal(p[1], terrFt, 'hi');
  } else if (s.includes('/')) {
    const p = s.split('/'); if (p.length !== 2) return null;
    hi = _aspcAltVal(p[0], terrFt, 'hi'); lo = _aspcAltVal(p[1], terrFt, 'lo');
  } else return null;
  if (lo == null || hi == null || !(hi > lo)) return null;
  return { lo, hi };
}
const ASPC_VERT_BUF_FT = 300;      // 경계 위·아래 이만큼은 '안' 으로 본다
// 지금 고도로 이 공역의 높이 안에 드는가 — 'in' | 'above' | 'below' | 'unknown'
// 고도를 모르면(ALT N/A) 'unknown' — 높이로 비켜 간다고 하지 않고 평면 경보를 그대로 낸다.
function aspcVertical(a, altFt) {
  if (!altValid()) return 'unknown';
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
  if (inhibAspc || !flyLive()) { el.className = ''; _aspcAlertState = {}; return; }
  let insideA = null, nearA = null, nearD = ASPC_WARN_NM, clearA = null, clearV = '';
  const alt = S.alt || 0;
  AIRSPACE_DB.forEach(a => {
    if (!aspcOn[a.id]) return;
    if (a.grp === 'FIR' || a.grp === 'KADIZ') return;   // 광역 경계는 진입 경보 제외
    const d = _aspcDistNM(a, S.lat, S.lon, ASPC_WARN_NM);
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
try { fixLayerOn = appStore.flag('fixLayerOn', false); } catch(e) { _swallow(e); }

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
  const dto = o.noDto ? '' : `<span class="pp-dto" data-onclick="mapDirectToPoint('${o.name}',${o.lat},${o.lon})">D→ Direct-To 바로 가기</span>`;
  const extra = (o.extra || []).filter(e => !/^D→/.test(e.label)).map(e =>
    `<span data-onclick="${e.onclick}" style="${btn}background:${e.bg};color:${e.fg};border:1px solid ${e.fg}55;">${e.label}</span>`).join('');
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;min-width:210px;">` +
    `<div style="color:${o.color};font-weight:bold;font-size:13px;margin-bottom:2px;">${o.title}</div>` +
    (o.sub ? `<div style="color:var(--c-text-3);font-size:var(--fs-xs);margin-bottom:2px;">${o.sub}</div>` : '') +
    `<div style="color:#333;">${coordFmt(o.lat, o.lon)}</div>` +
    `<div style="color:var(--c-text-3);font-size:var(--fs-xs);">${coordFmtSub(o.lat, o.lon)}</div>` +
    (o.note ? `<div style="color:#b26a00;font-size:var(--fs-xs);margin-top:2px;">${o.note}</div>` : '') +
    `<div style="display:flex;gap:5px;margin-top:6px;">` +
      `<span data-onclick="fixCopyCoord(this,'${o.name}',${o.lat},${o.lon})" style="${btn}background:#eef3f7;color:#3b5a70;border:1px solid #3b5a7055;">📋 좌표 복사</span>` +
      // 이미 비행계획에 들어 있는 지점에는 '플랜 추가' 를 주지 않는다(같은 점이 둘 생긴다)
      (o.noAdd ? '' :
        `<span data-onclick="fixAddToPlan('${o.name}',${o.lat},${o.lon})" style="${btn}background:#e3f2ee;color:#00796b;border:1px solid #00796b55;">✈ 플랜 추가</span>`) +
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
    const nm = APT_NAME[icao];
    if (nm) i = AIRFIELD_INFO.findIndex(a => a.name === nm || a.name.startsWith(nm));
    return i;
  } catch(e) { return -1; }
}
// 지도의 비행계획 웨이포인트 → CDU 의 그 지점 카드로
// 공항·VOR 은 팝업에서 곧장 상세로 갈 수 있는데 웨이포인트만 갈 데가 없었다.
function _mapOpenWpt(i) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  if (i < 0 || i >= S.wps.length) return;
  if (_soloCurrent !== 'cdu') setSolo('cdu');
  try { openFlightPlan(); fpWptOpen(i); } catch(e) { _swallow(e); }
}
// 지도의 비행계획 지점 → CDU 지점 화면을 열고 '포인트 저장' 폴더 고르기를 펼친다
function _mapSaveWptPt(i) {
  _mapOpenWpt(i);
  if (fpWptIdx === i && !fpSavePick) { try { fpWptSavePt(); } catch(e) { _swallow(e); } }
}
function _mapOpenAirfield(icao) {
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
  const i = _afldIndexOf(icao);
  if (i < 0) return;
  if (_soloCurrent !== 'cdu') setSolo('cdu');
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
// 좌표 복사(00-ui copyText) + 버튼 피드백
function fixCopyCoord(el, name, lat, lon) {
  const txt = `${name} ${coordFmtCopy(lat, lon)}`;   // 고른 좌표 체계 · 다른 꼴 · 십진(02-math)
  copyText(txt).then(ok => {
    if (!el) return;
    const orig = el.textContent;
    el.textContent = ok ? '✓ 복사됨' : '복사 실패';
    setTimeout(() => { try { el.textContent = orig; } catch(e) { _swallow(e); } }, 1200);
  });
}
// 픽스를 비행계획 웨이포인트로 추가
function fixAddToPlan(name, lat, lon) {
  pushWP({ ident: name, lat, lon });
  try { leafMap.closePopup(); } catch(e) { _swallow(e); }
}
