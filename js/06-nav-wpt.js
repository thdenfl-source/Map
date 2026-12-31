// ─────────────────────────────────────────────────────────────
// 06-nav-wpt.js — 웨이포인트 상세 · 포인트로 저장 · VNAV 고도 입력 · 사용자 SID · 주소로 웨이포인트 찾기
// 06-nav.js(항법 · 비행계획 · 홀딩 · 순서 바꾸기 · 구간 시간 · 계획 바람 · 연료)를 이어받는다 — 91 KB 한 파일을
// 둘로 나눴다(차례 그대로). 06-nav.js 맨 위 코드는 이 파일 것을 쓰지 않는다(실행 중에만 부른다).
// ─────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════
// 웨이포인트 상세 (목록에서 항목을 누르면 열린다)
// ══════════════════════════════════════════════════════
// 종전에는 항목을 누르면 곧바로 활성 웨이포인트가 됐다. 되돌릴 방법도 없고,
// 이름·좌표를 고치거나 VNAV 를 걸 자리도 없었다. 한 번 눌러 카드를 펴고,
// 거기서 고르게 한다 — Direct To 도 그 카드 안의 버튼 하나다.
function fpWptOpen(i) {
  if (i < 0 || i >= S.wps.length) return;
  fpWptIdx = i;
  fpSavePick = false;
  fpGo('WPT');
}

function fpRenderWpt(area, title, footer) {
  const i = fpWptIdx, wp = S.wps[i];
  if (!wp) { fpGo('LIST'); return; }
  title.textContent = '지점 — ' + (wp.ident || 'WPT');

  const b = bearing(S.lat, S.lon, wp.lat, wp.lon);
  const d = distance(S.lat, S.lon, wp.lat, wp.lon);
  const isA = i === S.awp;
  // 이 지점으로 들어오는 레그 코스.
  // 활성 지점이면 '실제로 나는 코스선' 에서 읽는다 — 카드가 딴소리를 하면 안 된다.
  // Direct To 로 잡은 구간은 그 선이 현재 위치에서 시작하므로, 항공기가 움직이면
  // 이 값도 따라 움직인다(아래 fpLiveRefresh 가 카드의 글자를 고친다).
  const _L = isA ? activeCourseLine() : null;
  const legCrs = _L ? fmtA(toMag(courseCrsHere(_L)))
                    : fmtA(toMag(bearing((i > 0 ? S.wps[i - 1] : S).lat,
                                         (i > 0 ? S.wps[i - 1] : S).lon, wp.lat, wp.lon)));
  // 그 코스가 '현재 위치에서 그 지점으로' 인 경우에는 그렇다고 적어 준다
  const legLbl = (isA && S.dtoLive && !obsOn && S.fwp < 0 && !Number.isFinite(wp.inCrs))
    ? '레그 코스 · 현 위치' : '레그 코스';
  const hold = wp.hold;
  const holdTxt = hold
    ? `${String(Math.round(toMag(hold.crs))).padStart(3,'0')}° ${hold.dir === 'L' ? '좌' : '우'}`
    : '— — —';
  let vAlt = Number.isFinite(wp.vnavAlt) ? Math.round(wp.vnavAlt).toLocaleString() + ' FT' : '— — —';
  let vOfs = Number.isFinite(wp.vnavOfs) && wp.vnavOfs ? wp.vnavOfs.toFixed(1) + ' NM' : '0 NM';
  // 지정 진입 코스 — 이 지점을 '어느 방위로 향해' 들어갈지(OBS 모드처럼).
  // 비워 두면 앞 지점에서 이어지는 레그 코스를 그대로 쓴다.
  let inCrs = Number.isFinite(wp.inCrs)
    ? String(Math.round(wp.inCrs)).padStart(3, '0') + '°M' : '— — —';
  const cur = fpInputBuf + '<span class="fp-disp-cursor">|</span>';
  if (fpNumFld === 'VALT') vAlt = cur;
  if (fpNumFld === 'VOFS') vOfs = cur;
  if (fpNumFld === 'ICRS') inCrs = cur;

  // 카드 안의 버튼 — 위 라벨(작게) + 아래 값(크게)
  const CARD = (lbl, val, act, arg, on) =>
    `<div data-act="${act}"${arg !== undefined ? ` data-arg='${arg}'` : ''} style="` +
    `padding:6px 4px;border:1px solid ${on ? '#00e5ff' : '#2a3a4a'};border-radius:var(--r-xs);` +
    `background:${on ? '#00252e' : '#0a1218'};cursor:pointer;text-align:center;">` +
    `<div style="color:#6a8494;font-size:var(--fs-xs);letter-spacing:0.5px;">${lbl}</div>` +
    `<div style="color:${on ? '#00e5ff' : '#dfeaf2'};font-size:12px;font-weight:bold;margin-top:2px;">${val}</div>` +
    `</div>`;

  area.innerHTML =
    `<div class="fp-panel-border" style="padding:8px;">` +
      // ── 이름·좌표 ──
      `<div data-act="fpWptRename" style="cursor:pointer;display:flex;align-items:baseline;gap:6px;">` +
        `<span style="color:#fff;font-size:20px;font-weight:bold;letter-spacing:1px;">${escHtml(wp.ident || 'WPT')}</span>` +
        `<span style="color:#00e5ff;font-size:var(--fs-xs);">✎ 이름</span>` +
        (wp.phase ? `<span class="fp-phase-badge badge-${_phaseCls(wp.phase)}">${escHtml(wp.phase)}</span>` : '') +
      `</div>` +
      `<div data-act="fpWptCoord" style="cursor:pointer;color:#8fb8bf;font-size:var(--fs-xs);margin-top:3px;">` +
        `${coordFmt(wp.lat, wp.lon)} <span style="color:#00e5ff;">✎</span></div>` +
      `<div style="color:#6a8494;font-size:var(--fs-xs);margin-top:5px;">` +
        `현재 위치에서 <b style="color:#c8ff00;">${fmtA(toMag(b))}°</b>` +
        ` · <b style="color:#00e5ff;">${uDist(d)}</b></div>` +

      // ── 설정 ──
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:9px;">` +
        CARD('VNAV 고도', vAlt, 'fpWptNum', '["VALT"]', fpNumFld === 'VALT' || Number.isFinite(wp.vnavAlt)) +
        CARD('VNAV 오프셋', vOfs, 'fpWptNum', '["VOFS"]', fpNumFld === 'VOFS' || !!wp.vnavOfs) +
        CARD(legLbl, legCrs + '°M', 'fpWptNoop') +
        CARD('HOLD', holdTxt, 'fpHoldOpen', `[${i}]`, !!hold) +
      `</div>` +

      // ── 동작: 왼쪽 진입 코스 · 오른쪽 Direct To ──
      // 왼쪽은 OBS 처럼 '어느 방위로 향해 들어갈지' 를 정하고, 오른쪽은 종전대로
      // 지금 자리에서 곧장 그 지점으로 간다.
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:9px;">` +
        `<div data-act="fpWptNum" data-arg='["ICRS"]' style="padding:6px 4px;border-radius:var(--r-xs);cursor:pointer;` +
          `text-align:center;border:1px solid ${fpNumFld === 'ICRS' || Number.isFinite(wp.inCrs) ? '#00e5ff' : '#2a6a8a'};` +
          `background:${fpNumFld === 'ICRS' || Number.isFinite(wp.inCrs) ? '#00252e' : '#0e2233'};">` +
          `<div style="color:#6a8494;font-size:var(--fs-xs);letter-spacing:0.5px;">➟ 진입 코스</div>` +
          `<div style="color:${Number.isFinite(wp.inCrs) ? '#00e5ff' : '#7ac6f5'};font-size:13px;` +
            `font-weight:bold;margin-top:2px;">${inCrs}</div></div>` +
        `<div data-act="fpWptDirect" style="padding:6px 4px;border-radius:var(--r-xs);cursor:pointer;` +
          `text-align:center;display:flex;align-items:center;justify-content:center;` +
          `background:${isA ? '#0e2e0e' : '#0e2233'};border:1px solid ${isA ? '#44cc44' : '#2a6a8a'};">` +
          `<div style="color:${isA ? '#7fe07f' : '#7ac6f5'};font-size:12px;font-weight:bold;letter-spacing:0.5px;">` +
          (isA ? `✔ 활성 — ${escHtml(wp.ident || 'WPT')}` : `➤ Direct To ${escHtml(wp.ident || 'WPT')}`) + `</div></div>` +
      `</div>` +
      // ── 포인트에 저장 · 삭제 ──
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:5px;">` +
        `<div data-act="fpWptSavePt" class="fp-wpt-save" style="padding:6px 4px;border-radius:var(--r-xs);cursor:pointer;text-align:center;` +
          `border:1px solid ${fpSavePick ? '#ffd54f' : '#6a5a2a'};background:${fpSavePick ? '#2e2608' : '#17140a'};">` +
          `<div style="color:#a8975c;font-size:var(--fs-xs);letter-spacing:0.5px;">포인트 · 트랙에</div>` +
          `<div style="color:#ffd54f;font-size:12px;font-weight:bold;margin-top:2px;">📍 포인트 저장</div></div>` +
        `<div data-act="fpWptDel" style="padding:6px 4px;border:1px solid #663333;border-radius:var(--r-xs);` +
          `background:#1a0a0a;cursor:pointer;text-align:center;">` +
          `<div style="color:var(--c-text-3);font-size:var(--fs-xs);letter-spacing:0.5px;">비행계획에서</div>` +
          `<div style="color:#ff6666;font-size:12px;font-weight:bold;margin-top:2px;">✕ 삭제</div></div>` +
      `</div>` +
      (fpSavePick && !fpNumFld ? _fpSavePickHtml(wp) : '') +

      // ── 아래 빈 자리에 숫자판 ──
      // 값 칸은 그대로 보인 채 아래에서 친다. 숫자판만 있는 화면으로 넘어가면
      // 방금 넣은 값과 나머지 칸을 같이 볼 수가 없다.
      (fpSavePick && !fpNumFld ? '' : fpNumFld ? (
        `<div style="color:#00e5ff;font-size:var(--fs-xs);letter-spacing:0.5px;margin-top:8px;">` +
        (fpNumFld === 'VALT'
          ? 'VNAV 고도 입력 중 · 비우고 ENT 하면 해제됩니다 (-1000 ~ 45000 ft)'
          : fpNumFld === 'VOFS'
          ? 'VNAV 오프셋 입력 중 · 지점보다 몇 NM 앞에서 그 고도에 닿을지 (0 ~ 50 NM)'
          : '진입 코스(자북) 입력 중 · 비우고 ENT 하면 해제됩니다 (001 ~ 360°M)') +
        `</div>` + _padHtml('fpConfirmWptNum')
      ) : (
      `<div style="color:var(--c-text-3);font-size:var(--fs-xs);line-height:1.6;margin-top:8px;border-top:1px solid #1a2a30;padding-top:6px;">` +
        `<b>진입 코스</b>를 넣으면 이 지점을 그 방위로 향해 들어갑니다(OBS 처럼) —` +
        ` CDI·지도 코스선·NAV 오토파일럿이 모두 그 선을 씁니다. 비우면 앞 지점에서 이어지는 레그를 씁니다.<br>` +
        `<b>VNAV 고도</b>를 넣으면 이 지점이 활성일 때 그 고도를 목표로 강하선을 그립니다.` +
        ` 오프셋은 <b>지점보다 몇 NM 앞에서</b> 그 고도에 닿을지입니다.</div>`
      )) +
    `</div>`;

  footer.innerHTML =
    `<div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>비행계획</div>` +
    `<div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>＋</span>Add WPT</div>` +
    `<div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>↩</span>뒤로</div>`;
  appEmit('plan:wpt', area, i);        // 선회 방식(fly-by/over, 13-turn) 을 덧붙인다
}

// ── 비행계획 지점 → 포인트(Track & Point) 저장 ─────────────────────
// 폴더를 고르면 그 폴더에 지점 이름 · 좌표로 넣고 지도에 바로 보인다.
// 같은 폴더에 같은 이름 · 같은 자리(약 10m 안)가 이미 있으면 다시 넣지 않는다.
function _fpSavePickHtml(wp) {
  const f = typeof tpFolders === 'function' ? tpFolders() : [];
  const btn = (act, arg, label, sub) =>
    `<div data-act="${act}"${arg !== undefined ? ` data-arg='${arg}'` : ''} class="fp-save-fd" style="padding:7px 6px;border:1px solid #5a4e22;` +
    `border-radius:var(--r-xs);background:#120f06;cursor:pointer;min-width:0;">` +
    `<div style="color:#ffe9a6;font-size:12px;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${label}</div>` +
    (sub ? `<div style="color:#8a7c4c;font-size:var(--fs-xs);margin-top:1px;">${sub}</div>` : '') + `</div>`;
  return `<div style="margin-top:8px;border-top:1px solid #2a2410;padding-top:6px;">` +
    `<div style="color:#ffd54f;font-size:var(--fs-xs);letter-spacing:0.5px;margin-bottom:5px;">` +
      `📍 <b>${escHtml(wp.ident || 'WPT')}</b> 을(를) 저장할 폴더</div>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">` +
      f.map((fd, k) => btn('fpWptSaveTo', `[${k}]`, '📁 ' + escHtml(fd.name), `포인트 ${fd.pts.length}개`)).join('') +
      btn('fpWptSaveNew', undefined, '＋ 새 폴더', '만들고 저장') +
    `</div></div>`;
}
function fpWptSavePt() {
  if (fpWptIdx < 0 || !S.wps[fpWptIdx]) return;
  fpSavePick = !fpSavePick; fpNumFld = null; fpInputBuf = '';
  fpRender();
}
function fpWptSaveTo(fi) {
  const wp = S.wps[fpWptIdx];
  if (!wp || typeof tpSavePointTo !== 'function') return;
  const r = tpSavePointTo(fi, { name: wp.ident || 'WPT', lat: wp.lat, lon: wp.lon });
  if (!r) return;
  fpSavePick = false; fpRender();
  uiToast(r.dup ? `"${r.name}" 은(는) 이미 "${r.folder}" 폴더에 있습니다` : `"${r.name}" 을(를) 포인트 "${r.folder}" 폴더에 저장했습니다`, r.dup ? 'warn' : 'info');
}
async function fpWptSaveNew() {
  if (typeof tpFolderCreate !== 'function') return;
  const n = (typeof tpFolders === 'function' ? tpFolders().length : 0) + 1;
  const name = ((await uiPrompt('새 폴더 이름', '폴더' + n)) || '').trim();
  if (!name) return;
  const fi = tpFolderCreate(name);
  if (fi >= 0) fpWptSaveTo(fi);
}
function fpWptNoop() { /* 레그 코스는 읽기 전용 — 앞뒤 지점에서 저절로 정해진다 */ }

// Direct To — 지금 있는 자리에서 그 지점으로.
// 이미 활성인 지점에도 다시 걸 수 있어야 한다. 코스에서 한참 밀려난 뒤
// "여기서 다시 곧장" 이 필요한 순간이 그때이기 때문이다.
// selectWP 를 쓰지 않는 이유: 그 함수는 S.fwp 에 '직전 활성 WP' 를 넣는데,
// 이미 활성인 지점을 다시 누르면 자기 자신이 들어가 구간이 한 점이 된다.
function fpWptDirect() {
  const i = fpWptIdx;
  if (i < 0 || i >= S.wps.length) return;
  const wp = S.wps[i];
  delete wp.inCrs;               // 지정 진입 코스와는 양자택일이다
  S.awp = i;
  S.fwp = -1;                    // 앞 구간이 아니라 '현재 위치에서' 가 기준
  S.dtoLive = true;              // 그 코스는 항공기를 따라 계속 다시 잡힌다
  if (!obsOn) S.crs = bearing(S.lat, S.lon, wp.lat, wp.lon);
  try { if (typeof dtoMarkOrigin === 'function') dtoMarkOrigin(); } catch (e) { _swallow(e); }   // 자동 넘김의 '지나침' 기준(12-flight)
  updateWpMarkers(); updateNav(); _fplPersist();
  fpGo('LIST');
}

// 카드가 열려 있는 동안 값이 굳지 않게(열린 화면 한 일 — 12-flight screenLiveTick, 1초).
// Direct To 구간의 레그 코스·거리는 항공기가 움직이면 같이 움직인다.
// 종전에는 0.5초마다 카드를 통째로 다시 그리고 저장까지 했다. 이제 새 카드를 보이지 않는 곳에 그려 보고
// 모양(줄 · 단추)이 같으면 바뀐 글자만 그 자리에서 고친다(CDU NRST 와 같은 길 — cduLivePatch). 모양이 바뀌면 다시 그린다.
// 입력(숫자판) 중에는 건드리지 않는다 — 치던 값이 지워진다.
function fpLiveRefresh() {
  if (fpMode !== 'WPT' || fpNumFld) return '';
  const area = document.getElementById('fp-content-area'), title = document.getElementById('fp-mode-title');
  if (!area) return '';
  const tmp = document.createElement('div'), ttl = document.createElement('div'), foot = document.createElement('div');
  fpRenderWpt(tmp, ttl, foot);
  if (fpMode !== 'WPT') return '';                     // 지점이 사라져 목록으로 갔다
  appEmit('fp:screen', fpMode, tmp, ttl, foot);
  if (cduLivePatch(area, tmp)) {
    if (title && title.textContent !== ttl.textContent) title.textContent = ttl.textContent;
    return 'text';
  }
  fpRender();
  return 'rebuild';
}
async function fpWptDel() {
  const wp = S.wps[fpWptIdx];
  if (!wp) return;
  if (!await uiConfirm(`${wp.ident || 'WPT'} 을(를) 비행계획에서 지웁니다.`,
                       { okText: '삭제', cancelText: '취소' })) return;
  removeWP(fpWptIdx);
  fpWptIdx = -1;
  fpGo('LIST');
}
function fpWptRename() {
  if (fpWptIdx < 0) return;
  fpEditIdx = fpWptIdx; fpInputBuf = '';
  fpGo('IDENT');
}
function fpWptCoord() {
  if (fpWptIdx < 0) return;
  fpEditIdx = fpWptIdx; fpInputBuf = ''; fpTempLat = null;
  fpGo('LAT');
}

// ── VNAV 고도·오프셋 입력 ──
function fpWptNum(fld) {
  fpNumFld = (fpNumFld === fld) ? null : fld;   // 한 번 더 누르면 닫는다
  fpInputBuf = '';
  fpRender();
}
function fpConfirmWptNum() {
  const wp = S.wps[fpWptIdx];
  if (!wp) { fpGo('LIST'); return; }
  const txt = fpInputBuf.trim();
  const v = parseFloat(txt);
  if (fpNumFld === 'ICRS') {
    // 진입 코스(자북). 비우고 ENTER = 해제 → 앞 지점에서 이어지는 레그로 돌아간다.
    if (txt === '') delete wp.inCrs;
    else if (isNaN(v) || v < 0 || v > 360) { uiAlert('코스 범위: 001 ~ 360°M'); return; }
    else wp.inCrs = (normA(v) === 0) ? 360 : normA(v);
    // 넣은 그 자리에서 바로 쓰이도록 이 지점을 활성으로 잡는다(Direct To 와 같다).
    // 코스만 정해 두고 활성이 아니면 아무 일도 일어나지 않아 넣은 보람이 없다.
    if (fpWptIdx !== S.awp) selectWP(fpWptIdx);
    S.dtoLive = false;                       // 정해 둔 코스로 들어간다
    if (Number.isFinite(wp.inCrs)) S.crs = toTrue(wp.inCrs);
  } else if (fpNumFld === 'VALT') {
    // 비우고 ENTER = 해제. 없는 값을 0 으로 남겨 두면 "해면으로 강하" 가 된다.
    if (txt === '') delete wp.vnavAlt;
    else if (isNaN(v) || v < -1000 || v > 45000) { uiAlert('고도 범위: -1000 ~ 45000 ft'); return; }
    else { wp.vnavAlt = v; vnavActive = true; }
  } else {
    if (txt === '') delete wp.vnavOfs;
    else if (isNaN(v) || v < 0 || v > 50) { uiAlert('오프셋 범위: 0 ~ 50 NM'); return; }
    else wp.vnavOfs = v;
  }
  fpInputBuf = ''; fpNumFld = null;
  _fplPersist();
  try { updateNav(); } catch(e) { _swallow(e); }
  try { updateTerrainCut(); } catch(e) { _swallow(e); }
  fpRender();
}

// 입력 방법을 먼저 고르고, 그 다음에 값을 넣는다.
// 종전에는 여섯 가지 버튼이 한 줄에 섞여 있어 "좌표로 넣을지 방위로 넣을지"를
// 고르는 일과 "어느 공항인지" 고르는 일이 같은 무게로 보였다. 넷으로 갈라 둔다.
const FP_ADD_MODES = [
  { id:'LATLON', act:'fpGo',      arg:'["LAT"]',  icon:'📍', name:'LAT/LON',
    sub:'좌표를 직접 넣는다' },
  { id:'RADDIS', act:'fpRefOpen', arg:'["RB"]',   icon:'⌖',  name:'RAD/DIS',
    sub:'기준점 · 방위 · 거리' },
  { id:'RADRAD', act:'fpRefOpen', arg:'["RR"]',   icon:'✛',  name:'RAD/RAD',
    sub:'두 기준점 방위의 교점' },
  { id:'PPOS',   act:'fpAddPP',   arg:undefined,  icon:'✈',  name:'P.POS',
    sub:'지금 있는 자리' },
];

function fpRenderAdd(area, title, footer) {
  title.textContent = '지점 추가';
  const mode = m =>
    `<div data-act="${m.act}"${m.arg ? ` data-arg='${m.arg}'` : ''} style="` +
    `display:flex;flex-direction:column;align-items:center;gap:2px;` +
    `padding:9px 4px;border:1px solid #2a5a7a;border-radius:var(--r-xs);background:#0a1620;cursor:pointer;">` +
    `<div style="font-size:19px;line-height:1;color:#8ac6ff;">${m.icon}</div>` +
    `<div style="color:#00e5ff;font-size:12px;font-weight:bold;letter-spacing:0.5px;">${m.id === 'LATLON' && coordSys === 'mgrs' ? 'MGRS' : m.name}</div>` +
    `<div style="color:var(--c-text-3);font-size:var(--fs-xs);">${m.id === 'LATLON' ? `좌표를 직접 넣는다 — ${COORD_SYS[coordSys]}` : m.sub}</div>` +
    `</div>`;
  const apBtns = FP_PRESETS.map(a =>
    `<button class="fp-ap-btn" data-act="fpAddPreset" data-arg='["${a.ident}"]' title="${a.name}">${a.ident}</button>`).join('');
  area.innerHTML = `
    <div style="color:#8ac6ff;font-size:var(--fs-xs);font-weight:bold;letter-spacing:1px;margin-bottom:5px;">입력 방법</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
      ${FP_ADD_MODES.map(mode).join('')}
    </div>
    <div style="color:#8ac6ff;font-size:var(--fs-xs);font-weight:bold;letter-spacing:1px;margin:10px 0 5px;">그 밖의 방법</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
      <div class="fp-input-type-btn fp-cyan" data-act="fpGo" data-arg='["IDENT"]'>
        <span style="font-size:18px;">⌨</span><span>IDENT</span>
      </div>
      <div class="fp-input-type-btn" data-act="fpGo" data-arg='["IFR"]'>
        <span style="font-size:16px;">✈</span><span>IFR 절차</span>
      </div>
      <div class="fp-input-type-btn fp-cyan" data-act="fpGo" data-arg='["GEO"]'>
        <span style="font-size:16px;">🔎</span><span>주소 검색</span>
      </div>
      <div class="fp-input-type-btn" data-act="cduOpenMap">
        <span style="font-size:16px;">🗺</span><span>MAP으로 이동</span>
      </div>
    </div>
    <div style="color:#8ac6ff;font-size:var(--fs-xs);font-weight:bold;letter-spacing:1px;margin:10px 0 5px;">국내 공항</div>
    <div class="fp-ap-grid">${apBtns}</div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>비행계획</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>↩</span>뒤로</div>`;
}

// P.POS — 지금 있는 자리를 그대로 웨이포인트로. 넣자마자 상세 카드를 열어
// 이름·좌표를 다듬을 수 있게 한다(지도의 'PP 현재위치' 와 이름 규칙을 맞춘다).
function fpAddPP() {
  const n = S.wps.filter(w => /^PP\d*$/.test(w.ident)).length + 1;
  pushWP({ ident: 'PP' + n, lat: S.lat, lon: S.lon });
  fpWptOpen(S.wps.length - 1);
}

function fpAddPreset(ident) {
  const a = AIRPORTS.find(x=>x.ident===ident);
  if(a){ fpMode='LIST'; pushWP({ident:a.ident,lat:a.lat,lon:a.lon}); }
}

function fpRenderIdent(area, title, footer) {
  title.textContent = '지점 이름 넣기';
  const disp = fpInputBuf || '';
  area.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
      <div class="fp-disp-box">${disp||'<span style="color:var(--c-text-3)">——</span>'}<span class="fp-disp-cursor">|</span></div>
      <div class="fp-bksp-btn" data-act="fpBksp">⬅<br><span style="font-size:var(--fs-xs);">BKSP</span></div>
    </div>
    <div class="fp-key-grid">
      ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/.'.split('').map(k=>`<div class="fp-key" data-onclick="fpType('${k}')">${k}</div>`).join('')}
    </div>
    ${typeof identSuggestHtml === 'function' ? identSuggestHtml(disp) : ''}
    <div style="color:var(--c-text-3);font-size:var(--fs-xs);margin-top:6px;line-height:1.4;">공항 · VOR · 픽스 · NDB · 헬기장 · 내 포인트 — 또는 방위·거리 지점 <b style="color:#8ac6ff">SEL270/15</b> (SEL 에서 270°M 15NM)</div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>취소</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP</div>
    <div class="fp-nav-btn fp-nav-enter" data-act="fpConfirmIdent"><span>↩</span>확인</div>`;
}

// 좌표 넣기 — 설정한 좌표 체계(02-math coordSys)를 따른다.
//   도 · 도분 · 도분초: 위도 → 경도 두 칸. 붙여 쓰기(3727.79 · 372747)나 띄어 쓰기(37 27.79) 모두 읽는다(coordAxis).
//   MGRS: 한 칸(fpRenderGrid) — 지역 · 100 km 칸(52S CG)은 고치는 지점(없으면 지금 자리)으로 채워 두고 숫자만 넣는다.
let fpGridSeeded = false;
function _fpCoordRef() {
  const w = fpEditIdx >= 0 && fpEditIdx < S.wps.length ? S.wps[fpEditIdx] : null;
  return w && Number.isFinite(w.lat) ? [w.lat, w.lon] : [S.lat, S.lon];
}
function _fpCoordNow(field) {
  const w = fpEditIdx >= 0 && fpEditIdx < S.wps.length ? S.wps[fpEditIdx] : null;
  if (!w || !Number.isFinite(w.lat)) return '';
  const t = field === 'GRID' ? coordFmt(w.lat, w.lon, 'mgrs') : coordFmt(w.lat, w.lon).split(' ')[field === 'LON' ? 1 : 0];
  return `<div style="font-size:var(--fs-xs);color:var(--c-text-3);">지금 값 ${escHtml(t || '')}</div>`;
}
function fpRenderCoord(area, title, footer, field) {
  if (coordSys === 'mgrs') return fpRenderGrid(area, title, footer);
  title.textContent = (field==='LAT' ? 'LATITUDE ENTRY' : 'LONGITUDE ENTRY') + ' · ' + COORD_SYS[coordSys];
  const hint = coordSysHint(field === 'LAT' ? 'lat' : 'lon') + (field === 'LAT' ? ' (또는 지도 탭)' : '');
  const disp = fpInputBuf || '';
  area.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;padding-top:4px;">
      <div class="fp-coord-hint" style="font-size:var(--fs-xs);color:#8ac6ff;">${hint}</div>
      ${_fpCoordNow(field)}
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="fp-disp-box">${disp||'<span style="color:var(--c-text-3)">——</span>'}<span class="fp-disp-cursor">|</span></div>
        <div class="fp-bksp-btn" data-act="fpBksp">⬅<br><span style="font-size:var(--fs-xs);">BKSP</span></div>
      </div>
      <div class="fp-numpad-grid">
        ${[1,2,3,4,5,6,7,8,9].map(n=>`<div class="fp-num-circ" data-onclick="fpType('${n}')">${n}</div>`).join('')}
        <div class="fp-num-circ" data-act="fpType" data-arg='["."]'>.</div>
        <div class="fp-num-circ" data-act="fpType" data-arg='["0"]'>0</div>
        <div class="fp-num-circ" data-act="fpType" data-arg='["-"]'>−</div>
        ${coordSys === 'dd' ? '' : `<div class="fp-num-circ fp-num-sp" data-act="fpType" data-arg='[" "]' style="grid-column:1 / -1;border-radius:var(--r-xl);">띄어 쓰기 (도 · 분 · 초 사이)</div>`}
      </div>
    </div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>취소</div>
    <div class="fp-nav-btn fp-nav-enter" data-onclick="fpConfirmCoord('${field}')"><span>↩</span>확인</div>`;
}
function fpRenderGrid(area, title, footer) {
  title.textContent = 'MGRS ENTRY';
  if (!fpGridSeeded) { const r = _fpCoordRef(); fpInputBuf = coordGridHead(r[0], r[1]); fpGridSeeded = true; }
  area.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;padding-top:4px;">
      <div class="fp-coord-hint" style="font-size:var(--fs-xs);color:#8ac6ff;">${coordSysHint('grid')}</div>
      ${_fpCoordNow('GRID')}
      <div style="display:flex;align-items:center;gap:8px;">
        <input id="fp-grid-in" class="fp-disp-box" type="text" value="${escHtml(fpInputBuf)}" autocomplete="off" autocapitalize="characters" spellcheck="false"
          style="font:inherit;color:inherit;min-width:0;flex:1;text-transform:uppercase;">
        <div class="fp-bksp-btn" data-act="fpBksp">⬅<br><span style="font-size:var(--fs-xs);">BKSP</span></div>
      </div>
      <div class="fp-numpad-grid">
        ${[1,2,3,4,5,6,7,8,9].map(n=>`<div class="fp-num-circ" data-onclick="fpType('${n}')">${n}</div>`).join('')}
        <div class="fp-num-circ" data-act="fpType" data-arg='[" "]'>␣</div>
        <div class="fp-num-circ" data-act="fpType" data-arg='["0"]'>0</div>
        <div class="fp-num-circ" data-act="fpGridClear" title="숫자만 지우기">C</div>
      </div>
      <div style="font-size:var(--fs-xs);color:var(--c-text-3);line-height:1.4;">칸 글자(예: CF · DG)를 바꾸려면 위 칸을 눌러 자판으로 · 자릿수를 줄이면(52S CG 214 596) 그 칸의 가운데</div>
    </div>`;
  const inp = area.querySelector('#fp-grid-in');
  if (inp) inp.addEventListener('input', () => { fpInputBuf = inp.value.toUpperCase(); });
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>취소</div>
    <div class="fp-nav-btn fp-nav-enter" data-act="fpConfirmGrid"><span>↩</span>확인</div>`;
}
// 숫자만 지우고 지역 · 칸(52S CG)은 남긴다
function fpGridClear() {
  const m = String(fpInputBuf).toUpperCase().match(/^\s*(\d{1,2}\s*[C-HJ-NP-X]\s*[A-HJ-NP-Z][A-HJ-NP-V])/);
  fpInputBuf = m ? m[1].replace(/\s+/g, '').replace(/^(\d{1,2}[A-Z])([A-Z]{2})$/, '$1 $2') + ' ' : '';
  fpRender();
}

function fpRenderIfr(area, title, footer) {
  title.textContent = 'IFR 절차';
  const tabs = ['DEP','ENR','APP'];
  const tabsHtml = tabs.map(t=>`<div class="fp-ifr-tab${fpIfrPhase===t.toLowerCase()?' active':''}" data-onclick="fpSetIfrPhase('${t.toLowerCase()}')">${t}</div>`).join('');
  let panelHtml = '';
  if(fpIfrPhase==='dep'){
    panelHtml=
      `<div class="fp-ifr-lbl">출발 공항</div>` +
      `<select class="fp-ifr-sel" id="dep-icao" data-onchange="loadSids()"></select>` +
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">` +
        `<div><div class="fp-ifr-lbl">RWY 필터</div><select class="fp-ifr-sel" id="dep-rwy" data-onchange="loadSids()"></select></div>` +
        `<div><div class="fp-ifr-lbl">추가 방식</div><select class="fp-ifr-sel" id="dep-mode">` +
          `<option value="append">현재 플랜 뒤에</option><option value="replace">플랜 비우고</option></select></div>` +
      `</div>` +
      `<div class="fp-ifr-lbl">SID 절차</div>` +
      `<select class="fp-ifr-sel" id="dep-sid" data-onchange="onSidSelect()"></select>` +
      `<div id="sid-detail"></div>` +
      `<button class="fp-ifr-add" data-act="addSidWps">＋ SID 를 계획에 넣기</button>` +
      `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin-top:4px;">` +
        `<div class="fp-ifr-add" style="margin:0;font-size:var(--fs-xs);" data-act="sidShowOnMap">🗺 지도</div>` +
        `<div class="fp-ifr-add" style="margin:0;font-size:var(--fs-xs);" data-act="fpGo" data-arg='["SIDNEW"]'>＋ 사용자 SID</div>` +
        `<div class="fp-ifr-add" style="margin:0;font-size:var(--fs-xs);" data-act="deleteUserSid">🗑 삭제</div>` +
      `</div>`;
  } else if(fpIfrPhase==='enr'){
    panelHtml=`<div class="fp-ifr-lbl">항로</div><select class="fp-ifr-sel" id="enr-airway" data-onchange="loadAirwayFixes()"></select><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;"><div><div class="fp-ifr-lbl">진입 픽스</div><select class="fp-ifr-sel" id="enr-entry"></select></div><div><div class="fp-ifr-lbl">이탈 픽스</div><select class="fp-ifr-sel" id="enr-exit"></select></div></div><button class="fp-ifr-add" data-act="addAirwaySegment">＋ 항로 구간 넣기</button><div class="fp-ifr-lbl" style="border-top:1px solid #152515;padding-top:5px;margin-top:5px;">픽스 하나</div><select class="fp-ifr-sel" id="enr-fix"></select><button class="fp-ifr-add" data-act="addSingleFix">＋ 픽스 넣기</button>`;
  } else {
    panelHtml=`
      <div class="fp-ifr-lbl">도착 공항</div>
      <select class="fp-ifr-sel" id="app-icao" data-onchange="loadStars();loadApproaches()"></select>
      <div class="fp-ifr-lbl">STAR 절차</div>
      <select class="fp-ifr-sel" id="app-star"></select>
      <button class="fp-ifr-add" data-act="addStarWps">＋ STAR 넣기</button>
      <div style="border-top:1px solid #152515;margin:5px 0;"></div>
      <div class="fp-ifr-lbl">접근 절차</div>
      <select class="fp-ifr-sel" id="app-proc"></select>
      <button class="fp-ifr-add" data-act="addAppWps">＋ 접근 넣기</button>`;
  }
  area.innerHTML = `<div class="fp-ifr-tab-row">${tabsHtml}</div><div class="fp-panel-border" style="overflow-y:auto;">${panelHtml}</div>`;
  // Populate selects dynamically
  if(fpIfrPhase==='dep'){
    const s=document.getElementById('dep-icao');
    // AIP 공개 공항 전체를 대상으로 한다(절차 미등록 공항도 사용자 SID 저장 가능)
    if(s&&s.options.length===0){
      aipAirportList().forEach(a=>{
        const has=(IFR_DB[a.icao]&&IFR_DB[a.icao].sids||[]).length + ((customSids()[a.icao]||[]).length);
        const o=document.createElement('option');o.value=a.icao;
        o.textContent=a.icao+' – '+a.name+(has?'':' (절차 없음)');
        s.appendChild(o);
      });
      loadSids();
    }
  } else if(fpIfrPhase==='enr'){
    const aw=document.getElementById('enr-airway');
    if(aw&&aw.options.length===0){
      Object.keys(IFR_AIRWAYS).forEach(k=>{const o=document.createElement('option');o.value=k;o.textContent=k;aw.appendChild(o);});
      const fx=document.getElementById('enr-fix');
      Object.keys(IFR_FIXES).sort().forEach(k=>{const o=document.createElement('option');o.value=k;o.textContent=k;fx.appendChild(o);});
      loadAirwayFixes();
    }
  } else {
    const s=document.getElementById('app-icao');
    if(s&&s.options.length===0){Object.keys(IFR_DB).forEach(k=>{const o=document.createElement('option');o.value=k;o.textContent=k+' – '+IFR_DB[k].name;s.appendChild(o);});loadStars();loadApproaches();}
  }
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGoCduHome"><span>🏠</span>홈</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>뒤로</div>`;
}

// ══════════════════════════════════════════════════════
// 사용자 정의 SID 만들기 (AIP 절차가 없는 공항도 사용 가능)
// ══════════════════════════════════════════════════════
let _sidNew = { icao:'', name:'', rwy:'', wps:[] };
function sidNewAddFix() {
  const f = document.getElementById('sn-fix')?.value;
  if (!f || !IFR_FIXES[f]) return;
  _sidNew.wps.push(f);
  fpRender();
}
function sidNewDelFix(i) { _sidNew.wps.splice(i, 1); fpRender(); }
function sidNewSave() {
  const icao = document.getElementById('sn-icao')?.value || '';
  const name = (document.getElementById('sn-name')?.value || '').trim().toUpperCase();
  const rwy  = (document.getElementById('sn-rwy')?.value || '').trim().toUpperCase();
  if (!icao)            { uiAlert('공항을 선택하세요.'); return; }
  if (!name)            { uiAlert('절차 이름을 입력하세요.'); return; }
  if (!_sidNew.wps.length) { uiAlert('경유점을 1개 이상 추가하세요.'); return; }
  const all = customSids();
  if (!all[icao]) all[icao] = [];
  all[icao].push({ name, rwy: rwy || '-', wps: _sidNew.wps.map(id => ({ ident:id })) });
  saveCustomSids(all);
  _sidNew = { icao:'', name:'', rwy:'', wps:[] };
  fpIfrPhase = 'dep';
  fpGo('IFR');
}
function fpRenderSidNew(area, title, footer) {
  title.textContent = '내 SID';
  // 직전 DEP 탭에서 고른 공항을 기본값으로
  if (!_sidNew.icao) _sidNew.icao = document.getElementById('dep-icao')?.value || '';
  const aptOpts = aipAirportList().map(a =>
    `<option value="${a.icao}"${a.icao === _sidNew.icao ? ' selected' : ''}>${a.icao} – ${a.name}</option>`).join('');
  const fixOpts = Object.keys(IFR_FIXES).sort().map(k => `<option value="${k}">${k}</option>`).join('');
  const chain = _sidNew.wps.length
    ? _sidNew.wps.map((id, i) =>
        `<div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;margin-bottom:3px;` +
        `border:1px solid #1e3a2a;border-radius:var(--r-xs);background:#08140e;">` +
        `<span style="color:#9fe6c0;font-size:11px;font-weight:bold;">${i+1}. ${id}</span>` +
        `<span data-onclick="sidNewDelFix(${i})" style="color:#ff8a65;font-size:12px;cursor:pointer;padding:0 4px;">✕</span></div>`).join('')
    : `<div style="color:var(--c-text-3);font-size:var(--fs-xs);padding:6px 2px;">아래에서 픽스를 골라 순서대로 추가하세요.</div>`;
  area.innerHTML =
    `<div class="fp-panel-border" style="overflow-y:auto;">` +
      `<div class="fp-ifr-lbl">공항</div><select class="fp-ifr-sel" id="sn-icao">${aptOpts}</select>` +
      `<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:4px;">` +
        `<div><div class="fp-ifr-lbl">절차 이름</div>` +
          `<input id="sn-name" placeholder="예: BOPTA1D" style="width:100%;box-sizing:border-box;background:#08140e;` +
          `border:1px solid #2a4a3a;border-radius:var(--r-xs);color:#9fe6c0;font-size:12px;font-weight:bold;padding:5px 6px;"></div>` +
        `<div><div class="fp-ifr-lbl">RWY</div>` +
          `<input id="sn-rwy" placeholder="06L/06R" style="width:100%;box-sizing:border-box;background:#08140e;` +
          `border:1px solid #2a4a3a;border-radius:var(--r-xs);color:#9fe6c0;font-size:12px;font-weight:bold;padding:5px 6px;"></div>` +
      `</div>` +
      `<div class="fp-ifr-lbl" style="margin-top:6px;">경유점 순서 (${_sidNew.wps.length})</div>` +
      chain +
      `<div style="display:grid;grid-template-columns:1fr auto;gap:4px;margin-top:4px;">` +
        `<select class="fp-ifr-sel" id="sn-fix" style="margin:0;">${fixOpts}</select>` +
        `<div class="fp-ifr-add" style="margin:0;padding:6px 12px;" data-act="sidNewAddFix">＋</div>` +
      `</div>` +
      `<button class="fp-ifr-add" style="margin-top:8px;" data-act="sidNewSave">💾 절차 저장</button>` +
      `<div style="color:var(--c-text-3);font-size:var(--fs-xs);margin-top:5px;line-height:1.4;">` +
        `저장한 절차는 SID 목록에 <b>★</b> 표시로 나타나며 기기에 보관됩니다.<br>` +
        `좌표는 픽스 이름으로 자동 해석되므로 따로 입력할 필요가 없습니다.</div>` +
    `</div>`;
  footer.innerHTML =
    `<div class="fp-nav-btn" data-act="fpGoCduHome"><span>🏠</span>홈</div>` +
    `<div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP</div>` +
    `<div class="fp-nav-btn" data-act="fpGo" data-arg='["IFR"]'><span>↩</span>뒤로</div>`;
}

function fpSetIfrPhase(phase) {
  fpIfrPhase = phase;
  const area=document.getElementById('fp-content-area'), title=document.getElementById('fp-mode-title'), footer=document.getElementById('fp-footer-nav');
  fpRenderIfr(area, title, footer);
}

function fpType(k) {
  // MGRS 한 칸은 '52S CG 21424 59640'(18자) · 위경도 한 축은 '-126 26 28.55'(13자) — 넉넉히
  const max = fpMode === 'LAT' && coordSys === 'mgrs' ? 24 : 16;
  if (fpInputBuf.length < max && !(k === ' ' && / $/.test(fpInputBuf))) fpInputBuf += k;
  fpRender();
}
function fpBksp() { fpInputBuf=fpInputBuf.slice(0,-1); fpRender(); }

function fpConfirmIdent() {
  const v = fpInputBuf.trim().toUpperCase();
  if(!v) return;
  // 이름 고치기 — 좌표는 그대로 두고 부르는 이름만 바꾼다.
  // (공항 목록에 없는 이름도 허용한다. 지도에서 찍은 지점에 이름을 붙이는 자리다)
  if (fpEditIdx >= 0 && fpEditIdx < S.wps.length) {
    S.wps[fpEditIdx].ident = v;
    fpInputBuf=''; fpEditIdx=-1;
    updateWpMarkers(); updateNav(); _fplPersist();
    fpGo('WPT');
    return;
  }
  // 빈 계획이면 이 지점이 ORIGIN 이 된다 — pushWP 안에서 항공기를 옮긴다
  // 공항 · VOR · 픽스 · NDB · 헬기장 · 내 포인트 · 방위거리(SEL270/15) — 13-search.js identResolve
  if (typeof identResolve === 'function') {
    const r = identResolve(v);
    if (r && r.err) { uiAlert(r.err); return; }
    if (r) { fpMode='LIST'; fpInputBuf=''; pushWP({ident:r.ident,lat:r.lat,lon:r.lon}); return; }
  }
  const f = AIRPORTS.find(a=>a.ident===v);
  if(f){ fpMode='LIST'; fpInputBuf=''; pushWP({ident:f.ident,lat:f.lat,lon:f.lon}); }
  else uiAlert(`"${v}" 를 찾지 못했습니다.\n공항 ICAO · VOR · 픽스 · NDB · 헬기장 · 내 포인트 이름, 또는 SEL270/15 처럼 방위·거리로 넣어 주십시오.`);
}

function fpConfirmCoord(field) {
  // 십진 · 도분 · 도분초(붙여 쓰기 · 띄어 쓰기)를 읽는다 — 02-math coordAxis. 못 읽으면 예전 해석(N37-27-36.7 등)으로
  let val = coordParseAxis(fpInputBuf, field !== 'LAT');
  if (!Number.isFinite(val)) val = parseDegrees(fpInputBuf);
  if(isNaN(val)){ uiAlert(`좌표를 읽지 못했습니다 — ${coordSysHint(field === 'LAT' ? 'lat' : 'lon')}`); return; }
  if(field==='LAT'){
    if(val<-90||val>90){ uiAlert('위도 범위: -90 ~ 90'); return; }
    fpTempLat=val; fpInputBuf=''; fpGo('LON');
  } else {
    if(val<-180||val>180){ uiAlert('경도 범위: -180 ~ 180'); return; }
    _fpCoordDone(fpTempLat, val);
  }
}
// MGRS 한 칸 — '52S CG 21424 59640' · '52SCG2142459640' · 자릿수를 줄인 것(그 칸의 가운데)
function fpConfirmGrid() {
  const inp = document.getElementById('fp-grid-in');
  if (inp) fpInputBuf = inp.value.toUpperCase();
  const g = coordParseGrid(fpInputBuf);
  if (!g) { uiAlert(`MGRS 를 읽지 못했습니다 — ${coordSysHint('grid')}`); return; }
  _fpCoordDone(g.lat, g.lon);
}
// 넣은 좌표로 — 고치는 지점이면 그 자리를 옮기고, 아니면 계획 끝에 WPn 으로 붙인다
function _fpCoordDone(lat, lon) {
  if (fpEditIdx >= 0 && fpEditIdx < S.wps.length) {
    const w = S.wps[fpEditIdx];
    const wasOrigin = fpEditIdx === 0;
    w.lat = lat; w.lon = lon;
    fpTempLat=null; fpInputBuf=''; fpEditIdx=-1;
    updateWpMarkers(); updateNav(); updateHoldLine(); _fplPersist();
    fpGo('WPT');
    if (wasOrigin) _fpOriginMoveAircraft(w);   // 출발지를 옮겼으면 항공기도 따라간다
    return;
  }
  const name='WP'+(S.wps.length+1);
  fpMode='LIST'; fpTempLat=null; fpInputBuf='';
  pushWP({ident:name,lat,lon});
}

// Parses decimal degrees OR DMS: 37.4602 / 37°27'36.7"N / 37 27 36.7 N / N37-27-36.7
function parseDegrees(str) {
  if (!str) return NaN;
  str = str.trim();
  if (!str) return NaN;
  // Pure decimal (possibly negative)
  if (/^-?[\d.]+$/.test(str)) return parseFloat(str);
  // Extract sign from N/S/E/W
  let sign = 1;
  if (/[Ss Ww]/.test(str.replace(/\s/g,''))) sign = -1;
  // Strip direction letters and degree/minute/second symbols
  const clean = str.replace(/[NSEWnsew°'"′″´`]/g, ' ').trim();
  const parts = clean.match(/[\d]+(?:[.,][\d]+)?/g);
  if (!parts || parts.length === 0) return NaN;
  const d = parseFloat(parts[0]) || 0;
  const m = parts.length > 1 ? parseFloat(parts[1]) || 0 : 0;
  const s = parts.length > 2 ? parseFloat(parts[2]) || 0 : 0;
  return sign * (d + m / 60 + s / 3600);
}

// ORIGIN(첫 웨이포인트)을 넣거나 고치면 항공기를 그 자리로 옮긴다.
//
// 시작 위치는 앱을 켤 때 GPS(또는 송도)로 한 번 잡히고 그만이었다. 그래서
// "김포에서 출발" 을 해 보려면 지도를 끌어다 항공기를 손으로 옮겨야 했다.
// 출발지는 비행계획의 첫 줄에 이미 적는 것이니, 그걸 적으면 거기 서 있게 한다.
//
//   · GPS 모드에서는 옮기지 않는다 — 위치는 수신기가 정한다.
//   · 비행 중(FLY)이면 되묻는다 — 날고 있는 기체를 말없이 순간이동시키지 않는다.
//   · 옮기면 항적을 지운다. 안 지우면 옛 자리에서 새 자리까지 선이 하나 그어진다.
async function _fpOriginMoveAircraft(wp) {
  if (!wp || typeof gpsMode !== 'undefined' && gpsMode) return;
  const d = distance(S.lat, S.lon, wp.lat, wp.lon);
  if (d < 0.05) return;                       // 이미 그 자리다
  if (S.running) {
    const ok = await uiConfirm(
      `출발지를 ${wp.ident || 'ORIGIN'} 으로 넣었습니다.\n` +
      `비행 중입니다 — 항공기를 그 자리(${uDist(d)} 떨어짐)로 옮길까요?`,
      { okText: '옮기기', cancelText: '그대로' });
    if (!ok) return;
  }
  S.lat = wp.lat; S.lon = wp.lon;
  S.trail = []; try { updateTrail(); } catch(e) { _swallow(e); }
  S.lastT = null;                              // 옮긴 만큼을 속도로 적분하지 않게
  try { leafMap.setView([S.lat, S.lon], leafMap.getZoom(), { animate: false }); } catch(e) { _swallow(e); }
  try { updateAcOnMap(); updateNav(); updateCenterCoord(); } catch(e) { _swallow(e); }
  uiToast(`항공기를 출발지 ${wp.ident || ''} 로 옮겼습니다.`);
}

function pushWP(wp, phase){
  if(phase) wp.phase=phase;
  const wasEmpty = S.wps.length === 0;
  S.wps.push(wp);
  if(S.awp<0) selectWP(0);
  else{updateWpMarkers();fpRender();updateNav();}
  // 빈 계획에 처음 넣은 지점이 곧 ORIGIN 이다
  if (wasEmpty) _fpOriginMoveAircraft(S.wps[0]);
}
function removeWP(i){
  if (i < 0 || i >= S.wps.length) return;
  const wasActive = S.awp === i;
  S.wps.splice(i,1);
  if(S.fwp===i)    S.fwp=-1;               else if(S.fwp>i)    S.fwp--;
  if (!wasActive) { if (S.awp > i) S.awp--; }
  else if (!S.wps.length) { S.awp = -1; S.fwp = -1; S.dtoLive = false; }
  else {
    // 활성 지점을 지우면 그다음 지점이 활성이 된다(앞 지점 → 다음 지점 구간).
    // 종전에는 앞 지점(i-1)을 활성으로 두고 fwp 도 i-1 이라 길이 0 인 구간(000°)이 생겼다.
    // 마지막 지점을 지웠으면 그 앞 지점으로 지금 자리에서 곧장(Direct To).
    if (i < S.wps.length) S.awp = i;
    else { S.awp = i - 1; S.fwp = -1; S.dtoLive = true; }
    if (S.fwp >= S.awp) S.fwp = -1;
    const w = S.wps[S.awp];
    if (!obsOn) {
      S.crs = Number.isFinite(w.inCrs) ? toTrue(w.inCrs)
        : S.fwp >= 0 ? bearing(S.wps[S.fwp].lat, S.wps[S.fwp].lon, w.lat, w.lon)
        : bearing(S.lat, S.lon, w.lat, w.lon);
    }
  }
  if (S.fwp >= S.awp) S.fwp = -1;
  updateWpMarkers();fpRender();updateNav();
}
function selectWP(i){
  const before = S.awp;
  S.fwp=S.awp;S.awp=i;
  S.dtoLive=false;   // 구간을 따라간다 — Direct To 의 '현 위치 기준' 은 여기서 끝난다
  if (!obsOn) {
    // 지정 진입 코스가 있으면 CRS 도 그 값이다 — 계기와 나는 길이 달라선 안 된다
    S.crs = Number.isFinite(S.wps[i].inCrs)
      ? toTrue(S.wps[i].inCrs)
      : bearing(S.lat,S.lon,S.wps[i].lat,S.wps[i].lon);
  }
  updateWpMarkers();fpRender();updateNav();
  appEmit('wp:select', i, before);   // 음성 알림(12-assist) 이 듣는다
}
function clearFP(){
  S.wps=[];S.awp=-1;S.fwp=-1;S.dtoLive=false;
  suspOn=false; try { updateSuspBtn(); } catch(e) { _swallow(e); }
  fpMode='LIST';
  updateWpMarkers();fpRender();updateNav();
}


// ══════════════════════════════════════════════════════
// ADD WAYPOINT — 주소·지명으로 찾기
// ══════════════════════════════════════════════════════
// 지도의 ＋ → 주소 검색과 같은 일을 CDU 안에서 한다. 찾는 방법(geoSearch)은
// 한 벌만 두고 화면만 둘이다 — 지도를 보며 찍을 때가 있고, 비행계획을 짜며
// 이름으로 넣을 때가 있다.
//
// 화면이 다시 그려져도 입력한 말과 찾은 결과가 날아가지 않게 여기 담아 둔다
// (CDU 는 fpRender() 로 통째로 다시 그린다).
let fpGeoQ = '';
let fpGeoResults = [];
let fpGeoMsg = '주소나 지명을 넣고 찾으십시오.';
let fpGeoBusy = false;

function fpRenderGeo(area, title, footer) {
  title.textContent = '주소 · 지명';
  const list = fpGeoResults.length
    ? geoNoticeHtml(fpGeoResults) + fpGeoResults.map((r, i) => geoItemHtml(r, 'fpGeoPick', i)).join('')
    : `<div style="color:#8a97a5;font-size:var(--fs-xs);line-height:1.5;">${escHtml(fpGeoMsg)}</div>`;
  const vwOn = typeof vworldKey === 'function' && !!vworldKey();
  const vwLabel = typeof geoKeyLabel === 'function' ? geoKeyLabel() : '정밀 검색(VWorld)';
  area.innerHTML = `
    <div style="display:flex;gap:4px;margin-bottom:6px;">
      <input id="fp-geo-q" type="search" value="${escHtml(fpGeoQ)}"
             placeholder="예: 서울시청 · 덕촌리 산 12-3 · 06236" autocomplete="off"
             style="flex:1;min-width:0;background:#0a1016;color:#dfe7ee;border:1px solid #2a5a7a;
                    border-radius:var(--r-xs);padding:6px 8px;font-size:12px;font-family:inherit;">
      <button class="fp-ifr-add" data-act="fpGeoSearch"
              style="flex:0 0 auto;margin:0;padding:6px 10px;">${fpGeoBusy ? '…' : '검색'}</button>
    </div>
    <div id="fp-geo-list" style="display:flex;flex-direction:column;gap:4px;
         max-height:330px;overflow-y:auto;-webkit-overflow-scrolling:touch;">${list}</div>
    <button class="geo-key-btn${vwOn ? ' on' : ''}" data-act="setVworldKey" style="margin-top:6px;">${escHtml(vwLabel)}</button>
    <div style="color:var(--c-text-3);font-size:var(--fs-xs);line-height:1.45;margin-top:6px;">
      고르면 그 자리에 웨이포인트가 들어가고 상세 카드가 열립니다.
      주소·지번(산 ○○-○○)·우편번호(5자리)·좌표(37.5665, 126.9780)를 넣을 수 있습니다.<br>
      지번·우편번호는 VWorld(국토교통부) 정밀 검색으로 필지 자리까지 찍고,
      못 찾으면 OpenStreetMap 으로 찾습니다. <b>항법용 자료가 아닙니다</b>.
    </div>`;
  footer.innerHTML = `
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["ADD"]'><span>↩</span>취소</div>
    <div class="fp-nav-btn" data-act="fpGo" data-arg='["LIST"]'><span>📋</span>FP</div>
    <div class="fp-nav-btn fp-nav-enter" data-act="fpGeoSearch"><span>🔎</span>Search</div>`;
  // 입력한 말을 붙들어 둔다 — 검색 결과가 오면 화면을 다시 그리기 때문이다.
  // 엔터로도 찾을 수 있게 한다(키패드의 '이동' 을 누르는 손이 자연스럽다).
  const q = document.getElementById('fp-geo-q');
  if (q) {
    q.addEventListener('input', () => { fpGeoQ = q.value; });
    q.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); fpGeoSearch(); }
    });
  }
}

async function fpGeoSearch() {
  // 화면이 다시 그려지기 전이면 입력창에서 곧장 읽는다(input 이벤트를 놓쳤을 때 대비)
  const el = document.getElementById('fp-geo-q');
  if (el) fpGeoQ = el.value;
  if (!String(fpGeoQ).trim()) {
    fpGeoResults = []; fpGeoMsg = '찾을 주소나 지명을 넣으십시오.';
    fpRender(); return;
  }
  fpGeoBusy = true; fpGeoResults = []; fpGeoMsg = '찾는 중…';
  fpRender();
  try {
    fpGeoResults = await geoSearch(fpGeoQ);
    if (!fpGeoResults.length) fpGeoMsg = '찾은 곳이 없습니다. 다른 말로 찾아보십시오.';
  } catch (e) {
    fpGeoResults = [];
    fpGeoMsg = '찾지 못했습니다 — 연결을 확인하십시오(오프라인에서는 검색이 안 됩니다).';
  }
  fpGeoBusy = false;
  fpRender();
}

// 고르면 그 자리에 웨이포인트를 넣고 상세 카드를 연다.
// 지도 쪽 geoPick 과 이름 규칙(AD1·AD2…)을 맞춘다 — 어디서 넣었든 같은 이름이어야
// 비행계획에서 헷갈리지 않는다.
function fpGeoPick(i) {
  const r = fpGeoResults[i];
  if (!r) return;
  const n = S.wps.filter(w => /^AD\d*$/.test(w.ident)).length + 1;
  pushWP({ ident: 'AD' + n, name: r.name, lat: r.lat, lon: r.lon });
  try { leafMap.setView([r.lat, r.lon], Math.max(leafMap.getZoom(), 12)); } catch (e) { _swallow(e); }
  fpWptOpen(S.wps.length - 1);
}

// 좌표 체계(설정)를 바꾸면 계획 화면의 좌표 글 · 좌표 넣기 안내를 다시 그린다
appOn('coord:changed', () => { try { fpRender(); } catch (e) { _swallow(e); } });
