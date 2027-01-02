// ══════════════════════════════════════════════════════════════════
//  32-sea — 해상 기상: 파고 격자 · 해상 특보(풍랑 · 강풍)
// ══════════════════════════════════════════════════════════════════
// 기상 중계(skydata/scripts/wx_relay.py)가 'wx-data' 가지에 올린 marine.json 을 읽는다(인증키가 필요 없다).
//   · wave — Open-Meteo Marine 파고 0.5° 격자, 3시간 간격 24시간 { t0, step, pts:[[lat, lon, [m], [°T 오는 쪽], [s]]] }
//   · warn — 기상청 날씨누리 '특보 상세내역' 표 { issued, list:[{ kind, lv, area, issued, eff, clear }] }
// 지도 — 파고 숫자(지금 시각 칸)를 바다 위에 띄운다(줌 6+). 숫자 색: 1m 아래 · 2m 아래 · 3m 아래 · 그 위.
// 창 — 지금 발효 중인 해상 특보(경보 → 주의보 → 예비), 지금 자리 · 경로의 파고.
// 브리핑 — 경로 파고 최고와 풍랑 · 강풍 특보 수.
// 모델 파고는 참고용이다 — 실제 해상 상태 · 특보 구역은 기상청 발표를 확인한다.
const SEA_FILE = 'marine.json', SEA_TTL = 10 * 60000, SEA_STALE = 3 * 3600000, SEA_MIN_Z = 6;
let seaOn = appStore.flag('seaWaveOn', false);
let _sea = null, _seaAt = 0, _seaErr = '', _seaBusy = null, _seaLayer = null, _seaSig = '';

// 받기 — 10분 안에 받은 것이 있으면 그대로(force 면 다시)
function seaLoad(force) {
  if (_seaBusy) return _seaBusy;
  if (!force && _sea && Date.now() - _seaAt < SEA_TTL) return Promise.resolve(_sea);
  _seaBusy = _wxJson(SEA_FILE).then(j => {
    if (!j || (!j.wave && !j.warn)) throw new Error('빈 자료');
    _sea = j; _seaAt = Date.now(); _seaErr = '';
    return j;
  }).catch(e => { _seaErr = (e && e.message) || '받지 못함'; return _sea; })
    .finally(() => { _seaBusy = null; seaDraw(true); _seaSheetRefresh(); });
  return _seaBusy;
}
// 지금 시각의 칸 번호(0 … ) — 자료가 없으면 -1
function seaIdx(now) {
  const w = _sea && _sea.wave;
  if (!w || !w.t0) return -1;
  const t0 = Date.parse(w.t0), n = (w.pts[0] && w.pts[0][2].length) || 0;
  if (!Number.isFinite(t0) || !n) return -1;
  const k = Math.floor(((now || Date.now()) - t0) / (w.step * 3600000) + 0.5);
  return k < 0 ? 0 : k >= n ? -1 : k;                 // 자료 끝을 지나면 쓰지 않는다
}
// 한 자리의 파고 — 가장 가까운 칸(0.45° 안). { h, dir, per, lat, lon } | null
function seaWaveAt(lat, lon, now) {
  const w = _sea && _sea.wave, k = seaIdx(now);
  if (!w || k < 0) return null;
  let best = null, bd = 0.45 * 0.45;
  for (const p of w.pts) {
    const dy = p[0] - lat, dx = (p[1] - lon) * Math.cos(lat * D2R), d = dy * dy + dx * dx;
    if (d < bd && p[2][k] != null) { bd = d; best = p; }
  }
  return best ? { h: best[2][k], dir: best[3][k], per: best[4][k], lat: best[0], lon: best[1] } : null;
}
const seaCls = h => h >= 3 ? 'h3' : h >= 2 ? 'h2' : h >= 1 ? 'h1' : 'h0';
const _seaAge = () => { const g = _sea && Date.parse(_sea.generated); return Number.isFinite(g) ? Date.now() - g : null; };
// 수집 상태(13-ops) — 기상 중계와 함께 3시간마다
appOn('data:collect', () => ({ name: '해상특보 · 파고 중계', gen: _sea ? Date.parse(_sea.generated || '') : null, maxH: 2 }));   // wx-data 10분마다
const _seaAgo = ms => ms < 3600000 ? `${Math.max(1, Math.round(ms / 60000))}분` : `${Math.round(ms / 3600000)}시간`;
// 특보 — 풍랑 · 강풍만(해상 비행에 바로 닿는 것), 경보 → 주의보 → 예비
function seaWarns(all) {
  const L = (_sea && _sea.warn && _sea.warn.list) || [];
  const rank = x => /경보/.test(x.lv) ? 0 : /주의보/.test(x.lv) ? 1 : 2;
  return L.filter(x => all || /풍랑|강풍|태풍/.test(x.kind)).slice().sort((a, b) => rank(a) - rank(b));
}

// ── 지도 ─────────────────────────────────────────────────────────
function seaDraw(force) {
  const z = leafMap.getZoom(), k = seaIdx();
  const sig = seaOn && z >= SEA_MIN_Z && k >= 0 ? `${_seaAt}|${k}` : '';
  if (!force && sig === _seaSig) return;
  _seaSig = sig;
  if (_seaLayer) { try { leafMap.removeLayer(_seaLayer); } catch (e) { _swallow(e); } _seaLayer = null; }
  if (!sig) return;
  _seaLayer = L.layerGroup();
  _sea.wave.pts.forEach(p => {
    const h = p[2][k]; if (h == null) return;
    const d = p[3][k], arr = d == null ? '' : `<i style="transform:rotate(${(d + 180) % 360}deg)">↑</i>`;   // 물결이 가는 쪽
    _seaLayer.addLayer(L.marker([p[0], p[1]], { interactive: false, keyboard: false, pane: _wxPane() || 'markerPane',
      icon: L.divIcon({ className: '', iconSize: [40, 16], iconAnchor: [20, 8], html: `<div class="sea-h ${seaCls(h)}">${arr}${h.toFixed(1)}</div>` }) }));
  });
  _seaLayer.addTo(leafMap);
}
function seaToggle(on) {
  seaOn = typeof on === 'boolean' ? on : !seaOn;
  appStore.setFlag('seaWaveOn', seaOn);
  if (seaOn) { seaLoad(); if (leafMap.getZoom() < SEA_MIN_Z) uiToast(`🌊 파고는 줌 ${SEA_MIN_Z} 이상에서 보입니다`); }
  seaDraw(true);
  _lyPanelSync();
}
leafMap.on('zoomend', () => { try { seaDraw(); } catch (e) { _swallow(e); } });
appEvery('sea', 60000, () => { if (seaOn) { seaLoad(); seaDraw(); } }, { visual: true });

// ── 창 ───────────────────────────────────────────────────────────
function _seaSheetHtml() {
  const li = (t, cls) => `<div class="br-li${cls ? ' ' + cls : ''}">${t}</div>`;
  if (!_sea) return li(_seaBusy ? '받는 중…' : `해상 기상 자료를 받지 못했습니다${_seaErr ? ` (${escHtml(_seaErr)})` : ''} — 연결을 확인하세요`, 'warn');
  const age = _seaAge(), old = age != null && age > SEA_STALE;
  let h = li(`중계 ${age != null ? _seaAgo(age) + ' 전' : '시각 모름'}${old ? ' — 오래된 자료입니다' : ''}`, old ? 'warn' : 'dim');
  // 지금 자리 · 경로
  const here = Number.isFinite(S.lat) ? seaWaveAt(S.lat, S.lon) : null;
  if (here) h += li(`지금 자리 파고 <b>${here.h.toFixed(1)} m</b>${here.per != null ? ` · 주기 ${here.per}s` : ''}${here.dir != null ? ` · ${fmtA(toMag(here.dir))}°M 에서` : ''}`, here.h >= 3 ? 'bad' : here.h >= 2 ? 'warn' : '');
  const r = seaRouteMax();
  if (r) h += li(`경로 파고 최고 <b>${r.h.toFixed(1)} m</b> — ${escHtml(r.near)} 둘레`, r.h >= 3 ? 'bad' : r.h >= 2 ? 'warn' : '');
  // 특보
  const W = seaWarns(), all = seaWarns(true);
  const w = _sea.warn;
  h += `<div class="sea-hd">해상 특보 — 풍랑 · 강풍 ${W.length}건${w && w.issued ? ` <small>발표 ${escHtml(w.issued)}</small>` : ''}</div>`;
  if (!w) h += li('특보 표를 받지 못했습니다 — 기상청(날씨누리 · 131)에서 확인하세요', 'warn');
  else if (!W.length) h += li('지금 발효 중인 풍랑 · 강풍 특보가 없습니다', 'dim');
  W.forEach(x => {
    const pre = /예비/.test(x.lv);
    h += `<div class="sea-w${/경보/.test(x.lv) ? ' bad' : pre ? ' pre' : ''}"><b>${escHtml(x.kind)} ${escHtml(x.lv)}</b> ${escHtml(x.area)}` +
      `<small>${pre ? `예상 ${escHtml(x.eff)}` : `발효 ${escHtml(x.eff)}${x.clear ? ` · 해제예고 ${escHtml(x.clear)}` : ''}`}</small></div>`;
  });
  const etc = all.length - W.length;
  if (etc > 0) h += li(`그 밖의 특보 ${etc}건 — ${escHtml([...new Set(all.filter(x => !W.includes(x)).map(x => x.kind + x.lv))].join(' · '))}`, 'dim');
  h += `<div class="ui-btns mt6"><button class="ui-btn block sm${seaOn ? ' primary' : ''}" data-onclick="seaToggle()">🌊 지도에 파고 ${seaOn ? '끄기' : '켜기'}</button>` +
    `<button class="ui-btn block sm" data-onclick="seaLoad(true)">↻ 새로</button></div>` +
    li(`파고: ${escHtml((_sea.wave && _sea.wave.src) || 'Open-Meteo Marine')} 모델 · 특보: ${escHtml((w && w.src) || '기상청')} — 참고용, 출항 · 비행 전 기상청 발표 확인`, 'dim');
  return h;
}
function _seaSheetRefresh() {
  const b = document.querySelector('#ui-sheet[data-id="sea"] .sh-body');
  if (b && uiSheetIsOpen('sea')) b.innerHTML = _seaSheetHtml();
}
function seaOpen() {
  uiSheetOpen('sea', '🌊 해상 기상 — 파고 · 특보', _seaSheetHtml());
  seaLoad();
}
// 경로 위 파고 최고(지금 시각 칸) — { h, near } | null
function seaRouteMax() {
  if (!_sea || !S.wps || S.wps.length < 2) return null;
  let best = null;
  routeSamples(2).forEach(p => {
    const w = seaWaveAt(p.lat, p.lon);
    if (w && (!best || w.h > best.h)) best = { h: w.h, leg: p.leg };
  });
  if (!best) return null;
  const a = S.wps[best.leg - 1], b = S.wps[best.leg];
  return { h: best.h, near: `${a.ident} → ${b.ident}` };
}

// ── 패널 · 브리핑 · 상태 칩 ─────────────────────────────────────────
appOn('layers:rows', () => {
  const n = _sea ? seaWarns().filter(x => !/예비/.test(x.lv)).length : null;
  return `<label class="aspc-item"><input type="checkbox" ${seaOn ? 'checked' : ''} data-onchange="seaToggle()"><span style="color:#4dd0e1;">≈</span> 파고 ` +
    `<span class="aspc-sub">Open-Meteo · 줌 ${SEA_MIN_Z}+</span></label>` +
    `<div class="lg-open" data-act="seaOpen">🌊 해상 특보${n != null ? ` — 풍랑 · 강풍 ${n}건` : ''}</div>`;
});
appOn('brief:data', B => {
  seaLoad();                                     // 처음이면 받아 두고, 다시 그릴 때 쓴다
  if (!_sea) return;
  B.sea = { route: seaRouteMax(), warns: seaWarns().filter(x => !/예비/.test(x.lv)), pre: seaWarns().filter(x => /예비/.test(x.lv)), issued: _sea.warn && _sea.warn.issued };
});
appOn('brief:secs', (B, sec, li) => {
  if (!B.sea) return '';
  const r = B.sea.route;
  return sec('sea', `해상 기상 — 특보 ${B.sea.warns.length}건`,
    (r ? li(`경로 파고 최고 ${r.h.toFixed(1)} m (${escHtml(r.near)}) — 지금 시각 모델값`, r.h >= 3 ? 'bad' : r.h >= 2 ? 'warn' : '') : li('경로 위 파고 칸이 없습니다(육상 경로)', 'dim')) +
    B.sea.warns.map(x => li(`${escHtml(x.kind)} ${escHtml(x.lv)} — ${escHtml(x.area)}`, /경보/.test(x.lv) ? 'bad' : 'warn')).join('') +
    (B.sea.pre.length ? li(`예비특보 ${B.sea.pre.length}건 — ${escHtml(B.sea.pre.map(x => x.kind).join(' · '))}`, 'dim') : '') +
    li(`특보 발표 ${escHtml(B.sea.issued || '—')} · 구역이 경로에 닿는지는 특보 구역도로 확인`, 'dim'));
});
appOn('brief:text', B => {
  if (!B.sea) return '';
  const r = B.sea.route;
  return `\n해상: ${r ? `경로 파고 최고 ${r.h.toFixed(1)}m(${r.near})` : '경로 파고 없음'} · 풍랑·강풍 특보 ${B.sea.warns.length}건` +
    B.sea.warns.map(x => `\n · ${x.kind} ${x.lv} — ${x.area}`).join('');
});
// 날고 있을 때 지금 자리 파고가 3m 이상이면(층을 켰을 때만) 칩
appOn('status:chips', () => {
  if (!seaOn || !flyLive() || !Number.isFinite(S.lat)) return '';
  const w = seaWaveAt(S.lat, S.lon);
  return w && w.h >= 3 ? _stChip('warn', `🌊 파고 ${w.h.toFixed(1)}m`, '지금 자리 모델 파고 — 누르면 해상 특보', 'seaOpen') : '';
});

if (seaOn) seaLoad();
appRegister({ seaToggle, seaOpen, seaLoad });
