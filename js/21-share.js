// ══════════════════════════════════════════════════════════════════
//  21-share — 포인트 · 트랙 폴더 공유 · 비행계획 공유 · 트랙 파일을 비행계획으로
// ══════════════════════════════════════════════════════════════════
//  · 공유는 한 창(시트)에서 고른다 — 링크(카톡 · 문자, 받는 쪽에서 앱이 열리며 바로 들어간다) ·
//    파일(GPX, 다른 GPS 앱 · 가민에서도 열린다) · 글 복사 · QR(비행계획)
//    파일 공유는 기기가 받아 주면(Web Share) 공유 창으로, 아니면 내려받기로.
//  · 폴더 GPX 에는 폴더 이름과 모양(기호 · 선 색)을 함께 담는다 — 이 앱으로 받으면 그대로 되살아난다.
//  · 트랙 파일(GPX trk/rte · KML)을 열어 비행계획으로: 점이 많으면(녹화 항적) 모양을 지키며
//    웨이포인트 몇십 개로 줄이고, 원래 선은 '가져온 트랙' 폴더에 남겨 지도에 함께 보인다.
const _shX = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const _shSafe = s => String(s || 'share').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
const SH_LINK_MAX = 6000;        // 링크가 이보다 길면 파일로만(메신저가 자르는 일이 있다)
const SH_STYLE_TAG = 'navaid-style:';

// ── 파일 · 링크 보내기 ───────────────────────────────────────────
async function shareFile(name, text, mime, title) {
  try {
    const f = new File([text], name, { type: mime || 'application/gpx+xml' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], title: title || name });
      return 'shared';
    }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); }
  _trkDownload(name, text, mime || 'application/gpx+xml');
  uiToast(`${name}을(를) 내려받았습니다 — 카톡 · 메일에 첨부해 보내세요`, '', 5000);
  return 'download';
}
async function shareLink(url, title, text) {
  try { if (navigator.share) { await navigator.share({ title, text, url }); return 'shared'; } }
  catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); }
  try { await navigator.clipboard.writeText(`${text ? text + '\n' : ''}${url}`); uiToast('링크를 복사했습니다 — 카톡 · 문자에 붙여 넣으세요'); return 'copied'; }
  catch (e) { uiAlert(url); return 'shown'; }
}
async function shareText(text, title) {
  try { if (navigator.share) { await navigator.share({ title, text }); return 'shared'; } } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); }
  try { await navigator.clipboard.writeText(text); uiToast('글을 복사했습니다'); return 'copied'; } catch (e) { uiAlert(text); return 'shown'; }
}
let _shCur = null;      // 지금 시트가 보내려는 것 { kind, … }
function _shSheet(title, sub, rows) {
  uiSheetOpen('share', title, `<div class="sh-sub">${sub}</div>` + rows.map(r =>
    `<div class="sh-row${r.off ? ' off' : ''}" ${r.off ? '' : act('shareDo', r.k)}>${icon(r.ic)}<span><b>${r.t}</b><small>${r.d}</small></span></div>`).join(''));
}

// ══════════════════════════════════════════════════════════════════
//  5. 비행계획 공유
// ══════════════════════════════════════════════════════════════════
function fplText(plan) {
  const w = plan.wps, L = [`[비행계획] ${plan.name}`];
  let tot = 0;
  w.forEach((p, i) => {
    if (!i) { L.push(`${p.ident}`); return; }
    const d = distance(w[i - 1].lat, w[i - 1].lon, p.lat, p.lon), c = toMag(bearing(w[i - 1].lat, w[i - 1].lon, p.lat, p.lon));
    tot += d;
    L.push(` → ${p.ident}  ${String(Math.round(c) || 360).padStart(3, '0')}° ${d.toFixed(1)}NM`);
  });
  L.push(`총 ${tot.toFixed(1)}NM · ${w.length} WPT`);
  return L.join('\n');
}
function fplShareOpen(plan) {
  const p = plan || { name: _fplDefaultName(S.wps), wps: S.wps.map(w => ({ ident: w.ident, lat: w.lat, lon: w.lon })) };
  if (!p.wps || p.wps.length < 1) { uiToast('보낼 비행계획이 없습니다', 'warn'); return false; }
  const url = fplShareUrl(p);
  _shCur = { kind: 'fpl', plan: p, url };
  _shSheet('비행계획 공유', `${escHtml(p.name)} · ${p.wps.length} WPT`, [
    { k: 'link', ic: 'link', t: '링크로 보내기', d: '카톡 · 문자 — 받는 사람이 누르면 이 앱이 열리며 계획이 들어갑니다', off: url.length > SH_LINK_MAX },
    { k: 'gpx', ic: 'download', t: 'GPX 파일로 보내기', d: '다른 GPS 앱 · 가민에서도 열립니다' },
    { k: 'text', ic: 'copy', t: '글로 보내기', d: '지점 · 방위 · 거리 목록' },
    { k: 'qr', ic: 'qr', t: 'QR 로 주고받기', d: '인터넷 · 같은 와이파이가 없어도 — 옆 사람 카메라나 이 앱의 "QR · 링크로 받기"로' },
  ]);
  return true;
}
function fplLibShare(id) { const p = fplLib().find(x => x.id === id); if (p) fplShareOpen({ name: p.name, wps: p.wps }); }

// ══════════════════════════════════════════════════════════════════
//  4. 포인트 · 트랙 폴더 공유
// ══════════════════════════════════════════════════════════════════
function _shStyleDesc(o) { return `<desc>${_shX(SH_STYLE_TAG + JSON.stringify(o))}</desc>`; }
// 포인트 폴더 → GPX(wpt · 가민 기호) — 폴더 이름 · 기호 · 모양은 metadata 에
function ptFolderGpx(fd) {
  const st = { kind: 'pt', icon: fd.icon || null, mk: fd.mk || null };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPS Navaid" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `<metadata><name>${_shX(fd.name)}</name>${_shStyleDesc(st)}</metadata>\n` +
    fd.pts.map(p => {
      const ic = p.icon || fd.icon, gx = ic && typeof ptSymGarmin === 'function' ? ptSymGarmin(ic) : null;
      return `<wpt lat="${(+p.lat).toFixed(6)}" lon="${(+p.lon).toFixed(6)}"><name>${_shX(p.name)}</name>${gx ? `<sym>${_shX(gx)}</sym>` : ''}` +
        `${p.icon ? `<desc>${_shX(SH_STYLE_TAG + JSON.stringify({ icon: p.icon }))}</desc>` : ''}</wpt>`;
    }).join('\n') + `\n</gpx>`;
}
// 트랙 폴더 → GPX(트랙마다 rte 하나) — 선 모양은 metadata 에
function trkFolderGpx(fd) {
  const st = { kind: 'trk', st: fd.st || null };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPS Navaid" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `<metadata><name>${_shX(fd.name)}</name>${_shStyleDesc(st)}</metadata>\n` +
    fd.trks.map(t => `<rte><name>${_shX(t.name)}</name>\n` +
      t.pts.map(p => `<rtept lat="${(+p.lat).toFixed(6)}" lon="${(+p.lon).toFixed(6)}">${p.altM != null ? `<ele>${(+p.altM).toFixed(1)}</ele>` : ''}<name>${_shX(p.ident || '')}</name></rtept>`).join('\n') +
      `\n</rte>`).join('\n') + `\n</gpx>`;
}
// 링크(#tpf=) — 폴더 하나를 주소 뒤에 싣는다. 받으면 같은 이름 · 모양의 새 폴더로 들어간다
function folderShareData(kind, fd) {
  return kind === 'pt'
    ? { k: 'pt', n: fd.name, i: fd.icon || null, m: fd.mk || null, p: fd.pts.map(p => [p.name, +(+p.lat).toFixed(5), +(+p.lon).toFixed(5), p.icon || 0]) }
    : { k: 'trk', n: fd.name, s: fd.st || null, t: fd.trks.map(t => [t.name, t.pts.map(p => [p.ident || '', +(+p.lat).toFixed(5), +(+p.lon).toFixed(5)])]) };
}
function folderShareUrl(kind, fd) {
  return `${location.origin}${location.pathname}#tpf=${encodeURIComponent(JSON.stringify(folderShareData(kind, fd)))}`;
}
function folderShareOpen(kind, i) {
  const fd = (kind === 'pt' ? tpFolders() : tpTrkFolders())[+i];
  if (!fd) return false;
  const n = kind === 'pt' ? fd.pts.length : fd.trks.length;
  if (!n) { uiToast('빈 폴더입니다 — 보낼 것이 없습니다', 'warn'); return false; }
  const url = folderShareUrl(kind, fd);
  _shCur = { kind, fd, url };
  _shSheet(`${kind === 'pt' ? '포인트' : '트랙'} 폴더 공유`, `${escHtml(fd.name)} · ${kind === 'pt' ? `포인트 ${n}개` : `트랙 ${n}개`} — 이름 · 모양까지 함께 갑니다`, [
    { k: 'link', ic: 'link', t: '링크로 보내기', d: url.length > SH_LINK_MAX ? '폴더가 커서 링크로는 못 보냅니다 — 파일로 보내세요' : '카톡 · 문자 — 받는 사람이 누르면 같은 폴더가 생깁니다', off: url.length > SH_LINK_MAX },
    { k: 'gpx', ic: 'download', t: 'GPX 파일로 보내기', d: '다른 GPS 앱 · 가민 · 구글어스(KML 은 폴더 안에서)에서도 열립니다' },
    { k: 'qr', ic: 'qr', t: 'QR 로 주고받기', d: '인터넷 · 같은 와이파이가 없어도 — 받는 쪽은 이 앱의 "QR · 링크로 받기"로 비춥니다(크면 여러 장이 차례로)' },
    kind === 'pt' ? { k: 'text', ic: 'copy', t: '좌표 글로 보내기', d: '이름 · 위도 · 경도 목록' } : null,
  ].filter(Boolean));
  return true;
}
async function shareDo(k) {
  const c = _shCur; if (!c) return;
  const close = () => { try { uiSheetClose(); } catch (e) { _swallow(e); } };
  if (c.kind === 'fpl') {
    const p = c.plan;
    if (k === 'link') { close(); return shareLink(c.url, `비행계획 ${p.name}`, `${p.name} — 눌러서 받기`); }
    if (k === 'gpx') { close(); return shareFile(`fpl_${_shSafe(p.name)}.gpx`, fplLibGpx(p), 'application/gpx+xml', p.name); }
    if (k === 'text') { close(); return shareText(fplText(p), p.name); }
    if (k === 'qr') { close(); return qrShareOpen({ k: 'fpl', n: p.name, w: p.wps.map(w => [w.ident, +(+w.lat).toFixed(5), +(+w.lon).toFixed(5)]) }, p.name); }
    return;
  }
  const fd = c.fd;
  if (k === 'qr') { close(); return qrShareOpen(folderShareData(c.kind, fd), fd.name); }
  if (k === 'link') { close(); return shareLink(c.url, `${fd.name} 폴더`, `${fd.name} — 눌러서 받기`); }
  if (k === 'gpx') { close(); return shareFile(`${_shSafe(fd.name)}.gpx`, c.kind === 'pt' ? ptFolderGpx(fd) : trkFolderGpx(fd), 'application/gpx+xml', fd.name); }
  if (k === 'text' && c.kind === 'pt') {
    close();
    return shareText(`[포인트] ${fd.name}\n` + fd.pts.map(p => `${p.name}  ${(+p.lat).toFixed(5)}, ${(+p.lon).toFixed(5)}`).join('\n'), fd.name);
  }
}
// 받은 링크(#tpf=) — 새 폴더로 넣는다
async function folderCheckSharedHash() {
  const m = /[#&]tpf=([^&]+)/.exec(location.hash || '');
  if (!m) return null;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  let d = null; try { d = JSON.parse(decodeURIComponent(m[1])); } catch (e) { _swallow(e); }
  return folderImportData(d);
}
// 받은 폴더 자료 { k:'pt'|'trk', n, … } — 새 폴더로 넣는다(링크 · QR 이 함께 쓴다)
// 바깥에서 온 자료라 들어오는 문에서 다듬는다 — 이름 글자 거르기 · 좌표 범위 · 기호(TP_ICONS · 기호 모음)와
// 색(#rgb…)은 아는 것만 · 모르는 칸은 버린다(13-logbook extName · extIdent · 13-trackpoint tpSafeIcon · tpSafeMk · tpSafeTrkSt)
const SH_PTS_MAX = 2000, SH_TRKS_MAX = 200, SH_TRK_PTS_MAX = 5000;
async function folderImportData(d) {
  if (!d || typeof d !== 'object' || !d.n || !['pt', 'trk'].includes(d.k)) { uiAlert('받은 폴더를 읽지 못했습니다.'); return null; }
  const arr = v => (Array.isArray(v) ? v : []);
  const name = extName(d.n, d.k === 'pt' ? '받은 포인트' : '받은 트랙');
  if (d.k === 'pt') {
    const pts = [];
    for (const a of arr(d.p)) {
      if (pts.length >= SH_PTS_MAX) break;
      const ll = Array.isArray(a) && extLatLon(a[1], a[2]);
      if (!ll) continue;
      const ic = tpSafeIcon(a[3]);
      pts.push(Object.assign({ name: extName(a[0], 'PT', 40), lat: ll[0], lon: ll[1], show: true }, ic ? { icon: ic } : {}));
    }
    if (!(await uiConfirm(`공유받은 포인트 폴더 '${name}'(${pts.length}개)을(를) 넣을까요?`, { okText: '넣기', cancelText: '버리기' }))) return null;
    const ic = tpSafeIcon(d.i), mk = tpSafeMk(d.m);
    const f = tpFolders(); f.push(Object.assign({ name: _shUniq(f, name), pts }, ic ? { icon: ic } : {}, mk ? { mk } : {}));
    _tpSave('tpFolders', f); try { _tpRenderMapPoints(); } catch (e) { _swallow(e); }
    uiToast(`포인트 폴더 '${name}'을(를) 넣었습니다`);
    return { kind: 'pt', n: pts.length };
  }
  const trks = arr(d.t).slice(0, SH_TRKS_MAX).map(t => {
    if (!Array.isArray(t)) return null;
    const pts = [];
    for (const a of arr(t[1])) {
      if (pts.length >= SH_TRK_PTS_MAX) break;
      const ll = Array.isArray(a) && extLatLon(a[1], a[2]);
      if (ll) pts.push({ ident: extIdent(a[0], 'WP' + (pts.length + 1)), lat: ll[0], lon: ll[1] });
    }
    return { name: extName(t[0], 'TRK', 40), show: true, pts };
  }).filter(t => t && t.pts.length >= 2);
  if (!(await uiConfirm(`공유받은 트랙 폴더 '${name}'(트랙 ${trks.length}개)을(를) 넣을까요?`, { okText: '넣기', cancelText: '버리기' }))) return null;
  const st = tpSafeTrkSt(d.s);
  const f = tpTrkFolders(); f.push(Object.assign({ name: _shUniq(f, name), trks }, st ? { st } : {}));
  _tpSave('tpTrkFolders', f); try { tpRenderTracks(); } catch (e) { _swallow(e); }
  uiToast(`트랙 폴더 '${name}'을(를) 넣었습니다`);
  return { kind: 'trk', n: trks.length };
}
function _shUniq(list, name) { let n = name, k = 2; while (list.some(x => x.name === n)) n = `${name} (${k++})`; return n; }
setTimeout(() => { folderCheckSharedHash().catch(_swallow); }, 1200);

// 파일 하나를 폴더째로 — GPX 의 wpt 는 포인트 폴더, rte/trk 는 트랙 폴더(트랙마다 하나)로
function gpxFolderParse(text, fname) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const meta = doc.getElementsByTagNameNS('*', 'metadata')[0];
  const mName = meta && meta.getElementsByTagNameNS('*', 'name')[0];
  const mDesc = meta && meta.getElementsByTagNameNS('*', 'desc')[0];
  let style = null;
  if (mDesc && mDesc.textContent.startsWith(SH_STYLE_TAG)) { try { style = JSON.parse(mDesc.textContent.slice(SH_STYLE_TAG.length)); } catch (e) { _swallow(e); } }
  const docName = (mName && mName.textContent.trim()) || (doc.getElementsByTagNameNS('*', 'Document')[0]?.getElementsByTagNameNS('*', 'name')[0]?.textContent.trim()) ||
    String(fname || '가져온 폴더').replace(/\.(gpx|kml|xml)$/i, '');
  let pts = []; try { pts = _parsePointsFile(text); } catch (e) { _swallow(e); }
  // 포인트마다 실어 보낸 제 기호
  Array.from(doc.getElementsByTagNameNS('*', 'wpt')).forEach((w, i) => {
    const ds = w.getElementsByTagNameNS('*', 'desc')[0];
    if (ds && ds.textContent.startsWith(SH_STYLE_TAG) && pts[i]) { try { const o = JSON.parse(ds.textContent.slice(SH_STYLE_TAG.length)); if (o.icon) pts[i].icon = o.icon; } catch (e) { _swallow(e); } }
  });
  const trks = [];
  ['rte', 'trk'].forEach(tag => Array.from(doc.getElementsByTagNameNS('*', tag)).forEach((r, k) => {
    const nm = Array.from(r.children).find(c => c.localName === 'name');
    const P = Array.from(r.getElementsByTagNameNS('*', tag === 'rte' ? 'rtept' : 'trkpt')).map(p => {
      const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
      if (isNaN(lat) || isNaN(lon)) return null;
      const n = p.getElementsByTagNameNS('*', 'name')[0], el = p.getElementsByTagNameNS('*', 'ele')[0], tm = p.getElementsByTagNameNS('*', 'time')[0];
      const o = { ident: n ? n.textContent.trim() : '', lat, lon };
      if (el && !isNaN(parseFloat(el.textContent))) o.altM = parseFloat(el.textContent);
      if (tm) { const ms = Date.parse(tm.textContent); if (!isNaN(ms)) o.t = ms; }
      return o;
    }).filter(Boolean);
    if (P.length >= 2) trks.push({ name: (nm && nm.textContent.trim()) || `${docName} ${k + 1}`, pts: P, timed: P.some(p => p.t) });
  }));
  if (!trks.length) {           // KML 선 · gx:Track
    let P = []; try { P = _parseTrackFile(text); } catch (e) { _swallow(e); }
    if (P.length >= 2) trks.push({ name: docName, pts: P, timed: P.some(p => p.t) });
  }
  return { name: docName, style, pts, trks };
}
function folderImportFile(kind) {
  _tpPickFile((text, fname) => {
    let g = null; try { g = gpxFolderParse(text, fname); } catch (e) { _swallow(e); }
    if (!g) { uiAlert('파일을 읽지 못했습니다.'); return; }
    // 바깥 파일 — 이름 글자 거르기 · 좌표 범위 · 기호 · 색은 아는 것만(folderImportData 와 같은 규칙)
    const gName = extName(g.name, '가져온 폴더'), sty = g.style && typeof g.style === 'object' ? g.style : {};
    if (kind === 'pt') {
      const pts = g.pts.map(p => {
        const ll = p && extLatLon(p.lat, p.lon), ic = p && tpSafeIcon(p.icon);
        return ll ? Object.assign({ name: extName(p.name, 'PT', 40), lat: ll[0], lon: ll[1], show: true }, ic ? { icon: ic } : {}) : null;
      }).filter(Boolean).slice(0, SH_PTS_MAX);
      if (!pts.length) { uiAlert('파일에서 포인트를 찾지 못했습니다.\n(GPX wpt · KML Point)'); return; }
      const ic = tpSafeIcon(sty.icon), mk = tpSafeMk(sty.mk);
      const f = tpFolders();
      f.push(Object.assign({ name: _shUniq(f, gName), pts }, ic ? { icon: ic } : {}, mk ? { mk } : {}));
      _tpSave('tpFolders', f); try { _tpRenderMapPoints(); } catch (e) { _swallow(e); }
      uiToast(`포인트 폴더 '${gName}' — ${pts.length}개를 넣었습니다`);
    } else {
      const trks = g.trks.slice(0, SH_TRKS_MAX).map(t => ({ name: extName(t.name, 'TRK', 40), show: true, pts: t.pts.map((p, k) => {
        const ll = extLatLon(p.lat, p.lon);
        return ll ? Object.assign({ ident: extIdent(p.ident, 'WP' + (k + 1)), lat: ll[0], lon: ll[1] }, Number.isFinite(p.altM) ? { altM: p.altM } : {}) : null;
      }).filter(Boolean).slice(0, SH_TRK_PTS_MAX) })).filter(t => t.pts.length >= 2);
      if (!trks.length) { uiAlert('파일에서 트랙(경로)을 찾지 못했습니다.\n(GPX rte · trk / KML 선)'); return; }
      const st = tpSafeTrkSt(sty.st);
      const f = tpTrkFolders();
      f.push(Object.assign({ name: _shUniq(f, gName), trks }, st ? { st } : {}));
      _tpSave('tpTrkFolders', f); try { tpRenderTracks(); } catch (e) { _swallow(e); }
      uiToast(`트랙 폴더 '${gName}' — 트랙 ${trks.length}개를 넣었습니다`);
    }
    try { _tpRefresh(); } catch (e) { _swallow(e); }
  });
}

// ══════════════════════════════════════════════════════════════════
//  6. 트랙 파일 → 비행계획
// ══════════════════════════════════════════════════════════════════
// 녹화 항적은 점이 수천 개다 — 그대로 웨이포인트로 넣으면 쓸 수 없다. 모양을 지키며 줄인다
// (Douglas–Peucker: 선에서 tol NM 넘게 벗어나는 점만 남긴다). 웨이포인트가 maxN 이하가
// 될 때까지 tol 을 키운다. 이름이 붙은 경로점(rtept)은 되도록 남긴다.
const TF_MAX_WPS = 30, TF_TOL0 = 0.1;
function _tfDist(p, a, b) {
  const k = Math.cos(p.lat * D2R) * 60;
  const ax = a.lon * k, ay = a.lat * 60, bx = b.lon * k, by = b.lat * 60, px = p.lon * k, py = p.lat * 60;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const u = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}
function trackSimplify(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = _tfDist(pts[i], pts[a], pts[b]); if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
function trackToWps(pts, maxN) {
  const N = maxN || TF_MAX_WPS;
  // 이름 붙은 경로(점이 적고 이름이 있다)는 그대로
  if (pts.length <= N && pts.every(p => p.ident)) return { wps: pts.map(p => ({ ident: p.ident, lat: p.lat, lon: p.lon })), tol: 0 };
  let tol = TF_TOL0, out = trackSimplify(pts, tol);
  while (out.length > N && tol < 50) { tol *= 1.6; out = trackSimplify(pts, tol); }
  const used = new Set();
  const wps = out.map((p, i) => {
    let id = p.ident && /^[\w가-힣-]{1,12}$/.test(p.ident) ? p.ident : (i === 0 ? 'TRK-S' : i === out.length - 1 ? 'TRK-E' : `T${String(i).padStart(2, '0')}`);
    while (used.has(id)) id += "'";
    used.add(id);
    return { ident: id, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) };
  });
  return { wps, tol: +tol.toFixed(2) };
}
let _tfLast = null;
function trackFileToPlan() {
  _tpPickFile(async (text, fname) => {
    let g = null; try { g = gpxFolderParse(text, fname); } catch (e) { _swallow(e); }
    if (!g || !g.trks.length) { uiAlert('파일에서 트랙(경로)을 찾지 못했습니다.\n(GPX trk · rte / KML 선)'); return; }
    await trackApplyToPlan(g);
  });
}
// 트랙(들)을 비행계획으로 — 여럿이면 가장 긴 것
async function trackApplyToPlan(g, opts) {
  const o = opts || {};
  const len = t => t.pts.reduce((s, p, i) => i ? s + distance(t.pts[i - 1].lat, t.pts[i - 1].lon, p.lat, p.lon) : 0, 0);
  const t = g.trks.slice().sort((a, b) => len(b) - len(a))[0];
  const R = trackToWps(t.pts);
  const msg = `트랙 '${t.name}' (${t.pts.length.toLocaleString()}점 · ${len(t).toFixed(1)}NM)\n→ 웨이포인트 ${R.wps.length}개${R.tol ? ` (선에서 ${R.tol}NM 안으로 줄임)` : ''}\n\n` +
    (S.wps.length ? `지금 비행계획(${S.wps.length} WPT)을 바꿀까요?` : '비행계획으로 넣을까요?');
  const ok = o.yes || await uiConfirm(msg, { okText: S.wps.length ? '바꾸기' : '넣기', cancelText: '취소' });
  if (!ok) return null;
  // 원래 선은 '가져온 트랙' 폴더에 두어 지도에 함께 보이게 한다
  try {
    const f = tpTrkFolders();
    let fd = f.find(x => x.name === '가져온 트랙');
    if (!fd) { fd = { name: '가져온 트랙', trks: [] }; f.push(fd); }
    fd.trks.push({ name: t.name, show: true, pts: t.pts.map((p, k) => Object.assign({ ident: p.ident || 'P' + (k + 1), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }, p.altM != null ? { altM: p.altM } : {})) });
    _tpSave('tpTrkFolders', f); tpRenderTracks();
  } catch (e) { _swallow(e); }
  S.wps = R.wps.map(w => Object.assign({}, w));
  S.awp = S.wps.length > 1 ? 1 : 0; S.fwp = -1;
  try { updateWpMarkers(); updateNav(); _fplPersist(); } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  _tfLast = { name: t.name, n: t.pts.length, wps: R.wps.length, tol: R.tol };
  uiToast(`비행계획 ${R.wps.length} WPT — '${t.name}'을(를) 따라갑니다 (원래 선은 '가져온 트랙' 폴더)`, '', 6000);
  return _tfLast;
}

// ── 들어가는 곳 ─────────────────────────────────────────────────
// PLAN 목록 — 'QR 로 보내기' 를 '공유' 로, 아래에 '트랙 파일 → 비행계획'
appOn('fp:screen', (mode, area) => {
  if (mode !== 'LIST' || !area) return;
  const qr = area.querySelector('[data-act="fpShareCurrentQr"]');
  if (qr) { qr.setAttribute('data-act', 'fplShareOpen'); qr.innerHTML = `${icon('link', 'cat-' + iconCat('link'))} 공유`; }
  if (!area.querySelector('[data-act="trackFileToPlan"]')) {
    const d = document.createElement('div');
    d.className = 'ui-btns'; d.style.marginTop = '5px';
    d.innerHTML = `<button class="ui-btn block sm" data-act="trackFileToPlan">${icon('folder', 'cat-' + iconCat('folder'))} 트랙 파일 → 비행계획</button>`;
    area.appendChild(d);
  }
});
// 포인트 · 트랙 화면 — 폴더 줄마다 '공유', 목록 위에 '파일로 폴더 가져오기' · '트랙 파일 → 비행계획'
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'TRACKPOINT') return;
  container.querySelectorAll('.tp-folder-row').forEach(row => {
    if (row.querySelector('.tp-share')) return;
    const o = row.querySelector('[data-act="tpFolderOpen"], [data-act="tpTrkFolderOpen"]');
    if (!o) return;
    const kind = o.dataset.act === 'tpFolderOpen' ? 'pt' : 'trk', i = JSON.parse(o.dataset.arg || '[0]')[0];
    const b = document.createElement('span');
    b.className = 'ui-btn sm tp-share'; b.setAttribute('data-act', 'folderShareOpen'); b.setAttribute('data-arg', JSON.stringify([kind, i]));
    b.innerHTML = `${icon('link', 's')}공유`;
    const ren = row.querySelector('[data-act="tpFolderRename"], [data-act="tpTrkFolderRename"]');
    row.insertBefore(b, ren || null);
  });
  const add = container.querySelector('[data-act="tpFolderAdd"], [data-act="tpTrkFolderAdd"]');
  if (add && !container.querySelector('[data-act="folderImportFile"]')) {
    const kind = add.dataset.act === 'tpFolderAdd' ? 'pt' : 'trk';
    const b = document.createElement('div');
    b.className = 'ui-btn block'; b.setAttribute('data-act', 'folderImportFile'); b.setAttribute('data-arg', JSON.stringify([kind]));
    b.innerHTML = `${icon('download', 's')} 파일로 폴더 가져오기`;
    add.after(b);
    if (kind === 'trk') {
      const c = document.createElement('div');
      c.className = 'ui-btn block primary'; c.setAttribute('data-act', 'trackFileToPlan');
      c.innerHTML = `${icon('route', 's')} 트랙 파일 → 비행계획`;
      b.after(c);
    }
  }
});

(function shCss() {
  const st = document.createElement('style');
  st.textContent = `
.sh-sub { color:#8a97a5; font-size:11px; margin:0 2px 8px; }
.sh-row { display:flex; align-items:center; gap:10px; padding:10px 6px; border-top:1px solid #1e2c3a; cursor:pointer; min-height:44px; }
.sh-row svg.ic { width:20px; height:20px; color:#8ac6ff; flex-shrink:0; }
.sh-row b { display:block; color:#fff; font-size:13px; } .sh-row small { display:block; color:#8a97a5; font-size:11px; }
.sh-row.off { opacity:.45; cursor:default; }
.tp-share { display:inline-flex; align-items:center; gap:2px; } .tp-share svg.ic { width:12px; height:12px; }`;
  document.head.appendChild(st);
})();

appRegister({ fplShareOpen, fplLibShare, folderShareOpen, shareDo, folderImportFile, trackFileToPlan });
