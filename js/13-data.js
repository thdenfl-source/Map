// ══════════════════════════════════════════════════════════════════
//  13-data — 경로 지도 미리 받기 · 로그북 통계 · 전체 백업 · QR 로 계획 건네기
// ══════════════════════════════════════════════════════════════════

const _dtP2 = n => String(n).padStart(2, '0');

// ──────────────────────────────────────────────────────────────────
//  경로 지도 미리 받기 — 비행 경로 양옆 몇 NM 를 줌 8~12 로
// ──────────────────────────────────────────────────────────────────
// 종전 '주변 지도 캐시' 는 지금 보이는 화면 둘레만 받았다. 비행 중 데이터가 끊기는
// 산간·해상 구간을 대비해 계획한 경로를 따라 띠 모양으로 받는다(서비스 워커가 저장).
const RT_Z_MIN = 8, RT_Z_MAX = 12, RT_CORRIDOR_NM = 5, RT_MAX_TILES = 3000;
const RT_TILE_KB = { osm: 18, sat: 28 };
function _rtTile(lat, lon, z) {
  const t = tileXY(lat, lon, z), n = t.n;
  return { x: Math.max(0, Math.min(n - 1, Math.floor(t.x))), y: Math.max(0, Math.min(n - 1, Math.floor(t.y))) };
}
// 경로(점 목록)를 감싸는 타일 — [{z,x,y}]
function routeTiles(pts, zMin, zMax, corridorNm) {
  const out = new Map();
  for (let z = zMin; z <= zMax; z++) {
    const tileNm = 360 / (1 << z) * 60 * Math.cos((pts[0] ? pts[0].lat : 37) * Math.PI / 180);   // 타일 한 칸의 대략 폭(NM)
    const step = Math.max(0.5, tileNm / 2);
    const rad = Math.max(1, Math.ceil(corridorNm / tileNm));
    const add = (lat, lon) => {
      const t = _rtTile(lat, lon, z), n = 1 << z;
      for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) {
        const x = t.x + dx, y = t.y + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        out.set(`${z}/${x}/${y}`, { z, x, y });
      }
    };
    if (pts.length === 1) add(pts[0].lat, pts[0].lon);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      legSplit([a.lat, a.lon], [b.lat, b.lon], step).forEach(p => add(p[0], p[1]));
    }
  }
  return [...out.values()];
}
// 타일 주소는 지금 고른 지도 공급처(27-tiles)를 따른다 — 보기 · 받기 · 확인이 같은 주소여야 캐시가 맞는다.
// tpl 을 주면 그 주소 틀로(예전에 받은 지역을 지울 때)
function _rtUrl(t, sat, tpl) { return tpl ? tileUrlFrom(tpl, t) : tileUrl(t, sat); }
// ── 받아 둔 지역의 타일 지키기 ──
// 서비스 워커(sw.js _tileTrim)는 지도 타일 캐시가 한도를 넘으면 오래 넣은 것부터 덜어 낸다. 그때 '경로 지도
// 받기'로 받은 지역의 타일은 남기도록, 받아 둔 지역들(20-offline mapAreas)의 타일 목록을 작은 캐시
// (navaid-meta 의 __tile_pins)에 적어 둔다. 워커는 덜어 낼 때마다 이 목록을 읽어 그 밖의 타일만 지운다.
// 받는 중인 지역은 받기 전에 먼저 적는다(받는 동안 덜어 내기가 돌아도 지워지지 않게). 지역을 지우면
// (받아 둔 지도 화면이 다시 그려질 때) 목록에서 빠진다.
const TILE_PINS_CACHE = 'navaid-meta';
// 이 앱 주소 아래의 '__tile_pins' — 워커는 '…/__tile_pins' 로 끝나는 것을 모두 읽는다(같은 주소의 개발판 것과 합친다).
// file:// 로 열면(검사) 캐시가 그 주소를 받지 않아 대신할 주소를 쓴다.
function _tilePinsKey() { return /^https?:$/.test(location.protocol) ? new URL('./__tile_pins', location.href).href : 'https://local.invalid/__tile_pins'; }
let _rtPending = null;              // 받는 중인 지역 { k, tpl, t }
let _rtDone = null;                 // 막 받은 지역 { name, k, tpl, t, at } — 20-offline 이 지역으로 적으면 그 id 에 붙인다
const _rtPinStr = tiles => tiles.map(t => `${t.z}/${t.x}/${t.y}`).join(',');
// 지킬 목록 — [{ id, k: 'osm'|'sat', tpl, t: 'z/x/y,…' }]. 받을 때 쓴 타일 목록을 그대로 둔다(지역 기록의 좌표는
// 반올림돼 있어 다시 셈하면 가장자리 몇 장이 달라질 수 있다). 처음 보는 지역만 좌표로 다시 센다.
function tilePinsList(old) {
  const byId = new Map((old && Array.isArray(old.areas) ? old.areas : []).filter(a => a && a.id != null).map(a => [String(a.id), a]));
  const areas = typeof mapAreas === 'function' ? mapAreas() : [];
  const out = [];
  areas.forEach(a => {
    try {
      if (!a || !Array.isArray(a.pts) || !a.pts.length) return;
      const k = a.sat ? 'sat' : 'osm', tpl = a.tpl || tileProv(a.sat ? 'sat' : 'map').url;
      const o = byId.get(String(a.id));
      let t = o && o.k === k && o.tpl === tpl && typeof o.t === 'string' ? o.t : null;
      if (!t && _rtDone && _rtDone.name === a.name && _rtDone.k === k && _rtDone.tpl === tpl && (a.at || 0) >= _rtDone.at) { t = _rtDone.t; _rtDone = null; }
      if (!t) t = _rtPinStr(routeTiles(a.pts.map(p => ({ lat: +p[0], lon: +p[1] })), RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM));
      out.push({ id: a.id, k, tpl, t });
    } catch (e) { _swallow(e); }
  });
  if (_rtPending) out.push(_rtPending);
  return out;
}
let _tilePinsQ = Promise.resolve();
function tilePinsSync() {
  // 겹쳐 부르면 차례로(나중 것이 마지막에 쓴다)
  _tilePinsQ = _tilePinsQ.then(async () => {
    if (!window.caches) return null;
    try {
      const c = await caches.open(TILE_PINS_CACHE);
      let old = null;
      try { const r = await c.match(_tilePinsKey()); old = r ? await r.json() : null; } catch (e) { old = null; }
      const areas = tilePinsList(old);
      if (!areas.length) await c.delete(_tilePinsKey());
      else await c.put(_tilePinsKey(), new Response(JSON.stringify({ v: 1, at: Date.now(), areas }), { headers: { 'Content-Type': 'application/json' } }));
      return areas;
    } catch (e) { _swallow(e); return null; }
  });
  return _tilePinsQ;
}
// 저장 공간 — { usage, quota, free, pct, low } (알 수 없으면 null). low: 85% 넘게 찼거나 남은 공간이 200MB 아래
async function storageRoom() {
  try {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    const e = await navigator.storage.estimate();
    if (!e || !(e.quota > 0)) return null;
    const usage = e.usage || 0, free = Math.max(0, e.quota - usage), pct = Math.round(usage / e.quota * 100);
    return { usage, quota: e.quota, free, pct, low: pct >= 85 || free < 200 * 1048576 };
  } catch (e) { return null; }
}
const _rtMB = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
function storageLowHtml(q) {
  return `<div class="of-warn" id="of-quota" style="margin:0 0 8px;padding:7px 9px;border:1px solid #ff9800;border-radius:6px;background:#2a1606;color:#ffcc80;font-size:12px;line-height:1.45;">` +
    `⚠ 저장 공간이 거의 찼습니다 — ${q.pct}% 사용 · 남은 공간 ${_rtMB(q.free)}.<br>공간이 모자라면 브라우저가 받아 둔 지도까지 지울 수 있습니다. ` +
    `안 쓰는 지역 지도를 지우거나 '지키기'를 켜 주세요.</div>`;
}
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'MAPS') return;
  tilePinsSync();                    // 지역을 지운 뒤 다시 그려질 때 — 그 지역의 타일을 목록에서 뺀다
  storageRoom().then(q => {
    if (!q || !q.low || !container.querySelector('#of-body') || container.querySelector('#of-quota')) return;
    container.insertAdjacentHTML('afterbegin', storageLowHtml(q));
  }).catch(_swallow);
});
// 앱이 켜지면 한 번 — 다른 길로 바뀐 지역 목록(백업 복원 등)도 맞춘다
setTimeout(() => { try { tilePinsSync(); } catch (e) { _swallow(e); } }, 4000);

let _rtJob = null;
// 타일 여러 장 받기(서비스 워커가 캐시에 넣는다) — 네 갈래로 받고, 받는 동안 진행 · 멈추기 알림을 띄운다.
// 경로 지도 받기 · 주변 지도 캐시(09-session prefetchTiles)가 함께 쓴다. 받는 동안 _rtJob 에 일을 둔다.
async function tileJobRun(tiles, sat, label) {
  const job = _rtJob = { cancel: false, done: 0, fail: 0, total: tiles.length };
  const bar = uiToast(`🗺 ${label} 받는 중 0/${tiles.length}`, '', 3600000, { action: { label: '멈추기', fn: () => { job.cancel = true; } } });
  const span = bar && bar.querySelector('span');
  let idx = 0;
  const worker = async () => {
    while (!job.cancel && idx < tiles.length) {
      const t = tiles[idx++];
      try { await fetch(_rtUrl(t, sat), { mode: 'no-cors' }); job.done++; } catch (e) { job.fail++; }
      if (span && (job.done + job.fail) % 10 === 0) span.textContent = `🗺 ${label} 받는 중 ${job.done + job.fail}/${tiles.length}`;
    }
  };
  try { await Promise.all([worker(), worker(), worker(), worker()]); }
  finally { _rtJob = null; try { bar && bar.remove(); } catch (e) { _swallow(e); } }
  return job;
}
async function routePrefetch() {
  if (_rtJob) { _rtJob.cancel = true; return; }
  if (S.wps.length < 1) { uiAlert('비행계획이 비어 있습니다.\n경로를 먼저 짜 주세요.'); return; }
  const sat = !!document.getElementById('layer-btn')?.classList.contains('sat');
  // 공급처가 미리 받기를 허락하지 않으면 받지 않는다(OSM 공개 서버 · Esri 는 금지)
  if (!(await tileOfflineGate(sat))) return;
  const tiles = routeTiles(S.wps, RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
  if (tiles.length > RT_MAX_TILES) { uiAlert(`경로가 너무 길어 타일이 ${tiles.length}개입니다(최대 ${RT_MAX_TILES}).\n경로를 나눠 받아 주세요.`); return; }
  const mb = tiles.length * RT_TILE_KB[sat ? 'sat' : 'osm'] / 1024;
  const room = await storageRoom();
  const tight = room && (room.low || room.free < mb * 1048576 * 1.5);
  const ok = await uiConfirm(`경로 양옆 ${RT_CORRIDOR_NM}NM · 줌 ${RT_Z_MIN}~${RT_Z_MAX} 의 ${sat ? '위성' : '일반'} 지도\n` +
    `타일 ${tiles.length}개(약 ${mb.toFixed(1)} MB)를 받아 둘까요?\n\n와이파이에서 받기를 권합니다.` +
    (tight ? `\n\n⚠ 저장 공간이 거의 찼습니다(${room.pct}% 사용 · 남은 공간 ${_rtMB(room.free)}) — 받아 둔 지도 화면에서 안 쓰는 지역을 지워 주세요.` : ''), { okText: '받기' });
  if (!ok) return;
  // 받기 전에 이 지역의 타일을 지킬 목록에 넣는다 — 받는 동안 워커가 덜어 내기를 해도 지워지지 않게
  const areaName = `${S.wps[0].ident} → ${S.wps[S.wps.length - 1].ident}`;     // 20-offline 이 지역에 붙이는 이름
  const areaPts = S.wps.map(w => ({ lat: w.lat, lon: w.lon }));
  _rtPending = { k: sat ? 'sat' : 'osm', tpl: tileProv(sat ? 'sat' : 'map').url, t: _rtPinStr(tiles) };
  await tilePinsSync();
  const job = await tileJobRun(tiles, sat, '경로 지도');
  // 받은 지역은 20-offline 이 'route:fetched' 를 듣고 지역 목록(mapAreas)에 적는다 — 그다음에 지킬 목록을 다시 쓴다
  // (하나도 못 받았으면 지역으로 남지 않으므로 지킬 목록에서도 빠진다)
  _rtDone = job.done > 0 ? Object.assign({ name: areaName, at: Date.now() - 1000 }, _rtPending) : null;
  _rtPending = null;
  appEmit('route:fetched', job, { name: areaName, pts: areaPts, sat });
  setTimeout(() => { tilePinsSync(); }, 0);
  uiToast(job.cancel ? `멈췄습니다 — ${job.done}개 받음` : `🗺 경로 지도 ${job.done}개를 받았습니다${job.fail ? ` (실패 ${job.fail})` : ''}`, job.fail ? 'warn' : '', 4000);
  return job;
}

// ──────────────────────────────────────────────────────────────────
//  로그북 — 통계와 CSV
// ──────────────────────────────────────────────────────────────────
function _nearApt(lat, lon, maxNm) { const n = nearest(AIRPORTS_KR, lat, lon, maxNm || 5); return n ? n.x : null; }
function flogEnds(f) {
  const p0 = f.pts[0], p1 = f.pts[f.pts.length - 1];
  const a = p0 ? _nearApt(p0[0], p0[1]) : null, b = p1 ? _nearApt(p1[0], p1[1]) : null;
  return { from: a ? a.icao : (p0 ? `${p0[0].toFixed(3)},${p0[1].toFixed(3)}` : ''), to: b ? b.icao : (p1 ? `${p1[0].toFixed(3)},${p1[1].toFixed(3)}` : '') };
}
function flogStats(list, now) {
  const t = now || Date.now();
  const d = new Date(t), mStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const sum = arr => arr.reduce((s, f) => s + Math.max(0, f.end - f.start), 0);
  const month = list.filter(f => f.start >= mStart), last30 = list.filter(f => f.start >= t - 30 * 86400000);
  return { n: list.length, totalMs: sum(list), monthN: month.length, monthMs: sum(month), d30Ms: sum(last30),
           totalNm: list.reduce((s, f) => s + (f.distNM || 0), 0) };
}
const _hmDur = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}:${_dtP2(m % 60)}`; };
function flogStatsHtml(list) {
  const s = flogStats(list);
  const c = (v, l) => `<div class="lb-c"><b>${v}</b><span>${l}</span></div>`;
  return `<div class="lb-stats">${c(s.n + '회', '전체 비행')}${c(_hmDur(s.totalMs), '총 시간')}${c(_hmDur(s.monthMs), '이번 달')}` +
    `${c(_hmDur(s.d30Ms), '최근 30일')}${c(Math.round(s.totalNm).toLocaleString(), '총 NM')}</div>`;
}
function flogCsv(list) {
  const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['날짜', '이륙', '착륙', '비행시간(h:mm)', '비행시간(분)', '출발', '도착', '거리(NM)', '최고고도(ft)', '점 수', '이름']];
  list.slice().sort((a, b) => a.start - b.start).forEach(f => {
    const s = new Date(f.start), e = new Date(f.end), ends = flogEnds(f);
    rows.push([`${s.getFullYear()}-${_dtP2(s.getMonth() + 1)}-${_dtP2(s.getDate())}`, `${_dtP2(s.getHours())}:${_dtP2(s.getMinutes())}`,
      `${_dtP2(e.getHours())}:${_dtP2(e.getMinutes())}`, _hmDur(f.end - f.start), Math.round((f.end - f.start) / 60000),
      ends.from, ends.to, (f.distNM || 0).toFixed(1), f.maxAltFt == null ? '' : f.maxAltFt, f.n, f.name]);
  });
  return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');     // BOM — 엑셀이 한글을 바로 읽게
}
async function flogExportCsv() {
  const list = await flogAll();
  if (!list.length) { uiToast('내보낼 비행 기록이 없습니다', 'warn'); return; }
  const d = new Date();
  _trkDownload(`logbook_${d.getFullYear()}${_dtP2(d.getMonth() + 1)}${_dtP2(d.getDate())}.csv`, flogCsv(list), 'text/csv');
}

// ──────────────────────────────────────────────────────────────────
//  전체 백업 · 복원
// ──────────────────────────────────────────────────────────────────
// 설정 · 포인트·트랙 · 비행계획 보관함 · 비행 기록(IndexedDB)을 파일 하나로.
// 새 기기에서 그 파일로 한 번에 되살린다. 녹화 중 임시 백업처럼 그 기기에서만 뜻이
// 있는 것은 담지 않는다.
// 담지 않는 키(BACKUP_SKIP)는 00-storage 의 저장 키 등록표(STORE_DEVICE)에서 만든다.
async function backupCollect() {
  const ls = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!BACKUP_SKIP.test(k)) ls[k] = localStorage.getItem(k);
    }
  } catch (e) { _swallow(e); }
  let flights = [];
  try { flights = await flogAll(); } catch (e) { _swallow(e); }
  return { type: 'navaid-backup', v: 1, at: new Date().toISOString(), ls, flights };
}
async function backupExport() {
  const b = await backupCollect();
  const d = new Date();
  _trkDownload(`navaid_backup_${d.getFullYear()}${_dtP2(d.getMonth() + 1)}${_dtP2(d.getDate())}.json`, JSON.stringify(b), 'application/json');
  appStore.set('keepBackupAt', Date.now());      // Track & Point 의 '마지막 백업 파일'(13-trackpoint tpKeepHtml)
  uiToast(`백업 — 설정 ${Object.keys(b.ls).length}개 · 비행 기록 ${b.flights.length}개`);
  if (window.currentMode === 'TRACKPOINT') switchMode('TRACKPOINT');
}
async function backupApply(b, opts) {
  if (!b || b.type !== 'navaid-backup' || typeof b.ls !== 'object') throw new Error('이 앱의 백업 파일이 아닙니다');
  Object.entries(b.ls).forEach(([k, v]) => { if (!BACKUP_SKIP.test(k) && typeof v === 'string') { appStore.setStr(k, v); } });
  let n = 0;
  for (const f of (Array.isArray(b.flights) ? b.flights : [])) {
    if (f && f.id && Array.isArray(f.pts)) { try { await flogPut(f); n++; } catch (e) { _swallow(e); } }
  }
  if (!(opts && opts.noReload)) { try { _exitConfirmed = true; } catch (e) { _swallow(e); } setTimeout(() => location.reload(), 900); }
  return { keys: Object.keys(b.ls).length, flights: n };
}
function backupImport() {
  pickTextFile(async (text) => {
    let b = null;
    try { b = JSON.parse(text); } catch (e) { uiAlert('백업 파일을 읽지 못했습니다.'); return; }
    if (!b || b.type !== 'navaid-backup') { uiAlert('이 앱의 백업 파일이 아닙니다.'); return; }
    const ok = await uiConfirm(`${String(b.at || '').slice(0, 16).replace('T', ' ')} 백업\n` +
      `설정 ${Object.keys(b.ls || {}).length}개 · 비행 기록 ${(b.flights || []).length}개\n\n` +
      `지금 기기의 같은 항목을 덮어씁니다. 되살린 뒤 앱을 다시 엽니다.`, { okText: '복원' });
    if (!ok) return;
    try { const r = await backupApply(b); uiToast(`복원 — 설정 ${r.keys}개 · 비행 기록 ${r.flights}개. 다시 엽니다…`); }
    catch (e) { uiAlert('복원하지 못했습니다: ' + e.message); }
  });
}

// ──────────────────────────────────────────────────────────────────
//  QR 로 비행계획 건네기
// ──────────────────────────────────────────────────────────────────
// QR 에는 이 앱의 주소 + 계획(#fpl=…)이 들어간다. 받는 쪽은 휴대폰 카메라로 비추기만
// 하면 된다(카메라 앱이 링크를 열고, 앱이 계획을 받을지 묻는다). 서버를 거치지 않는다.
// 담기는 것은 이름과 지점(식별부호·좌표)뿐이다 — 홀딩·VNAV 같은 세부는 JSON 으로.
function fplShareEncode(plan) {
  const wps = plan.wps.map(w => `${String(w.ident || '').replace(/[;,|]/g, '')},${(+w.lat).toFixed(5)},${(+w.lon).toFixed(5)}`).join(';');
  return encodeURIComponent(`${String(plan.name || '').replace(/[|]/g, '')}|${wps}`);
}
function fplShareDecode(s) {
  try {
    const txt = decodeURIComponent(s);
    const bar = txt.indexOf('|');
    if (bar < 0) return null;
    const parts = txt.slice(bar + 1).split(';').filter(Boolean);
    if (!parts.length || parts.length > EXT_WPS_MAX) return null;
    // 바깥에서 온 글 — 식별부호 · 이름의 글자를 거르고, 좌표는 하나라도 엉터리면 받지 않는다
    const raw = parts.map(t => { const [ident, la, lo] = t.split(','); return { ident, lat: la, lon: lo }; });
    const wps = extWps(raw);
    if (wps.length !== raw.length) return null;
    return { name: extName(txt.slice(0, bar), `${wps[0].ident} → ${wps[wps.length - 1].ident}`), wps };
  } catch (e) { return null; }
}
function fplShareUrl(plan) { return `${location.origin}${location.pathname}#fpl=${fplShareEncode(plan)}`; }
function qrSvg(text, cell) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: cell || 4, margin: 3, scalable: true });
}
// QR 만드는 라이브러리(vendor/qrcode.js)는 처음 쓸 때 붙인다(00-app appVendor) — 못 붙이면 알리고 false
function qrReady() {
  return appVendor('qrcode').then(() => true, e => { _swallow(e); uiToast('QR 을 만들 라이브러리를 불러오지 못했습니다', 'warn'); return false; });
}
// 자리(el)에 QR 그림을 넣는다 — 라이브러리를 붙인 뒤(그동안 시트는 먼저 뜬다)
function qrInto(el, text, cell) {
  return qrReady().then(ok => { if (ok && el) { try { el.innerHTML = qrSvg(text, cell); } catch (e) { _swallow(e); } } return ok; });
}
async function fplShowQr(plan) {
  if (!plan || !plan.wps || !plan.wps.length) { uiToast('보낼 비행계획이 없습니다', 'warn'); return; }
  if (!await qrReady()) return;
  const url = fplShareUrl(plan);
  let svg = '';
  try { svg = qrSvg(url, 4); } catch (e) { uiAlert('QR 로 만들기에는 계획이 너무 깁니다. JSON 으로 내보내 주세요.'); return; }
  const back = document.createElement('div');
  back.className = 'ui-dlg-back qr-back';
  back.innerHTML = `<div class="ui-dlg qr-dlg"><div class="qr-t">📱 ${escHtml(plan.name)}</div>` +
    `<div class="qr-img">${svg}</div>` +
    `<div class="qr-d">받는 휴대폰의 카메라로 비추면 이 앱이 열리며 계획을 받습니다.<br>${plan.wps.length} WPT · ${escHtml(plan.wps.map(w => w.ident).join(' → '))}</div>` +
    `<div class="ui-dlg-btns"><button type="button" class="qr-copy">🔗 링크 복사</button><button type="button" class="ui-dlg-ok">닫기</button></div></div>`;
  back.addEventListener('click', e => { if (e.target === back || e.target.classList.contains('ui-dlg-ok')) back.remove(); });
  back.querySelector('.qr-copy').onclick = async (e) => {
    let ok = false; try { ok = await copyText(url); } catch (er) { _swallow(er); }
    e.target.textContent = ok ? '✓ 복사됨' : '복사 실패';
  };
  document.body.appendChild(back);
  return { url, back };
}
function fplLibQr(id) { const p = fplLib().find(x => x.id === id); fplShowQr(p); }
function fpShareCurrentQr() { fplShowQr({ name: _fplDefaultName(S.wps), wps: S.wps }); }
// 열 때 주소에 #fpl= 이 있으면 받을지 묻는다
async function fplCheckSharedHash() {
  const m = /[#&]fpl=([^&]+)/.exec(location.hash || '');
  if (!m) return null;
  const plan = fplShareDecode(m[1]);
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  if (!plan) { uiAlert('받은 비행계획을 읽지 못했습니다.'); return null; }
  return (await fplReceive(plan, '공유받은')) ? plan : null;
}
// 받은 계획 — 먼저 받을지 묻고(받기 전에는 보관함에 넣지 않는다), 받으면 보관함에 넣은 뒤 지금 불러올지 묻는다.
// 링크(#fpl=) · QR(22-qr nxImport) 이 함께 쓴다. 받았으면 true.
async function fplReceive(plan, how) {
  const wps = extWps(plan && plan.wps);
  if (!wps.length) { uiAlert('받은 비행계획이 비어 있습니다.'); return false; }
  const name = extName(plan.name, _fplDefaultName(wps));
  const route = wps.length <= 6 ? wps.map(w => w.ident).join(' → ') : `${wps[0].ident} → … → ${wps[wps.length - 1].ident}`;
  if (!(await uiConfirm(`${how || '받은'} 비행계획 '${name}'(${wps.length} WPT)을(를) 받을까요?\n${route}`, { okText: '받기', cancelText: '버리기' }))) return false;
  const lib = fplLib();
  lib.unshift({ id: Date.now(), name, saved: Date.now(), wps });
  _fplLibSave(lib);
  const load = await uiConfirm(`'${name}'을(를) 보관함에 넣었습니다.\n지금 비행계획으로 불러올까요?`, { okText: '불러오기', cancelText: '보관만' });
  if (load) {
    S.wps = JSON.parse(JSON.stringify(wps)); S.awp = -1; S.fwp = -1;
    selectWP(0);
    try { setSolo('plan'); fpGo('LIST'); } catch (e) { _swallow(e); }
  }
  return true;
}
setTimeout(() => { try { fplCheckSharedHash(); } catch (e) { _swallow(e); } }, 1200);
window.addEventListener('hashchange', () => { try { fplCheckSharedHash(); } catch (e) { _swallow(e); } });

appRegister({ routePrefetch, flogExportCsv, backupExport, backupImport, fplLibQr, fpShareCurrentQr });
