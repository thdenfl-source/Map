// ══════════════════════════════════════════════════════════════════
//  13-wind — GPS 로 바람 추정(선회하며)
// ══════════════════════════════════════════════════════════════════
// GPS 는 지상 속도 벡터(진로·지상속도)만 안다. 대기속도(TAS)가 거의 일정한 채 선회하면
// 지상 속도 벡터의 끝은 '바람 벡터를 중심, TAS 를 반지름' 으로 하는 원 위를 돈다:
//     지상 = 대기(크기 TAS, 방향 기수) + 바람
// 그래서 최근 2분의 지상 속도 벡터에 원을 맞추면(최소제곱, Kåsa) 중심 = 바람(불어 가는 쪽),
// 반지름 = TAS 가 나온다. 진로가 150° 넘게 돌았고 원에 잘 맞을 때만 믿는다.
// 결과는 상태 칩(🌬 270°/15kt)으로 보이고, 누르면 PLAN 의 계획 바람으로 들어간다.

const WIND_WIN_MS = 120000, WIND_MIN_SPAN = 150, WIND_MAX_RMS = 3.5, WIND_MIN_N = 12, WIND_TTL_MS = 20 * 60000;
const _windSamples = [];
let windEst = null, _windToastAt = 0, _windLastFix = 0;

// 표본 [{t, gs(kt), trk(°T)}] → { dir(°T, 부는 쪽), kt, tas, rms, span, n } | null
function windFit(samples) {
  const P = samples.filter(s => s.gs > 15).map(s => ({ x: s.gs * Math.sin(s.trk * D2R), y: s.gs * Math.cos(s.trk * D2R), trk: s.trk }));
  if (P.length < WIND_MIN_N) return null;
  // 진로가 얼마나 돌았나 — 정렬한 진로 사이 가장 큰 빈틈을 뺀 나머지
  const tr = P.map(p => ((p.trk % 360) + 360) % 360).sort((a, b) => a - b);
  let gap = 360 - tr[tr.length - 1] + tr[0];
  for (let k = 1; k < tr.length; k++) gap = Math.max(gap, tr[k] - tr[k - 1]);
  const span = 360 - gap;
  if (span < WIND_MIN_SPAN) return { span, weak: true };
  // x² + y² + D x + E y + F = 0 의 최소제곱(3×3 정규방정식)
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, n = P.length, sxz = 0, syz = 0, sz = 0;
  P.forEach(p => { const z = -(p.x * p.x + p.y * p.y); sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; sx += p.x; sy += p.y; sxz += p.x * z; syz += p.y * z; sz += z; });
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], v = [sxz, syz, sz];
  const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(M);
  if (Math.abs(d) < 1e-9) return null;
  const col = k => M.map((r, i) => r.map((c, j) => j === k ? v[i] : c));
  const D = det3(col(0)) / d, E = det3(col(1)) / d, F = det3(col(2)) / d;
  const cx = -D / 2, cy = -E / 2, r2 = cx * cx + cy * cy - F;
  if (!(r2 > 0)) return null;
  const tas = Math.sqrt(r2);
  const rms = Math.sqrt(P.reduce((s, p) => s + Math.pow(Math.hypot(p.x - cx, p.y - cy) - tas, 2), 0) / n);
  const kt = Math.hypot(cx, cy);
  const to = (Math.atan2(cx, cy) / D2R + 360) % 360;
  return { dir: (to + 180) % 360, kt, tas, rms, span, n };
}
function windEstOk(r) { return r && !r.weak && r.rms <= WIND_MAX_RMS && r.tas >= 20 && r.tas <= 200 && r.kt < r.tas * 0.8; }

// GPS 위치가 새로 올 때마다 표본 하나 — 1초마다 본다
function windTick(now) {
  now = now || Date.now();
  if (typeof gpsMode === 'undefined' || !gpsMode || !lastGpsMs || lastGpsMs === _windLastFix || now - lastGpsMs > 5000) return;
  _windLastFix = lastGpsMs;
  windFeed({ t: lastGpsMs, gs: S.spd || 0, trk: S.hdg || 0 }, now);
}
function windFeed(s, now) {
  now = now || s.t;
  _windSamples.push(s);
  while (_windSamples.length && now - _windSamples[0].t > WIND_WIN_MS) _windSamples.shift();
  const r = windFit(_windSamples);
  if (!windEstOk(r)) return null;
  const fresh = !windEst || now - windEst.t > 60000 || Math.abs(normAS(r.dir - windEst.dir)) > 15 || Math.abs(r.kt - windEst.kt) > 4;
  windEst = Object.assign({ t: now }, r);
  if (fresh && now - _windToastAt > 10 * 60000) {
    _windToastAt = now;
    try { uiToast(`🌬 바람 추정 ${windEstText()} (TAS ${Math.round(r.tas)}kt) — 상태줄 칩을 누르면 계획 바람에`, 'info', 7000); } catch (e) { _swallow(e); }
  }
  return windEst;
}
function windEstText(w) {
  w = w || windEst;
  if (!w) return '';
  return `${String(Math.round(toMag(w.dir)) % 360 || 360).padStart(3, '0')}°/${Math.round(w.kt)}kt`;
}
function windEstLive() { return windEst && Date.now() - windEst.t < WIND_TTL_MS ? windEst : null; }
// 칩을 누르면 PLAN 계획 바람으로(진방위로 저장 — fpPlanWind 와 같은 형식)
function windEstApply() {
  const w = windEstLive();
  if (!w) { uiToast('바람 추정값이 없습니다 — GPS 로 날며 한 바퀴 선회하면 잡힙니다'); return; }
  const prev = localStorage.getItem('fplWind');
  try { localStorage.setItem('fplWind', JSON.stringify({ dir: Math.round(w.dir), kt: Math.round(w.kt) })); } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  const undo = () => { try { if (prev == null) localStorage.removeItem('fplWind'); else localStorage.setItem('fplWind', prev); fpRender(); } catch (e) { _swallow(e); } };
  if (typeof uiUndoToast === 'function') uiUndoToast(`계획 바람 ← ${windEstText(w)} (GPS 추정)`, undo); else uiToast(`계획 바람 ← ${windEstText(w)}`);
}
(function windChip() {
  if (typeof mapStatusHtml !== 'function') return;
  const orig = mapStatusHtml;
  mapStatusHtml = function () {
    let h = orig.apply(this, arguments);
    try { const w = windEstLive(); if (w) h += _stChip('', `🌬 ${windEstText(w)}`, `GPS 선회로 추정한 바람(TAS ${Math.round(w.tas)}kt) — 누르면 계획 바람으로`, 'windEstApply'); }
    catch (e) { _swallow(e); }
    return h;
  };
})();
setInterval(() => { try { windTick(); } catch (e) { _swallow(e); } }, 1000);

appRegister({ windEstApply });
