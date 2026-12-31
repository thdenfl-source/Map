// ─────────────────────────────────────────────────────────────
// 06-nav.js — 항법 · 비행계획 · 홀딩 · 순서 바꾸기 · 구간 시간 · 계획 바람 · 연료
// (웨이포인트 상세 · VNAV 입력 · 사용자 SID · 주소로 찾기는 06-nav-wpt.js)
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// NAVIGATION
// ══════════════════════════════════════════════════════
function updateNav(){
  // BRG1: FMS = active WP, VOR/LOC = selected navaid
  if (navSrc === 'FMS') {
    if (S.awp>=0&&S.awp<S.wps.length) {
      const wp=S.wps[S.awp];
      S.brg = bearing(S.lat,S.lon,wp.lat,wp.lon);
      S.dtw = distance(S.lat,S.lon,wp.lat,wp.lon);
      // Direct To 로 잡은 구간의 코스는 '지금 있는 자리에서 그 지점으로' 다 —
      // 항공기가 움직이면 같이 움직인다. S.fwp < 0 만으로는 가릴 수 없다.
      // 그 상태는 '활성 WP 를 지나는 고정 코스(FCP CRS·OBS 해제 등)' 와 같기
      // 때문이다. 그쪽은 코스를 정해 두고 인터셉트하는 것이라 굳어 있어야 한다.
      if (S.dtoLive && !obsOn && S.fwp < 0 && !Number.isFinite(wp.inCrs))
        S.crs = S.brg;
      S.xtk = courseXtk(activeCourseLine());   // CDI·지도·AP와 같은 기준선
    } else { S.brg=0; S.dtw=0; S.xtk=0; }
  } else {
    // VOR / LOC — BRG1 points to the selected navaid station
    if (navLat !== null) {
      S.brg = bearing(S.lat,S.lon,navLat,navLon);
      S.dtw = distance(S.lat,S.lon,navLat,navLon);
    } else { S.brg=0; S.dtw=0; }
    S.xtk = 0;
  }


  updateCrsLine();
}

// ══════════════════════════════════════════════════════
// FLIGHT PLAN STATE MACHINE
// ══════════════════════════════════════════════════════
let fpMode = 'LIST'; // 'LIST'|'ADD'|'IDENT'|'LAT'|'LON'|'IFR'|'SIDNEW'|'HOLD'|'WPT'|'GEO'
let fpWptIdx  = -1;    // 상세 화면을 연 웨이포인트
let fpEditIdx = -1;    // 이름·좌표를 '새로 추가' 가 아니라 '고치는' 대상
let fpNumFld  = null;  // 상세 화면의 숫자 입력 대상 ('VALT' | 'VOFS')
let fpSavePick = false; // 상세 화면에서 '포인트에 저장' 폴더 고르기를 펼쳤나
let fpInputBuf = '';
let fpTempLat = null;
let fpIfrPhase = 'dep';

function fpGo(mode) { fpMode = mode; if(mode==='IDENT'||mode==='LAT'||mode==='LON') fpInputBuf=''; if (mode === 'LAT') fpGridSeeded = false; fpRender(); }

// FPL 자동 저장 — 새로고침해도 비행계획 유지
// PLAN 을 그릴 때마다 부른다 — 적힌 것과 같으면 적지 않는다(저장소 쓰기는 화면을 멈추게 하는 동기 작업이다)
function _fplPersist() {
  try {
    const js = JSON.stringify({ wps: S.wps, awp: S.awp });
    if (appStore.str('fplSave') !== js) appStore.setStr('fplSave', js);
  } catch (e) { _swallow(e); }
}
function _fplRestore() {
  try {
    const s = appStore.get('fplSave', null);
    if (s && Array.isArray(s.wps) && s.wps.length) {
      S.wps = s.wps;
      S.awp = (typeof s.awp === 'number' && s.awp < s.wps.length) ? s.awp : -1;
      updateWpMarkers(); updateNav();
    }
  } catch(e) { _swallow(e); }
}

function fpRender() {
  const area   = document.getElementById('fp-content-area');
  const title  = document.getElementById('fp-mode-title');
  const footer = document.getElementById('fp-footer-nav');
  _fplPersist();   // FPL 변경 경로마다 호출되므로 여기서 자동 저장
  if (!area) return;
  switch(fpMode) {
    case 'LIST':  fpRenderList(area, title, footer);  break;
    case 'ADD':   fpRenderAdd(area, title, footer);   break;
    case 'IDENT': fpRenderIdent(area, title, footer); break;
    case 'LAT':   fpRenderCoord(area, title, footer, 'LAT'); break;
    case 'LON':   fpRenderCoord(area, title, footer, 'LON'); break;
    case 'IFR':   fpRenderIfr(area, title, footer);  break;
    case 'SIDNEW': fpRenderSidNew(area, title, footer); break;
    case 'HOLD':  fpRenderHold(area, title, footer);  break;
    case 'WPT':   fpRenderWpt(area, title, footer);   break;
    case 'RB':    fpRenderRadial(area, title, footer); break;
    case 'RR':    fpRenderRadial(area, title, footer); break;
    case 'REFPICK': fpRenderRefPick(area, title, footer); break;
    case 'GEO':   fpRenderGeo(area, title, footer);   break;
    case 'LIB':   if (typeof fpRenderLib === 'function') fpRenderLib(area, title, footer); break;   // 13-logbook.js
  }
  appEmit('fp:screen', fpMode, area, title, footer);   // 제목 · 아래 단추 한국어(18-design)
}

// ══════════════════════════════════════════════════════
// 참조점 기준 좌표 산출 (BRG/DIST · BRG/BRG)
// ══════════════════════════════════════════════════════
// 두 대권(참조점 + 방위)의 교점. 방위는 모두 진북 기준.
// (movable-type.co.uk/scripts/latlong.html 의 intersection 공식)
function radialIntersect(la1, lo1, brg13, la2, lo2, brg23) {
  const f1 = la1 * D2R, l1 = lo1 * D2R, f2 = la2 * D2R, l2 = lo2 * D2R;
  const t13 = brg13 * D2R, t23 = brg23 * D2R;
  const df = f2 - f1, dl = l2 - l1;
  const d12 = 2 * Math.asin(Math.sqrt(Math.sin(df/2)**2 +
              Math.cos(f1) * Math.cos(f2) * Math.sin(dl/2)**2));
  if (Math.abs(d12) < 1e-12) return null;                 // 같은 지점
  let ca = (Math.sin(f2) - Math.sin(f1) * Math.cos(d12)) / (Math.sin(d12) * Math.cos(f1));
  let cb = (Math.sin(f1) - Math.sin(f2) * Math.cos(d12)) / (Math.sin(d12) * Math.cos(f2));
  const ta = Math.acos(Math.min(1, Math.max(-1, ca)));
  const tb = Math.acos(Math.min(1, Math.max(-1, cb)));
  const t12 = Math.sin(dl) > 0 ? ta : 2 * Math.PI - ta;
  const t21 = Math.sin(dl) > 0 ? 2 * Math.PI - tb : tb;
  const a1 = t13 - t12, a2 = t21 - t23;
  if (Math.sin(a1) === 0 && Math.sin(a2) === 0) return null;   // 무수히 많음
  if (Math.sin(a1) * Math.sin(a2) < 0) return null;            // 교점이 대척점 쪽
  const a3 = Math.acos(Math.min(1, Math.max(-1,
             -Math.cos(a1) * Math.cos(a2) + Math.sin(a1) * Math.sin(a2) * Math.cos(d12))));
  const d13 = Math.atan2(Math.sin(d12) * Math.sin(a1) * Math.sin(a2),
                         Math.cos(a2) + Math.cos(a1) * Math.cos(a3));
  const f3 = Math.asin(Math.min(1, Math.max(-1,
             Math.sin(f1) * Math.cos(d13) + Math.cos(f1) * Math.sin(d13) * Math.cos(t13))));
  const dl13 = Math.atan2(Math.sin(t13) * Math.sin(d13) * Math.cos(f1),
                          Math.cos(d13) - Math.sin(f1) * Math.sin(f3));
  const l3 = l1 + dl13;
  return [f3 / D2R, normA((l3 / D2R) + 540) - 180];
}

let fpRefMode = 'RB';            // 'RB' = 참조점+방위+거리, 'RR' = 두 방위 교점
let fpRefSlot = 1;               // 참조점 선택 중인 슬롯(1·2)
let fpRefQ = '';                 // 참조점 검색어
let fpRefCat = 'ALL';            // ALL | VOR | FIX | APT | FPL
let fpRef = { r1: null, b1: 360, d1: 10, r2: null, b2: 360 };

function fpRefOpen(mode) {
  fpRefMode = mode;
  if (!fpRef.r1) fpRefQ = '';
  // 숫자판은 늘 펴 둔다 — 값 칸과 함께 보이는 게 이 화면의 요점이다
  fpRefNumFld = 'b1'; fpInputBuf = '';
  fpGo(mode);
}
// 참조점 후보 — 비행계획 WP · VOR · 공항 · AIP 픽스
function fpRefCandidates() {
  const out = [], seen = new Set();
  const vorIds = new Set(ENR_VORS.map(v => v.id));
  const add = (ident, lat, lon, cat, name) => {
    if (!ident || lat == null || lon == null) return;
    const k = cat + ':' + ident;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ ident, lat, lon, cat, name: name || '' });
  };
  S.wps.forEach(w => add(w.ident, w.lat, w.lon, 'FPL'));
  ENR_VORS.forEach(v => add(v.id, v.lat, v.lon, 'VOR', v.name + ' · ' + v.freq));
  AIRPORTS.forEach(a => add(a.ident, a.lat, a.lon, 'APT', a.name));
  Object.entries(IFR_FIXES).forEach(([k, v]) => {
    if (!vorIds.has(k)) add(k, v.lat, v.lon, 'FIX');
  });
  return out;
}
function fpRefPick(slot) { fpRefSlot = slot; fpRefQ = ''; fpGo('REFPICK'); }
function fpRefChoose(cat, ident) {
  const c = fpRefCandidates().find(x => x.cat === cat && x.ident === ident);
  if (c) fpRef[fpRefSlot === 2 ? 'r2' : 'r1'] = { ident: c.ident, lat: c.lat, lon: c.lon, cat: c.cat };
  fpGo(fpRefMode);
}
function fpRefType(ch) { if (fpRefQ.length < 6) { fpRefQ += ch; fpRender(); } }
function fpRefBksp()   { fpRefQ = fpRefQ.slice(0, -1); fpRender(); }
function fpRefSetCat(c) { fpRefCat = c; fpRender(); }
// 화면 안에 함께 놓는 숫자판. 값 칸을 누르면 그 칸이 '입력 중' 이 되고,
// 바로 아래 숫자판으로 친다. 숫자판만 있는 화면으로 넘어갔다 돌아오지 않는다 —
// 넘어가면 방금 넣은 값과 나머지 칸을 같이 볼 수가 없다.
function _padHtml(entAct) {
  const k = (label, act, arg, cls) =>
    `<div class="fp-pad-key${cls ? ' ' + cls : ''}" data-act="${act}"` +
    `${arg !== undefined ? ` data-arg='${arg}'` : ''}>${label}</div>`;
  const num = n => k(n, 'fpType', `["${n}"]`);
  return `<div class="fp-pad5">` +
    [1,2,3,4,5].map(num).join('') +
    [6,7,8,9,0].map(num).join('') +
    k('.', 'fpType', '["."]') +
    k('⬅', 'fpBksp') +
    k('CLR', 'fpPadClr', undefined, 'clr') +
    k('ENT', entAct, undefined, 'ent wide') +
    `</div>`;
}
function fpPadClr() { fpInputBuf = ''; fpRender(); }

// 방위·거리도 좌표와 같은 방식으로 넣는다 — 화살표로 한 칸씩 밀지 않고,
// 값을 눌러 숫자판에 직접 친다. 입력 방식이 화면마다 다르면 손이 헷갈린다.
let fpRefNumFld = null;   // 'b1' | 'd1' | 'b2'
function fpRefNum(fld) {
  fpRefNumFld = fld; fpInputBuf = '';
  fpRender();
}

const FP_REF_NUM = {
  b1: { lbl: '방위 (RADIAL)',    unit: '°M', hint: '참조점에서 바깥으로 향하는 자북 방위. 0 ~ 360',
        min: 0, max: 360 },
  b2: { lbl: '방위 #2 (RADIAL)', unit: '°M', hint: '참조점 #2 에서 바깥으로 향하는 자북 방위. 0 ~ 360',
        min: 0, max: 360 },
  d1: { lbl: '거리 (DISTANCE)',  unit: 'NM', hint: '참조점에서 그 방위로 나아갈 거리. 0.1 ~ 400 NM',
        min: 0.1, max: 400 },
};
function fpConfirmRefNum() {
  const c = FP_REF_NUM[fpRefNumFld];
  if (!c) { fpGo(fpRefMode); return; }
  const v = parseFloat(fpInputBuf);
  if (isNaN(v)) { uiAlert('숫자를 입력하세요'); return; }
  if (v < c.min || v > c.max) { uiAlert(`${c.lbl} 범위: ${c.min} ~ ${c.max}${c.unit}`); return; }
  // 방위는 정수 1~360 으로 보관한다(0 은 360 과 같은 각이다)
  fpRef[fpRefNumFld] = (fpRefNumFld === 'd1')
    ? Math.round(v * 10) / 10
    : ((Math.round(v) + 359) % 360) + 1;
  // 다음 칸으로 옮겨 준다 — 방위 다음은 거리(RAD/RAD 는 방위 #2), 그 다음은 처음으로.
  // 숫자판을 닫지 않는다: 닫으면 화면이 다시 텅 비고 손이 위아래로 오간다.
  const next = { b1: fpRefMode === 'RB' ? 'd1' : 'b2', d1: 'b1', b2: 'b1' };
  fpInputBuf = ''; fpRefNumFld = next[fpRefNumFld] || 'b1';
  fpRender();
}
// 현재 입력으로 산출되는 좌표 — { lat, lon, ident } 또는 { err }
function fpRefSolve() {
  const r1 = fpRef.r1;
  if (!r1) return { err: '참조점 #1 을 고르세요' };
  if (fpRefMode === 'RB') {
    if (!(fpRef.d1 > 0)) return { err: '거리를 입력하세요' };
    const p = destPoint(r1.lat, r1.lon, toTrue(fpRef.b1), fpRef.d1);
    return { lat: p[0], lon: p[1],
             ident: `${r1.ident}${String(fpRef.b1).padStart(3,'0')}/${fpRef.d1}` };
  }
  const r2 = fpRef.r2;
  if (!r2) return { err: '참조점 #2 를 고르세요' };
  if (distance(r1.lat, r1.lon, r2.lat, r2.lon) < 0.05) return { err: '두 참조점이 같습니다' };
  const t1 = toTrue(fpRef.b1), t2 = toTrue(fpRef.b2);
  const p = radialIntersect(r1.lat, r1.lon, t1, r2.lat, r2.lon, t2);
  if (!p) return { err: '두 방위선이 만나지 않습니다 (평행하거나 같은 대권)' };
  // 대권은 지구 반대편에서도 만난다. 입력한 방위 쪽(전방)에 있고 실용 범위 안인
  // 교점만 받아들인다.
  const d1 = distance(r1.lat, r1.lon, p[0], p[1]);
  const d2 = distance(r2.lat, r2.lon, p[0], p[1]);
  const f1 = Math.abs(normAS(bearing(r1.lat, r1.lon, p[0], p[1]) - t1));
  const f2 = Math.abs(normAS(bearing(r2.lat, r2.lon, p[0], p[1]) - t2));
  if (f1 > 1 || f2 > 1)
    return { err: '두 방위선이 입력한 방향 앞쪽에서 만나지 않습니다 (반대편 교점)' };
  if (d1 > 600 || d2 > 600)
    return { err: `교점이 너무 멉니다 (${Math.round(Math.max(d1,d2))}NM) — 방위를 확인하세요` };
  // 교차각(cut angle) — 얕으면 좌표 오차가 크게 튄다
  const cut = Math.abs(normAS(bearing(p[0], p[1], r1.lat, r1.lon) -
                              bearing(p[0], p[1], r2.lat, r2.lon)));
  const cutA = Math.min(cut, 180 - cut);
  if (cutA < 10)
    return { err: `두 방위선의 교차각이 ${cutA.toFixed(0)}° 로 너무 얕습니다 (10° 이상 필요)` };
  return { lat: p[0], lon: p[1], ident: `${r1.ident}/${r2.ident}`,
           cut: cutA,
           warn: cutA < 30 ? `교차각 ${cutA.toFixed(0)}° — 얕은 각도라 좌표 오차가 커질 수 있습니다` : '' };
}
function fpRefApply() {
  const s = fpRefSolve();
  if (s.err) { uiAlert(s.err); return; }
  fpMode = 'LIST';
  pushWP({ ident: s.ident, lat: +s.lat.toFixed(6), lon: +s.lon.toFixed(6) });
  fpRender();
}

function _refBtnHtml(slot) {
  const r = slot === 2 ? fpRef.r2 : fpRef.r1;
  return `<div class="hold-btn${r ? ' on' : ''}" style="text-align:left;padding-left:8px;"
            data-onclick="fpRefPick(${slot})">${r ? escHtml(r.cat + ' · ' + r.ident) : '▸ 참조점 선택'}</div>`;
}
// 값 칸 — 누르면 숫자판이 열린다(참조점 고르는 칸과 같은 생김새)
function _refNumHtml(key) {
  const act = fpRefNumFld === key;
  const v = fpRef[key];
  const txt = act && fpInputBuf ? fpInputBuf
            : key === 'd1' ? (Math.round(v*10)/10).toFixed(1) + ' NM'
                           : String(Math.round(v)).padStart(3,'0') + '°M';
  return `<div class="hold-btn${act ? '' : ' on'}" data-act="fpRefNum" data-arg='["${key}"]'
            style="text-align:left;padding-left:8px;flex:1;font-size:13px;` +
    (act ? 'border-color:#00e5ff;color:#00e5ff;background:#001e28;' : '') + `">` +
    `${txt}${act ? '<span class="fp-disp-cursor">|</span>' : ''}</div>`;
}

function fpRenderRadial(area, title, footer) {
  const rb = fpRefMode === 'RB';
  title.textContent = rb ? '지점 — 방위/거리' : '지점 — 방위/방위 교점';
  const s = fpRefSolve();
  const okHtml = s.err
    ? `<div style="color:#e8a;font-size:11px;padding:6px 2px;">⚠ ${s.err}</div>`
    : `<div style="color:#0f8;font-size:11px;padding:6px 2px;line-height:1.7;">
         <b style="color:#ffcc44;font-size:13px;">${escHtml(s.ident)}</b><br>
         ${coordFmt(s.lat, s.lon)}<br>
         <span style="color:var(--c-text-3);">${coordFmtSub(s.lat, s.lon)}</span><br>
         <span style="color:var(--c-text-3);">현 위치에서 ${fmtA(toMag(bearing(S.lat,S.lon,s.lat,s.lon)))}°M ·
         ${distance(S.lat,S.lon,s.lat,s.lon).toFixed(1)}NM${s.cut ? ' · 교차각 ' + s.cut.toFixed(0) + '°' : ''}</span>
         ${s.warn ? `<br><span style="color:#e8a;">⚠ ${s.warn}</span>` : ''}
       </div>`;
  area.innerHTML = `
    <div class="fp-panel-border" style="padding:8px;">
      <div class="hold-row"><div class="hold-lbl">REF ${rb ? '' : '#1'}</div>${_refBtnHtml(1)}</div>
      <div class="hold-row"><div class="hold-lbl">BRG ${rb ? '' : '#1'}</div>${_refNumHtml('b1')}</div>
      ${rb ? `<div class="hold-row"><div class="hold-lbl">DIST</div>${_refNumHtml('d1')}</div>`
          : `<div class="hold-row"><div class="hold-lbl">REF #2</div>${_refBtnHtml(2)}</div>
             <div class="hold-row"><div class="hold-lbl">BRG #2</div>${_refNumHtml('b2')}</div>`}
      <div style="border-top:1px solid #1a2a3a;margin-top:6px;">${okHtml}</div>
      <div style="color:#00e5ff;font-size:var(--fs-xs);letter-spacing:0.5px;margin-top:2px;">
        ${FP_REF_NUM[fpRefNumFld] ? FP_REF_NUM[fpRefNumFld].lbl + ' 입력 중 · ' + FP_REF_NUM[fpRefNumFld].hint
                                  : '값 칸을 눌러 고른 뒤 아래 숫자판으로 칩니다'}</div>
      ${_padHtml('fpConfirmRefNum')}
    </div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>뒤로</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP</div>
    <div class="fp-nav-btn fp-nav-enter" data-act="fpRefApply"><span>↩</span>확인</div>`;
}

function fpRenderRefPick(area, title, footer) {
  title.textContent = fpRefMode === 'RR' ? '기준점 #' + fpRefSlot : '기준점';
  const q = fpRefQ.toUpperCase();
  let list = fpRefCandidates()
    .filter(c => (fpRefCat === 'ALL' || c.cat === fpRefCat) && (!q || c.ident.indexOf(q) === 0));
  list.forEach(c => c._d = distance(S.lat, S.lon, c.lat, c.lon));
  list.sort((a, b) => a._d - b._d);
  const shown = list.slice(0, 40);
  const cats = ['ALL','VOR','FIX','APT','FPL'];
  const rows = shown.map(c => `
    <div class="fp-wp-row" style="grid-template-columns:34px 1fr 60px;"
         data-onclick="fpRefChoose('${c.cat}','${c.ident}')">
      <span style="font-size:var(--fs-xs);color:#8ac6ff;">${c.cat}</span>
      <span class="fp-wp-ident">${escHtml(c.ident)}<span style="color:var(--c-text-3);font-size:var(--fs-xs);font-weight:normal;">
        ${c.name ? ' · ' + escHtml(c.name) : ''}</span></span>
      <span class="fp-wp-dist">${c._d.toFixed(0)}NM</span>
    </div>`).join('') ||
    `<div style="color:var(--c-text-3);font-size:var(--fs-xs);padding:10px 4px;">일치하는 참조점이 없습니다.</div>`;
  area.innerHTML = `
    <div style="display:flex;gap:4px;margin-bottom:5px;">
      ${cats.map(c => `<div class="hold-btn${fpRefCat===c?' on':''}"
         data-onclick="fpRefSetCat('${c}')">${c}</div>`).join('')}
    </div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;">
      <div class="fp-disp-box" style="flex:1;">${fpRefQ || '<span style="color:var(--c-text-3)">검색</span>'}</div>
      <div class="fp-bksp-btn" data-act="fpRefBksp">⬅</div>
    </div>
    <div class="fp-key-grid" style="grid-template-columns:repeat(9,1fr);gap:3px;">
      ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').map(k =>
        `<div class="fp-key" style="height:26px;font-size:11px;" data-onclick="fpRefType('${k}')">${k}</div>`).join('')}
    </div>
    <div class="fp-panel-border" style="padding:0;margin-top:5px;max-height:230px;overflow-y:auto;">
      ${rows}
    </div>
    <div style="color:var(--c-text-3);font-size:var(--fs-xs);padding:3px 2px;">${list.length}개 중 가까운 순 ${shown.length}개</div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-onclick="fpGo('${fpRefMode}')"><span>↩</span>뒤로</div>`;
}

// ══════════════════════════════════════════════════════
// 홀딩 패턴 설정 (비행계획 웨이포인트별)
// ══════════════════════════════════════════════════════
let fpHoldIdx = -1;
let fpHoldDraft = null;    // { dir, crsM, legType, legVal }

function fpHoldOpen(i) {
  if (i < 0 || i >= S.wps.length) return;
  const h = S.wps[i].hold;
  fpHoldIdx = i;
  fpHoldDraft = h
    ? { dir: h.dir === 'L' ? 'L' : 'R', crsM: Math.round(toMag(h.crs)),
        legType: h.legType === 'DIST' ? 'DIST' : 'TIME',
        legVal: h.legVal || (h.legType === 'DIST' ? 5 : 60) }
    : { dir: 'R', crsM: holdDefaultCrsMag(i), legType: 'TIME', legVal: 60 };
  fpHoldNumFld = 'crs'; fpInputBuf = '';
  fpGo('HOLD');
}
function fpHoldSet(k, v) {
  if (!fpHoldDraft) return;
  if (k === 'legType') {
    fpHoldDraft.legType = v;
    fpHoldDraft.legVal = (v === 'DIST') ? 5 : 60;   // 기본값으로 되돌린다
    fpInputBuf = '';                                 // 초와 NM 은 자릿수가 다르다
  } else fpHoldDraft[k] = v;
  fpRender();
}
// 코스·레그도 다른 화면과 같이 숫자판으로 넣는다. 종전에는 ≪ ◄ ► ≫ 와
// ▼ ▲ 로 밀어야 했고, 시간은 정해진 여섯 값(30·60·90·120·150·180초)만
// 고를 수 있어 45초 같은 값은 아예 넣을 수 없었다.
let fpHoldNumFld = 'crs';   // 'crs' | 'leg'
function fpHoldNum(fld) { fpHoldNumFld = fld; fpInputBuf = ''; fpRender(); }
function _holdNumCfg() {
  if (fpHoldNumFld === 'crs')
    return { lbl: '인바운드 코스', unit: '°M', min: 1, max: 360,
             hint: '픽스로 들어오는 자북 코스. 1 ~ 360' };
  if (fpHoldDraft && fpHoldDraft.legType === 'DIST')
    return { lbl: '아웃바운드 거리', unit: 'NM', min: 0.5, max: 20,
             hint: '아웃바운드 레그 길이(NM). 0.5 ~ 20' };
  return { lbl: '아웃바운드 시간', unit: 's', min: 10, max: 600,
           hint: '아웃바운드 레그 시간을 초로. 60 = 1:00 (10 ~ 600)' };
}
function fpConfirmHoldNum() {
  if (!fpHoldDraft) return;
  const c = _holdNumCfg();
  const v = parseFloat(fpInputBuf);
  if (isNaN(v)) { uiAlert('숫자를 입력하세요'); return; }
  if (v < c.min || v > c.max) { uiAlert(`${c.lbl} 범위: ${c.min} ~ ${c.max}${c.unit}`); return; }
  if (fpHoldNumFld === 'crs') fpHoldDraft.crsM = ((Math.round(v) + 359) % 360) + 1;
  else fpHoldDraft.legVal = (fpHoldDraft.legType === 'DIST')
    ? Math.round(v * 10) / 10 : Math.round(v);
  fpInputBuf = '';
  // 코스를 넣으면 레그 칸으로 넘겨 준다 — 손이 위아래로 오가지 않게
  if (fpHoldNumFld === 'crs') fpHoldNumFld = 'leg';
  fpRender();
}
// 값 칸 — 누르면 그 칸으로 입력이 옮겨 간다(아래 숫자판은 늘 펴져 있다)
function _holdNumHtml(fld, txt) {
  const act = fpHoldNumFld === fld;
  return `<div class="hold-btn${act ? '' : ' on'}" data-act="fpHoldNum" data-arg='["${fld}"]'
            style="text-align:center;font-size:15px;` +
    (act ? 'border-color:#00e5ff;color:#00e5ff;background:#001e28;' : '') + `">` +
    `${act && fpInputBuf ? fpInputBuf + '<span class="fp-disp-cursor">|</span>' : txt}</div>`;
}
function fpHoldApply() {
  if (fpHoldIdx < 0 || fpHoldIdx >= S.wps.length || !fpHoldDraft) { fpGo('LIST'); return; }
  S.wps[fpHoldIdx].hold = {
    dir: fpHoldDraft.dir,
    crs: toTrue(fpHoldDraft.crsM),          // 입력은 자북, 저장은 진북
    legType: fpHoldDraft.legType,
    legVal: fpHoldDraft.legVal,
  };
  try { updateHoldLine(); updateNav(); } catch(e) { _swallow(e); }
  fpGo('LIST');
}
function fpHoldRemove() {
  if (fpHoldIdx >= 0 && fpHoldIdx < S.wps.length) delete S.wps[fpHoldIdx].hold;
  holdExit();
  try { updateHoldLine(); updateNav(); } catch(e) { _swallow(e); }
  fpGo('LIST');
}

function fpRenderHold(area, title, footer) {
  const wp = S.wps[fpHoldIdx];
  if (!wp || !fpHoldDraft) { fpGo('LIST'); return; }
  const d = fpHoldDraft;
  title.textContent = '홀딩 — ' + (wp.ident || 'WPT');
  const legTxt = d.legType === 'DIST' ? d.legVal + ' NM'
                                      : (d.legVal >= 60 ? (d.legVal / 60) + ':' + String(d.legVal % 60).padStart(2,'0')
                                                        : d.legVal + 's');
  // 예상 패턴 크기 — 현재 속도 기준
  const R = navTurnRadiusNM();
  const legNM = d.legType === 'DIST' ? d.legVal : Math.max(20, groundSpdKt()) / 3600 * d.legVal;
  area.innerHTML = `
    <div class="fp-panel-border" style="padding:8px;">
      <div class="hold-row">
        <div class="hold-lbl">TURN</div>
        <div class="hold-seg">
          <div class="hold-btn${d.dir==='L'?' on':''}" data-act="fpHoldSet" data-arg='["dir", "L"]'>◄ LEFT</div>
          <div class="hold-btn${d.dir==='R'?' on':''}" data-act="fpHoldSet" data-arg='["dir", "R"]'>RIGHT ►</div>
        </div>
      </div>
      <div class="hold-row">
        <div class="hold-lbl">INBD CRS</div>
        ${_holdNumHtml('crs', String(d.crsM).padStart(3,'0') + '°M')}
      </div>
      <div class="hold-row">
        <div class="hold-lbl">LEG</div>
        <div class="hold-seg">
          <div class="hold-btn${d.legType==='TIME'?' on':''}" data-act="fpHoldSet" data-arg='["legType", "TIME"]'>TIME</div>
          <div class="hold-btn${d.legType==='DIST'?' on':''}" data-act="fpHoldSet" data-arg='["legType", "DIST"]'>DIST</div>
        </div>
      </div>
      <div class="hold-row">
        <div class="hold-lbl">${d.legType==='DIST'?'거리':'시간'}</div>
        ${_holdNumHtml('leg', legTxt)}
      </div>
      <div style="color:var(--c-text-3);font-size:var(--fs-xs);line-height:1.5;margin-top:6px;border-top:1px solid #1a2a3a;padding-top:5px;">
        선회반경 ${R.toFixed(2)}NM · 아웃바운드 ${legNM.toFixed(1)}NM · 패턴 폭 ${(2*R).toFixed(2)}NM
        (지상속도 ${Math.round(groundSpdKt())}kt 기준)
      </div>
      <div style="color:#00e5ff;font-size:var(--fs-xs);letter-spacing:0.5px;margin-top:4px;">
        ${_holdNumCfg().lbl} 입력 중 · ${_holdNumCfg().hint}</div>
      ${_padHtml('fpConfirmHoldNum')}
    </div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>↩</span>취소</div>
    ${wp.hold ? `<div class="fp-nav-btn" data-act="fpHoldRemove"><span>✕</span>홀딩 삭제</div>` : ''}
    <div class="fp-nav-btn fp-nav-enter" data-act="fpHoldApply"><span>↩</span>확인</div>`;
}

// ══════════════════════════════════════════════════════
// 비행계획 순서 바꾸기 (손잡이 ≡ 를 끌어서)
// ══════════════════════════════════════════════════════
// 순서는 인덱스가 아니라 '어느 웨이포인트냐' 로 유지한다. 활성 WP(S.awp)·
// 이전 WP(S.fwp) 를 인덱스로 들고 있으면 순서를 바꾸는 순간
// 엉뚱한 지점을 가리킨다 — 객체를 기억했다가 새 자리에서 다시 찾는다.
//   order: 새 순서대로 늘어놓은 '옛 인덱스' 배열
function fpReorder(order) {
  const n = S.wps.length;
  if (!Array.isArray(order) || order.length !== n) return false;
  const seen = new Set(order);
  if (seen.size !== n || order.some(i => !(i >= 0 && i < n))) return false;
  if (order.every((v, i) => v === i)) { fpRender(); return false; }
  const keepA = S.wps[S.awp], keepF = S.wps[S.fwp];
  S.wps = order.map(i => S.wps[i]);
  S.awp    = keepA ? S.wps.indexOf(keepA) : -1;
  S.fwp    = keepF ? S.wps.indexOf(keepF) : -1;
  // 이전 WP 가 활성 WP 뒤로 가면 그 구간(leg)은 더 이상 말이 되지 않는다.
  // 이럴 때는 활성 WP 를 지나는 코스선(Direct-To)으로 돌린다.
  if (S.fwp >= 0 && S.awp >= 0 && S.fwp >= S.awp) S.fwp = S.awp - 1;
  try { updateNav(); } catch(e) { _swallow(e); }
  try { updateWpMarkers(); } catch(e) { _swallow(e); }
  try { updateHoldLine(); } catch(e) { _swallow(e); }
  fpRender();
  return true;
}

// 손잡이 끌기 — 포인터 이벤트 하나로 마우스·터치를 함께 받는다.
// (HTML5 드래그앤드롭은 터치에서 동작하지 않아 태블릿에서 쓸 수 없다)
let _fpDrag = null;
function _fpDragRows(box) { return Array.from(box.querySelectorAll('.fp-wp-row')); }
document.addEventListener('pointerdown', ev => {
  const grip = ev.target && ev.target.closest && ev.target.closest('.fp-wp-grip');
  if (!grip) return;
  const row = grip.closest('.fp-wp-row');
  if (!row || !row.parentElement) return;
  ev.preventDefault();
  _fpDrag = { row, box: row.parentElement, pid: ev.pointerId };
  row.classList.add('fp-dragging');
  try { grip.setPointerCapture(ev.pointerId); } catch(e) { _swallow(e); }
});
document.addEventListener('pointermove', ev => {
  const D = _fpDrag;
  if (!D || ev.pointerId !== D.pid) return;
  // 끌고 있는 행을 뺀 나머지의 중간선을 세어 '몇 번째 자리인가' 를 바로 구한다.
  // 이웃과 한 칸씩 맞바꾸면 한 번에 크게 끌었을 때 한 칸밖에 못 따라온다.
  const rows = _fpDragRows(D.box).filter(r => r !== D.row);
  let k = 0;
  while (k < rows.length) {
    const b = rows[k].getBoundingClientRect();
    if (ev.clientY < b.top + b.height / 2) break;
    k++;
  }
  // 맨 끝자리는 마지막 행 '다음' — 목록 끝의 Destination 머리글 앞이다
  const anchor = rows[k] || (rows.length ? rows[rows.length - 1].nextSibling : null);
  if (anchor !== D.row) D.box.insertBefore(D.row, anchor);
});
let _fpDragJustEnded = false;
function _fpDragEnd(ev) {
  const D = _fpDrag;
  if (!D || (ev && ev.pointerId !== D.pid)) return;
  _fpDrag = null;
  D.row.classList.remove('fp-dragging');
  // 손잡이에서 손을 떼면 그 자리에서 click 이 한 번 더 난다. 그대로 두면
  // 순서만 바꿨는데 웨이포인트 상세 카드가 열린다 — 그 한 번만 삼킨다.
  _fpDragJustEnded = true;
  setTimeout(() => { _fpDragJustEnded = false; }, 400);
  fpReorder(_fpDragRows(D.box).map(r => +r.dataset.i));
}
document.addEventListener('click', ev => {
  if (!_fpDragJustEnded) return;
  if (!(ev.target && ev.target.closest && ev.target.closest('.fp-wp-row'))) return;
  _fpDragJustEnded = false;
  ev.stopPropagation(); ev.preventDefault();
}, true);
document.addEventListener('pointerup', _fpDragEnd);
document.addEventListener('pointercancel', _fpDragEnd);

// ── 구간 시간 · 도착 예정 ─────────────────────────────────────────
// 날고 있으면 지금 지상속도로, 아니면 '계획 속도'(기본 90kt, 바꿀 수 있음)로 셈한다.
function fpPlanKt() { let v = 90; try { v = +appStore.str('fplPlanKt') || 90; } catch (e) { _swallow(e); } return Math.max(20, Math.min(400, v)); }
async function fpSetPlanKt() {
  const v = await uiPrompt('계획 속도(kt) — 날지 않을 때 구간 시간을 이 속도로 셈합니다', String(fpPlanKt()), { numeric: true });
  if (v === null) return;
  const n = parseFloat(v);
  if (!(n >= 20 && n <= 400)) { uiAlert('20 ~ 400 kt 사이로 넣어 주세요.'); return; }
  appStore.setStr('fplPlanKt', String(Math.round(n)));
  fpRender();
}
// ── 계획 바람 · 연료 ─────────────────────────────────────────────
// 바람(부는 방향 °T, kt)을 넣으면 구간마다 기수(바람 보정)와 지상속도를 셈해 구간 시간에 쓴다.
// 연료는 '지금 실린 양(FOB) · 시간당 소모 · 예비(분)' 셋 — 단위는 고르는 대로(L·kg·lb·gal).
function fpPlanWind() {
  try { const w = appStore.get('fplWind', null); if (w && +w.kt > 0) return { dir: normA(+w.dir), kt: +w.kt }; }
  catch (e) { _swallow(e); }
  return null;
}
// 연료 — 넣은 양(fob0)에서 '비행 중 쓴 양(used)' 을 뺀 것이 지금 실린 양(fob)이다.
// 쓴 양은 fplFuel.used 로 남겨 다시 켜도 이어진다. 연료를 다시 넣으면 0 부터.
//
// 무엇을 세는가 — 속도가 아니라 '비행 중인 시간' 이다(13-ops 의 이·착륙 감지, ftCurrent).
//   · 이륙(ftCurrent().off)부터, 확인된 착륙(ftCurrent 가 지워질 때)까지 소모율 × 시간.
//     종전에는 지상속도 30kt 를 넘는 동안만 세어, 15분 호버링은 한 방울도 쓰지 않았다.
//   · 틈(화면이 꺼졌던 시간 등)도 비행이 이어지고 있으면 통째로 센다 — 종전에는 10분 넘는 틈을 버렸다.
//   · 연료를 비행 중에 넣었으면 넣은 때(f.at)부터 센다.
//   · 시뮬레이터(S.running)는 실제 연료를 쓰지 않는다 — 실제 GPS 비행만 센다.
// 여러 창(탭)이 함께 떠 있어도 한 번만 센다: '여기까지 셌다' 시각(f.cnt — 그 비행 f.cntF)을
// 함께 저장하고, 매번 그 뒤의 몫(now − cnt)만 더한다. 두 창이 같은 몫을 동시에 읽어도
// 둘 다 같은 기준에서 절대값을 쓰므로 두 번 더해지지 않는다(되도록 navigator.locks 로 한 줄로 세운다).
function _fuelRaw() {
  try { const f = appStore.get('fplFuel', null); if (f && +f.fob > 0 && +f.burn > 0) return f; }
  catch (e) { _swallow(e); }
  return null;
}
function fpFuel() {
  const f = _fuelRaw();
  if (!f) return null;
  const fob0 = +f.fob, used = Math.max(0, +f.used || 0);
  return { fob: Math.max(0, fob0 - used), fob0, used, burn: +f.burn, reserveMin: +f.reserveMin || 30,
           unit: typeof fuelUnitNorm === 'function' ? fuelUnitNorm(f.unit) : (f.unit || 'L'), at: +f.at || 0 };
}
// 지금 비행 중인 실제 비행 — { off } | null. 시뮬레이터 · GPS 꺼짐이면 null
function _fuelFlight() {
  try {
    if (S.running) return null;
    if (typeof gpsMode === 'undefined' || !gpsMode) return null;
    const c = typeof ftCurrent === 'function' ? ftCurrent() : null;
    return c && +c.off > 0 ? c : null;
  } catch (e) { return null; }
}
function fuelBurnTick(now) {
  now = +now || Date.now();
  const flt = _fuelFlight();
  if (!flt) return 0;                       // 땅 · 시뮬레이터 · GPS 꺼짐 — 세지 않는다(셌던 자리는 둔다)
  const f = _fuelRaw();
  if (!f) return 0;
  const off = +flt.off;
  // 이 비행을 이미 세던 중이면 거기서부터, 아니면 이륙(또는 비행 중에 넣은 때)부터
  const from = f.cntF === off && +f.cnt > 0 ? +f.cnt : Math.max(off, +f.at || 0);
  if (!(now > from)) return 0;
  const add = +f.burn * (now - from) / 3600000;
  f.used = Math.max(0, +f.used || 0) + add;
  f.cnt = now; f.cntF = off;
  appStore.set('fplFuel', f);
  return add;
}
// 창 여러 개가 같은 저장 칸을 고친다 — 되면 잠금으로 한 줄로 세운다(없어도 시각 기준이라 두 번 세지 않는다)
function _fuelBurnJob(now) {
  try {
    if (navigator.locks && navigator.locks.request) {
      navigator.locks.request('skycompass-fuel', () => { fuelBurnTick(); }).catch(_swallow);
      return;
    }
  } catch (e) { _swallow(e); }
  fuelBurnTick(now);
}
appEvery('fuelBurn', 5000, _fuelBurnJob, { flying: true });
// 단위 읽기 — kg 은 lb 로, 미국 갤런은 L 로 바꿔 넣는다(저장 단위는 lb · L 둘뿐)
function _fuelUnitIn(u) {
  const s = String(u || '').trim();
  if (/^(kg|kgs|킬로|킬로그램)$/i.test(s)) return { unit: 'lb', k: 2.20462, from: 'kg' };
  if (/^(gal|gals|usg|us ?gal|갤런)$/i.test(s)) return { unit: 'L', k: 3.78541, from: 'gal' };
  return { unit: typeof fuelUnitNorm === 'function' ? fuelUnitNorm(s) : (s || 'L').slice(0, 4), k: 1, from: null };
}
// 연료 양 보이기 — 저장은 반올림하지 않고 보일 때만 다듬는다
const _fuelR = v => Math.round(+v || 0);
// 바람 삼각형 — 진북 코스 crsT, 진대기속도 tas, 바람 {dir(부는 쪽), kt}
// → { hdg(°T), gs, wca } · 바람이 너무 세서 코스를 지킬 수 없으면 null
function windTriangle(crsT, tas, w) {
  if (!w || !(w.kt > 0)) return { hdg: normA(crsT), gs: tas, wca: 0 };
  const ang = (w.dir - crsT) * D2R;
  const xw = w.kt * Math.sin(ang), hw = w.kt * Math.cos(ang);
  if (Math.abs(xw) >= tas) return null;
  const wca = Math.asin(xw / tas) / D2R;
  const gs = tas * Math.cos(wca * D2R) - hw;
  if (!(gs > 1)) return null;
  return { hdg: normA(crsT + wca), gs, wca };
}
async function fpSetWind() {
  const cur = fpPlanWind();
  const v = await uiPrompt('계획 바람 — 부는 방향(°M)/속도(kt)\n예: 270/15 · 지우려면 0', cur ? `${Math.round(toMag(cur.dir))}/${Math.round(cur.kt)}` : '', { numeric: false });
  if (v === null) return;
  const m = String(v).trim().match(/^(\d{1,3})\s*[\/ ,]\s*(\d{1,3})$/);
  if (!m) {
    // 비우거나 0 일 때만 지운다 — 잘못 친 것은 알리고 있던 값을 그대로 둔다
    if (/^0?$/.test(String(v).trim())) { appStore.del('fplWind'); fpRender(); return; }
    uiToast('읽지 못했습니다 — 예: 270/15 (있던 값은 그대로 둡니다)', 'warn'); return;
  }
  appStore.set('fplWind', { dir: toTrue(+m[1] % 360), kt: +m[2] });
  fpRender();
}
async function fpSetFuel() {
  const cur = fpFuel();
  // 내 기체(18-design)에 소모 · 예비 · 단위를 넣어 두었으면 실린 양만 넣으면 된다
  let ac = null; try { ac = typeof dsAircraft === 'function' ? dsAircraft() : null; } catch (e) { _swallow(e); }
  const def = cur ? `${_fuelR(cur.fob)}/${_fuelR(cur.burn)}/${cur.reserveMin}/${cur.unit}` : ac && ac.burn ? `/${_fuelR(ac.burn)}/${ac.reserve}/${ac.unit}` : '';
  const v = await uiPrompt('연료 — 지금 실린 양 / 시간당 소모 / 예비(분) / 단위(lb 또는 L)\n예: 400/180/30/L  · 지우려면 0' +
    (cur && cur.used >= 0.5 ? `\n(넣은 ${_fuelR(cur.fob0)}${cur.unit} 에서 비행 중 ${_fuelR(cur.used)}${cur.unit} 를 썼습니다 — 다시 넣으면 새로 셉니다)` : '') +
    (!cur && ac && ac.burn ? `\n(내 기체 값이 들어 있습니다 — 맨 앞에 지금 실린 양만 넣으세요)` : ''), def, { numeric: false });
  if (v === null) return;
  const p = String(v).split(/[\/ ,]+/).map(x => x.trim()).filter(Boolean);
  let fob = parseFloat(p[0]), burn = parseFloat(p[1]);
  if (!(fob > 0) || !(burn > 0)) {
    if (/^0?$/.test(String(v).trim())) { appStore.del('fplFuel'); fpRender(); return; }   // 비우거나 0 — 지운다
    uiToast('읽지 못했습니다 — 예: 400/180/30/L (있던 값은 그대로 둡니다)', 'warn'); return;
  }
  const U = _fuelUnitIn(p[3] || (ac && ac.unit));
  if (U.k !== 1) {
    fob *= U.k; burn *= U.k;
    try { uiToast(`⛽ ${U.from === 'kg' ? 'kg 을 파운드(lb)' : '갤런(US gal)을 리터(L)'}로 바꿔 넣었습니다 — ${_fuelR(fob)}${U.unit} · ${_fuelR(burn)}${U.unit}/h`, 'info'); } catch (e) { _swallow(e); }
  }
  // 새로 넣으면 쓴 양(used)은 0 부터 — 지금 실린 양이 곧 넣은 양이다
  const f = { fob, burn, reserveMin: parseFloat(p[2]) > 0 ? parseFloat(p[2]) : 30, unit: U.unit, at: Date.now(), used: 0 };
  appStore.set('fplFuel', f);
  fpRender();
}

// [{ legNm, legCrs(°M|null), legHdg(°M|null), legGs, legMin, toNm, toMin, etaMs|null, fuelAt|null, passed }]
function fpLegTimes() {
  const live = flyLive();
  let gs = 0; try { gs = live ? groundSpdKt() : 0; } catch (e) { _swallow(e); }
  const useLive = gs > 30;
  const tas = fpPlanKt(), wind = fpPlanWind(), fuel = fpFuel();
  const now = Date.now(), a = S.awp >= 0 ? S.awp : 0;
  const legSpeed = crsT => { if (useLive) return { gs, hdg: null }; const t = windTriangle(crsT, tas, wind); return t ? { gs: t.gs, hdg: wind ? t.hdg : null } : { gs: tas, hdg: null, bad: true }; };
  let cumNm = 0, cumMin = 0;
  const rows = S.wps.map((w, i) => {
    const p = S.wps[i - 1];
    const legNm = p ? distance(p.lat, p.lon, w.lat, w.lon) : 0;
    const crsT = p ? bearing(p.lat, p.lon, w.lat, w.lon) : null;
    const sp = crsT == null ? { gs: useLive ? gs : tas, hdg: null } : legSpeed(crsT);
    const legMin = legNm / sp.gs * 60;
    let toNm = null, toMin = null;
    if (i === a) {
      const d = distance(S.lat, S.lon, w.lat, w.lon);
      const s0 = legSpeed(bearing(S.lat, S.lon, w.lat, w.lon));
      cumNm = d; cumMin = d / s0.gs * 60; toNm = cumNm; toMin = cumMin;
    } else if (i > a) { cumNm += legNm; cumMin += legMin; toNm = cumNm; toMin = cumMin; }
    return { legNm, legCrs: crsT == null ? null : toMag(crsT), legHdg: sp.hdg == null ? null : toMag(sp.hdg), legGs: sp.gs, noWca: !!sp.bad,
             legMin, toNm, toMin, etaMs: toMin == null ? null : now + toMin * 60000,
             fuelAt: (fuel && toMin != null) ? fuel.fob - fuel.burn * toMin / 60 : null, passed: i < a };
  });
  const total = rows.reduce((s, r) => s + r.legNm, 0);
  const totalMin = rows.reduce((s, r) => s + r.legMin, 0);
  const last = rows[rows.length - 1];
  const reserve = fuel ? fuel.burn * fuel.reserveMin / 60 : null;
  return { rows, kt: useLive ? gs : tas, live: useLive, wind, fuel, totalNm: total, totalMin,
           toEndNm: last ? last.toNm : 0, etaEnd: last ? last.etaMs : null,
           fuelEnd: last ? last.fuelAt : null, reserve, fuelLow: !!(fuel && last && last.fuelAt != null && last.fuelAt < reserve) };
}
// 단계 배지(SID·STAR …)의 클래스 이름 — 공유 링크·파일에서 온 값이라 글자를 거른다
const _phaseCls = p => String(p || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
const _fpMin = m => m >= 60 ? `${Math.floor(m / 60)}시간 ${String(Math.round(m % 60)).padStart(2, '0')}분` : `${Math.max(0, Math.round(m))}분`;

function fpRenderList(area, title, footer) {
  title.textContent = '비행계획';
  if (S.wps.length === 0) {
    // 빈 화면 — 무엇을 하면 되는지 말로 알려 주고, 할 수 있는 길을 큰 단추로
    area.innerHTML = `<div class="fp-empty-state ui-empty">
      <div class="ui-empty-ic">✈</div>
      <div class="ui-empty-t">비행계획이 비어 있습니다</div>
      <div class="ui-empty-d">출발지부터 차례로 지점을 넣으세요.<br>지도를 1초 길게 눌러 그 자리를 넣을 수도 있습니다.</div>
      <button class="fp-empty-btn primary" data-act="fpGo" data-arg='["ADD"]'>＋ 지점 넣기 (공항·VOR·픽스·좌표·주소)</button>
      <button class="fp-empty-btn" data-act="fpGo" data-arg='["LIB"]'>📂 저장한 계획 불러오기</button>
      <button class="fp-empty-btn" data-act="cduOpenMap">🗺 지도에서 고르기</button>
    </div>`;
  } else {
    let html = `<div class="fp-panel-border" style="padding:0;overflow-y:auto;">`;
    html += `<div class="fp-section-hdr"><svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3.5" fill="none" stroke="#8ac6ff" stroke-width="1.2"/></svg>출발 – ${escHtml(S.wps[0].ident)}</div>`;
    const LT = fpLegTimes();
    S.wps.forEach((wp,i)=>{
      const isA=i===S.awp;
      let cls='fp-wp-row'+(isA?' active-wp':'')+(LT.rows[i].passed?' passed-wp':'');
      const r = LT.rows[i];
      // 둘째 줄: 이 구간(앞 지점 → 여기)의 코스·거리·시간과 도착 예정
      const low = LT.fuel && r.fuelAt != null && r.fuelAt < LT.reserve;
      const sub = (i > 0 ? `<span class="fp-leg">구간 ${fmtA(r.legCrs)}°${r.legHdg != null ? ` <b class="fp-hdg">HDG ${fmtA(r.legHdg)}°</b>` : ''} ${r.legNm.toFixed(1)}NM · ${_fpMin(r.legMin)}</span>` : `<span class="fp-leg">출발</span>`) +
        (r.fuelAt != null && !r.passed ? `<span class="fp-fuel${low ? ' low' : ''}">⛽${Math.round(r.fuelAt)}</span>` : '') +
        (r.passed ? `<span class="fp-eta dim">통과</span>` : r.etaMs ? `<span class="fp-eta">ETA ${hhmm(r.etaMs)}</span>` : '');
      const d=distance(S.lat,S.lon,wp.lat,wp.lon), b=bearing(S.lat,S.lon,wp.lat,wp.lon);
      const badge=wp.phase?`<span class="fp-phase-badge badge-${_phaseCls(wp.phase)}">${escHtml(wp.phase)}</span>`:'';
      html+=`<div class="${cls}" data-act="fpWptOpen" data-arg='[${i}]' data-i="${i}">
        <span class="fp-wp-grip" title="끌어서 순서 변경" aria-label="끌어서 순서 변경">${icon('grip', 's')}</span>
        <span class="fp-wp-seq">${i+1}</span>
        <span class="fp-wp-ident">${badge}${escHtml(wp.ident)}</span>
        <span class="fp-wp-hdg">${fmtA(toMag(b))}°</span>
        <span class="fp-wp-dist">${d.toFixed(0)}NM</span>
        <button class="fp-wp-hold${wp.hold?' active':''}" data-onclick="event.stopPropagation();fpHoldOpen(${i})" title="홀딩 패턴" aria-label="홀딩 패턴(HOLD)">${icon('hold', 's')}<span class="fp-wp-hold-t">HOLD</span></button>
        <span class="fp-wp-sub">${sub}</span>
      </div>`;
    });
    if(S.wps.length>1) html+=`<div class="fp-section-hdr"><svg width="10" height="10" viewBox="0 0 10 10"><polygon points="5,1 9,9 1,9" fill="none" stroke="#8ac6ff" stroke-width="1.2"/></svg>도착 – ${escHtml(S.wps[S.wps.length-1].ident)}</div>`;
    html+=`</div>`;
    // 요약 — 총거리·총시간, 남은 거리·도착 예정, 셈한 속도(누르면 계획 속도 바꾸기)
    html += `<div class="fp-sum">` +
      `<div class="fp-sum-c"><b>${LT.totalNm.toFixed(1)}</b><span>총 NM</span></div>` +
      `<div class="fp-sum-c"><b>${_fpMin(LT.totalMin)}</b><span>총 시간</span></div>` +
      `<div class="fp-sum-c"><b>${LT.toEndNm != null ? LT.toEndNm.toFixed(1) : '-'}</b><span>남은 NM</span></div>` +
      `<div class="fp-sum-c"><b>${LT.etaEnd ? hhmm(LT.etaEnd) : '--:--'}</b><span>도착 예정</span></div>` +
      `<div class="fp-sum-c fp-sum-kt" data-act="fpSetPlanKt"><b>${Math.round(LT.kt)}kt</b><span>${LT.live ? '지상속도' : '계획 TAS ✎'}</span></div>` +
    `</div>` +
    // 둘째 줄 — 바람 · 연료(누르면 넣기)
    `<div class="fp-sum fp-sum2">` +
      `<div class="fp-sum-c fp-sum-kt" data-act="fpSetWind"><b>${LT.wind ? `${fmtA(toMag(LT.wind.dir))}°/${Math.round(LT.wind.kt)}kt` : '—'}</b><span>계획 바람 ✎</span></div>` +
      (LT.fuel
        ? `<div class="fp-sum-c fp-sum-kt${LT.fuelLow ? ' fp-low' : ''}" data-act="fpSetFuel" title="넣은 양 ${_fuelR(LT.fuel.fob0)} · 비행 중 쓴 양 ${_fuelR(LT.fuel.used)} · 지금 ${_fuelR(LT.fuel.fob)} ${LT.fuel.unit}"><b>⛽ ${Math.round(LT.fuelEnd)} ${LT.fuel.unit}</b>` +
          `<span>${LT.fuelLow ? `예비 ${Math.round(LT.reserve)} 부족!` : `도착 시 · 예비 ${Math.round(LT.reserve)}`}` +
          `${LT.fuel.used >= 0.5 ? ` · 지금 ${_fuelR(LT.fuel.fob)}` : ''}</span></div>`
        : `<div class="fp-sum-c fp-sum-kt" data-act="fpSetFuel"><b>⛽ —</b><span>연료 넣기 ✎</span></div>`) +
      `<div class="fp-sum-c fp-sum-kt" data-act="fpWxRefresh"><b id="fp-wx-mini">${typeof fpWxMini === 'function' ? fpWxMini() : '—'}</b><span>출발·도착 기상 ↻</span></div>` +
    `</div>` +
    `<div id="fp-wx" class="fp-wx">${typeof fpWxHtml === 'function' ? fpWxHtml() : ''}</div>` +
    `<div class="ui-btns" style="margin-top:5px;"><button class="ui-btn block sm" data-act="routePrefetch">🗺 경로 지도 받기</button>` +
      `<button class="ui-btn block sm" data-act="fplShareOpen">${icon('link', 'cat-' + iconCat('link'))} 공유</button>` +   // 링크 · GPX · 글 · QR(21-share)
      `<button class="ui-btn block sm" data-act="briefOpen">📝 브리핑</button></div>`;
    area.innerHTML = html;
    appEmit('plan:list', area);        // 경로 기상(13-route) 이 덧붙인다
  }
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGoCduHome"><span>🏠</span>홈</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>＋</span>지점 추가</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIB"]'><span>📂</span>보관함</div>
    <div class="fp-nav-btn" data-act="fpClearUndo"><span>✕</span>비우기</div>
    <div class="fp-nav-btn" data-act="fpBackToCdu"><span>↩</span>뒤로</div>`;
}
