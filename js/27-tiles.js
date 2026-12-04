// ══════════════════════════════════════════════════════════════════
//  27-tiles — 지도 공급처(타일) 고르기 · 미리 받기 허용 여부
// ══════════════════════════════════════════════════════════════════
// 지도 바탕 두 칸(일반 MAP · 위성 SAT)마다 어디서 타일을 받을지 고른다.
//   · OpenStreetMap 공개 서버 — 보기만. 공개 서버의 타일 사용 정책이 '미리 받기 · 지역 통째 받기'를
//     금지한다(https://operations.osmfoundation.org/policies/tiles/). 상용 앱은 자체 서버나 유료 공급처를 쓴다.
//   · Esri World Imagery — 보기만. 사용 조건이 오프라인용 내보내기를 허용하지 않는다.
//   · VWorld(국토교통부 공간정보 오픈플랫폼) — 사용자가 받은 인증키로. 등록한 도메인에서만 열린다.
//     미리 받기 허용 여부는 VWorld 약관을 확인한 사람이 직접 켠다.
//   · 직접 입력(XYZ 주소) — 계약한 공급처(MapTiler 등)나 자체 타일 서버. 약관이 미리 받기를
//     허락하는지 사용자가 확인하고 켠다.
// 지나가며 본 타일을 기기에 두는 일(서비스 워커 캐시)은 브라우저 캐시와 같아 어느 공급처든 한다 —
// 막는 것은 '경로 지도 미리 받기' · '주변 지도 캐시'처럼 보지 않은 타일을 한꺼번에 받는 일이다.
const TILE_KEY = 'tileSrc';
const TILE_DEF = { map: 'osm', sat: 'esri', vwKey: '', vwOffline: false, custom: { map: {}, sat: {} } };
const _tA = (href, txt) => `<a href="${href}" target="_blank" rel="noopener">${txt}</a>`;
const TILE_PROVIDERS = {
  osm: {
    slot: 'map', name: 'OpenStreetMap 공개 서버', note: '보기만 · 미리 받기 금지',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19,
    attr: `© ${_tA('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors`,
    offline: false, why: 'OpenStreetMap 공개 타일 서버는 미리 받기 · 지역 통째 받기를 금지합니다(타일 사용 정책).',
  },
  esri: {
    slot: 'sat', name: 'Esri World Imagery', note: '보기만 · 오프라인 내보내기 불가',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19,
    attr: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    offline: false, why: 'Esri World Imagery 는 오프라인용으로 타일을 내려받는 것을 허용하지 않습니다(사용 조건).',
  },
  vworld: {
    slot: 'both', name: 'VWorld (국토교통부)', note: '인증키 필요 · 한국 지역',
    layer: { map: ['Base', 'png'], sat: ['Satellite', 'jpeg'] }, min: 6, max: 19,
    attr: `지도 © ${_tA('https://www.vworld.kr', 'VWorld')}(국토교통부)`,
  },
  custom: { slot: 'both', name: '직접 입력(XYZ 주소)', note: '계약한 공급처 · 자체 서버' },
};

function tileCfg() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(TILE_KEY) || 'null'); } catch (e) { c = null; }
  c = Object.assign({}, TILE_DEF, c && typeof c === 'object' ? c : {});
  c.custom = Object.assign({ map: {}, sat: {} }, c.custom || {});
  return c;
}
function tileCfgSave(c) { try { localStorage.setItem(TILE_KEY, JSON.stringify(c)); } catch (e) { _swallow(e); } }
function tileSlotNow() { return document.getElementById('layer-btn')?.classList.contains('sat') ? 'sat' : 'map'; }

// 한 칸(map/sat)에 지금 쓸 공급처 — 설정이 덜 됐으면(키 · 주소 없음) 기본 공급처로 돌아간다
function tileProv(slot, cfg) {
  const c = cfg || tileCfg(), id = c[slot];
  const base = id => Object.assign({ id, slot }, TILE_PROVIDERS[id]);
  if (id === 'vworld') {
    // 비워 두면 주소 검색(10-geo)에 쓰는 키 — 이 앱 주소로 등록한 기본 키나 사용자가 넣은 키
    const key = String(c.vwKey || '').trim() || (typeof vworldKey === 'function' ? vworldKey() : '');
    if (!key) return Object.assign(base(slot === 'sat' ? 'esri' : 'osm'), { fallback: 'VWorld 인증키가 없습니다' });
    const [lyr, ext] = TILE_PROVIDERS.vworld.layer[slot];
    return Object.assign(base('vworld'), {
      url: `https://api.vworld.kr/req/wmts/1.0.0/${encodeURIComponent(key)}/${lyr}/{z}/{y}/{x}.${ext}${typeof vworldTileQuery === 'function' ? vworldTileQuery() : ''}`,
      offline: !!c.vwOffline, why: 'VWorld 약관에서 미리 받기(오프라인 저장) 허용 여부를 확인한 뒤 지도 공급처 설정에서 켜 주세요.',
    });
  }
  if (id === 'custom') {
    const cu = c.custom[slot] || {}, url = String(cu.url || '').trim().replace('{s}', 'a');
    if (!/^https:\/\/[^\s{}]+\/.*\{z\}.*\{-?[xy]\}/.test(url)) return Object.assign(base(slot === 'sat' ? 'esri' : 'osm'), { fallback: '직접 입력한 주소가 올바르지 않습니다' });
    return Object.assign(base('custom'), {
      url, max: Math.min(22, Math.max(1, +cu.max || 19)),
      attr: escHtml(String(cu.attr || '').trim()) || '지도 출처를 적어 주세요',
      offline: !!cu.offline, why: '직접 입력한 공급처의 약관에서 미리 받기 허용 여부를 확인한 뒤 지도 공급처 설정에서 켜 주세요.',
    });
  }
  return TILE_PROVIDERS[id] && TILE_PROVIDERS[id].slot === slot ? base(id) : base(slot === 'sat' ? 'esri' : 'osm');
}
// 타일 주소 — 경로 지도 받기 · 받아 둔 지도 확인이 보기와 같은 주소를 써야 캐시가 맞는다
function tileUrlFrom(tpl, t) {
  return tpl.replace('{z}', t.z).replace('{x}', t.x).replace('{-y}', (1 << t.z) - 1 - t.y).replace('{y}', t.y);
}
function tileUrl(t, sat) { return tileUrlFrom(tileProv(sat ? 'sat' : 'map').url, t); }
function tileOffline(sat) { const p = tileProv(sat ? 'sat' : 'map'); return { ok: !!p.offline, why: p.why || '', name: p.name }; }
// 미리 받기 전에 — 허락되지 않는 공급처면 까닭을 알리고 공급처 설정으로
async function tileOfflineGate(sat) {
  // 항공도 · 해도(30-mapkind)는 보기만 — 겹침 층(공역 WMS · OpenSeaMap)은 미리 받지 않는다
  if (typeof mapKind !== 'undefined' && (mapKind === 'aero' || mapKind === 'sea')) {
    await uiAlert(`${mapKind === 'aero' ? '항공도' : '해도'}는 미리 받을 수 없습니다 — 공역(VWorld WMS) · 항로표지(OpenSeaMap) 층은 보기만 됩니다.\n일반 · 위성 지도로 바꾼 뒤 받으세요.`);
    return false;
  }
  const o = tileOffline(sat);
  if (o.ok) return true;
  if (await uiConfirm(`${sat ? '위성' : '일반'} 지도: ${o.name}\n\n${o.why}\n\n미리 받기가 허용된 공급처(계약한 공급처 · 자체 서버 등)를 고르면 받을 수 있습니다.\n지나가며 본 지역은 지금도 기기에 남습니다.`, { okText: '공급처 설정', cancelText: '닫기' })) tileSrcOpen();
  return false;
}

// ── 지도 층에 적용 ─────────────────────────────────────────────────
// 출처 표기는 층이 내려갈 때 떼고 올라올 때 붙는다 — 그래서 '내리기 → 바꾸기 → 올리기' 순서로 바꾼다.
let _tileApplied = { map: '', sat: '' };
function _tileSet(layer, p) {
  const sig = p.url + '|' + p.attr + '|' + (p.min || 0) + '|' + p.max;
  const slot = layer === satLayer ? 'sat' : 'map';
  if (_tileApplied[slot] === sig) return;
  _tileApplied[slot] = sig;
  // 이미 그 공급처면(처음 켤 때 기본값 그대로) 층을 내렸다 올리지 않는다
  if (layer._url === p.url && layer.options.attribution === p.attr && (layer.options.maxNativeZoom || layer.options.maxZoom) === p.max && (layer.options.minZoom || 0) === (p.min || 0)) return;
  const on = leafMap.hasLayer(layer);
  if (on) leafMap.removeLayer(layer);
  layer.options.attribution = p.attr;
  layer.options.maxZoom = Math.max(p.max, 19);
  layer.options.maxNativeZoom = p.max;
  layer.options.minZoom = p.min || 0;
  layer.setUrl(p.url, true);
  if (on) layer.addTo(leafMap);
}
function tileApply() {
  if (typeof leafMap === 'undefined') return;
  const c = tileCfg();
  try { _tileSet(osmLayer, tileProv('map', c)); _tileSet(satLayer, tileProv('sat', c)); } catch (e) { _swallow(e); }
  // 3D 는 위성 바탕을 쓴다 — 이미 만들어졌으면 소스를 갈아 끼운다
  try {
    if (typeof _ml3d !== 'undefined' && _ml3d && _ml3d.getSource && _ml3d.getSource('satellite')) {
      const p = tileProv('sat', c), src = _ml3d.getSource('satellite');
      if (src.setTiles) src.setTiles([p.url]);
    }
  } catch (e) { _swallow(e); }
  tileHostsPost();
}
// 3D(MapLibre) 위성 소스 — 04-map 이 3D 를 처음 만들 때 부른다
function tileSat3d() { const p = tileProv('sat'); return { url: p.url, attr: p.attr.replace(/<[^>]+>/g, ''), max: p.max }; }

// 서비스 워커에 '이 주소로 시작하면 지도 타일' 이라고 알린다(직접 입력한 공급처는 워커가 모른다)
function tileHostsPost() {
  try {
    const c = tileCfg(), hosts = [];
    ['map', 'sat'].forEach(slot => {
      const p = tileProv(slot, c);
      if (p.id !== 'custom') return;
      hosts.push({ p: p.url.slice(0, p.url.indexOf('{')), k: slot === 'sat' ? 'sat' : 'osm' });
    });
    const msg = { type: 'tileHosts', hosts };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage(msg);
    else if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(r => r.active && r.active.postMessage(msg)).catch(_swallow);
  } catch (e) { _swallow(e); }
}

// ── 설정 화면 ──────────────────────────────────────────────────────
function tileSrcOpen() {
  const c = tileCfg();
  const opt = slot => Object.entries(TILE_PROVIDERS).filter(([, p]) => p.slot === slot || p.slot === 'both').map(([id, p]) =>
    `<label class="ts-opt"><input type="radio" name="ts-${slot}" value="${id}" ${c[slot] === id ? 'checked' : ''}>` +
    `<span><b>${p.name}</b><small>${p.note}</small></span></label>`).join('');
  const cust = slot => {
    const cu = c.custom[slot] || {};
    return `<div class="ts-cust" data-slot="${slot}">` +
      `<input class="ui-input" id="ts-${slot}-url" placeholder="https://…/{z}/{x}/{y}.png?key=…" value="${escHtml(cu.url || '')}" autocomplete="off" spellcheck="false">` +
      `<input class="ui-input" id="ts-${slot}-attr" placeholder="출처 표기 (예: © MapTiler © OpenStreetMap contributors)" value="${escHtml(cu.attr || '')}">` +
      `<label class="ts-chk"><input type="checkbox" id="ts-${slot}-off" ${cu.offline ? 'checked' : ''}> 이 공급처의 약관이 미리 받기(오프라인 저장)를 허락합니다</label></div>`;
  };
  const cur = slot => { const p = tileProv(slot, c); return `${p.name}${p.fallback ? ` <i>(${p.fallback} — 기본 공급처로 표시 중)</i>` : ''} · 미리 받기 ${p.offline ? '<b class="ok">가능</b>' : '<b class="no">불가</b>'}`; };
  uiSheetOpen('tile-src', '지도 공급처', `<div class="ts-wrap">
    <p class="ts-lead">지도 그림(타일)을 어디서 받을지 고릅니다. 공급처마다 사용 조건이 다릅니다 — 특히 <b>미리 받기(오프라인 저장)</b>는 허락한 곳에서만 됩니다.
      앱을 판매 · 배포하려면 상용 이용이 허락된 공급처와 계약하거나 자체 타일 서버를 쓰세요.</p>
    <div class="ts-h">일반 지도 (MAP) <small>${cur('map')}</small></div>${opt('map')}${cust('map')}
    <div class="ts-h">위성 지도 (SAT) <small>${cur('sat')}</small></div>${opt('sat')}${cust('sat')}
    <div class="ts-h">VWorld 인증키</div>
    <input class="ui-input" id="ts-vw-key" placeholder="비워 두면 주소 검색에 쓰는 VWorld 키를 씁니다" value="${escHtml(c.vwKey || '')}" autocomplete="off" spellcheck="false">
    <label class="ts-chk"><input type="checkbox" id="ts-vw-off" ${c.vwOffline ? 'checked' : ''}> VWorld 약관을 확인했고 미리 받기가 허락됩니다</label>
    <p class="ts-dim">VWorld 키는 vworld.kr 에서 받고 이 앱 주소를 등록한 것이어야 하며, WMTS/TMS 지도 사용이 켜져 있어야 합니다. 인증키는 이 기기에만 저장되고 VWorld 타일 주소에만 들어갑니다. 공개 서버(OSM · Esri)는 지나가며 본 지역만 기기에 남습니다.</p>
    <div class="ts-foot"><button class="ui-btn primary" ${act('tileSrcSave')}>저장</button></div></div>`);
}
async function tileSrcSave() {
  const c = tileCfg(), val = id => (document.getElementById(id) || {}).value || '', chk = id => !!(document.getElementById(id) || {}).checked;
  ['map', 'sat'].forEach(slot => {
    const r = document.querySelector(`input[name="ts-${slot}"]:checked`);
    if (r) c[slot] = r.value;
    c.custom[slot] = { url: val(`ts-${slot}-url`).trim(), attr: val(`ts-${slot}-attr`).trim(), offline: chk(`ts-${slot}-off`), max: (c.custom[slot] || {}).max };
  });
  c.vwKey = val('ts-vw-key').trim(); c.vwOffline = chk('ts-vw-off');
  const bad = ['map', 'sat'].map(slot => tileProv(slot, c)).filter(p => p.fallback);
  if (bad.length) await uiAlert(`${bad.map(p => `${p.slot === 'sat' ? '위성' : '일반'} 지도: ${p.fallback}`).join('\n')}\n\n고칠 때까지 기본 공급처로 보입니다.`);
  const custNoAttr = ['map', 'sat'].some(slot => c[slot] === 'custom' && !c.custom[slot].attr);
  if (custNoAttr) await uiAlert('직접 입력한 공급처의 출처 표기를 적어 주세요 — 대부분의 공급처가 지도 위 출처 표기를 조건으로 합니다.');
  tileCfgSave(c);
  tileApply();
  uiSheetClose('tile-src');
  uiToast('지도 공급처를 바꿨습니다');
}

// 설정 → 화면에 한 줄
_SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => {
  const m = tileProv('map'), s = tileProv('sat');
  return ACT(act('tileSrcOpen'), '지도 공급처', `일반: ${m.name} · 위성: ${s.name} — 미리 받기 ${m.offline || s.offline ? '일부 가능' : '불가(공개 서버)'}`);
} });
appRegister({ tileSrcOpen, tileSrcSave });

(function tileCss() {
  const st = document.createElement('style');
  st.textContent = `
.ts-wrap { display:flex; flex-direction:column; gap:8px; padding-bottom:8px; }
.ts-lead, .ts-dim { margin:0; color:var(--muted, #9fb0bf); font-size:12.5px; line-height:1.5; } .ts-dim { font-size:11.5px; }
.ts-h { margin-top:8px; font-weight:700; color:#e6eef5; font-size:13px; } .ts-h small { display:block; font-weight:500; color:#8fa2b3; font-size:11.5px; margin-top:2px; }
.ts-h i { color:#ffcc44; font-style:normal; } .ts-h .ok { color:#5ee08a; } .ts-h .no { color:#ff8a7a; }
.ts-opt { display:flex; gap:10px; align-items:flex-start; padding:8px 10px; border-radius:10px; background:rgba(255,255,255,.04); cursor:pointer; }
.ts-opt input { margin-top:3px; } .ts-opt b { display:block; font-size:13px; color:#e6eef5; } .ts-opt small { color:#8fa2b3; font-size:11.5px; }
.ts-cust { display:flex; flex-direction:column; gap:6px; padding-left:8px; }
.ts-chk { display:flex; gap:8px; align-items:flex-start; font-size:12px; color:#c9d6e2; line-height:1.4; }
.ts-foot { display:flex; justify-content:flex-end; margin-top:6px; }`;
  document.head.appendChild(st);
})();

tileApply();
