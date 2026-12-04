// ════════════════════════════════════════════════════════════════
// 11c-charts-relay.js — CHART 화면 '🔄 차트 갱신' : 단추 하나로 최신 AIRAC 차트를 받는다
// ════════════════════════════════════════════════════════════════
// NOTAM 과 같은 길이다. 공식 사이트(aim.koca.go.kr)는 수집기(개발판 Map 의
// scripts/chart_scrape.py · .github/workflows/chart.yml)만 하루 한 번 두드린다 — 이용자가
// 늘어도 그쪽 부담은 그대로다. 앱은 relayFetch 로 이 저장소 → 개발판(Map) 가지 차례로 읽는다. 수집기는 비행장 페이지(AD 2.24) · ENR 6 에 걸린 PDF 를
// AIRAC ZIP 과 같은 이름(AD/RKSS/(2-1) AD CHART.pdf)으로 'chart-data' 가지에 올리고,
// 앱은 그 charts.json 을 raw.githubusercontent.com(CORS 허용 · relayFetch)에서 읽어
// ① 기기에 없거나 ② 판(주소 · sha1)이 바뀐 차트만 받는다 → ZIP 가져오기와 같은 저장(IndexedDB)으로 넣는다.
// 목록에서 빠진 차트(예전에 이 단추로 받은 것)는 지운다. 받은 판은 localStorage 'chartRelayVer' 에 둔다.
// 수집기는 진행 상황을 'chart-status' 가지(status.json)에 30초마다 올린다 — 목록을 못 받으면 그것을 읽어
// '서버가 모으는 중 44% · 약 6분' · '이번 수집 실패(사유)' · '아직 첫 수집 전' 을 알리고, 모이는 동안 단추에 진행을 띄운다.
const CHART_RELAY_BRANCH = 'chart-data', CHART_RELAY_STATUS_BRANCH = 'chart-status';
const CHART_RELAY_RUN_UTC = [1, 17];               // 수집기가 매일 깨는 때(.github/workflows/chart.yml '17 1 * * *')
const CHART_RELAY_VER_KEY = 'chartRelayVer';       // { 'RKSS|2-1': sha1(없으면 원본 주소) }
const CHART_RELAY_STATE_KEY = 'chartRelayState';   // { at, published, pending, bytes, total } — 마지막 확인
const CHART_RELAY_RECHECK_MS = 3 * 3600e3;         // CHART 화면을 열 때 이만큼 지났으면 조용히 다시 확인
// 장애물 차트(AD OBSTACLE CHART TYPE A · B)는 한 장에 50~90MB(모두 합치면 전체의 절반)라 기본으로 받지 않는다.
// '⛰ 장애물 차트 고르기'에서 고른 것만 받고, 한 번 받은 것(받은 판 기록이 있는 것)은 다음 AIRAC 에도 함께 갱신한다.
const CHART_RELAY_OPT_RE = /OBSTACLE/i;
let chartRelayBusy = false;
function _chartRelayOptional(c) { return CHART_RELAY_OPT_RE.test(c.name || '') || CHART_RELAY_OPT_RE.test(c.file || ''); }

function _chartRelayPath(file) { return String(file).split('/').map(encodeURIComponent).join('/'); }
// relayFetch 의 'HTTP 404' 오류에 status 를 붙인다(까닭을 가려 알리려고)
function _chartRelayErr(e) {
  const m = e && /HTTP (\d+)/.exec(e.message || '');
  if (m && !e.status) e.status = +m[1];
  return e;
}
function _chartRelayLoad(key) { try { return JSON.parse(localStorage.getItem(key) || 'null') || {}; } catch (e) { return {}; } }
function _chartRelaySave(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { _swallow(e); } }
// 수집기 목록의 한 줄 → ZIP 가져오기와 같은 풀이(같은 저장 열쇠 'ICAO|번호')
function _chartRelayMeta(c) {
  const m = _parseChartPath(c.file || '');
  return m ? { ...m, key: `${m.icao}|${m.num}` } : null;
}
function _chartRelayStamp(c) { return c.sha1 || c.src || c.ver || ''; }
// AIRAC 번호(2612) — eAIP 판 날짜(2026-11-25)는 발효일 하루 앞이라 이틀 뒤로 잰다
// (getAiracInfo_charts 와 같은 셈: 2024-01-25 = 2401 부터 28일마다)
function _chartRelayAiracId(published) {
  const t = Date.parse(published + 'T00:00:00Z');
  if (!isFinite(t)) return getSafeAiracInfo().id;
  const n = Math.floor((t + 2 * 864e5 - Date.UTC(2024, 0, 25)) / (28 * 864e5));
  return String(24 + Math.floor(n / 13)) + String(n % 13 + 1).padStart(2, '0');
}

async function chartRelayIndex() {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
  try {
    let r;
    try { r = await relayFetch(CHART_RELAY_BRANCH, 'charts.json', { signal: ctl.signal, cache: 'no-cache' }, '?t=' + Date.now()); }
    catch (e) { throw _chartRelayErr(e); }
    const d = await r.json();
    if (!d || d.format !== 1 || !Array.isArray(d.charts)) throw new Error('목록 형식이 다릅니다');
    // 이 목록을 준 저장소 — PDF 도 그곳에서 받는다(두 저장소의 판이 섞이지 않게 · 파일마다 404 를 한 번씩 먼저 내지 않게).
    // 저장하지 않는 값이라 JSON 으로 옮겨지지 않게 숨겨 둔다.
    if (Number.isInteger(r.relayRepo)) Object.defineProperty(d, '_relayRepo', { value: r.relayRepo, enumerable: false });
    // 기기가 이미 받은 판보다 옛 목록이면 쓰지 않는다(aipUpdFetch 와 같은 '뒤로 가지 않기') — 수집기가
    // 잘못 돌거나 개발판(Map)의 옛 가지를 읽어도, 옛 목록이 새 차트를 지우거나 옛 판으로 덮지 않게.
    const had = _chartRelayLoad(CHART_RELAY_STATE_KEY);
    if (had && had.published && d.published && String(d.published) < String(had.published)) {
      const e = new Error(`옛 판 목록(${d.published})입니다 — 기기의 ${had.published} 판을 그대로 둡니다`);
      e.older = true; throw e;
    }
    return d;
  } finally { clearTimeout(tm); }
}

// 수집기 진행 상황 — 없거나 못 받으면 null
async function chartRelayServerStatus() {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await relayFetch(CHART_RELAY_STATUS_BRANCH, 'status.json', { signal: ctl.signal, cache: 'no-cache' }, '?t=' + Date.now());
    const st = await r.json();
    return st && typeof st.state === 'string' ? st : null;
  } catch (e) { return null; } finally { clearTimeout(tm); }
}
// 지금 모으는 중인가 — 15분 넘게 소식이 없으면 멈춘 것으로 본다
function _chartRelayRunning(st) {
  if (!st || !/^(starting|listing|fetching)$/.test(st.state)) return false;
  const t = Date.parse(st.updated || ''); return !isFinite(t) || Date.now() - t < 15 * 60e3;
}
function _chartRelayPct(st) { return st && st.total ? Math.min(100, Math.round(100 * (st.done || 0) / st.total)) : 0; }
function _chartRelayEta(st) {
  const s = st && +st.eta_s; if (!(s > 0)) return '';
  return s < 90 ? '1분 안' : `약 ${Math.round(s / 60)}분`;
}
// 다음 수집 시각(한국 시각) — 매일 01:17 UTC = 10:17 KST
function _chartRelayNextRun(now = Date.now()) {
  const d = new Date(now); let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), CHART_RELAY_RUN_UTC[0], CHART_RELAY_RUN_UTC[1]);
  if (t <= now) t += 864e5;
  const k = new Date(t + 9 * 3600e3);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}(한국 시각)`;
}
// 진행 한 줄 — '120 / 270 (44%) · 약 6분 남음'
function _chartRelayProgLine(st) {
  if (st.state === 'starting') return '수집을 시작했습니다';
  if (st.state === 'listing') return '비행장별 차트 목록을 살피는 중';
  const eta = _chartRelayEta(st);
  return `${st.done || 0} / ${st.total || '?'} (${_chartRelayPct(st)}%)` + (eta ? ` · ${eta} 남음` : '');
}
// 목록을 못 받았을 때 알릴 말 — 통신 · 서버가 모으는 중 · 수집 실패 · 첫 수집 전
function chartRelayExplain(err, st) {
  if (err && err.older) return `🕓 차트 서버의 목록이 기기에 있는 판보다 옛것입니다.\n(${err.message})\n\n받아 둔 차트를 그대로 둡니다. 잠시 뒤 다시 눌러 주세요.`;
  const net = !err || err.name === 'AbortError' || err instanceof TypeError || !err.status;
  if (_chartRelayRunning(st)) {
    return `⏳ 차트 서버가 최신 AIRAC 차트를 모으는 중입니다.\n\n` +
      `진행: ${_chartRelayProgLine(st)}\n\n` +
      `다 모이면 이 단추에 '새 차트'로 알려 드립니다.\n이 창을 닫고 다른 일을 하셔도 됩니다.`;
  }
  if (st && st.state === 'failed') {
    return `⚠ 차트 서버의 이번 수집이 실패했습니다.\n(${st.reason || '사유를 알 수 없음'})\n\n` +
      `다음 수집: ${_chartRelayNextRun()}\n그동안은 📂 ZIP 가져오기로 차트를 넣을 수 있습니다.`;
  }
  if (net && !(err && err.status)) {
    return `📡 차트 서버에 연결하지 못했습니다.\n인터넷 연결(Wi-Fi · 데이터)을 확인하고 다시 눌러 주세요.` + (err && err.name === 'AbortError' ? '\n(응답 없음)' : '');
  }
  if (err && err.status === 404) {
    return `🕓 차트 서버가 아직 차트를 모으지 않았습니다(첫 수집 전).\n\n` +
      `다음 수집: ${_chartRelayNextRun()} — 15분쯤 걸립니다.\n그동안은 📂 ZIP 가져오기로 차트를 넣을 수 있습니다.`;
  }
  return `차트 목록을 받지 못했습니다.\n잠시 뒤 다시 눌러 주세요.\n(${err && err.message || '알 수 없음'})`;
}

// 서버가 모으는 동안 30초마다 진행을 본다 — 단추에 'n%' · 다 모이면 알린다(최대 1시간)
let _chartRelaySrv = null, _chartRelayWatchT = null, _chartRelayWatchUntil = 0;
function chartRelayWatch(st) {
  _chartRelaySrv = st;
  if (_chartRelayWatchT || !_chartRelayRunning(st)) return;
  _chartRelayWatchUntil = Date.now() + 3600e3;
  _chartRelayWatchT = setTimeout(_chartRelayWatchTick, 30000);
}
async function _chartRelayWatchTick() {
  clearTimeout(_chartRelayWatchT); _chartRelayWatchT = null;
  if (document.hidden) { _chartRelayWatchT = setTimeout(_chartRelayWatchTick, 30000); return; }
  const s2 = await chartRelayServerStatus();
  if (s2) _chartRelaySrv = s2;
  if (_chartRelayRunning(_chartRelaySrv) && Date.now() < _chartRelayWatchUntil) {
    _chartRelayWatchT = setTimeout(_chartRelayWatchTick, 30000);
  } else if (_chartRelaySrv && _chartRelaySrv.state === 'done') {
    _chartRelaySrv = null;
    await chartRelayAutoCheck(true);
    const s = _chartRelayLoad(CHART_RELAY_STATE_KEY);
    uiToast(s.pending > 0 ? `✅ 차트가 준비됐습니다 — 새 차트 ${s.pending}개. 🔄 차트 갱신을 누르면 받습니다.` : '✅ 차트 서버 수집이 끝났습니다 — 이 기기 차트는 최신입니다.', 'ok', 8000);
  } else if (_chartRelaySrv && _chartRelaySrv.state === 'failed') {
    uiToast('⚠ 차트 서버 수집이 실패했습니다 — ' + (_chartRelaySrv.reason || ''), 'warn', 8000);
    _chartRelaySrv = null;
  } else _chartRelaySrv = null;                     // 소식이 끊겼다 — 진행 표시를 내린다
  try { renderCduContent(); } catch (e) { _swallow(e); }
}

// 받을 것 · 지울 것 — haveKeys: 기기(IndexedDB)에 있는 열쇠들 · pick: 이번에 고른 장애물 차트 열쇠(Set)
// opt: 장애물 차트 모두 [{ c, m, have, fresh, chosen }] · optOff: 고르지 않아 받지 않는 개수(optOffBytes)
function chartRelayDiff(d, verMap, haveKeys, pick) {
  const want = [], keep = new Set(), opt = [];
  for (const c of d.charts) {
    const m = _chartRelayMeta(c); if (!m || keep.has(m.key)) continue;
    keep.add(m.key);
    const fresh = verMap[m.key] === _chartRelayStamp(c) && haveKeys.has(m.key);
    if (_chartRelayOptional(c)) {
      const chosen = !!verMap[m.key] || !!(pick && pick.has(m.key));
      opt.push({ c, m, have: haveKeys.has(m.key), fresh, chosen });
      if (!chosen) continue;
    }
    if (!fresh) want.push({ c, m });
  }
  const gone = Object.keys(verMap || {}).filter(k => !keep.has(k));
  const off = opt.filter(o => !o.chosen);
  const sum = a => a.reduce((s, w) => s + (+w.c.size || 0), 0);
  return { want, gone, bytes: sum(want), total: keep.size - off.length, opt, optOff: off.length, optOffBytes: sum(off) };
}
function _chartRelayMb(b) { return (b / 1048576).toFixed(b < 10485760 ? 1 : 0); }

function _chartRelaySetState(d, diff) {
  _chartRelaySave(CHART_RELAY_STATE_KEY, { at: Date.now(), published: d.published, pending: diff.want.length + diff.gone.length, bytes: diff.bytes, total: diff.total,
    optN: diff.opt.length, optOn: diff.opt.length - diff.optOff, optOffBytes: diff.optOffBytes });
}

// CHART 화면을 열면 조용히 확인한다(3시간에 한 번) — 새 차트가 있으면 단추에 표시
let _chartRelayChecking = false, _chartRelayTried = 0;
async function chartRelayAutoCheck(force) {
  if (_chartRelayChecking || chartRelayBusy || importProgress) return;
  if (!force && navigator.webdriver) return;                     // 검사에서는 바깥으로 나가지 않는다
  const st = _chartRelayLoad(CHART_RELAY_STATE_KEY);
  if (!force && st.at && Date.now() - st.at < CHART_RELAY_RECHECK_MS) return;
  if (!force && Date.now() - _chartRelayTried < 10 * 60e3) return;   // 실패해도 10분은 다시 두드리지 않는다
  _chartRelayChecking = true; _chartRelayTried = Date.now();
  try {
    const st = await chartRelayServerStatus();
    if (_chartRelayRunning(st)) chartRelayWatch(st);               // 서버가 모으는 중 — 단추에 진행
    const d = await chartRelayIndex();
    await refreshLocalPdfKeys();                                   // (화면을 다시 그린다)
    _chartRelaySetState(d, chartRelayDiff(d, _chartRelayLoad(CHART_RELAY_VER_KEY), localPdfKeys));
  } catch (e) { _swallow(e); }
  finally { _chartRelayChecking = false; try { renderCduContent(); } catch (e) { _swallow(e); } }
}

// 단추 — renderChartsScreen(11-chartview) 이 있으면 부른다
function chartRelayBtnHtml() {
  const st = _chartRelayLoad(CHART_RELAY_STATE_KEY);
  const busy = chartRelayBusy || !!importProgress;
  let sub, color = '#ffd54f', bg = '#1f1a06';
  if (chartRelayBusy) sub = '차트 목록 확인 중…';
  else if (importProgress && importProgress.totalBytes != null) sub = `받는 중 ${importProgress.done}/${importProgress.total}`;
  else if (_chartRelayRunning(_chartRelaySrv)) {
    sub = `서버가 차트를 모으는 중 · ${_chartRelaySrv.state === 'fetching' ? _chartRelayPct(_chartRelaySrv) + '%' : '시작'}` + (_chartRelayEta(_chartRelaySrv) ? ` · ${_chartRelayEta(_chartRelaySrv)}` : '');
    color = '#29b6f6'; bg = '#0a1a2a';
  }
  else if (st.at && st.pending > 0) { sub = `새 차트 ${st.pending}개 · AIRAC ${_chartRelayAiracId(st.published)}`; color = '#ff9800'; bg = '#2a1606'; }
  else if (st.at) { sub = `최신 · AIRAC ${_chartRelayAiracId(st.published)} · ${st.total || 0}개`; color = '#4caf50'; bg = '#0a2a0a'; }
  else sub = '최신 AIRAC 차트를 한 번에';
  return `<div id="chart-relay-btn" ${busy ? '' : 'data-act="chartRelayUpdate"'} title="AIM eAIP 차트를 한 번에 받기 — 바뀐 것만 받습니다(Wi-Fi 권장)"
    style="display:flex;align-items:center;justify-content:center;gap:6px;margin-top:4px;padding:5px 4px;border-radius:4px;cursor:${busy ? 'default' : 'pointer'};
    background:${busy ? '#1a1a1a' : bg};color:${busy ? '#555' : color};border:1px solid ${busy ? '#333' : color};">
    <span style="font-size:13px;">${chartRelayBusy ? '⏳' : '🔄'}</span>
    <span style="font-size:10px;font-weight:bold;white-space:nowrap;">차트 갱신</span>
    <span style="font-size:10px;opacity:0.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sub}</span></div>` + (st.at && st.optN > 0 ? `
  <div id="chart-obst-btn" ${busy ? '' : 'data-act="chartObstPick"'} title="장애물 차트(TYPE A · B)는 커서 기본으로 받지 않습니다 — 필요한 비행장만 골라 받기"
    style="display:flex;align-items:center;justify-content:center;gap:6px;margin-top:3px;padding:3px 4px;border-radius:4px;cursor:${busy ? 'default' : 'pointer'};
    background:${busy ? '#1a1a1a' : '#14121f'};color:${busy ? '#555' : '#b39ddb'};border:1px dashed ${busy ? '#333' : '#7e57c2'};font-size:10px;white-space:nowrap;overflow:hidden;">
    ⛰ 장애물 차트 고르기 · ${st.optOn || 0}/${st.optN}개 받음</div>` : '');
}

// repo — 차트 목록(charts.json)을 준 저장소 번호(relayFetch 의 relayRepo). 주면 그 저장소에서만 받는다.
async function _chartRelayFetchPdf(c, repo) {
  let err;
  for (let i = 0; i < 2; i++) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 90000);
    try {
      const r = await relayFetch(CHART_RELAY_BRANCH, _chartRelayPath(c.file), { signal: ctl.signal, cache: 'no-cache' }, '', repo);
      const buf = await r.arrayBuffer();
      const h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
      if (String.fromCharCode(...h) !== '%PDF') throw new Error('PDF 가 아닙니다');
      return buf;
    } catch (e) { err = e; } finally { clearTimeout(tm); }
  }
  throw err;
}

async function _chartRelayDelete(keys) {
  if (!keys.length) return;
  const db = await openIDB();
  await new Promise((res, rej) => {
    const tx = db.transaction('pdfs', 'readwrite'), s = tx.objectStore('pdfs');
    keys.forEach(k => s.delete(k));
    tx.oncomplete = res; tx.onerror = e => rej(e.target.error);
  });
  const drop = new Set(keys);
  const saved = loadSavedCharts().filter(c => !drop.has(`${c.icao}|${c.chartNum}`));
  try { localStorage.setItem('savedCharts', JSON.stringify(saved)); } catch (e) { _swallow(e); }
}

// '🔄 차트 갱신' — 목록 확인 → (물어본 뒤) 바뀐 것만 받기 → 없어진 것 지우기
// opts: yes(묻지 않음) · index(받아 둔 목록) · pick(고른 장애물 차트 열쇠) · only(고른 것만 받기) · drop(지울 열쇠)
async function chartRelayUpdate(opts) {
  if (chartRelayBusy || importProgress) return;
  opts = opts || {};
  const ask = !opts.yes;
  chartRelayBusy = true; renderCduContent();
  let d;
  try {
    let st = null;
    try { d = opts.index || await chartRelayIndex(); }
    catch (e) {
      st = await chartRelayServerStatus();                       // 왜 못 받았나 — 서버가 모으는 중 · 실패 · 첫 수집 전 · 통신
      if (_chartRelayRunning(st)) chartRelayWatch(st);
      chartRelayBusy = false; renderCduContent();
      await uiAlert(chartRelayExplain(e, st));
      return;
    }
    await refreshLocalPdfKeys();
    const ver = _chartRelayLoad(CHART_RELAY_VER_KEY);
    const pick = opts.pick ? new Set(opts.pick) : null;
    const diff = chartRelayDiff(d, ver, localPdfKeys, pick);
    _chartRelaySetState(d, diff);
    if (opts.only) {                                             // 장애물 차트 고르기 — 고른 것만 받고 다른 것은 건드리지 않는다
      diff.want = diff.want.filter(w => pick && pick.has(w.m.key));
      diff.gone = []; diff.bytes = diff.want.reduce((s, w) => s + (+w.c.size || 0), 0);
    }
    const drop = (opts.drop || []).filter(k => !diff.gone.includes(k));
    const id = _chartRelayAiracId(d.published);
    if (opts.only && !diff.want.length && !drop.length) { uiToast('장애물 차트 — 바꿀 것이 없습니다', 'ok'); return; }
    if (!diff.want.length && !diff.gone.length && !drop.length) {
      st = await chartRelayServerStatus();                       // 새 판을 모으는 중이면 함께 알린다
      if (_chartRelayRunning(st)) { chartRelayWatch(st); uiToast(`차트가 최신입니다 — AIRAC ${id} · ${diff.total}개\n(서버가 새 차트를 모으는 중: ${_chartRelayProgLine(st)})`, 'ok', 6000); }
      else uiToast(`차트가 최신입니다 — AIRAC ${id} · ${diff.total}개`, 'ok');
      return;
    }
    if (ask) {
      const ok = await uiConfirm(`AIRAC ${id} 차트 (eAIP ${d.published})\n\n` +
        (diff.want.length ? `· 새로 받을 차트 ${diff.want.length}개 — 약 ${_chartRelayMb(diff.bytes)} MB\n` : '') +
        (diff.gone.length ? `· AIP 에서 빠진 차트 ${diff.gone.length}개는 지웁니다\n` : '') +
        (diff.optOff ? `· 장애물 차트 ${diff.optOff}개(약 ${_chartRelayMb(diff.optOffBytes)} MB)는 받지 않습니다 — ⛰ 장애물 차트 고르기로 골라 받을 수 있습니다\n` : '') +
        `\n받을까요? (처음 한 번은 크니 Wi-Fi 를 권합니다)`);
      if (!ok) return;
    }
    await _chartRelayDelete([...diff.gone, ...drop]);
    [...diff.gone, ...drop].forEach(k => { delete ver[k]; });
    // ZIP 가져오기와 같은 저장 — 하나씩 받아 곧바로 넣는다(메모리를 적게 쓴다)
    const okKeys = new Set();
    // 진행 막대에 받은 MB · 지금 받는 차트를 보인다(importProgress.totalBytes · bytes · cur)
    const entries = diff.want.map(({ c, m }) => ({
      icao: m.icao, num: m.num, chartName: c.name || m.chartName, cat: m.cat,
      getBuffer: async () => {
        if (importProgress) { importProgress.cur = `${m.icao === 'ENRT' ? '항로' : m.icao} (${m.num}) ${c.name || ''}`.trim(); renderCduContent(); }
        const b = await _chartRelayFetchPdf(c, d._relayRepo); okKeys.add(m.key);
        if (importProgress) importProgress.bytes = (importProgress.bytes || 0) + b.byteLength;
        return b;
      },
    }));
    chartRelayBusy = false;                    // 진행 막대(importProgress)가 이어받는다
    if (entries.length) await _saveChartEntries(entries, { title: opts.only ? '⛰ 장애물 차트' : '🔄 차트 갱신', head: opts.only ? `AIRAC ${id} 장애물 차트` : `AIRAC ${id} 차트 갱신`, totalBytes: diff.bytes, renderEach: true });
    else if (drop.length) uiToast(`장애물 차트 ${drop.length}개를 기기에서 지웠습니다`, 'ok');
    // 받은 판을 적고, 목록의 이름 · 주소 · AIRAC 을 새 판으로
    const today = new Date().toISOString().slice(0, 10);
    const byKey = new Map(diff.want.map(w => [w.m.key, w.c]));
    okKeys.forEach(k => { ver[k] = _chartRelayStamp(byKey.get(k)); });
    _chartRelaySave(CHART_RELAY_VER_KEY, ver);
    const saved = loadSavedCharts();
    saved.forEach(s => {
      const c = byKey.get(`${s.icao}|${s.chartNum}`);
      if (!c || !okKeys.has(`${s.icao}|${s.chartNum}`)) return;
      s.airac = id; s.savedAt = today;
      if (c.name) s.chartName = c.name;
      if (c.src && !SECTION_GROUPS[s.icao]) s.url = 'https://aim.koca.go.kr' + c.src.split('/').map(encodeURIComponent).join('/');
    });
    try { localStorage.setItem('savedCharts', JSON.stringify(saved)); } catch (e) { _swallow(e); }
    await refreshLocalPdfKeys();
    _chartRelaySetState(d, chartRelayDiff(d, ver, localPdfKeys));
  } finally {
    chartRelayBusy = false;
    try { renderCduContent(); } catch (e) { _swallow(e); }
  }
}

// '⛰ 장애물 차트 고르기' — 목록을 받아 비행장별로 고르게 하고, 고른 것만 받고 푼 것은 지운다
async function chartObstPick() {
  if (chartRelayBusy || importProgress) return;
  chartRelayBusy = true; renderCduContent();
  let d;
  try {
    try { d = await chartRelayIndex(); await refreshLocalPdfKeys(); }
    catch (e) {
      const st = await chartRelayServerStatus();
      if (_chartRelayRunning(st)) chartRelayWatch(st);
      chartRelayBusy = false; renderCduContent();
      await uiAlert(chartRelayExplain(e, st));
      return;
    }
  } finally { chartRelayBusy = false; try { renderCduContent(); } catch (e) { _swallow(e); } }
  const diff = chartRelayDiff(d, _chartRelayLoad(CHART_RELAY_VER_KEY), localPdfKeys);
  _chartRelaySetState(d, diff);
  if (!diff.opt.length) { await uiAlert('이번 AIRAC 에는 장애물 차트가 없습니다.'); return; }
  const res = await _chartObstDialog(diff.opt);
  if (!res) return;
  await chartRelayUpdate({ yes: true, only: true, index: d, pick: res.pick, drop: res.drop });
}

// 고르기 창 — 고른 것 [열쇠] · 풀어서 지울 것 [열쇠] 를 돌려준다(취소면 null)
function _chartObstDialog(opt) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'ui-dlg-back'; back.id = 'chart-obst-dlg';
    const dlg = document.createElement('div'); dlg.className = 'ui-dlg';
    dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true');
    dlg.style.maxWidth = '440px'; dlg.style.width = 'calc(100vw - 32px)';
    const head = document.createElement('div'); head.className = 'ui-dlg-msg';
    head.textContent = '⛰ 장애물 차트 고르기\n\n장애물 차트(TYPE A · B)는 한 장에 수십 MB 라 기본으로 받지 않습니다. ' +
      '필요한 것만 고르세요. 고른 차트는 다음 AIRAC 에도 함께 갱신되고, 체크를 풀면 기기에서 지웁니다.';
    dlg.appendChild(head);
    const list = document.createElement('div');
    list.style.cssText = 'max-height:46vh;overflow-y:auto;margin:8px 0;border-top:1px solid #333;border-bottom:1px solid #333;text-align:left;';
    const rows = opt.slice().sort((a, b) => a.m.key.localeCompare(b.m.key, undefined, { numeric: true }));
    const boxes = rows.map(o => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 4px;font-size:12px;cursor:pointer;border-bottom:1px solid #222;';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = o.chosen || o.have; cb.dataset.key = o.m.key;
      cb.style.cssText = 'width:18px;height:18px;flex-shrink:0;';
      const nm = document.createElement('span'); nm.style.cssText = 'flex:1;min-width:0;';
      const short = String(o.c.name || o.m.chartName || '').replace(/^AD OBSTACLE CHART\s*/i, '').replace(/_\d{6,}$/, '') || '장애물';
      nm.textContent = `${o.m.icao} (${o.m.num}) ${short}`;
      const sz = document.createElement('span'); sz.style.cssText = 'color:#999;font-size:11px;white-space:nowrap;';
      sz.textContent = `${_chartRelayMb(+o.c.size || 0)} MB` + (o.have ? ' · 받음' : '');
      row.append(cb, nm, sz); list.appendChild(row);
      cb.addEventListener('change', sumUp);
      return { o, cb };
    });
    dlg.appendChild(list);
    const foot = document.createElement('div'); foot.id = 'chart-obst-sum'; foot.style.cssText = 'font-size:12px;color:#ccc;margin-bottom:8px;';
    dlg.appendChild(foot);
    function sumUp() {
      const on = boxes.filter(b => b.cb.checked);
      const get = on.filter(b => !b.o.fresh), del = boxes.filter(b => !b.cb.checked && b.o.have);
      foot.textContent = `고른 것 ${on.length}/${boxes.length}개 · 새로 받을 양 약 ${_chartRelayMb(get.reduce((s, b) => s + (+b.o.c.size || 0), 0))} MB` +
        (del.length ? ` · 지울 것 ${del.length}개` : '');
    }
    sumUp();
    const btns = document.createElement('div'); btns.className = 'ui-dlg-btns';
    const all = document.createElement('button'); all.type = 'button'; all.className = 'ui-dlg-extra'; all.textContent = '모두 고르기 / 풀기';
    all.onclick = () => { const v = !boxes.every(b => b.cb.checked); boxes.forEach(b => { b.cb.checked = v; }); sumUp(); };
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '취소';
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'ui-dlg-ok'; ok.textContent = '적용';
    btns.append(all, cancel, ok); dlg.appendChild(btns);
    let done = false;
    const close = (v) => {
      if (done) return; done = true;
      document.removeEventListener('keydown', onKey, true);
      try { back.remove(); } catch (e) { _swallow(e); }
      resolve(v);
    };
    cancel.onclick = () => close(null);
    ok.onclick = () => close({
      pick: boxes.filter(b => b.cb.checked).map(b => b.o.m.key),
      drop: boxes.filter(b => !b.cb.checked && (b.o.have || b.o.chosen)).map(b => b.o.m.key),
    });
    back.onclick = (ev) => { if (ev.target === back) close(null); };
    function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(null); } }
    document.addEventListener('keydown', onKey, true);
    back.appendChild(dlg); document.body.appendChild(back);
  });
}

appRegister({ chartRelayUpdate, chartObstPick });
