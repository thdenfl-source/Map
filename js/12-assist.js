// ══════════════════════════════════════════════════════════════════
//  12-assist — 진단 기록 · 음성 알림
// ══════════════════════════════════════════════════════════════════

// ──────────────────────────────────────────────────────────────────
//  🩺 진단 기록 (CDU ⚙ Setting → 진단 기록)
// ──────────────────────────────────────────────────────────────────
// 비행 중에 "뭔가 이상했다" 를 나중에 되짚을 수 있게, 앱이 조용히 삼킨 오류
// (_swallow)와 아무도 잡지 않은 오류를 시각과 함께 보여 준다. 저장 공간·GPS·
// 서비스 워커 상태를 한 장에 모으고, [복사] 로 글자 그대로 옮겨 보낼 수 있다.
// 위치·주소·키 같은 개인 정보는 담지 않는다(좌표도 넣지 않는다).

function _diagFmtBytes(n) {
  if (!Number.isFinite(n)) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}
function _diagTime(t) {
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function _diagAge(ms) {
  if (!ms) return '받은 적 없음';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return s + '초 전';
  if (s < 3600) return Math.round(s / 60) + '분 전';
  return Math.round(s / 3600) + '시간 전';
}
// localStorage 항목별 크기(문자 수 × 2 바이트 — 브라우저가 UTF-16 으로 센다)
function _diagLocalStorage() {
  const rows = [];
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const v = localStorage.getItem(k) || '';
      const b = (k.length + v.length) * 2;
      total += b;
      rows.push([k, b]);
    }
  } catch (e) { _swallow(e); }
  rows.sort((a, b) => b[1] - a[1]);
  return { total, count: rows.length, top: rows.slice(0, 8) };
}

// 모든 값을 모은다 — 화면과 [복사] 글이 같은 것을 쓴다
async function diagCollect() {
  const sec = [];
  // 앱
  let ver = APP_VERSION, sw = '없음';
  try { ver = await appVersionLabel(); } catch (e) { _swallow(e); }   // '1.0.0 (v505)' — 스토어 버전(캐시 번호)
  try {
    if (navigator.serviceWorker) sw = navigator.serviceWorker.controller ? '동작 중(오프라인 사용 가능)' : '등록 전 또는 꺼짐';
  } catch (e) { _swallow(e); }
  let standalone = false;
  try { standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { _swallow(e); }
  sec.push({ t: '앱', rows: [
    ['버전(캐시)', ver],
    ['서비스 워커', sw],
    ['실행 방식', standalone ? '홈 화면 앱' : '브라우저 탭'],
    ['네트워크', navigator.onLine ? '온라인' : '오프라인'],
    ['그리기 속도', (typeof _simSlow !== 'undefined' && _simSlow) ? '절전(PFD 숨김 · 초당 4회)' : '정상'],
  ] });
  // 기기
  sec.push({ t: '기기', rows: [
    ['화면', `${screen.width}×${screen.height} · 창 ${innerWidth}×${innerHeight} · ×${(window.devicePixelRatio || 1).toFixed(2)}`],
    ['브라우저', navigator.userAgent],
  ] });
  // GPS
  let gpsRows = [['GPS', (typeof gpsMode !== 'undefined' && gpsMode) ? '켜짐' : '꺼짐']];
  try {
    gpsRows.push(['마지막 위치', _diagAge(typeof lastGpsMs !== 'undefined' ? lastGpsMs : 0)]);
    if (typeof _gpsLastAcc !== 'undefined' && _gpsLastAcc != null) gpsRows.push(['정확도', Math.round(_gpsLastAcc) + ' m']);
    if (typeof _trkRec !== 'undefined') gpsRows.push(['항적 녹화', _trkRec ? `녹화 중 · ${_trkPts.length}점` : '꺼짐']);
  } catch (e) { _swallow(e); }
  sec.push({ t: 'GPS', rows: gpsRows });
  // 저장 공간
  const st = [];
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      st.push(['기기 저장소', `${_diagFmtBytes(e.usage)} / ${_diagFmtBytes(e.quota)}`]);
    }
    if (navigator.storage && navigator.storage.persisted) {
      st.push(['지워지지 않게 보호', (await navigator.storage.persisted()) ? '예' : '아니오(공간이 모자라면 브라우저가 지울 수 있음)']);
    }
  } catch (e) { _swallow(e); }
  const ls = _diagLocalStorage();
  st.push(['설정·기록(localStorage)', `${_diagFmtBytes(ls.total)} · ${ls.count}개`]);
  ls.top.forEach(([k, b]) => st.push(['  · ' + k, _diagFmtBytes(b)]));
  appCollect('diag:storage').forEach(r => st.push(r));     // 장애물·헬기장 자료(13-hazard) …
  sec.push({ t: '저장 공간', rows: st });
  // 주기 작업 — 무엇이 얼마나 오래 도는가(01-events.js)
  try { const J = appJobs().filter(j => j.runs).sort((a, b) => b.avgMs * b.runs - a.avgMs * a.runs).slice(0, 6);
    if (J.length) sec.push({ t: '주기 작업(많이 쓴 순)', rows: J.map(j => [j.name, `${j.runs}회 · 평균 ${j.avgMs}ms · ${j.ms / 1000}초마다${j.visual ? ' · 화면' : ''}${j.flying ? ' · 비행' : ''}`]) }); } catch (e) { _swallow(e); }
  // 오류
  const log = _swallowed();
  const sum = _swallowSummary();
  return { sec, log, sum, data: appErrLog().slice().reverse(), at: Date.now() };
}

function diagText(d) {
  const L = [`[진단 기록] ${_diagTime(d.at)}`];
  d.sec.forEach(s => { L.push('', `■ ${s.t}`); s.rows.forEach(([k, v]) => L.push(`${k}: ${v}`)); });
  if ((d.data || []).length) {
    L.push('', `■ 자료 받기 · 저장 오류 ${d.data.length}가지(기기에 남은 것)`);
    d.data.forEach(r => L.push(`${_diagTime(r.t)} [${r.area}] ${r.msg}${r.n > 1 ? ` ×${r.n}` : ''}${r.net ? ' (연결)' : ''}`));
  }
  L.push('', `■ 오류 ${d.log.length}건`);
  d.sum.slice(0, 10).forEach(([m, n]) => L.push(`×${n}  ${m}`));
  if (d.log.length) {
    L.push('', '— 최근 —');
    d.log.slice(-15).reverse().forEach(r =>
      L.push(`${_diagTime(r.t)} ${r.kind === 'uncaught' ? '[잡히지 않음] ' : r.kind === 'promise' ? '[비동기] ' : r.area ? `[${r.area}] ` : ''}${r.msg}${r.at ? '  @ ' + r.at : ''}`));
  }
  return L.join('\n');
}

function _diagHtml(d) {
  const head = t => `<div style="color:#556;font-size:10px;letter-spacing:1px;margin:10px 0 4px;">${escHtml(t)}</div>`;
  const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 2px;border-bottom:1px solid #141c24;">` +
    `<span style="color:#8a97a5;font-size:10px;white-space:pre;">${escHtml(k)}</span>` +
    `<span style="color:#cdd6df;font-size:10px;text-align:right;word-break:break-all;">${escHtml(v)}</span></div>`;
  let h = d.sec.map(s => head(s.t) + s.rows.map(([k, v]) => row(k, v)).join('')).join('');
  // 자료 받기 · 저장 오류 — 다시 켜도 남는다(01-state appErr). 연결이 끊겨 못 받은 것은 흐리게
  if ((d.data || []).length) h += head(`자료 받기 · 저장 오류 ${d.data.length}가지 — 기기에 남은 것`) + d.data.map(r =>
    `<div class="dg-err${r.net ? ' net' : ''}"><span class="dg-t">${_diagTime(r.t)}</span> <b>${escHtml(r.area)}</b> ${escHtml(r.msg)}` +
    `${r.n > 1 ? ` <i>×${r.n}</i>` : ''}${r.net ? ' <i>(연결)</i>' : ''}</div>`).join('');
  h += head(`오류 ${d.log.length}건`);
  if (!d.log.length) h += `<div style="color:#6a8;font-size:10px;padding:4px 2px;">기록된 오류가 없습니다.</div>`;
  else {
    h += d.sum.slice(0, 10).map(([m, n]) =>
      `<div style="font-size:10px;padding:2px;color:#ffcc80;"><b style="color:#ff9e80;">×${n}</b> ${escHtml(m)}</div>`).join('');
    h += `<div style="color:#556;font-size:10px;margin:6px 0 2px;">최근</div>` +
      d.log.slice(-15).reverse().map(r =>
        `<div style="font-size:10px;padding:2px;color:#9fb4c8;border-bottom:1px solid #141c24;">` +
        `<span style="color:#6b7683;">${_diagTime(r.t)}</span> ` +
        (r.kind === 'uncaught' ? '<span style="color:#ff5252;">잡히지 않음</span> ' : r.kind === 'promise' ? '<span style="color:#ff9100;">비동기</span> ' : r.area ? `<span style="color:#ffcc80;">${escHtml(r.area)}</span> ` : '') +
        `${escHtml(r.msg)}${r.at ? `<div style="color:#4a5563;">@ ${escHtml(r.at)}</div>` : ''}</div>`).join('');
  }
  return h;
}

let _diagLast = null;
function renderDiagScreen(container, footer, title) {
  title.innerText = 'Diagnostics';
  const KIND = { '#00e5ff': 'primary', '#ff9e80': 'danger' };
  const btn = (attrs, label, color) => `<div ${attrs} class="ui-btn block ${KIND[color] || ''}">${label}</div>`;
  container.innerHTML =
    `<div style="display:flex;gap:5px;margin-bottom:4px;">` +
      btn(act('diagCopy', '$el'), '📋 복사', '#00e5ff') +
      btn(act('diagClear'), '🗑 오류 지우기', '#ff9e80') +
      btn(act('switchMode', 'DIAG'), '↻ 새로', '#8bc34a') +
    `</div>` +
    `<div style="color:#4a5563;font-size:10px;line-height:1.4;">문제가 생겼을 때 [복사] 해서 보내 주세요. 위치·주소·키는 담기지 않습니다.</div>` +
    `<div id="diag-body" style="color:#567;font-size:10px;padding:8px 2px;">모으는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')");
  diagCollect().then(d => {
    _diagLast = d;
    const el = document.getElementById('diag-body');
    if (el) el.innerHTML = _diagHtml(d);
  }).catch(_swallow);
}
CDU_SCREENS.DIAG = renderDiagScreen;

function _diagCopyText(txt) {
  try {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(txt).then(() => true, () => false);
  } catch (e) { _swallow(e); }
  try {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Promise.resolve(ok);
  } catch (e) { return Promise.resolve(false); }
}
async function diagCopy(el) {
  const d = _diagLast || await diagCollect();
  const ok = await _diagCopyText(diagText(d));
  uiToast(ok ? '진단 기록을 복사했습니다' : '복사하지 못했습니다', ok ? '' : 'warn');
  if (el) { const o = el.textContent; el.textContent = ok ? '✓ 복사됨' : '복사 실패'; setTimeout(() => { el.textContent = o; }, 1200); }
}
function diagClear() {
  const keep = _SWALLOW_LOG.splice(0, _SWALLOW_LOG.length), keepData = appErrLog();
  appErrClear();
  switchMode('DIAG');
  uiUndoToast(`오류 기록 ${keep.length + keepData.length}건을 지웠습니다`, () => {
    _SWALLOW_LOG.unshift(...keep);
    if (keepData.length) appStore.set(APP_ERR_KEY, keepData);
    if (window.currentMode === 'DIAG') switchMode('DIAG');
  });
}

// ──────────────────────────────────────────────────────────────────
//  🔊 음성 알림
// ──────────────────────────────────────────────────────────────────
// 조종 중에는 화면을 계속 볼 수 없다. 경보 띠가 뜨는 순간을 말로도 알린다.
//   · 공역 접근 / 진입         · HTAWS 지형 경보
//   · 활성 웨이포인트 1NM 전 · 다음 웨이포인트로 넘어감
//   · VNAV 강하 10초 전 / 강하 시작
// 같은 말은 일정 시간 안에 되풀이하지 않는다. 지형 경보는 하던 말을 끊고 먼저 한다.
// 휴대폰 브라우저(특히 iOS)는 사용자가 한 번 화면을 눌러야 소리를 낼 수 있다 —
// 첫 터치 때 소리 없는 말을 한 번 해 둔다.
let _voiceOn = true;
try { _voiceOn = localStorage.getItem('voiceOn') !== '0'; } catch (e) { _swallow(e); }
const _voiceLast = {};          // key → 마지막으로 말한 시각
let _voiceSpoken = [];          // 검사·진단용 최근 말 기록
let _voiceUnlocked = false;

function voiceEnabled() { return _voiceOn; }
function _voiceSynth() { try { return window.speechSynthesis || null; } catch (e) { return null; } }
function _voicePick(sy) {
  try {
    const vs = sy.getVoices ? sy.getVoices() : [];
    return vs.find(v => /^ko(-|_|$)/i.test(v.lang)) || null;
  } catch (e) { return null; }
}
// text: 말할 글, key: 되풀이 막는 이름, gapMs: 같은 key 를 다시 말하기까지,
// opts.urgent: 하던 말을 끊고 먼저
function voiceSay(text, key, gapMs, opts) {
  if (!_voiceOn || !text) return false;
  const sy = _voiceSynth();
  if (!sy || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const k = key || text, now = Date.now();
  const gap = gapMs == null ? 30000 : gapMs;
  if (_voiceLast[k] && now - _voiceLast[k] < gap) return false;
  _voiceLast[k] = now;
  try {
    if (opts && opts.urgent) sy.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = 1.05;
    const v = _voicePick(sy);
    if (v) u.voice = v;
    sy.speak(u);
    _voiceSpoken.push({ t: now, text, key: k });
    if (_voiceSpoken.length > 30) _voiceSpoken.shift();
    return true;
  } catch (e) { _swallow(e); return false; }
}
function voiceToggle() {
  _voiceOn = !_voiceOn;
  appStore.setFlag('voiceOn', _voiceOn);
  if (_voiceOn) voiceSay('음성 알림을 켭니다', 'voice-test', 0);
  else { const sy = _voiceSynth(); try { sy && sy.cancel(); } catch (e) { _swallow(e); } }
  uiToast(_voiceOn ? '🔊 음성 알림 켬' : '🔇 음성 알림 끔');
}
// 첫 터치 때 소리 길을 연다(iOS Safari 는 사용자 동작 안에서 한 번 말해야 한다)
(function voiceUnlockOnce() {
  const go = () => {
    if (_voiceUnlocked) return;
    _voiceUnlocked = true;
    document.removeEventListener('pointerdown', go, true);
    try {
      const sy = _voiceSynth();
      if (!sy || typeof SpeechSynthesisUtterance === 'undefined') return;
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      sy.speak(u);
    } catch (e) { _swallow(e); }
  };
  document.addEventListener('pointerdown', go, true);
})();

// 말로 읽기 좋게 — 식별부호는 한 글자씩(SEL → "S E L"), 거리는 단위를 말로
function voiceIdent(id) {
  const s = String(id || '').trim();
  if (!s) return '';
  return /^[A-Z0-9]{2,6}$/.test(s) ? s.split('').join(' ') : s;
}
function voiceDist(nm) {
  if (!Number.isFinite(nm)) return '';
  if (typeof unitDist !== 'undefined' && unitDist === 'km') {
    const km = nm * 1.852;
    return (km < 10 ? km.toFixed(1) : Math.round(km)) + ' 킬로미터';
  }
  return (nm < 10 ? nm.toFixed(1) : Math.round(nm)) + ' 마일';
}
function voiceBearing(deg) {
  const d = String(Math.round(((deg % 360) + 360) % 360) || 360).padStart(3, '0');
  return d.split('').join(' ');
}
// 날고 있는가(지상에서 앱만 켜 둔 때는 말하지 않는다)
function _voiceFlying() {
  try { return (typeof gpsMode !== 'undefined' && gpsMode) || (S && S.running); } catch (e) { return false; }
}

// 경보 쪽에서 부르는 자리 — 각 경보가 상태가 바뀌는 순간 한 번 부른다
function voiceAlert(kind, info) {
  if (!_voiceOn) return;
  info = info || {};
  switch (kind) {
    case 'aspc-in':   voiceSay(`공역 진입. ${info.name || ''}`, 'aspc-in:' + (info.id || ''), 60000, { urgent: true }); break;
    case 'aspc-near': voiceSay(`공역 접근. ${info.name || ''}, ${voiceDist(info.nm)}`, 'aspc-near:' + (info.id || ''), 120000); break;
    case 'terrain':   voiceSay('지형 주의. 지형 주의.', 'terrain', 15000, { urgent: true }); break;
    case 'vnav-pre':  voiceSay('10초 후 강하 시작', 'vnav-pre', 20000); break;
    case 'vnav-begin':voiceSay(`강하 시작${info.vs ? `. 분당 ${Math.abs(Math.round(info.vs / 50) * 50)} 피트` : ''}`, 'vnav-begin', 20000); break;
    case 'wp-next':   voiceSay(`다음, ${voiceIdent(info.ident)}. 방위 ${voiceBearing(info.brg)}`, 'wp-next:' + info.ident, 20000); break;
    case 'wp-near':   voiceSay(`${info.last ? '목적지 ' : ''}${voiceIdent(info.ident)}, ${voiceDist(info.nm)} 전`, 'wp-near:' + info.ident, 120000); break;
  }
}

// 활성 웨이포인트에 1NM 안쪽으로 들어서는 순간 — 1초마다 본다
let _voiceWpNear = { key: '', inside: false };
function _voiceWpTick() {
  if (!_voiceOn || !_voiceFlying()) return;
  if (!S || S.awp < 0 || S.awp >= S.wps.length) { _voiceWpNear = { key: '', inside: false }; return; }
  const w = S.wps[S.awp];
  const key = `${S.awp}:${w.ident}:${w.lat.toFixed(4)},${w.lon.toFixed(4)}`;
  if (key !== _voiceWpNear.key) _voiceWpNear = { key, inside: false };
  const d = distance(S.lat, S.lon, w.lat, w.lon);
  const NEAR = 1.0;
  if (!_voiceWpNear.inside && d <= NEAR && d > 0.15) {
    _voiceWpNear.inside = true;
    voiceAlert('wp-near', { ident: w.ident, nm: NEAR, last: S.awp === S.wps.length - 1 });
  } else if (_voiceWpNear.inside && d > NEAR * 1.6) {
    _voiceWpNear.inside = false;            // 멀어졌다 다시 오면 또 알린다
  }
}
appEvery('voiceWp', 1000, _voiceWpTick, { flying: true });

// 다음 웨이포인트로 넘어가는 순간(자동 시퀀싱·SUSP 해제) — selectWP 가 알린다
appOn('wp:select', (i, before) => {
  if (_voiceOn && _voiceFlying() && before >= 0 && i === before + 1 && S.wps[i]) {
    const w = S.wps[i];
    let brg = bearing(S.lat, S.lon, w.lat, w.lon);
    try { brg = toMag(brg); } catch (e) { /* 자편차 없으면 진방위 */ }
    voiceAlert('wp-next', { ident: w.ident, brg });
  }
});

appRegister({ diagCopy, diagClear, voiceToggle });
