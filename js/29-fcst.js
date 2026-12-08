// ══════════════════════════════════════════════════════════════════
//  29-fcst — 출발 시각 기준 경로 예보
// ══════════════════════════════════════════════════════════════════
// 출발 시각을 고르면 경로 위 점마다 '그 점을 지날 시각'의 예보를 보인다 — 바람(약 2,500ft · 925hPa)으로
// 구간 시간을 다시 셈하고, 지상 바람 · 돌풍 · 낮은 구름 · 시정 · 강수 · 뇌우를 구간마다.
// 자료: Open-Meteo(CC BY 4.0). 무료 API 는 비상업용 — 상용 출시 전에 유료 플랜이나 자체 설치로(docs/legal-review.md).
// 참고용이다 — VFR 판단은 공식 예보(TAF · GAMET · 공역 기상)로.
const FC_MAX_PTS = 12, FC_SPLIT_NM = 30, FC_HOURS = 48;
const FC = { dep: 0, res: null, err: '', busy: false };
const FC_WX = { 0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '착빙 안개', 51: '약한 이슬비', 53: '이슬비', 55: '강한 이슬비',
  56: '어는 이슬비', 57: '어는 이슬비', 61: '약한 비', 63: '비', 65: '강한 비', 66: '어는 비', 67: '어는 비', 71: '약한 눈', 73: '눈', 75: '강한 눈',
  77: '싸락눈', 80: '소나기', 81: '소나기', 82: '강한 소나기', 85: '눈 소나기', 86: '눈 소나기', 95: '뇌우', 96: '뇌우 · 우박', 99: '뇌우 · 우박' };

// 경로 위 점 — 지점마다, 긴 다리는 FC_SPLIT_NM 마다 한 점 더. 출발에서의 거리(nm)와 다리(leg)
function fcstPoints(wps) {
  const out = [];
  if (!wps || !wps.length) return out;
  let at = 0;
  out.push({ lat: wps[0].lat, lon: wps[0].lon, nm: 0, name: wps[0].ident, leg: 0 });
  for (let i = 1; i < wps.length; i++) {
    const a = wps[i - 1], b = wps[i], d = distance(a.lat, a.lon, b.lat, b.lon), crs = bearing(a.lat, a.lon, b.lat, b.lon);
    const ps = legSplit([a.lat, a.lon], [b.lat, b.lon], FC_SPLIT_NM), k = ps.length - 1;
    for (let j = 1; j <= k; j++) {
      const p = ps[j];
      out.push({ lat: p[0], lon: p[1], nm: at + d * j / k, name: j === k ? b.ident : `${a.ident}→${b.ident} ${Math.round(d * j / k)}NM`, leg: i, crs });
    }
    at += d;
  }
  // 너무 많으면 고르게 덜어 낸다(지점은 남긴다)
  if (out.length > FC_MAX_PTS) {
    const keep = new Set([0, out.length - 1]);
    out.forEach((p, i) => { if (!/→/.test(p.name)) keep.add(i); });
    const step = out.length / FC_MAX_PTS;
    for (let x = 0; keep.size < FC_MAX_PTS && x < out.length; x += step) keep.add(Math.round(x));
    return out.filter((p, i) => keep.has(i));
  }
  return out;
}
function fcstUrl(pts) {
  return 'https://api.open-meteo.com/v1/forecast?' + omLatLon(pts) +
    '&hourly=wind_speed_925hPa,wind_direction_925hPa,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover_low,visibility,precipitation,precipitation_probability,weather_code' +
    '&wind_speed_unit=kn&timeformat=unixtime&timezone=GMT&forecast_days=3';
}
// 한 점의 시각 t(ms)에 가장 가까운 시간 칸
function fcstPick(h, t) {
  if (!h || !Array.isArray(h.time) || !h.time.length) return null;
  const s = t / 1000;
  let k = 0;
  for (let i = 1; i < h.time.length; i++) if (Math.abs(h.time[i] - s) < Math.abs(h.time[k] - s)) k = i;
  if (Math.abs(h.time[k] - s) > 3 * 3600) return null;          // 예보 범위 밖
  const g = key => (Array.isArray(h[key]) ? h[key][k] : null);
  return { t: h.time[k] * 1000, wDir: g('wind_direction_925hPa'), wKt: g('wind_speed_925hPa'), sDir: g('wind_direction_10m'), sKt: g('wind_speed_10m'),
    gust: g('wind_gusts_10m'), low: g('cloud_cover_low'), vis: g('visibility'), pr: g('precipitation'), pp: g('precipitation_probability'), code: g('weather_code') };
}
// 점마다 — 지날 시각(바람 반영) · 예보 · 경고 수준
function fcstCompute(pts, data, depMs, tas) {
  const arr = Array.isArray(data) ? data : [data];
  let t = depMs;
  const rows = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) {
      const prev = rows[i - 1], d = p.nm - pts[i - 1].nm;
      const w = prev.fc && prev.fc.wKt != null ? { dir: prev.fc.wDir, kt: prev.fc.wKt } : null;
      const tri = windTriangle(p.crs != null ? p.crs : 0, tas, w);
      const gs = tri ? tri.gs : tas;
      t += d / Math.max(20, gs) * 3600000;
      rows[i - 1].gsNext = Math.round(gs);
    }
    const fc = fcstPick(arr[i] && arr[i].hourly, t);
    rows.push({ p, eta: t, fc, lv: fcstLevel(fc) });
  }
  const worst = rows.reduce((a, r) => (r.lv.n > a.lv.n ? r : a), rows[0]);
  return { rows, eteMin: Math.round((t - depMs) / 60000), worst, dep: depMs };
}
// 구간 경고 — 'bad'(뇌우 · 시정 1.5km 미만 · 낮은 구름 90%↑) · 'warn'(시정 5km 미만 · 낮은 구름 60%↑ · 돌풍 25kt↑ · 강수 확률 60%↑)
function fcstLevel(fc) {
  if (!fc) return { n: 0, why: ['예보 없음'] };
  const bad = [], warn = [];
  if (fc.code >= 95) bad.push(FC_WX[fc.code] || '뇌우');
  if (fc.vis != null && fc.vis < 1500) bad.push(`시정 ${(fc.vis / 1000).toFixed(1)}km`);
  else if (fc.vis != null && fc.vis < 5000) warn.push(`시정 ${(fc.vis / 1000).toFixed(1)}km`);
  if (fc.low != null && fc.low >= 90) bad.push(`낮은 구름 ${fc.low}%`);
  else if (fc.low != null && fc.low >= 60) warn.push(`낮은 구름 ${fc.low}%`);
  if (fc.gust != null && fc.gust >= 25) warn.push(`돌풍 ${Math.round(fc.gust)}kt`);
  if (fc.pp != null && fc.pp >= 60) warn.push(`강수 확률 ${fc.pp}%`);
  if ([45, 48, 56, 57, 66, 67].includes(fc.code)) warn.push(FC_WX[fc.code]);
  return bad.length ? { n: 2, why: bad.concat(warn) } : warn.length ? { n: 1, why: warn } : { n: 0, why: [] };
}

async function routeFcstFetch(depMs) {
  if (!S.wps || S.wps.length < 2) { FC.err = '비행계획(출발 · 도착)이 필요합니다'; return null; }
  const pts = fcstPoints(S.wps);
  FC.busy = true; FC.err = '';
  try {
    // 출발 시각만 바꿔 다시 셈할 때는 받아 둔 예보를 쓴다(omGet — 10분)
    FC.res = fcstCompute(pts, await omGet(fcstUrl(pts), { ms: 9000 }), depMs, fpPlanKt());
    FC.dep = depMs;
    return FC.res;
  } catch (e) {
    FC.err = navigator.onLine === false ? '오프라인' : `받지 못함 (${e.name === 'AbortError' ? '시간 초과' : e.message})`;
    return null;
  } finally { FC.busy = false; }
}

const _fcDay = ms => { const d = new Date(ms), n = new Date(); return d.toDateString() === n.toDateString() ? '오늘' : d.toDateString() === new Date(n.getTime() + 864e5).toDateString() ? '내일' : `${d.getMonth() + 1}/${d.getDate()}`; };
function _fcDepOptions(sel) {
  const now = Date.now(), base = Math.ceil(now / 1800000) * 1800000, opts = [];
  for (let m = 0; m <= FC_HOURS * 60; m += m < 360 ? 30 : 60) opts.push(base + m * 60000);
  return `<option value="${now}">지금</option>` + opts.map(t => `<option value="${t}" ${Math.abs(t - sel) < 60000 ? 'selected' : ''}>${_fcDay(t)} ${hhmm(t)}</option>`).join('');
}
function routeFcstHtml(R) {
  if (!R) return `<div class="fc-err">${escHtml(FC.err || '아직 받지 않았습니다')}</div>`;
  const cell = fc => !fc ? '<td colspan="5" class="fc-na">예보 범위 밖</td>' :
    `<td>${fc.wKt != null ? `${String(Math.round(toMag(fc.wDir)) % 360 || 360).padStart(3, '0')}/${Math.round(fc.wKt)}` : '—'}</td>` +
    `<td>${fc.sKt != null ? `${Math.round(fc.sKt)}${fc.gust != null && fc.gust - fc.sKt >= 8 ? `<i>G${Math.round(fc.gust)}</i>` : ''}` : '—'}</td>` +
    `<td>${fc.low != null ? fc.low + '%' : '—'}</td><td>${fc.vis != null ? (fc.vis >= 10000 ? '10+' : (fc.vis / 1000).toFixed(1)) : '—'}</td>` +
    `<td>${escHtml(FC_WX[fc.code] || '')}${fc.pp != null && fc.pp >= 30 ? ` ${fc.pp}%` : ''}</td>`;
  const w = R.worst;
  return `<div class="fc-sum ${['', 'warn', 'bad'][w.lv.n]}">${w.lv.n ? `<b>${w.lv.n === 2 ? '나쁨' : '주의'}</b> — ${escHtml(w.p.name)} (${hhmm(w.eta)}) ${escHtml(w.lv.why.join(' · '))}` : '<b>경로 전체 특이 사항 없음</b>'}` +
    `<span>출발 ${_fcDay(R.dep)} ${hhmm(R.dep)} → 도착 약 ${hhmm(R.dep + R.eteMin * 60000)} · ${Math.floor(R.eteMin / 60)}시간 ${R.eteMin % 60}분(바람 반영 · TAS ${fpPlanKt()}kt)</span></div>` +
    `<div class="fc-tw"><table class="fc-t"><tr><th>지점</th><th>지날 때</th><th>바람 2.5k</th><th>지상</th><th>낮은 구름</th><th>시정 km</th><th>날씨</th></tr>` +
    R.rows.map(r => `<tr class="${['', 'warn', 'bad'][r.lv.n]}"><td>${escHtml(r.p.name)}</td><td>${hhmm(r.eta)}${r.gsNext ? `<i>GS ${r.gsNext}</i>` : ''}</td>${cell(r.fc)}</tr>`).join('') +
    `</table></div><div class="fc-note">바람 방향 °M · kt. 예보 자료 © ${'<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>'} (CC BY 4.0) — 참고용, VFR 판단은 공식 예보(TAF · GAMET)로.</div>`;
}
async function routeFcstOpen(depMs) {
  if (!S.wps || S.wps.length < 2) { uiAlert('비행계획이 없습니다 — 출발 · 도착을 넣으면 그 시각의 경로 예보를 봅니다.'); return null; }
  const dep = Number.isFinite(+depMs) && +depMs > 0 ? +depMs : FC.dep && FC.dep > Date.now() - 3600000 ? FC.dep : Date.now();
  uiSheetOpen('fcst', '경로 예보 — 출발 시각', `<div class="fc-wrap"><label class="fc-dep">출발 <select id="fc-dep">${_fcDepOptions(dep)}</select></label>` +
    `<div id="fc-body" class="fc-body">받는 중…</div></div>`);
  const sel = document.getElementById('fc-dep');
  if (sel) sel.addEventListener('change', () => routeFcstOpen(+sel.value));
  const R = await routeFcstFetch(dep);
  const el = document.getElementById('fc-body');
  if (el) el.innerHTML = routeFcstHtml(R);
  return R;
}
// PLAN 목록 — 경로 위험 칸 아래에 한 줄
appOn('plan:list', area => {
  if (!area || !S.wps || S.wps.length < 2 || area.querySelector('.fc-entry')) return;
  const el = document.createElement('div');
  el.className = 'fc-entry';
  el.innerHTML = `<span class="ui-btn sm" ${act('routeFcstOpen')}>${icon('cloud', 's')} 출발 시각 경로 예보</span>` +
    (FC.res && FC.dep ? `<span class="fc-last ${['', 'warn', 'bad'][FC.res.worst.lv.n]}">${_fcDay(FC.dep)} ${hhmm(FC.dep)} 출발 — ${FC.res.worst.lv.n ? escHtml(FC.res.worst.lv.why[0]) : '특이 사항 없음'}</span>` : '');
  const anchor = area.querySelector('.rh-box') || area.querySelector('#fp-wx');
  if (anchor) anchor.after(el); else area.appendChild(el);
});
appRegister({ routeFcstOpen });
