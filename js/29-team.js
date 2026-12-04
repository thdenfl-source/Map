// ══════════════════════════════════════════════════════════════════
//  29-team — 편대 · 비행 위치 공유(암호화 중계)
// ══════════════════════════════════════════════════════════════════
// 팀 QR(팀 열쇠)을 나눈 기기끼리만 서로의 위치를 본다. QR 동기화(24-sync)와 같은 길:
//   · 위치를 팀 열쇠로 암호화(AES-GCM)해 공개 중계(ntfy.sh)의 팀 주제에 올린다 — 중계는 내용을 볼 수 없다
//   · TEAM_POLL_MS 마다 팀 주제를 읽어 다른 사람의 위치를 지도에 그린다
// 보내는 때: GPS 가 켜져 있고 공유를 켰을 때만 — 30초마다, 또는 0.5NM 넘게 움직였을 때(10초에 한 번 넘지 않게).
// 중계 한도(IP 마다 10초에 1건쯤)를 넘지 않도록 보내기 · 읽기를 합쳐 분당 6건 아래로 둔다.
// 공개 중계라 끊기거나 늦을 수 있다 — 참고용(보는 눈 · 무선 교신을 대신하지 않는다). 상용이면 자체 ntfy 서버로.
const TEAM_KEY = 'teamCfg', TEAM_SEND_MS = 30000, TEAM_MOVE_NM = 0.5, TEAM_MIN_MS = 10000, TEAM_POLL_MS = 20000, TEAM_OLD_MS = 120000, TEAM_GONE_MS = 600000;
const TEAM = { id: '', key: '', name: '', me: '', on: false, view: true, members: new Map(), marks: new Map(), last: null, since: 0, err: '', layer: null, wasOn: false };
// 앱을 다시 열어도 공유를 저절로 켜지 않는다 — 지난번에 켜 두었으면 다시 켤지 묻는다(teamResumeAsk)
(function teamLoad() {
  try {
    const c = JSON.parse(localStorage.getItem(TEAM_KEY) || 'null');
    if (c && c.id && c.key) Object.assign(TEAM, { id: c.id, key: c.key, name: _teamClean(c.name), me: c.me || _syRand(6), on: false, wasOn: !!c.on, view: c.view !== false });
  } catch (e) { _swallow(e); }
})();
// 이름 · 호출부호 — 화면 글에 끼우기 전에 글자를 거른다(받은 것도 · 내 것도)
function _teamClean(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}
function _teamSave() { try { localStorage.setItem(TEAM_KEY, JSON.stringify({ id: TEAM.id, key: TEAM.key, name: TEAM.name, me: TEAM.me, on: TEAM.on, view: TEAM.view })); } catch (e) { _swallow(e); } }
const teamTopic = () => 'navaid-team-' + TEAM.id.replace(/[^A-Za-z0-9_-]/g, '');
function teamUrl() { return `${location.origin}${location.pathname}#team=${TEAM.id}.${TEAM.key}`; }
function teamCallsign() { return _teamClean(TEAM.name) || '이름 없음'; }

// ── 팀 만들기 · 합류 · 나가기 ─────────────────────────────────────
function teamCreate() {
  if (!crypto || !crypto.subtle) { uiAlert('이 브라우저는 암호화를 지원하지 않아 위치 공유를 쓸 수 없습니다(https 로 열어 주세요).'); return null; }
  Object.assign(TEAM, { id: _syRand(9), key: _syRand(32), me: TEAM.me || _syRand(6), on: false, since: 0 });
  TEAM.members.clear();
  _teamSave();
  teamOpen();
  return teamUrl();
}
// 팀 QR · 링크(#team=)로 합류 — 지금 다른 팀에 있으면 바꿀지 먼저 묻는다(모르는 링크 하나로 팀이 바뀌지 않게)
async function teamJoin(param) {
  const m = /^([\w-]{8,20})\.([\w-]{40,48})$/.exec(String(param || '').trim());
  if (!m) { uiToast('팀 QR 이 아닙니다', 'warn'); return false; }
  if (TEAM.id === m[1] && TEAM.key === m[2]) { teamOpen(); return true; }
  if (TEAM.id && !(await uiConfirm(`다른 팀으로 바꿀까요?\n\n지금 팀(${TEAM.members.size ? `팀원 ${TEAM.members.size}명` : '받은 팀원 없음'}${TEAM.on ? ' · 위치 공유 중' : ''})에서 나가고 받은 팀 QR 의 팀에 들어갑니다. ` +
      '모르는 사람이 보낸 링크라면 바꾸지 마세요.', { okText: '팀 바꾸기', cancelText: '그대로 두기' }))) return false;
  Object.assign(TEAM, { id: m[1], key: m[2], me: TEAM.me || _syRand(6), on: false, wasOn: false, since: 0 });
  TEAM.members.clear(); _teamDraw();
  _teamSave();
  uiToast('팀에 들어왔습니다 — "공유 켜기"를 누르면 위치를 나눕니다');
  teamOpen();
  return true;
}
async function teamLeave() {
  if (!TEAM.id) return;
  if (!(await uiConfirm('팀에서 나갈까요?\n다시 들어오려면 팀 QR 을 다시 비춰야 합니다.', { okText: '나가기', danger: true }))) return;
  teamStop(true);
  Object.assign(TEAM, { id: '', key: '', on: false, wasOn: false });
  TEAM.members.clear();
  try { localStorage.removeItem(TEAM_KEY); } catch (e) { _swallow(e); }
  _teamDraw();
  uiSheetClose('team');
}
async function teamStart() {
  if (!TEAM.id) return false;
  if (!(await uiConfirm(`위치 공유를 켤까요?\n\n이 팀 QR 을 가진 사람에게 내 위치 · 고도 · 속도 · 방향과 호출부호(${teamCallsign()})를 보냅니다.\n` +
      'GPS 가 켜져 있을 때만, 30초마다 또는 0.5NM 넘게 움직일 때 암호화해 공개 중계(ntfy.sh)로 보냅니다. 중계는 내용을 볼 수 없습니다.\n끄면 바로 멈춥니다.', { okText: '켜기' }))) return false;
  _teamOn();
  return true;
}
function _teamOn() {
  TEAM.on = true; TEAM.wasOn = false; TEAM.since = Date.now() - 60000; TEAM.last = null;
  _teamSave();
  teamTick();
  _teamChipRefresh();
  if (uiSheetIsOpen('team')) teamOpen();
}
function teamStop(quiet) {
  TEAM.on = false; TEAM.wasOn = false;
  _teamSave();
  _teamChipRefresh();
  if (!quiet) uiToast('위치 공유를 껐습니다');
  if (uiSheetIsOpen('team')) teamOpen();
}
// 지난번에 공유를 켠 채 앱을 닫았으면 — 저절로 다시 보내지 않고, 다시 켤지 알림으로 묻는다
function teamResumeAsk() {
  if (!TEAM.id || TEAM.on || !TEAM.wasOn) return false;
  uiToast(`지난번에 위치 공유(${teamCallsign()})를 켜 두었습니다 — 지금은 꺼져 있습니다`, '', 12000,
    { action: { label: '📡 다시 켜기', fn: () => { if (TEAM.id && !TEAM.on) { _teamOn(); uiToast('위치 공유를 다시 켰습니다'); } } } });
  return true;
}
setTimeout(() => { try { teamResumeAsk(); } catch (e) { _swallow(e); } }, 4000);
async function teamNameSet() {
  const v = await uiPrompt('팀에 보일 호출부호 · 이름', TEAM.name || '');
  if (v === null) return;
  TEAM.name = _teamClean(v);
  _teamSave();
  teamOpen();
}

// ── 보내기 · 받기 ───────────────────────────────────────────────────
async function teamSend(force) {
  if (!TEAM.on || !TEAM.id || navigator.onLine === false) return false;
  const gps = typeof gpsMode !== 'undefined' && gpsMode;
  if (!gps && !force) return false;
  const now = Date.now(), L0 = TEAM.last;
  const moved = L0 ? distance(L0.lat, L0.lon, S.lat, S.lon) : Infinity;
  if (!force && L0 && (now - L0.t < TEAM_MIN_MS || (now - L0.t < TEAM_SEND_MS && moved < TEAM_MOVE_NM))) return false;
  const msg = { m: TEAM.me, n: teamCallsign(), la: +S.lat.toFixed(5), lo: +S.lon.toFixed(5), a: Math.round(S.alt || 0), g: Math.round(S.spd || 0), k: Math.round(S.hdg || 0), t: now };
  TEAM.last = { lat: S.lat, lon: S.lon, t: now };
  try {
    const r = await fetch(SYNC_RELAY + teamTopic(), { method: 'POST', body: 'NXTEAM|' + await syncSeal(msg, TEAM.key), cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    TEAM.err = '';
    return true;
  } catch (e) { TEAM.err = '중계에 닿지 못함'; return false; }
}
async function teamPoll() {
  if (!TEAM.id || navigator.onLine === false) return 0;
  let n = 0;
  try {
    const r = await fetch(`${SYNC_RELAY}${teamTopic()}/json?poll=1&since=${Math.floor((TEAM.since || Date.now() - 600000) / 1000)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    for (const line of (await r.text()).split('\n').filter(Boolean)) {
      try {
        const m = JSON.parse(line);
        if (m.event !== 'message' || !/^NXTEAM\|/.test(m.message || '')) continue;
        if (m.time) TEAM.since = Math.max(TEAM.since, m.time * 1000 - 1000);
        if (teamReceive(await syncOpen(m.message.slice(7), TEAM.key))) n++;
      } catch (e) { _swallow(e); }        // 다른 열쇠 · 상한 글은 건너뛴다
    }
    TEAM.err = '';
  } catch (e) { TEAM.err = '중계에 닿지 못함'; }
  _teamDraw();
  return n;
}
// 받은 위치 — 팀 열쇠를 가진 기기에서 왔어도 값은 하나하나 거른다(화면 글 · SVG 에 끼워지므로).
// 칸이 하나라도 수가 아니거나 범위 밖이면 그 소식은 버린다. 시각은 지금보다 뒤일 수 없다.
function teamReceive(p) {
  if (!p || typeof p !== 'object' || typeof p.m !== 'string' || !/^[\w-]{1,32}$/.test(p.m) || p.m === TEAM.me) return false;
  const f = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const la = f(p.la), lo = f(p.lo), a = f(p.a), g = f(p.g), k = f(p.k), t0 = f(p.t);
  if (![la, lo, a, g, k, t0].every(Number.isFinite)) return false;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180 || a < -2000 || a > 60000 || g < 0 || g > 2000) return false;
  const now = Date.now(), t = Math.min(t0, now);
  if (now - t > TEAM_GONE_MS) return false;
  const old = TEAM.members.get(p.m);
  if (old && old.t >= t) return false;
  TEAM.members.set(p.m, { name: _teamClean(p.n) || '?', lat: la, lon: lo, alt: Math.round(a), gs: Math.round(g), trk: ((Math.round(k) % 360) + 360) % 360, t });
  return true;
}
let _teamPollAt = 0;
// 보내기는 공유를 켰을 때만. 읽기는 공유 중이거나, '팀원 위치 보기'가 켜져 있고 화면이 보일 때
function teamTick() {
  if (!TEAM.id) return;
  if (TEAM.on) teamSend().catch(_swallow);
  const read = TEAM.on || (TEAM.view && !appHidden());
  if (read && Date.now() - _teamPollAt >= TEAM_POLL_MS - 500) { _teamPollAt = Date.now(); teamPoll().catch(_swallow); }
}
function teamViewToggle() {
  TEAM.view = !TEAM.view;
  _teamSave();
  if (!TEAM.view && !TEAM.on) { TEAM.members.clear(); _teamDraw(); }
  if (uiSheetIsOpen('team')) teamOpen();
  return TEAM.view;
}
appEvery('team', 10000, teamTick);

// ── 지도 ───────────────────────────────────────────────────────────
// 팀원마다 표지 하나를 두고 자리 · 모양 · 설명만 고친다(20-traffic 과 같은 방식). 5초마다 통째로 새로
// 만들면 열어 둔 설명창이 닫혔다.
const _teamN = v => (Number.isFinite(+v) ? +v : 0);
function _teamIconSig(m, old) { return `${Math.round(_teamN(m.trk))}|${old ? Math.round((Date.now() - m.t) / 60000) : -1}|${m.name}`; }
function _teamIcon(m, old) {
  const col = old ? '#8a94a0' : '#e040fb';
  return L.divIcon({ className: 'team-ic', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<svg viewBox="0 0 24 24" width="22" height="22" style="transform:rotate(${Math.round(_teamN(m.trk))}deg)"><path d="M12 2l5 18-5-4-5 4z" fill="${col}" stroke="#fff" stroke-width="1.2"/></svg>` +
      `<span class="team-l" style="color:${col}">${escHtml(m.name)}${old ? ` · ${Math.round((Date.now() - m.t) / 60000)}분 전` : ''}</span>` });
}
function _teamPopup(m, now) {
  const d = distance(S.lat, S.lon, m.lat, m.lon), brg = bearing(S.lat, S.lon, m.lat, m.lon), dAlt = Math.round(_teamN(m.alt) - (S.alt || 0));
  return `<b>${escHtml(m.name)}</b> · 팀원<br>${Math.round(_teamN(m.alt)).toLocaleString()}ft · ${Math.round(_teamN(m.gs))}kt · ${Math.round(_teamN(m.trk))}°<br>` +
    `내 위치에서 ${Math.round(brg)}° ${d.toFixed(1)}NM · ${dAlt >= 0 ? '위' : '아래'} ${Math.abs(dAlt).toLocaleString()}ft<br><small>${Math.round((now - m.t) / 1000)}초 전 · 참고용</small>`;
}
function _teamDraw() {
  if (typeof leafMap === 'undefined') return;
  const now = Date.now();
  TEAM.members.forEach((m, k) => { if (now - m.t > TEAM_GONE_MS) TEAM.members.delete(k); });
  if (!TEAM.id || !TEAM.members.size) {
    if (TEAM.layer) { leafMap.removeLayer(TEAM.layer); TEAM.layer = null; }
    TEAM.marks.clear();
    return;
  }
  if (!TEAM.layer) { TEAM.layer = L.layerGroup().addTo(leafMap); TEAM.marks.clear(); }
  TEAM.marks.forEach((e, k) => { if (!TEAM.members.has(k)) { TEAM.layer.removeLayer(e.m); TEAM.marks.delete(k); } });
  TEAM.members.forEach((m, k) => {
    const old = now - m.t > TEAM_OLD_MS, sig = _teamIconSig(m, old);
    let e = TEAM.marks.get(k);
    if (!e) {
      e = { m: L.marker([m.lat, m.lon], { icon: _teamIcon(m, old), keyboard: false, zIndexOffset: 450 }).bindPopup(_teamPopup(m, now)), sig };
      e.m.addTo(TEAM.layer);
      TEAM.marks.set(k, e);
      return;
    }
    e.m.setLatLng([m.lat, m.lon]);
    if (e.sig !== sig) { e.m.setIcon(_teamIcon(m, old)); e.sig = sig; }
    e.m.setPopupContent(_teamPopup(m, now));
  });
}
appEvery('teamDraw', 5000, () => { if (TEAM.members.size) _teamDraw(); }, { visual: true });

// ── 지도 상태 칩 — 공유하는 동안 늘 보이게(누르면 팀 화면) ──────────────────
// 칩 접기(13-polish)에서 앞자리를 받도록 warn 을 달고, 색은 팀 색(보라)으로 따로 칠한다.
appOn('status:chips', () => (TEAM.on && TEAM.id
  ? `<span class="st-chip tm-chip" title="비행 위치 공유 중 — 누르면 팀 화면" data-act="teamOpen">📡 위치 공유 중</span>` : ''));
function _teamChipRefresh() { try { if (typeof _mapStatusTick === 'function') _mapStatusTick(); } catch (e) { _swallow(e); } }

// ── 화면 ───────────────────────────────────────────────────────────
function teamOpen() {
  if (!TEAM.id) {
    uiSheetOpen('team', '비행 위치 공유', `<div class="sh-sub">같은 팀 QR 을 가진 기기끼리 서로의 위치를 지도에 봅니다(편대 · 함께 나는 비행 · 지상 지원).</div>` +
      `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('teamCreate')}>팀 만들기</div><div class="ui-btn block" ${act('qrScanStart')}>팀 QR 비추기(합류)</div></div>` +
      `<div class="rm-note">위치는 팀 열쇠로 암호화해 공개 중계(ntfy.sh)를 거칩니다. 중계가 늦거나 끊길 수 있어 참고용입니다 — 보는 눈과 무선 교신을 대신하지 않습니다.</div>`);
    return;
  }
  let svg = ''; try { svg = qrSvg(teamUrl(), 4); } catch (e) { _swallow(e); }
  const now = Date.now();
  const mem = [...TEAM.members.values()].sort((a, b) => b.t - a.t);
  uiSheetOpen('team', '비행 위치 공유', `<div class="sy-qr">${svg}</div>` +
    `<div class="sh-sub">함께 날 사람이 이 QR 을 비추면 팀에 들어옵니다(카메라 앱으로 비춰도 됩니다). QR 을 팀 밖에 보이지 마세요.</div>` +
    `<div class="tm-st ${TEAM.on ? 'on' : ''}">${TEAM.on ? `● 공유 중 — ${escHtml(teamCallsign())}${typeof gpsMode !== 'undefined' && gpsMode ? '' : ' · GPS 가 꺼져 있어 보내지 않음'}` : TEAM.view ? '공유 꺼짐 — 팀원 위치만 봅니다' : '공유 · 보기 꺼짐'}${TEAM.err ? ` · ${TEAM.err}` : ''}</div>` +
    (mem.length ? mem.map(m => `<div class="tm-row"><b>${escHtml(m.name)}</b><span>${distance(S.lat, S.lon, m.lat, m.lon).toFixed(1)}NM · ${(m.alt || 0).toLocaleString()}ft · ${Math.round((now - m.t) / 1000)}초 전</span></div>`).join('')
      : `<div class="sh-sub">아직 받은 팀원 위치가 없습니다.</div>`) +
    `<div class="ui-btns" style="margin-top:8px;">${TEAM.on ? `<div class="ui-btn block" ${act('teamStop')}>공유 끄기</div>` : `<div class="ui-btn block primary" ${act('teamStart')}>공유 켜기</div>`}` +
    `${TEAM.on ? '' : `<div class="ui-btn block" ${act('teamViewToggle')}>${TEAM.view ? '팀원 위치 보기 끄기' : '팀원 위치 보기 켜기'}</div>`}<div class="ui-btn block" ${act('teamNameSet')}>호출부호</div><div class="ui-btn block danger" ${act('teamLeave')}>팀 나가기</div></div>` +
    `<div class="rm-note">30초마다 또는 0.5NM 움직일 때 보냅니다(GPS 가 켜졌을 때만). 공개 중계 한도 때문에 20초마다 읽습니다.</div>`);
}
// 팀 QR 로 열렸을 때(#team=)
function teamCheckHash() {
  const m = /[#&]team=([^&]+)/.exec(location.hash || '');
  if (!m) return false;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  try { if (typeof splashStart === 'function') splashStart(); } catch (e) { _swallow(e); }
  return teamJoin(m[1]);
}
setTimeout(teamCheckHash, 1500);
window.addEventListener('hashchange', teamCheckHash);

_SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => ACT(act('teamOpen'), '비행 위치 공유', TEAM.id ? (TEAM.on ? `공유 중 · 팀원 ${TEAM.members.size}명` : `팀 있음 · 공유 꺼짐`) : '팀 QR 을 나눈 기기끼리 서로의 위치를 지도에(암호화 중계)') });
appRegister({ teamOpen, teamCreate, teamStart, teamStop, teamLeave, teamNameSet, teamViewToggle });

(function teamCss() {
  const st = document.createElement('style');
  st.textContent = `
.team-ic { pointer-events:auto; } .team-ic .team-l { position:absolute; left:24px; top:2px; white-space:nowrap; font:700 11px/1.2 -apple-system,Segoe UI,Roboto,sans-serif; text-shadow:0 0 3px #000, 0 0 3px #000; }
.st-chip.tm-chip { border-color:#b04cd0; color:#e9a6ff; background:rgba(40,8,48,.9); }
.tm-st { margin:6px 0; padding:6px 10px; border-radius:10px; background:rgba(255,255,255,.05); color:#9fb0bf; font-size:12.5px; font-weight:600; } .tm-st.on { color:#e9a6ff; background:rgba(224,64,251,.1); }
.tm-row { display:flex; justify-content:space-between; gap:8px; padding:7px 2px; border-bottom:1px solid rgba(255,255,255,.06); font-size:12.5px; } .tm-row b { color:#e9a6ff; } .tm-row span { color:#9fb0bf; }`;
  document.head.appendChild(st);
})();
