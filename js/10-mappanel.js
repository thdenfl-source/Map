// ─────────────────────────────────────────────────────────────
//  10-mappanel — 지도 하위 창 자리 잡기 · 지도 버튼 줄 접기
//  (10-tools.js 에서 나눴다)
// ─────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════
// 지도 하위 창 — 누른 버튼에서 가지 치듯 붙인다
// ══════════════════════════════════════════════════════
// 상단 툴바를 좌·우 라인 셀렉터로 세운 뒤, 하위 창들이 제자리를 잃었다.
// top:44px · right:8px 처럼 옛 가로 툴바 시절 좌표에 못 박혀 있어서, 지금은
// 버튼 열을 그대로 덮어 버린다(＋ 메뉴가 WX·NOTAM 을 가리는 식이다).
//
// 창을 누른 버튼 옆에 붙이고, 그 사이를 짧은 줄기로 잇는다. 어느 버튼에서
// 나온 창인지 눈으로 바로 읽히고, 버튼도 가려지지 않는다.
//   · 왼쪽 열 버튼 → 창은 오른쪽(화면 안쪽)으로
//   · 오른쪽 열 버튼 → 창은 왼쪽(화면 안쪽)으로
// 창이 지도 밖으로 나가지 않게 가장자리에서 물린다.
const MAP_PANELS = [
  ['pp-menu',    'pp-btn'],
  ['awy-panel',  'awy-btn'],   // INFO(픽스 · 항로 · 공역)
  ['geo-panel',  'pp-btn'],     // 주소 검색은 ＋ 메뉴에서 열린다
  ['notam-panel', 'notam-btn'],
];
const MAP_BRANCH_GAP = 14;      // 줄기 길이(px)
const MAP_BRANCH_EDGE = 6;      // 지도 가장자리 여백

function _mapPanelBtn(panelId) {
  const pair = MAP_PANELS.find(p => p[0] === panelId);
  return pair ? document.getElementById(pair[1]) : null;
}

function isMapPanelOpen(panelId) {
  const el = document.getElementById(panelId);
  if (!el) return false;
  return el.classList.contains('open');
}

function anchorMapPanel(panelId) {
  const panel = document.getElementById(panelId);
  // 하위 창은 이제 지도 아래에서 올라오는 시트다(15-mapui.js) — 버튼 옆 가지는 그 전의 자리 잡기
  if (typeof mapSheetDock === 'function' && mapSheetDock(panel, panelId)) return;
  const btn   = _mapPanelBtn(panelId);
  const wrap  = document.getElementById('map-wrap');
  if (!panel || !btn || !wrap) return;
  const B = btn.getBoundingClientRect();
  if (!B.width) return;                      // 버튼이 숨겨져 있으면 손대지 않는다
  const W = wrap.getBoundingClientRect();
  // 버튼이 어느 쪽 열에 있는가 — 창은 늘 화면 안쪽으로 편다
  const rightCol = (B.left + B.width / 2 - W.left) > W.width / 2;
  // 두 버튼 열 사이의 빈 띠 — 창은 이 안에 들어가야 어느 쪽 열도 덮지 않는다.
  // 폰(390px)에서는 WX(380px)·공역(290px) 처럼 넓은 창이 통째로는 못 들어가서,
  // 그냥 두면 가장자리에 밀려 반대쪽 열을 덮는다. 띠 폭에 맞춰 좁힌다 —
  // 안이 접히거나 스크롤되는 창들이라 좁아도 읽힌다.
  let colL = W.left, colR = W.right;
  document.querySelectorAll('#map-top-bar button, #map-sim-bar .sim-btn').forEach(x => {
    const q = x.getBoundingClientRect();
    if (!q.width) return;                    // 숨긴 버튼(폰의 FULL 등)은 셈에서 뺀다
    if (q.left + q.width / 2 - W.left > W.width / 2) colR = Math.min(colR, q.left);
    else colL = Math.max(colL, q.right);
  });
  const avail = Math.max(150, (colR - MAP_BRANCH_GAP) - (colL + MAP_BRANCH_GAP));
  panel.style.maxWidth = Math.round(avail) + 'px';
  const P = panel.getBoundingClientRect();
  if (!P.width) return;
  // style.left/top 은 창의 offsetParent 기준이다. 지도 기준으로 잰 값을 그대로
  // 넣으면 그 둘이 어긋난 만큼 밀린다 — 기준점을 맞춰 둔다.
  const O = (panel.offsetParent || wrap).getBoundingClientRect();

  let left = rightCol ? (B.left - W.left) - MAP_BRANCH_GAP - P.width
                      : (B.right - W.left) + MAP_BRANCH_GAP;
  left = Math.max(MAP_BRANCH_EDGE, Math.min(W.width - P.width - MAP_BRANCH_EDGE, left));
  let top = B.top - W.top;
  top = Math.max(MAP_BRANCH_EDGE, Math.min(W.height - P.height - MAP_BRANCH_EDGE, top));

  panel.style.right = 'auto';
  panel.style.left  = Math.round(left + (W.left - O.left)) + 'px';
  panel.style.top   = Math.round(top  + (W.top  - O.top))  + 'px';
  panel.dataset.branch = rightCol ? 'right' : 'left';
  // 줄기는 버튼 한가운데 높이에 맞춘다. 창이 가장자리에서 밀렸으면 그만큼
  // 어긋나므로 창 기준으로 다시 잰다.
  const stemY = (B.top + B.height / 2) - (W.top + top);
  panel.style.setProperty('--branch-y',
    Math.max(8, Math.min(P.height - 8, Math.round(stemY))) + 'px');
}

function _mapPanelClose(panelId) {
  switch (panelId) {
    case 'pp-menu':    togglePpMenu(false); break;
    case 'awy-panel':  toggleAwyLayer(); break;
    case 'geo-panel':  closeGeoSearch(); break;
    case 'notam-panel': closeNotamPanel(); break;
  }
}

// 하위 창을 여닫을 때마다 부른다. 여는 쪽이면 다른 창을 먼저 닫는다 —
// 같은 열의 두 창이 겹치면 어느 버튼에서 나온 것인지 알 수 없다.
function mapPanelOpened(panelId, open) {
  const panel = document.getElementById(panelId);
  const btn   = _mapPanelBtn(panelId);
  if (open) appEmit('panel:opening', panelId);   // 접힌 레이어 묶음을 먼저 편다(12-design)
  if (btn) btn.classList.toggle('branch-open', !!open);
  if (!panel) return;
  if (open) {
    // 줄이 접혀 있으면 먼저 편다. 창은 자기를 연 버튼에서 가지를 뻗은 모양으로
    // 자리를 잡는데(anchorMapPanel), 그 버튼이 감춰져 있으면 붙을 데가 없다.
    // 지도의 공항을 눌러 WX 를 여는 길처럼 버튼을 거치지 않는 경로가 있다.
    try { if (typeof mapRailOpen !== 'undefined' && !mapRailOpen) toggleMapRail(true); }
    catch (e) { _swallow(e); }
    MAP_PANELS.forEach(([id]) => {
      if (id !== panelId && isMapPanelOpen(id)) { try { _mapPanelClose(id); } catch(e) { _swallow(e); } }
    });
    // 크기가 잡힌 뒤에 재야 폭·높이가 0 이 아니다
    requestAnimationFrame(() => { try { anchorMapPanel(panelId); } catch(e) { _swallow(e); } });
  } else {
    panel.style.left = ''; panel.style.top = ''; panel.style.right = '';
    panel.style.maxWidth = '';
    panel.style.removeProperty('--branch-y');
    delete panel.dataset.branch;
    if (typeof mapSheetUndock === 'function') mapSheetUndock(panel);
  }
}

// 화면이 바뀌면(회전·분할 조절·전체화면 전환) 열려 있는 창을 다시 붙인다
(function reanchorOnResize() {
  let t = null;
  const again = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      MAP_PANELS.forEach(([id]) => { if (isMapPanelOpen(id)) anchorMapPanel(id); });
    }, 160);
  };
  window.addEventListener('resize', again);
  window.addEventListener('orientationchange', again);
})();

// ══════════════════════════════════════════════════════
// 지도 버튼 줄 — 왼쪽 한 줄, 넘치면 굴려 본다
// ══════════════════════════════════════════════════════
// 종전에는 여기에 layoutMapLsk() 가 있었다. 버튼을 좌·우 두 칸으로 갈라
// 세우느라 버튼 수를 세어 컨테이너 높이를 넣고, 세로가 모자라면 버튼 높이를
// 34px 에서 26px 까지 낮췄다. 화면 크기·버튼 수·시뮬 모드가 바뀔 때마다
// 다시 재야 해서 부르는 자리가 세 곳이었고, 그중 하나만 빠져도 칸이 어긋났다.
//
// 지금은 왼쪽 한 줄이고, 넘치면 그 줄을 굴린다(#map-lsk 의 overflow-y).
// 브라우저가 알아서 하는 일이라 잴 것도, 다시 부를 자리도 없다.
//
// ── 접기 · 펼치기 ────────────────────────────────────────────────
// 버튼과 글씨를 1.5 배로 키운 뒤로 줄이 지도 왼쪽을 넉넉히 가린다. 지형을
// 볼 때는 걷어내고, 만질 때만 펴는 편이 낫다 — 그래서 줄 맨 위에 여닫는
// 버튼 하나를 둔다. 접으면 그 버튼만 남는다.
//
// 접을 때 열려 있던 하위 창(WX·FIX·AWY·공역·＋)은 함께 닫는다. 그 창들은
// 자기를 연 버튼에서 가지를 뻗은 모양으로 자리를 잡는데(anchorMapPanel),
// 그 버튼이 사라지면 가지가 허공에서 나온다.
let mapRailOpen = true;
try { mapRailOpen = appStore.str('mapRailOpen') !== '0'; } catch (e) { _swallow(e); }

function _mapRailRender() {
  const rail = document.getElementById('map-lsk');
  const btn  = document.getElementById('map-lsk-toggle');
  if (!rail || !btn) return;
  rail.classList.toggle('collapsed', !mapRailOpen);
  appEmit('maprail:toggle', mapRailOpen);   // 접으면 레이어 묶음도 접는다(12-design)
  btn.textContent = mapRailOpen ? '접기' : '펼치기';
  btn.title = mapRailOpen ? '지도 버튼 줄 접기' : '지도 버튼 줄 펼치기';
}

function toggleMapRail(force) {
  mapRailOpen = (force === undefined) ? !mapRailOpen : !!force;
  if (!mapRailOpen) {
    // 열려 있던 하위 창부터 닫는다 — 가지를 뻗어 나온 버튼이 사라지므로
    MAP_PANELS.forEach(([id]) => { if (isMapPanelOpen(id)) _mapPanelClose(id); });
  }
  appStore.setFlag('mapRailOpen', mapRailOpen);
  _mapRailRender();
}
_mapRailRender();
