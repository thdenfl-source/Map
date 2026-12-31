// ══════════════════════════════════════════════════════════════════
//  13-trackpoint — CDU 'Track & Point' (포인트 · 트랙 저장과 지도 표시)
// ══════════════════════════════════════════════════════════════════
// 포인트도 트랙도 '폴더' 로 묶고, 폴더마다 지도에 그리는 모양을 정한다.
//   · 포인트 폴더: 기호 모양(이모지 · 원 · 네모 · 세모 · 마름모 · 별 · 핀 · 십자),
//                  색, 크기, 이름표(켬 · 끔 · 확대 시)
//   · 트랙 폴더:   선 색, 선 모양(실선 · 파선 · 점선 · 일점쇄선), 굵기,
//                  방향 화살표, 테두리(위성지도에서 잘 보이게), 지점 점
// 여러 폴더를 함께 띄워도 한눈에 갈리도록, 새 폴더는 앞 폴더와 다른 모양·색으로 시작한다.
//
// 저장(기기): tpFolders    = [{ name, icon?, mk?, pts:[{name,lat,lon,show?,icon?}] }]
//             tpTrkFolders = [{ name, st, trks:[{name, pts:[{ident,lat,lon}], show?}] }]
// (예전 tpTracks · trkColor 는 처음 열 때 '기본' 트랙 폴더로 옮긴다)

const TP_ICONS = ['📍','🔴','🔺','⭐','🚩','🏁','❌','⚓','🚁','🏥','⚠️','⛵','🔷','🟢','🟡','🟣'];
const TP_COLORS = ['#00e5ff', '#ff5252', '#ffd54f', '#00e07a', '#e040fb', '#ff9800', '#2979ff', '#c6ff00', '#ffffff', '#212121'];
const TP_SHAPES = [
  ['circle', '원'], ['square', '네모'], ['triangle', '세모'], ['diamond', '마름모'],
  ['star', '별'], ['pin', '핀'], ['plus', '십자'],
];
const TP_SIZES = { S: 14, M: 20, L: 28 };
const TP_LABELS = [['on', '켬'], ['auto', '확대 시'], ['off', '끔']];
const TP_LABEL_AUTO_Z = 10;           // '확대 시' 이름표가 나오는 줌
const TRK_DASHES = [['solid', '실선'], ['dash', '파선'], ['dot', '점선'], ['dashdot', '일점쇄선']];
const TRK_WEIGHTS = [2, 3, 4, 6];

// 예전 색 이름 → 버튼 종류(index.html .ui-btn)
const _BTN_KIND = { '#00e5ff': 'primary', '#ffcc44': 'warn', '#ff8a80': 'danger', '#ff8877': 'danger' };
const _btnKind = col => _BTN_KIND[col] || (col ? '' : 'primary');
function _tpLoad(key) { const v = appStore.get(key, []); return Array.isArray(v) ? v : []; }
function _tpSave(key, arr) {
  if (!appStore.set(key, arr)) uiAlert('저장 공간이 모자라 저장하지 못했습니다.\n이 기기 안 사본에는 남겼습니다 — 공간을 비운 뒤 앱을 다시 열면 되살립니다.\n(설정 → 저장 공간 · 백업 파일 저장)');
}
// 지우기 — 확인 창 대신 지우고 6초 동안 되돌릴 수 있게(저장된 글을 통째로 되살린다)
function _tpUndoable(key, msg) {
  let before = null; try { before = appStore.str(key); } catch (e) { _swallow(e); }
  return () => uiUndoToast(msg, () => {
    try { if (before === null) appStore.del(key); else appStore.setStr(key, before); } catch (e) { _swallow(e); }
    try { _tpRenderMapPoints(); tpRenderTracks(); } catch (e) { _swallow(e); }
    _tpRefresh();
  });
}
function _tpRefresh() { try { if (window.currentMode === 'TRACKPOINT') switchMode('TRACKPOINT'); } catch (e) { _swallow(e); } }
// 어두운 색 위에는 흰 테두리, 밝은 색(흰색) 위에는 검은 테두리
function _tpEdge(color) {
  const c = String(color || '').replace('#', '');
  if (c.length !== 6) return '#fff';
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 200 ? '#000' : '#fff';
}

// ── 상태 ─────────────────────────────────────────────────────────
let tpTab = 'POINT';
let tpFolderIdx = null;          // 포인트 폴더(null = 폴더 목록)
let tpTrkFolderIdx = null;       // 트랙 폴더(null = 폴더 목록)
let _tpIconPick = null;          // 포인트 하나의 아이콘 고르기 { fi, pi }
let _tpStyleEdit = null;         // 폴더 모양 고치기 { kind:'pt'|'trk', fi }
let _tpRepoView = false, _tpRepoList = null;

// ══════════════════════════════════════════════════════════════════
//  포인트
// ══════════════════════════════════════════════════════════════════
function tpFolders() {
  let f = _tpLoad('tpFolders');
  if (!f.length) {
    const old = _tpLoad('tpPoints');      // 아주 옛날의 평면 목록
    if (old.length) { f = [{ name: '기본', pts: old }]; _tpSave('tpFolders', f); }
  }
  f.forEach(fd => { if (!Array.isArray(fd.pts)) fd.pts = []; });
  return f;
}
// 아직 아무 폴더도 쓰지 않은 것 중 첫째(다 썼으면 차례대로 돈다)
function _tpNextFree(list, used, i) {
  const free = list.filter(x => !used.includes(x));
  return free.length ? free[0] : list[i % list.length];
}
// 새 포인트 폴더의 기본 모양 — 앞 폴더들과 모양·색이 겹치지 않게 고른다
function _tpDefaultMk(i, folders) {
  const mks = (folders || []).map(tpFolderMk);
  return { shape: _tpNextFree(TP_SHAPES.map(s => s[0]), mks.map(m => m.shape), i),
           color: _tpNextFree(TP_COLORS.slice(0, 8), mks.filter(m => m.shape !== 'emoji').map(m => m.color), i),
           size: 'M', label: 'on' };
}
// ── 기호 · 색 거르기 — 공유 링크 · QR · 파일로 들어온 값이 SVG · HTML 에 그대로 끼워지지 않게 ──
// 기호는 TP_ICONS 이모지나 기호 모음(sym:…, 19-ptsym.js)에 있는 것만, 색은 #rgb · #rrggbb(#rrggbbaa)만.
const TP_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
function tpSafeColor(c, def) { return typeof c === 'string' && TP_COLOR_RE.test(c) ? c : (def === undefined ? '#00e5ff' : def); }
function tpSafeIcon(ic) {
  if (typeof ic !== 'string' || !ic) return null;
  if (TP_ICONS.includes(ic)) return ic;
  if (typeof ptSymIs === 'function' && ptSymIs(ic) && typeof ptSymGet === 'function' && ptSymGet(ic)) return ic;
  return null;
}
// 포인트 폴더 기호 설정(mk) — 아는 칸 · 아는 값만. 쓸 것이 없으면 null
function tpSafeMk(m) {
  if (!m || typeof m !== 'object') return null;
  const o = {};
  if (m.shape === 'emoji' || TP_SHAPES.some(x => x[0] === m.shape)) o.shape = m.shape;
  if (m.color != null) { const c = tpSafeColor(m.color, null); if (c) o.color = c; }
  if (TP_SIZES[m.size]) o.size = m.size;
  if (TP_LABELS.some(x => x[0] === m.label)) o.label = m.label;
  return Object.keys(o).length ? o : null;
}
// 트랙 폴더 선 모양(st) — 아는 칸 · 아는 값만. 쓸 것이 없으면 null
function tpSafeTrkSt(st) {
  if (!st || typeof st !== 'object') return null;
  const o = {};
  if (st.color != null) { const c = tpSafeColor(st.color, null); if (c) o.color = c; }
  if (TRK_DASHES.some(d => d[0] === st.dash)) o.dash = st.dash;
  if (TRK_WEIGHTS.includes(+st.weight)) o.weight = +st.weight;
  ['arrows', 'casing', 'dots'].forEach(k => { if (typeof st[k] === 'boolean') o[k] = st[k]; });
  return Object.keys(o).length ? o : null;
}
// 폴더의 실제 기호 설정(옛 폴더는 이모지 그대로) — 저장된 값도 다시 거른다(예전에 거르지 않고 받은 폴더)
function tpFolderMk(fd) {
  const mk = Object.assign({ shape: 'emoji', color: '#00e5ff', size: 'M', label: 'on' }, tpSafeMk(fd && fd.mk) || {});
  if (!TP_SIZES[mk.size]) mk.size = 'M';
  return mk;
}

function _tpShapeSvg(shape, color, px) {
  color = tpSafeColor(color);
  const edge = _tpEdge(color);
  const st = `fill="${color}" stroke="${edge}" stroke-width="1.8" stroke-linejoin="round"`;
  let body = '';
  switch (shape) {
    case 'square':   body = `<rect x="4" y="4" width="16" height="16" rx="2" ${st}/>`; break;
    case 'triangle': body = `<polygon points="12,2.5 21.5,20.5 2.5,20.5" ${st}/>`; break;
    case 'diamond':  body = `<polygon points="12,1.5 22.5,12 12,22.5 1.5,12" ${st}/>`; break;
    case 'plus':     body = `<polygon points="8.5,2 15.5,2 15.5,8.5 22,8.5 22,15.5 15.5,15.5 15.5,22 8.5,22 8.5,15.5 2,15.5 2,8.5 8.5,8.5" ${st}/>`; break;
    case 'star': {
      const p = [];
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 4.6 : 10.8, a = -Math.PI / 2 + k * Math.PI / 5;
        p.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12.6 + r * Math.sin(a)).toFixed(2)}`);
      }
      body = `<polygon points="${p.join(' ')}" ${st}/>`; break;
    }
    case 'pin':
      body = `<path d="M12 23 C12 23 4.2 14.6 4.2 9.2 A7.8 7.8 0 0 1 19.8 9.2 C19.8 14.6 12 23 12 23 Z" ${st}/>` +
             `<circle cx="12" cy="9.2" r="3" fill="${edge}"/>`; break;
    default:         body = `<circle cx="12" cy="12" r="8.6" ${st}/>`;
  }
  return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="display:block;overflow:visible;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.85));">${body}</svg>`;
}
// 기호 한 개의 HTML — 지도 표시와 목록 미리보기가 같은 그림을 쓴다
function tpMarkerHtml(mk, emoji, name, showLabel) {
  const px = TP_SIZES[mk.size] || 20;
  if (emoji) emoji = tpSafeIcon(emoji) || '📍';          // 모르는 기호(바깥에서 온 글 등) — 기본 핀으로
  const lbl = showLabel && name
    ? `<div class="tp-lbl" style="position:absolute;left:${px + 3}px;top:${Math.round(px / 2 - 7)}px;color:#fff;font-size:${px >= 28 ? 11 : 10}px;` +
      `font-weight:bold;white-space:nowrap;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;` +
      `text-shadow:1px 1px 2px #000,-1px -1px 2px #000,1px -1px 2px #000,-1px 1px 2px #000;">${escHtml(name)}</div>` : '';
  // 기호 모음(가민 스타일 · 기본 포인트 — 19-ptsym.js)
  if (emoji && typeof ptSymIs === 'function' && ptSymIs(emoji)) {
    const sz = Math.round(px * 1.15), svg = ptSymSvg(emoji, sz);
    if (svg) return `<div class="tp-mk" style="position:relative;width:${px}px;height:${px}px;">` +
      `<div style="position:absolute;left:50%;bottom:0;transform:translateX(-50%);">${svg}</div>${lbl}</div>`;
    emoji = '📍';                                   // 없는 기호(옛 이름 등) — 기본 핀으로
  }
  if (emoji || mk.shape === 'emoji') {
    const fs = Math.round(px * 1.0);
    return `<div class="tp-mk" style="position:relative;width:${px}px;height:${px}px;">` +
      `<div style="font-size:${fs}px;line-height:${px}px;text-align:center;filter:drop-shadow(0 0 2px #000);">${emoji || '📍'}</div>${lbl}</div>`;
  }
  return `<div class="tp-mk" style="position:relative;width:${px}px;height:${px}px;">${_tpShapeSvg(mk.shape, tpSafeColor(mk.color), px)}${lbl}</div>`;
}
function _tpLabelOn(mk) {
  if (mk.label === 'off') return false;
  if (mk.label === 'auto') { try { return leafMap.getZoom() >= TP_LABEL_AUTO_Z; } catch (e) { return true; } }
  return true;
}
// 포인트 하나가 지도에 그려질 모양 — 개별 이모지 > 폴더 이모지 > 폴더 기호
function _tpPointIcon(fd, p) {
  const mk = tpFolderMk(fd);
  // 모르는 기호(옛 이름 · 바깥에서 온 글)는 기본 핀으로
  const emoji = p.icon ? (tpSafeIcon(p.icon) || '📍') : (mk.shape === 'emoji' ? (tpSafeIcon(fd.icon) || '📍') : null);
  const px = TP_SIZES[mk.size] || 20;
  // 핀·이모지는 아래 끝이 그 자리다. 나머지 기호는 가운데가 그 자리다.
  const bottom = emoji ? (typeof ptSymIs === 'function' && ptSymIs(emoji) ? ptSymBottom(emoji) : true) : mk.shape === 'pin';
  return L.divIcon({ className: 'tp-pt-icon', iconSize: [px, px], iconAnchor: [px / 2, bottom ? px : px / 2],
    popupAnchor: [0, bottom ? -px : -px / 2], html: tpMarkerHtml(mk, emoji, p.name, _tpLabelOn(mk)) });
}

let _tpPointLayer = null;
function _tpRenderMapPoints() {
  if (_tpPointLayer) { try { leafMap.removeLayer(_tpPointLayer); } catch (e) { _swallow(e); } _tpPointLayer = null; }
  const g = L.layerGroup();
  tpFolders().forEach((fd, fi) => fd.pts.forEach((p, pi) => {
    if (!p.show) return;
    const m = L.marker([p.lat, p.lon], { icon: _tpPointIcon(fd, p), keyboard: false });
    m._tp = { fi, pi };
    const btn = 'cursor:pointer;border-radius:4px;padding:8px 6px;font-size:12px;font-weight:bold;text-align:center;flex:1;';
    const mk = tpFolderMk(fd);
    const sym = p.icon ? (tpSafeIcon(p.icon) || '📍') : (mk.shape === 'emoji' ? (tpSafeIcon(fd.icon) || '📍') : '');
    // 지도(#map-wrap) 위 팝업이라 CDU 위임이 닿지 않는다 → 인라인 onclick
    m.bindPopup(`<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;min-width:180px;">` +
      `<div style="color:#0077aa;font-weight:bold;font-size:12px;">${typeof ptIconInline === 'function' ? ptIconInline(sym, 16) : sym} ${escHtml(p.name)}</div>` +
      `<div style="color:#888;font-size:10px;margin-bottom:2px;">📁 ${escHtml(fd.name)}</div>` +
      `<div>위치: ${coordFmt(p.lat, p.lon)}</div>` +
      `<div style="display:flex;gap:5px;margin-top:6px;">` +
        `<span data-onclick="tpMapHide(${fi},${pi})" style="${btn}background:#eee;color:#555;">숨기기</span>` +
        `<span data-onclick="tpMapAddFpl(${fi},${pi})" style="${btn}background:#e3f2ee;color:#00796b;border:1px solid #00796b55;">플랜 추가</span>` +
        `<span data-onclick="tpMapDirect(${fi},${pi})" style="${btn}background:#e8f1fb;color:#0077aa;border:1px solid #0077aa55;">Direct</span>` +
      `</div></div>`);
    m.addTo(g);
  }));
  _tpPointLayer = g.addTo(leafMap);
}
function _tpMapPt(fi, pi) { const f = tpFolders(), fd = f[fi]; return fd ? { f, fd, p: fd.pts[pi] } : null; }
function tpMapHide(fi, pi) {
  const r = _tpMapPt(fi, pi); if (!r || !r.p) return;
  r.p.show = false; _tpSave('tpFolders', r.f); _tpRenderMapPoints(); _tpRefresh();
}
function _tpFplIdent(name) {
  const c = String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (c) return c;
  return 'PT' + (S.wps.filter(w => /^PT\d*$/.test(w.ident)).length + 1);
}
function tpMapAddFpl(fi, pi) {
  const r = _tpMapPt(fi, pi); if (!r || !r.p) return;
  pushWP({ ident: _tpFplIdent(r.p.name), lat: r.p.lat, lon: r.p.lon });
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
}
function tpMapDirect(fi, pi) {
  const r = _tpMapPt(fi, pi); if (!r || !r.p) return;
  // 현재 위치 → 이 포인트로 참 Direct-To(12-layers) — 같은 점이 계획에 있으면 그것으로, 코스도 그쪽으로
  mapDirectToPoint(_tpFplIdent(r.p.name), r.p.lat, r.p.lon);
}

// ── 포인트 폴더 ──
async function tpFolderAdd() {
  const f = tpFolders();
  const name = ((await uiPrompt('새 폴더 이름', '폴더' + (f.length + 1))) || '').trim();
  if (!name) return;
  f.push({ name, mk: _tpDefaultMk(f.length, f), pts: [] });
  _tpSave('tpFolders', f); _tpRefresh();
}
// 다른 화면(비행계획 지점 · 지도)에서 포인트로 저장 — 폴더 번호와 {name, lat, lon}.
// 지도에 바로 보이게(show) 넣는다. 같은 이름 · 약 10m 안의 같은 자리가 있으면 넣지 않는다.
// 돌려주는 값: { name, folder, dup } (폴더가 없으면 null)
function tpSavePointTo(fi, pt) {
  const f = tpFolders(), fd = f[fi];
  if (!fd || !pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return null;
  const name = String(pt.name || '').trim() || ('PT' + (fd.pts.length + 1));
  const lat = +pt.lat.toFixed(6), lon = +pt.lon.toFixed(6);
  const dup = fd.pts.some(p => p.name === name && Math.abs(p.lat - lat) < 1e-4 && Math.abs(p.lon - lon) < 1e-4);
  if (!dup) {
    fd.pts.push({ name, lat, lon, show: true });
    _tpSave('tpFolders', f);
    try { _tpRenderMapPoints(); } catch (e) { _swallow(e); }
  }
  return { name, folder: fd.name, dup };
}
// 새 포인트 폴더를 만들고 번호를 돌려준다(이름이 비면 -1)
function tpFolderCreate(name) {
  name = String(name || '').trim(); if (!name) return -1;
  const f = tpFolders();
  f.push({ name, mk: _tpDefaultMk(f.length, f), pts: [] });
  _tpSave('tpFolders', f);
  return f.length - 1;
}
function tpFolderOpen(i) { tpFolderIdx = i; _tpIconPick = null; _tpStyleEdit = null; _tpRefresh(); }
function tpFolderBack() { tpFolderIdx = null; _tpIconPick = null; _tpStyleEdit = null; _tpRefresh(); }
async function tpFolderRename(i) {
  const f = tpFolders(); if (!f[i]) return;
  const name = ((await uiPrompt('폴더 이름', f[i].name)) || '').trim();
  if (name) { f[i].name = name; _tpSave('tpFolders', f); _tpRenderMapPoints(); _tpRefresh(); }
}
function tpFolderDel(i) {
  const f = tpFolders(); if (!f[i]) return;
  const undo = _tpUndoable('tpFolders', `폴더 "${f[i].name}"(포인트 ${f[i].pts.length}개)를 지웠습니다`);
  f.splice(i, 1); _tpSave('tpFolders', f); _tpRenderMapPoints(); _tpRefresh(); undo();
}
function _curFolder() { const f = tpFolders(); return f[tpFolderIdx] ? { f, folder: f[tpFolderIdx] } : null; }

// ── 원터치 MARK — 지금 자리를 바로 표시(MOB · 목격 지점) ──
// 종전에는 CDU → 포인트 → 폴더 → 현재위치 → 이름 입력을 거쳐야 했고, 넣어도 지도에 보이지 않았다.
// 누르면 이름을 묻지 않고 '표시' 폴더에 'MOB-시분Z' 로 넣어 지도에 바로 보인다(되돌리기 알림).
const MARK_FOLDER = '표시';
function markHere() {
  if (!Number.isFinite(S.lat) || !Number.isFinite(S.lon)) { uiToast('지금 자리를 모릅니다 — GPS 를 켜 주세요', 'warn'); return null; }
  let fi = tpFolders().findIndex(f => f && f.name === MARK_FOLDER);
  if (fi < 0) fi = tpFolderCreate(MARK_FOLDER);
  const d = new Date(), hm = String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0');
  const fd = tpFolders()[fi];
  let name = `MOB-${hm}Z`;
  for (let k = 2; fd && fd.pts.some(p => p.name === name); k++) name = `MOB-${hm}Z-${k}`;
  const r = tpSavePointTo(fi, { name, lat: S.lat, lon: S.lon });
  if (!r) return null;
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { _swallow(e); }
  uiUndoToast(`📍 ${r.name} 표시 — ${coordFmt(S.lat, S.lon)}`, () => {
    const f = tpFolders(), x = f[fi]; if (!x) return;
    const i = x.pts.findIndex(p => p.name === r.name); if (i < 0) return;
    x.pts.splice(i, 1); _tpSave('tpFolders', f);
    try { _tpRenderMapPoints(); } catch (e) { _swallow(e); }
    _tpRefresh();
  });
  return r;
}

// ── 폴더 안 포인트 ──
async function tpAddPoint(src) {
  const cf = _curFolder(); if (!cf) return;
  let lat, lon;
  if (src === 'pos') { lat = S.lat; lon = S.lon; }
  else if (src === 'cross') { const c = leafMap.getCenter(); lat = c.lat; lon = c.lng; }
  else {
    // 앱의 다른 좌표 칸과 같게 어느 꼴이든(십진 · 도분 · 도분초 · MGRS · VOR 래디얼 거리) 읽는다
    const c = await coordAsk('포인트 좌표');
    if (!c) return;
    lat = c.lat; lon = c.lon;
  }
  const def = 'PT' + (cf.folder.pts.length + 1);
  const name = ((await uiPrompt('포인트 이름', def)) || '').trim() || def;
  // 넣은 포인트는 지도에 바로 보인다(tpSavePointTo 와 같게)
  cf.folder.pts.push({ name, lat: +lat.toFixed(6), lon: +lon.toFixed(6), show: true });
  _tpSave('tpFolders', cf.f); _tpRefresh();
  try { _tpRenderMapPoints(); } catch (e) { _swallow(e); }
}
function tpDelPoint(i) {
  const cf = _curFolder(); if (!cf || !cf.folder.pts[i]) return;
  const undo = _tpUndoable('tpFolders', `포인트 "${cf.folder.pts[i].name}" 을(를) 지웠습니다`);
  cf.folder.pts.splice(i, 1); _tpSave('tpFolders', cf.f); _tpRenderMapPoints(); _tpRefresh(); undo();
}
function tpNavPoint(i) {
  const cf = _curFolder(); if (!cf) return; const p = cf.folder.pts[i]; if (!p) return;
  mapDirectToPoint(_tpFplIdent(p.name), p.lat, p.lon);   // 참 Direct-To(지도 팝업과 같은 길)
  try { cduOpenMap(); } catch (e) { _swallow(e); }
}
// 체크 = 지도 표시(show). 내보내기 대상도 된다.
function _tpSetShow(fn) { const cf = _curFolder(); if (!cf) return; cf.folder.pts.forEach(fn); _tpSave('tpFolders', cf.f); _tpRenderMapPoints(); _tpRefresh(); }
function tpSelToggle(i) { _tpSetShow((p, k) => { if (k === i) p.show = !p.show; }); }
function tpSelAll() { _tpSetShow(p => { p.show = true; }); }
function tpSelNone() { _tpSetShow(p => { p.show = false; }); }
function _tpSelCount() { const cf = _curFolder(); return cf ? cf.folder.pts.filter(p => p.show).length : 0; }

// 포인트 하나의 아이콘(이모지) — 폴더 모양보다 앞선다
function tpPickIcon(type, fi, pi) {
  if (type === 'folder') { tpStyleOpen('pt', fi); return; }     // 폴더 아이콘은 모양 고치기에서
  _tpIconPick = { fi, pi }; _tpRefresh();
}
function tpApplyIcon(emoji) {
  if (!_tpIconPick) return;
  const f = tpFolders(), fd = f[_tpIconPick.fi], p = fd && fd.pts[_tpIconPick.pi];
  if (p) { if (emoji) p.icon = emoji; else delete p.icon; }
  _tpSave('tpFolders', f); _tpIconPick = null; _tpRenderMapPoints(); _tpRefresh();
}
function tpIconCancel() { _tpIconPick = null; _tpRefresh(); }

// ══════════════════════════════════════════════════════════════════
//  트랙
// ══════════════════════════════════════════════════════════════════
const TRK_DEFAULT_ST = { color: '#00e5ff', dash: 'solid', weight: 3, arrows: false, casing: true, dots: false };
function tpTrkFolders() {
  let f = null;
  try { f = appStore.get('tpTrkFolders', null); } catch (e) { f = null; }
  if (!Array.isArray(f)) {
    // 예전 평면 트랙 목록 · 한 가지 선 색을 '기본' 폴더로 옮긴다
    const old = _tpLoad('tpTracks');
    let col = '#00e5ff';
    try { col = appStore.str('trkColor') || col; } catch (e) { _swallow(e); }
    f = old.length ? [{ name: '기본', st: Object.assign({}, TRK_DEFAULT_ST, { color: col }), trks: old }] : [];
    _tpSave('tpTrkFolders', f);
  }
  f.forEach(fd => { if (!Array.isArray(fd.trks)) fd.trks = []; });
  return f;
}
function tpTrkStyle(fd) {
  const st = Object.assign({}, TRK_DEFAULT_ST, tpSafeTrkSt(fd && fd.st) || {});
  if (!TRK_WEIGHTS.includes(+st.weight)) st.weight = 3;
  if (!TRK_DASHES.some(d => d[0] === st.dash)) st.dash = 'solid';
  return st;
}
// 굵기에 맞춘 무늬 — 굵은 선일수록 틈도 넓어야 무늬가 보인다
function trkDashArray(dash, w) {
  switch (dash) {
    case 'dash':    return `${w * 4} ${w * 2.5}`;
    case 'dot':     return `0.1 ${w * 2.4}`;
    case 'dashdot': return `${w * 5} ${w * 2} 0.1 ${w * 2}`;
    default:        return null;
  }
}
function _tpCurTrkFolder() { const f = tpTrkFolders(); return f[tpTrkFolderIdx] ? { f, folder: f[tpTrkFolderIdx] } : null; }
function _tpTrkLen(t) { let d = 0; for (let k = 1; k < t.pts.length; k++) d += distance(t.pts[k - 1].lat, t.pts[k - 1].lon, t.pts[k].lat, t.pts[k].lon); return d; }

// ── 지도에 그리기 ──
let _tpTrackLayer = null, _tpArrowLayer = null;
function _tpTrkPopup(fd, t, latlng) {
  const n = nearest(t.pts, latlng.lat, latlng.lng);
  if (!n) return;
  const best = { p: n.x, k: n.i };
  const p = best.p, name = p.ident || ('P' + (best.k + 1));
  const rows = [
    `<div style="color:#0077aa;font-weight:bold;font-size:12px;">📍 ${escHtml(name)}</div>`,
    `<div style="color:#888;font-size:10px;margin-bottom:2px;">━ ${escHtml(t.name)} · 📁 ${escHtml(fd.name)}</div>`,
    `<div>위치: ${coordFmt(p.lat, p.lon)}</div>`,
  ];
  if (p.altM != null) rows.push(`<div>고도: ${Math.round(p.altM * 3.28084)} ft</div>`);
  if (p.spdKt != null) rows.push(`<div>속도: ${Math.round(p.spdKt)} kt</div>`);
  L.popup().setLatLng([p.lat, p.lon])
    .setContent(`<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;">${rows.join('')}</div>`)
    .openOn(leafMap);
}
function tpRenderTracks() {
  if (_tpTrackLayer) { try { leafMap.removeLayer(_tpTrackLayer); } catch (e) { _swallow(e); } _tpTrackLayer = null; }
  const g = L.layerGroup();
  tpTrkFolders().forEach((fd, fi) => {
    const st = tpTrkStyle(fd), w = +st.weight;
    const casing = st.color === '#212121' ? '#fff' : '#000';   // 검은 선에는 흰 테두리
    fd.trks.forEach((t, ti) => {
      if (!t.show || !t.pts || !t.pts.length) return;
      const ll = t.pts.map(p => [p.lat, p.lon]);
      if (ll.length > 1) {
        // 테두리: 선 밑에 검은 띠를 깔아 위성지도·밝은 지도 어디서나 선이 떠 보이게
        if (st.casing) g.addLayer(L.polyline(ll, { color: casing, weight: w + 3, opacity: 0.5,
          lineCap: 'round', lineJoin: 'round', interactive: false, className: 'tp-trk-casing' }));
        const line = L.polyline(ll, { color: st.color, weight: w, opacity: 0.95, dashArray: trkDashArray(st.dash, w),
          lineCap: st.dash === 'dot' || st.dash === 'dashdot' ? 'round' : 'butt', lineJoin: 'round', interactive: false, className: 'tp-trk-line' });
        line._tp = { fi, ti };
        g.addLayer(line);
        // 손가락으로 누르기 쉽게 보이지 않는 넓은 띠를 얹는다
        const hit = L.polyline(ll, { color: '#000', weight: Math.max(18, w + 12), opacity: 0.001, interactive: true });
        hit.on('click', e => _tpTrkPopup(fd, t, e.latlng));
        g.addLayer(hit);
      }
      if (st.dots || ll.length === 1) {
        t.pts.forEach((p, k) => {
          const c = L.circleMarker([p.lat, p.lon], { radius: w + 1.5, color: _tpEdge(st.color), weight: 1.5, fillColor: st.color, fillOpacity: 1, className: 'tp-trk-dot' });
          c.bindTooltip(escHtml(p.ident || ('P' + (k + 1))), { direction: 'top', offset: [0, -4] });
          c.on('click', e => _tpTrkPopup(fd, t, e.latlng));
          g.addLayer(c);
        });
      }
    });
  });
  _tpTrackLayer = g.addTo(leafMap);
  _tpRenderArrows();
}
// 방향 화살표 — 화면에서 일정 간격(px)마다. 줌·이동할 때 다시 놓는다(보이는 곳에만).
function _tpArrowIcon(color, w, deg) {
  const a = 8 + w * 2.2, edge = _tpEdge(color);
  return L.divIcon({ className: 'tp-trk-arrow', iconSize: [a, a], iconAnchor: [a / 2, a / 2], html:
    `<svg width="${a}" height="${a}" viewBox="0 0 10 10" style="display:block;transform:rotate(${deg.toFixed(1)}deg);overflow:visible;">` +
    `<polygon points="1,1.2 9.2,5 1,8.8 3.2,5" fill="${color}" stroke="${edge}" stroke-width="0.9" stroke-linejoin="round"/></svg>` });
}
function trkArrowSpots(latlngs, gapPx, bounds) {
  const out = [];
  const P = latlngs.map(ll => leafMap.latLngToLayerPoint(ll));
  let next = gapPx / 2;
  let acc = 0;
  for (let k = 1; k < P.length && out.length < 400; k++) {
    const a = P[k - 1], b = P[k], dx = b.x - a.x, dy = b.y - a.y, L2 = Math.hypot(dx, dy);
    if (!L2) continue;
    while (acc + L2 >= next && out.length < 400) {
      const r = (next - acc) / L2, x = a.x + dx * r, y = a.y + dy * r;
      const ll = leafMap.layerPointToLatLng([x, y]);
      if (!bounds || bounds.contains(ll)) out.push({ ll, deg: Math.atan2(dy, dx) * 180 / Math.PI });
      next += gapPx;
    }
    acc += L2;
  }
  return out;
}
function _tpRenderArrows() {
  if (_tpArrowLayer) { try { leafMap.removeLayer(_tpArrowLayer); } catch (e) { _swallow(e); } _tpArrowLayer = null; }
  const g = L.layerGroup();
  let any = false;
  // 지도가 접혀 있으면(CDU 를 보는 중) 크기가 0 이라 '보이는 곳' 을 가릴 수 없다 — 그때는 전부 놓는다
  let bounds = null;
  try { const sz = leafMap.getSize(); if (sz.x > 0 && sz.y > 0) bounds = leafMap.getBounds().pad(0.3); } catch (e) { _swallow(e); }
  tpTrkFolders().forEach(fd => {
    const st = tpTrkStyle(fd);
    if (!st.arrows) return;
    fd.trks.forEach(t => {
      if (!t.show || !t.pts || t.pts.length < 2) return;
      any = true;
      trkArrowSpots(t.pts.map(p => [p.lat, p.lon]), Math.max(70, st.weight * 22), bounds).forEach(s =>
        g.addLayer(L.marker(s.ll, { icon: _tpArrowIcon(st.color, +st.weight, s.deg), interactive: false, keyboard: false })));
    });
  });
  if (any) _tpArrowLayer = g.addTo(leafMap);
}

// ── 트랙 폴더 ──
async function tpTrkFolderAdd() {
  const f = tpTrkFolders();
  const name = ((await uiPrompt('새 트랙 폴더 이름', '트랙' + (f.length + 1))) || '').trim();
  if (!name) return;
  const col = _tpNextFree(TP_COLORS.slice(0, 8), f.map(x => tpTrkStyle(x).color), f.length);
  f.push({ name, st: Object.assign({}, TRK_DEFAULT_ST, { color: col }), trks: [] });
  _tpSave('tpTrkFolders', f); _tpRefresh();
}
function tpTrkFolderOpen(i) { tpTrkFolderIdx = i; _tpStyleEdit = null; _tpRefresh(); }
function tpTrkFolderBack() { tpTrkFolderIdx = null; _tpStyleEdit = null; _tpRefresh(); }
async function tpTrkFolderRename(i) {
  const f = tpTrkFolders(); if (!f[i]) return;
  const name = ((await uiPrompt('폴더 이름', f[i].name)) || '').trim();
  if (name) { f[i].name = name; _tpSave('tpTrkFolders', f); _tpRefresh(); }
}
function tpTrkFolderDel(i) {
  const f = tpTrkFolders(); if (!f[i]) return;
  const undo = _tpUndoable('tpTrkFolders', `트랙 폴더 "${f[i].name}"(트랙 ${f[i].trks.length}개)를 지웠습니다`);
  f.splice(i, 1); _tpSave('tpTrkFolders', f); tpRenderTracks(); _tpRefresh(); undo();
}

// ── 폴더 안 트랙 ──
async function tpSaveTrackFromFP() {
  const cf = _tpCurTrkFolder(); if (!cf) return;
  if (!S.wps.length) { uiAlert('저장할 비행계획(웨이포인트)이 없습니다.\nFlight Plan에서 웨이포인트를 먼저 입력하세요.'); return; }
  const def = 'TRK' + (cf.folder.trks.length + 1);
  const name = ((await uiPrompt('트랙 이름', def)) || '').trim() || def;
  cf.folder.trks.push({ name, show: true, pts: S.wps.map(w => ({ ident: w.ident, lat: w.lat, lon: w.lon })) });
  _tpSave('tpTrkFolders', cf.f); tpRenderTracks(); _tpRefresh();
}
// 큰 GPX(20MB 넘음)는 나눠 읽어 trkpt 만 뽑고(13-logbook gpxStreamTrkpts), 트랙마다 TP_BIG_TRK_PTS 점으로 솎는다 —
// 트랙은 기기 저장소(localStorage)에 두어 수십만 점을 다 담을 수 없다. 처음 · 끝 점은 늘 남긴다.
const TP_BIG_TRK_PTS = 5000;
let TP_BIG_FILE_B = PICK_TEXT_MAXB;   // 이보다 크면 나눠 읽는다(시험이 낮춰 본다)
function _tpThin(pts, max) {
  if (pts.length <= max) return pts;
  const step = (pts.length - 1) / (max - 1), out = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
  return out;
}
async function _tpBigTrackPts(file) {
  const raw = await flogReadFilePts(file);
  if (!raw) return null;
  let pts = raw.filter(p => extLatLon(p.lat, p.lon)).map(p => Object.assign({ lat: p.lat, lon: p.lon }, Number.isFinite(p.altM) ? { altM: p.altM } : {}, p.t != null ? { t: p.t } : {}));
  pts.big = true;
  return pts;
}
function tpImportTrack() {
  const cf0 = _tpCurTrkFolder(); if (!cf0) return;
  const fi = tpTrkFolderIdx;
  pickFile(async file => {
    let pts = [];
    if (file.size > TP_BIG_FILE_B) { pts = await _tpBigTrackPts(file); if (!pts) return; }
    else {
      const text = await new Promise(res => readTextFile(file, t => res(t)));
      try { pts = _parseTrackFile(text); } catch (e) { _swallow(e); }
    }
    if (pts.length < 2) { uiAlert('파일에서 트랙(경로)을 찾지 못했습니다.\n(GPX rte/trk / KML LineString 지원)'); return; }
    const f = tpTrkFolders(), fd = f[fi]; if (!fd) return;
    // 시각이 담긴 여러 날의 기록이면 날짜마다 트랙 하나로(13-logbook flogSplitByDate)
    const days = pts.every(p => p.t != null) && typeof flogSplitByDate === 'function' ? flogSplitByDate(pts) : [];
    const multi = days.length > 1;
    const def = 'TRK' + (fd.trks.length + 1);
    const name = ((await uiPrompt(multi ? `트랙 이름 — ${days.length}일치(${days[0].day} ~ ${days[days.length - 1].day})는 날짜별로 나눠 넣습니다` : '트랙 이름', def)) || '').trim() || def;
    const mk = list => list.map((p, k) => {
      const o = { ident: p.ident || ('WP' + (k + 1)), lat: p.lat, lon: p.lon };
      if (p.altM != null && !isNaN(p.altM)) o.altM = p.altM;
      if (p.spdKt != null && k) o.spdKt = p.spdKt;      // 첫 점의 속도는 앞날 마지막 점과 잰 것일 수 있다
      return o;
    });
    // 큰 파일 — 솎은 뒤 시각이 있으면 이웃 점 사이 속도를 다시 잰다
    const thin = list => {
      if (!pts.big) return list;
      const o = _tpThin(list, TP_BIG_TRK_PTS).map(p => Object.assign({}, p));
      for (let i = 1; i < o.length; i++) {
        const dtH = o[i].t != null && o[i - 1].t != null ? (o[i].t - o[i - 1].t) / 3600000 : 0;
        if (dtH > 0) o[i].spdKt = +(distance(o[i - 1].lat, o[i - 1].lon, o[i].lat, o[i].lon) / dtH).toFixed(1);
      }
      return o;
    };
    if (multi) days.forEach(d => fd.trks.push({ name: `${name} · ${d.day}`, show: true, pts: mk(thin(d.pts)) }));
    else fd.trks.push({ name, show: true, pts: mk(thin(pts)) });
    _tpSave('tpTrkFolders', f); tpRenderTracks();
    uiAlert(multi ? `${days.length}일치 트랙을 날짜별로 "${fd.name}" 폴더에 가져왔습니다.\n(${days.map(d => `${d.day} ${d.pts.length}점`).join(' · ')})`
      : `트랙 "${name}"(${pts.length}개 지점)을 "${fd.name}" 폴더에 가져왔습니다.`);
    _tpRefresh();
  });
}
function _tpTrk(ti) { const cf = _tpCurTrkFolder(); return cf && cf.folder.trks[ti] ? { f: cf.f, fd: cf.folder, t: cf.folder.trks[ti] } : null; }
function tpTrkToggle(ti) { const r = _tpTrk(ti); if (!r) return; r.t.show = !r.t.show; _tpSave('tpTrkFolders', r.f); tpRenderTracks(); _tpRefresh(); }
function _tpTrkShowAll(on) { const cf = _tpCurTrkFolder(); if (!cf) return; cf.folder.trks.forEach(t => { t.show = on; }); _tpSave('tpTrkFolders', cf.f); tpRenderTracks(); _tpRefresh(); }
function tpTrkShowAll() { _tpTrkShowAll(true); }
function tpTrkHideAll() { _tpTrkShowAll(false); }
// 지도에서 보기 — 켜고, 그 트랙으로 지도를 맞추고, 지도를 연다
function tpShowTrack(ti) {
  const r = _tpTrk(ti); if (!r || !r.t.pts.length) return;
  r.t.show = true; _tpSave('tpTrkFolders', r.f); tpRenderTracks();
  const ll = r.t.pts.map(p => [p.lat, p.lon]);
  try { cduOpenMap(); } catch (e) { _swallow(e); }
  setTimeout(() => {
    try { if (ll.length > 1) leafMap.fitBounds(ll, { padding: [40, 40], maxZoom: 13 }); else leafMap.setView(ll[0], 13); } catch (e) { _swallow(e); }
  }, 120);
}
function tpDelTrack(ti) {
  const r = _tpTrk(ti); if (!r) return;
  const undo = _tpUndoable('tpTrkFolders', `트랙 "${r.t.name}" 을(를) 지웠습니다`);
  r.fd.trks.splice(ti, 1); _tpSave('tpTrkFolders', r.f); tpRenderTracks(); _tpRefresh(); undo();
}
async function tpLoadTrack(ti) {
  const r = _tpTrk(ti); if (!r || !r.t.pts.length) return;
  if (S.wps.length && !(await uiConfirm('현재 비행계획을 이 트랙으로 대체할까요?', { okText: '대체', cancelText: '취소' }))) return;
  S.wps = r.t.pts.map((p, k) => ({ ident: p.ident || ('WP' + (k + 1)), lat: p.lat, lon: p.lon }));
  S.awp = -1; S.fwp = -1;
  selectWP(0);
  try { cduOpenMap(); } catch (e) { _swallow(e); }
}
async function tpMoveTrack(ti) {
  const r = _tpTrk(ti); if (!r) return;
  const f = r.f, others = f.map((fd, i) => ({ fd, i })).filter(x => x.i !== tpTrkFolderIdx);
  if (!others.length) { uiAlert('옮길 다른 트랙 폴더가 없습니다.\n폴더 목록에서 ＋ 새 폴더로 먼저 만드세요.'); return; }
  const v = await uiPrompt(`"${r.t.name}" 을(를) 옮길 폴더 번호\n` + others.map((x, k) => `${k + 1}. ${x.fd.name}`).join('\n'), '1', { numeric: true });
  if (v === null) return;
  const pick = others[parseInt(v, 10) - 1];
  if (!pick) { uiAlert('번호가 올바르지 않습니다.'); return; }
  const [t] = r.fd.trks.splice(ti, 1);
  pick.fd.trks.push(t);
  _tpSave('tpTrkFolders', f); tpRenderTracks(); _tpRefresh();
  uiToast(`━ ${t.name} → 📁 ${pick.fd.name}`);
}

// ══════════════════════════════════════════════════════════════════
//  폴더 모양 고치기(포인트 기호 · 트랙 선)
// ══════════════════════════════════════════════════════════════════
function tpStyleOpen(kind, fi) { _tpStyleEdit = { kind, fi }; _tpIconPick = null; _tpRefresh(); }
function tpStyleClose() { _tpStyleEdit = null; _tpRefresh(); }
function tpStyleSet(key, val) {
  const e = _tpStyleEdit; if (!e) return;
  if (e.kind === 'pt') {
    const f = tpFolders(), fd = f[e.fi]; if (!fd) return;
    const mk = tpFolderMk(fd);
    if (key === 'emoji') { mk.shape = 'emoji'; fd.icon = val; }
    else mk[key] = val;
    fd.mk = mk;
    _tpSave('tpFolders', f); _tpRenderMapPoints();
  } else {
    const f = tpTrkFolders(), fd = f[e.fi]; if (!fd) return;
    const st = tpTrkStyle(fd);
    st[key] = (key === 'weight') ? +val : (key === 'arrows' || key === 'casing' || key === 'dots') ? !st[key] : val;
    fd.st = st;
    _tpSave('tpTrkFolders', f); tpRenderTracks();
  }
  _tpRefresh();
}
// 이 폴더 포인트들의 개별 아이콘을 지워 폴더 모양을 따르게
function tpStyleResetPoints() {
  const e = _tpStyleEdit; if (!e || e.kind !== 'pt') return;
  const f = tpFolders(), fd = f[e.fi]; if (!fd) return;
  fd.pts.forEach(p => { delete p.icon; });
  _tpSave('tpFolders', f); _tpRenderMapPoints(); _tpRefresh();
}
// 트랙 선 미리보기(SVG) — 목록과 고치기 화면에서 쓴다
function tpTrkPreviewSvg(st, wPx) {
  const W = wPx || 90, w = +st.weight, H = Math.max(16, w + 10), y = H / 2;
  const da = trkDashArray(st.dash, w);
  const cap = st.dash === 'dot' || st.dash === 'dashdot' ? 'round' : 'butt';
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;overflow:visible;">`;
  if (st.casing) s += `<line x1="3" y1="${y}" x2="${W - 3}" y2="${y}" stroke="${st.color === '#212121' ? '#fff' : '#000'}" stroke-opacity="0.5" stroke-width="${w + 3}" stroke-linecap="round"/>`;
  s += `<line x1="3" y1="${y}" x2="${W - 3}" y2="${y}" stroke="${st.color}" stroke-width="${w}" stroke-linecap="${cap}"${da ? ` stroke-dasharray="${da}"` : ''}/>`;
  if (st.dots) [3, W / 2, W - 3].forEach(x => { s += `<circle cx="${x}" cy="${y}" r="${w + 1.5}" fill="${st.color}" stroke="${_tpEdge(st.color)}" stroke-width="1.5"/>`; });
  if (st.arrows) {
    const a = 8 + w * 2.2;
    s += `<g transform="translate(${W / 2 - (st.dots ? 18 : 0) - a / 2},${y - a / 2}) scale(${a / 10})"><polygon points="1,1.2 9.2,5 1,8.8 3.2,5" fill="${st.color}" stroke="${_tpEdge(st.color)}" stroke-width="0.9"/></g>`;
  }
  return s + `</svg>`;
}
function _tpChip(attrs, label, on) {
  return `<div ${attrs} style="flex:1;min-width:0;text-align:center;padding:6px 2px;border-radius:4px;cursor:pointer;font-size:10px;font-weight:bold;` +
    `border:1px solid ${on ? '#00e5ff' : '#2a3440'};background:${on ? '#00303c' : '#0d141b'};color:${on ? '#00e5ff' : '#8a97a5'};">${label}</div>`;
}
function _tpColorRow(cur) {
  return `<div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:9px;">` +
    TP_COLORS.map(c => `<span ${act('tpStyleSet', 'color', c)} style="width:24px;height:24px;border-radius:50%;background:${c};cursor:pointer;` +
      `border:2px solid ${cur === c ? '#fff' : '#3a4653'};box-shadow:${cur === c ? '0 0 6px ' + c : 'none'};"></span>`).join('') + `</div>`;
}
const _tpH = t => `<div style="color:#6b7a88;font-size:10px;letter-spacing:1px;margin:4px 0 4px;">${t}</div>`;
function _tpRenderStyleEditor() {
  const e = _tpStyleEdit;
  if (e.kind === 'pt') {
    const fd = tpFolders()[e.fi]; if (!fd) { _tpStyleEdit = null; return null; }
    const mk = tpFolderMk(fd), emojiMode = mk.shape === 'emoji';
    const sample = fd.pts[0] ? fd.pts[0].name : 'PT1';
    const nOver = fd.pts.filter(p => p.icon).length;
    let h = `<div style="color:#00e5ff;font-size:12px;font-weight:bold;margin-bottom:2px;">🎨 포인트 모양 — ${escHtml(fd.name)}</div>` +
      `<div style="color:#667;font-size:10px;margin-bottom:8px;">이 폴더의 포인트가 지도에 이렇게 보입니다. 폴더마다 다르게 하면 한눈에 구분됩니다.</div>` +
      `<div style="display:flex;align-items:center;justify-content:center;height:58px;margin-bottom:8px;border:1px solid #1e2630;border-radius:6px;` +
        `background:linear-gradient(135deg,#3d4f3a,#5a6b4a 45%,#2f3d4a);">` +
        `<div style="transform:translateX(-24px);">${tpMarkerHtml(mk, emojiMode ? (fd.icon || '📍') : null, sample, mk.label !== 'off')}</div></div>`;
    h += _tpH('기호');
    h += `<div style="display:flex;gap:4px;margin-bottom:6px;">` + _tpChip(act('tpStyleSet', 'shape', 'emoji'), '이모지', emojiMode) + `</div>`;
    h += `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:8px;">` +
      TP_SHAPES.map(([k, nm]) => `<div ${act('tpStyleSet', 'shape', k)} title="${nm}" style="display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 0;cursor:pointer;border-radius:5px;` +
        `border:1px solid ${mk.shape === k ? '#00e5ff' : '#2a3440'};background:${mk.shape === k ? '#00303c' : '#0d141b'};">` +
        `${_tpShapeSvg(k, mk.color, 18)}<span style="font-size:10px;color:#8a97a5;">${nm}</span></div>`).join('') + `</div>`;
    if (emojiMode) {
      h += typeof ptSymPickerHtml === 'function'
        ? `<div style="margin-bottom:8px;">${ptSymPickerHtml(fd.icon, 'tpStyleSet', TP_ICONS, 'emoji')}</div>`
        : `<div style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;margin-bottom:8px;">` +
          TP_ICONS.map(em => `<div ${act('tpStyleSet', 'emoji', em)} style="text-align:center;font-size:19px;padding:4px 0;cursor:pointer;border-radius:5px;` +
            `border:1px solid ${fd.icon === em ? '#00e5ff' : '#1e2630'};background:#0a1116;">${em}</div>`).join('') + `</div>`;
    } else {
      h += _tpH('색') + _tpColorRow(mk.color);
    }
    h += _tpH('크기') + `<div class="tp-opts">` +
      [['S', '작게'], ['M', '보통'], ['L', '크게']].map(([k, nm]) => _tpChip(act('tpStyleSet', 'size', k), nm, mk.size === k)).join('') + `</div>`;
    h += _tpH('이름표') + `<div class="tp-opts">` +
      TP_LABELS.map(([k, nm]) => _tpChip(act('tpStyleSet', 'label', k), nm, mk.label === k)).join('') + `</div>` +
      `<div style="color:#4a5563;font-size:10px;margin:-4px 0 8px;">'확대 시' 는 지도 줌 ${TP_LABEL_AUTO_Z} 이상에서만 이름을 띄워 넓게 볼 때 글자가 겹치지 않게 합니다.</div>`;
    if (nOver) h += `<div ${act('tpStyleResetPoints')} style="text-align:center;padding:7px;margin-bottom:6px;border:1px solid #6a5a2a;border-radius:4px;color:#ffcc44;font-size:10px;font-weight:bold;cursor:pointer;">` +
      `개별 아이콘 ${nOver}개 지우고 모두 폴더 모양으로</div>`;
    return h;
  }
  const fd = tpTrkFolders()[e.fi]; if (!fd) { _tpStyleEdit = null; return null; }
  const st = tpTrkStyle(fd);
  let h = `<div style="color:#00e5ff;font-size:12px;font-weight:bold;margin-bottom:2px;">🎨 트랙 선 — ${escHtml(fd.name)}</div>` +
    `<div style="color:#667;font-size:10px;margin-bottom:8px;">이 폴더의 트랙이 모두 이 선으로 그려집니다.</div>` +
    `<div style="display:flex;align-items:center;justify-content:center;height:52px;margin-bottom:8px;border:1px solid #1e2630;border-radius:6px;` +
      `background:linear-gradient(135deg,#3d4f3a,#5a6b4a 45%,#2f3d4a);">${tpTrkPreviewSvg(st, 220)}</div>`;
  h += _tpH('색') + _tpColorRow(st.color);
  h += _tpH('선 모양') + `<div class="tp-opts">` +
    TRK_DASHES.map(([k, nm]) => _tpChip(act('tpStyleSet', 'dash', k), nm, st.dash === k)).join('') + `</div>`;
  h += _tpH('굵기') + `<div class="tp-opts">` +
    TRK_WEIGHTS.map(w => _tpChip(act('tpStyleSet', 'weight', w), `${w}px`, +st.weight === w)).join('') + `</div>`;
  h += _tpH('덧붙이기') + `<div class="tp-opts">` +
    _tpChip(act('tpStyleSet', 'arrows'), '➤ 방향 화살표', st.arrows) +
    _tpChip(act('tpStyleSet', 'casing'), '▭ 테두리', st.casing) +
    _tpChip(act('tpStyleSet', 'dots'), '● 지점 점', st.dots) + `</div>` +
    `<div style="color:#4a5563;font-size:10px;line-height:1.5;margin-bottom:6px;">테두리는 선 밑에 어두운 띠를 깔아 위성지도에서도 선이 떠 보이게 합니다. ` +
    `화살표는 트랙을 따라가는 방향(처음 → 끝)을 가리킵니다.</div>`;
  return h;
}

// ══════════════════════════════════════════════════════════════════
//  파일(GPX · KML) — 내보내기 · 가져오기
// ══════════════════════════════════════════════════════════════════
// 글은 10-tools 의 gpxDoc · gpxWpt · gpxRte · kmlDoc 로 쓴다
function _gpxPts(pts) { return gpxDoc(pts.map(p => gpxWpt(p, p.icon)).join('\n')); }
function _kmlPts(pts, docName) {
  return kmlDoc(docName || 'Points', pts.map(p => `<Placemark><name>${escHtml(p.name)}</name><Point><coordinates>${p.lon},${p.lat},0</coordinates></Point></Placemark>`).join('\n'));
}
function _gpxTrack(t) { return gpxDoc(gpxRte(t.name, t.pts)); }
// KML 은 선 모양(색·굵기)도 담는다 — 구글어스 등에서 같은 색으로 보인다
function _kmlTrack(t, st) {
  const s = st || TRK_DEFAULT_ST, c = String(s.color || '#00e5ff').replace('#', '');
  const abgr = c.length === 6 ? `ff${c.slice(4, 6)}${c.slice(2, 4)}${c.slice(0, 2)}` : 'ffffe500';
  return kmlDoc(t.name, `<Style id="s"><LineStyle><color>${abgr}</color><width>${s.weight || 3}</width></LineStyle></Style>\n` +
    `<Placemark><name>${escHtml(t.name)}</name><styleUrl>#s</styleUrl><LineString><coordinates>\n` +
    t.pts.map(p => `${p.lon},${p.lat},0`).join(' ') + `\n</coordinates></LineString></Placemark>`);
}
function tpExportPoints(fmt) {
  const cf = _curFolder(); if (!cf) return;
  const shown = cf.folder.pts.filter(p => p.show);
  const pts = shown.length ? shown : cf.folder.pts;
  if (!pts.length) { uiAlert('내보낼 포인트가 없습니다.'); return; }
  const base = cf.folder.name.replace(/[^\w가-힣]+/g, '_');
  // 포인트에 제 기호가 없으면 폴더 기호를 GPX <sym> 으로(가민 기호일 때)
  if (fmt === 'gpx') _trkDownload(base + '.gpx', _gpxPts(pts.map(p => Object.assign({}, p, { icon: p.icon || cf.folder.icon }))), 'application/gpx+xml');
  else _trkDownload(base + '.kml', _kmlPts(pts, cf.folder.name), 'application/vnd.google-earth.kml+xml');
}
function tpExportTrack(ti, fmt) {
  const r = _tpTrk(ti); if (!r) return;
  const base = r.t.name.replace(/[^\w가-힣]+/g, '_');
  if (fmt === 'gpx') _trkDownload(base + '.gpx', _gpxTrack(r.t), 'application/gpx+xml');
  else _trkDownload(base + '.kml', _kmlTrack(r.t, tpTrkStyle(r.fd)), 'application/vnd.google-earth.kml+xml');
}
function _parsePointsFile(text) {
  const g = gpxRead(text), doc = g.doc, out = [];   // 10-notam
  g.wpts.forEach(w => {
    const ll = w && extLatLon(w.lat, w.lon);   // 바깥 파일 — 범위 안만
    if (!ll) return;
    const o = { name: extName(w.name, 'PT', 40), lat: +ll[0].toFixed(6), lon: +ll[1].toFixed(6) };
    // 가민 기호 이름(<sym>) → 이 앱의 가민 스타일 기호(19-ptsym.js)
    if (w.sym && typeof ptSymFromGarmin === 'function') { const ic = ptSymFromGarmin(w.sym); if (ic) o.icon = ic; }
    out.push(o);
  });
  Array.from(doc.getElementsByTagNameNS('*', 'Placemark')).forEach(pm => {
    const pt = pm.getElementsByTagNameNS('*', 'Point')[0]; if (!pt) return;
    const co = pt.getElementsByTagNameNS('*', 'coordinates')[0]; if (!co) return;
    const [lon, lat] = co.textContent.trim().split(',').map(Number);
    const ll = extLatLon(lat, lon);
    if (!ll) return;
    const nm = pm.getElementsByTagNameNS('*', 'name')[0];
    out.push({ name: extName(nm && nm.textContent, 'PT', 40), lat: +ll[0].toFixed(6), lon: +ll[1].toFixed(6) });
  });
  return out;
}
function _parseTrackFile(text) {
  const g = gpxRead(text), doc = g.doc;   // 10-notam
  let pts = [];
  [].concat(...g.rtes.map(r => r.pts), ...g.trks.map(k => k.pts)).forEach(p => {
    const o = { ident: extIdent(p.name) || undefined, lat: p.lat, lon: p.lon };
    if (p.altM != null) o.altM = p.altM;
    if (p.t != null) o.t = p.t;
    pts.push(o);
  });
  if (!pts.length) {          // KML gx:Track
    const whens = Array.from(doc.getElementsByTagNameNS('*', 'when'));
    const coords = Array.from(doc.getElementsByTagNameNS('*', 'coord'));
    coords.forEach((c, i) => {
      const [lon, lat, alt] = c.textContent.trim().split(/\s+/).map(Number);
      if (isNaN(lat)) return;
      const o = { lat, lon };
      if (!isNaN(alt)) o.altM = alt;
      if (whens[i]) { const ms = Date.parse(whens[i].textContent); if (!isNaN(ms)) o.t = ms; }
      pts.push(o);
    });
  }
  if (!pts.length) {          // KML LineString
    const ls = doc.getElementsByTagNameNS('*', 'LineString')[0];
    const co = ls && ls.getElementsByTagNameNS('*', 'coordinates')[0];
    if (co) co.textContent.trim().split(/\s+/).forEach(c => {
      const [lon, lat, alt] = c.split(',').map(Number);
      if (isNaN(lat)) return;
      const o = { lat, lon };
      if (!isNaN(alt) && alt !== 0) o.altM = alt;
      pts.push(o);
    });
  }
  // 바깥 파일 — 범위 밖 좌표 · 수가 아닌 고도는 버린다
  pts = pts.filter(p => extLatLon(p.lat, p.lon));
  pts.forEach(p => { if (p.altM != null && !Number.isFinite(p.altM)) delete p.altM; });
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t != null && pts[i - 1].t != null) {
      const dtH = (pts[i].t - pts[i - 1].t) / 3600000;
      if (dtH > 0) pts[i].spdKt = +(distance(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) / dtH).toFixed(1);
    }
  }
  return pts;
}
function tpImportPoints() {
  const cf = _curFolder(); if (!cf) return;
  const fi = tpFolderIdx;
  pickTextFile((text) => {
    let pts = []; try { pts = _parsePointsFile(text); } catch (e) { _swallow(e); }
    if (!pts.length) { uiAlert('파일에서 포인트를 찾지 못했습니다.\n(GPX wpt / KML Placemark Point 지원)'); return; }
    const f = tpFolders(), fd = f[fi]; if (!fd) return;
    fd.pts.push(...pts); _tpSave('tpFolders', f);
    uiAlert(`${pts.length}개 포인트를 "${fd.name}" 폴더에 가져왔습니다.`);
    _tpRefresh();
  });
}

// ── 저장소(GitHub Pages)의 공용 포인트 (points/index.json) ──
async function tpRepoOpen() {
  try {
    const r = await fetch('points/index.json?_=' + Date.now());
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) { uiAlert('저장소에 등록된 포인트가 없습니다.\n(points/index.json 에 목록 추가)'); return; }
    _tpRepoList = list; _tpRepoView = true; _tpRefresh();
  } catch (e) { uiAlert('저장소 목록을 불러오지 못했습니다.\n' + e.message + '\n(points/index.json 확인)'); }
}
function tpRepoBack() { _tpRepoView = false; _tpRefresh(); }
async function tpRepoImport(i) {
  const e = _tpRepoList && _tpRepoList[i]; if (!e || !e.file) return;
  try {
    const r = await fetch('points/' + e.file + '?_=' + Date.now());
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const pts = _parsePointsFile(await r.text());
    if (!pts.length) { uiAlert('파일에서 포인트를 찾지 못했습니다: ' + e.file); return; }
    const fname = String(e.folder || e.name || e.file);
    const f = tpFolders();
    let fd = f.find(x => x.name === fname);
    if (!fd) { fd = { name: fname, pts: [] }; if (e.icon) fd.icon = e.icon; else fd.mk = _tpDefaultMk(f.length, f); f.push(fd); }
    fd.pts.push(...pts); _tpSave('tpFolders', f); _tpRenderMapPoints();
    uiAlert(`${pts.length}개 포인트를 "${fname}" 폴더로 가져왔습니다.`);
    _tpRepoView = false; tpFolderIdx = null; _tpRefresh();
  } catch (err) { uiAlert('가져오기 실패: ' + err.message); }
}

// ══════════════════════════════════════════════════════════════════
//  화면
// ══════════════════════════════════════════════════════════════════
function tpSetTab(t) { tpTab = t; tpFolderIdx = null; tpTrkFolderIdx = null; _tpIconPick = null; _tpStyleEdit = null; _tpRepoView = false; _tpRefresh(); }

// 기기 자료 지키기(00-storage) — 사본 · 보호 상태와 백업 파일 안내. 폴더 목록 위에 한 줄.
// 앱을 지우거나 브라우저 자료를 지우면 기기 안 사본도 지워지므로, 자료가 있는데 백업 파일이 오래됐으면 눈에 띄게 알린다.
const TP_BACKUP_OLD_D = 14;
function tpKeepHtml() {
  const at = +appStore.get('keepBackupAt', 0) || 0, days = at ? Math.floor((Date.now() - at) / 864e5) : -1;
  let n = 0;
  try { n = tpFolders().reduce((a, f) => a + f.pts.length, 0) + tpTrkFolders().reduce((a, f) => a + f.trks.length, 0); } catch (e) { _swallow(e); }
  const warn = n > 0 && (days < 0 || days >= TP_BACKUP_OLD_D);
  const prot = KEEP.off ? '기기 안 사본을 쓸 수 없습니다' : '이 기기 안에 사본을 함께 둡니다' + (KEEP.persisted ? ' · 지워지지 않게 보호' : '');
  const when = days < 0 ? '없음' : days < 1 ? '오늘' : `${days}일 전`;
  return `<div class="tp-keep${warn ? ' warn' : ''}">` +
    `<div class="tp-keep-t">🛡 ${prot} · 마지막 백업 파일: <b>${when}</b></div>` +
    (warn ? `<div class="tp-keep-d">앱을 지우거나 브라우저의 사이트 데이터를 지우면 사본도 지워집니다. 백업 파일을 저장해 두세요.</div>` : '') +
    `<div class="ui-btns"><div ${act('backupExport')} class="ui-btn sm primary">💾 백업 파일 저장</div>` +
    (n ? '' : `<div ${act('backupImport')} class="ui-btn sm warn">♻ 백업 파일에서 되살리기</div>`) + `</div></div>`;
}
function renderTrackPointScreen(container, footer, title) {
  title.innerText = '포인트 · 트랙';
  const tabBtn = (id, label) => {
    const on = tpTab === id;
    return `<button data-act="tpSetTab" data-arg='["${id}"]' style="flex:1;padding:6px 2px;font-size:11px;font-weight:bold;cursor:pointer;` +
      `border-radius:4px;background:${on ? '#002733' : '#111'};color:${on ? '#00e5ff' : '#556'};` +
      `border:1px solid ${on ? '#00e5ff' : '#2a2a2a'};font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">${label}</button>`;
  };
  const tabs = `<div style="display:flex;gap:5px;margin-bottom:8px;">${tabBtn('POINT', '● POINT')}${tabBtn('TRACK', '━ TRACK')}</div>`;
  const btnC = (attrs, label, col) => `<div ${attrs} class="ui-btn block ${_btnKind(col)}">${label}</div>`;
  const small = (attrs, label, col) => `<span ${attrs} class="ui-btn sm ${_btnKind(col)}">${label}</span>`;
  const backBtn = (attrs, label) => `<div ${attrs} class="ui-btn primary sm" style="margin-bottom:7px;">${label}</div>`;
  let body = '';

  // 저장소 포인트 목록
  if (_tpRepoView) {
    const list = _tpRepoList || [];
    container.innerHTML = backBtn(act('tpRepoBack'), '☰ 뒤로') +
      `<div style="color:#00e5ff;font-size:12px;font-weight:bold;margin-bottom:6px;">☁ 저장소 포인트</div>` +
      list.map((e, i) =>
        `<div ${act('tpRepoImport', i)} style="display:flex;align-items:center;gap:6px;padding:9px 8px;margin-bottom:4px;border:1px solid #1e2630;border-radius:4px;background:#0a1116;cursor:pointer;">` +
          `<span style="font-size:18px;">${escHtml(e.icon || '📥')}</span>` +
          `<div style="flex:1;min-width:0;"><div style="color:#cdd6df;font-size:11px;font-weight:bold;">${escHtml(e.name || e.file)}</div>` +
          `<div style="color:#667;font-size:10px;">${escHtml(e.file)}${e.folder ? ' → ' + escHtml(e.folder) + ' 폴더' : ''}</div></div>` +
          `<span style="color:#00e5ff;font-size:10px;font-weight:bold;">가져오기 ›</span></div>`).join('');
    footer.innerHTML = cduFooter(tpRepoBack);
    return;
  }
  // 폴더 모양 고치기
  if (_tpStyleEdit) {
    const h = _tpRenderStyleEditor();
    if (h !== null) {
      container.innerHTML = h + `<div ${act('tpStyleClose')} style="text-align:center;padding:9px;border:1px solid #00e5ff;border-radius:4px;` +
        `background:#00303c;color:#00e5ff;font-size:11px;font-weight:bold;cursor:pointer;">✓ 완료</div>`;
      footer.innerHTML = cduFooter(tpStyleClose);
      return;
    }
  }
  // 포인트 하나의 아이콘 고르기
  if (_tpIconPick) {
    const fd = tpFolders()[_tpIconPick.fi], p = fd && fd.pts[_tpIconPick.pi];
    const mk = tpFolderMk(fd || {});
    container.innerHTML =
      `<div style="color:#00e5ff;font-size:12px;font-weight:bold;margin-bottom:2px;">포인트 아이콘 — ${escHtml(p ? p.name : '')}</div>` +
      `<div style="color:#667;font-size:10px;margin-bottom:8px;">이 포인트만 다른 아이콘으로 보이게 합니다</div>` +
      `<div ${act('tpApplyIcon', '')} style="display:flex;align-items:center;gap:8px;padding:8px;margin-bottom:8px;border:1px solid ${p && !p.icon ? '#00e5ff' : '#1e2630'};border-radius:6px;background:#0a1116;cursor:pointer;">` +
        `${tpMarkerHtml(mk, mk.shape === 'emoji' ? (fd && fd.icon || '📍') : null, '', false)}<span style="color:#cdd6df;font-size:11px;font-weight:bold;">폴더 모양 따르기</span></div>` +
      (typeof ptSymPickerHtml === 'function'
        ? `<div style="margin-bottom:10px;">${ptSymPickerHtml(p && p.icon, 'tpApplyIcon', TP_ICONS)}</div>`
        : `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px;">` +
          TP_ICONS.map(em => `<div ${act('tpApplyIcon', em)} style="text-align:center;font-size:26px;padding:10px 0;border:1px solid ${p && p.icon === em ? '#00e5ff' : '#1e2630'};border-radius:6px;background:#0a1116;cursor:pointer;">${em}</div>`).join('') +
          `</div>`) +
      `<div ${act('tpIconCancel')} style="text-align:center;padding:8px;border:1px solid #5a2a2a;border-radius:4px;color:#ff8a80;font-size:11px;font-weight:bold;cursor:pointer;">취소</div>`;
    footer.innerHTML = cduFooter(tpIconCancel);
    return;
  }

  if (tpTab === 'POINT') {
    if (tpFolderIdx === null) {
      const folders = tpFolders();
      body += tpKeepHtml();
      body += `<div class="ui-btns">` + btnC(act('tpFolderAdd'), '＋ 새 폴더') + btnC(act('tpRepoOpen'), '☁ 저장소에서 불러오기', '#8ac6ff') + `</div>`;
      body += folders.length ? folders.map((fd, i) => {
        const mk = tpFolderMk(fd);
        return `<div class="tp-folder-row" style="display:flex;align-items:center;gap:7px;padding:8px 8px;margin-bottom:4px;border:1px solid #1e2630;border-radius:4px;background:#0a1116;">` +
          `<div ${act('tpStyleOpen', 'pt', i)} title="모양" style="flex:0 0 30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:5px;background:#1a2530;">` +
            `${tpMarkerHtml(Object.assign({}, mk, { size: 'M' }), mk.shape === 'emoji' ? (fd.icon || '📍') : null, '', false)}</div>` +
          `<div ${act('tpFolderOpen', i)} style="flex:1;min-width:0;cursor:pointer;">` +
            `<div style="color:#00e5ff;font-size:12px;font-weight:bold;">${escHtml(fd.name)}</div>` +
            `<div style="color:#667;font-size:10px;">${fd.pts.length}개 포인트 · 표시 ${fd.pts.filter(p => p.show).length}</div></div>` +
          small(act('tpStyleOpen', 'pt', i), '🎨', '#8ac6ff') +
          small(act('tpFolderRename', i), '이름') +
          small(act('tpFolderDel', i), '✕', '#ff8a80', '#5a2a2a') +
          `<span ${act('tpFolderOpen', i)} style="cursor:pointer;color:#00e5ffaa;font-size:14px;">›</span></div>`;
      }).join('') : `<div class="ui-empty tight"><div class="ui-empty-ic">📍</div><div class="ui-empty-t">포인트 폴더가 없습니다</div><div class="ui-empty-d">"＋ 새 폴더" 로 묶음을 만들고 착륙장·장애물처럼 나눠 담으세요.<br>폴더마다 지도 기호(모양·색)를 다르게 정할 수 있습니다.</div></div>`;
    } else {
      const cf = _curFolder();
      if (!cf) { tpFolderIdx = null; return renderTrackPointScreen(container, footer, title); }
      const fd = cf.folder, pts = fd.pts, selN = _tpSelCount(), mk = tpFolderMk(fd);
      body += backBtn(act('tpFolderBack'), '☰ 폴더 목록') +
        `<div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">` +
          `<div style="flex:0 0 auto;">${tpMarkerHtml(Object.assign({}, mk, { size: 'M' }), mk.shape === 'emoji' ? (fd.icon || '📍') : null, '', false)}</div>` +
          `<div style="flex:1;min-width:0;color:#00e5ff;font-size:12px;font-weight:bold;">${escHtml(fd.name)}</div>` +
          small(act('tpStyleOpen', 'pt', tpFolderIdx), '🎨 모양', '#8ac6ff') + `</div>` +
        `<div style="color:#667;font-size:10px;margin-bottom:6px;">✓ 체크한 포인트가 지도에 표시됩니다 · 🎨 로 이 폴더의 기호를 정합니다</div>`;
      body += `<div class="ui-btns">` +
        btnC(act('tpAddPoint', 'pos'), '＋ 현재위치') + btnC(act('tpAddPoint', 'cross'), '＋ 지도중심') + btnC(act('tpAddPoint', 'manual'), '＋ 좌표입력') + `</div>`;
      body += `<div class="ui-btns">` +
        btnC(act('tpSelAll'), '전체표시') + btnC(act('tpSelNone'), '전체숨김') +
        btnC(act('tpExportPoints', 'gpx'), `GPX${selN ? '(' + selN + ')' : ''}`, '#8ac6ff') +
        btnC(act('tpExportPoints', 'kml'), `KML${selN ? '(' + selN + ')' : ''}`, '#8bc34a') +
        btnC(act('tpImportPoints'), '가져오기', '#ffcc44') + `</div>`;
      body += pts.length ? pts.map((p, i) => {
        const sel = !!p.show;
        return `<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;margin-bottom:4px;border:1px solid ${sel ? '#00e5ff' : '#1e2630'};border-radius:4px;background:${sel ? '#001e28' : '#0a1116'};">` +
          `<div ${act('tpSelToggle', i)} style="flex:0 0 26px;width:26px;height:26px;border-radius:4px;border:1.5px solid ${sel ? '#00e5ff' : '#3a4653'};display:flex;align-items:center;justify-content:center;color:#00e5ff;font-size:15px;font-weight:bold;cursor:pointer;">${sel ? '✓' : ''}</div>` +
          `<div ${act('tpPickIcon', 'point', tpFolderIdx, i)} title="아이콘" style="flex:0 0 22px;display:flex;justify-content:center;cursor:pointer;">` +
            `${tpMarkerHtml(Object.assign({}, mk, { size: 'S' }), p.icon || (mk.shape === 'emoji' ? (fd.icon || '📍') : null), '', false)}</div>` +
          `<div style="flex:1;min-width:0;"><div style="color:#cdd6df;font-size:11px;font-weight:bold;">${escHtml(p.name)}</div>` +
          `<div style="color:#667;font-size:10px;">${coordFmt(p.lat, p.lon)}</div></div>` +
          small(act('tpNavPoint', i), '→ 항법', '#00e5ff') +
          small(act('tpDelPoint', i), '✕', '#ff8a80', '#5a2a2a') + `</div>`;
      }).join('') : `<div class="ui-empty tight"><div class="ui-empty-ic">＋</div><div class="ui-empty-t">이 폴더에 포인트가 없습니다</div><div class="ui-empty-d">위의 현재위치 · 지도중심 · 좌표입력 으로 넣거나<br>GPX·KML 파일을 가져오세요.</div></div>`;
    }
  } else {
    // REC 로 녹화한 실제 비행(시각 포함)은 따로 모아 다시 볼 수 있다(13-logbook.js)
    body += `<div ${act('switchMode', 'FLIGHTLOG')} style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;margin-bottom:8px;` +
      `border:1px solid #00e5ff66;border-radius:5px;background:#001e28;cursor:pointer;">` +
      `<div><div style="color:#00e5ff;font-size:12px;font-weight:bold;">✈ 비행 기록 · 다시 보기</div>` +
      `<div style="color:#567;font-size:10px;margin-top:1px;">비행 시작으로 녹화한 비행을 지도에서 재생(고도·속도·항적)</div></div>` +
      `<div style="color:#00e5ff;font-size:14px;">›</div></div>`;
    if (tpTrkFolderIdx === null) {
      const folders = tpTrkFolders();
      body += tpKeepHtml();
      body += `<div class="ui-btns">` + btnC(act('tpTrkFolderAdd'), '＋ 새 트랙 폴더') + `</div>`;
      body += folders.length ? folders.map((fd, i) => {
        const st = tpTrkStyle(fd);
        return `<div class="tp-folder-row" style="display:flex;align-items:center;gap:7px;padding:8px 8px;margin-bottom:4px;border:1px solid #1e2630;border-radius:4px;background:#0a1116;">` +
          `<div ${act('tpStyleOpen', 'trk', i)} title="선 모양" style="flex:0 0 54px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:5px;background:#1a2530;">${tpTrkPreviewSvg(st, 46)}</div>` +
          `<div ${act('tpTrkFolderOpen', i)} style="flex:1;min-width:0;cursor:pointer;">` +
            `<div style="color:#00e5ff;font-size:12px;font-weight:bold;">${escHtml(fd.name)}</div>` +
            `<div style="color:#667;font-size:10px;">${fd.trks.length}개 트랙 · 표시 ${fd.trks.filter(t => t.show).length}</div></div>` +
          small(act('tpStyleOpen', 'trk', i), '🎨', '#8ac6ff') +
          small(act('tpTrkFolderRename', i), '이름') +
          small(act('tpTrkFolderDel', i), '✕', '#ff8a80', '#5a2a2a') +
          `<span ${act('tpTrkFolderOpen', i)} style="cursor:pointer;color:#00e5ffaa;font-size:14px;">›</span></div>`;
      }).join('') : `<div class="ui-empty tight"><div class="ui-empty-ic">━</div><div class="ui-empty-t">트랙 폴더가 없습니다</div><div class="ui-empty-d">"＋ 새 트랙 폴더" 로 만들고, 폴더마다 선 색·모양을 정하세요.</div></div>`;
    } else {
      const cf = _tpCurTrkFolder();
      if (!cf) { tpTrkFolderIdx = null; return renderTrackPointScreen(container, footer, title); }
      const fd = cf.folder, st = tpTrkStyle(fd);
      body += backBtn(act('tpTrkFolderBack'), '☰ 트랙 폴더 목록') +
        `<div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">` +
          `<div style="flex:0 0 auto;">${tpTrkPreviewSvg(st, 40)}</div>` +
          `<div style="flex:1;min-width:0;color:#00e5ff;font-size:12px;font-weight:bold;">${escHtml(fd.name)}</div>` +
          small(act('tpStyleOpen', 'trk', tpTrkFolderIdx), '🎨 선 모양', '#8ac6ff') + `</div>` +
        `<div style="color:#667;font-size:10px;margin-bottom:6px;">✓ 체크한 트랙이 지도에 함께 표시됩니다 · 🎨 로 이 폴더의 선을 정합니다</div>`;
      body += `<div class="ui-btns">` +
        btnC(act('tpSaveTrackFromFP'), '＋ 비행계획을 트랙으로') + btnC(act('tpImportTrack'), '가져오기', '#ffcc44') + `</div>`;
      body += `<div class="ui-btns">` + btnC(act('tpTrkShowAll'), '전체표시') + btnC(act('tpTrkHideAll'), '전체숨김') + `</div>`;
      body += fd.trks.length ? fd.trks.map((t, i) => {
        const shown = !!t.show;
        return `<div style="padding:7px 8px;margin-bottom:4px;border:1px solid ${shown ? '#00e5ff' : '#1e2630'};border-radius:4px;background:${shown ? '#001e28' : '#0a1116'};">` +
          `<div style="display:flex;align-items:center;gap:6px;">` +
            `<div ${act('tpTrkToggle', i)} style="flex:0 0 26px;width:26px;height:26px;border-radius:4px;border:1.5px solid ${shown ? '#00e5ff' : '#3a4653'};display:flex;align-items:center;justify-content:center;color:#00e5ff;font-size:15px;font-weight:bold;cursor:pointer;">${shown ? '✓' : ''}</div>` +
            `<div style="flex:1;min-width:0;"><div style="color:#cdd6df;font-size:11px;font-weight:bold;">${escHtml(t.name)}</div>` +
            `<div style="color:#667;font-size:10px;">${t.pts.length}개 지점 · ${uDist(_tpTrkLen(t))}</div></div>` +
            small(act('tpShowTrack', i), '⌖ 지도', '#00e5ff') +
            small(act('tpDelTrack', i), '✕', '#ff8a80', '#5a2a2a') + `</div>` +
          `<div class="ui-btns" style="margin:5px 0 0;">` +
            btnC(act('tpLoadTrack', i), '비행계획으로', '#00e5ff') +
            btnC(act('tpExportTrack', i, 'gpx'), 'GPX', '#8ac6ff') + btnC(act('tpExportTrack', i, 'kml'), 'KML', '#8bc34a') +
            btnC(act('tpMoveTrack', i), '폴더 이동', '#cdd6df') + `</div></div>`;
      }).join('') : `<div class="ui-empty tight"><div class="ui-empty-ic">＋</div><div class="ui-empty-t">이 폴더에 트랙이 없습니다</div><div class="ui-empty-d">"＋ 비행계획을 트랙으로" 로 지금 계획을 담거나<br>GPX·KML 경로를 가져오세요.</div></div>`;
    }
  }
  container.innerHTML = tabs + body;
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.TRACKPOINT = renderTrackPointScreen;

appRegister({
  tpSetTab, tpFolderAdd, tpFolderOpen, tpFolderBack, tpFolderRename, tpFolderDel,
  markHere, tpAddPoint, tpDelPoint, tpNavPoint, tpSelToggle, tpSelAll, tpSelNone,
  tpPickIcon, tpApplyIcon, tpIconCancel, tpExportPoints, tpImportPoints,
  tpRepoOpen, tpRepoBack, tpRepoImport,
  tpTrkFolderAdd, tpTrkFolderOpen, tpTrkFolderBack, tpTrkFolderRename, tpTrkFolderDel,
  tpSaveTrackFromFP, tpImportTrack, tpTrkToggle, tpTrkShowAll, tpTrkHideAll, tpShowTrack,
  tpDelTrack, tpLoadTrack, tpMoveTrack, tpExportTrack,
  tpStyleOpen, tpStyleClose, tpStyleSet, tpStyleResetPoints,
  tpMapHide, tpMapAddFpl, tpMapDirect,   // 지도 포인트 설명창 단추(data-onclick)
});

// 줌·이동 — '확대 시' 이름표와 방향 화살표를 다시 놓는다
let _tpLblZoomOn = null;
leafMap.on('zoomend', () => {
  try {
    const on = leafMap.getZoom() >= TP_LABEL_AUTO_Z;
    if (on !== _tpLblZoomOn) {
      _tpLblZoomOn = on;
      if (tpFolders().some(fd => tpFolderMk(fd).label === 'auto' && fd.pts.some(p => p.show))) _tpRenderMapPoints();
    }
  } catch (e) { _swallow(e); }
});
appOn('map:view', _tpRenderArrows);

// 보호 결과가 나오면 열린 화면의 안내 줄을 고친다
appOn('keep:persist', () => _tpRefresh());
// 시작할 때 저장해 둔 표시 상태로 그린다
try { _tpRenderMapPoints(); tpRenderTracks(); } catch (e) { _swallow(e); }
