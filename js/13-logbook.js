// ══════════════════════════════════════════════════════════════════
//  13-logbook — 비행계획 보관함 · 비행 기록(항적) 다시 보기
// ══════════════════════════════════════════════════════════════════

const _lbP2 = n => String(n).padStart(2, '0');
function _lbDate(ms) { const d = new Date(ms); return `${d.getFullYear()}-${_lbP2(d.getMonth() + 1)}-${_lbP2(d.getDate())}`; }
function _lbDateTime(ms) { const d = new Date(ms); return `${_lbDate(ms)} ${_lbP2(d.getHours())}:${_lbP2(d.getMinutes())}`; }
function _lbFileStamp(ms) { const d = new Date(ms); return `${d.getFullYear()}${_lbP2(d.getMonth() + 1)}${_lbP2(d.getDate())}_${_lbP2(d.getHours())}${_lbP2(d.getMinutes())}`; }
function _lbSafeName(s) { return String(s || 'plan').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40); }
function _lbHms(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${_lbP2(Math.floor(s / 3600))}:${_lbP2(Math.floor(s % 3600 / 60))}:${_lbP2(s % 60)}`;
}

// ──────────────────────────────────────────────────────────────────
//  📂 비행계획 보관함 (PLAN → 📂 Plans)
// ──────────────────────────────────────────────────────────────────
// 자주 다니는 길을 이름 붙여 두고 불러 쓴다. 웨이포인트의 세부 정보(진입 코스·
// VNAV 고도·홀딩 등)까지 그대로 담는다. JSON 으로 내보내 다른 기기로 옮길 수
// 있고, JSON 또는 GPX(경로 rtept / 지점 wpt)를 가져올 수 있다.
const FPL_LIB_KEY = 'fplLib';
function fplLib() {
  try { const a = appStore.get(FPL_LIB_KEY, []); return Array.isArray(a) ? a : []; }
  catch (e) { _swallow(e); return []; }
}
function _fplLibSave(arr) {
  if (appStore.setStr(FPL_LIB_KEY, JSON.stringify(arr))) return true;
  uiAlert('저장 공간이 모자라 보관하지 못했습니다.'); return false;
}
// 웨이포인트를 깊게 복사한다 — 보관본과 지금 계획이 서로 묶이지 않게
function _fplClone(wps) { return JSON.parse(JSON.stringify(wps || [])); }
function fplTotalNM(wps) {
  let d = 0;
  for (let i = 1; i < (wps || []).length; i++) d += distance(wps[i - 1].lat, wps[i - 1].lon, wps[i].lat, wps[i].lon);
  return d;
}
function _fplDefaultName(wps) {
  if (!wps.length) return '';
  const a = wps[0].ident || 'WP', b = wps[wps.length - 1].ident || 'WP';
  return wps.length === 1 ? a : `${a} → ${b}`;
}
function _fplValidWps(wps) {
  return Array.isArray(wps) && wps.length > 0 &&
    wps.every(w => w && Number.isFinite(+w.lat) && Number.isFinite(+w.lon) && Math.abs(w.lat) <= 90 && Math.abs(w.lon) <= 180);
}

// ── 바깥에서 들어온 자료 다듬기(링크 #fpl= · #tpf= · QR · JSON/GPX 파일) ──────────
// 받은 글은 화면(innerHTML) · data-onclick 글에 그대로 끼워지는 곳이 많다. 그래서 들어오는 문에서
// 다듬는다: 이름 · 식별부호의 글자를 거르고 길이를 자르며, 좌표는 범위 안의 수만, 모르는 칸은 버린다.
//   · 식별부호: 글자(한글 · 영문 · 숫자 · _) · 빈칸 · / . - ( ) · # + 만 — 실제 자료(VFR 지점 'YP-1' ·
//     'Jeungpyeong IC' · 'IYAN D9' 등, 가장 긴 것 14자)를 모두 지나고, 나머지 글자는 지운다(버리지 않는다).
//     작은따옴표도 지운다 — 화면 글 속 호출(data-onclick)의 '…' 인자에 끼우면 글이 깨진다.
//   · 이름(계획 · 폴더 · 포인트): < > & " ' ` \ 와 제어 문자만 지운다(→ · 괄호 · 이모지 등은 둔다).
const EXT_IDENT_MAX = 24, EXT_NAME_MAX = 60, EXT_WPS_MAX = 250;
const EXT_PHASES = ['DEP', 'ENR', 'APP'];          // pushWP(…, 'DEP'|'ENR'|'APP') — 06-nav 의 단계 배지
function extIdent(v, fallback) {
  const s = String(v == null ? '' : v).normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_ \/.\-()·#+]/gu, '')
    .replace(/\s+/g, ' ').trim().slice(0, EXT_IDENT_MAX).trim();
  return s || (fallback == null ? '' : String(fallback));
}
function extName(v, fallback, max) {
  const s = String(v == null ? '' : v).normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, max || EXT_NAME_MAX).trim();
  return s || (fallback == null ? '' : String(fallback));
}
const _extNum = v => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
// 위도 · 경도 둘 다 맞으면 [lat, lon], 아니면 null
function extLatLon(la, lo) {
  const lat = _extNum(la), lon = _extNum(lo);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}
const _extIn = (v, lo, hi) => { const n = _extNum(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
// 웨이포인트 하나 — 이 앱이 쓰는 칸만(ident · lat · lon · phase · flyover · inCrs · vnavAlt · vnavOfs · arc · hold)
function extWp(w, i) {
  if (!w || typeof w !== 'object') return null;
  const ll = extLatLon(w.lat, w.lon);
  if (!ll) return null;
  const o = { ident: extIdent(w.ident, `WP${(i || 0) + 1}`), lat: ll[0], lon: ll[1] };
  const ph = String(w.phase || '').toUpperCase();
  if (EXT_PHASES.includes(ph)) o.phase = ph;
  if (w.flyover === true) o.flyover = true;
  // 수 칸은 수이기만 하면 둔다(화면 글에 끼워져도 해가 없다) — 터무니없이 큰 값만 버린다
  const crs = _extIn(w.inCrs, -1e4, 1e4); if (crs != null) o.inCrs = crs;
  const va = _extIn(w.vnavAlt, -1e5, 1e5); if (va != null) o.vnavAlt = va;
  const vo = _extIn(w.vnavOfs, -1e4, 1e4); if (vo != null) o.vnavOfs = vo;
  if (w.arc && typeof w.arc === 'object') {
    const c = extLatLon(w.arc.clat, w.arc.clon);
    if (c && (w.arc.dir === 'L' || w.arc.dir === 'R')) {
      o.arc = { clat: c[0], clon: c[1], dir: w.arc.dir };
      const r = _extIn(w.arc.r, 0, 100); if (r != null) o.arc.r = r;
    }
  }
  if (w.hold && typeof w.hold === 'object') {
    const hc = _extIn(w.hold.crs, 0, 360), hv = _extIn(w.hold.legVal, 0.1, 999);
    if (hc != null && hv != null && (w.hold.dir === 'L' || w.hold.dir === 'R'))
      o.hold = { dir: w.hold.dir, crs: hc, legType: w.hold.legType === 'DIST' ? 'DIST' : 'TIME', legVal: hv };
  }
  return o;
}
// 웨이포인트 목록 — 엉터리는 빼고, 너무 길면 자른다
function extWps(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (let i = 0; i < list.length && out.length < EXT_WPS_MAX; i++) { const w = extWp(list[i], out.length); if (w) out.push(w); }
  return out;
}

async function fplLibSaveCurrent() {
  if (!S.wps.length) { uiToast('저장할 비행계획이 없습니다', 'warn'); return; }
  const lib = fplLib();
  const def = _fplDefaultName(S.wps);
  const name = await uiPrompt('이 비행계획의 이름', def, { okText: '저장' });
  if (name === null) return;
  const nm = name.trim() || def;
  const same = lib.findIndex(p => p.name === nm);
  const rec = { id: Date.now(), name: nm, saved: Date.now(), wps: _fplClone(S.wps) };
  if (same >= 0) {
    if (!(await uiConfirm(`'${nm}' 이(가) 이미 있습니다. 덮어쓸까요?`, { okText: '덮어쓰기' }))) return;
    rec.id = lib[same].id;
    lib[same] = rec;
  } else lib.unshift(rec);
  if (_fplLibSave(lib)) uiToast(`📂 '${nm}' 저장 (${rec.wps.length} WPT)`);
  fpRender();
}
function _fplLibFind(id) { const lib = fplLib(); const i = lib.findIndex(p => p.id === id); return { lib, i, p: lib[i] }; }

async function fplLibLoad(id) {
  const { p } = _fplLibFind(id);
  if (!p || !_fplValidWps(p.wps)) { uiAlert('불러올 수 없는 계획입니다.'); return; }
  if (S.wps.length && !(await uiConfirm(`지금 비행계획(${S.wps.length} WPT)을 '${p.name}' 으로 바꿀까요?`, { okText: '바꾸기' }))) return;
  S.wps = _fplClone(p.wps);
  S.awp = -1; S.fwp = -1; S.dtoLive = false;
  try { suspOn = false; updateSuspBtn(); } catch (e) { _swallow(e); }
  fpMode = 'LIST';
  selectWP(0);
  try { _fpOriginMoveAircraft(S.wps[0]); } catch (e) { _swallow(e); }
  uiToast(`📂 '${p.name}' 불러옴`);
}
async function fplLibRename(id) {
  const { lib, i, p } = _fplLibFind(id);
  if (!p) return;
  const name = await uiPrompt('새 이름', p.name, { okText: '바꾸기' });
  if (name === null || !name.trim()) return;
  lib[i].name = name.trim();
  _fplLibSave(lib); fpRender();
}
function fplLibDelete(id) {
  const { lib, i, p } = _fplLibFind(id);
  if (!p) return;
  const before = JSON.stringify(lib);
  lib.splice(i, 1);
  _fplLibSave(lib); fpRender();
  uiUndoToast(`'${p.name}' 을(를) 지웠습니다`, () => { appStore.setStr(FPL_LIB_KEY, before); fpRender(); });
}
// PLAN 의 ✕ 비우기 — 지상에서는 확인 없이 지우되 6초 동안 되돌릴 수 있다.
// 날고 있을 때(GPS · 지상속도 30kt 넘음)나 D→ 로 가는 중이면 먼저 묻는다 — 지점 하나를
// 지울 때도 묻는데, 계획 전체를 손 한 번에 날리는 쪽이 덜 지켜졌다.
function fpClearInFlight() {
  let gs = 0;
  try { gs = _flGsKt(); } catch (e) { _swallow(e); }
  return typeof gpsMode !== 'undefined' && !!gpsMode && gs > 30;
}
async function fpClearUndo() {
  if (!S.wps.length) return;
  const air = fpClearInFlight(), dto = !!S.dtoLive;
  if (air || dto) {
    const why = air && dto ? '비행 중이고 D→ 로 가는 중입니다' : air ? '비행 중입니다' : 'D→ 로 가는 중입니다';
    const ok = await uiConfirm(`${why}.\n비행계획(${S.wps.length} WPT)을 모두 지울까요?`, { okText: '모두 지우기', cancelText: '그대로', danger: true });
    if (!ok || !S.wps.length) return;
  }
  // 되돌릴 때 항법 상태까지 그대로 — 가던 지점 · 구간 · D→(와 건 자리) · SUSP
  const snap = { wps: JSON.parse(JSON.stringify(S.wps)), awp: S.awp, fwp: S.fwp, dtoLive: !!S.dtoLive, crs: S.crs,
    susp: typeof suspOn !== 'undefined' ? suspOn : false,
    dtoOrigin: typeof _dtoOrigin !== 'undefined' && _dtoOrigin ? Object.assign({}, _dtoOrigin) : null };
  clearFP();
  uiUndoToast(`비행계획(${snap.wps.length} WPT)을 지웠습니다`, () => {
    S.wps = snap.wps; fpMode = 'LIST';
    S.awp = snap.awp >= 0 && snap.awp < S.wps.length ? snap.awp : (S.wps.length ? 0 : -1);
    S.fwp = snap.fwp < S.wps.length ? snap.fwp : -1;
    S.dtoLive = snap.dtoLive;
    if (Number.isFinite(snap.crs)) S.crs = snap.crs;
    try { suspOn = snap.susp; updateSuspBtn(); } catch (e) { _swallow(e); }
    try { if (typeof _dtoOrigin !== 'undefined') _dtoOrigin = snap.dtoOrigin; } catch (e) { _swallow(e); }
    try { updateWpMarkers(); updateNav(); _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  });
}
function fplLibJson(plans) {
  return JSON.stringify({ type: 'navaid-fpl', v: 1, exported: new Date().toISOString(),
    plans: plans.map(p => ({ name: p.name, saved: p.saved, wps: p.wps })) }, null, 1);
}
function fplLibGpx(p) { return gpxDoc(gpxRte(p.name, p.wps)); }
function fplLibExport(id, fmt) {
  const lib = fplLib();
  const list = id == null ? lib : lib.filter(p => p.id === id);
  if (!list.length) { uiToast('내보낼 계획이 없습니다', 'warn'); return; }
  if (fmt === 'gpx' && list.length === 1) {
    _trkDownload(`fpl_${_lbSafeName(list[0].name)}.gpx`, fplLibGpx(list[0]), 'application/gpx+xml');
    return;
  }
  const name = id != null ? `fpl_${_lbSafeName(list[0].name)}.json` : `fpl_library_${_lbFileStamp(Date.now())}.json`;
  _trkDownload(name, fplLibJson(list), 'application/json');
}
// 가져온 글 → [{name, wps}] (형식이 맞지 않으면 빈 배열)
function fplParseImport(text, fname) {
  const out = [];
  const t = String(text || '').trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    let j = null; try { j = JSON.parse(t); } catch (e) { _swallow(e); }
    const plans = j && (Array.isArray(j) ? j : Array.isArray(j.plans) ? j.plans : (j.wps ? [j] : []));
    (plans || []).forEach((p, k) => {
      if (!p || !_fplValidWps(p.wps)) return;
      const wps = extWps(p.wps);                 // 아는 칸만 · 글자 거르기(바깥 파일)
      if (!wps.length) return;
      out.push({ name: extName(p.name, _fplDefaultName(wps)), wps });
    });
    return out;
  }
  if (/<gpx[\s>]/i.test(t)) {
    const g = gpxRead(t);   // 10-notam
    const grab = pts => extWps(pts.filter(Boolean).map(p => ({ ident: p.name, lat: p.lat, lon: p.lon })));
    g.rtes.forEach(r => {
      const wps = grab(r.pts);
      if (wps.length) out.push({ name: extName(r.name, _fplDefaultName(wps)), wps });
    });
    if (!out.length) {
      const wps = grab(g.wpts);
      if (wps.length) out.push({ name: extName(String(fname || '').replace(/\.[^.]+$/, ''), _fplDefaultName(wps)), wps });
    }
  }
  return out;
}
function fplLibImport() {
  pickTextFile((text, fname) => {
    const got = fplParseImport(text, fname);
    if (!got.length) { uiAlert('비행계획을 찾지 못했습니다.\nJSON(이 앱에서 내보낸 것) 또는 GPX(경로·지점)를 골라 주세요.'); return; }
    const lib = fplLib();
    const now = Date.now();
    got.forEach((p, k) => lib.unshift({ id: now + k, name: p.name, saved: now, wps: p.wps }));
    if (_fplLibSave(lib)) uiToast(`📂 ${got.length}개 계획을 가져왔습니다`);
    fpRender();
  });
}

function fpRenderLib(area, title, footer) {
  title.textContent = '비행계획 보관함';
  const lib = fplLib();
  const KIND = { '#00e5ff': 'primary', '#ff8a80': 'danger', '#8bc34a': 'ok' };
  const B = (attrs, label, col) => `<button class="ui-btn block sm ${KIND[col] || ''}${col === '#556' ? ' off' : ''}" ${attrs}>${label}</button>`;
  let h = `<div class="fpl-lib">` +
    `<div class="fpl-lib-top">` +
      B(act('fplLibSaveCurrent'), `💾 지금 계획 저장${S.wps.length ? ` (${S.wps.length})` : ''}`, S.wps.length ? '#00e5ff' : '#556') +
      B(act('fplLibImport'), '⤓ 가져오기', '#8bc34a') +
      (lib.length ? B(act('fplLibExport', null, 'json'), '⤒ 모두 내보내기', '#8ac6ff') : '') +
    `</div>`;
  if (!lib.length) {
    h += `<div class="ui-empty" style="padding:20px 6px;"><div class="ui-empty-ic">📂</div><div class="ui-empty-t">보관한 비행계획이 없습니다</div>` +
      `<div class="ui-empty-d">계획을 짠 뒤 <b>💾 지금 계획 저장</b> 을 누르면 이름을 붙여 둡니다.<br>다른 기기에서 내보낸 JSON·GPX 는 <b>⤓ 가져오기</b> 로.</div></div>`;
  } else {
    h += lib.map(p => {
      const ok = _fplValidWps(p.wps);
      const route = ok ? p.wps.map(w => w.ident).join(' · ') : '(손상된 계획)';
      return `<div class="fpl-lib-row">` +
        `<div class="fpl-lib-name">${escHtml(p.name)}</div>` +
        `<div class="fpl-lib-meta">${ok ? p.wps.length : 0} WPT · ${ok ? uDist(fplTotalNM(p.wps)) : '-'} · ${_lbDate(p.saved || p.id)}</div>` +
        `<div class="fpl-lib-route">${escHtml(route)}</div>` +
        `<div class="fpl-lib-btns">` +
          B(act('fplLibLoad', p.id), '불러오기', '#00e5ff') +
          B(act('fplLibRename', p.id), '이름', '#cdd6df') +
          B(act('fplLibExport', p.id, 'json'), 'JSON', '#8ac6ff') +
          B(act('fplLibExport', p.id, 'gpx'), 'GPX', '#8bc34a') +
          B(act('fplLibShare', p.id), '공유', '#8ac6ff') +
          B(act('fplLibDelete', p.id), '지우기', '#ff8a80') +
        `</div></div>`;
    }).join('');
  }
  area.innerHTML = h + `</div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP List</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>↩</span>뒤로</div>`;
}

// ──────────────────────────────────────────────────────────────────
//  ✈ 비행 기록 · 다시 보기
// ──────────────────────────────────────────────────────────────────
// REC 를 끝내면 항적을 기기(IndexedDB)에 저장한다 — 종전처럼 '지금 GPX 로
// 저장하지 않으면 사라짐' 이 아니다. 최근 500회까지 둔다(가득 차 가면 내보내라고 알린다). 지도에서 시간 막대로
// 다시 볼 수 있고(재생·배속·되감기), 그 순간의 고도·지상속도·항적을 읽는다.
const FLOG_DB = 'navaid-logbook', FLOG_STORE = 'flights', FLOG_KEEP = 500;
// 이만큼 차면 '내보내 두라' 고 알린다 — 종전(30회)에는 말없이 오래된 기록을 지웠다
const FLOG_WARN = 450;
const FLOG_LS_KEY = 'flightLogLS';     // IndexedDB 를 못 쓰는 브라우저(사생활 보호 창 등)
let _flogDb = null;
function _flogOpen() {
  if (_flogDb) return Promise.resolve(_flogDb);
  return new Promise((res, rej) => {
    try {
      const req = indexedDB.open(appDbName(FLOG_DB), 1);
      req.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains(FLOG_STORE)) db.createObjectStore(FLOG_STORE, { keyPath: 'id' }); };
      req.onsuccess = e => { _flogDb = idbWatch(e.target.result, () => { _flogDb = null; }); res(_flogDb); };
      req.onerror = e => rej(e.target.error);
    } catch (e) { rej(e); }
  });
}
function _flogTx(mode, fn) {
  return _flogOpen().then(db => new Promise((res, rej) => {
    const tx = db.transaction(FLOG_STORE, mode);
    const st = tx.objectStore(FLOG_STORE);
    let out;
    const r = fn(st);
    if (r) r.onsuccess = e => { out = e.target.result; };
    tx.oncomplete = () => res(out);
    tx.onerror = e => rej(e.target.error);
    tx.onabort = e => rej(e.target.error);
  }));
}
function _flogLsAll() { try { const a = appStore.get(FLOG_LS_KEY, []); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function _flogLsPut(f) {
  const a = _flogLsAll().filter(x => x.id !== f.id);
  a.unshift(f);
  while (a.length > 5) a.pop();
  appStore.set(FLOG_LS_KEY, a);
}
async function flogAll() {
  let list = [];
  try { list = (await _flogTx('readonly', st => st.getAll())) || []; }
  catch (e) { _swallow(e); }
  const ls = _flogLsAll();
  ls.forEach(f => { if (!list.some(x => x.id === f.id)) list.push(f); });
  return list.sort((a, b) => b.start - a.start);
}
// 기록 번호만(새것부터) — 기록 번호(id)는 시작 시각이다(flogMake). 몇 개인지 · 가장 새것 · 오래된 것을
// 고를 때 점까지 담긴 기록 전부(최대 500회)를 읽지 않는다
async function _flogIds() {
  let ids = [];
  try { ids = (await _flogTx('readonly', st => st.getAllKeys())) || []; } catch (e) { _swallow(e); }
  _flogLsAll().forEach(f => { if (!ids.includes(f.id)) ids.push(f.id); });
  return ids.sort((a, b) => b - a);
}
// 가장 최근 기록 하나(비행 종료 요약 · 23-logpdf)
async function flogLatest() {
  const ids = await _flogIds();
  return ids.length ? flogGet(ids[0]) : null;
}
async function flogGet(id) {
  try { const f = await _flogTx('readonly', st => st.get(id)); if (f) return f; } catch (e) { _swallow(e); }
  return _flogLsAll().find(f => f.id === id) || null;
}
async function flogPut(f) {
  try { await _flogTx('readwrite', st => st.put(f)); }
  catch (e) { _swallow(e); _flogLsPut(f); }
  // 오래된 기록 정리 — 방금 넣은 것은 지우지 않는다(옛 날짜의 GPX 를 가져오면 시각순으로
  // 맨 뒤라, 종전에는 가져오자마자 지워졌다). 지울 때 · 가득 차 갈 때는 말한다.
  try {
    const all = await _flogIds();
    const others = all.filter(id => id !== f.id);
    const old = others.slice(Math.max(0, FLOG_KEEP - 1));
    for (const id of old) await flogDelete(id);
    if (old.length) uiToast(`비행 기록이 ${FLOG_KEEP}개를 넘어 가장 오래된 ${old.length}개를 지웠습니다 — 남길 기록은 GPX · CSV 로 내보내 두십시오`, 'warn', 8000);
    else if (all.length >= FLOG_WARN) uiToast(`비행 기록 ${all.length}/${FLOG_KEEP}개 — 가득 차면 오래된 것부터 지워집니다. CSV · GPX 로 내보내 두십시오`, 'warn', 6000);
  } catch (e) { _swallow(e); }
}
async function flogDelete(id) {
  try { await _flogTx('readwrite', st => st.delete(id)); } catch (e) { _swallow(e); }
  appStore.set(FLOG_LS_KEY, _flogLsAll().filter(f => f.id !== id));
}

// 점 목록([{lat,lon,altM,t}]) → 저장할 기록 하나
function flogMake(pts, name) {
  const P = pts.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  let dist = 0, maxAlt = -Infinity, maxGs = 0;
  for (let i = 0; i < P.length; i++) {
    if (Number.isFinite(P[i].altM)) maxAlt = Math.max(maxAlt, P[i].altM / 0.3048);
    if (i) {
      const d = distance(P[i - 1].lat, P[i - 1].lon, P[i].lat, P[i].lon);
      const dtH = (P[i].t - P[i - 1].t) / 3600000;
      if (dtH > 0 && P[i].t - P[i - 1].t <= TRK_GAP_MS) { dist += d; maxGs = Math.max(maxGs, d / dtH); }
    }
  }
  const start = P.length ? P[0].t : Date.now(), end = P.length ? P[P.length - 1].t : start;
  return {
    id: start, name: name || _lbDateTime(start), start, end, n: P.length,
    distNM: +dist.toFixed(2), maxAltFt: Number.isFinite(maxAlt) ? Math.round(maxAlt) : null,
    pts: P.map(p => [+p.lat.toFixed(6), +p.lon.toFixed(6), Number.isFinite(p.altM) ? +p.altM.toFixed(1) : null, p.t]),
  };
}
const _flogPts = f => f.pts.map(a => ({ lat: a[0], lon: a[1], altM: a[2] == null ? 0 : a[2], t: a[3] }));

// REC 종료 때 부른다(10-tools.js _trkStop) — 저장한 기록을 돌려준다
async function flightLogSave(pts) {
  if (!pts || pts.length < 2) return null;
  const f = flogMake(pts);
  await flogPut(f);
  return f;
}

function renderFlightLogScreen(container, footer, title) {
  title.innerText = '비행 기록';
  const KIND = { '#00e5ff': 'primary', '#ff8a80': 'danger' };
  const btn = (attrs, label, col) => `<div ${attrs} class="ui-btn block sm ${KIND[col] || ''}">${label}</div>`;
  container.innerHTML =
    `<div style="display:flex;gap:5px;margin-bottom:6px;">` +
      btn(act('flogImport'), '⤓ GPX 가져오기', '#8bc34a') +
      btn(act('flogExportCsv'), '📊 CSV', '#8bc34a') +
      btn(act('switchMode', 'TRACKPOINT'), '↩ 포인트·트랙', '#8ac6ff') +
    `</div>` +
    `<div style="color:#4a5563;font-size:10px;line-height:1.4;margin-bottom:4px;">비행 종료(녹화 끝) 때 여기에 저장됩니다(최근 ${FLOG_KEEP}회). ▶ 를 누르면 지도에서 다시 봅니다.</div>` +
    `<div id="flog-list" style="color:#567;font-size:10px;padding:6px 2px;">불러오는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('TRACKPOINT')");
  flogAll().then(list => {
    const el = document.getElementById('flog-list');
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="ui-empty" style="padding:20px 6px;"><div class="ui-empty-ic">✈</div><div class="ui-empty-t">저장된 비행 기록이 없습니다</div>` +
        `<div class="ui-empty-d"><b>비행 시작</b>(지도 ⋯ 더 보기 · PFD)으로 녹화하고 <b>비행 종료</b>하면 여기에 남습니다.<br>시각이 담긴 GPX 항적도 가져와 다시 볼 수 있습니다.</div></div>`;
      return;
    }
    const full = list.length >= FLOG_WARN
      ? `<div class="flog-full" style="border:1px solid #b4632a;background:#2a1a08;color:#ffcc80;border-radius:5px;padding:7px 8px;margin-bottom:6px;font-size:11px;line-height:1.4;">` +
        `비행 기록 ${list.length}/${FLOG_KEEP}개 — 가득 차면 가장 오래된 기록부터 지워집니다. 남길 기록은 <b>CSV</b> · <b>GPX</b> 로 내보내 두십시오.</div>` : '';
    // 날짜마다 머리줄(새 날짜부터) — 그날 몇 번 · 모두 몇 시간
    const dayN = {}, dayMs = {};
    list.forEach(f => { const d = _lbDate(f.start); dayN[d] = (dayN[d] || 0) + 1; dayMs[d] = (dayMs[d] || 0) + Math.max(0, f.end - f.start); });
    const WD = ['일', '월', '화', '수', '목', '금', '토'];
    let lastDay = '';
    el.innerHTML = full + (typeof flogStatsHtml === 'function' ? flogStatsHtml(list) : '') + list.map(f => {
      const dur = _lbHms(f.end - f.start), day = _lbDate(f.start);
      const head = day !== lastDay
        ? `<div class="flog-day" data-day="${day}" style="display:flex;align-items:baseline;gap:6px;color:#8ac6ff;font-size:11px;font-weight:bold;margin:${lastDay ? 10 : 2}px 2px 4px;border-bottom:1px solid #1e2c3a;padding-bottom:2px;">` +
          `${day} (${WD[new Date(f.start).getDay()]})<span style="color:#6b7a88;font-weight:normal;font-size:10px;">${dayN[day]}회 · ${_lbHms(dayMs[day])}</span></div>` : '';
      lastDay = day;
      return head + `<div style="border:1px solid #1e2c3a;border-radius:5px;padding:7px 8px;margin-bottom:6px;background:#0a1116;">` +
        `<div style="color:#cdd6df;font-size:12px;font-weight:bold;">${escHtml(f.name)}</div>` +
        `<div style="color:#7f8c99;font-size:10px;margin:2px 0 5px;">${_lbDateTime(f.start)} · ${dur} · ${uDist(f.distNM)}` +
          `${f.maxAltFt != null ? ` · 최고 ${uAlt(f.maxAltFt)}` : ''} · ${f.n}점</div>` +
        `<div style="display:flex;gap:4px;">` +
          btn(act('replayOpen', f.id), '▶ 다시 보기', '#00e5ff') +
          btn(act('flogExport', f.id), 'GPX', '#8bc34a') +
          btn(act('flogRename', f.id), '이름', '#cdd6df') +
          btn(act('flogDeleteAsk', f.id), '지우기', '#ff8a80') +
        `</div></div>`;
    }).join('');
  }).catch(_swallow);
}
CDU_SCREENS.FLIGHTLOG = renderFlightLogScreen;

async function flogExport(id) {
  const f = await flogGet(id); if (!f) return;
  _trkDownload(`track_${_lbFileStamp(f.start)}.gpx`, _trkToGpx(_flogPts(f)), 'application/gpx+xml');
}
async function flogRename(id) {
  const f = await flogGet(id); if (!f) return;
  const nm = await uiPrompt('비행 기록 이름', f.name, { okText: '바꾸기' });
  if (nm === null || !nm.trim()) return;
  f.name = nm.trim();
  await flogPut(f);
  switchMode('FLIGHTLOG');
}
async function flogDeleteAsk(id) {
  const f = await flogGet(id); if (!f) return;
  await flogDelete(id);
  switchMode('FLIGHTLOG');
  uiUndoToast(`'${f.name}' 기록을 지웠습니다`, async () => {
    await flogPut(f);
    if (window.currentMode === 'FLIGHTLOG') switchMode('FLIGHTLOG');
  });
}
// 다른 기기·앱의 GPX 항적 — 시각(time)이 있어야 다시 볼 수 있다
function flogParseGpx(text) {
  const pts = [];
  gpxRead(String(text || '')).trks.forEach(k => k.pts.forEach(p => {   // 10-notam
    if (p.t != null) pts.push({ lat: p.lat, lon: p.lon, altM: p.altM != null ? p.altM : 0, t: p.t });
  }));
  return pts;
}
// ── 큰 GPX 항적 나눠 읽기 ──
// 100MB 넘는 기록기 파일도 읽는다 — 글 하나로 다 읽어 XML 나무를 세우면 폰 메모리가 모자라 멈춘다.
// 4MB 씩 잘라 읽으며(UTF-8 글자가 잘리지 않게 이어서 푼다) <trkpt> 만 골라 위치 · 고도 · 시각을 뽑는다.
// 조각 끝에 걸린 반쪽 trkpt 는 다음 조각에 붙여 다시 본다.
const GPX_STREAM_MAXB = 300 * 1024 * 1024;
let GPX_STREAM_CHUNK = 4 * 1024 * 1024;
const _gsPtRe = /<(?:[\w-]+:)?trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?trkpt\s*>)/g;
const _gsStartRe = /<(?:[\w-]+:)?trkpt\b/;
// 점마다 새로 만들지 않게 미리 — 수십만 점을 본다
const _gsRe = {
  lat: /\blat\s*=\s*["']\s*([^"']+)/, lon: /\blon\s*=\s*["']\s*([^"']+)/,
  ele: /<(?:[\w-]+:)?ele\b[^>]*>\s*([^<]*)/, time: /<(?:[\w-]+:)?time\b[^>]*>\s*([^<]*)/,
};
const _gsAttr = (s, k) => { const m = _gsRe[k].exec(s); return m ? parseFloat(m[1]) : NaN; };
const _gsTag = (s, k) => { const m = _gsRe[k].exec(s); return m ? m[1].trim() : ''; };
async function gpxStreamTrkpts(file, onProg) {
  const dec = new TextDecoder('utf-8'), out = [], size = file.size;
  let carry = '';
  for (let pos = 0; pos < size; pos += GPX_STREAM_CHUNK) {
    const buf = await file.slice(pos, Math.min(size, pos + GPX_STREAM_CHUNK)).arrayBuffer();
    const s = carry + dec.decode(buf, { stream: pos + GPX_STREAM_CHUNK < size });
    _gsPtRe.lastIndex = 0;
    let m, end = 0;
    while ((m = _gsPtRe.exec(s))) {
      end = _gsPtRe.lastIndex;
      const lat = _gsAttr(m[1], 'lat'), lon = _gsAttr(m[1], 'lon');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const o = { lat, lon }, body = m[2] || '';
      if (body) {
        const ele = parseFloat(_gsTag(body, 'ele'));
        if (Number.isFinite(ele)) o.altM = ele;
        const tm = _gsTag(body, 'time');
        if (tm) { const ms = Date.parse(tm); if (Number.isFinite(ms)) o.t = ms; }
      }
      out.push(o);
    }
    // 남은 꼬리 — 반쪽 trkpt 가 있으면 거기부터, 없으면 끝 몇 글자만(태그 이름이 잘렸을 수 있다)
    const rest = s.slice(end), k = rest.search(_gsStartRe);
    carry = k >= 0 ? rest.slice(k) : rest.slice(-64);
    if (onProg) onProg(Math.min(1, (pos + GPX_STREAM_CHUNK) / size), out.length);
  }
  return out;
}
// 진행을 알리는 알림 하나(글만 바꾼다) — 끝나면 닫는다
function _bigReadToast(file) {
  const mb = (file.size / 1048576).toFixed(0);
  const t = uiToast(`📂 ${mb}MB 파일 읽는 중…`, '', 600000);
  return {
    prog: (k, n) => { if (t) t.textContent = `📂 ${mb}MB 파일 읽는 중… ${Math.round(k * 100)}% · ${n.toLocaleString()}점`; },
    done: () => { try { if (t) t.click(); } catch (e) { _swallow(e); } },
  };
}
// 시각이 담긴 GPX 항적 점 — 작으면 종전처럼 글로, 크면 나눠 읽는다. 너무 크면 null
async function flogReadFilePts(file) {
  if (file.size > GPX_STREAM_MAXB) { uiAlert(`파일이 너무 큽니다(${(file.size / 1048576).toFixed(0)}MB) — ${GPX_STREAM_MAXB / 1048576}MB 까지 읽습니다.`); return null; }
  const ui = _bigReadToast(file);
  try { return await gpxStreamTrkpts(file, ui.prog); }
  catch (e) { _swallow(e); uiAlert('파일을 읽지 못했습니다 — 다시 골라 보세요.'); return null; }
  finally { ui.done(); }
}

// 한 파일에 여러 날의 항적이 들어 있으면 날짜(이 기기 시각)마다 기록 하나로 나눈다.
// 자정을 넘긴 비행이 둘로 갈리지 않게, 먼저 오래(FLOG_SPLIT_GAP_MS) 끊긴 곳에서 비행 단위로 자르고
// 그 비행이 시작한 날짜로 묶는다. 같은 날의 여러 비행은 한 기록(사이는 끊긴 구간 — 다시 보기에서 잇지 않는다).
const FLOG_SPLIT_GAP_MS = 60 * 60 * 1000;
function flogSplitByDate(pts) {
  const P = pts.filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  const days = [];
  let cur = null;
  for (let i = 0; i < P.length; i++) {
    const newFlight = !i || P[i].t - P[i - 1].t > FLOG_SPLIT_GAP_MS;
    if (newFlight) {
      const day = _lbDate(P[i].t);
      if (!cur || cur.day !== day) { cur = { day, pts: [] }; days.push(cur); }
    }
    cur.pts.push(P[i]);
  }
  return days.filter(d => d.pts.length >= 2);
}
function flogImport() {
  pickFile(async file => {
    const fname = file.name;
    const raw = await flogReadFilePts(file);
    if (!raw) return;
    const pts = raw.filter(p => p.t != null).map(p => ({ lat: p.lat, lon: p.lon, altM: p.altM != null ? p.altM : 0, t: p.t }));
    const days = pts.length >= 2 ? flogSplitByDate(pts) : [];
    if (!days.length) { uiAlert('시각이 담긴 항적(GPX trkpt + time)을 찾지 못했습니다.'); return; }
    const base = String(fname || '').replace(/\.[^.]+$/, '');
    let n = 0;
    for (const d of days) {
      // 여러 날이면 이름에 날짜를 붙인다(하루뿐이면 종전처럼 파일 이름)
      const f = flogMake(d.pts, days.length > 1 ? `${base || '가져온 비행'} · ${d.day}` : (base || undefined));
      await flogPut(f);
      n += f.n;
    }
    uiToast(days.length > 1 ? `✈ 비행 기록 ${days.length}일치를 날짜별로 가져옴 (${days[0].day} ~ ${days[days.length - 1].day} · ${n}점)` : `✈ 비행 기록 가져옴 (${n}점)`, '', days.length > 1 ? 6000 : undefined);
    switchMode('FLIGHTLOG');
  });
}

// ── 다시 보기(지도 위 재생 막대) ──────────────────────────────────
const REPLAY_SPEEDS = [1, 10, 30, 60, 120];
const RP = { f: null, pts: null, t: 0, playing: false, speed: 30, follow: true, timer: null,
             line: null, mark: null, lastWall: 0 };

// 시각 t 의 자리 — 앞뒤 점 사이를 시간 비율로 잇는다. 끊긴 구간(화면 밖에 있던 때)은 잇지 않는다.
function replayStateAt(pts, t) {
  if (!pts || !pts.length) return null;
  if (t <= pts[0].t) t = pts[0].t;
  if (t >= pts[pts.length - 1].t) t = pts[pts.length - 1].t;
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t <= t) lo = m; else hi = m; }
  const a = pts[lo], b = pts[Math.min(hi, pts.length - 1)];
  const span = b.t - a.t;
  const gap = span > TRK_GAP_MS;
  const k = span > 0 && !gap ? (t - a.t) / span : 0;
  const lat = a.lat + (b.lat - a.lat) * k, lon = a.lon + (b.lon - a.lon) * k;
  const altFt = ((a.altM || 0) + ((b.altM || 0) - (a.altM || 0)) * k) / 0.3048;
  // 속도·항적은 둘레 몇 점(±10초)을 보고 낸다 — 2초 간격 점 하나로는 들쭉날쭉하다
  let i0 = lo, i1 = Math.min(hi, pts.length - 1);
  while (i0 > 0 && t - pts[i0 - 1].t <= 10000 && pts[i0].t - pts[i0 - 1].t <= TRK_GAP_MS) i0--;
  while (i1 < pts.length - 1 && pts[i1 + 1].t - t <= 10000 && pts[i1 + 1].t - pts[i1].t <= TRK_GAP_MS) i1++;
  let gs = null, trk = null;
  const P0 = pts[i0], P1 = pts[i1];
  if (i1 > i0 && P1.t > P0.t && !gap) {
    const d = distance(P0.lat, P0.lon, P1.lat, P1.lon);
    gs = d / ((P1.t - P0.t) / 3600000);
    if (d > 0.005) trk = bearing(P0.lat, P0.lon, P1.lat, P1.lon);
  }
  return { lat, lon, altFt, gs, trk, gap, t };
}

function _replayIcon(trk) {
  const rot = Number.isFinite(trk) ? trk : 0;
  return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html:
    `<div style="width:26px;height:26px;transform:rotate(${rot.toFixed(0)}deg);">` +
    `<svg width="26" height="26" viewBox="0 0 26 26"><polygon points="13,2 21,22 13,17 5,22" fill="#ffb300" stroke="#fff" stroke-width="1.6"/></svg></div>` });
}
function _replayBar() {
  let bar = document.getElementById('replay-bar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'replay-bar';
  bar.innerHTML =
    `<div class="rp-row">` +
      `<button class="rp-b" id="rp-play" data-act="replayPlayPause">▶</button>` +
      `<button class="rp-b" id="rp-speed" data-act="replaySpeedNext">×30</button>` +
      `<input id="rp-slider" type="range" min="0" max="1000" value="0" step="1">` +
      `<button class="rp-b" id="rp-follow" data-act="replayFollowToggle" title="항공기 따라가기">⌖</button>` +
      `<button class="rp-b" id="rp-3d" data-act="replay3d" title="3D 로 보기">3D</button>` +
      `<button class="rp-b" data-act="replayClose" title="닫기">✕</button>` +
    `</div>` +
    `<canvas id="rp-graph" height="56" aria-label="고도 · 속도 그래프 — 누르면 그 시각으로"></canvas>` +
    `<div class="rp-read" id="rp-read"></div>`;
  document.getElementById('map-wrap').appendChild(bar);
  const sl = bar.querySelector('#rp-slider');
  sl.addEventListener('input', () => {
    if (!RP.pts) return;
    const a = RP.pts[0].t, b = RP.pts[RP.pts.length - 1].t;
    RP.t = a + (b - a) * (sl.value / 1000);
    _replayRender(true);
  });
  // 그래프를 누르거나 끌면 그 시각으로
  const gr = bar.querySelector('#rp-graph');
  const seek = e => {
    if (!RP.pts) return;
    const r = gr.getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    const a = RP.pts[0].t, b = RP.pts[RP.pts.length - 1].t;
    RP.t = a + (b - a) * k;
    _replayRender();
  };
  gr.addEventListener('pointerdown', e => { e.preventDefault(); gr.setPointerCapture && gr.setPointerCapture(e.pointerId); RP.drag = true; seek(e); });
  gr.addEventListener('pointermove', e => { if (RP.drag) seek(e); });
  gr.addEventListener('pointerup', () => { RP.drag = false; });
  gr.addEventListener('pointercancel', () => { RP.drag = false; });
  // 지도 위 단추라 Leaflet 이 끌기·두 번 누르기를 가로채지 않게
  try { L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar); } catch (e) { _swallow(e); }
  // 지도의 data-act 위임이 없을 수 있다 — 여기서 직접 잇는다
  bar.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !bar.contains(el)) return;
    e.__actDone = true;
    const fn = APP_ACT[el.dataset.act];
    if (typeof fn === 'function') fn();
  });
  return bar;
}
function _replayRender(fromSlider) {
  if (!RP.pts) return;
  const st = replayStateAt(RP.pts, RP.t);
  if (!st) return;
  if (st.trk != null) RP.lastTrk = st.trk;
  RP.mark.setLatLng([st.lat, st.lon]);
  RP.mark.setIcon(_replayIcon(RP.lastTrk));
  if (RP.follow) { try { leafMap.panTo([st.lat, st.lon], { animate: false }); } catch (e) { _swallow(e); } }
  const a = RP.pts[0].t, b = RP.pts[RP.pts.length - 1].t;
  if (!fromSlider) { const sl = document.getElementById('rp-slider'); if (sl) sl.value = Math.round((RP.t - a) / Math.max(1, b - a) * 1000); }
  const d = new Date(st.t);
  const rd = document.getElementById('rp-read');
  if (rd) rd.innerHTML =
    `<b>${_lbP2(d.getHours())}:${_lbP2(d.getMinutes())}:${_lbP2(d.getSeconds())}</b>` +
    `<span>+${_lbHms(st.t - a)}</span>` +
    `<span>${uAlt(st.altFt)}</span>` +
    `<span>GS ${st.gs != null && !st.gap ? uSpd(st.gs) : '---'}</span>` +
    `<span>TRK ${RP.lastTrk != null && !st.gap ? brg3(toMag(RP.lastTrk)) + '°M' : '---'}</span>` +
    (st.gap ? `<span style="color:#ffab40;">끊긴 구간</span>` : '');
  RP.last = st;
  _replayGraphDraw();
  _replay3dSync(st);
}

// ── 고도 · 속도 그래프 ─────────────────────────────────────────────
// 고도는 채운 면(왼쪽 눈금), 속도는 선(오른쪽 눈금). 그림은 열 때 한 번 그려 두고, 재생 중에는 위치선만 덧그린다.
const RP_GRAPH_N = 240;
function replayProfile(pts, n = RP_GRAPH_N) {
  const a = pts[0].t, b = pts[pts.length - 1].t, out = [];
  for (let i = 0; i < n; i++) {
    const st = replayStateAt(pts, a + (b - a) * i / (n - 1));
    out.push({ t: st.t, alt: st.altFt, gs: st.gap ? null : st.gs, gap: st.gap });
  }
  const alts = out.map(o => o.alt), gss = out.map(o => o.gs).filter(v => v != null);
  return { pts: out, altMin: Math.min(...alts), altMax: Math.max(...alts), gsMax: gss.length ? Math.max(...gss) : 0 };
}
function _replayGraphBase() {
  const cv = document.getElementById('rp-graph');
  if (!cv || !RP.pts) return null;
  const w = Math.max(100, Math.round(cv.getBoundingClientRect().width || 300)), h = 56, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (RP.graph && RP.graph.w === w) return RP.graph;
  const pr = RP.prof || (RP.prof = replayProfile(RP.pts));
  const off = document.createElement('canvas'); off.width = w * dpr; off.height = h * dpr;
  const g = off.getContext('2d'); g.scale(dpr, dpr);
  const lo = Math.max(0, pr.altMin - 100), hi = Math.max(lo + 500, pr.altMax + 100);
  const X = i => i / (pr.pts.length - 1) * w, Ya = v => h - 4 - (v - lo) / (hi - lo) * (h - 14), Yg = v => h - 4 - v / Math.max(60, pr.gsMax * 1.1) * (h - 14);
  g.fillStyle = 'rgba(255,152,0,.22)'; g.strokeStyle = '#ff9800'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, h);
  pr.pts.forEach((p, i) => g.lineTo(X(i), Ya(p.alt)));
  g.lineTo(w, h); g.closePath(); g.fill();
  g.beginPath(); pr.pts.forEach((p, i) => i ? g.lineTo(X(i), Ya(p.alt)) : g.moveTo(0, Ya(p.alt))); g.stroke();
  g.strokeStyle = '#4fc3f7'; g.lineWidth = 1.2; g.beginPath();
  let pen = false;
  pr.pts.forEach((p, i) => { if (p.gs == null) { pen = false; return; } pen ? g.lineTo(X(i), Yg(p.gs)) : g.moveTo(X(i), Yg(p.gs)); pen = true; });
  g.stroke();
  g.font = '600 9px -apple-system,Segoe UI,Roboto,sans-serif'; g.textBaseline = 'top';
  g.fillStyle = '#ffcc80'; g.fillText(`고도 최고 ${uAlt(pr.altMax)}`, 4, 2);
  g.fillStyle = '#81d4fa'; g.textAlign = 'right'; g.fillText(`GS 최고 ${pr.gsMax ? uSpd(pr.gsMax) : '---'}`, w - 4, 2);
  RP.graph = { w, h, dpr, off };
  return RP.graph;
}
function _replayGraphDraw() {
  const cv = document.getElementById('rp-graph'), G = _replayGraphBase();
  if (!cv || !G) return;
  if (cv.width !== G.w * G.dpr) { cv.width = G.w * G.dpr; cv.height = G.h * G.dpr; }
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.drawImage(G.off, 0, 0);
  const a = RP.pts[0].t, b = RP.pts[RP.pts.length - 1].t, x = (RP.t - a) / Math.max(1, b - a) * G.w * G.dpr;
  c.fillStyle = '#ffffff'; c.fillRect(Math.round(x) - G.dpr, 0, 2 * G.dpr, cv.height);
  RP.graphX = x / G.dpr;
}

// ── 3D 로 다시 보기 ───────────────────────────────────────────────
// 3D 가 켜져 있으면 재생 위치에 주황 기체를 두고, 따라가기면 카메라가 진행 방향으로 뒤따른다
function replay3d() {
  if (!need3d(replay3d)) return;
  toggle3dMap();
  const b = document.getElementById('rp-3d'); if (b) b.classList.toggle('on', !!_view3dOn);
  setTimeout(() => { if (RP.pts) _replayRender(); }, 400);
}
function _replay3dSync(st) {
  if (typeof _view3dOn === 'undefined' || !_view3dOn || !_ml3d) { _replay3dDrop(); return; }
  try {
    if (!RP.mk3d) {
      const el = document.createElement('div');
      el.innerHTML = `<svg width="30" height="30" viewBox="0 0 26 26" class="rp3d-in"><polygon points="13,2 21,22 13,17 5,22" fill="#ffb300" stroke="#fff" stroke-width="1.6"/></svg>`;
      RP.mk3d = new maplibregl.Marker({ element: el, pitchAlignment: 'viewport', rotationAlignment: 'viewport' }).setLngLat([st.lon, st.lat]).addTo(_ml3d);
    }
    RP.mk3d.setLngLat([st.lon, st.lat]);
    const trk = RP.lastTrk != null ? RP.lastTrk : 0;
    if (RP.follow) _ml3d.jumpTo({ center: [st.lon, st.lat], bearing: trk });
    const inner = RP.mk3d.getElement().querySelector('.rp3d-in');
    if (inner) inner.style.transform = `rotate(${trk - _ml3d.getBearing()}deg)`;
  } catch (e) { _swallow(e); }
}
function _replay3dDrop() { if (RP.mk3d) { try { RP.mk3d.remove(); } catch (e) { _swallow(e); } RP.mk3d = null; } }
function _replayTick() {
  if (!RP.playing || !RP.pts) return;
  const now = performance.now();
  const dt = Math.min(1000, now - (RP.lastWall || now));
  RP.lastWall = now;
  const end = RP.pts[RP.pts.length - 1].t;
  RP.t = Math.min(end, RP.t + dt * RP.speed);
  // 끊긴 구간(화면 밖에 있던 몇 분~몇 시간)은 건너뛴다
  const st = replayStateAt(RP.pts, RP.t);
  if (st && st.gap) {
    const nx = RP.pts.find(p => p.t > RP.t);
    if (nx) RP.t = nx.t;
  }
  _replayRender();
  if (RP.t >= end) replayPause();
}
function replayPlay() {
  if (!RP.pts) return;
  if (RP.t >= RP.pts[RP.pts.length - 1].t) RP.t = RP.pts[0].t;   // 끝에서 누르면 처음부터
  RP.playing = true;
  RP.lastWall = performance.now();
  if (!RP.timer) RP.timer = setInterval(_replayTick, 100);
  const b = document.getElementById('rp-play'); if (b) b.textContent = '⏸';
}
function replayPause() {
  RP.playing = false;
  if (RP.timer) { clearInterval(RP.timer); RP.timer = null; }
  const b = document.getElementById('rp-play'); if (b) b.textContent = '▶';
}
function replayPlayPause() { RP.playing ? replayPause() : replayPlay(); }
function replaySpeedNext() {
  const i = REPLAY_SPEEDS.indexOf(RP.speed);
  RP.speed = REPLAY_SPEEDS[(i + 1) % REPLAY_SPEEDS.length];
  const b = document.getElementById('rp-speed'); if (b) b.textContent = '×' + RP.speed;
}
function replayFollowToggle() {
  RP.follow = !RP.follow;
  const b = document.getElementById('rp-follow'); if (b) b.classList.toggle('on', RP.follow);
  if (RP.follow) _replayRender();
}
async function replayOpen(idOrFlight) {
  const f = typeof idOrFlight === 'object' ? idOrFlight : await flogGet(idOrFlight);
  if (!f || !f.pts || f.pts.length < 2) { uiAlert('다시 볼 항적이 없습니다.'); return; }
  replayClose();
  RP.f = f;
  RP.pts = _flogPts(f);
  RP.t = RP.pts[0].t;
  RP.lastTrk = null; RP.prof = null; RP.graph = null;
  // 지나간 길 전체를 옅게, 구간별로(끊긴 곳은 잇지 않는다)
  RP.line = L.layerGroup(_trkSegments(RP.pts).map(seg =>
    L.polyline(seg.map(p => [p.lat, p.lon]), { color: '#ff9800', weight: 3, opacity: 0.8, interactive: false }))).addTo(leafMap);
  RP.mark = L.marker([RP.pts[0].lat, RP.pts[0].lon], { icon: _replayIcon(null), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(leafMap);
  try { setSolo('map'); } catch (e) { _swallow(e); }
  // 다시 보는 동안 지도가 내 비행기를 쫓아가면 재생 위치를 놓친다
  try { if (typeof followMode !== 'undefined' && followMode) toggleFollow(); } catch (e) { _swallow(e); }
  const bar = _replayBar();
  bar.classList.add('on');
  document.getElementById('rp-speed').textContent = '×' + RP.speed;
  document.getElementById('rp-follow').classList.toggle('on', RP.follow);
  setTimeout(() => {
    try { leafMap.fitBounds(L.latLngBounds(RP.pts.map(p => [p.lat, p.lon])), { padding: [30, 30], animate: false }); } catch (e) { _swallow(e); }
    _replayRender();
  }, 120);
  uiToast(`▶ ${f.name}`);
}
function replayClose() {
  replayPause();
  if (RP.line) { try { leafMap.removeLayer(RP.line); } catch (e) { _swallow(e); } RP.line = null; }
  if (RP.mark) { try { leafMap.removeLayer(RP.mark); } catch (e) { _swallow(e); } RP.mark = null; }
  _replay3dDrop();
  RP.f = null; RP.pts = null; RP.prof = null; RP.graph = null;
  const bar = document.getElementById('replay-bar');
  if (bar) bar.classList.remove('on');
}

appRegister({
  fpClearUndo, fpSetPlanKt, fplLibSaveCurrent, fplLibLoad, fplLibRename, fplLibDelete, fplLibExport, fplLibImport,
  flogImport, flogExport, flogRename, flogDeleteAsk,
  replayOpen, replayPlayPause, replaySpeedNext, replayFollowToggle, replayClose, replay3d,
});
