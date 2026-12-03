// ══════════════════════════════════════════════════════════════════
//  28-check — 기기 점검(실제 기기에서 되는지) · 오류 보고(사용자가 켰을 때만)
// ══════════════════════════════════════════════════════════════════
// 기기 점검: 이 기기 · 브라우저에서 앱의 기능이 실제로 되는지 한 번에 본다(권한 · 센서 · 저장 · 연결).
//   손으로 해 볼 것(비행 기록 · QR 동기화 · USB 수신기 · 화면 끄기)은 docs/device-checklist.md.
// 오류 보고: 기본은 꺼짐. 켜면 '잡히지 않은 오류'만 내용을 다듬어(좌표 · 숫자 · 주소 · 이메일을 지워) 개발자 수신처로 보낸다.
//   위치 · 비행 기록 · 설정은 보내지 않는다. 하루 ERR_DAY_MAX 건 · 같은 오류는 한 번.

// ── 기기 점검 ───────────────────────────────────────────────────────
const _ckRow = (g, name, st, v) => ({ g, name, st, v });
async function _ckTimeout(p, ms) { let tm; try { return await Promise.race([p, new Promise((_, r) => { tm = setTimeout(() => r(new Error('시간 초과')), ms); })]); } finally { clearTimeout(tm); } }
async function devCheck() {
  const R = [];
  // 앱 · 오프라인
  R.push(_ckRow('앱', '보안 연결(HTTPS)', window.isSecureContext ? 'ok' : 'bad', window.isSecureContext ? '예 — 위치 · 카메라 · 화면 꺼짐 막기를 쓸 수 있습니다' : '아니오 — 위치 등 주요 기능이 막힙니다'));
  let standalone = false; try { standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { _swallow(e); }
  const native = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  R.push(_ckRow('앱', '실행 방식', standalone || native ? 'ok' : 'warn', native ? '설치형 앱(백그라운드 기록 가능)' : standalone ? '홈 화면 앱' : '브라우저 탭 — 홈 화면에 추가하면 화면이 넓고 오프라인이 안정적입니다'));
  let swv = '';
  try {
    const ctl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (ctl && window.caches) { const k = (await caches.keys()).filter(x => /^navaid-app-v\d+$/.test(x)).sort().pop(); if (k) swv = `${k.replace('navaid-app-', '')} · 파일 ${(await (await caches.open(k)).keys()).length}개`; }
    R.push(_ckRow('앱', '오프라인 사용(서비스 워커)', ctl ? 'ok' : 'warn', ctl ? `준비됨 ${swv}` : '아직 준비 전 — 인터넷이 될 때 한 번 다시 여세요'));
  } catch (e) { R.push(_ckRow('앱', '오프라인 사용(서비스 워커)', 'bad', e.message)); }
  // 저장
  try {
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    const per = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null;
    const free = est && est.quota ? est.quota - (est.usage || 0) : null;
    R.push(_ckRow('저장', '저장 공간', free == null ? 'warn' : free > 200 * 1048576 ? 'ok' : 'warn', free == null ? '알 수 없음' : `남은 공간 약 ${Math.round(free / 1048576).toLocaleString()} MB`));
    R.push(_ckRow('저장', '지워지지 않게 보호', per ? 'ok' : 'warn', per ? '켜짐' : '꺼짐 — 받아 둔 지도 화면의 "지키기"'));
  } catch (e) { R.push(_ckRow('저장', '저장 공간', 'warn', e.message)); }
  try {
    const ok = await _ckTimeout(new Promise((res, rej) => { const q = indexedDB.open('navaid-ck'); q.onsuccess = () => { q.result.close(); indexedDB.deleteDatabase('navaid-ck'); res(true); }; q.onerror = () => rej(q.error); }), 3000);
    R.push(_ckRow('저장', '비행 기록 저장소(IndexedDB)', ok ? 'ok' : 'bad', '씀'));
  } catch (e) { R.push(_ckRow('저장', '비행 기록 저장소(IndexedDB)', 'bad', `안 됨 — 비행 기록이 남지 않습니다 (${e && e.message || e})`)); }
  // 위치 · 센서
  let perm = '';
  try { if (navigator.permissions) perm = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch (e) { _swallow(e); }
  R.push(_ckRow('위치', '위치 권한', !('geolocation' in navigator) ? 'bad' : perm === 'granted' ? 'ok' : perm === 'denied' ? 'bad' : 'warn',
    !('geolocation' in navigator) ? '이 브라우저는 위치를 주지 않습니다' : perm === 'granted' ? '허용' : perm === 'denied' ? '거부 — 기기 · 브라우저 설정에서 허용하세요' : '아직 묻지 않음 — "GPS 시험"을 누르세요'));
  const acc = typeof _gpsLastAcc !== 'undefined' ? _gpsLastAcc : null, gpsOn = typeof gpsMode !== 'undefined' && gpsMode;
  R.push(_ckRow('위치', 'GPS 정확도', !gpsOn ? 'skip' : acc == null ? 'warn' : acc <= 20 ? 'ok' : acc <= 60 ? 'warn' : 'bad',
    !gpsOn ? 'GPS 꺼짐 — "GPS 시험"으로 한 번 재 봅니다' : acc == null ? '아직 값 없음' : `±${Math.round(acc)} m${acc > 20 ? ' — 하늘이 트인 곳에서 다시' : ''}`));
  const ori = 'DeviceOrientationEvent' in window, oriPerm = ori && typeof DeviceOrientationEvent.requestPermission === 'function';
  R.push(_ckRow('위치', '나침반 · 자세 센서', ori ? 'ok' : 'warn', !ori ? '없음 — 느릴 때 기수 방향은 GPS 진행 방향으로' : oriPerm ? '있음(iOS — 처음 화면을 누를 때 허락)' : '있음'));
  // 화면 · 알림
  let wl = 'warn', wlv = '지원 안 함 — 기기가 화면을 끄면 기록이 멈출 수 있습니다';
  if ('wakeLock' in navigator) {
    try { const s = await _ckTimeout(navigator.wakeLock.request('screen'), 2000); await s.release(); wl = 'ok'; wlv = '됨'; }
    catch (e) { wl = 'warn'; wlv = `지원하지만 지금은 안 됨 (${e && e.message || e})`; }
  }
  R.push(_ckRow('화면', '화면 꺼짐 막기', wl, wlv));
  R.push(_ckRow('화면', '진동(햅틱)', 'vibrate' in navigator ? 'ok' : 'skip', 'vibrate' in navigator ? '됨' : '없음(iOS 웹은 진동이 없습니다)'));
  R.push(_ckRow('화면', '음성 안내', 'speechSynthesis' in window ? 'ok' : 'warn', 'speechSynthesis' in window ? `됨 · 한국어 음성 ${(speechSynthesis.getVoices() || []).filter(v => /^ko/i.test(v.lang)).length}개` : '없음'));
  R.push(_ckRow('화면', '크기', 'skip', `${screen.width}×${screen.height} · 창 ${innerWidth}×${innerHeight} · ×${(window.devicePixelRatio || 1).toFixed(2)}`));
  // 주변 장치
  const cam = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), bd = 'BarcodeDetector' in window;
  R.push(_ckRow('장치', '카메라 QR 읽기', cam ? (bd ? 'ok' : 'warn') : 'bad', !cam ? '카메라 없음 — QR 대신 파일로 주고받기' : bd ? '카메라 · 기본 QR 인식' : '카메라 있음 · 기본 QR 인식 없음(앱 안의 인식기로 — 조금 느림)'));
  R.push(_ckRow('장치', 'USB 수신기(ADS-B · AIS)', 'serial' in navigator ? 'ok' : native ? 'warn' : 'skip', 'serial' in navigator ? '됨(안드로이드 크롬 · PC 크롬/엣지)' : native ? '설치형 앱 — 와이파이 수신기(GDL90 · 포트 4000)를 쓰세요' : '이 브라우저는 안 됨(iOS · 사파리)'));
  // 연결
  R.push(_ckRow('연결', '인터넷', navigator.onLine ? 'ok' : 'warn', navigator.onLine ? '온라인' : '오프라인 — 받아 둔 지도 · 자료로 동작'));
  try {
    const r = await _ckTimeout(fetch('https://ntfy.sh/v1/health', { cache: 'no-store' }), 5000);
    const j = r.ok ? await r.json().catch(() => ({})) : {};
    R.push(_ckRow('연결', '중계(위치 보고 · 동기화 · 동반 공유)', r.ok && j.healthy !== false ? 'ok' : 'warn', r.ok ? 'ntfy.sh 닿음' : `HTTP ${r.status}`));
  } catch (e) { R.push(_ckRow('연결', '중계(위치 보고 · 동기화 · 동반 공유)', 'bad', `닿지 않음 — QR · 파일로 주고받기 (${e && e.message || e})`)); }
  try {
    const ok = await _ckTimeout(new Promise((res, rej) => {
      const ws = new WebSocket('wss://ais.openwaters.io/v1/stream');
      ws.onopen = () => { ws.close(); res(true); };
      ws.onerror = () => rej(new Error('연결 실패'));
    }), 6000);
    R.push(_ckRow('연결', '주변 선박(Open Waters)', ok ? 'ok' : 'warn', '닿음'));
  } catch (e) { R.push(_ckRow('연결', '주변 선박(Open Waters)', 'warn', `닿지 않음 (${e && e.message || e})`)); }
  return R;
}
// GPS 시험 — 한 번 위치를 받아 정확도를 본다(권한을 묻는다)
function devCheckGps() {
  if (!('geolocation' in navigator)) { uiToast('이 브라우저는 위치를 주지 않습니다', 'warn'); return; }
  uiToast('위치를 받는 중… (최대 15초)', '', 15000);
  navigator.geolocation.getCurrentPosition(p => {
    const a = Math.round(p.coords.accuracy);
    uiToast(`GPS 됨 — 정확도 ±${a} m${p.coords.altitude != null ? ' · 고도 있음' : ' · 고도 없음(실내?)'}`, a > 60 ? 'warn' : '', 6000);
    if (uiSheetIsOpen('devcheck')) devCheckOpen();
  }, e => uiToast(`GPS 안 됨 — ${e.code === 1 ? '권한 거부' : e.code === 3 ? '시간 초과(하늘이 트인 곳에서)' : e.message}`, 'warn', 6000),
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}
let _ckLast = null;
const _CK_IC = { ok: '✓', warn: '▲', bad: '✖', skip: '–' };
function devCheckText(rows) {
  const L = [`[기기 점검] ${new Date().toLocaleString('ko-KR')} · ${navigator.userAgent}`];
  let g = '';
  rows.forEach(r => { if (r.g !== g) { g = r.g; L.push('', `■ ${g}`); } L.push(`${_CK_IC[r.st]} ${r.name}: ${r.v}`); });
  return L.join('\n');
}
async function devCheckOpen() {
  uiSheetOpen('devcheck', '기기 점검', `<div id="ck-body" class="ck-body">점검 중… (연결 시험에 몇 초 걸립니다)</div>`);
  const rows = _ckLast = await devCheck();
  const el = document.getElementById('ck-body');
  if (!el) return rows;
  const n = k => rows.filter(r => r.st === k).length;
  let g = '';
  el.innerHTML = `<div class="ck-sum"><b class="ok">✓ ${n('ok')}</b> <b class="warn">▲ ${n('warn')}</b> <b class="bad">✖ ${n('bad')}</b></div>` +
    rows.map(r => (r.g !== g ? `<div class="ck-g">${escHtml(g = r.g)}</div>` : '') +
      `<div class="ck-row ${r.st}"><span class="ck-i">${_CK_IC[r.st]}</span><span class="ck-n">${escHtml(r.name)}</span><span class="ck-v">${escHtml(r.v)}</span></div>`).join('') +
    `<div class="ui-btns ck-btns"><div class="ui-btn" ${act('devCheckGps')}>GPS 시험</div><div class="ui-btn" ${act('devCheckOpen')}>다시 점검</div><div class="ui-btn primary" ${act('devCheckCopy')}>보고서 복사</div></div>` +
    `<div class="sh-sub">손으로 해 볼 것(비행 기록 · QR 동기화 · USB 수신기 · 화면 끄기)은 도움말 '기기 점검' 목록을 따라 하세요.</div>`;
  return rows;
}
async function devCheckCopy() {
  const rows = _ckLast || await devCheck();
  const ok = await _diagCopyText(devCheckText(rows));
  uiToast(ok ? '점검 보고서를 복사했습니다 — 위치 · 키는 담기지 않습니다' : '복사하지 못했습니다', ok ? '' : 'warn');
  return ok;
}

// ── 오류 보고(켰을 때만) ─────────────────────────────────────────────
// 수신처: 개발자가 구독하는 ntfy 주제. 바꾸려면 ERR_ENDPOINT_DEFAULT 를 고치거나 설정에서 주소를 넣는다
// (자체 서버 · 다른 ntfy 주제). 공개 중계라 주제 이름을 아는 사람은 읽을 수 있다 — 그래서 내용을 다듬어 보낸다.
const ERR_ENDPOINT_DEFAULT = 'https://ntfy.sh/skycompass-err-q7v3m9k2x4', ERR_DAY_MAX = 5;
let errRepOn = (() => { try { return localStorage.getItem('errRep') === '1'; } catch (e) { return false; } })();
const _errSent = new Set();
let _errQ = [], _errTm = 0;
function errEndpoint() { try { return (localStorage.getItem('errRepUrl') || '').trim() || ERR_ENDPOINT_DEFAULT; } catch (e) { return ERR_ENDPOINT_DEFAULT; } }
// 내용 다듬기 — 좌표 · 숫자 · 주소 · 이메일 · 키처럼 보이는 것을 지운다. 파일 이름과 줄 번호만 남긴다.
function errScrub(msg, at) {
  const file = u => { try { return new URL(u).pathname.split('/').pop() || '?'; } catch (e) { return '?'; } };
  let m = String(msg || '').slice(0, 400)
    .replace(/https?:\/\/[^\s'"()]+/g, u => `<${file(u)}>`)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<이메일>')
    .replace(/\b[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\b/gi, '<키>')
    .replace(/[A-Za-z0-9_-]{24,}/g, '<긴 값>')
    .replace(/-?\d+\.\d+/g, '#').replace(/\d{3,}/g, '#');
  const a = String(at || '').replace(/https?:\/\/[^\s'"()]+?\/([^/\s'"()]+?)(?:\?[^\s:'"()]*)?(:\d+:\d+)/g, '$1$2').replace(/https?:\/\/[^\s'"()]+/g, u => file(u)).slice(0, 160);
  return { msg: m.slice(0, 300), at: a };
}
function _errDayOk() {
  const d = new Date().toISOString().slice(0, 10);
  let c = null; try { c = JSON.parse(localStorage.getItem('errRepDay') || 'null'); } catch (e) { c = null; }
  if (!c || c.d !== d) c = { d, n: 0 };
  if (c.n >= ERR_DAY_MAX) return false;
  c.n++; try { localStorage.setItem('errRepDay', JSON.stringify(c)); } catch (e) { _swallow(e); }
  return true;
}
function errReport(kind, msg, at) {
  if (!errRepOn) return false;
  const s = errScrub(msg, at), key = s.msg + '|' + s.at;
  if (_errSent.has(key)) return false;
  _errSent.add(key);
  _errQ.push(Object.assign({ kind }, s));
  clearTimeout(_errTm);
  _errTm = setTimeout(errFlush, 3000);
  return true;
}
async function errFlush() {
  const q = _errQ.splice(0);
  if (!q.length || navigator.onLine === false) return 0;
  let ver = '';
  try { ver = ((await caches.keys()).filter(k => /^navaid-app-v\d+$/.test(k)).sort().pop() || '').replace('navaid-app-', ''); } catch (e) { _swallow(e); }
  const plat = /Android/i.test(navigator.userAgent) ? 'Android' : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'iOS' : /Windows/i.test(navigator.userAgent) ? 'Windows' : /Mac/i.test(navigator.userAgent) ? 'Mac' : 'etc';
  let n = 0;
  for (const e of q) {
    if (!_errDayOk()) break;
    try {
      await fetch(errEndpoint(), { method: 'POST', body: `SkyCompass ${ver || '?'} · ${plat} · ${e.kind}\n${e.msg}${e.at ? '\n@ ' + e.at : ''}`, cache: 'no-store' });
      n++;
    } catch (err) { /* 못 보내도 앱은 그대로 — 다시 시도하지 않는다 */ }
  }
  return n;
}
window.addEventListener('error', ev => {
  if (!ev || !ev.message) return;          // 그림 · 스크립트를 못 받은 일(자원 오류)은 보내지 않는다
  errReport('uncaught', ev.message, ev.filename ? `${ev.filename}:${ev.lineno || 0}:${ev.colno || 0}` : '');
});
window.addEventListener('unhandledrejection', ev => {
  const r = ev && ev.reason;
  errReport('promise', (r && r.message) || String(r), ((r && r.stack) || '').split('\n')[1] || '');
});
async function errRepToggle() {
  if (!errRepOn && !(await uiConfirm('오류 보고를 켤까요?\n\n앱에 예상하지 못한 오류가 나면 오류 문장 · 파일 이름 · 앱 버전 · 기기 종류(안드로이드/iOS 등)만 개발자에게 보냅니다.\n' +
      '위치 · 좌표 · 숫자 · 주소 · 비행 기록 · 설정은 보내지 않습니다(지운 뒤 보냅니다).\n하루 최대 ' + ERR_DAY_MAX + '건 · 공개 중계(ntfy.sh)를 거칩니다.', { okText: '켜기' }))) return errRepOn;
  errRepOn = !errRepOn;
  try { localStorage.setItem('errRep', errRepOn ? '1' : '0'); } catch (e) { _swallow(e); }
  uiToast(errRepOn ? '오류 보고를 켰습니다 — 고맙습니다' : '오류 보고를 껐습니다');
  return errRepOn;
}
// 보낼 내용 미리 보기 — 지금까지 기록된 잡히지 않은 오류를 다듬은 모양으로
function errRepPreview() {
  const log = (typeof _swallowed === 'function' ? _swallowed() : []).filter(r => r.kind === 'uncaught' || r.kind === 'promise').slice(-10).reverse();
  const rows = log.map(r => errScrub(r.msg, r.at));
  uiSheetOpen('errrep', '오류 보고 — 보내는 내용', `<div class="sh-sub">오류가 나면 아래 모양으로 보냅니다(켜 둔 경우만). 위치 · 숫자는 # 로 지웁니다.</div>` +
    (rows.length ? rows.map(s => `<pre class="er-pre">${escHtml(s.msg)}${s.at ? '\n@ ' + escHtml(s.at) : ''}</pre>`).join('') : `<div class="sh-sub">기록된 오류가 없습니다.</div>`) +
    `<div class="sh-sub">수신처: ${escHtml(errEndpoint().replace(/^https:\/\//, ''))} · 지금 ${errRepOn ? '<b>켜짐</b>' : '꺼짐'}</div>`);
  return rows.length;
}

SET_TOGGLES.errRep = () => { errRepToggle().then(() => { try { if (window.currentMode === 'SETTINGS') switchMode('SETTINGS'); } catch (e) { _swallow(e); } }); return errRepOn; };
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) =>
  ACT(act('devCheckOpen'), '기기 점검', '위치 권한 · GPS · 센서 · 화면 꺼짐 막기 · 저장 · 연결이 이 기기에서 되는지 — 보고서 복사') +
  TOG('errRep', '오류 보고 보내기(익명)', `앱 오류가 나면 오류 문장만 개발자에게 — 위치 · 숫자는 지우고, 하루 ${ERR_DAY_MAX}건까지. 기본 꺼짐`, errRepOn) +
  ACT(act('errRepPreview'), '오류 보고 — 보내는 내용 보기', '켜기 전에 무엇이 가는지 봅니다') });
appRegister({ devCheckOpen, devCheckGps, devCheckCopy, errRepPreview });

(function checkCss() {
  const st = document.createElement('style');
  st.textContent = `
.ck-body { font-size:12.5px; } .ck-sum { display:flex; gap:12px; margin:2px 0 8px; font-size:14px; }
.ck-sum .ok, .ck-row.ok .ck-i { color:#5ee08a; } .ck-sum .warn, .ck-row.warn .ck-i { color:#ffcc44; } .ck-sum .bad, .ck-row.bad .ck-i { color:#ff7a6a; } .ck-row.skip .ck-i { color:#6b7a88; }
.ck-g { margin:10px 0 4px; color:#8fa2b3; font-size:11px; letter-spacing:.5px; }
.ck-row { display:grid; grid-template-columns:18px minmax(90px, 38%) 1fr; gap:6px; padding:6px 2px; border-bottom:1px solid rgba(255,255,255,.06); align-items:start; }
.ck-n { color:#e6eef5; font-weight:600; } .ck-v { color:#a9b8c6; word-break:keep-all; overflow-wrap:anywhere; }
.ck-btns { margin-top:10px; flex-wrap:wrap; }
.er-pre { white-space:pre-wrap; word-break:break-all; background:rgba(255,255,255,.05); border-radius:8px; padding:8px; font-size:11.5px; color:#cdd6df; margin:6px 0; }`;
  document.head.appendChild(st);
})();
