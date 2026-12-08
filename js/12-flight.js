// ══════════════════════════════════════════════════════════════════
//  12-flight — 비행 중 안전·운용
//    · GPS 비행에서 웨이포인트 자동 넘김      · NRST(가까운 공항)
//    · 비상 화면(위치 불러 주기)              · 일몰·박명 알림
//    · 자동 녹화(이륙하면 켜고 내리면 끈다)
// ══════════════════════════════════════════════════════════════════

function _flGsKt() {
  try {
    if (typeof gpsMode !== 'undefined' && gpsMode) return gpsFresh(GPS_LIVE_MS) ? S.spd : 0;
    return S.running ? groundSpdKt() : 0;
  } catch (e) { return 0; }
}

// ──────────────────────────────────────────────────────────────────
//  웨이포인트 자동 넘김 — GPS 비행
// ──────────────────────────────────────────────────────────────────
// 시뮬레이션은 AP 가 지점을 지나면 다음으로 넘겼지만(07-sim.js), 실제 GPS 비행에는
// 그 일이 없어 지점을 지나도 활성 지점이 그대로 남았다(CDI·BRG2·ETA 가 지난 지점을
// 가리켰다). 지점에 다가가거나(0.3NM, 빠를수록 조금 일찍) 지점을 '지나친' 순간
// 다음 지점으로 넘긴다. SUSP(홀딩 포함)·OBS 중에는 넘기지 않는다.
const SEQ_MIN_NM = 0.3, SEQ_LEAD_S = 10, SEQ_ABEAM_NM = 2.0;
let _seqLast = { key: '', at: 0 };
// Direct To 를 건 자리 — D→ 중에는 '지나침' 을 이 자리 → 지점 방향으로 잰다.
// 계획 구간(앞 지점 → 지점)으로 재면, 이미 지나친 지점으로 D→ 를 걸었을 때 1초 만에
// '지나쳤다' 로 보고 다음 지점으로 넘겨 버렸다. 지금 방위(S.brg)는 늘 지점을 향하므로 쓸 수 없다.
let _dtoOrigin = null;   // { key, lat, lon }
const _dtoKey = () => { const w = S.wps[S.awp]; return w ? `${S.awp}:${w.lat},${w.lon}` : ''; };
function dtoMarkOrigin() { _dtoOrigin = S.awp >= 0 && S.wps[S.awp] ? { key: _dtoKey(), lat: S.lat, lon: S.lon } : null; }
// D→ 상태를 지켜보다 새로 걸리면 그 자리를 적는다(D→ 를 거는 곳이 여럿이라 여기서도 잡는다)
function _dtoTrack() {
  if (!(S.dtoLive && S.fwp < 0 && S.awp >= 0 && S.wps[S.awp])) { _dtoOrigin = null; return null; }
  if (!_dtoOrigin || _dtoOrigin.key !== _dtoKey()) dtoMarkOrigin();
  return _dtoOrigin;
}
function gpsSeqCheck() {
  const dto = _dtoTrack();
  if (typeof gpsMode === 'undefined' || !gpsMode) return false;
  if (gpsAgeMs() > GPS_LIVE_MS) return false;
  if (S.awp < 0 || S.awp + 1 >= S.wps.length) return false;
  if (typeof obsOn !== 'undefined' && obsOn) return false;
  try { if (navSuspended()) return false; } catch (e) { _swallow(e); }
  const w = S.wps[S.awp];
  const d = distance(S.lat, S.lon, w.lat, w.lon);
  const gs = Math.max(0, S.spd || 0);
  // 선회를 그린 항로(13-turn.js)는 꺾기 시작점에서 다음 구간으로 넘어간다 — 그 거리만큼 일찍 넘긴다
  const lead = typeof turnLeadNm === 'function' ? turnLeadNm(S.awp, gs) : 0;
  // 통과형(fly-over) 지점은 미리 넘기지 않는다 — 위를 지나거나(0.1NM) 지나친 뒤에 넘긴다
  const near = w.flyover ? 0.1 : Math.max(SEQ_MIN_NM, gs * SEQ_LEAD_S / 3600, lead);
  let pass = d <= near;
  if (!pass && d <= SEQ_ABEAM_NM) {
    // 지나쳤는가 — 지점에서 본 항공기 방위가 들어오던 방향(인바운드)의 앞쪽 반원에 있으면
    let inbound;
    if (dto) {
      // D→ — 건 자리에서 지점으로 가는 방향. 건 자리가 지점 바로 위면 가까이 왔는지만 본다
      inbound = distance(dto.lat, dto.lon, w.lat, w.lon) > 0.05 ? bearing(dto.lat, dto.lon, w.lat, w.lon) : NaN;
    } else if (S.fwp >= 0 && S.wps[S.fwp]) inbound = bearing(S.wps[S.fwp].lat, S.wps[S.fwp].lon, w.lat, w.lon);
    else if (S.awp > 0) inbound = bearing(S.wps[S.awp - 1].lat, S.wps[S.awp - 1].lon, w.lat, w.lon);
    else inbound = S.crs;
    if (Number.isFinite(inbound)) pass = Math.abs(normAS(bearing(w.lat, w.lon, S.lat, S.lon) - inbound)) < 90;
  }
  if (!pass) return false;
  const key = `${S.awp}:${w.lat},${w.lon}`;
  if (_seqLast.key === key && Date.now() - _seqLast.at < 5000) return false;
  _seqLast = { key, at: Date.now() };
  selectWP(S.awp + 1);
  try { uiToast(`➜ 다음 지점 ${S.wps[S.awp].ident}`); } catch (e) { _swallow(e); }
  return true;
}
appEvery('gpsSeq', 1000, gpsSeqCheck, { flying: true });

// ──────────────────────────────────────────────────────────────────
//  NRST — 가까운 공항
// ──────────────────────────────────────────────────────────────────
function nrstList(n) {
  const gs = _flGsKt();
  return AIRPORTS_KR.map(a => {
    const d = distance(S.lat, S.lon, a.lat, a.lon);
    const rw = RUNWAYS.find(r => r.apt === a.icao);
    let longest = 0;
    (rw && rw.rwys || []).forEach(r => { longest = Math.max(longest, distance(r.a[0], r.a[1], r.b[0], r.b[1]) * 1852 * 3.28084); });
    let twr = '';
    try {
      const i = _afldIndexOf(a.icao);
      const inf = i >= 0 ? AIRFIELD_INFO[i] : null;
      // 군 비행장 세부는 CDU INFO 처럼 잠금을 따른다
      if (inf && (inf.pub || window._afldUnlocked) && inf.twr && inf.twr !== '-') twr = String(inf.twr).split(/[,/]/)[0].trim();
    } catch (e) { _swallow(e); }
    return { icao: a.icao, name: a.name, lat: a.lat, lon: a.lon, d, brg: toMag(bearing(S.lat, S.lon, a.lat, a.lon)),
             eteMin: gs > 30 ? d / gs * 60 : null, elev: rw ? rw.elev : null,
             rwys: rw && rw.rwys ? rw.rwys.map(r => r.id).join(' ') : '', longestFt: Math.round(longest), twr };
  }).sort((x, y) => x.d - y.d).slice(0, n || 10);
}
function nrstDirect(icao) {
  const a = AIRPORTS_KR.find(x => x.icao === icao); if (!a) return;
  mapDirectToPoint(a.icao, a.lat, a.lon);
  try { setSolo('map'); } catch (e) { _swallow(e); }
}
function renderNrstScreen(container, footer, title) {
  title.innerText = 'NRST · 가까운 공항';
  const list = nrstList(10);
  container.innerHTML =
    `<div class="ui-btns"><div ${act('switchMode', 'EMERG')} class="ui-btn danger block">🆘 비상 화면</div>` +
    `<div ${act('switchMode', 'NRST')} class="ui-btn block">↻ 새로</div></div>` +
    `<div class="nrst-list">` + list.map((a, k) =>
      `<div class="nrst-row${k === 0 ? ' first' : ''}">` +
        `<div class="nrst-main"><div class="nrst-id">${a.icao} <span>${escHtml(a.name)}</span></div>` +
        `<div class="nrst-sub">${a.rwys ? 'RWY ' + escHtml(a.rwys) : '활주로 자료 없음'}${a.longestFt ? ` · 최장 ${a.longestFt.toLocaleString()}ft` : ''}` +
        `${a.elev != null ? ` · 표고 ${a.elev}ft` : ''}${a.twr ? ` · TWR ${escHtml(a.twr)}` : ''}</div></div>` +
        `<div class="nrst-nav"><b>${brg3(a.brg)}°</b><span>${a.d < 10 ? a.d.toFixed(1) : Math.round(a.d)}NM${a.eteMin != null ? ' · ' + Math.round(a.eteMin) + '분' : ''}</span></div>` +
        `<div class="nrst-acts"><div ${act('nrstDirect', a.icao)} class="ui-btn primary sm">D→</div></div>` +
      `</div>`).join('') + `</div>`;
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.NRST = renderNrstScreen;
function nrstOpen() { try { setSolo('cdu'); } catch (e) { _swallow(e); } switchMode('NRST'); }

// ──────────────────────────────────────────────────────────────────
//  비상 화면 — 무전으로 위치를 불러 주기 좋게
// ──────────────────────────────────────────────────────────────────
function nearestVor() {
  const n = nearest(ENR_VORS, S.lat, S.lon);
  if (!n) return null;
  const v = n.x;
  return { id: v.id, name: v.name, freq: v.freq, radial: toMag(bearing(v.lat, v.lon, S.lat, S.lon)), d: n.d };
}
// ── 기준 공항 — 가장 가까운 공항 말고도, 고른 공항(ICAO) 기준으로 위치를 불러 준다 ──
// 관제가 아는 공항(출발 · 도착 · 관할 비행장)을 기준으로 "RKSS 기준 045° 12NM" 처럼 말하는 편이
// 알아듣기 쉬울 때가 많다. 고른 공항은 기기에 남는다(emergRefApt).
let emergRefIcao = '';
try { emergRefIcao = localStorage.getItem('emergRefApt') || ''; } catch (e) { _swallow(e); }
const EM_DIR8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
function _emAptFind(q) {
  const k = String(q || '').trim().toUpperCase();
  if (!k) return null;
  return AIRPORTS_KR.find(a => a.icao === k) ||
         (k.length >= 2 ? AIRPORTS_KR.find(a => String(a.name || '').toUpperCase().includes(k)) : null) || null;
}
// 공항에서 본 항공기 — 방위(°M) · 거리 · 8방위 / 항공기에서 공항까지 방위
function emergRefInfo(icao) {
  const a = _emAptFind(icao != null ? icao : emergRefIcao);
  if (!a) return null;
  const d = distance(a.lat, a.lon, S.lat, S.lon);
  const tb = bearing(a.lat, a.lon, S.lat, S.lon);
  return { icao: a.icao, name: a.name, d, radial: toMag(tb), dir: EM_DIR8[Math.round(normA(tb) / 45) % 8],
           toBrg: toMag(bearing(S.lat, S.lon, a.lat, a.lon)) };
}
function emergRefPick(icao) {
  const a = _emAptFind(icao);
  if (!a) { uiAlert(`'${String(icao || '').trim()}' 공항을 찾지 못했습니다.\nICAO 4글자(예: RKSS)로 넣어 주세요.`); return false; }
  emergRefIcao = a.icao;
  appStore.setStr('emergRefApt', a.icao);
  appEmit('emerg:ref', a.icao);   // 최근 공항(18-design)
  if (window.currentMode === 'EMERG') switchMode('EMERG');
  return true;
}
async function emergRefSet() {
  const v = await uiPrompt('기준 공항 — ICAO 를 넣으면 그 공항 기준으로 위치를 알려 줍니다 (예: RKSS)', emergRefIcao || '');
  if (v == null) return;
  if (!String(v).trim()) { emergRefClear(); return; }
  emergRefPick(v);
}
function emergRefClear() {
  emergRefIcao = '';
  appStore.del('emergRefApt');
  if (window.currentMode === 'EMERG') switchMode('EMERG');
}
// 고르기 쉽게 — 비행계획에 든 공항(출발 · 도착 …)을 단추로
function _emPlanApts() {
  const out = [];
  (S.wps || []).forEach(w => { const a = _emAptFind(w && w.ident); if (a && String(w.ident).toUpperCase() === a.icao && !out.includes(a.icao)) out.push(a.icao); });
  return out.slice(0, 4);
}
function emergencyInfo() {
  const vor = nearestVor();
  const apt = nrstList(1)[0] || null;
  const ref = emergRefInfo();
  let trk = null;
  try { trk = toMag(S.hdg); } catch (e) { _swallow(e); }
  return {
    lat: S.lat, lon: S.lon, pos: coordFmt(S.lat, S.lon),   // 고른 좌표 체계(설정)
    altFt: Math.round(S.alt || 0), gs: Math.round(_flGsKt()), trk,
    vor, apt, ref, at: Date.now(),
  };
}
function emergencyText(e) {
  const L = [`[위치] ${coordFmtCopy(e.lat, e.lon)}`];
  if (e.vor) L.push(`${e.vor.id} VOR 기준 ${brg3(e.vor.radial)}° ${e.vor.d.toFixed(1)}NM (R-${brg3(e.vor.radial)})`);
  L.push(`고도 ${e.altFt.toLocaleString()}ft · GS ${e.gs}kt${e.trk != null ? ' · 기수 ' + brg3(e.trk) + '°' : ''}`);
  if (e.ref) L.push(`${e.ref.icao}(${e.ref.name}) 기준 ${brg3(e.ref.radial)}° ${e.ref.d.toFixed(1)}NM — ${e.ref.dir}쪽`);
  if (e.apt) L.push(`가장 가까운 공항 ${e.apt.icao}(${e.apt.name}) ${brg3(e.apt.brg)}° ${e.apt.d.toFixed(1)}NM`);
  const d = new Date(e.at);
  L.push(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 현지`);
  return L.join('\n');
}
function renderEmergScreen(container, footer, title) {
  title.innerText = '비상';
  const e = emergencyInfo();
  container.innerHTML =
    `<div class="em-box">` +
      `<div class="em-h">현재 위치</div>` +
      `<div class="em-pos" id="em-pos">${e.pos}</div>` +
      `<div class="em-sub">${coordFmtSub(e.lat, e.lon)}</div>` +
      (e.vor ? `<div class="em-vor" id="em-vor">${e.vor.id} <b>R-${brg3(e.vor.radial)}</b> · <b>${e.vor.d.toFixed(1)}NM</b><span>${escHtml(e.vor.name)} ${e.vor.freq || ''}</span></div>` : '') +
      `<div class="em-row"><div><b>${e.altFt.toLocaleString()}</b><span>고도 ft</span></div><div><b>${e.gs}</b><span>GS kt</span></div>` +
        `<div><b>${e.trk != null ? brg3(e.trk) + '°' : '---'}</b><span>기수 °M</span></div></div>` +
    `</div>` +
    _emRefHtml(e) +
    (e.apt ? `<div class="em-apt"><div><b>${e.apt.icao}</b> ${escHtml(e.apt.name)}<span>${brg3(e.apt.brg)}° · ${e.apt.d.toFixed(1)}NM${e.apt.twr ? ' · TWR ' + escHtml(e.apt.twr) : ''}</span></div>` +
      `<div ${act('nrstDirect', e.apt.icao)} class="ui-btn primary">D→ 가장 가까운 공항</div></div>` : '') +
    `<div class="ui-btns mt6"><div ${act('emergencyCopy', '$el')} class="ui-btn block">📋 위치 복사</div>` +
      `<div ${act('switchMode', 'NRST')} class="ui-btn block">NRST 목록</div></div>` +
    `<div class="em-card"><b>비상 주파수 121.5 MHz · 트랜스폰더 7700</b>` +
      `<div class="em-sq">스쿼크 <b>7700</b> 비상 · <b>7600</b> 무선 두절 · <b>7500</b> 불법 간섭</div>` +
      `<div class="em-mayday">MAYDAY ×3 · (상대 기관) · (콜사인) · <u>위치</u> · 고도 · 상황 · 의도 · 탑승 인원</div></div>`;
  footer.innerHTML = cduFooter("switchMode('NRST')");
}
function _emRefHtml(e) {
  const chips = _emPlanApts().filter(c => !e.ref || c !== e.ref.icao)
    .map(c => `<span class="em-ref-chip" ${act('emergRefPick', c)}>${c}</span>`).join('');
  if (!e.ref) {
    return `<div class="em-ref none"><div ${act('emergRefSet')} class="ui-btn block">＋ 기준 공항 고르기 (ICAO)</div>` +
      (chips ? `<div class="em-ref-chips">비행계획 ${chips}</div>` : '') + `</div>`;
  }
  const r = e.ref;
  return `<div class="em-ref" id="em-ref">` +
    `<div class="em-ref-h">기준 공항 <b>${r.icao}</b> ${escHtml(r.name)}` +
      `<span class="em-ref-x" ${act('emergRefClear')} title="기준 공항 지우기" aria-label="기준 공항 지우기">✕</span></div>` +
    `<div class="em-ref-v">${r.icao} 기준 <b>${brg3(r.radial)}°</b> · <b>${r.d < 10 ? r.d.toFixed(1) : r.d.toFixed(0)}NM</b> <em>${r.dir}쪽</em></div>` +
    `<div class="em-ref-s">공항까지 ${brg3(r.toBrg)}° · 공항에서 본 방위(°M)</div>` +
    `<div class="em-ref-chips"><span class="em-ref-chip" ${act('emergRefSet')}>다른 공항</span>${chips}` +
      `<span class="em-ref-chip" ${act('nrstDirect', r.icao)}>D→ ${r.icao}</span></div>` +
  `</div>`;
}
CDU_SCREENS.EMERG = renderEmergScreen;
async function emergencyCopy(el) {
  const txt = emergencyText(emergencyInfo());
  let ok = false;
  try { ok = await copyText(txt); } catch (e) { _swallow(e); }
  uiToast(ok ? '위치를 복사했습니다' : '복사하지 못했습니다', ok ? '' : 'warn');
  if (el) { const o = el.textContent; el.textContent = ok ? '✓ 복사됨' : '복사 실패'; setTimeout(() => { el.textContent = o; }, 1200); }
}
// 열려 있는 동안 2초마다 새 값으로.
// 종전에는 화면을 통째로 다시 그려, 누르는 사이에 단추가 바뀌어 탭이 사라졌다(20번에 2번).
// 이제 새 화면을 보이지 않는 곳에 그려 보고, 목록의 모양(줄 · 순서 · 단추)이 같으면 바뀐 글자
// (방위 · 거리 · 시간)만 그 자리에서 고친다. 모양이 바뀌었을 때만 다시 그리고, 손가락이
// 화면에 닿아 있는 동안은 다시 그리지 않는다(다음 차례로 미룬다).
let _cduPtrDown = 0;
document.addEventListener('pointerdown', ev => {
  const m = document.getElementById('mainContentArea');
  if (m && ev.target && m.contains(ev.target)) _cduPtrDown = Date.now();
}, true);
['pointerup', 'pointercancel'].forEach(k => document.addEventListener(k, () => { _cduPtrDown = 0; }, true));
// 모양 — 태그 · 속성 · 글자 자리(글자 내용은 빼고)
function _domShape(n) {
  if (n.nodeType === 3) return '#';
  if (n.nodeType !== 1) return '';
  let s = '<' + n.tagName;
  for (const a of n.attributes) s += ' ' + a.name + '=' + a.value;
  s += '>';
  for (const c of n.childNodes) s += _domShape(c);
  return s + '</>';
}
// live 의 글자를 fresh 의 글자로(모양이 같을 때만 부른다)
function _domPatchText(live, fresh) {
  const a = document.createTreeWalker(live, NodeFilter.SHOW_TEXT), b = document.createTreeWalker(fresh, NodeFilter.SHOW_TEXT);
  let x, y, n = 0;
  while ((x = a.nextNode()) && (y = b.nextNode())) if (x.nodeValue !== y.nodeValue) { x.nodeValue = y.nodeValue; n++; }
  return n;
}
// 모양이 같으면 글자만 고친다 — 고쳤으면 true(CDU · PLAN 지점 카드가 함께 쓴다)
function cduLivePatch(box, fresh) {
  const kids = el => { let x = ''; for (const c of el.childNodes) x += _domShape(c); return x; };
  if (kids(box) !== kids(fresh)) return false;
  _domPatchText(box, fresh);
  return true;
}
// 화면 하나를 새 값으로 — 'text'(글자만 고침) · 'rebuild'(다시 그림) · 'wait'(손가락이 닿아 있어 미룸)
function cduLiveRefresh(m) {
  const box = document.getElementById('mainContentArea');
  if (!box || typeof CDU_SCREENS[m] !== 'function') return '';
  const tmp = document.createElement('div'), foot = document.createElement('div'), ttl = document.createElement('div');
  CDU_SCREENS[m](tmp, foot, ttl);
  appEmit('cdu:screen', m, tmp, foot, ttl);
  if (cduLivePatch(box, tmp)) return 'text';
  if (_cduPtrDown && Date.now() - _cduPtrDown < 10000) return 'wait';
  const sc = box.scrollTop;
  switchMode(m);
  box.scrollTop = sc;
  return 'rebuild';
}
// ── 열린 화면을 새 값으로 — 한 일에서 ───────────────────────────────
// 종전에는 네 갈래였다: PLAN 지점 카드는 0.5초마다 통째로 다시 그리고 저장까지, NRST · EMERG 는 2초마다
// 글자만, 무선 화면은 2초마다 자동 튜닝 단추만 보고 통째로, UTIL VNAV 는 1초마다 리드아웃만.
// 이제 1초 일 하나가 열린 화면을 본다 — CDU 는 CDU_LIVE_MS 에 적힌 화면만 그 간격으로 cduLiveRefresh
// (모양이 같으면 글자만 · 다르면 다시 그림), PLAN 지점 카드도 같은 길(fpLiveRefresh).
// 화면 한 조각만 고치는 것은 appOn('screen:live', fn(mode)) 로 붙는다(UTIL VNAV 리드아웃).
const CDU_LIVE_MS = { EMERG: 2000, NRST: 2000 };
const _cduLiveAt = {};
function screenLiveTick() {
  const m = window.currentMode, ms = CDU_LIVE_MS[m], now = Date.now();
  if (ms && now - (_cduLiveAt[m] || 0) >= ms - 100) { _cduLiveAt[m] = now; cduLiveRefresh(m); }
  try { fpLiveRefresh(); } catch (e) { _swallow(e); }
  appEmit('screen:live', m);
}
appEvery('screenLive', 1000, screenLiveTick, { visual: true });

// ──────────────────────────────────────────────────────────────────
//  일몰 · 박명
// ──────────────────────────────────────────────────────────────────
// 상태 칩에 남은 시간을 띄우고, 시민박명이 끝나기 30분 전·10분 전에 말로 알린다.
function sunState(now) {
  const t = now || Date.now();
  let st = null;
  try { st = _sunTimes(S.lat, S.lon, new Date(t)); } catch (e) { _swallow(e); }
  if (!st || !st.set || !st.dusk) return null;
  const set = st.set.getTime(), dusk = st.dusk.getTime(), rise = st.rise ? st.rise.getTime() : null, dawn = st.dawn ? st.dawn.getTime() : null;
  if (dawn && t < dawn) return { phase: 'night', set, dusk };
  if (t < set) return { phase: 'day', toSet: set - t, toDusk: dusk - t, set, dusk };
  if (t < dusk) return { phase: 'twilight', toDusk: dusk - t, set, dusk };
  return { phase: 'night', set, dusk };
}
const _hm = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m}분`; };
function sunChipHtml() {
  const s = sunState();
  if (!s) return '';
  if (s.phase === 'day') {
    const warn = s.toDusk <= 30 * 60000;
    if (s.toSet > 3 * 3600000) return '';                   // 한낮에는 띄우지 않는다
    return `<span class="st-chip${warn ? ' warn' : ''}" title="일몰까지 · 시민박명 끝 ${new Date(s.dusk).toTimeString().slice(0, 5)}">☀ 일몰 ${_hm(s.toSet)}</span>`;
  }
  if (s.phase === 'twilight') return `<span class="st-chip warn" title="시민박명이 끝나면 야간">🌆 박명 ${_hm(s.toDusk)}</span>`;
  let moon = '';
  try { const n = nightLight(Date.now(), S.lat, S.lon); moon = ` · 달 ${Math.round(n.frac * 100)}%${n.moonAlt > 0 ? ` 높이 ${Math.round(n.moonAlt)}°` : ' 지평선 아래'} · 조도 ${MOON_LV[n.lv]}`; } catch (e) { _swallow(e); }
  return `<span class="st-chip" title="야간${moon}">🌙 야간</span>`;
}
let _sunSaid = {};
function sunAlertTick() {
  const s = sunState();
  if (!s || s.phase === 'night') return;
  const left = s.toDusk;
  const day = new Date(s.dusk).toDateString();
  [[30, '시민박명 종료 30분 전입니다'], [10, '시민박명 종료 10분 전입니다']].forEach(([min, msg]) => {
    const k = day + ':' + min;
    if (left <= min * 60000 && left > (min - 5) * 60000 && !_sunSaid[k]) {
      _sunSaid[k] = true;
      try { voiceSay(msg, 'sun-' + min, 0); } catch (e) { _swallow(e); }
      uiToast('🌆 ' + msg, 'warn', 5000);
    }
  });
}
appEvery('sunAlert', 30000, sunAlertTick);

// ──────────────────────────────────────────────────────────────────
//  자동 녹화 — 지상속도 30kt 를 30초 넘으면 켜고, 2분 멈춰 서면 끈다
// ──────────────────────────────────────────────────────────────────
// 녹화를 잊어 기록이 없는 일을 막는다. 손으로 켠 녹화는 손으로 끈다(자동으로 끄지 않는다).
const AUTOREC_ON_KT = 30, AUTOREC_ON_S = 30, AUTOREC_OFF_KT = 5, AUTOREC_OFF_S = 120;
let autoRecOn = true;
try { autoRecOn = localStorage.getItem('autoRec') !== '0'; } catch (e) { _swallow(e); }
let _arFastSince = 0, _arSlowSince = 0, _arStartedByMe = false;
function autoRecToggle() {
  autoRecOn = !autoRecOn;
  appStore.setFlag('autoRec', autoRecOn);
  uiToast(autoRecOn ? '● 자동 녹화 켬' : '자동 녹화 끔');
}
function autoRecTick(nowMs) {
  const now = nowMs || Date.now();
  if (!autoRecOn || typeof gpsMode === 'undefined' || !gpsMode) { _arFastSince = _arSlowSince = 0; return; }
  const gs = _flGsKt();
  if (!_trkRec) {
    _arStartedByMe = false;
    if (gs >= AUTOREC_ON_KT) {
      if (!_arFastSince) _arFastSince = now;
      if (now - _arFastSince >= AUTOREC_ON_S * 1000) {
        _arFastSince = 0;
        toggleTrackRec();
        _arStartedByMe = true;
        uiToast('● 이륙 — 자동으로 녹화를 시작합니다');
      }
    } else _arFastSince = 0;
    return;
  }
  if (!_arStartedByMe) return;
  if (gs < AUTOREC_OFF_KT) {
    if (!_arSlowSince) _arSlowSince = now;
    if (now - _arSlowSince >= AUTOREC_OFF_S * 1000) {
      _arSlowSince = 0; _arStartedByMe = false;
      // 끝 — 비행 기록에 저장된다. 저절로 켰다가 점이 모이지 않았으면 말없이 접는다
      if (_trkPts.length < 2) _trkStop({ quiet: true }); else toggleTrackRec();
    }
  } else _arSlowSince = 0;
}
appEvery('autoRec', 1000, () => autoRecTick(), { flying: true });

appRegister({ nrstDirect, nrstOpen, emergencyCopy, autoRecToggle, emergRefSet, emergRefPick, emergRefClear });
