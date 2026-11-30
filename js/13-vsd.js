// ══════════════════════════════════════════════════════════════════
//  13-vsd — 수직 단면(VSD): 비행계획 경로를 따라 옆에서 본 그림
// ══════════════════════════════════════════════════════════════════
// T-CUT 패널은 기수 방향 20NM 단면만 보여 줬다. 경로가 꺾이면 앞으로 지날 땅이
// 아니다. 패널 제목을 누르면 '경로' 단면으로 바뀐다 — 지금 자리 → 활성 지점 → 이후
// 지점을 펴서(최대 40NM) 지형 · 장애물(꼭대기) · 최저 안전 고도(MSA) · 계획 고도(VNAV)를
// 그리고, 왼쪽 끝에 항공기를 지금 고도에 둔다. 다시 누르면 '전방' 으로 돌아간다.

let vsdMode = 'fwd';
try { vsdMode = localStorage.getItem('tcutMode') === 'route' ? 'route' : 'fwd'; } catch (e) { _swallow(e); }
const VSD_MAX_NM = 40, VSD_N = 80;

// 경로를 펴서 거리(NM) 순서의 점들로 — [{d, lat, lon}], 지점 [{d, ident, alt}]
function vsdPath(maxNm) {
  if (!S.wps || S.wps.length < 2 || S.awp < 0 || S.awp >= S.wps.length) return null;
  const legs = [[S.lat, S.lon, null]];
  for (let i = S.awp; i < S.wps.length; i++) legs.push([S.wps[i].lat, S.wps[i].lon, i]);
  const wps = [];
  let tot = 0;
  for (let k = 1; k < legs.length; k++) {
    const d = distance(legs[k - 1][0], legs[k - 1][1], legs[k][0], legs[k][1]);
    if (tot + d > maxNm) { tot = maxNm; break; }
    tot += d;
    const w = S.wps[legs[k][2]];
    wps.push({ d: tot, ident: w.ident, alt: Number.isFinite(w.vnavAlt) ? w.vnavAlt : null });
  }
  if (tot < 0.5) return null;
  const at = dd => {   // 경로 위 dd(NM) 자리
    let acc = 0;
    for (let k = 1; k < legs.length; k++) {
      const d = distance(legs[k - 1][0], legs[k - 1][1], legs[k][0], legs[k][1]);
      if (acc + d >= dd || k === legs.length - 1) {
        const f = d ? Math.min(1, (dd - acc) / d) : 0;
        return destPoint(legs[k - 1][0], legs[k - 1][1], bearing(legs[k - 1][0], legs[k - 1][1], legs[k][0], legs[k][1]), d * f);
      }
      acc += d;
    }
    return [legs[0][0], legs[0][1]];
  };
  return { tot, wps, at };
}
function vsdProfile(N, maxNm) {
  const P = vsdPath(maxNm || VSD_MAX_NM);
  if (!P) return null;
  const n = N || VSD_N, pts = [];
  let miss = 0, maxFt = 0;
  for (let i = 0; i <= n; i++) {
    const d = P.tot * i / n, p = P.at(d);
    const e = _tcElev(p[0], p[1]);
    if (e == null) miss++;
    const ft = e == null ? 0 : Math.max(0, e) * 3.28084;
    let msa = null; try { if (msaGridOn) { const c = msaCell(p[0], p[1]); msa = c.v; } } catch (er) { _swallow(er); }
    pts.push({ d, lat: p[0], lon: p[1], ft, msa });
    maxFt = Math.max(maxFt, ft);
  }
  // 경로 0.2NM 안 장애물 — 가장 가까운 단면 자리에 꼭대기를 세운다(송전선은 철탑 사이 구간까지 본다)
  const obst = [];
  try {
    const { lines, obs } = hzObstacles();
    const xy = (p, lat, lon) => [(lon - p.lon) * 60 * Math.cos(p.lat * D2R), (lat - p.lat) * 60];
    const put = (best, o) => { if (best) obst.push({ d: best.p.d, topFt: best.p.ft + o.h * 3.28084, k: o.k }); };
    obs.forEach(o => {
      let best = null;
      pts.forEach(p => { const dd = distance(p.lat, p.lon, o.lat, o.lon); if (dd < 0.2 && (!best || dd < best.dd)) best = { dd, p }; });
      put(best, o);
    });
    lines.forEach(l => {
      let best = null;
      pts.forEach(p => {
        for (let k = 0; k + 1 < l.pts.length; k++) {
          const r = _segDist([0, 0], xy(p, l.pts[k][0], l.pts[k][1]), xy(p, l.pts[k + 1][0], l.pts[k + 1][1]));
          if (r.d < 0.2 && (!best || r.d < best.dd)) best = { dd: r.d, p };
        }
      });
      put(best, l);
    });
  } catch (e) { _swallow(e); }
  return { tot: P.tot, wps: P.wps, pts, obst, miss, maxFt };
}
// 단면의 위 끝(ft) — 지형 · 장애물 · 지점 고도 · MSA · 구간 계획 고도(13-legalt)를 모두 담게
function vsdTopFt(V, acFt) {
  const t = Math.max(acFt, V.maxFt, ...V.obst.map(o => o.topFt), ...V.wps.map(w => Math.max(w.alt || 0, w.legFt || 0)), ...V.pts.map(p => p.msa || 0)) + 500;
  return Math.ceil(t / 500) * 500;
}
function drawVsd() {
  const cv = document.getElementById('tcut-canvas');
  if (!cv || cv.clientWidth === 0) return false;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  const V = vsdProfile();
  _vsdTitle(V);
  g.fillStyle = '#06090d'; g.fillRect(0, 0, W, H);
  g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif';
  if (!V) {
    g.fillStyle = '#a9b6c3'; g.textAlign = 'center';
    g.fillText('비행계획(활성 지점)이 있어야 경로 단면을 그립니다 — 제목을 누르면 전방 단면', W / 2, H / 2);
    g.textAlign = 'left';
    return true;
  }
  const acFt = S.alt || 0;
  const top = vsdTopFt(V, acFt);
  const PADL = 34, PADB = 13;
  const X = d => PADL + (W - PADL - 4) * d / V.tot;
  const Y = a => (H - PADB) - (H - PADB - 4) * Math.max(0, a) / top;
  // 고도 눈금
  g.strokeStyle = '#1e2c38'; g.fillStyle = '#8aa3b8'; g.lineWidth = 1; g.textAlign = 'right';
  const step = top > 8000 ? 2000 : top > 4000 ? 1000 : 500;
  for (let a = step; a < top; a += step) { const y = Y(a); g.beginPath(); g.moveTo(PADL, y); g.lineTo(W, y); g.stroke(); g.fillText((a / 1000).toFixed(a % 1000 ? 1 : 0) + 'k', PADL - 3, y + 3); }
  // 지형 — 여유고도별 색
  for (let i = 0; i + 1 < V.pts.length; i++) {
    const a = V.pts[i], b = V.pts[i + 1], eMax = Math.max(a.ft, b.ft);
    g.fillStyle = acFt - eMax < 100 ? '#c62828' : acFt - eMax < 500 ? '#c9a227' : '#4e6b3a';
    g.beginPath(); g.moveTo(X(a.d), H - PADB); g.lineTo(X(a.d), Y(a.ft)); g.lineTo(X(b.d), Y(b.ft)); g.lineTo(X(b.d), H - PADB); g.closePath(); g.fill();
  }
  // MSA 계단(격자를 켰을 때)
  if (V.pts.some(p => p.msa)) {
    g.strokeStyle = '#9fb3c8'; g.setLineDash([4, 3]); g.lineWidth = 1; g.beginPath();
    V.pts.forEach((p, i) => { if (!p.msa) return; const x = X(p.d), y = Y(p.msa); if (i === 0 || !V.pts[i - 1].msa) g.moveTo(x, y); else { g.lineTo(x, Y(V.pts[i - 1].msa)); g.lineTo(x, y); } });
    g.stroke(); g.setLineDash([]);
  }
  // 장애물 — 꼭대기까지 세로줄
  V.obst.forEach(o => {
    const x = X(o.d);
    g.strokeStyle = o.k === 'aerial' ? '#e040fb' : '#ff7043'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, Y(o.topFt - 0)); g.lineTo(x, H - PADB); g.stroke();
    g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(x, Y(o.topFt) - 4); g.lineTo(x - 3, Y(o.topFt) + 2); g.lineTo(x + 3, Y(o.topFt) + 2); g.closePath(); g.fill();
  });
  // 계획 고도(VNAV 고도가 있는 지점을 잇는다) — 마젠타
  const plan = [{ d: 0, alt: acFt }].concat(V.wps.filter(w => w.alt != null));
  if (plan.length > 1) {
    g.strokeStyle = '#ff4dd2'; g.lineWidth = 2; g.beginPath();
    plan.forEach((p, i) => { const x = X(p.d), y = Y(p.alt); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
  }
  // 지금 고도 — 청록 점선 + 항공기
  const ay = Y(acFt);
  g.strokeStyle = '#00e5ff'; g.lineWidth = 1.2; g.setLineDash([6, 4]);
  g.beginPath(); g.moveTo(PADL, ay); g.lineTo(W, ay); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#00e5ff'; g.beginPath(); g.moveTo(PADL + 10, ay); g.lineTo(PADL, ay - 5); g.lineTo(PADL, ay + 5); g.closePath(); g.fill();
  g.textAlign = 'left'; g.fillText(uAlt(acFt), PADL + 12, ay - 4);
  // 지점 눈금 · 이름
  g.textAlign = 'center';
  V.wps.forEach(w => {
    const x = X(w.d);
    g.strokeStyle = '#ffee00'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, H - PADB); g.lineTo(x, H - PADB - 6); g.stroke();
    g.fillStyle = '#ffee00'; g.fillText(String(w.ident).slice(0, 8), Math.min(W - 20, Math.max(PADL + 14, x)), H - 2);
  });
  g.textAlign = 'right'; g.fillStyle = '#e0c097'; g.fillText(`MAX ${uAlt(V.maxFt)} · ${uDist(V.tot)}`, W - 4, 11); g.textAlign = 'left';
  if (V.miss > V.pts.length / 2) { g.fillStyle = '#889'; g.textAlign = 'center'; g.fillText('지형 데이터 로딩 중…', W / 2, H / 2); g.textAlign = 'left'; }
  return true;
}
function _vsdTitle(V) {
  const t = document.getElementById('tcut-title');
  if (!t) return;
  const txt = vsdMode === 'route'
    ? `ROUTE — 경로 단면${V ? ` ${uDist(V.tot)}` : ''}`
    : 'TERRAIN — 전방 20NM';
  if (t.textContent !== txt) t.textContent = txt;
}
(function vsdHook() {
  if (typeof updateTerrainCut !== 'function') return;
  const orig = updateTerrainCut;
  updateTerrainCut = function () {
    if (vsdMode === 'route') { try { if (drawVsd()) return; } catch (e) { _swallow(e); } }
    const r = orig.apply(this, arguments);
    try { _vsdTitle(null); } catch (e) { _swallow(e); }
    return r;
  };
  // 전환은 패널 왼쪽 위 [전방 | 경로] 단추(13-polish.js)
})();
function vsdToggleMode() {
  vsdMode = vsdMode === 'route' ? 'fwd' : 'route';
  try { localStorage.setItem('tcutMode', vsdMode); } catch (e) { _swallow(e); }
  try { updateTerrainCut(); } catch (e) { _swallow(e); }
}
appRegister({ vsdToggleMode });
