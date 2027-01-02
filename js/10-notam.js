// ─────────────────────────────────────────────────────────────
//  10-notam — NOTAM 지도 · 창 · 좌표 읽기 · KML/GPX 공통
//  (10-tools.js 에서 나눴다)
// ─────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════════
//  NOTAM — 단추 하나로 '국내 유효 고시보' 를 지도에 그린다
// ══════════════════════════════════════════════════════════════════
// GitHub Actions 가 2시간마다 항공정보통합관리(aim.koca.go.kr)에서 국내 유효 NOTAM 과
// 그 도형을 받아 notam.json 한 장으로 올려 둔다(skydata/scripts/notam_scrape.py → 'notam-data'
// 가지). 앱은 그것을 raw.githubusercontent.com(CORS 허용)에서 읽는다 — ATIS 와 같은 길.
//
//  · 누르면 받아서 곧바로 그리고, 다시 누르면 걷는다. 지도는 옮기지 않는다(비행 중).
//  · 이미 끝난 고시보는 거른다. 아직 시작 전(24시간 안)인 것은 점선으로 그린다.
//  · 받은 자료는 기기에 남겨 둔다 — 못 받으면(오프라인) 그것으로 그리고 그렇다고 알린다.
//  · 자료가 오래됐으면(수집이 멈춘 것) 알린다.
//  · 종전처럼 사이트에서 내려받은 KML/GPX 파일로 그리는 길은 '파일로 불러오기' 로 남긴다.
// 'notam-data' 가지의 notam.json — 주소는 relayFetch(00-app.js)가 고른다
const NOTAM_CACHE_KEY = 'notamRelayCache';
const NOTAM_STALE_MS = 6 * 3600 * 1000;      // 수집은 2시간 간격 — 6시간 넘으면 멈춘 것
const NOTAM_FETCH_MS = 9000;
const NOTAM_MAX_Q_NM = 100;                  // Q줄 반경만 있는 것은 이보다 넓으면 그리지 않는다
// 켜 둔 동안 저절로 새로 — 발효 중/예정/끝남과 'N시간 뒤 시작'은 지금 시각으로 다시 세고(NOTAM_REDRAW_MS),
// 자료는 NOTAM_REFETCH_MS 마다 다시 받는다(수집은 2시간 간격). 끄면 멈춘다.
const NOTAM_REDRAW_MS = 3 * 60e3;
const NOTAM_REFETCH_MS = 30 * 60e3;

let _notamLayers = [];
let _notamActive = false;
let _notamSrc = '';          // 'relay' | 'file'
let _notamLoadSeq = 0;       // 받는 사이에 끄면 늦게 온 답은 버린다
let _notamState = null;      // 창에 적을 것 — { gen, fromCache, err, shown, upcoming, expired, undrawn, total }
let _notamData = null, _notamMeta = null;     // 지금 그린 자료 — 시각이 흐르면 이것으로 다시 센다
let _notamDrawnAt = 0, _notamFetchedAt = 0, _notamSig = '';
let _notamJob = null;        // appEvery 작업 — 켜면 돌고 끄면 멈춘다

function _notamClear() {
  _notamLayers.forEach(l => { try { leafMap.removeLayer(l); } catch(e){ _swallow(e); } });
  _notamLayers = [];
}
function _notamSetActive(on) {
  _notamActive = !!on;
  const b = document.getElementById('notam-btn');
  if (b) { b.classList.toggle('active', _notamActive); b.classList.remove('loading'); }
  _notamTimer(_notamActive && _notamSrc === 'relay');
}
// 저절로 새로 하기 — 1분마다 깨어 다시 셀 때 · 다시 받을 때인지 본다. 꺼져 있으면 아예 돌지 않는다.
function _notamTimer(on) {
  if (!on) { if (_notamJob) _notamJob.next = Infinity; return; }
  if (!_notamJob) _notamJob = appEvery('notamRefresh', 60e3, _notamTick);
  _notamJob.next = Math.min(_notamJob.next, Date.now() + 60e3);
  if (!isFinite(_notamJob.next)) _notamJob.next = Date.now() + 60e3;
}
function _notamTick(now) {
  now = now || Date.now();
  if (!_notamActive || _notamSrc !== 'relay' || !_notamData) { _notamTimer(false); return; }
  if (document.getElementById('notam-btn')?.classList.contains('loading')) return;
  // 조용히 받는 동안은 단추에 '받는 중'이 없어 — 시작 시각을 먼저 적어 두 번 받지 않게(끝나면 다시 적는다)
  if (now - _notamFetchedAt >= NOTAM_REFETCH_MS && navigator.onLine !== false) { _notamFetchedAt = now; loadNotamRelay({ quiet: true }); return; }
  if (now - _notamDrawnAt >= NOTAM_REDRAW_MS) _notamRefresh(now);
}
// 지금 시각으로 다시 센다 — 상태(발효/예정/끝남)가 바뀐 것이 있으면 다시 그리고, 아니면 팝업 글과 창만 고친다
// (열어 둔 팝업이 3분마다 닫히지 않게).
function _notamRefresh(now) {
  if (!_notamData) return;
  now = now || Date.now();
  if (_notamPhaseSig(_notamData, now) !== _notamSig) { _notamDraw(_notamData, Object.assign({}, _notamMeta, { quiet: true })); return; }
  _notamDrawnAt = now;
  _notamLayers.forEach(l => {
    const n = l._notamObj;
    if (n && l.setPopupContent) { try { l.setPopupContent(_notamPopupHtml(l._notamTitle, n.raw || n.text || '', _notamPhaseHtml(n, now))); } catch (e) { _swallow(e); } }
  });
  if (document.getElementById('notam-panel')?.classList.contains('open')) _notamRenderPanel(false);
}
function _notamPhaseSig(data, now) {
  return (Array.isArray(data && data.notams) ? data.notams : []).map(n => n && typeof n === 'object' ? _notamPhase(n, now)[0] : '-').join('');
}

function toggleNotamLayer() {
  if (_notamActive || document.getElementById('notam-btn')?.classList.contains('loading')) {
    _notamLoadSeq++;
    _notamClear();
    _notamSrc = '';
    _notamData = null;
    _notamSetActive(false);
    closeNotamPanel();
    return;
  }
  loadNotamRelay();
}

function openNotamFile() {
  const inp = document.getElementById('notamFileInput');
  if (inp) inp.click();
}

function _notamCacheGet() {
  try {
    const s = appStore.str(NOTAM_CACHE_KEY);
    if (!s) return null;
    const d = JSON.parse(s);
    return d && Array.isArray(d.notams) ? d : null;
  } catch (e) { _swallow(e); return null; }
}
function _notamCachePut(text) {
  appStore.setStr(NOTAM_CACHE_KEY, text);
}

async function _notamFetch() {
  try {
    const { j: d, text } = await relayJson('notam-data', 'notam.json', { ms: NOTAM_FETCH_MS });
    if (!d || !Array.isArray(d.notams)) throw new Error('자료 형식이 다릅니다');
    return { d, text };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('응답이 없습니다(시간 초과)');
    appErr('NOTAM 중계', e);
    throw e;
  }
}

// 받아서 그린다. 못 받으면 기기에 남은 마지막 자료로, 그것도 없으면 알린다.
// opts.quiet — 켜 둔 동안 저절로 다시 받을 때: 알림을 띄우지 않고 창을 열지 않으며, 못 받아도 끄지 않는다.
async function loadNotamRelay(opts) {
  const quiet = !!(opts && opts.quiet);
  const seq = ++_notamLoadSeq;
  const btn = document.getElementById('notam-btn');
  if (btn && !quiet) btn.classList.add('loading');
  let data = null, err = null, fromCache = false;
  try {
    const { d, text } = await _notamFetch();
    data = d;
    _notamCachePut(text);
  } catch (e) {
    err = e;
    data = _notamCacheGet();
    fromCache = !!data;
  }
  if (seq !== _notamLoadSeq) return;            // 받는 사이에 껐다
  if (quiet && !_notamActive) return;
  _notamFetchedAt = Date.now();
  if (btn) btn.classList.remove('loading');
  if (!data && quiet) { if (_notamData) _notamRefresh(); return; }
  if (!data) {
    _notamState = { err: _notamErrTxt(err), none: true };
    _notamSetActive(false);
    _notamRenderPanel(true);
    uiToast('NOTAM 자료를 받지 못했습니다', 'warn', 3500);
    return;
  }
  _notamSrc = 'relay';
  _notamDraw(data, { fromCache, err: err ? _notamErrTxt(err) : '', quiet });
}

// ── 경로 곁 NOTAM(브리핑) ─────────────────────────────────────────
// 받아 둔 자료(지도에 켠 것, 아니면 기기에 남은 마지막 것)에서 경로 NOTAM_ROUTE_NM 안에 도형이 닿거나
// 출발 · 도착 공항(locs)의 것을 고른다. 지난 것 · 도착 뒤에 시작하는 것 · 체크리스트는 뺀다.
const NOTAM_ROUTE_NM = 5;
let _notamPrefAt = 0;
function _notamShort(n) {
  const raw = String(n.raw || n.text || '');
  const e = raw.match(/(?:^|\n)E\)\s*([\s\S]+?)(?=\r?\n[A-Z]\)|\)?\s*$)/);
  const t = (e ? e[1] : (n.text || raw)).replace(/\s+/g, ' ').trim();
  return t.length > 110 ? t.slice(0, 110) + '…' : t;
}
function notamAlongRoute(pts, untilMs, locs) {
  const data = _notamData || _notamCacheGet();
  if (!data || !Array.isArray(data.notams) || !pts || !pts.length) return null;
  const now = Date.now(), L = (locs || []).map(x => String(x).toUpperCase());
  const ok = p => Array.isArray(p) && p.length && p.every(x => Array.isArray(x) && isFinite(x[0]) && isFinite(x[1]));
  const near = a => pts.some(p => _aspcDistNM(a, p.lat, p.lon, NOTAM_ROUTE_NM) <= NOTAM_ROUTE_NM);
  const list = [];
  data.notams.forEach(n => {
    if (!n || typeof n !== 'object' || /^QKKKK/i.test(n.qcode || '')) return;
    const ph = _notamPhase(n, now);
    if (ph === 'expired') return;
    const fr = n.from ? Date.parse(n.from) : NaN;
    if (isFinite(fr) && untilMs && fr > untilMs) return;
    const polys = (n.polys || []).filter(p => ok(p) && p.length >= 3), circles = (n.circles || []).filter(c => c && !c.exc && ok([c.c]) && c.r > 0);
    let why = n.loc && L.includes(String(n.loc).toUpperCase()) ? 'apt' : '';
    if (!why && (polys.some(p => near({ poly: p })) || circles.some(c => near({ circle: { c: c.c, r: c.r } })) ||
                 (n.areas || []).some(a => _notamAreaShapes(a).some(near)))) why = 'route';
    if (!why && !polys.length && !circles.length && !(n.areas || []).length && ok([n.center]) && n.radiusNm > 0 && n.radiusNm <= NOTAM_MAX_Q_NM &&
        near({ circle: { c: n.center, r: n.radiusNm } })) why = 'route';
    if (why) list.push({ no: n.no || '', loc: n.loc || '', subj: n.qmean || _notamSubject(n.qcode || ''), up: ph === 'upcoming', why, txt: _notamShort(n) });
  });
  // 경로를 가로막는 것(금지 · 제한 · TFR) 먼저
  const rank = x => /금지|제한|TFR|위험/.test(x.subj) ? 0 : x.why === 'route' ? 1 : 2;
  list.sort((a, b) => rank(a) - rank(b));
  return { gen: Date.parse(data.generated || ''), list };
}
// 브리핑을 열 때 — 켜 둔 자료가 없으면 조용히 받아 기기에만 둔다(지도에는 그리지 않는다)
async function notamPrefetch() {
  if (_notamData || Date.now() - _notamPrefAt < 10 * 60e3 || navigator.onLine === false) return false;
  _notamPrefAt = Date.now();
  try { const { text } = await _notamFetch(); _notamCachePut(text); return true; } catch (e) { _swallow(e); return false; }
}
appOn('brief:data', B => {
  try {
    const eta = Date.now() + (B.min || 0) * 60000;
    B.notam = notamAlongRoute(routeSamples(1), eta, fpWxAirports()) || { none: true };
  } catch (e) { _swallow(e); }
});
appOn('brief:secs', (B, sec, li) => {
  const N = B.notam; if (!N) return '';
  if (N.none) return sec('notam', '경로 NOTAM', li('NOTAM 을 받아 두지 않았습니다 — 브리핑을 열면 받습니다(오프라인이면 지도 NOTAM 단추로)', 'dim'));
  const age = isFinite(N.gen) ? _notamDur(Date.now() - N.gen) + ' 전 자료' : '받은 때 모름';
  const MAX = 12, rows = N.list.slice(0, MAX).map(x =>
    li(`<b>${escHtml(x.no)}</b> ${escHtml(x.loc)} · ${escHtml(x.subj)}${x.up ? ' <i>(예정)</i>' : ''} — ${escHtml(x.txt)}`, /금지|제한|TFR|위험/.test(x.subj) ? 'bad' : 'warn')).join('');
  return sec('notam', `경로 NOTAM ${N.list.length}건`,
    (rows || li(`경로 ${NOTAM_ROUTE_NM}NM 안 · 출발 · 도착 공항 NOTAM 없음`, '')) +
    (N.list.length > MAX ? li(`… 그 밖에 ${N.list.length - MAX}건 — 지도 NOTAM 창에서`, 'dim') : '') +
    li(`경로 ${NOTAM_ROUTE_NM}NM 안에 닿는 것 · 출발 · 도착 공항 것 · ${age} — 비행 전 AIM Korea 에서 확인`, 'dim'));
});
appOn('brief:text', B => {
  const N = B.notam; if (!N || N.none) return '';
  return '\n' + (N.list.length ? `NOTAM(경로 곁 ${N.list.length}건): ` + N.list.slice(0, 12).map(x => `${x.no} ${x.loc} ${x.subj} — ${x.txt}`).join(' / ') : 'NOTAM(경로 곁) 없음');
});

// 수집 상태(13-ops) — 수집기는 3시간마다 돈다
appOn('data:collect', () => {
  const d = _notamData || _notamCacheGet();
  return { name: 'NOTAM 중계', gen: d ? Date.parse(d.generated || '') : null, maxH: 6 };   // 2시간마다 모은다 — 세 번 넘게 빠지면 멈춘 것(NOTAM_STALE_MS 와 같다)
});

function _notamErrTxt(e) {
  const m = String((e && e.message) || e || '');
  if (/HTTP 404/.test(m)) return '수집 자료가 아직 없습니다(첫 수집 전)';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return '인터넷에 닿지 않습니다';
  return m || '알 수 없는 오류';
}

// 고시보의 종류에 따라 색 — 공역 제한(R) · 경고(W) · 공역 구성(A) · 나머지(비행장·항법시설 등)
function _notamColor(q) {
  const c = String(q || '').toUpperCase();
  if (/^QR/.test(c)) return '#ff3b30';
  if (/^QW/.test(c)) return '#ff9800';
  if (/^QA/.test(c)) return '#b388ff';
  return '#ffd54f';
}

// 이름만 적힌 공역(RK R108D 등)은 앱의 공역 자료에서 경계를 찾는다
function _notamAreaShapes(ident) {
  const id = String(ident).toUpperCase();
  return AIRSPACE_DB.filter(a => {
    const first = String(a.name || '').toUpperCase().split(/\s+/)[0];
    return first === id || String(a.id || '').toUpperCase().endsWith('_' + id);
  });
}

// 지금 기준 상태 — 'active' | 'upcoming' | 'expired'
function _notamPhase(n, now) {
  const to = n.to ? Date.parse(n.to) : NaN;
  if (isFinite(to) && to <= now) return 'expired';
  const fr = n.from ? Date.parse(n.from) : NaN;
  if (isFinite(fr) && fr > now) return 'upcoming';
  return 'active';
}

function _notamDur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return m + '분';
  const h = Math.floor(m / 60);
  if (h < 48) return h + '시간' + (m % 60 && h < 6 ? ' ' + (m % 60) + '분' : '');
  return Math.floor(h / 24) + '일' + (h % 24 ? ' ' + (h % 24) + '시간' : '');
}

function _notamPhaseHtml(n, now) {
  const ph = _notamPhase(n, now);
  const st = n.est ? ' (EST)' : '';
  if (ph === 'upcoming')
    return `<div class="ntm-ph up">예정 · ${_notamDur(Date.parse(n.from) - now)} 뒤 시작 (${_fmtNotamDt(_notamYmd(n.from))})</div>`;
  if (!n.to) return '<div class="ntm-ph on">발효 중 · 종료 없음(PERM)</div>';
  return `<div class="ntm-ph on">발효 중 · ${_notamDur(Date.parse(n.to) - now)} 남음${st}</div>`;
}
// ISO → NOTAM 표기(yymmddhhmm) — 팝업의 시각 형식을 하나로 맞춘다
function _notamYmd(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = v => String(v).padStart(2, '0');
  return p(d.getUTCFullYear() % 100) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes());
}

function _notamDraw(data, meta) {
  _notamClear();
  const now = Date.now();
  const list = Array.isArray(data.notams) ? data.notams : [];
  let shown = 0, upcoming = 0, expired = 0, undrawn = 0;
  const flat = [];                             // 도형 없는 것(FIR 전역 안내 등) — 창에 글로 늘어놓는다
  const popOpts = { maxWidth: 320 };
  list.forEach(n => {
    if (!n || typeof n !== 'object') return;
    const ph = _notamPhase(n, now);
    if (ph === 'expired') { expired++; return; }
    if (ph === 'upcoming') upcoming++;
    const col = _notamColor(n.qcode);
    const base = { color: col, weight: 1.5, opacity: 0.95, fillColor: col, fillOpacity: 0.07 };
    if (ph === 'upcoming') Object.assign(base, { dashArray: '6 5', opacity: 0.7, fillOpacity: 0.03 });
    const title = `${n.no || ''}${n.loc ? ' · ' + n.loc : ''}`;
    const html = _notamPopupHtml(title, n.raw || n.text || '', _notamPhaseHtml(n, now));
    const add = l => { l.bindPopup(html, popOpts); l.addTo(leafMap); l._notam = n.no; l._notamObj = n; l._notamTitle = title; _notamLayers.push(l); };
    let drew = 0;
    const ok = p => Array.isArray(p) && p.length && p.every(x => Array.isArray(x) && isFinite(x[0]) && isFinite(x[1]));
    (n.polys || []).forEach(p => { if (ok(p) && p.length >= 3) { add(L.polygon(p, base)); drew++; } });
    (n.circles || []).forEach(c => {
      if (!c || !ok([c.c]) || !(c.r > 0)) return;
      const st = c.exc ? Object.assign({}, base, { color: '#9e9e9e', dashArray: '3 4', fillOpacity: 0 }) : base;
      add(L.circle(c.c, Object.assign({ radius: c.r * 1852 }, st))); drew++;
    });
    (n.lines || []).forEach(p => {
      if (!ok(p) || p.length < 2) return;
      add(L.polyline(p, Object.assign({}, base, { weight: 1, dashArray: '2 4', fill: false }))); drew++;
    });
    if (!drew && n.areas) n.areas.forEach(a => _notamAreaShapes(a).forEach(s => {
      if (s.poly) { add(L.polygon(s.poly, base)); drew++; }
      else if (s.circle) { add(L.circle(s.circle.c, Object.assign({ radius: s.circle.r * 1852 }, base))); drew++; }
    }));
    if (!drew && ok([n.center]) && n.radiusNm > 0 && n.radiusNm <= NOTAM_MAX_Q_NM) {
      add(L.circle(n.center, Object.assign({ radius: n.radiusNm * 1852 }, base))); drew++;
    }
    if (drew) shown++;
    else { undrawn++; if (!/^QKKKK/i.test(n.qcode || '')) flat.push(n); }
  });
  const gen = Date.parse(data.generated || '');
  _notamState = { gen, fromCache: !!meta.fromCache, err: meta.err || '', shown, upcoming, expired, undrawn,
                  total: list.length - expired, file: !!meta.file, name: meta.name || '', flat };
  if (!meta.file) { _notamData = data; _notamMeta = { fromCache: !!meta.fromCache, err: meta.err || '' }; _notamSig = _notamPhaseSig(data, now); _notamDrawnAt = now; }
  _notamSetActive(true);
  // 저절로 다시 그릴 때는 창을 새로 열지 않고 알림도 띄우지 않는다(열려 있으면 글만 고친다)
  if (meta.quiet) { if (document.getElementById('notam-panel')?.classList.contains('open')) _notamRenderPanel(false); return; }
  _notamRenderPanel(true);
  // 알림 — 오래됐거나 마지막 자료로 그렸으면 경고로
  const age = isFinite(gen) ? now - gen : NaN;
  if (meta.fromCache) uiToast(`오프라인 — 기기에 남은 NOTAM(${isFinite(age) ? _notamDur(age) + ' 전' : '시각 모름'})으로 그렸습니다`, 'warn', 4500);
  else if (isFinite(age) && age > NOTAM_STALE_MS) uiToast(`NOTAM 자료가 ${_notamDur(age)} 전 것입니다 — 수집이 멈췄을 수 있습니다`, 'warn', 4500);
  else uiToast(`NOTAM ${shown}건 표시${upcoming ? ` (예정 ${upcoming})` : ''}`);
}

// ── NOTAM 창 — 받은 시각 · 건수 · 새로 받기 · 파일로 불러오기 · 끄기 ──
function _notamRenderPanel(open) {
  const p = document.getElementById('notam-panel');
  if (!p) return;
  const s = _notamState || {};
  const now = Date.now();
  let h = '<div class="ntm-hdr">NOTAM — 국내 유효 고시보</div>';
  if (s.none) {
    h += `<div class="ntm-warn">자료를 받지 못했습니다<br><small>${escHtml(s.err || '')}</small></div>`;
    h += '<div class="ntm-dim">기기에 남은 자료도 없습니다. 사이트에서 내려받은 KML/GPX 파일로 그릴 수 있습니다.</div>';
  } else if (s.file) {
    h += `<div class="ntm-row">파일: <b>${escHtml(s.name || '')}</b> · ${s.shown}개 도형</div>`;
    h += '<div class="ntm-dim">파일 자료는 기간을 거르지 않습니다 — 내려받은 시점의 것입니다.</div>';
  } else {
    const age = isFinite(s.gen) ? now - s.gen : NaN;
    const stale = isFinite(age) && age > NOTAM_STALE_MS;
    const at = isFinite(s.gen) ? new Date(s.gen).toISOString().slice(5, 16).replace('T', ' ') + 'Z' : '모름';
    h += `<div class="ntm-row">수집 <b>${at}</b> <span class="${stale ? 'ntm-bad' : 'ntm-ok'}">(${isFinite(age) ? _notamDur(age) + ' 전' : '?'})</span></div>`;
    if (s.fromCache) h += `<div class="ntm-warn">오프라인 — 기기에 남은 마지막 자료입니다<br><small>${escHtml(s.err || '')}</small></div>`;
    else if (stale) h += '<div class="ntm-warn">자료가 오래됐습니다 — 수집이 멈췄을 수 있습니다. 비행 전 AIM 에서 확인하십시오.</div>';
    h += `<div class="ntm-row">지도 표시 <b>${s.shown}</b>건` +
         (s.upcoming ? ` · <span class="ntm-up">예정 ${s.upcoming}</span>` : '') + '</div>';
    h += `<div class="ntm-dim">유효 ${s.total}건 중 도형 없음 ${s.undrawn}건(체크리스트 · FIR 전역 등)` +
         (s.expired ? ` · 기간 지나 거름 ${s.expired}건` : '') + '</div>';
    if (s.flat && s.flat.length) {
      h += `<details class="ntm-more"><summary>지도에 없는 고시보 ${s.flat.length}건 (FIR 전역 안내 등)</summary>` +
           s.flat.map((n, i) => `<div class="ntm-li" data-onclick="_notamShowFlat(${i})"><b>${escHtml(n.no || '')}</b> ` +
             `${escHtml(String(n.text || '').replace(/\s+/g, ' ').slice(0, 90))}</div>`).join('') + '</details>';
    }
    h += '<div class="ntm-legend"><span style="color:#ff3b30">■</span>공역 제한 <span style="color:#ff9800">■</span>경고 ' +
         '<span style="color:#b388ff">■</span>공역·항로 <span style="color:#ffd54f">■</span>비행장·시설 <span class="ntm-dash">┅</span>예정</div>';
  }
  h += '<div class="ntm-btns">' +
       '<button type="button" data-onclick="loadNotamRelay()">새로 받기</button>' +
       '<button type="button" data-onclick="openNotamFile()">파일로 불러오기</button>' +
       (_notamActive ? '<button type="button" data-onclick="toggleNotamLayer()">끄기</button>' : '') +
       '<button type="button" data-onclick="closeNotamPanel()">닫기</button></div>';
  h += '<div class="ntm-dim">참고용입니다. 비행 전에는 AIM Korea 의 최신 NOTAM 을 확인하십시오.</div>';
  p.innerHTML = h;
  if (open && !p.classList.contains('open')) {
    p.classList.add('open');
    mapPanelOpened('notam-panel', true);
  } else if (p.classList.contains('open')) {
    requestAnimationFrame(() => { try { anchorMapPanel('notam-panel'); } catch (e) { _swallow(e); } });
  }
}
function _notamShowFlat(i) {
  const n = _notamState && _notamState.flat && _notamState.flat[i];
  if (n) uiAlert(`${n.no || ''}${n.loc ? ' · ' + n.loc : ''}\n\n${n.raw || n.text || ''}`);
}
function closeNotamPanel() {
  const p = document.getElementById('notam-panel');
  if (!p || !p.classList.contains('open')) return;
  p.classList.remove('open');
  mapPanelOpened('notam-panel', false);
  // 창을 닫아도 레이어가 켜져 있으면 단추는 켜진 채로
  _notamSetActive(_notamActive);
}

function loadNotamFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const text = e.target.result;
    const isKml = file.name.toLowerCase().endsWith('.kml');
    try {
      const features = isKml ? _parseKml(text) : _parseGpx2(text);
      _notamLoadSeq++;
      _notamClear();
      features.forEach(f => {
        const popup = _notamPopupHtml(f.name, f.desc);
        const popupOpts = { maxWidth: 320 };
        let layer;
        if (f.type === 'point') {
          layer = L.circleMarker([f.lat, f.lon], {
            radius: 6, color: '#ff9800', fillColor: '#ff9800', fillOpacity: 0.8, weight: 2
          }).bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
          // 폴리곤/다각형 영역 추가 (텍스트 좌표열 파싱)
          const notamText = f.name + '\n' + (f.desc || '');
          const polyCoords = _extractNotamPolygon(notamText);
          if (polyCoords) {
            const poly = L.polygon(polyCoords, {
              color: '#ff0000', weight: 0.5, opacity: 1, fill: false
            }).bindPopup(popup, popupOpts);
            poly.addTo(leafMap);
            _notamLayers.push(poly);
          } else {
            // 폴리곤 없으면 반경 원 표시
            const radiusM = _extractNotamRadius(notamText);
            if (radiusM) {
              const circle = L.circle([f.lat, f.lon], {
                radius: radiusM,
                color: '#ff0000', weight: 0.5, opacity: 1,
                fill: false
              }).bindPopup(popup, popupOpts);
              circle.addTo(leafMap);
              _notamLayers.push(circle);
            }
          }
        } else if (f.type === 'line') {
          layer = L.polyline(f.coords, { color: '#ff0000', weight: 0.5, opacity: 1 })
            .bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
        } else if (f.type === 'polygon') {
          layer = L.polygon(f.coords, { color: '#ff0000', weight: 0.5, fill: false })
            .bindPopup(popup, popupOpts);
          layer.addTo(leafMap);
          _notamLayers.push(layer);
        }
      });
      if (_notamLayers.length === 0) {
        const xdoc = new DOMParser().parseFromString(text, 'application/xml');   // 한 번만 푼다
        const hasPm = isKml ? _xmlAll(xdoc, 'Placemark').length : 0;
        const hasWpt = !isKml ? _xmlAll(xdoc, 'wpt').length + _xmlAll(xdoc, 'trkpt').length : 0;
        _notamSetActive(false);
        if (isKml && hasPm === 0)
          uiAlert('표시할 지형지물이 없습니다.\n\n이 KML 파일에 Placemark(위치/도형) 데이터가 없습니다.\nNOTAM 좌표 정보가 포함된 KML 파일을 사용해 주세요.');
        else if (!isKml && hasWpt === 0)
          uiAlert('표시할 지형지물이 없습니다.\n\n이 GPX 파일에 wpt/trkpt 데이터가 없습니다.');
        else
          uiAlert('표시할 지형지물이 없습니다.\n(좌표가 누락되었거나 지원하지 않는 형식입니다)');
        return;
      }
      _notamSrc = 'file';
      _notamState = { file: true, name: file.name, shown: _notamLayers.length };
      _notamSetActive(true);
      _notamRenderPanel(false);
      const group = L.featureGroup(_notamLayers);
      leafMap.fitBounds(group.getBounds().pad(0.1));
    } catch(err) {
      uiAlert('파일 파싱 오류: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ── NOTAM 텍스트 좌표 파싱 ───────────────────────────────
// DMS 좌표 한 토큰을 십진도로 — 3700N / 12700E / 370000N / 1270000E / N3700 / E12700 / N370000 / E1270000
// (02-math coordAxis — 다른 화면의 좌표 입력과 같은 규칙). 읽지 못하면 null.
function _parseDms(s) {
  const v = coordAxis(s, /[EW]/i.test(s));
  return Number.isFinite(v) ? v : null;
}

// NOTAM 설명 텍스트에서 위경도 쌍 목록을 추출 → 3점 이상이면 폴리곤 반환
// 한국 NOTAM E) 항목 형식 예:
//   370000N 1270000E - 370000N 1273000E - 373000N 1273000E - ...
//   N3700 E12700 TO N3730 E12730
function _extractNotamPolygon(text) {
  if (!text) return null;
  const t = text.toUpperCase();
  const pairs = [];

  // 접미사형: DDMM(SS)N DDDMM(SS)E (공백 0~3개로 분리)
  const re1 = /(\d{4,7}[NS])[\s]{0,3}(\d{5,8}[EW])/g;
  let m;
  while ((m = re1.exec(t)) !== null) {
    const lat = _parseDms(m[1]), lon = _parseDms(m[2]);
    if (lat !== null && lon !== null) pairs.push([lat, lon]);
  }

  // 접두사형: N/SDDMM(SS) E/WDDDMM(SS)
  if (pairs.length === 0) {
    const re2 = /([NS]\d{4,7})[\s]{1,3}([EW]\d{5,8})/g;
    while ((m = re2.exec(t)) !== null) {
      const lat = _parseDms(m[1]), lon = _parseDms(m[2]);
      if (lat !== null && lon !== null) pairs.push([lat, lon]);
    }
  }

  if (pairs.length < 3) return null;

  // 첫 점과 마지막 점이 같으면(닫힌 링) 마지막 제거
  const [f, l] = [pairs[0], pairs[pairs.length-1]];
  if (Math.abs(f[0]-l[0]) < 0.0001 && Math.abs(f[1]-l[1]) < 0.0001) pairs.pop();

  return pairs.length >= 3 ? pairs : null;
}

// NOTAM 텍스트에서 반경(미터) 추출
// 우선순위: ① Q라인 좌표+반경 필드(가장 권위 있음) → ② 본문 자유 텍스트 패턴
function _extractNotamRadius(text) {
  if (!text) return null;
  const t = text.toUpperCase();

  // ① Q라인 마지막 필드: <lat><lon><radius>
  //    좌표 = DDMM[N/S]DDDMM[E/W] (초 단위 없음), 반경 = 3자리 NM
  const qm = t.match(/Q\)[^\n]*?(\d{4}[NS]\d{5}[EW])(\d{3})\b/);
  if (qm) {
    const r = parseInt(qm[2], 10);
    if (r > 0 && r < 1000) return r * 1852;   // 999NM 미만이면 유효
  }

  // ② 본문 자유 텍스트 — NM 단위
  const num = '(\\d+(?:\\.\\d+)?)';
  const nmPats = [
    new RegExp(`RADIUS\\s+OF\\s+${num}\\s*NM`),
    new RegExp(`RADIUS[:\\s]+${num}\\s*NM`),
    new RegExp(`${num}\\s*NM\\s+RADIUS`),
    new RegExp(`WITHIN\\s+(?:A\\s+)?${num}\\s*NM`),
    new RegExp(`${num}\\s*NM\\s+(?:OF|FROM)\\b`),
    new RegExp(`CIRCLE[^,\\n]*?${num}\\s*NM`),
    new RegExp(`반경\\s*${num}\\s*(?:NM|해리)`),
  ];
  for (const p of nmPats) {
    const m = t.match(p);
    if (m) return parseFloat(m[1]) * 1852;
  }

  // ③ 미터/킬로미터 단위 (드물지만 일부 NOTAM 사용)
  let m = t.match(new RegExp(`RADIUS[:\\s]+${num}\\s*KM`)) || t.match(new RegExp(`${num}\\s*KM\\s+RADIUS`));
  if (m) return parseFloat(m[1]) * 1000;
  m = t.match(new RegExp(`RADIUS[:\\s]+${num}\\s*M\\b`)) || t.match(new RegExp(`반경\\s*${num}\\s*(?:M|미터)\\b`));
  if (m) return parseFloat(m[1]);

  return null;
}

// NOTAM 팝업 HTML 생성
function _notamPopupHtml(name, desc, statusHtml) {
  const raw = (desc || '').trim();
  const interp = _interpretNotam(raw || name || '');
  let html = '<div class="ntm-pop" style="max-height:220px;overflow-y:auto;font-size:11px;line-height:1.5">';
  if (name) html += `<div style="font-weight:bold;color:#ffcc00;margin-bottom:4px">${escHtml(name)}</div>`;
  if (statusHtml) html += statusHtml;
  if (interp) {
    html += `<div style="background:rgba(0,60,120,0.7);border-radius:var(--r-xs);padding:4px 6px;color:#a8d8ff;margin-bottom:5px">${interp.replace(/\n/g,'<br>')}</div>`;
  }
  if (raw) {
    html += `<div style="color:#ccc;white-space:pre-wrap;font-size:var(--fs-xs)">${escHtml(raw)}</div>`;
  }
  html += '</div>';
  return html;
}


// NOTAM 텍스트 자동 해석
function _interpretNotam(text) {
  if (!text) return '';
  const lines = [];
  // Q라인 파싱
  const qm = text.match(/Q\)\s*([^\n\r]+)/);
  if (qm) {
    const parts = qm[1].split('/');
    if (parts.length >= 2) {
      const subj = _notamSubject(parts[1] || '');
      if (subj) lines.push('종류: ' + subj);
    }
    if (parts.length >= 3) {
      const tr = { 'IV':'IFR+VFR', 'I':'IFR만', 'V':'VFR만', 'K':'체크리스트' };
      const tv = tr[(parts[2]||'').trim()];
      if (tv) lines.push('해당: ' + tv);
    }
    // 고도 범위 (하한/상한 FL — Q라인 6·7번째 필드)
    if (parts.length >= 7) {
      const lo = (parts[5]||'').trim(), hi = (parts[6]||'').trim();
      if (/^\d{3}$/.test(lo) && /^\d{3}$/.test(hi)) {
        const fl = v => v === '000' ? 'GND/SFC' : 'FL' + v;
        lines.push(`고도: ${fl(lo)} – ${hi==='999'?'무제한':fl(hi)}`);
      }
    }
  }
  // 시작/종료
  const bm = text.match(/B\)\s*(\d{10})/);
  const cm = text.match(/C\)\s*(\d{10}|PERM)/i);
  if (bm) lines.push('시작: ' + _fmtNotamDt(bm[1]));
  if (cm) lines.push('종료: ' + (cm[1].toUpperCase()==='PERM'?'영구':_fmtNotamDt(cm[1])));
  // E라인 (본문)
  const em = text.match(/E\)\s*([\s\S]+?)(?=\r?\n[A-Z]\)|$)/);
  if (em) {
    const body = em[1].trim();
    if (body) lines.push('내용: ' + body.substring(0, 300) + (body.length > 300 ? '…' : ''));
  }
  // 반경 정보 표시
  const rm = _extractNotamRadius(text);
  if (rm) lines.push(`반경: ${(rm/1852).toFixed(1)} NM (${Math.round(rm)} m)`);
  return lines.join('\n');
}

function _notamSubject(code) {
  const c = code.toUpperCase();
  const map = [
    ['QRTCA','임시비행제한구역(TFR)'], ['QRDCA','위험구역(D)'], ['QRPCA','금지구역(P)'],
    ['QRACA','제한구역(R)'], ['QWWXX','경고'], ['QLCAS','착륙구역 폐쇄'],
    ['QFAXX','공항 운영정보'], ['QNVAS','항법장비 운용 중단'],
    ['QOBCE','장애물 신설'], ['QOBCL','조명 장애물'],
    ['QPICH','PIC 주의'], ['QSPAH','공역 변경'],
  ];
  for (const [k, v] of map) if (c.includes(k)) return v;
  return code;
}

function _fmtNotamDt(s) {
  if (!s || s.length < 10) return s;
  return `20${s.slice(0,2)}-${s.slice(2,4)}-${s.slice(4,6)} ${s.slice(6,8)}:${s.slice(8,10)}Z`;
}

// ── 공통 GPX 헬퍼 ──────────────────────────────────────
// XML 조회는 네임스페이스 접두사(gpx:trkpt 등)와 무관하게 로컬명으로 찾는다.
// getElementsByTagName은 XML 문서에서 접두사까지 일치해야 하므로 기기·도구별
// 내보내기 형식에 따라 조회가 통째로 실패한다.
function _xmlAll(parent, tag) { return Array.from(parent.getElementsByTagNameNS('*', tag)); }
function _xml1(parent, tag)   { return parent.getElementsByTagNameNS('*', tag)[0] ?? null; }

// ── GPX 한 번 읽기 — 지점(wpt) · 경로(rte) · 항적(trk)을 평범한 값으로 ───────────────
// NOTAM 겹쳐 보기 · 비행계획 가져오기 · 비행 기록 · 포인트 · 트랙 · 폴더 가져오기가 함께 쓴다
// (종전에는 여섯 곳이 저마다 XML 을 풀었다). 좌표가 수가 아닌 점은 null(wpts) · 버림(rte/trk).
// 점: { name, lat, lon, altM?, t?(ms), desc?, sym? } · 경로: { name, desc, pts } · 항적: { name, desc, segs: [pts], pts(이어 붙인 것) }
function _gpxPt(p) {
  const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const nm = _xml1(p, 'name'), el = _xml1(p, 'ele'), tm = _xml1(p, 'time'), ds = _xml1(p, 'desc'), sy = _xml1(p, 'sym');
  const o = { name: nm ? nm.textContent.trim() : '', lat, lon };
  if (el && Number.isFinite(parseFloat(el.textContent))) o.altM = parseFloat(el.textContent);
  if (tm) { const ms = Date.parse(tm.textContent); if (Number.isFinite(ms)) o.t = ms; }
  if (ds) o.desc = ds.textContent;
  if (sy) o.sym = sy.textContent;
  return o;
}
function gpxRead(text) {
  const doc = typeof text === 'string' ? new DOMParser().parseFromString(text, 'application/xml') : text;
  // 경로 · 항적 자신의 이름(안쪽 점의 이름이 아니라)
  const own = (el, tag) => { const c = Array.from(el.children).find(x => x.localName === tag); return c ? c.textContent.trim() : ''; };
  return {
    doc,
    wpts: _xmlAll(doc, 'wpt').map(_gpxPt),
    rtes: _xmlAll(doc, 'rte').map(r => ({ name: own(r, 'name'), desc: own(r, 'desc'), pts: _xmlAll(r, 'rtept').map(_gpxPt).filter(Boolean) })),
    trks: _xmlAll(doc, 'trk').map(r => {
      const sg = _xmlAll(r, 'trkseg');
      const segs = (sg.length ? sg : [r]).map(s => _xmlAll(s, 'trkpt').map(_gpxPt).filter(Boolean));
      return { name: own(r, 'name'), desc: own(r, 'desc'), segs, pts: [].concat(...segs) };
    }),
  };
}

function _parseGpx2(text) {
  const g = gpxRead(text), features = [];
  const ll = pts => pts.map(p => [p.lat, p.lon]);
  g.wpts.filter(Boolean).forEach(w => features.push({ type: 'point', lat: w.lat, lon: w.lon, name: w.name, desc: w.desc || '' }));
  g.trks.forEach(t => t.segs.forEach(seg => { if (seg.length > 1) features.push({ type: 'line', coords: ll(seg), name: t.name, desc: t.desc }); }));
  g.rtes.forEach(r => { if (r.pts.length > 1) features.push({ type: 'line', coords: ll(r.pts), name: r.name, desc: r.desc }); });
  return features;
}

function _parseKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const features = [];
  const parseCoordStr = s => s.trim().split(/\s+/).map(c => {
    const [lon, lat] = c.split(',').map(Number);
    return [lat, lon];
  }).filter(([lat, lon]) => !isNaN(lat) && !isNaN(lon));

  // Placemark 하나에서 도형 목록 추출 (MultiGeometry 포함)
  function extractGeoms(pm) {
    const geoms = [];
    // MultiGeometry 내 자식 도형들 재귀 처리
    const mgEl = _xml1(pm, 'MultiGeometry');
    if (mgEl) {
      _xmlAll(mgEl, 'Point').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'Point',el:c}); });
      _xmlAll(mgEl, 'LineString').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'LineString',el:c}); });
      _xmlAll(mgEl, 'Polygon').forEach(el => geoms.push({tag:'Polygon',el}));
      _xmlAll(mgEl, 'LinearRing').forEach(el => { const c = _xml1(el,'coordinates'); if(c) geoms.push({tag:'LinearRing',el:c}); });
      return geoms;
    }
    const ptEl = _xml1(pm, 'Point');
    if (ptEl) { const c = _xml1(ptEl,'coordinates'); if(c) geoms.push({tag:'Point',el:c}); return geoms; }
    const lsEl = _xml1(pm, 'LineString');
    if (lsEl) { const c = _xml1(lsEl,'coordinates'); if(c) geoms.push({tag:'LineString',el:c}); return geoms; }
    const pgEl = _xml1(pm, 'Polygon');
    if (pgEl) { geoms.push({tag:'Polygon',el:pgEl}); return geoms; }
    // LinearRing이 Placemark 바로 아래 있는 경우 (비표준이지만 일부 앱이 생성)
    const lrEl = _xml1(pm, 'LinearRing');
    if (lrEl) { const c = _xml1(lrEl,'coordinates'); if(c) geoms.push({tag:'LinearRing',el:c}); }
    return geoms;
  }

  _xmlAll(doc, 'Placemark').forEach(pm => {
    const name = _xml1(pm, 'name')?.textContent || '';
    const descEl = _xml1(pm, 'description');
    const desc   = descEl ? (descEl.textContent || '') : '';
    const extPairs = _xmlAll(pm, 'Data').map(d =>
      `${d.getAttribute('name')}: ${_xml1(d, 'value')?.textContent || ''}`).join('\n');
    const fullDesc = [desc, extPairs].filter(Boolean).join('\n');

    const geoms = extractGeoms(pm);
    geoms.forEach(g => {
      if (g.tag === 'Point') {
        const [lon, lat] = g.el.textContent.trim().split(',').map(Number);
        if (!isNaN(lat) && !isNaN(lon)) features.push({ type: 'point', lat, lon, name, desc: fullDesc });
      } else if (g.tag === 'LineString') {
        const coords = parseCoordStr(g.el.textContent);
        if (coords.length > 1) features.push({ type: 'line', coords, name, desc: fullDesc });
      } else if (g.tag === 'LinearRing') {
        const coords = parseCoordStr(g.el.textContent);
        if (coords.length > 2) features.push({ type: 'polygon', coords, name, desc: fullDesc });
      } else if (g.tag === 'Polygon') {
        const obEl = _xml1(g.el, 'outerBoundaryIs') || g.el;
        const lrEl = _xml1(obEl, 'LinearRing') || obEl;
        const cEl  = _xml1(lrEl, 'coordinates');
        if (cEl) {
          const coords = parseCoordStr(cEl.textContent);
          if (coords.length > 2) features.push({ type: 'polygon', coords, name, desc: fullDesc });
        }
      }
    });
  });
  return features;
}
