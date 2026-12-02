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
//      appEvery(이름, ms, fn, { visual, flying })
//        visual: 화면 그리기 — 앱이 화면 뒤에 있으면 쉰다
//        flying: 날 때 일 — 날지 않으면 SLOW_FACTOR 배 느리게(상태를 걷을 수 있게 아주 멈추지는 않는다)
//    경보·자동 넘김·기록처럼 화면 뒤에서도 해야 하는 일은 둘 다 주지 않는다.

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

const SCHED_TICK_MS = 200, SLOW_FACTOR = 5;
const _jobs = [];
function _schedFlying() {
  try { return (typeof gpsMode !== 'undefined' && gpsMode) || (typeof S !== 'undefined' && S.running); } catch (e) { return false; }
}
function appEvery(name, ms, fn, opts) {
  const j = Object.assign({ name, ms, fn, next: Date.now() + ms, runs: 0, cost: 0 }, opts || {});
  _jobs.push(j);
  return j;
}
let _schedWasFlying = false;
function _schedTick() {
  const now = Date.now(), hidden = appHidden(), flying = _schedFlying();
  // 날기 시작하면 느리게 돌던 '날 때 일' 을 곧장 — 5초씩 기다리지 않는다
  if (flying && !_schedWasFlying) _jobs.forEach(j => { if (j.flying && j.next > now) j.next = now; });
  _schedWasFlying = flying;
  for (const j of _jobs) {
    if (now < j.next) continue;
    let period = j.flying && !flying ? Math.max(j.ms * SLOW_FACTOR, 5000) : j.ms;
    // 절전 모드(21-power)면 화면 표시만 하는 일은 반으로 줄인다(경보 · 계산은 그대로)
    if (j.visual && typeof batSaverOn === 'function' && batSaverOn()) period *= 2;
    j.next = now + period;
    // 화면 끄기(26-dark)도 숨은 것과 같다 — 그리기만 하는 일은 쉰다(GPS · 기록 · 경보는 돈다)
    if (j.visual && (hidden || (typeof appDark === 'function' && appDark()))) continue;
    const t0 = performance.now();
    try { j.fn(now); } catch (e) { _swallow(e); }
    j.runs++; j.cost += performance.now() - t0;
  }
}
setInterval(_schedTick, SCHED_TICK_MS);
// 진단용 — 무엇이 얼마나 자주, 얼마나 오래 도는가
function appJobs() { return _jobs.map(j => ({ name: j.name, ms: j.ms, visual: !!j.visual, flying: !!j.flying, runs: j.runs, avgMs: j.runs ? +(j.cost / j.runs).toFixed(2) : 0 })); }

// 앞 파일(01-state)의 시계 — 이 파일보다 먼저 읽혀 여기서 건다
if (typeof clockRender === 'function') appEvery('clock', 1000, clockRender, { visual: true });
