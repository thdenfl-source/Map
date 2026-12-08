// ══════════════════════════════════════════════════════════════════
//  01-events — 기능을 잇는 자리 · 주기 작업 하나로
// ══════════════════════════════════════════════════════════════════
// ① 이벤트 — 종전에는 뒤 파일이 앞 파일의 함수를 덮어써서 기능을 덧붙였다
//    (updateWpMarkers = function () { orig(); … }). 파일 읽는 순서에 기대고, 하나가
//    덮어쓰기를 빠뜨리면 뒤의 것이 조용히 사라졌다. 이제 앞 파일이 '이런 일이 있었다'
//    를 알리고(appEmit), 뒤 파일은 듣기만 한다(appOn).
//      appOn('route:changed', fn)        지도 항로선을 다시 그렸다
//      appOn('plan:list', fn(area))       PLAN 목록을 그렸다
//      appOn('cdu:screen', fn(mode, container, footer, title))  CDU 화면을 그렸다
//      appCollect('status:chips')         상태 칩 HTML 을 모은다
//      appCollect('layers:rows')          레이어 패널 줄 HTML 을 모은다
//    듣는 쪽의 오류는 삼켜 진단 기록에 남긴다 — 한 기능의 오류가 다른 기능을 막지 않는다.
// ② 주기 작업 — 1~3초마다 도는 setInterval 이 파일마다 흩어져 39개였다. 하나의 박자로 모은다.
//      appEvery(이름, ms, fn, { visual, flying, pos })
//        visual: 화면 그리기 — 앱이 화면 뒤에 있으면 쉰다
//        flying: 날 때 일 — 날지 않으면 SLOW_FACTOR 배 느리게(상태를 걷을 수 있게 아주 멈추지는 않는다)
//        pos:    자리로만 셈하는 안내 — 자리가 그대로면 쉰다(POS_MAX_MS 마다는 한 번)
//    경보·자동 넘김·기록처럼 화면 뒤에서도 해야 하는 일은 visual 을 주지 않는다.
//    경보·자동 넘김·기록은 pos 도 주지 않는다(같은 자리라도 시간으로 세는 것이 있다).

const _evtMap = Object.create(null);
function appOn(name, fn) { (_evtMap[name] = _evtMap[name] || []).push(fn); return fn; }
function appOff(name, fn) { const a = _evtMap[name]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } }
function appEmit(name, ...args) {
  const a = _evtMap[name]; if (!a) return;
  a.slice().forEach(fn => { try { fn(...args); } catch (e) { _swallow(e); } });
}
// 듣는 쪽이 돌려준 값을 모은다(빈 값은 뺀다)
function appCollect(name, ...args) {
  const a = _evtMap[name]; if (!a) return [];
  const out = [];
  a.slice().forEach(fn => { try { const v = fn(...args); if (v != null && v !== '' && v !== false) out.push(v); } catch (e) { _swallow(e); } });
  return out;
}

// 박자는 0.5초 — 가장 잦은 일이 0.5초다(북쪽 화살표는 지도가 돌 때만 고친다). 0.2초 박자보다 깨는 횟수가 60% 적다.
// 박자는 조금 늦게 오기도 한다 — 다음 차례를 SCHED_SLACK_MS 앞당겨 봐야 1초 일이 1.5초로 밀리지 않는다.
const SCHED_TICK_MS = 500, SCHED_SLACK_MS = 60, SLOW_FACTOR = 5;
const _jobs = [];
// ── 비행 상태 · GPS 신선도 — 한 곳에서 ────────────────────────────────
// 종전에는 '날고 있다'(GPS 를 켰거나 자동 검사가 비행 중으로 켠 때)를 열 곳 남짓이 저마다 적었고
// (_opFlying · _trFlying · _voiceFlying · 주기 작업 …), 'GPS 위치가 아직 살아 있나' 도 아홉 곳에서 따로 셈했다.
//   flyLive()          GPS 를 켰거나 비행 중(S.running)
//   gpsAgeMs(now)      마지막 GPS 위치가 몇 ms 전인가(없으면 Infinity)
//   gpsFresh(ms)       GPS 를 켰고 마지막 위치가 ms 안쪽인가 — GPS_FRESH_MS(8초 · 상태 칩 · 정확도) · GPS_LIVE_MS(15초 · 자동 넘김 · 지형)
const GPS_FRESH_MS = 8000, GPS_LIVE_MS = 15000;
function flyLive() { try { return (typeof gpsMode !== 'undefined' && gpsMode) || !!S.running; } catch (e) { return false; } }
function gpsAgeMs(now) { try { return lastGpsMs ? (now || Date.now()) - lastGpsMs : Infinity; } catch (e) { return Infinity; } }
function gpsFresh(ms) { try { return !!(typeof gpsMode !== 'undefined' && gpsMode) && gpsAgeMs() < ms; } catch (e) { return false; } }
// 자리가 바뀌었나 — { pos: true } 일(주파수 · 관제권 안내 · 드론 구역 · NAV 자동 · 장애물 받기)은
// 자리(위치 · 고도 · 진로 · 속도 · 계획 · 새 GPS 위치)가 그대로면 쉰다 — GPS 가 멈췄거나 끊겼는데도
// 같은 자리로 거듭 셈하던 것을 줄인다. 그래도 POS_MAX_MS 마다는 한 번 돈다(켜고 끈 것 · 시간으로 바뀌는 것).
const POS_MAX_MS = 5000;
function _posKey() {
  try { return [S.lat, S.lon, S.alt, S.hdg, S.spd, S.awp, S.fwp, (S.wps || []).length, flyLive(), typeof lastGpsMs !== 'undefined' ? lastGpsMs : 0].join(); } catch (e) { return ''; }
}
function appEvery(name, ms, fn, opts) {
  const j = Object.assign({ name, ms, fn, next: Date.now() + ms, runs: 0, cost: 0, skips: 0 }, opts || {});
  _jobs.push(j);
  return j;
}
// 더 할 일이 없는 일을 뺀다(다시 걸 때는 appEvery) — 도는 중에 불러도 된다(다음 차례에 빠진다)
function appEveryStop(name) { _jobs.forEach(j => { if (j.name === name) j.done = true; }); }
let _schedWasFlying = false;
function _schedTick() {
  const now = Date.now(), hidden = appHidden(), flying = flyLive();
  let pk = null;
  // 날기 시작하면 느리게 돌던 '날 때 일' 을 곧장 — 5초씩 기다리지 않는다
  if (flying && !_schedWasFlying) _jobs.forEach(j => { if (j.flying && j.next > now) j.next = now; });
  _schedWasFlying = flying;
  for (let i = _jobs.length - 1; i >= 0; i--) if (_jobs[i].done) _jobs.splice(i, 1);
  for (const j of _jobs) {
    if (j.done || now < j.next - SCHED_SLACK_MS) continue;
    let period = j.flying && !flying ? Math.max(j.ms * SLOW_FACTOR, 5000) : j.ms;
    // 절전 모드(21-power)면 화면 표시만 하는 일은 반으로 줄인다(경보 · 계산은 그대로)
    if (j.visual && typeof batSaverOn === 'function' && batSaverOn()) period *= 2;
    j.next = now + period;
    // 화면 끄기(26-dark)도 숨은 것과 같다 — 그리기만 하는 일은 쉰다(GPS · 기록 · 경보는 돈다)
    if (j.visual && (hidden || (typeof appDark === 'function' && appDark()))) continue;
    if (j.pos) {
      if (pk == null) pk = _posKey();
      if (pk === j.posKey && now - (j.posAt || 0) < POS_MAX_MS) { j.skips++; continue; }
      j.posKey = pk; j.posAt = now;
    }
    const t0 = performance.now();
    try { j.fn(now); } catch (e) { _swallow(e); }
    j.runs++; j.cost += performance.now() - t0;
  }
}
setInterval(_schedTick, SCHED_TICK_MS);
// ③ 화면마다 도는 일(움직임) — 2D 매끄러운 표시(32-smooth) · 3D 카메라(31-view3d) · 3D 미리 날기(20-offline)가
//    저마다 rAF 고리를 돌았다. 화면 주사율(60~120번/초)로 깨어 그리기만 30번으로 걸렀고, 화면을 꺼도 깼다.
//    이제 고리 하나가 그릴 때만 깬다(30번/초 · 절전이면 15번): setTimeout 으로 쉬었다가 rAF 로 화면에 맞춰 한 번.
//    화면이 꺼져 있으면(26-dark) 그리지 않고 1초에 한 번만 깨어 본다. 앱이 화면 뒤면 rAF 가 오지 않아 쉰다.
//      appFrame(이름, fn(ts))   fn 이 false 를 돌려주면 빠진다 · 같은 이름은 하나만(겹쳐 걸리지 않는다)
//      appFrameStop(이름) · appFrameOn(이름)
const FRAME_MS = 33, FRAME_SAVER_MS = 66, FRAME_DARK_MS = 1000, FRAME_SLOW_MS = 20;
const _frames = new Map();
let _frTimer = 0, _frRaf = 0, _frLast = 0, _frReq = 0, _frSlow = false;
function appFrame(name, fn) { _frames.set(name, fn); _frKick(); }
function appFrameStop(name) { _frames.delete(name); }
function appFrameOn(name) { return _frames.has(name); }
function _frDark() { return typeof appDark === 'function' && appDark(); }
function _frGap() { return _frDark() ? FRAME_DARK_MS : typeof batSaverOn === 'function' && batSaverOn() ? FRAME_SAVER_MS : FRAME_MS; }
function _frAsk() { _frReq = performance.now(); _frRaf = requestAnimationFrame(_frRun); }
function _frKick() {
  if (_frTimer || _frRaf || !_frames.size) return;
  // _frLast 는 지난번에 그린 때 — 그 뒤 gap 에 오는 화면을 잡도록 조금(6ms) 먼저 깬다
  // (rAF 의 ts 는 화면이 시작한 때라 늦게 불리면 한참 앞선 값이다 — 그걸로 재면 화면마다 깬다)
  const wait = _frGap() - (performance.now() - _frLast) - 6;
  // 화면이 느리면(한 화면이 길다 — 3D 를 소프트웨어로 그릴 때) 쉬지 않고 다음 화면을 바로 건다.
  // 쉬었다 걸면 바쁜 화면 하나를 통째로 건너뛰어 움직임이 툭툭 끊긴다(그때는 화면 자체가 느려 덜 깬다).
  if (wait <= 0 || (_frSlow && !_frDark())) _frAsk();
  else _frTimer = setTimeout(() => { _frTimer = 0; _frAsk(); }, wait);
}
function _frRun() {
  const now = performance.now();
  _frRaf = 0;
  _frSlow = now - _frReq > FRAME_SLOW_MS;            // rAF 를 걸고 받기까지 20ms 넘게 — 한 화면이 길다
  if (now - _frLast < _frGap() - 6) { _frKick(); return; }   // 바로 건 화면이 일찍 왔다 — 다음 것을
  _frLast = now;
  if (!_frDark()) {
    for (const [k, fn] of [..._frames]) {
      if (_frames.get(k) !== fn) continue;                   // 앞의 일이 빼거나 바꿨다
      let go = false;
      try { go = fn(now) !== false; } catch (e) { _swallow(e); }
      if (!go && _frames.get(k) === fn) _frames.delete(k);
    }
  }
  _frKick();
}

// 진단용 — 무엇이 얼마나 자주, 얼마나 오래 도는가
function appJobs() { return _jobs.map(j => ({ name: j.name, ms: j.ms, visual: !!j.visual, flying: !!j.flying, pos: !!j.pos, runs: j.runs, skips: j.skips, avgMs: j.runs ? +(j.cost / j.runs).toFixed(2) : 0 })); }

// 앞 파일(01-state)의 시계 — 이 파일보다 먼저 읽혀 여기서 건다
if (typeof clockRender === 'function') appEvery('clock', 1000, clockRender, { visual: true });
