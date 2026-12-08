// ─────────────────────────────────────────────────────────────
//  10-mapinfo — 지도 길게 누르기 · INFO 창(픽스 · 항로 · 공역) · IFR DB 동기화
//  (10-tools.js 에서 나눴다 — 앞 파일의 항적 기록 · 공역 경보 · 오버레이 다음에 읽힌다)
// ─────────────────────────────────────────────────────────────

// ═══════════════════════════════════════════════════════════════
//  지도 길게 누르기(1초) → 그 자리의 좌표 · 표고 · 현재 위치에서의 방위·거리,
//  그리고 PLAN 에 넣을지 묻는 창
// ═══════════════════════════════════════════════════════════════
// 손가락이 거의 움직이지 않은 채 1초를 넘기면 연다. 끌거나(지도 이동) 두 손가락
// (확대·축소)이면 열지 않는다. PC·DeX 에서는 오른쪽 클릭으로 곧바로 연다.
// 표고는 3D 지도·지형 단면과 같은 Terrarium DEM 자료를 쓰되, 한 점을 보는 일이라
// 더 촘촘한 타일(z14, 픽셀당 약 8m)을 읽고 네 픽셀 사이를 보간한다.
// ※ 지형(땅) 높이다 — 건물·송전탑 같은 장애물 높이는 들어 있지 않다.
const MAP_LP_MS = 1000;        // 이만큼 누르고 있으면 연다
const MAP_LP_MOVE_PX = 10;     // 이보다 많이 움직이면 끄는 것으로 본다
const PT_ELEV_Z = 14;
const _ptElevTiles = new Map();   // 'z/x/y' → ImageData | null(못 받음) | Promise(받는 중)

async function _ptElevTile(x, y) {
  const key = PT_ELEV_Z + '/' + x + '/' + y;
  const have = _ptElevTiles.get(key);
  if (have !== undefined) return have;   // 받은 것이거나, 받는 중인 Promise
  const job = (async () => {
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 7000);
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`, { signal: ctl.signal });
      clearTimeout(to);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const cx = c.getContext('2d'); cx.drawImage(bmp, 0, 0);
      const img = cx.getImageData(0, 0, 256, 256);
      _ptElevTiles.set(key, img);
      return img;
    } catch (e) {
      _ptElevTiles.delete(key);   // 다음에 다시 해 볼 수 있게(오프라인이었을 수 있다)
      return null;
    }
  })();
  _ptElevTiles.set(key, job);
  return job;
}
// 한 점의 지형 표고(m). 못 받으면 null
async function pointElevM(lat, lon) {
  if (!(Math.abs(lat) < 85)) return null;
  const n = 1 << PT_ELEV_Z;
  const xf = (lon + 180) / 360 * n * 256;
  const latR = lat * Math.PI / 180;
  const yf = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n * 256;
  // 픽셀 중심 기준으로 둘레 네 픽셀을 보간한다(타일 경계를 넘을 수 있다)
  const px = xf - 0.5, py = yf - 0.5;
  const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
  const at = async (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const img = await _ptElevTile(((tx % n) + n) % n, ty);
    if (!img) return null;
    const i = ((gy - ty * 256) * 256 + (gx - tx * 256)) * 4, d = img.data;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  if ([a, b, c, d].some(v => v === null || !Number.isFinite(v))) return null;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

let _mapLpPopup = null, _mapLpMark = null;
function _mapLpClose() {
  try { if (_mapLpMark) { leafMap.removeLayer(_mapLpMark); _mapLpMark = null; } } catch (e) { _swallow(e); }
}
function mapLongPressAt(lat, lon) {
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  _mapLpClose();
  const btn = 'cursor:pointer;border-radius:4px;padding:6px 8px;font-size:12px;font-weight:bold;text-align:center;flex:1;';
  // 현재 위치(항공기)에서 이 점까지 — 자북 방위·거리
  let fromAc = '';
  try {
    if (Number.isFinite(S.lat) && Number.isFinite(S.lon)) {
      const d = distance(S.lat, S.lon, lat, lon);
      const b = Math.round(toMag(bearing(S.lat, S.lon, lat, lon))) % 360 || 360;
      fromAc = `현재 위치에서 ${String(b).padStart(3, '0')}°M · ${d < 10 ? d.toFixed(1) : Math.round(d)}NM`;
    }
  } catch (e) { _swallow(e); }
  // 큰 줄은 고른 좌표 체계(02-math coordFmt) · 밑에 십진 · 다른 꼴(위경도를 골랐으면 MGRS, MGRS 면 도분)
  const other = coordFmtOther(lat, lon);
  // 다른 기능이 덧붙이는 줄(해상 경계 · …) — appOn('lp:rows', (lat, lon) => HTML)
  const extra = appCollect('lp:rows', lat, lon);
  // 덧붙이는 단추 — appOn('lp:btns', (lat, lon) => [{ cls, label, style, fn }])
  const xbtn = [].concat(...appCollect('lp:btns', lat, lon));
  const div = document.createElement('div');
  div.className = 'map-lp-pop';
  div.style.cssText = 'font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:12px;color:#333;line-height:1.5;min-width:220px;';
  div.innerHTML =
    `<div style="color:#b8860b;font-weight:bold;font-size:14px;margin-bottom:2px;">📍 지도 지점</div>` +
    `<div style="color:#222;font-size:13px;">${coordFmt(lat, lon)}</div>` +
    (coordSys !== 'dd' ? `<div style="color:#777;font-size:11px;">${lat.toFixed(5)}, ${lon.toFixed(5)}</div>` : '') +
    (other ? `<div class="${coordSys === 'mgrs' ? 'map-lp-ll' : 'map-lp-mgrs'}" style="color:#555;font-size:11px;">${other.replace(/^MGRS (.*)$/, 'MGRS <b style="color:#333;">$1</b>')}</div>` : '') +
    `<div class="map-lp-elev" style="margin-top:3px;font-size:13px;color:#555;">표고 조회 중…</div>` +
    (fromAc ? `<div style="color:#555;font-size:11px;">${fromAc}</div>` : '') +
    extra.join('') +
    `<div style="display:flex;gap:5px;margin-top:7px;">` +
      `<span class="map-lp-copy" style="${btn}background:#eef3f7;color:#3b5a70;border:1px solid #3b5a7055;">📋 좌표 복사</span>` +
      `<span class="map-lp-add" style="${btn}background:#e3f2ee;color:#00796b;border:1px solid #00796b55;">✈ PLAN 추가</span>` +
    `</div>` +
    `<div style="display:flex;gap:5px;margin-top:5px;">` +
      `<span class="map-lp-sar" style="${btn}background:#fff8e1;color:#8d6e00;border:1px solid #c9a20055;">🔍 여기를 데이텀으로 수색 패턴</span>` +
    `</div>` +
    (xbtn.length ? `<div style="display:flex;gap:5px;margin-top:5px;">` +
      xbtn.map(b => `<span class="${b.cls}" style="${btn}${b.style || 'background:#eef3f7;color:#3b5a70;border:1px solid #3b5a7055;'}">${b.label}</span>`).join('') + `</div>` : '');
  div.querySelector('.map-lp-copy').onclick = ev => fixCopyCoord(ev.currentTarget, '지도 지점', lat, lon);
  div.querySelector('.map-lp-add').onclick = () => mapLpAddToPlan(lat, lon);
  div.querySelector('.map-lp-sar').onclick = () => sarOpen(lat, lon);        // 32-mission
  xbtn.forEach(b => { const el = div.querySelector('.' + b.cls); if (el) el.onclick = () => b.fn(lat, lon); });

  // 누른 자리 표시(창을 닫으면 걷는다)
  _mapLpMark = L.circleMarker([lat, lon], { radius: 7, color: '#000', weight: 2, fillColor: '#ffee00',
                                            fillOpacity: 0.9, interactive: false }).addTo(leafMap);
  _mapLpPopup = L.popup({ maxWidth: 280, offset: [0, -6], className: 'map-lp-popup' })
    .setLatLng([lat, lon]).setContent(div).openOn(leafMap);
  _mapLpPopup.on('remove', _mapLpClose);

  const elEl = div.querySelector('.map-lp-elev');
  pointElevM(lat, lon).then(m => {
    if (!elEl.isConnected) return;
    if (m === null) { elEl.textContent = '표고를 받지 못했습니다(연결 확인)'; elEl.style.color = '#b26a00'; return; }
    const ft = Math.round(m * 3.28084);
    elEl.innerHTML = `표고 <b style="color:#111;">${ft.toLocaleString()} ft</b> ` +
      `<span style="color:#777;">(${Math.round(m).toLocaleString()} m)</span>` +
      `<div style="color:#999;font-size:10px;">지형 자료(DEM) — 건물·장애물 높이는 들어 있지 않습니다</div>`;
    div.dataset.elevFt = String(ft);
  });
  return _mapLpPopup;
}
// PLAN 에 넣는다 — 이름은 십자위치(＋)와 같은 WP 번호를 이어 쓴다
function mapLpAddToPlan(lat, lon) {
  const cnt = S.wps.filter(w => /^WP\d*$/.test(w.ident)).length;
  const ident = 'WP' + (cnt + 1);
  pushWP({ ident, lat, lon });
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  try { uiToast(`${ident} 을(를) 비행계획에 넣었습니다`); } catch (e) { _swallow(e); }
  return ident;
}

// 화면 좌표 → 지도 위도·경도. HDG↑ 에서는 #map 이 자기 중심을 축으로 -HDG 만큼
// 돌아가 있으므로, 누른 점을 그만큼 되돌려 놓고 셈한다(Leaflet 은 회전을 모른다).
function mapClientToLatLng(clientX, clientY) {
  const el = leafMap.getContainer();
  const r = el.getBoundingClientRect();           // 돌아간 요소의 바깥 상자 — 중심은 같다
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let vx = clientX - cx, vy = clientY - cy;
  if (mapHdgUp) {
    const a = (Number(S.hdg) || 0) * Math.PI / 180;   // rotate(-HDG) 를 되돌리는 rotate(+HDG)
    const ux = vx * Math.cos(a) - vy * Math.sin(a);
    const uy = vx * Math.sin(a) + vy * Math.cos(a);
    vx = ux; vy = uy;
  }
  return leafMap.containerPointToLatLng([el.offsetWidth / 2 + vx, el.offsetHeight / 2 + vy]);
}

// ── 누르기 감지 ──────────────────────────────────────────────
// 손가락은 touch 이벤트로 본다. 안드로이드 크롬은 길게 누르면 contextmenu 를 띄우며
// pointer 이벤트를 취소(pointercancel)하기도 해서, 손을 뗐는지 알 수 없게 된다.
(function initMapLongPress() {
  const el = leafMap.getContainer();
  let timer = null, sx = 0, sy = 0, firedAt = 0;
  const skip = t => !!(t && t.closest && t.closest(
    '.leaflet-marker-icon, .leaflet-popup, .leaflet-control, button, input, select, textarea'));
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const start = (x, y, target) => {
    cancel();
    if (skip(target)) return;
    sx = x; sy = y;
    timer = setTimeout(() => {
      timer = null;
      try {
        const ll = mapClientToLatLng(sx, sy);
        firedAt = Date.now();
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { _swallow(e); } }
        mapLongPressAt(ll.lat, ll.lng);
      } catch (e) { _swallow(e); }
    }, MAP_LP_MS);
  };
  const moved = (x, y) => { if (timer && Math.hypot(x - sx, y - sy) > MAP_LP_MOVE_PX) cancel(); };

  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { cancel(); return; }      // 두 손가락 = 확대·축소
    const t = e.touches[0];
    start(t.clientX, t.clientY, e.target);
  }, { passive: true });
  el.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) moved(t.clientX, t.clientY); }, { passive: true });
  el.addEventListener('touchend', cancel, { passive: true });
  el.addEventListener('touchcancel', cancel, { passive: true });

  // 마우스(PC·DeX): 왼쪽 단추를 누른 채 1초, 또는 오른쪽 클릭
  el.addEventListener('mousedown', e => {
    if (e.button !== 0 || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) return;
    start(e.clientX, e.clientY, e.target);
  });
  el.addEventListener('mousemove', e => moved(e.clientX, e.clientY));
  el.addEventListener('mouseup', cancel);
  el.addEventListener('mouseleave', cancel);
  el.addEventListener('contextmenu', e => {
    e.preventDefault();                      // 브라우저 메뉴(이미지 저장 등)를 띄우지 않는다
    if (timer || Date.now() - firedAt < 1500) return;   // 손가락 길게 누르기 중이면 1초 타이머에 맡긴다
    if (skip(e.target)) return;
    const ll = mapClientToLatLng(e.clientX, e.clientY);
    firedAt = Date.now();
    mapLongPressAt(ll.lat, ll.lng);
  });
  // 지도가 움직이기 시작하면(끌기·확대) 길게 누르기가 아니다
  leafMap.on('movestart zoomstart', cancel);
  // 길게 누른 뒤 손을 떼면 click 이 따라온다 — 지도 click(자 재기 등)으로 새지 않게 삼킨다
  el.addEventListener('click', e => {
    if (Date.now() - firedAt < 700 && !(e.target.closest && e.target.closest('.leaflet-popup'))) {
      e.stopPropagation(); e.preventDefault();
    }
  }, true);
})();

function _drawFixLayer() {
  _clearFixLayer();
  _enrFixList().forEach(f => {
    const icon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="position:absolute;left:-10px;top:-11px;width:30px;height:30px;"></div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:9px solid #26c6da;filter:drop-shadow(0 0 1.5px #000);"></div>
        <div class="fix-lbl" style="position:absolute;left:11px;top:-2px;color:#4dd0e1;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${f.name}</div>
      </div>`,
      iconSize: [10, 9], iconAnchor: [5, 5], className: ''
    });
    const mk = L.marker([f.lat, f.lon], { icon, interactive: true });
    mk.bindPopup(_fixPopupHtml(f.name, f.lat, f.lon), { maxWidth: 260 });
    mk.addTo(leafMap);
    _fixMarkers.push(mk);
  });
}
function _clearFixLayer() {
  _fixMarkers.forEach(m => { try { leafMap.removeLayer(m); } catch(e){ _swallow(e); } });
  _fixMarkers = [];
}
// 접근절차 픽스(태안 RNP · IFR) 층은 걷어 냈다 — 지도에는 항로 픽스만 둔다.
// 예전에 켜 둔 값이 남아 있으면 지운다.
appStore.del('appFixOn');

// ── 픽스(ENR 항로 픽스) — INFO 창의 한 칸(따로 있던 FIX 창은 INFO 로 합쳤다) ──
function toggleFixPanel() { infoPanelOpen(); }   // 예전 이름 — INFO 창을 연다
function _fixUpdateBtn() { _awyUpdateBtn(); }
function toggleFixLayer() {
  fixLayerOn = !fixLayerOn;
  if (fixLayerOn) _drawFixLayer(); else _clearFixLayer();
  appStore.setFlag('fixLayerOn', fixLayerOn);
  _fixRenderPanel(); _fixUpdateBtn();
}
function _fixRenderPanel() { _awyRenderPanel(); }
function _fixRows() {
  return `<div class="aspc-grp" style="color:#4dd0e1;">픽스</div>
    <label class="aspc-item"><input type="checkbox" ${fixLayerOn ? 'checked' : ''} data-onchange="toggleFixLayer()">
      <span style="color:#26c6da;">▲</span> ENR 항로 픽스 <span style="color:#666;font-size:11px;">${_enrFixList().length}개</span></label>`;
}
// 저장된 상태 복원(단추 색은 아래 AWY 복원 때 같이 맞춘다)
if (fixLayerOn) { try { _drawFixLayer(); } catch(e) { _swallow(e); } }

// AIRFIELD_INFO 는 js/data/airfield-info.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// ENR_ROUTES 는 js/data/enr-routes.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

let _awyLayers = [];
// 카테고리별 표시 상태: Conventional 항로 / RNAV 항로 / VOR 표지소
let awyCat = { conv: false, rnav: false, vor: false, aptvor: false, loc: false };
try {
  const s = JSON.parse(localStorage.getItem('awyCat') || 'null');
  // 이전 버전은 VOR이 한 항목이었으므로, 저장값에 aptvor가 없으면 vor 상태를 물려받는다
  if (s) awyCat = { conv: !!s.conv, rnav: !!s.rnav, vor: !!s.vor, loc: !!s.loc,
                    aptvor: s.aptvor === undefined ? !!s.vor : !!s.aptvor };
} catch(e) { _swallow(e); }

// 경유점 → 좌표 (VOR는 id 참조, 그 외는 내장 좌표)
function _awyWpCoord(w) {
  if (w.vor) {
    const v = ENR_VORS.find(x => x.id === w.n);
    return v ? [v.lat, v.lon] : null;
  }
  return (w.lat != null && w.lon != null) ? [w.lat, w.lon] : null;
}
function _drawAwyLayer() {
  _clearAwyLayer();
  // 항로선 (CONV=녹색, RNAV=하늘색) — 카테고리별 표시
  ENR_ROUTES.forEach(r => {
    if (r.type === 'RNAV' ? !awyCat.rnav : !awyCat.conv) return;
    const coordsAll = r.wps.map(_awyWpCoord);   // 경유점 인덱스 보존(미해결=null)
    const coords = coordsAll.filter(Boolean);
    if (coords.length < 2) return;
    const color = r.type === 'RNAV' ? '#4dd0e1' : '#8bc34a';
    const pl = L.polyline(coords, { color, weight: 2, opacity: 0.85 });
    pl.bindTooltip(`${r.route} (${r.type}) · ${r.wps.map(w => w.n).join(' – ')}`, { sticky: true });
    pl.bindPopup(`<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-size:12px;"><b style="color:${r.type === 'RNAV' ? '#00838f' : '#558b2f'};">${r.route}</b> <span style="color:#888;font-size:10px;">(${r.type})</span><br>${r.wps.map(w => w.n).join(' → ')}</div>`, { maxWidth: 280 });
    pl.addTo(leafMap); _awyLayers.push(pl);
    // 항로명 라벨 — 모든 구간 중앙에 표시(어느 구간에서 봐도 항로명 확인 가능)
    for (let i = 0; i < coords.length - 1; i++) {
      const midLat = (coords[i][0] + coords[i + 1][0]) / 2;
      const midLon = (coords[i][1] + coords[i + 1][1]) / 2;
      const lbl = L.marker([midLat, midLon], {
        icon: L.divIcon({
          html: `<div style="color:${color};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;background:rgba(0,0,0,0.55);padding:0 3px;border-radius:3px;transform:translate(-50%,-50%);">${r.route}</div>`,
          iconSize: [0, 0], className: ''
        }), interactive: false
      });
      lbl.addTo(leafMap); _awyLayers.push(lbl);
    }
    // 경유 픽스 점 + 이름 (FIX 레이어를 켜지 않아도 항로 경유점 확인 가능)
    r.wps.forEach((w, i) => {
      if (!coordsAll[i] || w.vor) return;   // VOR은 별도 육각형 심볼로 표시됨
      const mk = L.circleMarker(coordsAll[i], {
        radius: 3.5, color: '#fff', weight: 1, fillColor: color, fillOpacity: 1
      });
      mk.bindTooltip(`${w.n} (${r.route})`, { sticky: true });
      mk.bindPopup(_mapSymPopup({
        title: `▲ ${w.n}`, color: '#00788a', name: w.n,
        lat: coordsAll[i][0], lon: coordsAll[i][1], sub: `항로 ${r.route}`
      }), { maxWidth: 260 });
      mk.addTo(leafMap); _awyLayers.push(mk);
      const nmLbl = L.marker(coordsAll[i], {
        icon: L.divIcon({
          html: `<div class="fix-lbl" style="color:#eee;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;transform:translate(7px,-11px);">${w.n}</div>`,
          iconSize: [0, 0], className: ''
        }), interactive: false
      });
      nmLbl.addTo(leafMap); _awyLayers.push(nmLbl);
    });
  });
  // VOR 표지소 — 항로(ENR 4.1) VOR과 비행장 VOR을 각각 제어
  _drawVorGroup(enrVorList(),  '#8bc34a', '#aed581');   // 항로 VOR (연두)
  _drawVorGroup(aptVorList(),  '#ffb74d', '#ffcc80');   // 비행장 VOR (호박색)
  _drawLocGroup(locList());                             // 로컬라이저 (분홍)
}
function locList() { return awyCat.loc ? LOC_STATIONS : []; }
// 로컬라이저 — VOR 처럼 심볼 + 식별부호를 띄운다. 다만 LOC 는 '방향을 가진'
// 시설이라 접근 코스 쪽으로 뾰족한 삼각형으로 그려 VOR 육각형과 구별한다.
// 안테나는 접근하는 쪽의 반대편 끝(활주로 너머)에 있다 — 그림에서 그렇게 보인다.
function _drawLocGroup(list) {
  const col = '#f06292', lblCol = '#f8bbd0';
  list.forEach(v => {
    // 삼각형이 '항공기가 들어오는 쪽' 을 가리키도록 코스의 반대로 돌린다
    const rot = normA(toTrue(v.crs) + 180);
    const icon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="width:12px;height:12px;background:${col};filter:drop-shadow(0 0 1.5px #000);
                    clip-path:polygon(50% 0,100% 100%,0 100%);transform:rotate(${rot}deg);"></div>
        <div class="vor-lbl" style="position:absolute;left:15px;top:-1px;color:${lblCol};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${v.id} ${v.freq}</div>
      </div>`,
      iconSize: [12, 12], iconAnchor: [6, 6], className: ''
    });
    const mk = L.marker([v.lat, v.lon], { icon });
    mk.bindTooltip(`${v.name} RWY ${v.rwy} LOC (${v.id})<br>${v.freq} MHz · 접근 ` +
                   `${String(v.crs).padStart(3,'0')}°M${v.crsSrc ? '(산출)' : ''}`, { sticky: true });
    const dmeTxt = v.dme ? ` · DME CH ${v.dme.ch}` : '';
    // 접근 코스가 AIP 게재값이 아니면 어디서 낸 값인지 밝힌다
    const SRC = { pair: '반대편 LOC 안테나로 산출(±1°)',
                  gp:   'GP 안테나로 산출(±3°)',
                  rwy:  '활주로 표기값' };
    const crsNote = v.crsSrc ? ` · 접근 코스는 ${SRC[v.crsSrc] || '산출값'}` : '';
    mk.bindPopup(_mapSymPopup({
      title: `◮ ${v.id}`, color: col, name: v.id, lat: v.lat, lon: v.lon,
      sub: `${v.name} RWY ${v.rwy} LOC · ${v.freq} MHz · 접근 ${String(v.crs).padStart(3,'0')}°M` +
           (v.crsSrc ? '(산출)' : '') + (v.cat ? ` · ILS CAT ${v.cat}` : '') + dmeTxt,
      note: '※ 안테나는 활주로 반대편 끝에 있습니다' + crsNote,
      extra: [
        { label: 'NAV1 튜닝', onclick: `mapTuneNav('NAV1','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
        { label: 'NAV2 튜닝', onclick: `mapTuneNav('NAV2','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
      ]
    }), { maxWidth: 280 });
    mk.addTo(leafMap); _awyLayers.push(mk);
  });
}
// AWY 패널 분류용 목록
function enrVorList() { return awyCat.vor    ? ENR_VORS.filter(v => !v.apt) : []; }
// 비행장 VOR은 AIP 게재 항행표지이므로 잠금 없이 모두 표시(군 비행장 포함).
// CDU INFO 화면의 ALL 코드 게이트는 비행장 상세정보에만 적용되며 이 레이어와 무관하다.
function _aptVorVisible(v) { return !!v.apt; }
function aptVorList() { return awyCat.aptvor ? ENR_VORS.filter(_aptVorVisible) : []; }
// 육각형 심볼 + ID·주파수 라벨. 좌표가 공항 기준점 근사값(src:'ARP')이면 속을 비워 구분한다.
function _drawVorGroup(list, col, lblCol) {
  list.forEach(v => {
    const approx = v.src === 'ARP';
    const body = approx
      ? `<div style="width:13px;height:13px;background:${col};clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);opacity:0.35;filter:drop-shadow(0 0 1.5px #000);"></div>`
      : `<div style="width:13px;height:13px;background:${col};clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);filter:drop-shadow(0 0 1.5px #000);"></div>`;
    const icon = L.divIcon({
      html: `<div style="position:relative;">${body}
        <div style="position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;background:#0a0a0a;border-radius:50%;"></div>
        <div class="vor-lbl" style="position:absolute;left:16px;top:-1px;color:${lblCol};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${v.id}${v.freq ? ' ' + v.freq : ''}</div>
      </div>`,
      iconSize: [13, 13], iconAnchor: [6, 6], className: ''
    });
    const mk = L.marker([v.lat, v.lon], { icon });
    mk.bindTooltip(`${v.name} (${v.id})${v.freq ? '<br>' + v.freq + ' MHz' : ''}`, { sticky: true });
    mk.bindPopup(_mapSymPopup({
      title: `⬡ ${v.id}`, color: col, name: v.id, lat: v.lat, lon: v.lon,
      sub: `${v.name}${v.freq ? ' · ' + v.freq + ' MHz' : ''}`,
      note: approx ? '※ 좌표는 공항 기준점 근사값' : '',
      extra: v.freq ? [
        { label: 'NAV1 튜닝', onclick: `mapTuneNav('NAV1','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
        { label: 'NAV2 튜닝', onclick: `mapTuneNav('NAV2','${v.freq}','${v.id}')`, fg: '#3b5a70', bg: '#eef3f7' },
      ] : []
    }), { maxWidth: 280 });
    mk.addTo(leafMap); _awyLayers.push(mk);
  });
}
function _clearAwyLayer() {
  _awyLayers.forEach(l => { try { leafMap.removeLayer(l); } catch(e){ _swallow(e); } });
  _awyLayers = [];
}
function _awySave() { appStore.set('awyCat', awyCat); }
// INFO 단추 — 픽스 · 항로 · 공역 가운데 하나라도 켜져 있거나 창이 열려 있으면 색이 들어온다
function _awyUpdateBtn() {
  const any = awyCat.conv || awyCat.rnav || awyCat.vor || awyCat.aptvor || awyCat.loc ||
    (typeof fixLayerOn !== 'undefined' && fixLayerOn) ||
    (typeof aspcOn !== 'undefined' && AIRSPACE_DB.some(a => aspcOn[a.id]));
  const p = document.getElementById('awy-panel'), btn = document.getElementById('awy-btn');
  if (btn) btn.classList.toggle('active', !!any || !!(p && p.classList.contains('open')));
}
function toggleAwyCat(k) {
  awyCat[k] = !awyCat[k];
  _drawAwyLayer(); _awySave(); _awyUpdateBtn(); _awyRenderPanel();
}
function _awySetAll(on) {
  awyCat = { conv: on, rnav: on, vor: on, aptvor: on, loc: on };
  try { if (typeof ndbToggle === 'function' && !!ndbLayerOn !== on) ndbToggle(on); } catch(e) { _swallow(e); }   // NDB 도 항로 칸에 있다
  _drawAwyLayer(); _awySave(); _awyUpdateBtn(); _awyRenderPanel();
}
// INFO 창 — 픽스 · 항로(AWY) · 공역 · 기타(NDB · 활주로 · 장애물 …)를 한 창에 모았다
function _awyRenderPanel() {
  const p = document.getElementById('awy-panel'); if (!p || !p.classList.contains('open')) return;
  const rows = [
    ['conv', 'Conventional 항로', '#8bc34a', ENR_ROUTES.filter(r=>r.type==='CONV').length + '개'],
    ['rnav', 'RNAV(Area) 항로',   '#4dd0e1', ENR_ROUTES.filter(r=>r.type==='RNAV').length + '개'],
    ['vor',    '항로(ENR) VOR', '#aed581', ENR_VORS.filter(v=>!v.apt).length + '개소'],
    ['aptvor', '비행장 VOR',    '#ffb74d', ENR_VORS.filter(_aptVorVisible).length + '개소'],
    ['loc',    '로컬라이저(LOC)', '#f06292',
      LOC_STATIONS.length + '개소'],
  ];
  const top = p.scrollTop;
  const body = _infoBody(p);
  body.innerHTML = _fixRows() +
    `<div class="aspc-grp" style="color:#8bc34a;">항로(AWY)
      <div style="flex-shrink:0;"><span data-onclick="_awySetAll(true)">모두</span><span data-onclick="_awySetAll(false)">해제</span></div></div>` +
    rows.map(([k, nm, col, cnt]) =>
      `<label class="aspc-item"><input type="checkbox" ${awyCat[k] ? 'checked' : ''} data-onchange="toggleAwyCat('${k}')">
        <span style="color:${col};">■</span> ${nm} <span style="color:#666;font-size:11px;">${cnt}</span></label>`).join('') +
    (typeof _ndbRow === 'function' ? _ndbRow() : '') +
    `<div class="aspc-grp info-sec" style="color:#ce93d8;">공역</div>` + _aspcRows() +
    (typeof _lyPanelRows === 'function' ? _lyPanelRows() : '');   // NDB · 활주로 (12-layers.js)
  if (_infoQ) _infoFilter(body, _infoQ);
  p.scrollTop = top;   // 칸을 눌러 다시 그려도 보던 자리에 머문다
}
// ── INFO 찾기 ─────────────────────────────────────────────────────
// 위에 붙은 찾기 칸 — 글을 넣으면 접힌 묶음도 모두 펼쳐서(_infoOpen) 맞는 줄만 남긴다.
// 묶음 이름이 맞으면 그 묶음의 줄은 모두 남긴다. 창을 다시 열면 비운다.
let _infoQ = '';
function _infoOpen(k) { return !!_infoQ || !!_aspcOpen[k]; }
function _infoBody(p) {
  let body = document.getElementById('awy-body');
  if (body && body.parentNode === p) return body;
  p.innerHTML = `<div class="info-q-wrap"><input id="info-q" class="info-q" type="search" placeholder="찾기 — 공역 · 항로 · 비행장 · 레이어" autocomplete="off" enterkeyhint="search"></div><div id="awy-body"></div>`;
  const q = p.querySelector('#info-q');
  q.value = _infoQ;
  q.addEventListener('input', () => {
    const v = q.value.trim();
    if (v === _infoQ) return;
    _infoQ = v;
    _awyRenderPanel();
  });
  return p.querySelector('#awy-body');
}
const _infoNorm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
// 머리 줄의 이름만(오른쪽 '모두 · 해제' 단추는 빼고)
function _infoHeadText(el) {
  let t = '';
  el.childNodes.forEach(n => { if (!(n.nodeType === 1 && n.tagName === 'DIV')) t += n.textContent; });
  return t;
}
function _infoFilter(body, q) {
  const words = String(q).split(/\s+/).map(_infoNorm).filter(Boolean);
  const hit = s => { const t = _infoNorm(s); return words.every(w => t.includes(w)); };
  // 큰 머리('공역' · '기타' …)와 접고 펴는 묶음 머리(누르는 머리) — 줄이 하나라도 남으면 그 둘을 남긴다
  let big = null, bigHit = false, grp = null, grpHit = false, any = 0;
  const heads = [], keep = new Set();
  [...body.children].forEach(el => {
    const cl = el.classList;
    if (cl.contains('aspc-grp')) {
      heads.push(el);
      const h = hit(_infoHeadText(el));
      if (el.hasAttribute('data-onclick')) { grp = el; grpHit = h; if (h) { keep.add(el); if (big) keep.add(big); } }
      else { big = el; bigHit = h; grp = null; grpHit = false; if (h) keep.add(el); }
      return;
    }
    if (cl.contains('info-end')) { grp = null; grpHit = false; return; }   // 묶음 끝(13-vfr)
    // 묶음 · 큰 머리 이름이 맞으면 그 아래 줄은 모두 남긴다(설명 줄은 제 글이 맞을 때만)
    const ok = cl.contains('aspc-sub') ? hit(el.textContent) : (grpHit || (!grp && bigHit) || hit(el.textContent));
    el.style.display = ok ? '' : 'none';
    if (ok) { any++; if (grp) keep.add(grp); if (big) keep.add(big); }
  });
  heads.forEach(h => { h.style.display = keep.has(h) ? '' : 'none'; });
  if (!any && !keep.size) body.insertAdjacentHTML('beforeend', `<div class="info-none">'${escHtml(q)}' — 찾는 것이 없습니다</div>`);
}
function toggleAwyLayer() {   // INFO 버튼 → 창 열기/닫기
  const p = document.getElementById('awy-panel');
  const open = !p.classList.contains('open');
  p.classList.toggle('open', open);
  if (open) { _infoQ = ''; const q = document.getElementById('info-q'); if (q) q.value = ''; _awyRenderPanel(); }
  mapPanelOpened('awy-panel', open);
  _awyUpdateBtn();
}
function infoPanelOpen() {   // 닫혀 있으면 연다(예전 FIX · 공역 단추 자리)
  const p = document.getElementById('awy-panel');
  if (p && !p.classList.contains('open')) toggleAwyLayer();
}
// 저장된 상태 복원
try { _drawAwyLayer(); } catch(e) { _swallow(e); }   // 단추 색은 공역 복원 뒤에(_aspcUpdateBtn)

// AIRSPACE_DB 는 js/data/airspace.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// ── 공역(Airspace) 오버레이 — 항목별 시현/미시현 ──
const _aspcColors={};
(function(){ const pal=['#26a69a','#ef5350','#42a5f5','#ffa726','#ab47bc','#66bb6a','#ec407a','#8d6e63','#78909c','#d4e157','#5c6bc0','#ff7043','#29b6f6','#9ccc65','#f06292','#ffca28','#26c6da','#7e57c2','#c0ca33','#8bc34a','#e57373'];
  let i=0; AIRSPACE_DB.forEach(a=>{ if(!(a.grp in _aspcColors)) _aspcColors[a.grp]=pal[i++%pal.length]; });})();
const _aspcLayers={};   // id -> [layers]
let aspcOn={};
try { aspcOn=JSON.parse(localStorage.getItem('aspcOn')||'{}'); } catch(e){ aspcOn={}; }

function _aspcDraw(item){
  _aspcClear(item.id);
  const color=_aspcColors[item.grp];
  const tip=`${item.grp} · ${item.name}`+(item.alt?`<br>${item.alt}`:'');
  const ls=[];
  // 모든 공역은 테두리만 그린다 — 내부를 채우면 그 위의 심볼(FIX·VOR·공항)을 터치할 수 없다.
  // 테두리 선 자체는 터치 가능하게 두어 공역 정보 툴팁을 유지한다.
  // 단 FIR·KADIZ는 경계선이 워낙 길어 다른 요소와 겹치므로 선까지 클릭 통과시킨다.
  const lineOnly = (item.grp === 'FIR' || item.grp === 'KADIZ');
  const style = { color, weight:1.5, opacity:0.9, fill:false, interactive: !lineOnly };
  let sh = null;
  if(item.poly)        sh = L.polygon(item.poly, style);
  else if(item.circle) sh = L.circle(item.circle.c, Object.assign({ radius:item.circle.r*1852 }, style));
  if(sh){
    if(!lineOnly) sh.bindTooltip(tip,{sticky:true});
    sh.addTo(leafMap); ls.push(sh);
  }
  _aspcLayers[item.id]=ls;
}
function _aspcClear(id){ (_aspcLayers[id]||[]).forEach(l=>{try{leafMap.removeLayer(l);}catch(e){ _swallow(e); }}); _aspcLayers[id]=[]; }
function _aspcSave(){ try{ localStorage.setItem('aspcOn',JSON.stringify(aspcOn)); }catch(e){ _swallow(e); } }
function toggleAspcItem(id){
  aspcOn[id]=!aspcOn[id];
  const item=AIRSPACE_DB.find(a=>a.id===id);
  if(aspcOn[id]&&item) _aspcDraw(item); else _aspcClear(id);
  _aspcSave(); _aspcUpdateBtn(); _aspcRenderPanel();
}
function _aspcGroupSet(grp,on){
  AIRSPACE_DB.filter(a=>a.grp===grp).forEach(a=>{
    aspcOn[a.id]=on;
    if(on)_aspcDraw(a); else _aspcClear(a.id);
    const cb=document.getElementById('aspc-cb-'+a.id); if(cb)cb.checked=on;
  });
  _aspcSave(); _aspcUpdateBtn();
  _aspcRenderPanel();   // 헤더 ON 카운트 갱신
}
function _aspcUpdateBtn(){ _awyUpdateBtn(); }
const _aspcOpen = {};   // 그룹 펼침 상태 (기본: 모두 접힘)
function _aspcToggleGrp(g){
  _aspcOpen[g] = !_aspcOpen[g];
  _aspcRenderPanel();
}
// TMA 는 이름마다 그룹이 따로라 목록이 길다 — 'TMA' 한 줄로 묶고, 펼치면 이름마다 한 칸
const ASPC_TMA = 'TMA';
function _aspcIsTma(g){ return /^TMA\b/.test(g); }
function _aspcTmaGrps(){ const r=[]; AIRSPACE_DB.forEach(a=>{ if(_aspcIsTma(a.grp)&&!r.includes(a.grp)) r.push(a.grp); }); return r; }
function _aspcTmaSet(on){
  AIRSPACE_DB.filter(a=>_aspcIsTma(a.grp)).forEach(a=>{ aspcOn[a.id]=on; if(on)_aspcDraw(a); else _aspcClear(a.id); });
  _aspcSave(); _aspcUpdateBtn(); _aspcRenderPanel();
}
function _aspcGrpHead(key, label, col, onCnt, callOn, callOff){
  const open=_infoOpen(key);
  return `<div class="aspc-grp" style="color:#fff;cursor:pointer;" data-onclick="_aspcToggleGrp('${key}')">
      <span style="border:none;background:none;padding:0;margin:0;color:#fff;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${open?'▼':'▶'} ${col?`<span style="color:${col};">■</span> `:''}${label}${onCnt?` <b style="color:#fff;">(${onCnt})</b>`:''}</span>
      <div style="flex-shrink:0;" data-onclick="event.stopPropagation()"><span data-onclick="${callOn}">모두</span><span data-onclick="${callOff}">해제</span></div></div>`;
}
function _aspcRows(){
  const grps=[]; AIRSPACE_DB.forEach(a=>{ const g=_aspcIsTma(a.grp)?ASPC_TMA:a.grp; if(!grps.includes(g)) grps.push(g); });
  let html='';
  grps.forEach(g=>{
    if(g===ASPC_TMA){
      const tg=_aspcTmaGrps();
      const onCnt=AIRSPACE_DB.filter(a=>_aspcIsTma(a.grp)&&aspcOn[a.id]).length;
      html+=_aspcGrpHead(ASPC_TMA, `TMA · ${tg.length}곳`, '#ba68c8', onCnt, '_aspcTmaSet(true)', '_aspcTmaSet(false)');
      if(_infoOpen(ASPC_TMA)){
        tg.forEach(t=>{
          const its=AIRSPACE_DB.filter(a=>a.grp===t), n=its.filter(a=>aspcOn[a.id]).length;
          html+=`<label class="aspc-item"><input type="checkbox" class="aspc-tma" data-grp="${t}" ${n===its.length?'checked':''} data-onchange="_aspcGroupSet('${t}',this.checked)">
          <span style="color:${_aspcColors[t]};">■</span> ${t.replace(/^TMA\s*/,'')} <span style="color:#666;font-size:11px;">${n&&n<its.length?`${n}/`:''}${its.length}구역</span></label>`;
        });
      }
      return;
    }
    const col=_aspcColors[g];
    const onCnt=AIRSPACE_DB.filter(a=>a.grp===g&&aspcOn[a.id]).length;
    html+=_aspcGrpHead(g, g, col, onCnt, `_aspcGroupSet('${g}',true)`, `_aspcGroupSet('${g}',false)`);
    if(_infoOpen(g)){
      AIRSPACE_DB.filter(a=>a.grp===g).forEach(a=>{
        html+=`<label class="aspc-item"><input type="checkbox" id="aspc-cb-${a.id}" ${aspcOn[a.id]?'checked':''} data-onchange="toggleAspcItem('${a.id}')">
          <span style="color:${col};">■</span> ${a.name}${a.alt?` <span style="color:#666;font-size:11px;">${a.alt}</span>`:''}</label>`;
      });
    }
  });
  return html;
}
function _aspcRenderPanel(){ _awyRenderPanel(); }
function toggleAspcPanel(){ infoPanelOpen(); }   // 예전 이름 — INFO 창을 연다
// 저장된 표시 상태 복원
try { AIRSPACE_DB.forEach(a=>{ if(aspcOn[a.id]) _aspcDraw(a); }); _aspcUpdateBtn(); } catch(e){ _swallow(e); }

// ── Flight Plan IFR DB를 AIP ENR 데이터로 동기화 (항로·픽스 단일 소스) ──
(function syncIfrDbFromAip() {
  try {
    // ① 픽스: AIP 픽스 149개 + VOR id → IFR_FIXES 갱신/추가 (기존 오류 좌표 덮어씀)
    _enrFixList().forEach(f => { IFR_FIXES[f.name] = { lat: +f.lat.toFixed(5), lon: +f.lon.toFixed(5) }; });
    ENR_VORS.forEach(v => { IFR_FIXES[v.id] = { lat: v.lat, lon: v.lon }; });
    // ② 항로: 임시 항로망 전면 교체 → AIP ENR 3.1/3.2의 53개 항로
    Object.keys(IFR_AIRWAYS).forEach(k => delete IFR_AIRWAYS[k]);
    ENR_ROUTES.forEach(r => { IFR_AIRWAYS[r.route] = r.wps.map(w => w.n); });
    // ②-b 터미널 픽스 등록(항로 픽스에 없는 SID 전용 지점)
    Object.entries(TERMINAL_FIXES).forEach(([k,v]) => { if (!IFR_FIXES[k]) IFR_FIXES[k] = { lat:v[0], lon:v[1] }; });
    // ③ SID/STAR/APP 절차 경유점 좌표를 AIP 픽스와 동기화(이름 일치 시)
    Object.values(IFR_DB).forEach(ap => {
      ['sids', 'stars', 'approaches'].forEach(k => (ap[k] || []).forEach(proc => {
        (proc.wps || []).forEach(wp => {
          const f = IFR_FIXES[wp.ident];
          if (f) { wp.lat = f.lat; wp.lon = f.lon; }
        });
      }));
    });
  } catch(e) { console.warn('IFR DB 동기화 실패:', e); }
})();
