// ══════════════════════════════════════════════════════════════════
//  33-vflight — 3D 조종석의 가상 비행(GOD 모드) — 경로를 미리 날아 보며 확인
// ══════════════════════════════════════════════════════════════════
// 비행 시뮬레이터 조종석의 조종 단추처럼, 3D 조종석 보기에서 손잡이로 날아 본다.
// GOD 모드 — 비행 역학 없이 누르는 대로 움직인다. 제자리(0kt)~1,200kt, 지형도 뚫고 지나간다.
//   ▲ / ▼   고도 ±100ft (누르고 있으면 계속)
//   ◀ / ▶   방향 ∓ / ± 5°
//   속도＋ / 속도−   한 단계씩(0 · 20 · 40 … 1,200kt)
//   가운데(✈ / ⏸)   시작 · 멈춤 · 계속 — 처음 누르면 지금 자리 · 고도 · 기수에서 시작
//   경로   비행계획을 따라 자동으로 — 지금 다리의 출발점에서, 다리마다 계획 고도(VNAV · 계획 고도)로.
//          ◀ / ▶ 를 누르면 손으로 돌아오고, ▲ / ▼ 를 누르면 고도만 손으로.
// 가상 비행은 화면만 움직인다 — S(실제 위치 · 항법 · 경보 · 기록)는 건드리지 않는다.
// 'GOD 모드 — 실제 위치 아님' 표시가 늘 떠 있고, ✕ 로 끝내면 실제 위치로 돌아온다.
// 외부 보기로 바꾸면 가상 항공기를 뒤에서 본다(계속 난다). 2D 로 바꾸면 끝난다.

const VF_KT = [0, 20, 40, 60, 80, 100, 120, 150, 200, 300, 500, 800, 1200];
const VF_ALT_MAX = 30000;
const VF = { on: false, lat: 0, lon: 0, alt: 0, hdg: 0, kt: 0, paused: false, route: null, readT: 0 };

// 31-view3d 가 카메라 · 입체 기준 자리로 쓴다(가상 비행 중일 때만)
function vfState() { return VF.on ? { lat: VF.lat, lon: VF.lon, alt: VF.alt, hdg: VF.hdg } : null; }

function _vfBegin() {
  if (VF.on) return;
  const s = typeof acSmooth === 'function' ? acSmooth() : { lat: S.lat, lon: S.lon, alt: S.alt, hdg: S.hdg };
  const spd = Number.isFinite(S.spd) ? S.spd : 0;
  const kt = spd >= 20 ? VF_KT.reduce((a, b) => (Math.abs(b - spd) < Math.abs(a - spd) ? b : a)) : 0;
  Object.assign(VF, { on: true, lat: s.lat, lon: s.lon, alt: Math.max(0, Math.round(s.alt || 0)), hdg: normA(s.hdg || 0), kt, paused: false, route: null });
}
function vfEnd() {
  if (!VF.on) return;
  VF.on = false; VF.route = null;
  try { if (typeof v3Build === 'function') v3Build(true); } catch (e) { _swallow(e); }
  // 실제 위치로 — 손으로 지도를 옮겨 따라가기가 꺼져 있었어도 다시 켜고 고른 시점으로 잡는다
  try { if (typeof v3SetCam === 'function' && _view3dOn) v3SetCam(V3.cam); } catch (e) { _swallow(e); }
  vfUiSync();
}
// 다리 끝 지점 i 의 계획 고도(24-route 의 legAltFt — VNAV 고도, 없으면 계획 고도)
function _vfLegAlt(i) {
  try { if (typeof legAltFt === 'function') { const a = legAltFt(i); if (Number.isFinite(a) && a > 0) return a; } } catch (e) { _swallow(e); }
  return VF.alt;
}
function _vfRouteStart() {
  const w = S.wps || [];
  if (w.length < 2) { uiToast('비행계획이 없습니다 — 지점을 둘 이상 넣으면 경로를 따라 날아 봅니다', 'warn', 3500); return false; }
  const i0 = Math.max(0, Math.min(w.length - 2, (S.awp || 0) - 1));      // 지금 다리의 출발점(처음이면 첫 지점)
  _vfBegin();
  Object.assign(VF, { lat: w[i0].lat, lon: w[i0].lon, hdg: bearing(w[i0].lat, w[i0].lon, w[i0 + 1].lat, w[i0 + 1].lon), alt: _vfLegAlt(i0 + 1), paused: false });
  if (VF.kt < 60) VF.kt = 120;
  VF.route = { i: i0 + 1, altAuto: true };
  uiToast(`경로 따라 — ${w[i0].ident || '출발'} → ${w[i0 + 1].ident || '다음'}`, '', 2500);
  return true;
}

// 한 걸음(31-view3d 의 화면 고리가 부른다 · dt 초)
function vfStep(dt) {
  if (!VF.on || VF.paused || !(dt > 0)) return;
  dt = Math.min(dt, 0.5);                       // 잠시 쉬었다 돌아와도 한꺼번에 튀지 않게(느린 기기도 제 속도로)
  const r = VF.route, w = S.wps || [];
  if (r) {
    if (!w[r.i]) VF.route = null;
    else {
      const t = w[r.i];
      // 지점에 다 오면 다음 다리로(빠를수록 일찍 — 2초 거리, 최소 0.15NM)
      if (distance(VF.lat, VF.lon, t.lat, t.lon) < Math.max(0.15, VF.kt * 2 / 3600)) {
        if (r.i >= w.length - 1) {
          VF.route = null; VF.paused = true;
          uiToast(`경로 끝 — ${t.ident || '도착'}`, '', 2500);
          _vfRead(true); return;
        }
        r.i++;
      }
      const n = w[r.i];
      const turn = normAS(bearing(VF.lat, VF.lon, n.lat, n.lon) - VF.hdg), max = 45 * dt;   // GOD: 초당 45° 까지
      VF.hdg = normA(VF.hdg + Math.max(-max, Math.min(max, turn)));
      if (r.altAuto) {
        const rate = Math.max(15, VF.kt * 0.5) * dt;                       // ft/초(120kt → 60ft/초)
        VF.alt += Math.max(-rate, Math.min(rate, _vfLegAlt(r.i) - VF.alt));
      }
    }
  }
  if (VF.kt > 0) { const p = destPoint(VF.lat, VF.lon, VF.hdg, VF.kt * dt / 3600); VF.lat = p[0]; VF.lon = p[1]; }
  _vfRead();
}

// 손잡이 — 'up' · 'down' · 'left' · 'right' · 'faster' · 'slower' · 'go'(시작 · 멈춤) · 'route'
function vfCtl(d) {
  if (d === 'route') {
    if (VF.route) { VF.route = null; uiToast('경로 따라가기 끔 — 손으로 날아 봅니다', '', 2000); }
    else _vfRouteStart();
    vfUiSync(); return;
  }
  const fresh = !VF.on;
  _vfBegin();
  if (d === 'go') {
    if (fresh || VF.paused) { VF.paused = false; if (!VF.kt) VF.kt = 120; }
    else VF.paused = true;
  } else if (d === 'up' || d === 'down') {
    VF.alt = Math.max(0, Math.min(VF_ALT_MAX, Math.round(VF.alt / 100) * 100 + (d === 'up' ? 100 : -100)));
    if (VF.route) VF.route.altAuto = false;
  } else if (d === 'left' || d === 'right') {
    VF.hdg = normA(VF.hdg + (d === 'right' ? 5 : -5));
    if (VF.route) { VF.route = null; uiToast('경로 따라가기 끔 — 손으로 날아 봅니다', '', 2000); }
  } else if (d === 'faster') {
    VF.kt = VF_KT.find(k => k > VF.kt) ?? VF_KT[VF_KT.length - 1];
    VF.paused = false;
  } else if (d === 'slower') {
    VF.kt = [...VF_KT].reverse().find(k => k < VF.kt) ?? 0;
  } else return;
  if (fresh) vfUiSync();
  _vfRead(true);
  try { if (typeof v3CamApply === 'function') v3CamApply(); } catch (e) { _swallow(e); }   // 멈춰 있어도 곧장 보이게
}

// ── 화면 ─────────────────────────────────────────────────────────────
function vfUiSync(live) {
  if (live == null) live = typeof _view3dOn !== 'undefined' && !!_view3dOn && !!followMode;
  if (VF.on && !(typeof _view3dOn !== 'undefined' && _view3dOn)) { VF.on = false; VF.route = null; }   // 2D 로 바꾸면 끝
  const fly = document.getElementById('v3-fly'), god = document.getElementById('v3-god');
  const flyOn = !!live && typeof V3 !== 'undefined' && V3.cam === 'cockpit';
  if (typeof v3PadShow === 'function') v3PadShow(fly, flyOn); else if (fly) fly.classList.toggle('active', flyOn);
  if (god) god.classList.toggle('active', VF.on);
  _vfRead(true);
  if (typeof _v3Layout === 'function') _v3Layout();
}
function _vfRead(force) {
  const now = performance.now();
  if (!force && now - VF.readT < 250) return;
  VF.readT = now;
  const go = document.getElementById('v3-fly-go');
  if (go) {
    const run = VF.on && !VF.paused;
    go.textContent = run ? '⏸' : '✈';
    go.setAttribute('aria-label', run ? '멈춤' : (VF.on ? '계속' : '가상 비행 시작'));
  }
  const rt = document.getElementById('v3-fly-rt');
  if (rt) { rt.classList.toggle('on', !!VF.route); rt.setAttribute('aria-pressed', VF.route ? 'true' : 'false'); }
  const hint = document.querySelector('#v3-fly .v3-pad-read');
  if (hint) hint.textContent = VF.on ? '' : '누르면 가상 비행';
  const g = document.getElementById('v3-god-txt');
  if (!g) return;
  if (!VF.on) { g.textContent = ''; return; }
  let clr = null;
  try { const e = typeof _v3Elev === 'function' ? _v3Elev(VF.lat, VF.lon) : null; if (e != null) clr = VF.alt - Math.max(0, e) * 3.28084; } catch (e) { _swallow(e); }
  const hdg = Math.round(typeof toMag === 'function' ? toMag(VF.hdg) : VF.hdg) % 360;
  let h = `<b>${VF.paused ? '멈춤' : VF.kt + 'kt'}</b> · ${Math.round(VF.alt).toLocaleString()}ft · ${String(hdg || 360).padStart(3, '0')}°`;
  const w = S.wps || [];
  if (VF.route && w[VF.route.i]) {
    const t = w[VF.route.i];
    h += ` · → ${escHtml(t.ident || 'WPT')} ${distance(VF.lat, VF.lon, t.lat, t.lon).toFixed(1)}NM`;
  }
  if (clr != null) h += ` · <span class="${clr < 500 ? 'vf-warn' : ''}">지형 여유 ${Math.round(clr).toLocaleString()}ft</span>`;
  if (g.innerHTML !== h) g.innerHTML = h;
}

(function vfUi() {
  const host = document.getElementById('map3d');
  if (!host) return;
  if (!document.getElementById('v3-fly')) {
    const fly = document.createElement('div');
    fly.id = 'v3-fly'; fly.className = 'v3-padbox';
    fly.setAttribute('role', 'group');
    fly.setAttribute('aria-label', '가상 비행(GOD 모드) 조종');
    const B = (d, t, lbl, cls, id) => `<button type="button" data-vf="${d}"${id ? ` id="${id}"` : ''} class="${cls || ''}" aria-label="${lbl}" title="${lbl}">${t}</button>`;
    fly.innerHTML =
      `<div class="v3-pad-dir">` +
        `<i></i>${B('up', '▲', '상승 100ft')}<i></i>` +
        `${B('left', '◀', '왼쪽으로 5°')}${B('go', '✈', '가상 비행 시작', 'v3-pad-c', 'v3-fly-go')}${B('right', '▶', '오른쪽으로 5°')}` +
        `<i></i>${B('down', '▼', '하강 100ft')}<i></i>` +
      `</div>` +
      `<div class="v3-pad-zoom v3-fly-spd">${B('faster', '속도＋', '빠르게')}${B('slower', '속도−', '느리게')}</div>` +
      `<div class="v3-pad-zoom v3-fly-row">${B('route', '경로', '비행계획 따라 날기', '', 'v3-fly-rt')}</div>` +
      `<div class="v3-pad-read"></div>`;
    host.appendChild(fly);
    if (typeof v3Hold === 'function') v3Hold(fly, 'vf', vfCtl, ['go', 'route']);
  }
  if (!document.getElementById('v3-god')) {
    const god = document.createElement('div');
    god.id = 'v3-god'; god.setAttribute('role', 'status');
    god.innerHTML = `<span class="vf-t">가상 비행 · GOD 모드 — 실제 위치 아님</span>` +
      `<span id="v3-god-txt"></span><button type="button" data-act="vfEnd" aria-label="가상 비행 끝내기 — 실제 위치로">✕ 끝</button>`;
    host.appendChild(god);
  }
  const st = document.createElement('style');
  st.textContent = `
#v3-fly .v3-fly-spd button { font-size:13px; }
#v3-fly .v3-fly-row { grid-template-columns:128px; }
#v3-fly .v3-fly-row button { font-size:13px; }
#v3-fly #v3-fly-rt.on { color:#ff9df6; border-color:#ff3df0; }
#v3-fly.compact .v3-fly-row { grid-template-columns:38px; }
#v3-fly.compact .v3-fly-spd button, #v3-fly.compact .v3-fly-row button { font-size:11px; line-height:1.1; padding:0 2px; }
#v3-god { position:absolute; left:50%; top:110px; z-index:5; display:none; align-items:center; flex-wrap:wrap; gap:2px 8px; max-width:calc(100% - 16px);
  padding:4px 4px 4px 10px; border-radius:10px; background:rgba(48,0,52,.86); border:1px solid #ff3df0; box-shadow:0 2px 8px rgba(0,0,0,.45);
  font:600 11px/1.35 -apple-system, Segoe UI, Roboto, sans-serif; color:#f3d9f5; }
#v3-god.active { display:flex; }
#v3-god .vf-t { color:#ff9df6; font-weight:800; }
#v3-god b { color:#fff; }
#v3-god .vf-warn { color:#ff6b6b; font-weight:800; }
#v3-god button { margin-left:auto; min-height:30px; padding:0 10px; border-radius:8px; border:1px solid #ff3df0; background:rgba(255,61,240,.18);
  color:#fff; font-size:12px; font-weight:800; cursor:pointer; }`;
  document.head.appendChild(st);
  vfUiSync();
})();
appRegister({ vfEnd, vfCtl });
