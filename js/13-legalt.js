// ══════════════════════════════════════════════════════════════════
//  13-legalt — 구간 고도 계획 · 충돌 검사 · 공역 회피 경로
// ══════════════════════════════════════════════════════════════════
// · 구간(앞 지점 → 이 지점)마다 계획 고도(wp.legAlt, ft MSL)를 둔다. 비워 두면 앞 구간을
//   이어받고, 맨 처음은 '기본 순항 고도'(fplCruiseFt)를 쓴다.
// · 그 구간을 0.25NM 마다 훑어 지형 · MSA · 받아 둔 장애물 꼭대기 · 금지/제한/위험구역의
//   높이와 견준다 → PLAN 줄에 ✓ / 주의 / 문제 를 붙이고, 수직 단면·브리핑에도 쓴다.
// · 금지·제한·위험구역을 지나는 구간에는 '↷ 우회' — 공역을 1NM 띄워 감싼 볼록 껍질을 따라
//   가장 짧은 길을 찾아 지점을 넣는다(되돌리기 가능). 위로 넘을 수 있으면 그 높이도 알려 준다.

const LEG_STEP_NM = 0.25;
const LEG_TERR_BAD = 300, LEG_TERR_WARN = 500;      // 지형 여유(ft)
const LEG_OBST_BAD = 100, LEG_OBST_WARN = 300;      // 장애물 꼭대기 여유(ft)
const AVOID_GRPS = /^(금지구역|제한구역|위험구역)/;
const AVOID_MARGIN_NM = 1.0;
const _laEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function legCruiseFt() { const v = +(localStorage.getItem('fplCruiseFt') || 0); return v > 0 ? v : null; }
// 구간 i(지점 i-1 → i)의 계획 고도 — 비워 두면 앞 구간, 맨 처음은 기본 순항 고도
function legAltOf(i) {
  for (let k = i; k >= 1; k--) { const v = S.wps[k] && S.wps[k].legAlt; if (Number.isFinite(v) && v > 0) return { ft: v, own: k === i }; }
  const c = legCruiseFt();
  return c ? { ft: c, own: false, cruise: true } : null;
}

// ── 공역 경계 상자(미리 걸러 내기) ───────────────────────────────────
const _aspcBox = new Map();
function _aspcBBox(a) {
  let b = _aspcBox.get(a.id);
  if (b) return b;
  if (a.circle) { const r = a.circle.r / 60, k = Math.cos(a.circle.c[0] * D2R); b = [a.circle.c[0] - r, a.circle.c[1] - r / k, a.circle.c[0] + r, a.circle.c[1] + r / k]; }
  else if (a.poly && a.poly.length) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    a.poly.forEach(p => { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); });
  } else b = [0, 0, -1, -1];
  _aspcBox.set(a.id, b);
  return b;
}
function _legPts(a, b) {
  const d = distance(a.lat, a.lon, b.lat, b.lon), crs = bearing(a.lat, a.lon, b.lat, b.lon);
  const n = Math.max(1, Math.ceil(d / LEG_STEP_NM)), out = [];
  for (let k = 0; k <= n; k++) { const p = destPoint(a.lat, a.lon, crs, d * k / n); out.push({ lat: p[0], lon: p[1], d: d * k / n }); }
  return out;
}

// ── 구간 검사 ────────────────────────────────────────────────────
// 반환 { lv: ok|warn|bad|none|pending, alt, msgs[], terrMax, msaMax, obstTop, aspc[{a, lo, hi, in, avoid}] }
const _legMemo = new Map();
function _legKey(i, alt) {
  const A = S.wps[i - 1], B = S.wps[i];
  return `${A.lat},${A.lon}>${B.lat},${B.lon}@${alt}#${typeof _hzVer !== 'undefined' ? _hzVer : 0}`;
}
// 셈해 둔 결과만(없으면 null) — 그리기를 막지 않는다
function legCheckCached(i) {
  if (!S.wps[i - 1] || !S.wps[i]) return null;
  const m = _legMemo.get(_legKey(i, (legAltOf(i) || {}).ft || null));
  return m && !m.pending ? m : null;
}
function legCheck(i, altFt) {
  const A = S.wps[i - 1], B = S.wps[i];
  if (!A || !B) return null;
  const alt = altFt !== undefined ? altFt : (legAltOf(i) || {}).ft || null;
  const key = _legKey(i, alt);
  const memo = _legMemo.get(key);
  if (memo && !memo.pending) return memo;
  const pts = _legPts(A, B);
  let terrMax = 0, miss = 0, msaMax = 0;
  pts.forEach(p => {
    const e = _tcElev(p.lat, p.lon);
    if (e == null) miss++; else { p.terr = Math.max(0, e) * 3.28084; terrMax = Math.max(terrMax, p.terr); }
    try { const c = msaCell(p.lat, p.lon); if (c.v != null) msaMax = Math.max(msaMax, c.v); } catch (er) { _swallow(er); }
  });
  // 받아 둔 장애물 — 구간 0.3NM 안의 꼭대기
  let obstTop = 0, obstN = 0;
  try {
    const { lines, obs } = hzObstacles();
    const top = (la, lo, h) => { const e = _tcElev(la, lo); return e == null ? null : (Math.max(0, e) + h) * 3.28084; };
    const near = (la, lo) => pts.some(p => Math.abs(p.lat - la) < 0.01 && distance(p.lat, p.lon, la, lo) < 0.3);
    obs.forEach(o => { if (near(o.lat, o.lon)) { const t = top(o.lat, o.lon, o.h); if (t != null) { obstTop = Math.max(obstTop, t); obstN++; } } });
    lines.forEach(l => { if (l.pts.some(q => near(q[0], q[1]))) { const t = Math.max(...l.pts.map(q => top(q[0], q[1], l.h) || 0)); obstTop = Math.max(obstTop, t); obstN++; } });
  } catch (e) { _swallow(e); }
  // 공역 — 금지·제한·위험만 높이와 견준다
  const lb = [Math.min(A.lat, B.lat), Math.min(A.lon, B.lon), Math.max(A.lat, B.lat), Math.max(A.lon, B.lon)];
  const aspc = [];
  AIRSPACE_DB.forEach(a => {
    if (!AVOID_GRPS.test(a.grp)) return;
    const bb = _aspcBBox(a);
    if (bb[0] > lb[2] || bb[2] < lb[0] || bb[1] > lb[3] || bb[3] < lb[1]) return;
    const hit = pts.find(p => _aspcDistNM(a, p.lat, p.lon) <= 0.001);
    if (!hit) return;
    const r = aspcAltRange(a.alt, hit.terr != null ? hit.terr : null);
    const inside = !r || alt == null || (alt >= r.lo - ASPC_VERT_BUF_FT && alt <= r.hi + ASPC_VERT_BUF_FT);
    aspc.push({ a, lo: r ? r.lo : null, hi: r ? r.hi : null, in: inside, known: !!r, atNm: hit.d });
  });
  aspc.sort((x, y) => x.atNm - y.atNm);
  const msgs = [];
  let lv = 'ok';
  const up = l => { const o = { none: 0, ok: 1, warn: 2, bad: 3 }; if (o[l] > o[lv]) lv = l; };
  if (alt == null) {
    lv = 'none';
    if (aspc.length) { up('warn'); msgs.push(`고도 미정 — ${aspc[0].a.name} 지남`); }
  } else {
    if (miss < pts.length) {
      const clr = alt - terrMax;
      if (clr < LEG_TERR_BAD) { up('bad'); msgs.push(`지형 여유 ${uAltC(clr)}`); }
      else if (clr < LEG_TERR_WARN) { up('warn'); msgs.push(`지형 여유 ${uAltC(clr)}`); }
    }
    if (msaMax && alt < msaMax) { up('warn'); msgs.push(`MSA ${unitAlt === 'm' ? uAltC(msaMax) : msaMax.toLocaleString()} 아래`); }
    if (obstN) {
      const oc = alt - obstTop;
      if (oc < LEG_OBST_BAD) { up('bad'); msgs.push(`장애물 꼭대기 ${uAltC(obstTop)}`); }
      else if (oc < LEG_OBST_WARN) { up('warn'); msgs.push(`장애물 여유 ${uAltC(oc)}`); }
    }
    aspc.filter(x => x.in).forEach(x => {
      const p = /^금지/.test(x.a.grp);
      up(p || /^제한/.test(x.a.grp) ? 'bad' : 'warn');
      msgs.push(`${x.a.name} 안${x.known ? ` (${_aspcFmtFt(x.lo)}~${_aspcFmtFt(x.hi)})` : ''}`);
    });
  }
  const pending = miss > 0;
  const r = { i, alt, lv, msgs, terrMax: Math.round(terrMax), msaMax: msaMax || null, obstTop: obstN ? Math.round(obstTop) : null,
              aspc, avoid: aspc.filter(x => x.in), pending };
  _legMemo.set(key, r);
  if (_legMemo.size > 300) _legMemo.delete(_legMemo.keys().next().value);
  return r;
}
function legChecks() {
  const out = [];
  for (let i = 1; i < (S.wps || []).length; i++) out.push(legCheck(i));
  return out;
}
function legSummary(cachedOnly) {
  const L = cachedOnly ? S.wps.slice(1).map((w, k) => legCheckCached(k + 1) || _legMemo.get(_legKey(k + 1, (legAltOf(k + 1) || {}).ft || null)) || null) : legChecks();
  return { bad: L.filter(x => x && x.lv === 'bad').length, warn: L.filter(x => x && x.lv === 'warn').length,
           none: L.filter(x => x && x.lv === 'none').length, pending: L.some(x => x && x.pending), calc: L.filter(x => !x).length, legs: L };
}

// ── 고도 넣기 ────────────────────────────────────────────────────
async function legAltSet(i) {
  const w = S.wps[i]; if (!w) return;
  const cur = legAltOf(i);
  const u = unitAlt === 'm' ? 'm' : 'ft';
  const v = await uiPrompt(`${S.wps[i - 1].ident} → ${w.ident} 구간 계획 고도(${u}, 해면 기준)\n비우면 앞 구간을 이어받습니다`, w.legAlt ? String(Math.round(altFromFt(w.legAlt))) : '', { numeric: true });
  if (v === null) return;
  const n = Math.round(altToFt(+String(v).replace(/[^\d.]/g, '')));     // 저장은 늘 ft
  if (n > 0 && n < 30000) w.legAlt = n; else delete w.legAlt;
  try { _fplPersist(); } catch (e) { _swallow(e); }
  fpRender();
  try { updateTerrainCut(); } catch (e) { _swallow(e); }
}
async function legCruiseSet() {
  const v = await uiPrompt(`기본 순항 고도(${unitAlt === 'm' ? 'm' : 'ft'}, 해면 기준) — 고도를 넣지 않은 구간에 씁니다\n지우려면 비우기`, legCruiseFt() ? String(Math.round(altFromFt(legCruiseFt()))) : '', { numeric: true });
  if (v === null) return;
  const n = Math.round(altToFt(+String(v).replace(/[^\d.]/g, '')));
  try { if (n > 0 && n < 30000) localStorage.setItem('fplCruiseFt', String(n)); else localStorage.removeItem('fplCruiseFt'); } catch (e) { _swallow(e); }
  fpRender();
}

// ── PLAN 목록에 붙이기 ───────────────────────────────────────────
const LEG_LV_TXT = { ok: '✓', warn: '▲ 주의', bad: '✖ 문제', none: '고도?' };   // 색만으로 가르지 않게 — 모양도
// 화면에서는 모양도 같은 규칙으로 — 문제 = 세모, 주의 = 동그라미 !, 괜찮음 = ✓ 동그라미(00-icons.js)
const LEG_LV_IC = { ok: 'ok', warn: 'caution', bad: 'warn' };
function legLvHtml(lv) {
  const ic = LEG_LV_IC[lv];
  const t = String(LEG_LV_TXT[lv] || '').replace(/^[✓▲✖]\s*/, '');
  return ic ? `${icon(ic, 's')}${t ? ' ' + t : ''}` : t;
}
function legRowPendingHtml(i) {
  const la = legAltOf(i);
  return `<span class="fp-alt lv-none calc" data-act="legAltSet" data-arg='[${i}]'>${icon('altitude', 's')} ${la ? uAltC(la.ft) : '고도 넣기'} <b>…</b></span>`;
}
function legRowHtml(i) {
  const c = legCheck(i);
  if (!c) return '';
  const la = legAltOf(i);
  const alt = la ? `${uAltC(la.ft)}${la.own ? '' : la.cruise ? ' (기본)' : ' ↓'}` : '고도 넣기';
  const why = c.msgs.length ? `<span class="fp-alt-why">${_laEsc(c.msgs.slice(0, 2).join(' · '))}${c.msgs.length > 2 ? ` 외 ${c.msgs.length - 2}` : ''}</span>` : '';
  const avoid = c.avoid.length ? `<span class="fp-avoid" data-act="routeAvoid" data-arg='[${i}]'>↷ 우회</span>` : '';
  return `<span class="fp-alt lv-${c.lv}${c.pending ? ' pend' : ''}" data-act="legAltSet" data-arg='[${i}]' title="구간 계획 고도 — 눌러서 바꾸기">${icon('altitude', 's')} ${alt} <b>${legLvHtml(c.lv)}</b></span>${why}${avoid}`;
}
// PLAN 다시 그리기를 가볍게 — 구간 검사는 결과를 기억해 두고(바뀐 구간만 다시 셈),
// 새로 셈할 구간이 많으면(LEG_SYNC_MAX 넘게) 화면이 쉴 때 하나씩 셈해 그 줄만 바꾼다.
const LEG_SYNC_MAX = 3;
let _legRetryT = 0, _legJob = 0;
const _idle = fn => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(() => fn({ timeRemaining: () => 8 }), 16));
function _legSumHtml() {
  const sm = legSummary(true), cr = legCruiseFt();
  const calc = sm.calc ? ` · 셈하는 중 ${sm.calc}` : '';
  return `<div class="fp-altsum lv-${sm.bad ? 'bad' : sm.warn ? 'warn' : sm.none === sm.legs.length ? 'none' : 'ok'}">` +
    `<span>구간 고도 ${sm.bad ? `✖ 문제 ${sm.bad}` : ''}${sm.bad && sm.warn ? ' · ' : ''}${sm.warn ? `▲ 주의 ${sm.warn}` : ''}${!sm.bad && !sm.warn ? (sm.none === sm.legs.length ? '— 고도를 넣으면 지형·공역과 견줍니다' : '✓ 이상 없음') : ''}${calc}${sm.pending ? ' · 지형 자료 받는 중' : ''}</span>` +
    `<span class="fp-altsum-c" data-act="legCruiseSet">기본 ${cr ? uAltC(cr) : '—'} ✎</span></div>`;
}
appOn('plan:list', area => {
  if (!S.wps || S.wps.length < 2) return;
  const root = area || document.getElementById('fp-content-area');
  const todo = [];
  root.querySelectorAll('.fp-wp-row[data-i]').forEach(row => {
    const i = +row.getAttribute('data-i');
    if (i < 1) return;
    if (!legCheckCached(i)) todo.push(i);
  });
  const sync = todo.length <= LEG_SYNC_MAX;
  root.querySelectorAll('.fp-wp-row[data-i]').forEach(row => {
    const i = +row.getAttribute('data-i');
    if (i < 1) return;
    const sub = row.querySelector('.fp-wp-sub');
    const html = (sync || legCheckCached(i)) ? legRowHtml(i) : legRowPendingHtml(i);
    if (sub) sub.insertAdjacentHTML('beforeend', `<span class="fp-alt-line" data-leg="${i}">${html}</span>`);
  });
  const wx = root.querySelector('#fp-wx');
  if (wx) wx.insertAdjacentHTML('beforebegin', _legSumHtml());
  if (!sync) {
    const job = ++_legJob, q = todo.slice();
    const step = dl => {
      if (job !== _legJob) return;                        // 그새 다시 그렸다 — 이 일은 버린다
      while (q.length && (!dl || dl.timeRemaining() > 2)) {
        const i = q.shift();
        legCheck(i);
        const el = root.querySelector(`.fp-alt-line[data-leg="${i}"]`);
        if (el) el.innerHTML = legRowHtml(i);
        if (!dl) break;
      }
      const sum = root.querySelector('.fp-altsum');
      if (sum) sum.outerHTML = _legSumHtml();
      if (q.length) _idle(step);
    };
    _idle(step);
  }
  // 지형 타일이 덜 왔으면 잠시 뒤 다시 그린다(한 번)
  if (legSummary(true).pending && !_legRetryT) _legRetryT = setTimeout(() => { _legRetryT = 0; try { if (typeof fpMode !== 'undefined' && fpMode === 'LIST') fpRender(); } catch (e) { _swallow(e); } }, 1500);
});

// ── 공역 회피 ────────────────────────────────────────────────────
// 평면(NM) 좌표 — 구간 출발점 기준
function _xy(o, lat, lon) { return [(lon - o.lon) * 60 * Math.cos(o.lat * D2R), (lat - o.lat) * 60]; }
function _ll(o, x, y) { return { lat: o.lat + y / 60, lon: o.lon + x / 60 / Math.cos(o.lat * D2R) }; }
function _hull(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  p.forEach(q => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); });
  for (let k = p.length - 1; k >= 0; k--) { const q = p[k]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
function _inConvex(H, q, eps) {   // 볼록 다각형(반시계) 안쪽에 eps 이상 들어가 있는가
  for (let k = 0; k < H.length; k++) {
    const a = H[k], b = H[(k + 1) % H.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
    if ((ex * (q[1] - a[1]) - ey * (q[0] - a[0])) / L < eps) return false;
  }
  return true;
}
function _segClear(H, p, q) {
  for (let k = 1; k < 24; k++) { const t = k / 24; if (_inConvex(H, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], 0.02)) return false; }
  return true;
}
// 공역 a 를 margin 만큼 띄워 감싼 볼록 껍질(평면 좌표)
function avoidHull(a, o, margin) {
  const pts = [];
  const add = (lat, lon) => { const c = _xy(o, lat, lon); for (let k = 0; k < 12; k++) { const t = k / 12 * Math.PI * 2; pts.push([c[0] + margin * Math.cos(t), c[1] + margin * Math.sin(t)]); } };
  if (a.circle) {
    const c = _xy(o, a.circle.c[0], a.circle.c[1]), r = a.circle.r + margin;
    for (let k = 0; k < 24; k++) { const t = k / 24 * Math.PI * 2; pts.push([c[0] + r / Math.cos(Math.PI / 24) * Math.cos(t), c[1] + r / Math.cos(Math.PI / 24) * Math.sin(t)]); }
  } else (a.poly || []).forEach(p => add(p[0], p[1]));
  return _hull(pts);
}
// A → B 가 공역 a 를 비켜 가는 가장 짧은 길 — 볼록 껍질 꼭짓점을 잇는 가시 그래프 + 다익스트라
function avoidPath(A, B, a, margin) {
  const o = { lat: A.lat, lon: A.lon };
  const H = avoidHull(a, o, margin == null ? AVOID_MARGIN_NM : margin);
  const pa = _xy(o, A.lat, A.lon), pb = _xy(o, B.lat, B.lon);
  if (_inConvex(H, pa, 0) || _inConvex(H, pb, 0)) return { err: 'inside' };
  if (_segClear(H, pa, pb)) return { pts: [], extra: 0 };
  const N = [pa, pb].concat(H), n = N.length;
  const dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[0] = 0;
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let k = 0; k < n; k++) if (!done[k] && (u < 0 || dist[k] < dist[u])) u = k;
    if (u < 0 || dist[u] === Infinity) break;
    done[u] = true;
    if (u === 1) break;
    for (let v = 0; v < n; v++) {
      if (done[v] || v === u) continue;
      const w = Math.hypot(N[u][0] - N[v][0], N[u][1] - N[v][1]);
      if (dist[u] + w < dist[v] && _segClear(H, N[u], N[v])) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  if (dist[1] === Infinity) return { err: 'nopath' };
  const path = [];
  for (let v = prev[1]; v > 0; v = prev[v]) path.unshift(N[v]);
  const direct = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  return { pts: path.map(q => _ll(o, q[0], q[1])), extra: dist[1] - direct, total: dist[1] };
}
function routeAvoid(i) {
  const c = legCheck(i);
  if (!c || !c.avoid.length) { uiToast('이 구간에는 비켜 갈 공역이 없습니다'); return; }
  const A = S.wps[i - 1], B = S.wps[i], tgt = c.avoid[0], a = tgt.a;
  let r = avoidPath(A, B, a, AVOID_MARGIN_NM);
  if (r.err === 'inside') r = avoidPath(A, B, a, 0.3);           // 출발·도착이 공역 곁이면 여유를 줄인다
  if (r.err) {
    uiAlert(`${a.name} — ${r.err === 'inside' ? '출발 또는 도착 지점이 공역 안(또는 바로 곁)이라 옆으로 비켜 갈 수 없습니다.' : '비켜 갈 길을 찾지 못했습니다.'}` +
      (tgt.known && Number.isFinite(tgt.hi) ? `\n위로 넘으려면 ${uAltC(tgt.hi + ASPC_VERT_BUF_FT)} 이상으로 비행하십시오.` : ''));
    return;
  }
  if (!r.pts.length) { uiToast('이미 비켜 가고 있습니다'); return; }
  const snap = typeof _reSnapshot === 'function' ? _reSnapshot() : null;
  let n = 0;
  S.wps.forEach(w => { const m = /^AVD(\d+)$/.exec(w.ident || ''); if (m) n = Math.max(n, +m[1]); });
  const alt = (legAltOf(i) || {}).ft;
  const add = r.pts.map((p, k) => Object.assign({ ident: 'AVD' + (n + k + 1), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }, Number.isFinite(alt) && B.legAlt ? { legAlt: B.legAlt } : {}));
  S.wps.splice(i, 0, ...add);
  if (S.awp >= i) S.awp += add.length;
  updateWpMarkers(); updateNav();
  try { _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  let kt = 90; try { kt = fpPlanKt(); } catch (e) { _swallow(e); }
  const up = tgt.known && Number.isFinite(tgt.hi) && tgt.hi < 15000 ? ` · 위로는 ${uAltC(tgt.hi + ASPC_VERT_BUF_FT)}+` : '';
  const msg = `↷ ${a.name} 우회 — 지점 ${add.length}개 · +${uDistC(r.extra)} · +${Math.max(1, Math.round(r.extra / kt * 60))}분${up}`;
  if (snap && typeof uiUndoToast === 'function') uiUndoToast(msg, () => _reRestore(snap)); else uiToast(msg);
  return r;
}

// ── 수직 단면 · 브리핑 ───────────────────────────────────────────
// 경로 단면(13-vsd)에 구간 계획 고도를 계단으로
function legAltProfile(V) {
  if (!V || !V.wps) return [];
  const steps = [];
  let d0 = 0;
  V.wps.forEach((w, k) => {
    const i = S.awp + k;               // V.wps[k] 는 활성 지점부터
    const la = legAltOf(i);
    if (la) steps.push({ d0, d1: w.d, ft: la.ft, lv: (legCheck(i) || {}).lv });
    d0 = w.d;
  });
  return steps;
}
appOn('vsd:drawn', ({ V, g, X, Y, top }) => {
  const steps = legAltProfile(V);
  if (!steps.length) return;
  const Yc = a => Y(Math.min(a, top));
  g.lineWidth = 2;
  steps.forEach(s => {
    g.strokeStyle = s.lv === 'bad' ? '#ff5252' : s.lv === 'warn' ? '#ffab40' : '#e6edf3';
    g.setLineDash(s.lv === 'bad' ? [6, 3] : s.lv === 'warn' ? [2, 3] : []);   // 색만으로 가르지 않게 — 선 모양도
    g.beginPath(); g.moveTo(X(s.d0), Yc(s.ft)); g.lineTo(X(s.d1), Yc(s.ft)); g.stroke();
  });
  g.setLineDash([]);
  g.fillStyle = '#e6edf3'; g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif'; g.textAlign = 'left';
  g.fillText(`계획 ${uAltC(steps[0].ft)}`, X(steps[0].d0) + 14, Yc(steps[0].ft) - 4);
});
// 단면의 위 끝이 계획 고도를 담도록 — 각 지점에 그 구간의 계획 고도(legFt)를 적어 준다(vsdTopFt 가 본다)
appOn('vsd:profile', V => { V.wps.forEach((w, k) => { const la = legAltOf(S.awp + k); if (la) w.legFt = la.ft; }); });
appOn('brief:data', B => {
  const s = legSummary();
  B.legs = { bad: s.bad, warn: s.warn, none: s.none, n: s.legs.length,
    msgs: s.legs.filter(x => x && (x.lv === 'bad' || x.lv === 'warn')).map(x => `${S.wps[x.i - 1].ident}→${S.wps[x.i].ident} ${x.alt ? uAltC(x.alt) : ''}: ${x.msgs.join(', ')}`) };
});
appOn('brief:text', B => B && B.legs
  ? `\n구간 고도: ${B.legs.bad || B.legs.warn ? `문제 ${B.legs.bad} · 주의 ${B.legs.warn}` : B.legs.none === B.legs.n ? '미정' : '이상 없음'}` + B.legs.msgs.map(m => `\n · ${m}`).join('')
  : '');
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'BRIEF') return;
  const B = briefData(); if (!B || !B.legs) return;
  const sec = container.querySelector('#br-route');
  const L = B.legs;
  const cls = L.bad ? 'bad' : L.warn ? 'warn' : L.none === L.n ? 'dim' : '';
  if (sec) sec.insertAdjacentHTML('beforeend', `<div class="br-li ${cls}">구간 고도 — ${L.bad || L.warn ? `✖ 문제 ${L.bad} · ▲ 주의 ${L.warn}` : L.none === L.n ? '아직 넣지 않았습니다(PLAN 의 ⬆)' : '✓ 이상 없음'}</div>` +
    L.msgs.map(m => `<div class="br-li ${cls}" style="padding-left:10px">· ${_laEsc(m)}</div>`).join(''));
});

appRegister({ legAltSet, legCruiseSet, routeAvoid });
