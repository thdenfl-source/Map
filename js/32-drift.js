// ══════════════════════════════════════════════════════════════════
//  32-drift — 표류 예측: 대상별 풍압류(leeway) + 해류로 시간별 데이텀 · 확률 반경
// ══════════════════════════════════════════════════════════════════
// 마지막 위치(LKP) · 그 시각 · 대상 · 예측 시간을 넣으면, 입자 400개를 10분 간격으로 흘려
//   시간별 데이텀(입자 평균) · 50 % · 90 % 반경을 지도와 창에 보인다. 데이텀은 수색 패턴(32-mission) 기점으로.
// 풍압류 — 미 해안경비대 표류 실험(Allen 2005, CG-D-05-05 · SAROPS 대상표): 대상마다
//   바람 아래쪽 = 기울기 % × 10 m 바람(m/s) + 절편(cm/s) · 바람 옆쪽(오른 · 왼) 같은 꼴, 각 오차(표준편차).
//   입자마다 절편에 오차를 한 번 뽑아 두고, 옆쪽은 오른 · 왼 반반 — 한 시간에 4 % 가 뒤집는다(jibe).
// 바람 · 해류 — Open-Meteo 예보(바람 10 m · 해류: 조류 · 파랑 포함 SMOC)를 LKP 자리 한 점에서 시간별로.
//   받지 못하면(오프라인) 손으로 넣은 값(바람 오는 쪽 · 해류 가는 쪽, °T · kt)을 쓴다.
//   해류 오차는 입자마다 동서 · 남북 0.1 m/s(약 0.2 kt, 1σ)를 더한다.
// 참고용 — 실제 수색 구역은 수색 조정관(SMC) · 공식 표류 예측(해양경찰 · 국립해양조사원)을 따른다.
const DR_N = 400, DR_DT_MIN = 10, DR_JIBE_PER_H = 0.04, DR_CUR_SIG = 0.1, DR_MAX_H = 48;
// [이름, 바람아래 기울기 %, 절편 cm/s, 오차 cm/s, 오른 기울기, 절편, 오차, 왼 기울기, 절편, 오차]
const DRIFT_OBJ = {
  'PIW-1': ['사람 — 상태 모름(평균)', 0.96, 0, 12, 0.54, 0, 9.4, -0.54, 0, 9.4],
  'PIW-2': ['사람 — 구명조끼, 선 자세', 0.48, 0, 8.3, 0.15, 0, 6.7, -0.15, 0, 6.7],
  'PIW-3': ['사람 — 구명조끼, 앉은 자세', 1.6, -3.98, 2.42, 0.13, 0.33, 2.11, -0.13, -0.33, 2.11],
  'PIW-4': ['사람 — 생존복(얼굴 위)', 1.71, 1.12, 3.93, 1.36, -3.3, 1.71, -0.13, -2.65, 1.62],
  'PIW-6': ['사람 — 숨진 이(엎드림)', 1.117, 10.2, 3.04, 0.04, 3.9, 4.05, -0.04, -3.9, 4.05],
  'RAFT-DB': ['구명뗏목 — 깊은 밸러스트(평균)', 3.52, -2.5, 6.1, 0.62, -3, 3.5, -0.45, -0.2, 3.6],
  'RAFT-DB-D': ['구명뗏목 — 깊은 밸러스트 · 해묘(드로그)', 1.91, 0.9, 1.6, 0.78, -3.6, 3.6, -0.47, -0.1, 3.9],
  'RAFT-CAP': ['구명뗏목 — 뒤집힘', 0.88, 0, 2.5, 0.18, 0, 2.4, -0.18, 0, 2.4],
  'RAFT-SB': ['구명뗏목 — 얕은 밸러스트 · 덮개', 2.68, 0, 12, 1.1, 0, 9.4, -1.1, 0, 9.4],
  'RAFT-NB': ['구명뗏목 — 밸러스트 없음', 3.7, 0, 12, 1.98, 0, 9.4, -1.98, 0, 9.4],
  'RAFT-AV': ['항공기 구명뗏목(4~6인, 덮개)', 3.39, 0, 2.4, 1.49, 0, 2.4, -1.49, 0, 2.4],
  'SKIFF': ['소형 보트(선외기)', 3.15, 0, 2.2, 1.29, 0, 2.2, -1.29, 0, 2.2],
  'SKIFF-SW': ['소형 보트 — 침수 · 뒤집힘', 1.65, 0, 3.1, 0.39, 0, 2.9, -0.39, 0, 2.9],
  'KAYAK': ['카약(사람 탐)', 1.16, 11.12, 4.12, 0.41, 0, 4.39, -0.41, 0, 4.39],
  'SURF': ['서프 · 패들보드(사람 탐)', 1.93, 0, 8.3, 0.51, 0, 6.7, -0.51, 0, 6.7],
  'FV': ['어선(평균)', 2.47, 0, 12, 2.76, 0, 9.4, -2.76, 0, 9.4],
  'FV-KR': ['어선 — 우리나라 어선', 1.8, 0, 3.79, 2.01, 0, 3.3, -2.01, 0, 3.3],
  'SAIL': ['요트(평균)', 4.5, 0, 19.4, 4.95, 0, 18.42, -2.82, 0, 24.95],
  'FV-DEB': ['어선 잔해', 1.97, 0, 8.3, 0.36, 0, 6.7, -0.36, 0, 6.7],
  'CONT': ['컨테이너(20ft, 80% 잠김)', 1.25, 3.96, 2.81, 0.19, 1.14, 4.36, -0.19, -1.14, 4.36],
  'NONE': ['바람 영향 없음(해류만 — 표류 부이 등)', 0, 0, 0, 0, 0, 0, 0, 0, 0],
};
const KT = 0.514444;                                  // 1 kt = m/s
let _dr = { lat: null, lon: null, ago: 0, obj: 'PIW-1', h: 6, x: 0.5, src: 'auto', wDir: 0, wKt: 0, cDir: 0, cKt: 0 };
let _drRes = null, _drLayer = null, _drBusy = false, _drWx = null;
try { Object.assign(_dr, appStore.get('driftForm', {}) || {}); } catch (e) { _swallow(e); }
_dr.lat = null; _dr.lon = null; _dr.ago = 0;

// 씨앗이 있는 난수(같은 입력이면 같은 결과) — mulberry32 · 정규 분포(박스-뮬러)
function _drRng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => { let x = 0; while (!x) x = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * u()); };
  return { u, n };
}
// 시간별 자료 [{ t(ms), v }] 에서 t 의 값(선형, 양 끝은 그대로)
function _drAt(series, t) {
  if (!series || !series.length) return null;
  if (t <= series[0].t) return series[0];
  for (let i = 1; i < series.length; i++) {
    if (t <= series[i].t) {
      const a = series[i - 1], b = series[i], f = (t - a.t) / (b.t - a.t);
      return { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f };
    }
  }
  return series[series.length - 1];
}
// 방향 · 세기 → 동(u) · 북(v) 성분(m/s). toward: 가는 쪽 방위(°T)
const _drUV = (towardDeg, ms) => ({ u: ms * Math.sin(towardDeg * D2R), v: ms * Math.cos(towardDeg * D2R) });

// 표류 셈 — o: { lat, lon, t0(ms), hours, obj, x(NM), wind:[{t,u,v}] (바람이 가는 쪽 성분), cur:[{t,u,v}], seed }
//   → { track:[{ t, lat, lon, r50, r90 }], pts:[[lat,lon]] (끝 시각), lee, curAvg }
function driftCalc(o) {
  const P = DRIFT_OBJ[o.obj] || DRIFT_OBJ['PIW-1'];
  const R = _drRng(o.seed || 20261208);
  const n = o.n || DR_N, dt = DR_DT_MIN * 60, steps = Math.max(1, Math.round(o.hours * 60 / DR_DT_MIN));
  const kx = 1852 * 60 * Math.cos(o.lat * D2R), ky = 1852 * 60;       // 도 → m
  const sig0 = (o.x || 0) * 1852 / 2;                                  // 처음 위치 오차(X 를 2σ 로)
  const ps = [];
  for (let i = 0; i < n; i++) {
    ps.push({ x: R.n() * sig0, y: R.n() * sig0, right: R.u() < 0.5,
      dwo: P[2] + R.n() * P[3], cro: P[5] + R.n() * P[6], clo: P[8] + R.n() * P[9],
      cu: R.n() * DR_CUR_SIG, cv: R.n() * DR_CUR_SIG });
  }
  const jibe = 1 - Math.pow(1 - DR_JIBE_PER_H, DR_DT_MIN / 60);
  const track = [];
  let leeSum = 0, curSum = 0;
  const snap = (t) => {
    let mx = 0, my = 0;
    ps.forEach(p => { mx += p.x; my += p.y; });
    mx /= n; my /= n;
    const d = ps.map(p => Math.hypot(p.x - mx, p.y - my)).sort((a, b) => a - b);
    track.push({ t, lat: o.lat + my / ky, lon: o.lon + mx / kx, r50: d[Math.floor(n * 0.5)] / 1852, r90: d[Math.floor(n * 0.9)] / 1852 });
  };
  snap(o.t0);
  for (let s = 1; s <= steps; s++) {
    const t = o.t0 + (s - 0.5) * dt * 1000;
    const w = _drAt(o.wind, t) || { u: 0, v: 0 }, c = _drAt(o.cur, t) || { u: 0, v: 0 };
    const U = Math.hypot(w.u, w.v);
    const du = U > 0 ? w.u / U : 0, dv = U > 0 ? w.v / U : 0;          // 바람이 가는 쪽(바람 아래쪽)
    const ru = dv, rv = -du;                                          // 그 오른쪽
    let leeAvg = 0;
    ps.forEach(p => {
      if (R.u() < jibe) p.right = !p.right;
      const dw = (P[1] * U + p.dwo) / 100;
      const cw = p.right ? (P[4] * U + p.cro) / 100 : (P[7] * U + p.clo) / 100;
      const lu = dw * du + cw * ru, lv = dw * dv + cw * rv;
      p.x += (lu + c.u + p.cu) * dt; p.y += (lv + c.v + p.cv) * dt;
      leeAvg += Math.hypot(lu, lv);
    });
    leeSum += leeAvg / n; curSum += Math.hypot(c.u, c.v);
    if (s % Math.round(60 / DR_DT_MIN) === 0 || s === steps) snap(o.t0 + s * dt * 1000);
  }
  return { track, pts: ps.map(p => [o.lat + p.y / ky, o.lon + p.x / kx]), leeKt: leeSum / steps / KT, curKt: curSum / steps / KT };
}

// ── 바람 · 해류 받기(Open-Meteo, LKP 자리 한 점 · 지난 2일 ~ 앞 3일 시간별) ──────────
const _drUnit = u => /km/i.test(u || '') ? 1 / 3.6 : /kn/i.test(u || '') ? KT : /mp/i.test(u || '') ? 0.44704 : 1;
async function _drJson(url) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const to = ac ? setTimeout(() => ac.abort(), 15000) : null;
  try { const r = await fetch(url, ac ? { signal: ac.signal } : undefined); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { if (to) clearTimeout(to); }
}
async function driftWx(lat, lon) {
  const ll = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&timeformat=unixtime&past_days=2&forecast_days=3`;
  const [w, c] = await Promise.all([
    _drJson(`https://api.open-meteo.com/v1/forecast?${ll}&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`).catch(e => { if (typeof appErr === 'function') appErr('표류 바람', e); return null; }),
    _drJson(`https://marine-api.open-meteo.com/v1/marine?${ll}&hourly=ocean_current_velocity,ocean_current_direction`).catch(e => { if (typeof appErr === 'function') appErr('표류 해류', e); return null; }),
  ]);
  const ser = (j, sk, dk, from) => {
    const H = j && j.hourly;
    if (!H || !H.time || !H[sk]) return null;
    const k = _drUnit(j.hourly_units && j.hourly_units[sk]);
    const out = [];
    H.time.forEach((t, i) => {
      const sp = H[sk][i], dir = H[dk][i];
      if (sp == null || dir == null) return;
      const q = _drUV(from ? dir + 180 : dir, sp * k);
      out.push({ t: t * 1000, u: q.u, v: q.v });
    });
    return out.length ? out : null;
  };
  return { wind: ser(w, 'wind_speed_10m', 'wind_direction_10m', true), cur: ser(c, 'ocean_current_velocity', 'ocean_current_direction', false), at: Date.now() };
}

// ── 창 ───────────────────────────────────────────────────────────
function _drSave() { appStore.set('driftForm', { obj: _dr.obj, h: _dr.h, x: _dr.x, src: _dr.src, wDir: _dr.wDir, wKt: _dr.wKt, cDir: _dr.cDir, cKt: _dr.cKt }); }
function drSet(k, v) {
  if (k === 'obj') { if (DRIFT_OBJ[v]) _dr.obj = v; }
  else if (k === 'src') _dr.src = v === 'manual' ? 'manual' : 'auto';
  else {
    const n = parseFloat(v);
    if (!Number.isFinite(n)) return;
    if (k === 'h') _dr.h = Math.max(1, Math.min(DR_MAX_H, Math.round(n)));
    else if (k === 'ago') _dr.ago = Math.max(0, Math.min(DR_MAX_H * 60, Math.round(n)));
    else if (k === 'x') _dr.x = Math.max(0, Math.min(20, n));
    else if (k === 'wDir' || k === 'cDir') _dr[k] = normA(n);
    else if (k === 'wKt' || k === 'cKt') _dr[k] = Math.max(0, Math.min(80, n));
  }
  _drSave();
  _drRes = null; _drDraw();
  _drRender();
}
function _drFormHtml() {
  const num = (id, label, v, step, unit) => `<label class="ms-row"><span>${label}</span><input class="ms-in" type="number" inputmode="decimal" step="${step}" id="dr-${id}" value="${v}" data-onchange="drSet('${id}',this.value)"><small>${unit}</small></label>`;
  const opts = Object.keys(DRIFT_OBJ).map(k => `<option value="${k}"${k === _dr.obj ? ' selected' : ''}>${escHtml(DRIFT_OBJ[k][0])}</option>`).join('');
  const src = s => `<button class="ui-btn sm${_dr.src === s ? ' primary' : ''}" data-onclick="drSet('src','${s}')">${s === 'auto' ? '예보(Open-Meteo)' : '손으로 넣기'}</button>`;
  let h = `<div class="ms-form">` +
    `<div class="br-li">마지막 위치(LKP) ${Number.isFinite(_dr.lat) ? `${coordFmt(_dr.lat, _dr.lon)}` : '—'} <u data-onclick="drHere()">지금 자리로</u> · <u data-act="drAsk">좌표 넣기</u></div>` +
    num('ago', '본 때', _dr.ago, 10, '분 전') +
    `<label class="ms-row"><span>대상</span><select class="ms-in" id="dr-obj" data-onchange="drSet('obj',this.value)">${opts}</select></label>` +
    num('h', '예측', _dr.h, 1, '시간(LKP 부터)') + num('x', '위치 오차', _dr.x, 0.1, 'NM') +
    `<div class="ui-btns">${src('auto')}${src('manual')}</div>` +
    (_dr.src === 'manual' ? num('wDir', '바람(오는)', fmtA(_dr.wDir), 10, '°T') + num('wKt', '바람 세기', _dr.wKt, 1, 'kt') +
      num('cDir', '해류(가는)', fmtA(_dr.cDir), 10, '°T') + num('cKt', '해류 세기', _dr.cKt, 0.1, 'kt')
      : `<div class="br-li dim">LKP 자리의 시간별 바람(10 m) · 해류(조류 포함)를 받아 씁니다 — 받지 못하면 손으로 넣은 값으로</div>`) +
    `<div class="ui-btns"><button class="ui-btn block primary" data-onclick="drRun()"${_drBusy ? ' disabled' : ''}>${_drBusy ? '받는 중…' : '🌊 표류 셈하기'}</button></div>`;
  if (_drRes) h += _drResHtml(_drRes);
  h += `<div class="br-li dim">풍압류: 미 해안경비대 표류 실험(Allen 2005) 대상표 · 입자 ${DR_N}개. 참고용 — 수색 구역은 수색 조정관(SMC) 지시와 공식 표류 예측을 따르십시오.</div></div>`;
  return h;
}
function _drResHtml(r) {
  const li = (t, cls) => `<div class="br-li${cls ? ' ' + cls : ''}">${t}</div>`;
  const end = r.track[r.track.length - 1], now = r.now;
  const from = p => { const d = distance(_dr.lat, _dr.lon, p.lat, p.lon), b = Math.round(bearing(_dr.lat, _dr.lon, p.lat, p.lon)) % 360; return `LKP 에서 ${String(b).padStart(3, '0')}°T ${d < 10 ? d.toFixed(1) : Math.round(d)} NM`; };
  const at = p => `${_hhmm(new Date(p.t))}`;
  let h = `<div class="sea-hd">결과 <small>${escHtml(r.srcTxt)}</small></div>`;
  if (now) h += li(`<b>지금 데이텀</b> ${coordFmt(now.lat, now.lon)} · ${from(now)} · 반경 50% ${now.r50.toFixed(1)} · 90% ${now.r90.toFixed(1)} NM`, 'warn');
  h += li(`<b>LKP+${r.track.length - 1}시간(${at(end)})</b> ${coordFmt(end.lat, end.lon)} · ${from(end)} · 반경 50% ${end.r50.toFixed(1)} · 90% ${end.r90.toFixed(1)} NM`);
  h += li(`${coordFmtOther(end.lat, end.lon)} · 평균 풍압류 ${r.leeKt.toFixed(2)} kt · 해류 ${r.curKt.toFixed(2)} kt`, 'dim');
  h += `<div class="ui-btns"><button class="ui-btn block primary" data-onclick="drToSar()">🔍 ${now ? '지금' : '끝'} 데이텀으로 수색 패턴</button>` +
    `<button class="ui-btn block" data-onclick="drAddPlan()">✈ PLAN 에 데이텀</button></div>` +
    `<div class="ui-btns"><button class="ui-btn block sm" data-onclick="drCopy()">📋 결과 복사</button><button class="ui-btn block sm" data-onclick="drClear()">지도에서 지우기</button></div>`;
  return h;
}
function _drRender() {
  const sh = document.querySelector('#ui-sheet[data-id="drift"] .sh-body');
  if (sh) sh.innerHTML = _drFormHtml();
}
function drOpen(lat, lon) {
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  if (lat != null && Number.isFinite(+lat) && Number.isFinite(+lon)) { _dr.lat = +lat; _dr.lon = +lon; _drRes = null; _drDraw(); }
  else if (!Number.isFinite(_dr.lat)) drHere(true);
  uiSheetOpen('drift', '🌊 표류 예측', _drFormHtml());
}
// LKP 를 좌표로 — 무전으로 받은 자리(고른 좌표 체계로 채워 두고, 어느 꼴이든 읽는다)
async function drAsk() {
  const c = await coordAsk('마지막 위치(LKP) 좌표', _dr.lat, _dr.lon);
  if (!c) return;
  _dr.lat = c.lat; _dr.lon = c.lon; _drRes = null; _drDraw();
  if (uiSheetIsOpen('drift')) _drRender(); else drOpen(c.lat, c.lon);
}
function drHere(quiet) {
  let p = Number.isFinite(S.lat) ? { lat: S.lat, lon: S.lon } : null;
  if (!p) { const c = leafMap.getCenter(); p = { lat: c.lat, lon: c.lng }; }
  _dr.lat = p.lat; _dr.lon = p.lon; _drRes = null; _drDraw();
  if (!quiet) _drRender();
}
// 셈 — 바람 · 해류를 받아(30분 안에 같은 자리에서 받은 것은 다시 쓴다) 흘린다
async function drRun() {
  if (!Number.isFinite(_dr.lat) || _drBusy) return;
  const t0 = Date.now() - _dr.ago * 60000, hours = Math.max(_dr.h, _dr.ago / 60);
  let wind = null, cur = null, srcTxt = '';
  if (_dr.src === 'auto') {
    _drBusy = true; _drRender();
    try {
      const fresh = _drWx && _drWx.at > Date.now() - 30 * 60000 && distance(_drWx.lat, _drWx.lon, _dr.lat, _dr.lon) < 5;
      if (!fresh) _drWx = Object.assign(await driftWx(_dr.lat, _dr.lon), { lat: _dr.lat, lon: _dr.lon });
      wind = _drWx.wind; cur = _drWx.cur;
    } catch (e) { _swallow(e); }
    _drBusy = false;
    srcTxt = `바람 ${wind ? 'Open-Meteo 예보' : '손 입력(예보 못 받음)'} · 해류 ${cur ? 'Open-Meteo Marine' : '손 입력(예보 못 받음)'}`;
  } else srcTxt = '바람 · 해류 손 입력';
  if (!wind) wind = [{ t: t0, ..._drUV(_dr.wDir + 180, _dr.wKt * KT) }];
  if (!cur) cur = [{ t: t0, ..._drUV(_dr.cDir, _dr.cKt * KT) }];
  const r = driftCalc({ lat: _dr.lat, lon: _dr.lon, t0, hours, obj: _dr.obj, x: _dr.x, wind, cur });
  r.srcTxt = srcTxt;
  if (_dr.ago > 0) {
    const k = Math.min(r.track.length - 1, Math.round(_dr.ago / 60));
    r.now = _dr.ago % 60 === 0 ? r.track[k] : driftCalc({ lat: _dr.lat, lon: _dr.lon, t0, hours: _dr.ago / 60, obj: _dr.obj, x: _dr.x, wind, cur }).track.slice(-1)[0];
  }
  _drRes = r;
  _drDraw();
  _drRender();
  return r;
}
function _drDatum() { const r = _drRes; return r ? (r.now || r.track[r.track.length - 1]) : null; }
function drToSar() { const d = _drDatum(); if (!d) return; uiSheetClose(); sarOpen(d.lat, d.lon); }
function drAddPlan() {
  const d = _drDatum(); if (!d) return;
  pushWP({ ident: 'DRIFT', lat: +d.lat.toFixed(6), lon: +d.lon.toFixed(6) });
  uiToast('🌊 표류 데이텀을 PLAN 끝에 붙였습니다', 'ok');
}
function driftText(r) {
  r = r || _drRes;
  if (!r) return '';
  const L = [`표류 예측 — ${DRIFT_OBJ[_dr.obj][0]}`, `LKP ${coordFmt(_dr.lat, _dr.lon)} (${_hhmm(new Date(r.track[0].t))}${_dr.ago ? `, ${_dr.ago}분 전` : ''})`];
  r.track.forEach((p, i) => { if (i) L.push(`+${i}h ${_hhmm(new Date(p.t))} ${coordFmt(p.lat, p.lon)} R90 ${p.r90.toFixed(1)}NM`); });
  if (r.now) L.push(`지금 데이텀 ${coordFmtCopy(r.now.lat, r.now.lon)}`);
  L.push(r.srcTxt + ' · 참고용');
  return L.join('\n');
}
function drCopy() { const t = driftText(); if (t) shareText(t, '표류 예측'); }
function drClear() { _drRes = null; _drDraw(); _drRender(); }

// ── 지도 — 데이텀 길(시간마다 점) · 끝 시각 입자 · 50 % · 90 % 원 ──────────
function _drDraw() {
  if (_drLayer) { try { leafMap.removeLayer(_drLayer); } catch (e) { _swallow(e); } _drLayer = null; }
  const r = _drRes;
  if (!r) return;
  const end = r.track[r.track.length - 1];
  const g = L.layerGroup();
  r.pts.forEach(p => L.circleMarker(p, { radius: 1.5, stroke: false, fillColor: '#4dd0e1', fillOpacity: 0.55, interactive: false }).addTo(g));
  L.circle([end.lat, end.lon], { radius: end.r90 * 1852, color: '#ff7043', weight: 1.5, dashArray: '6 5', fill: false, interactive: false }).addTo(g);
  L.circle([end.lat, end.lon], { radius: end.r50 * 1852, color: '#ff7043', weight: 2, fillColor: '#ff7043', fillOpacity: 0.08, interactive: false }).addTo(g);
  L.polyline(r.track.map(p => [p.lat, p.lon]), { color: '#ff7043', weight: 2.5, opacity: 0.95, interactive: false }).addTo(g);
  r.track.forEach((p, i) => L.circleMarker([p.lat, p.lon], { radius: i ? 3 : 6, color: '#000', weight: 1.5, fillColor: i ? '#ff7043' : '#ffea00', fillOpacity: 1 })
    .bindTooltip(i ? `+${i}h ${_hhmm(new Date(p.t))}` : 'LKP', { direction: 'right', offset: [6, 0] }).addTo(g));
  if (r.now) L.circleMarker([r.now.lat, r.now.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#ff1744', fillOpacity: 1 }).bindTooltip('지금 데이텀', { permanent: true, direction: 'right', offset: [8, 0] }).addTo(g);
  _drLayer = g.addTo(leafMap);
}

// ── 잇기 — 길게 누르기 단추 · 수색 패턴 창 ────────────────────────────
appOn('lp:btns', () => [{ cls: 'map-lp-drift', label: '🌊 여기서 표류 예측', style: 'background:#e0f7fa;color:#00838f;border:1px solid #00838f55;', fn: drOpen }]);
appRegister({ drOpen, drSet, drHere, drAsk, drRun, drToSar, drAddPlan, drCopy, drClear });
