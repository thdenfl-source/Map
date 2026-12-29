// ══════════════════════════════════════════════════════════════════
//  29-team — 위치 공유 그룹: 항공기 위치 · 모니터링 · Push(포인트 · 트랙 · 메시지) · 메시지
//  (화면 — 따라가기 · CDU 홈 띠 · 그룹 · 메시지 · 사진 · Push 창 — 은 29-team-ui.js)
// ══════════════════════════════════════════════════════════════════
// 같은 그룹에 든 기기끼리:
//   · 항공기 — 내 위치(위치 · 고도 · 속도 · 방향)를 보낸다. 그룹의 다른 항공기도 지도에 보인다.
//   · 모니터링 — 그룹 항공기의 위치 · 지나온 길을 지도에 보고, 항공기에 포인트 · 트랙 · 메시지를 보낸다(Push).
//   · 메시지 — 항공기 · 모니터링 모두 그룹 대화로 주고받는다. 받으면 '받음'이 보낸 쪽에 돌아간다.
// 그룹: 만들 때 그룹 번호(8자리)가 생긴다. 비밀번호는 걸어도 되고 안 걸어도 된다.
//   · 열쇠 = PBKDF2(번호 + 비밀번호) — 번호만 알면(비밀번호 없는 그룹) 들어오고, 비밀번호가 있으면 둘 다 알아야 한다.
//   · 중계 주제 = 번호의 해시 — 번호 자체는 중계에 드러나지 않는다.
//   · 예전 팀 QR(#team=id.열쇠)도 그대로 들어온다.
// 통로: 모든 소식을 그룹 열쇠로 암호화(AES-GCM)해 앱 전용 중계(Cloudflare · worker/index.js)의 그룹 주제에 올린다 — 중계는 내용을 볼 수 없다.
//   (2026-12 까지는 공개 중계 ntfy.sh 였다 — ntfy.sh 가 다른 웹사이트에서 올리는 글을 막아 옮겼다. 주소 꼴은 같다)
//   받기는 실시간 연결(WebSocket)로, 안 되면 TEAM_POLL_MS 마다 읽는다. 큰 것(트랙)은 조각내 보낸다.
// 보내는 때(항공기): 공유를 켰을 때 — 30초마다, 또는 0.5NM 넘게 움직였을 때(10초에 한 번 넘지 않게).
//   앱 안 항공기 자리를 그대로 보낸다: GPS 가 켜져 있으면 위성 위치, 꺼져 있으면 모의 비행 · 지도에서 옮긴 자리.
//   어느 것인지(p: g · s · m)를 함께 실어, 모니터링 쪽이 '모의' · '수동' 위치를 GPS 위치로 잘못 보지 않게 한다.
//   지도에서 항공기를 끌어 옮기면 곧바로 보낸다. GPS 가 켜져 있으면 다음 위성 위치로 되돌아가므로, 'GPS 끄고 이 자리로'를 묻는다.
// 인터넷이 끊기거나 늦을 수 있다 — 참고용(보는 눈 · 무선 교신을 대신하지 않는다).
const TEAM_KEY = 'teamCfg', TEAM_MSG_KEY = 'teamMsgs', TEAM_SEND_MS = 30000, TEAM_MOVE_NM = 0.5, TEAM_MIN_MS = 10000, TEAM_POLL_MS = 20000, TEAM_OLD_MS = 120000, TEAM_GONE_MS = 600000;
const TEAM_HI_MS = 120000;           // 모니터링 쪽이 '보고 있음'을 알리는 간격
const TEAM_ES_IDLE_MS = 150000;      // 실시간 연결에서 이만큼 아무것도(앱이 TEAM_PING_MS 마다 묻는 'ping' 의 대답까지) 안 오면 조용히 끊긴 것으로 보고 다시 잇는다
const TEAM_PING_MS = 40000;          // 실시간 연결이 살아 있나 묻는 간격(중계가 깨지 않고 'pong' 으로 대답한다)
const TEAM_BACK_MS = 30 * 60e3;      // 그룹에 들어올 때 지난 소식을 얼마나 거슬러 읽나(중계는 12시간쯤 둔다)
const TEAM_MSG_MAX = 150, TEAM_TX_MAX = 300, TEAM_PT_MAX = 100, TEAM_TRK_MAX = 800, TEAM_PART = 3000, TEAM_PARTS_MAX = 24, TEAM_TRAIL_MAX = 120;
const TEAM_CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // I · O · 0 · 1 은 헷갈려 뺐다
const TEAM_QUICK = ['확인', '수신 양호', '임무 시작', '임무 종료', '귀환(RTB)'];
const TEAM_PT_FOLDER = '받은 포인트(위치 공유)', TEAM_TRK_FOLDER = '받은 트랙(위치 공유)';
const TEAM_GROUPS_KEY = 'teamGroups', TEAM_GROUPS_MAX = 20;   // 내 그룹 목록(이 기기에서 만들었거나 들어갔던 그룹)
const TEAM_LIST_MS = 10 * 60e3;     // '방 목록'에 올린 그룹 — 쓰는 동안 이만큼마다 중계에 아직 쓴다고 알린다(12시간 알리지 않으면 목록에서 빠진다)
// 사진 — 긴 변 · 목표 크기(넘으면 질을 낮추고 더 줄인다) · 받을 때 상한 · 중계가 파일을 두는 시간
const TEAM_IMG_SIDE = 1600, TEAM_IMG_GOAL = 450 * 1024, TEAM_IMG_MAXB = 2 * 1024 * 1024, TEAM_IMG_KEEP_MS = 3 * 3600e3;
const TEAM = { id: '', key: '', code: '', gname: '', pw: false, listed: false, listAt: 0, name: '', me: '', on: false, mon: false, view: true,
  members: new Map(), marks: new Map(), peers: new Map(), msgs: [], unread: 0, last: null, since: 0, err: '', layer: null, trailLayer: null, trails: new Map(),
  wasOn: false, seen: new Set(), parts: new Map(), es: null, esTopic: '', esOk: false, esFail: 0, esNext: 0, esAt: 0, esPing: 0, holdUntil: 0, hiAt: 0, ackQ: new Set(), ackT: 0 };
// 앱을 다시 열어도 위치 보내기는 저절로 켜지 않는다 — 지난번에 켜 두었으면 다시 켤지 묻는다(teamResumeAsk).
// 모니터링은 내 위치를 보내지 않으니 그대로 이어 간다.
(function teamLoad() {
  try {
    const c = appStore.get(TEAM_KEY, null);
    if (c && c.id && c.key) Object.assign(TEAM, { id: c.id, key: c.key, code: _teamCodeOk(c.code) ? c.code : '', gname: _teamCleanG(c.gname), pw: !!c.pw, listed: !!c.ls && _teamCodeOk(c.code),
      name: _teamClean(c.name), me: c.me || _syRand(6), on: false, wasOn: !!c.on, mon: !!c.mon, view: c.view !== false });
    const m = appStore.get(TEAM_MSG_KEY, null);
    if (m && m.id === TEAM.id && Array.isArray(m.list)) TEAM.msgs = m.list.filter(x => x && typeof x.id === 'string').slice(-TEAM_MSG_MAX);
    TEAM.unread = TEAM.msgs.filter(x => x.unread).length;
  } catch (e) { _swallow(e); }
})();
// 이름 · 호출부호 — 화면 글에 끼우기 전에 글자를 거른다(받은 것도 · 내 것도)
function _teamClean(v, n) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n || 16);
}
function _teamCleanG(v) { return _teamClean(v, 24); }   // 그룹 이름(위 teamLoad 가 먼저 부르므로 함수 선언으로)
// 메시지 글 — 줄바꿈은 두고 제어 글자는 뺀다(화면에는 escHtml 로 끼운다)
function _teamCleanTx(v) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEAM_TX_MAX);
}
const _teamIdOk = v => typeof v === 'string' && /^[\w-]{1,32}$/.test(v);
// 받은 소식의 이름 — 관리자 모드(a:1)로 보낸 것이면 앞에 🛡 (34-admin)
function _teamWhoName(o) { return (o && o.a === 1 ? '🛡 ' : '') + (_teamClean(o && o.n) || '?'); }
function _teamSave() {
  appStore.set(TEAM_KEY, { id: TEAM.id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, ls: TEAM.listed, name: TEAM.name, me: TEAM.me, on: TEAM.on, mon: TEAM.mon, view: TEAM.view });
  _teamGroupRemember();
}
// ── 내 그룹 목록 — 이 기기에서 만들었거나 들어갔던 그룹. 누르면 번호 · 비밀번호 없이 다시 들어간다 ──
// 비밀번호는 두지 않고 열쇠만 둔다(teamCfg 와 같다). 이 기기에만 — 동기화 · 백업에서 뺀다. 최근에 쓴 것부터 20개.
// 중계에는 그룹 목록이 없다(그룹은 번호를 아는 사람만 안다) — 남이 만든 그룹은 번호로 들어가야 목록에 생긴다.
function teamGroups() {
  try {
    const a = appStore.get(TEAM_GROUPS_KEY, []);
    if (!Array.isArray(a)) return [];
    return a.filter(g => g && typeof g.id === 'string' && /^[\w-]{1,32}$/.test(g.id) && typeof g.key === 'string' && /^[\w-]{40,48}$/.test(g.key))
      .map(g => ({ id: g.id, key: g.key, code: _teamCodeOk(g.code) ? g.code : '', gname: _teamCleanG(g.gname), pw: !!g.pw, ls: !!g.ls, t: Number.isFinite(g.t) ? g.t : 0 }))
      .slice(0, TEAM_GROUPS_MAX);
  } catch (e) { return []; }
}
function _teamGroupsSave(list) { appStore.set(TEAM_GROUPS_KEY, list.slice(0, TEAM_GROUPS_MAX)); }
function _teamGroupRemember() {
  if (!TEAM.id || !TEAM.key) return;
  const list = teamGroups().filter(g => g.id !== TEAM.id);
  list.unshift({ id: TEAM.id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: !!TEAM.pw, ls: !!TEAM.listed, t: Date.now() });
  _teamGroupsSave(list);
}
function _teamGName(g) { return g.gname || (g.code ? `그룹 ${teamCodeFmt(g.code)}` : '팀 QR 그룹'); }
function _teamSaveMsgs() {
  try { if (TEAM.id) appStore.setStr(TEAM_MSG_KEY, JSON.stringify({ id: TEAM.id, list: TEAM.msgs.slice(-TEAM_MSG_MAX) })); } catch (e) { _swallow(e); }
}
const teamTopic = () => 'navaid-team-' + TEAM.id.replace(/[^A-Za-z0-9_-]/g, '');
// 초대 주소 — 번호 그룹은 #grp=번호(비밀번호가 있으면 .p — 비밀번호는 주소에 넣지 않는다), 예전 팀은 #team=id.열쇠
function teamUrl() {
  const base = `${location.origin}${location.pathname}`;
  return TEAM.code ? `${base}#grp=${TEAM.code}${TEAM.pw ? '.p' : ''}` : `${base}#team=${TEAM.id}.${TEAM.key}`;
}
function teamCallsign() { return _teamClean(TEAM.name) || '이름 없음'; }
const teamCodeFmt = c => (c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c || '');
function teamGroupName() { return _teamGName(TEAM); }

// ── 그룹 번호 · 열쇠 ─────────────────────────────────────────────
function _teamCodeOk(c) { return typeof c === 'string' && c.length === 8 && [...c].every(ch => TEAM_CODE_ABC.includes(ch)); }
function teamCodeNorm(s) { return String(s || '').toUpperCase().replace(/[\s-]/g, ''); }
function _teamNewCode() { return [...crypto.getRandomValues(new Uint8Array(8))].map(b => TEAM_CODE_ABC[b & 31]).join(''); }
// 번호 → 중계 주제 id(해시) · 번호 + 비밀번호 → 열쇠(PBKDF2). 비밀번호가 다르면 같은 주제에서도 서로 읽지 못한다.
async function _teamDerive(code, pw) {
  const enc = new TextEncoder();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('skycompass-team-id|' + code)));
  const base = await crypto.subtle.importKey('raw', enc.encode(code + '|' + (pw || '')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('skycompass-team-key|' + code), iterations: 120000 }, base, 256);
  return { id: 'g' + b64Enc(h, true).slice(0, 15), key: b64Enc(new Uint8Array(bits), true) };
}
function _teamCryptoOk() {
  if (typeof crypto !== 'undefined' && crypto.subtle) return true;
  uiAlert('이 브라우저는 암호화를 지원하지 않아 위치 공유를 쓸 수 없습니다(https 로 열어 주세요).');
  return false;
}
// 그룹을 바꿀 때 — 받은 것 · 연결을 비운다
function _teamReset() {
  _teamLiveClose();
  TEAM.members.clear(); TEAM.peers.clear(); TEAM.parts.clear(); TEAM.seen.clear(); TEAM.trails.clear(); TEAM.ackQ.clear();
  TEAM.msgs = []; TEAM.unread = 0; TEAM.since = 0; TEAM.listAt = 0; TEAM.last = null; TEAM.err = ''; TEAM.esFail = 0; TEAM.esNext = 0; TEAM.hiAt = 0;
  appStore.del(TEAM_MSG_KEY);
  _teamImgGc(true);
  _teamDraw();
}

// ── 그룹 만들기 · 들어가기 · 나가기 ─────────────────────────────────
// 그룹 이름 · 비밀번호(없어도 된다) · 내 호출부호 · 방 목록에 올릴지. 돌려주는 값: 초대 주소
async function teamCreate(gname, pw, callsign, list) {
  if (!_teamCryptoOk()) return null;
  const code = _teamNewCode(), d = await _teamDerive(code, pw);
  _teamReset();
  Object.assign(TEAM, { id: d.id, key: d.key, code, gname: _teamCleanG(gname), pw: !!pw, listed: !!list, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - 60000 });
  if (callsign != null && _teamClean(callsign)) TEAM.name = _teamClean(callsign);
  _teamSave();
  _teamHello();
  _teamListPing(true);
  teamInviteOpen();
  _teamChanged();
  return teamUrl();
}
// 중계에 남아 있는 이 그룹 소식을 풀어 본다 — 비밀번호가 맞는지 · 그룹 이름
async function _teamProbe(d) {
  const r = { ok: 0, bad: 0, gn: '', net: true };
  try {
    const msgs = (await ntfyPoll(`navaid-team-${d.id}`, Date.now() - 12 * 3600e3)).slice(-40);
    for (const m of msgs) {
      if (m.event !== 'message' || !/^NXTEAM\|/.test(m.message || '')) continue;
      try { const o = await syncOpen(m.message.slice(7), d.key); r.ok++; if (o && typeof o.gn === 'string' && o.gn) r.gn = _teamCleanG(o.gn); } catch (e) { r.bad++; }
    }
  } catch (e) { r.net = false; }
  return r;
}
// 번호(+ 비밀번호)로 들어가기 — 지금 다른 그룹에 있으면 바꿀지 먼저 묻는다.
// room — '열린 방' 목록에서 골랐으면 그 방({ name }): 이름을 아직 모를 때 쓰고, 이 기기도 목록을 이어 알린다
async function teamJoinCode(code, pw, callsign, room) {
  code = teamCodeNorm(code);
  if (!_teamCodeOk(code)) { uiAlert('그룹 번호는 영문 · 숫자 8자리입니다(예: K7QM-2XPA).\nI · O · 0 · 1 은 쓰지 않습니다.'); return false; }
  if (!_teamCryptoOk()) return false;
  const d = await _teamDerive(code, pw);
  if (TEAM.id === d.id && TEAM.key === d.key) { teamOpen(); return true; }
  const pr = await _teamProbe(d);
  if (pr.bad && !pr.ok) {
    uiAlert(pw ? '비밀번호가 맞지 않습니다 — 그룹을 만든 사람에게 다시 확인해 주세요.' : '이 그룹은 비밀번호가 걸려 있습니다 — 비밀번호를 함께 넣어 주세요.');
    return false;
  }
  if (TEAM.id && !(await uiConfirm(`다른 그룹으로 바꿀까요?\n\n지금 그룹(${teamGroupName()}${TEAM.on ? ' · 위치 공유 중' : ''})에서 나가고 ${pr.gn ? `"${pr.gn}"` : '새'} 그룹에 들어갑니다.`, { okText: '그룹 바꾸기', cancelText: '그대로 두기' }))) return false;
  _teamReset();
  Object.assign(TEAM, { id: d.id, key: d.key, code, gname: pr.gn || _teamCleanG(room && room.name), pw: !!pw, listed: !!room, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
  if (callsign != null && _teamClean(callsign)) TEAM.name = _teamClean(callsign);
  _teamSave();
  _teamHello();
  uiToast(pr.ok ? `"${teamGroupName()}" 그룹에 들어왔습니다 — 항공기 · 모니터링을 고르세요`
    : pr.net ? '그룹에 들어왔습니다 — 아직 이 그룹의 소식이 없습니다(번호 · 비밀번호가 맞는지 만든 사람과 확인하세요)'
      : '그룹에 들어왔습니다 — 중계에 닿지 않아 번호 · 비밀번호를 확인하지 못했습니다', '', 9000);
  teamOpen();
  _teamChanged();
  return true;
}
// 내 그룹 목록에서 골라 들어가기 — 지금 다른 그룹에 있으면 바꿀지 먼저 묻는다
async function teamSwitch(id) {
  const g = teamGroups().find(x => x.id === id);
  if (!g) { uiToast('목록에 없는 그룹입니다', 'warn'); return false; }
  if (TEAM.id === g.id) { teamOpen(); return true; }
  if (TEAM.id && !(await uiConfirm(`"${_teamGName(g)}" 그룹으로 바꿀까요?\n\n지금 그룹(${teamGroupName()}${TEAM.on ? ' · 위치 공유 중' : TEAM.mon ? ' · 모니터링 중' : ''})에서 나갑니다. ` +
      "이 기기의 지금 그룹 대화 · 사진은 지워지고, 그룹은 '내 그룹' 목록에 남습니다.", { okText: '그룹 바꾸기', cancelText: '그대로 두기' }))) return false;
  _teamReset();
  Object.assign(TEAM, { id: g.id, key: g.key, code: g.code, gname: g.gname, pw: g.pw, listed: !!g.ls && !!g.code, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
  _teamSave();
  _teamHello();
  uiToast(`"${teamGroupName()}" 그룹에 들어왔습니다 — 항공기 · 모니터링을 고르세요`);
  teamOpen();
  _teamChanged();
  return true;
}
async function teamGroupForget(id) {
  const g = teamGroups().find(x => x.id === id);
  if (!g || g.id === TEAM.id) return false;
  if (!(await uiConfirm(`"${_teamGName(g)}"을(를) 내 그룹 목록에서 지울까요?\n다시 들어가려면 그룹 번호(와 비밀번호)를 넣어야 합니다.`, { okText: '목록에서 지우기', danger: true }))) return false;
  _teamGroupsSave(teamGroups().filter(x => x.id !== id));
  if (uiSheetIsOpen('team')) { if (_tmView === 'groups') teamGroupsOpen(); else if (_tmView === 'main') teamOpen(); }
  _teamHomeEnsure();
  return true;
}
// 예전 팀 QR · 링크(#team=id.열쇠)로 합류 — 지금 다른 팀에 있으면 바꿀지 먼저 묻는다(모르는 링크 하나로 팀이 바뀌지 않게)
async function teamJoin(param) {
  const m = /^([\w-]{8,20})\.([\w-]{40,48})$/.exec(String(param || '').trim());
  if (!m) { uiToast('팀 QR 이 아닙니다', 'warn'); return false; }
  if (TEAM.id === m[1] && TEAM.key === m[2]) { teamOpen(); return true; }
  if (TEAM.id && !(await uiConfirm(`다른 팀으로 바꿀까요?\n\n지금 팀(${TEAM.members.size ? `팀원 ${TEAM.members.size}명` : '받은 팀원 없음'}${TEAM.on ? ' · 위치 공유 중' : ''})에서 나가고 받은 팀 QR 의 팀에 들어갑니다. ` +
      '모르는 사람이 보낸 링크라면 바꾸지 마세요.', { okText: '팀 바꾸기', cancelText: '그대로 두기' }))) return false;
  _teamReset();
  Object.assign(TEAM, { id: m[1], key: m[2], code: '', gname: '', pw: false, listed: false, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
  _teamSave();
  uiToast('팀에 들어왔습니다 — "항공기"를 누르면 위치를 나눕니다');
  teamOpen();
  _teamChanged();
  return true;
}
// 초대 링크(#grp=번호 · #grp=번호.p) — 비밀번호가 있는 그룹이면 넣을 칸을 띄운다
async function teamJoinLink(param) {
  const m = /^([A-Za-z0-9-]{8,9})(\.p)?$/.exec(String(param || '').trim());
  if (!m) { uiToast('위치 공유 그룹 링크가 아닙니다', 'warn'); return false; }
  const code = teamCodeNorm(m[1]);
  if (m[2]) { teamJoinOpen(code); return false; }
  return teamJoinCode(code, '');
}
async function teamLeave() {
  if (!TEAM.id) return;
  if (!(await uiConfirm(`"${teamGroupName()}" 그룹에서 나갈까요?\n이 기기의 그룹 대화 · 사진은 지워집니다.\n그룹은 '내 그룹' 목록에 남아 누르면 번호 · 비밀번호 없이 다시 들어갑니다(목록에서도 지우려면 ✕).`, { okText: '나가기', danger: true }))) return;
  teamStop(true);
  _teamReset();
  Object.assign(TEAM, { id: '', key: '', code: '', gname: '', pw: false, listed: false, on: false, mon: false, wasOn: false });
  appStore.del(TEAM_KEY);
  _teamChanged();
  uiSheetClose('team');
}

// ── 열린 방 목록 — 만든 사람이 '방 목록에 올리기'를 고른 그룹만 ───────────────
// 중계에는 번호 · 이름 · 비밀번호가 있는지만 간다(위치 · 메시지는 언제나 그룹 열쇠로 암호화). 비밀번호 방은 목록에서
// 골라도 비밀번호를 알아야 읽는다. 그룹을 쓰는 동안 10분마다 알리고, 12시간 아무도 알리지 않으면 중계가 목록에서 뺀다.
const TEAM_ROOMS = () => SYNC_RELAY + 'v1/rooms';
async function teamRooms() {
  const r = await fetch(TEAM_ROOMS(), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), now = Number(j && j.now) || Math.floor(Date.now() / 1000);
  return (j && Array.isArray(j.rooms) ? j.rooms : []).filter(x => x && _teamCodeOk(x.code))
    .map(x => ({ code: x.code, name: _teamCleanG(x.name) || `그룹 ${teamCodeFmt(x.code)}`, lock: !!x.lock, ago: Math.max(0, now - (Number(x.seen) || now)) * 1000 }));
}
// 올리기 · 아직 쓴다고 알리기 — 몸통은 글(text/plain)로 보내 미리 묻기(CORS preflight) 없이
function _teamListPing(force) {
  if (!TEAM.listed || !TEAM.code) return Promise.resolve(false);
  const now = Date.now();
  if (!force && now - TEAM.listAt < TEAM_LIST_MS) return Promise.resolve(false);
  TEAM.listAt = now;
  return fetch(TEAM_ROOMS(), { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ code: TEAM.code, name: teamGroupName(), lock: !!TEAM.pw }) })
    .then(r => r.ok, () => false);
}
async function teamListToggle() {
  if (!TEAM.code) return false;
  if (TEAM.listed) {
    if (!(await uiConfirm(`"${teamGroupName()}"을(를) 방 목록에서 내릴까요?\n그룹은 그대로이고, 번호 · QR 로는 계속 들어옵니다.`, { okText: '목록에서 내리기' }))) return true;
    TEAM.listed = false; TEAM.listAt = 0;
    _teamSave();
    fetch(`${TEAM_ROOMS()}?code=${TEAM.code}`, { method: 'DELETE' }).catch(_swallow);
    uiToast('방 목록에서 내렸습니다 — 번호 · QR 로는 계속 들어옵니다');
  } else {
    if (!(await uiConfirm(`"${teamGroupName()}"을(를) 방 목록에 올릴까요?\n\n앱을 쓰는 누구나 '열린 방'에서 이 방의 이름 · 번호를 봅니다. ` +
        (TEAM.pw ? '들어오려면 비밀번호가 있어야 합니다.' : '비밀번호가 없어 누구나 들어와 위치 · 메시지를 봅니다.'), { okText: '목록에 올리기' }))) return false;
    TEAM.listed = true;
    _teamSave();
    uiToast(await _teamListPing(true) ? "방 목록에 올렸습니다 — '열린 방'에 뜹니다" : '방 목록에 올리지 못했습니다 — 인터넷이 닿으면 다시 알립니다', '', 6000);
  }
  if (uiSheetIsOpen('team') && _tmView === 'main') teamOpen();
  return TEAM.listed;
}

// ── 역할 — 항공기(내 위치 보내기) · 모니터링 ──────────────────────────
async function teamStart() {
  if (!TEAM.id) return false;
  if (!(await uiConfirm(`항공기로 위치 공유를 켤까요?\n\n"${teamGroupName()}" 그룹에 내 위치 · 고도 · 속도 · 방향과 호출부호(${teamCallsign()})를 보냅니다.\n` +
      '30초마다 또는 0.5NM 넘게 움직일 때 암호화해 앱 전용 중계로 보냅니다. 중계는 내용을 볼 수 없습니다.\n' +
      'GPS 가 켜져 있으면 위성 위치를, 꺼져 있으면 모의 비행 · 지도에서 옮긴 자리를 보냅니다(모니터링에는 "모의" · "수동"으로 표시).\n' +
      '같은 그룹에서 위치를 보내는 다른 항공기도 내 지도에 보입니다.\n끄면 바로 멈춥니다.', { okText: '켜기' }))) return false;
  _teamOn();
  return true;
}
function _teamOn() {
  TEAM.on = true; TEAM.mon = false; TEAM.wasOn = false; TEAM.since = TEAM.since || Date.now() - 60000; TEAM.last = null;
  _teamSave();
  teamTick();
  _teamChanged();
}
function teamStop(quiet) {
  TEAM.on = false; TEAM.wasOn = false;
  _teamSave();
  if (!quiet) uiToast('위치 공유를 껐습니다');
  _teamChanged();
}
// 모니터링 — 내 위치는 보내지 않고 그룹 항공기를 지도에 본다 · 항공기에 Push
function teamMonitorStart() {
  if (!TEAM.id) return false;
  const was = TEAM.on;
  Object.assign(TEAM, { mon: true, on: false, wasOn: false, view: true, hiAt: 0 });
  TEAM.since = TEAM.since || Date.now() - TEAM_BACK_MS;
  _teamSave();
  if (was) uiToast('항공기 위치 보내기를 끄고 모니터링으로 바꿨습니다');
  teamTick();
  _teamChanged();
  return true;
}
function teamMonitorStop() {
  TEAM.mon = false;
  _teamSave();
  uiToast('모니터링을 껐습니다');
  _teamChanged();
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
  const v = await uiPrompt('그룹에 보일 호출부호 · 이름', TEAM.name || '');
  if (v === null) return;
  TEAM.name = _teamClean(v);
  _teamSave();
  teamOpen();
}

// ══════════════════════════════════════════════════════════════════
//  보내기
// ══════════════════════════════════════════════════════════════════
// 소식 하나를 그룹 열쇠로 봉해 올린다. 큰 것은 조각('NXTEAMP|묶음|i|n|조각')으로.
function _teamPostRaw(body) { return ntfyPost(teamTopic(), body); }
async function _teamPost(obj) {
  if (!TEAM.id || navigator.onLine === false) return false;
  const o = Object.assign({ m: TEAM.me, n: teamCallsign(), r: TEAM.mon ? 'mon' : 'ac' }, obj);
  if (TEAM.gname) o.gn = TEAM.gname;
  if (typeof admIsOn === 'function' && admIsOn()) o.a = 1;   // 관리자 모드(34-admin) — 받는 쪽에 이름 앞 🛡
  try {
    const sealed = await syncSeal(o, TEAM.key);
    if (sealed.length <= TEAM_PART) await _teamPostRaw('NXTEAM|' + sealed);
    else {
      const n = Math.ceil(sealed.length / TEAM_PART);
      if (n > TEAM_PARTS_MAX) throw new Error('too big');
      const pid = _syRand(6);
      for (let i = 0; i < n; i++) await _teamPostRaw(`NXTEAMP|${pid}|${i}|${n}|${sealed.slice(i * TEAM_PART, (i + 1) * TEAM_PART)}`);
    }
    TEAM.err = '';
    return true;
  } catch (e) { TEAM.err = e && e.message === 'too big' ? '너무 커서 보내지 못함' : '중계에 닿지 못함'; return false; }
}
// 들어왔음 · 모니터링 중을 알린다(이름 · 역할) — 그룹 이름도 함께 실려 새로 든 사람이 안다
function _teamHello() { TEAM.hiAt = Date.now(); return _teamPost({ ty: 'hi', t: Date.now() }).catch(_swallow); }
// 지금 항공기 자리가 어디서 왔나 — g: GPS · s: 모의 비행(시뮬레이터) · m: 손으로(지도에서 옮김 · 그 자리에 둠)
function teamPosSrc() {
  if (typeof gpsMode !== 'undefined' && gpsMode) return 'g';
  return S.running ? 's' : 'm';
}
const TEAM_SRC_TXT = { g: 'GPS', s: '모의 비행', m: '수동(지도에서 옮김)' };
async function teamSend(force) {
  if (!TEAM.on || !TEAM.id || navigator.onLine === false) return false;
  if (!Number.isFinite(S.lat) || !Number.isFinite(S.lon)) return false;
  const now = Date.now(), L0 = TEAM.last;
  // 끄는 중 · GPS 가 켜진 채 놓은 직후(다음 위성 위치가 오기 전)의 자리는 'GPS' 로 보내지 않는다
  if (!force && ((typeof acDragging !== 'undefined' && acDragging) || now < TEAM.holdUntil)) return false;
  const moved = L0 ? distance(L0.lat, L0.lon, S.lat, S.lon) : Infinity;
  if (!force && L0 && (now - L0.t < TEAM_MIN_MS || (now - L0.t < TEAM_SEND_MS && moved < TEAM_MOVE_NM))) return false;
  const msg = { m: TEAM.me, n: teamCallsign(), la: +S.lat.toFixed(5), lo: +S.lon.toFixed(5), a: Math.round(S.alt || 0), g: Math.round(S.spd || 0), k: Math.round(S.hdg || 0), p: teamPosSrc(), t: now };
  TEAM.last = { lat: S.lat, lon: S.lon, t: now };
  return _teamPost(msg);
}
// 지도에서 항공기를 끌어 옮겼을 때 — 곧바로(1.5초 모아) 보낸다.
// GPS 가 켜져 있으면 3초 안에 위성 위치로 되돌아가므로, GPS 를 끄고 옮긴 자리를 쓸지 묻는다.
let _teamMoveT = 0;
function _teamSendSoon() {
  clearTimeout(_teamMoveT);
  _teamMoveT = setTimeout(() => { _teamMoveT = 0; if (TEAM.on) teamSend(true).catch(_swallow); }, 1500);
}
function teamMovedByHand(lat, lon) {
  if (!TEAM.on || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (typeof gpsMode !== 'undefined' && gpsMode) {
    TEAM.holdUntil = Date.now() + 5000;
    uiToast('GPS 가 켜져 있어 항공기가 곧 위성 위치로 돌아갑니다 — 그룹에도 위성 위치가 갑니다', '', 10000,
      { action: { label: 'GPS 끄고 이 자리로', fn: () => teamUseHandPos(lat, lon) } });
    return false;
  }
  _teamSendSoon();
  return true;
}
// GPS 를 끄고 옮긴 자리에 항공기를 둔다 — 그 자리를 '수동' 위치로 곧바로 보낸다
function teamUseHandPos(lat, lon) {
  try { if (typeof gpsMode !== 'undefined' && gpsMode) stopGPS(); } catch (e) { _swallow(e); }
  S.lat = lat; S.lon = lon; S.trail = [];
  try { updateTrail(); updateNav(); updateAcOnMap(); } catch (e) { _swallow(e); }
  uiToast('GPS 를 끄고 옮긴 자리를 그룹에 보냅니다(수동 위치) — GPS 를 다시 켜면 위성 위치로 돌아갑니다');
  if (TEAM.on) teamSend(true).catch(_swallow);
}
// 놓은 자리는 끄는 동안 적어 둔다 — 놓는 순간 다른 처리(GPS 위치 반영)가 표식을 먼저 옮길 수 있다
let _teamDragLL = null;
try {
  acMarker.on('drag', e => { const ll = e.latlng || acMarker.getLatLng(); _teamDragLL = { lat: ll.lat, lon: ll.lng }; });
  acMarker.on('dragend', () => { const ll = _teamDragLL; _teamDragLL = null; if (ll) teamMovedByHand(ll.lat, ll.lon); });
} catch (e) { _swallow(e); }
// 대화 · Push — 화면에 먼저 넣고(보내는 중) 보낸 뒤 결과를 고친다
async function _teamSendItem(it) {
  it.st = 'send';
  TEAM.msgs.push(it); _teamTrimMsgs(); _teamSaveMsgs(); _teamChanged('msg');
  const body = { ty: it.ty, id: it.id, to: it.to, t: it.t };
  if (it.tx) body.tx = it.tx;
  if (it.nm) body.nm = it.nm;
  if (it.pts) body.pts = it.pts;
  const ok = it.ty === 'img' ? await _teamImgPost(it) : await _teamPost(body);
  it.st = ok ? 'sent' : 'fail';
  _teamSaveMsgs(); _teamChanged('msg');
  if (!ok) uiToast(`보내지 못했습니다 — ${TEAM.err || '중계에 닿지 못함'}`, 'warn');
  return ok;
}
function _teamItem(ty, to) {
  return { id: _syRand(6), ty, from: TEAM.me, n: teamCallsign(), r: TEAM.mon ? 'mon' : 'ac', to: (to || []).filter(_teamIdOk).slice(0, 20), t: Date.now(), mine: true, acks: [] };
}
async function teamMsgSend(text, to) {
  const tx = _teamCleanTx(text);
  if (!TEAM.id || !tx) return false;
  return _teamSendItem(Object.assign(_teamItem('msg', to), { tx }));
}
// 포인트 [{name, lat, lon}] → 받는 항공기(비우면 모두)
async function teamPushPoints(pts, to, nm) {
  const list = (pts || []).map(p => ({ n: _teamClean(p.name, 24) || 'PT', la: +(+p.lat).toFixed(6), lo: +(+p.lon).toFixed(6) }))
    .filter(p => Number.isFinite(p.la) && Number.isFinite(p.lo) && Math.abs(p.la) <= 90 && Math.abs(p.lo) <= 180);
  if (!TEAM.id || !list.length) return false;
  if (list.length > TEAM_PT_MAX) { uiAlert(`포인트는 한 번에 ${TEAM_PT_MAX}개까지 보냅니다(${list.length}개를 골랐습니다).`); return false; }
  return _teamSendItem(Object.assign(_teamItem('pt', to), { nm: _teamClean(nm, 24) || (list.length === 1 ? list[0].n : `포인트 ${list.length}개`), pts: list }));
}
// 트랙 {name, pts:[{lat, lon, altM}]} — 점이 많으면 모양을 지키며 줄인다(Douglas–Peucker)
async function teamPushTrack(trk, to) {
  let pts = ((trk && trk.pts) || []).filter(p => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
  if (!TEAM.id || pts.length < 2) return false;
  if (pts.length > TEAM_TRK_MAX) {
    let tol = 0.01; let out = trackSimplify(pts, tol);
    while (out.length > TEAM_TRK_MAX && tol < 50) { tol *= 1.6; out = trackSimplify(pts, tol); }
    pts = out;
  }
  if (pts.length > TEAM_TRK_MAX) pts = pts.filter((_, i) => i % Math.ceil(pts.length / TEAM_TRK_MAX) === 0 || i === pts.length - 1);
  const w = pts.map(p => { const a = [+(+p.lat).toFixed(5), +(+p.lon).toFixed(5)]; if (Number.isFinite(+p.altM) && p.altM != null) a.push(Math.round(p.altM)); return a; });
  return _teamSendItem(Object.assign(_teamItem('trk', to), { nm: _teamClean(trk.name, 24) || '트랙', pts: w }));
}
async function teamMsgRetry(id) {
  const i = TEAM.msgs.findIndex(x => x.id === id && x.mine && x.st === 'fail');
  if (i < 0) return false;
  const it = TEAM.msgs.splice(i, 1)[0];
  it.t = Date.now();
  return _teamSendItem(it);
}
function _teamTrimMsgs() { if (TEAM.msgs.length > TEAM_MSG_MAX) TEAM.msgs = TEAM.msgs.slice(-TEAM_MSG_MAX); }

// ══════════════════════════════════════════════════════════════════
//  받기
// ══════════════════════════════════════════════════════════════════
// 중계 소식 하나({id, time, event, message}) — 실시간 연결 · 읽기가 같은 길을 쓴다. 돌려주는 값: 무엇이 바뀌었나('pos' · 'msg' · …) 또는 ''
async function _teamIngest(m) {
  if (!m || m.event !== 'message' || typeof m.message !== 'string') return '';
  if (m.id) {
    if (TEAM.seen.has(m.id)) return '';
    TEAM.seen.add(m.id);
    if (TEAM.seen.size > 1500) TEAM.seen = new Set([...TEAM.seen].slice(-800));
  }
  if (m.time) TEAM.since = Math.max(TEAM.since, m.time * 1000 - 1000);
  let sealed = null;
  if (/^NXTEAM\|/.test(m.message)) sealed = m.message.slice(7);
  else {
    const p = /^NXTEAMP\|([\w-]{4,16})\|(\d{1,3})\|(\d{1,3})\|([\w-]{1,3200})$/.exec(m.message);
    if (!p) return '';
    sealed = _teamPart(p[1], +p[2], +p[3], p[4]);
    if (!sealed) return '';
  }
  let o;
  const key = TEAM.key;
  try { o = await syncOpen(sealed, key); } catch (e) { return ''; }   // 다른 열쇠 · 상한 글은 건너뛴다
  if (TEAM.key !== key) return '';                     // 푸는 사이 그룹을 바꿨다 — 지난 그룹 소식을 새 그룹에 넣지 않는다
  return teamHandle(o, m.attachment);
}
function _teamPart(pid, i, n, chunk) {
  if (!(n >= 1 && n <= TEAM_PARTS_MAX && i < n)) return null;
  let e = TEAM.parts.get(pid);
  if (!e) { e = { n, got: new Array(n), k: 0, t: Date.now() }; TEAM.parts.set(pid, e); }
  if (e.n !== n) return null;
  if (e.got[i] == null) { e.got[i] = chunk; e.k++; }
  if (e.k < n) return null;
  TEAM.parts.delete(pid);
  return e.got.join('');
}
// 묻는 중이면 또 묻지 않는다 — 중계가 느릴 때 같은 소식을 겹쳐 받아 쌓이지 않게
let _teamPolling = false;
async function teamPoll() {
  if (!TEAM.id || navigator.onLine === false || _teamPolling) return 0;
  let n = 0, kinds = new Set();
  const topic = teamTopic();
  _teamPolling = true;
  try {
    const msgs = await ntfyPoll(topic, TEAM.since || Date.now() - TEAM_BACK_MS);
    if (teamTopic() !== topic) return 0;               // 받는 사이 그룹을 바꿨다 — 지난 그룹 것은 버린다
    for (const m of msgs) {
      if (teamTopic() !== topic) break;
      try { const k = await _teamIngest(m); if (k) { n++; kinds.add(k); } } catch (e) { _swallow(e); }
    }
    TEAM.err = '';
  } catch (e) { TEAM.err = e && e.name === 'AbortError' ? '중계가 대답하지 않음(시간 초과)' : '중계에 닿지 못함'; }
  finally { _teamPolling = false; }
  _teamDraw();
  if (kinds.size) _teamChanged([...kinds].join(','));
  return n;
}
// 풀린 소식 — 값은 하나하나 거른다(화면 글 · SVG 에 끼워지므로). 내가 보낸 것은 건너뛴다.
function teamHandle(o, att) {
  if (!o || typeof o !== 'object' || !_teamIdOk(o.m) || o.m === TEAM.me) return '';
  if (typeof o.gn === 'string' && o.gn && !TEAM.gname) { TEAM.gname = _teamCleanG(o.gn); _teamSave(); }
  const now = Date.now(), t = Math.min(Number.isFinite(o.t) ? o.t : now, now);
  if (o.r === 'ac' || o.r === 'mon') {
    const p = TEAM.peers.get(o.m);
    if (!p || p.t <= t) TEAM.peers.set(o.m, { name: _teamWhoName(o), r: o.r, t });
  }
  // 모니터링으로 바꾼 기기 — 항공기였을 때 남은 자리 · 지나온 길을 지운다(모니터링은 위치가 없다)
  if (o.r === 'mon') { const mm = TEAM.members.get(o.m); if (mm && mm.t <= t) { TEAM.members.delete(o.m); TEAM.trails.delete(o.m); _teamDraw(); } }
  if (o.ty == null) return teamReceive(o) ? 'pos' : '';
  if (o.ty === 'hi') return 'hi';
  if (o.ty === 'ack') return _teamGotAck(o) ? 'ack' : '';
  if (o.ty === 'msg' || o.ty === 'pt' || o.ty === 'trk' || o.ty === 'img') return _teamGotItem(o, att) ? 'msg' : '';
  return '';
}
// 받은 위치 — 칸이 하나라도 수가 아니거나 범위 밖이면 그 소식은 버린다. 시각은 지금보다 뒤일 수 없다.
function teamReceive(p) {
  if (!p || typeof p !== 'object' || typeof p.m !== 'string' || !/^[\w-]{1,32}$/.test(p.m) || p.m === TEAM.me) return false;
  if (p.r === 'mon') return false;                       // 모니터링은 위치를 보내지 않는다 — 혹시 와도 지도에 두지 않는다
  const f = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const la = f(p.la), lo = f(p.lo), a = f(p.a), g = f(p.g), k = f(p.k), t0 = f(p.t);
  if (![la, lo, a, g, k, t0].every(Number.isFinite)) return false;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180 || a < -2000 || a > 60000 || g < 0 || g > 2000) return false;
  const now = Date.now(), t = Math.min(t0, now);
  if (now - t > TEAM_GONE_MS) return false;
  const old = TEAM.members.get(p.m);
  if (old && old.t >= t) return false;
  const src = p.p === 's' || p.p === 'm' ? p.p : 'g';     // 예전 소식(p 없음)은 GPS 일 때만 보냈다
  TEAM.members.set(p.m, { name: _teamWhoName(p), lat: la, lon: lo, alt: Math.round(a), gs: Math.round(g), trk: ((Math.round(k) % 360) + 360) % 360, src, t });
  // 지나온 길(모니터링 지도에 선으로)
  const tr = TEAM.trails.get(p.m) || [];
  const L0 = tr[tr.length - 1];
  if (!L0 || distance(L0[0], L0[1], la, lo) > 0.02) tr.push([la, lo]);
  if (tr.length > TEAM_TRAIL_MAX) tr.splice(0, tr.length - TEAM_TRAIL_MAX);
  TEAM.trails.set(p.m, tr);
  return true;
}
// 받은 메시지 · 포인트 · 트랙 · 사진(att: 중계가 붙인 파일 — 주소 · 크기 · 지울 시각)
function _teamGotItem(o, att) {
  if (typeof o.id !== 'string' || !/^[\w-]{4,16}$/.test(o.id)) return false;
  if (TEAM.msgs.some(x => x.id === o.id)) return false;
  const to = Array.isArray(o.to) ? o.to.filter(_teamIdOk).slice(0, 20) : [];
  const forMe = !to.length || to.includes(TEAM.me);
  if (!forMe && !TEAM.mon) return false;            // 다른 항공기에게 간 것은 항공기 화면에 두지 않는다(모니터링은 모두 본다)
  const now = Date.now(), t = Math.min(Number.isFinite(o.t) ? o.t : now, now);
  const it = { id: o.id, ty: o.ty, from: o.m, n: _teamWhoName(o), r: o.r === 'mon' ? 'mon' : 'ac', to, t, forMe };
  if (o.ty === 'msg') {
    it.tx = _teamCleanTx(o.tx);
    if (!it.tx) return false;
  } else if (o.ty === 'pt') {
    if (!Array.isArray(o.pts)) return false;
    it.pts = o.pts.slice(0, TEAM_PT_MAX).map(p => p && typeof p === 'object' ? { n: _teamClean(p.n, 24) || 'PT', la: +p.la, lo: +p.lo } : null)
      .filter(p => p && Number.isFinite(p.la) && Number.isFinite(p.lo) && Math.abs(p.la) <= 90 && Math.abs(p.lo) <= 180);
    if (!it.pts.length) return false;
    it.nm = _teamClean(o.nm, 24) || `포인트 ${it.pts.length}개`;
  } else if (o.ty === 'trk') {
    if (!Array.isArray(o.pts)) return false;
    it.pts = o.pts.slice(0, TEAM_TRK_MAX).map(a => Array.isArray(a) && a.length >= 2 ? (Number.isFinite(a[2]) ? [+a[0], +a[1], Math.round(a[2])] : [+a[0], +a[1]]) : null)
      .filter(a => a && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Math.abs(a[0]) <= 90 && Math.abs(a[1]) <= 180);
    if (it.pts.length < 2) return false;
    it.nm = _teamClean(o.nm, 24) || '트랙';
  } else if (o.ty === 'img') {
    // 사진 — 파일은 이 그룹의 중계 주소(중계/주제/file/…)만 받는다. 열쇠로 풀리는지는 내려받을 때 본다(이 소식의 id 에 묶여 있다)
    const url = att && typeof att.url === 'string' ? att.url : '', sz = att ? Number(att.size) : 0;
    if (!_teamImgUrlOk(url) || !(sz > 0 && sz <= TEAM_IMG_MAXB)) return false;
    const dim = v => (Number.isInteger(v) && v > 0 && v <= 8192 ? v : 0);
    it.url = url; it.sz = sz; it.w = dim(o.w); it.h = dim(o.h); it.img = 'wait';
    it.exp = Number.isFinite(att.expires) && att.expires > 0 ? att.expires * 1000 : t + TEAM_IMG_KEEP_MS;
    const cap = _teamCleanTx(o.tx); if (cap) it.tx = cap;
  } else return false;
  const fresh = now - t < 2 * 60e3;
  const chatOpen = uiSheetIsOpen('teammsg');
  if (forMe && !chatOpen) { it.unread = true; TEAM.unread++; }
  TEAM.msgs.push(it); TEAM.msgs.sort((a, b) => a.t - b.t); _teamTrimMsgs();
  if (forMe && (it.ty === 'pt' || it.ty === 'trk')) it.saved = _teamImport(it);
  _teamSaveMsgs();
  if (it.ty === 'img') _teamImgQueue(it.id);
  if (forMe && now - t < TEAM_BACK_MS) _teamAckLater(it.id);
  if (forMe && fresh) _teamNotify(it);
  return true;
}
// 받은 포인트 · 트랙은 포인트 · 트랙 폴더('받은 …')에 넣고 지도에 바로 보인다
function _teamImport(it) {
  try {
    if (it.ty === 'pt') {
      let fi = tpFolders().findIndex(f => f.name === TEAM_PT_FOLDER);
      if (fi < 0) fi = tpFolderCreate(TEAM_PT_FOLDER);
      it.pts.forEach(p => tpSavePointTo(fi, { name: p.n, lat: p.la, lon: p.lo }));
      return TEAM_PT_FOLDER;
    }
    if (it.ty === 'trk') {
      const f = tpTrkFolders();
      let fd = f.find(x => x.name === TEAM_TRK_FOLDER);
      if (!fd) { fd = { name: TEAM_TRK_FOLDER, st: Object.assign({}, TRK_DEFAULT_ST, { color: '#e040fb', arrows: true }), trks: [] }; f.push(fd); }
      fd.trks.push({ name: `${it.nm} · ${it.n}`, show: true, pts: it.pts.map((a, k) => {
        const p = { ident: k === 0 ? 'S' : k === it.pts.length - 1 ? 'E' : 'T' + k, lat: a[0], lon: a[1] };
        if (a.length > 2) p.altM = a[2];
        return p;
      }) });
      _tpSave('tpTrkFolders', f);
      try { tpRenderTracks(); } catch (e) { _swallow(e); }
      return TEAM_TRK_FOLDER;
    }
  } catch (e) { _swallow(e); }
  return '';
}
function _teamNotify(it) {
  try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) { _swallow(e); }
  const who = `${it.r === 'mon' ? '🖥 ' : ''}${it.n}`;
  if (it.ty === 'msg') uiToast(`💬 ${who}: ${it.tx}`, '', 12000, { action: { label: '답장', fn: () => teamChatOpen() } });
  else if (it.ty === 'img') uiToast(`📷 ${who}: 사진${it.tx ? ` — ${it.tx}` : ''}`, '', 12000, { action: { label: '보기', fn: () => teamChatOpen() } });
  else uiToast(`📥 ${who} — ${it.ty === 'pt' ? `포인트 ${it.pts.length}개` : '트랙'} "${it.nm}"`, '', 12000, { action: { label: '지도에서 보기', fn: () => teamItemShow(it.id) } });
}
// 받음 — 2초 모아 한 번에(중계 한도)
function _teamAckLater(id) {
  TEAM.ackQ.add(id);
  if (TEAM.ackT) return;
  TEAM.ackT = setTimeout(() => {
    TEAM.ackT = 0;
    const re = [...TEAM.ackQ].slice(0, 30); TEAM.ackQ.clear();
    if (re.length) _teamPost({ ty: 'ack', re, t: Date.now() }).catch(_swallow);
  }, 2000);
}
function _teamGotAck(o) {
  if (!Array.isArray(o.re)) return false;
  const nm = _teamWhoName(o);
  let ch = false;
  o.re.slice(0, 30).forEach(id => {
    const it = TEAM.msgs.find(x => x.id === id && x.mine);
    if (it && !(it.acks || []).some(a => a.m === o.m)) { (it.acks = it.acks || []).push({ m: o.m, n: nm }); ch = true; }
  });
  if (ch) _teamSaveMsgs();
  return ch;
}

// ── 실시간 연결(WebSocket) — 끊기면 3초 · 6초 · … 3분 뒤 다시. 안 되는 동안은 읽기(teamPoll)로 ──
// 중계는 연결하자마자 since 뒤의 지난 글을 먼저 보내고, 그 뒤로 올라오는 글을 그때그때 보낸다.
function _teamWantRead() { return !!TEAM.id && (TEAM.on || TEAM.mon || (TEAM.view && !appHidden())); }
function _teamLiveClose() {
  const es = TEAM.es;
  TEAM.es = null; TEAM.esOk = false; TEAM.esTopic = '';
  if (es) { try { es.onopen = es.onmessage = es.onerror = es.onclose = null; es.close(); } catch (e) { _swallow(e); } }
}
function _teamLive(want) {
  if (!want || typeof WebSocket === 'undefined' || navigator.onLine === false) { _teamLiveClose(); return; }
  const topic = teamTopic();
  if (TEAM.es && TEAM.esTopic === topic) return;
  _teamLiveClose();
  if (Date.now() < TEAM.esNext) return;
  let es;
  try { es = new WebSocket(`${SYNC_RELAY.replace(/^http/, 'ws')}${topic}/ws?since=${Math.floor((TEAM.since || Date.now() - TEAM_BACK_MS) / 1000)}`); } catch (e) { return; }
  TEAM.es = es; TEAM.esTopic = topic; TEAM.esAt = TEAM.esPing = Date.now();
  es.onopen = () => { if (TEAM.es === es) { TEAM.esOk = true; TEAM.esAt = Date.now(); TEAM.err = ''; } };
  es.onmessage = ev => {
    if (TEAM.es !== es) return;
    TEAM.esAt = Date.now();
    if (typeof ev.data !== 'string' || ev.data === 'pong') return;   // 살아 있음 대답
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (!m || m.event !== 'message') return;                           // 'open' 알림
    TEAM.esFail = 0;
    _teamIngest(m).then(k => { if (k) { if (k === 'pos') _teamDraw(); _teamChanged(k); } }).catch(_swallow);
  };
  // 오류 뒤에는 닫힘도 온다 — 처음 한 번만 센다(TEAM.es 가 바뀌면 둘째는 건너뛴다)
  es.onerror = es.onclose = () => {
    if (TEAM.es !== es) return;
    _teamLiveClose();
    TEAM.esFail = Math.min(TEAM.esFail + 1, 7);
    const wait = 3000 * 2 ** (TEAM.esFail - 1);
    TEAM.esNext = Date.now() + wait;
    setTimeout(() => { try { _teamLive(_teamWantRead()); } catch (e) { _swallow(e); } }, wait + 50);
  };
}
// 살아 있나 묻기 — 중계는 'pong' 으로 대답한다(대답도 esAt 을 새로 한다)
function _teamLivePing(now) {
  const es = TEAM.es;
  if (!es || !TEAM.esOk || now - TEAM.esPing < TEAM_PING_MS || typeof es.send !== 'function') return;
  TEAM.esPing = now;
  try { es.send('ping'); } catch (e) { _swallow(e); }
}

let _teamPollAt = 0;
// 보내기는 공유를 켰을 때만. 읽기는 공유 · 모니터링 중이거나, '항공기 위치 보기'가 켜져 있고 화면이 보일 때
function teamTick() {
  if (!TEAM.id) { _teamLiveClose(); return; }
  if (TEAM.on) teamSend().catch(_swallow);
  if (TEAM.mon && Date.now() - TEAM.hiAt >= TEAM_HI_MS) _teamHello();
  const now = Date.now();
  TEAM.parts.forEach((e, k) => { if (now - e.t > 10 * 60e3) TEAM.parts.delete(k); });
  const read = _teamWantRead();
  // 열린 채 조용한 연결(망이 바뀌어 끊겼는데 오류가 안 오는 경우) — 닫고 다시 잇는다. 그 사이는 읽기로.
  if (TEAM.es && TEAM.esOk && now - TEAM.esAt > TEAM_ES_IDLE_MS) _teamLiveClose();
  _teamLive(read);
  _teamLivePing(now);
  if (read) _teamListPing();
  if (typeof teamEscrow === 'function') teamEscrow().catch(_swallow);   // 관리자에게 그룹 열쇠 맡기기(34-admin · 하루 한 번)
  if (read && !TEAM.esOk && now - _teamPollAt >= TEAM_POLL_MS - 500) { _teamPollAt = now; teamPoll().catch(_swallow); }
}
function teamViewToggle() {
  TEAM.view = !TEAM.view;
  _teamSave();
  if (!TEAM.view && !TEAM.on && !TEAM.mon) { TEAM.members.clear(); _teamDraw(); _teamLiveClose(); }
  if (uiSheetIsOpen('team')) teamOpen();
  return TEAM.view;
}
appEvery('team', 10000, teamTick);
document.addEventListener('visibilitychange', () => { try { if (TEAM.id) teamTick(); } catch (e) { _swallow(e); } });

// ══════════════════════════════════════════════════════════════════
//  지도
// ══════════════════════════════════════════════════════════════════
// 항공기마다 표지 하나를 두고 자리 · 모양 · 설명만 고친다(20-traffic 과 같은 방식). 5초마다 통째로 새로
// 만들면 열어 둔 설명창이 닫혔다. 지나온 길은 따로 둔 층에 선으로.
const _teamN = v => (Number.isFinite(+v) ? +v : 0);
function _teamIconSig(m, old) { return `${Math.round(_teamN(m.trk))}|${old ? Math.round((Date.now() - m.t) / 60000) : -1}|${m.name}|${m.src}`; }
const _teamSrcTag = m => (m.src === 's' ? '모의' : m.src === 'm' ? '수동' : '');
function _teamIcon(m, old) {
  const col = old ? '#8a94a0' : '#e040fb';
  return L.divIcon({ className: 'team-ic', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<svg viewBox="0 0 24 24" width="22" height="22" style="transform:rotate(${Math.round(_teamN(m.trk))}deg)"><path d="M12 2l5 18-5-4-5 4z" fill="${col}" stroke="#fff" stroke-width="1.2"/></svg>` +
      `<span class="team-l" style="color:${col}">${escHtml(m.name)}${_teamSrcTag(m) ? ` · ${_teamSrcTag(m)}` : ''}${old ? ` · ${Math.round((Date.now() - m.t) / 60000)}분 전` : ''}</span>` });
}
function _teamPopup(m, now, id) {
  const d = distance(S.lat, S.lon, m.lat, m.lon), brg = bearing(S.lat, S.lon, m.lat, m.lon), dAlt = Math.round(_teamN(m.alt) - (S.alt || 0));
  return `<b>${escHtml(m.name)}</b> · 그룹 항공기<br>${Math.round(_teamN(m.alt)).toLocaleString()}ft · ${Math.round(_teamN(m.gs))}kt · ${Math.round(_teamN(m.trk))}°<br>` +
    `내 위치에서 ${Math.round(brg)}° ${d.toFixed(1)}NM · ${dAlt >= 0 ? '위' : '아래'} ${Math.abs(dAlt).toLocaleString()}ft<br>` +
    `<small>위치: ${TEAM_SRC_TXT[m.src] || 'GPS'}${m.src && m.src !== 'g' ? ' — 실제 위치가 아닐 수 있음' : ''} · ${Math.round((now - m.t) / 1000)}초 전 · 참고용</small>` +
    (id ? `<div class="pp-dto tm-pp" ${act('teamTrackOn', id)}>📡 추적기 — 지도가 따라가기</div>` : '') +
    (TEAM.mon && id ? `<div class="pp-dto tm-pp" ${act('teamPushOpen', id)}>📤 Push</div>` : '');
}
function _teamDraw() {
  if (typeof leafMap === 'undefined') return;
  const now = Date.now();
  TEAM.members.forEach((m, k) => { if (now - m.t > TEAM_GONE_MS) { TEAM.members.delete(k); TEAM.trails.delete(k); } });
  if (!TEAM.id || !TEAM.members.size) {
    if (TEAM.layer) { leafMap.removeLayer(TEAM.layer); TEAM.layer = null; }
    if (TEAM.trailLayer) { leafMap.removeLayer(TEAM.trailLayer); TEAM.trailLayer = null; }
    TEAM.marks.clear();
    _teamTrackApply();
    return;
  }
  if (!TEAM.layer) { TEAM.layer = L.layerGroup().addTo(leafMap); TEAM.marks.clear(); }
  if (!TEAM.trailLayer) TEAM.trailLayer = L.layerGroup().addTo(leafMap);
  TEAM.marks.forEach((e, k) => { if (!TEAM.members.has(k)) { TEAM.layer.removeLayer(e.m); if (e.tr) TEAM.trailLayer.removeLayer(e.tr); TEAM.marks.delete(k); } });
  TEAM.members.forEach((m, k) => {
    const old = now - m.t > TEAM_OLD_MS, sig = _teamIconSig(m, old);
    const tr = TEAM.trails.get(k) || [];
    let e = TEAM.marks.get(k);
    if (!e) {
      e = { m: L.marker([m.lat, m.lon], { icon: _teamIcon(m, old), keyboard: false, zIndexOffset: 450 }).bindPopup(_teamPopup(m, now, k)), sig, tr: null };
      e.m.addTo(TEAM.layer);
      TEAM.marks.set(k, e);
    } else {
      e.m.setLatLng([m.lat, m.lon]);
      if (e.sig !== sig) { e.m.setIcon(_teamIcon(m, old)); e.sig = sig; }
      e.m.setPopupContent(_teamPopup(m, now, k));
    }
    if (tr.length >= 2) {
      if (!e.tr) { e.tr = L.polyline(tr, { color: '#e040fb', weight: 2, opacity: 0.55, dashArray: '4 5', interactive: false }); e.tr.addTo(TEAM.trailLayer); }
      else e.tr.setLatLngs(tr);
    }
  });
  _teamTrackApply();
}
appEvery('teamDraw', 5000, () => { if (TEAM.members.size) _teamDraw(); }, { visual: true });
// 지도에서 그 항공기로
function teamFocus(id) {
  const m = TEAM.members.get(id); if (!m) return;
  uiSheetClose();
  try { cduOpenMap(); } catch (e) { _swallow(e); }
  try { leafMap.setView([m.lat, m.lon], Math.max(leafMap.getZoom(), 10)); const e = TEAM.marks.get(id); if (e) e.m.openPopup(); } catch (e) { _swallow(e); }
}
