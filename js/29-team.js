// ══════════════════════════════════════════════════════════════════
//  29-team — 위치 공유 그룹: 항공기 위치 · 모니터링 · Push(포인트 · 트랙 · 메시지) · 메시지
// ══════════════════════════════════════════════════════════════════
// 같은 그룹에 든 기기끼리:
//   · 항공기 — 내 위치(위치 · 고도 · 속도 · 방향)를 보낸다. 그룹의 다른 항공기도 지도에 보인다.
//   · 모니터링 — 그룹 항공기의 위치 · 지나온 길을 지도에 보고, 항공기에 포인트 · 트랙 · 메시지를 보낸다(Push).
//   · 메시지 — 항공기 · 모니터링 모두 그룹 대화로 주고받는다. 받으면 '받음'이 보낸 쪽에 돌아간다.
// 그룹: 만들 때 그룹 번호(8자리)가 생긴다. 비밀번호는 걸어도 되고 안 걸어도 된다.
//   · 열쇠 = PBKDF2(번호 + 비밀번호) — 번호만 알면(비밀번호 없는 그룹) 들어오고, 비밀번호가 있으면 둘 다 알아야 한다.
//   · 중계 주제 = 번호의 해시 — 번호 자체는 중계에 드러나지 않는다.
//   · 예전 팀 QR(#team=id.열쇠)도 그대로 들어온다.
// 통로: 모든 소식을 그룹 열쇠로 암호화(AES-GCM)해 공개 중계(ntfy.sh)의 그룹 주제에 올린다 — 중계는 내용을 볼 수 없다.
//   받기는 실시간 연결(SSE)로, 안 되면 TEAM_POLL_MS 마다 읽는다. 큰 것(트랙)은 조각내 보낸다.
// 보내는 때(항공기): 공유를 켰을 때 — 30초마다, 또는 0.5NM 넘게 움직였을 때(10초에 한 번 넘지 않게).
//   앱 안 항공기 자리를 그대로 보낸다: GPS 가 켜져 있으면 위성 위치, 꺼져 있으면 모의 비행 · 지도에서 옮긴 자리.
//   어느 것인지(p: g · s · m)를 함께 실어, 모니터링 쪽이 '모의' · '수동' 위치를 GPS 위치로 잘못 보지 않게 한다.
//   지도에서 항공기를 끌어 옮기면 곧바로 보낸다. GPS 가 켜져 있으면 다음 위성 위치로 되돌아가므로, 'GPS 끄고 이 자리로'를 묻는다.
// 공개 중계라 끊기거나 늦을 수 있다 — 참고용(보는 눈 · 무선 교신을 대신하지 않는다). 상용이면 자체 ntfy 서버로.
const TEAM_KEY = 'teamCfg', TEAM_MSG_KEY = 'teamMsgs', TEAM_SEND_MS = 30000, TEAM_MOVE_NM = 0.5, TEAM_MIN_MS = 10000, TEAM_POLL_MS = 20000, TEAM_OLD_MS = 120000, TEAM_GONE_MS = 600000;
const TEAM_HI_MS = 120000;           // 모니터링 쪽이 '보고 있음'을 알리는 간격
const TEAM_ES_IDLE_MS = 150000;      // 실시간 연결에서 이만큼 아무것도(중계의 keepalive 는 45초마다) 안 오면 조용히 끊긴 것으로 보고 다시 잇는다
const TEAM_BACK_MS = 30 * 60e3;      // 그룹에 들어올 때 지난 소식을 얼마나 거슬러 읽나(중계는 12시간쯤 둔다)
const TEAM_MSG_MAX = 150, TEAM_TX_MAX = 300, TEAM_PT_MAX = 100, TEAM_TRK_MAX = 800, TEAM_PART = 3000, TEAM_PARTS_MAX = 24, TEAM_TRAIL_MAX = 120;
const TEAM_CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // I · O · 0 · 1 은 헷갈려 뺐다
const TEAM_QUICK = ['확인', '수신 양호', '임무 시작', '임무 종료', '귀환(RTB)'];
const TEAM_PT_FOLDER = '받은 포인트(위치 공유)', TEAM_TRK_FOLDER = '받은 트랙(위치 공유)';
const TEAM_GROUPS_KEY = 'teamGroups', TEAM_GROUPS_MAX = 20;   // 내 그룹 목록(이 기기에서 만들었거나 들어갔던 그룹)
// 사진 — 긴 변 · 목표 크기(넘으면 질을 낮추고 더 줄인다) · 받을 때 상한 · 중계(ntfy.sh)가 파일을 두는 시간
const TEAM_IMG_SIDE = 1600, TEAM_IMG_GOAL = 450 * 1024, TEAM_IMG_MAXB = 2 * 1024 * 1024, TEAM_IMG_KEEP_MS = 3 * 3600e3;
const TEAM = { id: '', key: '', code: '', gname: '', pw: false, name: '', me: '', on: false, mon: false, view: true,
  members: new Map(), marks: new Map(), peers: new Map(), msgs: [], unread: 0, last: null, since: 0, err: '', layer: null, trailLayer: null, trails: new Map(),
  wasOn: false, seen: new Set(), parts: new Map(), es: null, esTopic: '', esOk: false, esFail: 0, esNext: 0, esAt: 0, holdUntil: 0, hiAt: 0, ackQ: new Set(), ackT: 0 };
// 앱을 다시 열어도 위치 보내기는 저절로 켜지 않는다 — 지난번에 켜 두었으면 다시 켤지 묻는다(teamResumeAsk).
// 모니터링은 내 위치를 보내지 않으니 그대로 이어 간다.
(function teamLoad() {
  try {
    const c = JSON.parse(localStorage.getItem(TEAM_KEY) || 'null');
    if (c && c.id && c.key) Object.assign(TEAM, { id: c.id, key: c.key, code: _teamCodeOk(c.code) ? c.code : '', gname: _teamCleanG(c.gname), pw: !!c.pw,
      name: _teamClean(c.name), me: c.me || _syRand(6), on: false, wasOn: !!c.on, mon: !!c.mon, view: c.view !== false });
    const m = JSON.parse(localStorage.getItem(TEAM_MSG_KEY) || 'null');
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
function _teamSave() {
  try { localStorage.setItem(TEAM_KEY, JSON.stringify({ id: TEAM.id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, name: TEAM.name, me: TEAM.me, on: TEAM.on, mon: TEAM.mon, view: TEAM.view })); } catch (e) { _swallow(e); }
  _teamGroupRemember();
}
// ── 내 그룹 목록 — 이 기기에서 만들었거나 들어갔던 그룹. 누르면 번호 · 비밀번호 없이 다시 들어간다 ──
// 비밀번호는 두지 않고 열쇠만 둔다(teamCfg 와 같다). 이 기기에만 — 동기화 · 백업에서 뺀다. 최근에 쓴 것부터 20개.
// 중계에는 그룹 목록이 없다(그룹은 번호를 아는 사람만 안다) — 남이 만든 그룹은 번호로 들어가야 목록에 생긴다.
function teamGroups() {
  try {
    const a = JSON.parse(localStorage.getItem(TEAM_GROUPS_KEY) || '[]');
    if (!Array.isArray(a)) return [];
    return a.filter(g => g && typeof g.id === 'string' && /^[\w-]{1,32}$/.test(g.id) && typeof g.key === 'string' && /^[\w-]{40,48}$/.test(g.key))
      .map(g => ({ id: g.id, key: g.key, code: _teamCodeOk(g.code) ? g.code : '', gname: _teamCleanG(g.gname), pw: !!g.pw, t: Number.isFinite(g.t) ? g.t : 0 }))
      .slice(0, TEAM_GROUPS_MAX);
  } catch (e) { return []; }
}
function _teamGroupsSave(list) { try { localStorage.setItem(TEAM_GROUPS_KEY, JSON.stringify(list.slice(0, TEAM_GROUPS_MAX))); } catch (e) { _swallow(e); } }
function _teamGroupRemember() {
  if (!TEAM.id || !TEAM.key) return;
  const list = teamGroups().filter(g => g.id !== TEAM.id);
  list.unshift({ id: TEAM.id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: !!TEAM.pw, t: Date.now() });
  _teamGroupsSave(list);
}
function _teamGName(g) { return g.gname || (g.code ? `그룹 ${teamCodeFmt(g.code)}` : '팀 QR 그룹'); }
function _teamSaveMsgs() {
  try { if (TEAM.id) localStorage.setItem(TEAM_MSG_KEY, JSON.stringify({ id: TEAM.id, list: TEAM.msgs.slice(-TEAM_MSG_MAX) })); } catch (e) { _swallow(e); }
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
  return { id: 'g' + _b64u(h).slice(0, 15), key: _b64u(new Uint8Array(bits)) };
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
  TEAM.msgs = []; TEAM.unread = 0; TEAM.since = 0; TEAM.last = null; TEAM.err = ''; TEAM.esFail = 0; TEAM.esNext = 0; TEAM.hiAt = 0;
  try { localStorage.removeItem(TEAM_MSG_KEY); } catch (e) { _swallow(e); }
  _teamImgGc(true);
  _teamDraw();
}

// ── 그룹 만들기 · 들어가기 · 나가기 ─────────────────────────────────
// 그룹 이름 · 비밀번호(없어도 된다) · 내 호출부호. 돌려주는 값: 초대 주소
async function teamCreate(gname, pw, callsign) {
  if (!_teamCryptoOk()) return null;
  const code = _teamNewCode(), d = await _teamDerive(code, pw);
  _teamReset();
  Object.assign(TEAM, { id: d.id, key: d.key, code, gname: _teamCleanG(gname), pw: !!pw, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - 60000 });
  if (callsign != null && _teamClean(callsign)) TEAM.name = _teamClean(callsign);
  _teamSave();
  _teamHello();
  teamInviteOpen();
  _teamChanged();
  return teamUrl();
}
// 중계에 남아 있는 이 그룹 소식을 풀어 본다 — 비밀번호가 맞는지 · 그룹 이름
async function _teamProbe(d) {
  const r = { ok: 0, bad: 0, gn: '', net: true };
  try {
    const res = await fetch(`${SYNC_RELAY}navaid-team-${d.id}/json?poll=1&since=${Math.floor((Date.now() - 12 * 3600e3) / 1000)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const lines = (await res.text()).split('\n').filter(Boolean).slice(-40);
    for (const line of lines) {
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.event !== 'message' || !/^NXTEAM\|/.test(m.message || '')) continue;
      try { const o = await syncOpen(m.message.slice(7), d.key); r.ok++; if (o && typeof o.gn === 'string' && o.gn) r.gn = _teamCleanG(o.gn); } catch (e) { r.bad++; }
    }
  } catch (e) { r.net = false; }
  return r;
}
// 번호(+ 비밀번호)로 들어가기 — 지금 다른 그룹에 있으면 바꿀지 먼저 묻는다
async function teamJoinCode(code, pw, callsign) {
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
  Object.assign(TEAM, { id: d.id, key: d.key, code, gname: pr.gn, pw: !!pw, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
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
  Object.assign(TEAM, { id: g.id, key: g.key, code: g.code, gname: g.gname, pw: g.pw, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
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
  Object.assign(TEAM, { id: m[1], key: m[2], code: '', gname: '', pw: false, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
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
  Object.assign(TEAM, { id: '', key: '', code: '', gname: '', pw: false, on: false, mon: false, wasOn: false });
  try { localStorage.removeItem(TEAM_KEY); } catch (e) { _swallow(e); }
  _teamChanged();
  uiSheetClose('team');
}

// ── 역할 — 항공기(내 위치 보내기) · 모니터링 ──────────────────────────
async function teamStart() {
  if (!TEAM.id) return false;
  if (!(await uiConfirm(`항공기로 위치 공유를 켤까요?\n\n"${teamGroupName()}" 그룹에 내 위치 · 고도 · 속도 · 방향과 호출부호(${teamCallsign()})를 보냅니다.\n` +
      '30초마다 또는 0.5NM 넘게 움직일 때 암호화해 공개 중계(ntfy.sh)로 보냅니다. 중계는 내용을 볼 수 없습니다.\n' +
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
async function _teamPostRaw(body) {
  const r = await fetch(SYNC_RELAY + teamTopic(), { method: 'POST', body, cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return true;
}
async function _teamPost(obj) {
  if (!TEAM.id || navigator.onLine === false) return false;
  const o = Object.assign({ m: TEAM.me, n: teamCallsign(), r: TEAM.mon ? 'mon' : 'ac' }, obj);
  if (TEAM.gname) o.gn = TEAM.gname;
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
  if (pts.length > TEAM_TRK_MAX && typeof trackSimplify === 'function') {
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
  try { o = await syncOpen(sealed, TEAM.key); } catch (e) { return ''; }   // 다른 열쇠 · 상한 글은 건너뛴다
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
async function teamPoll() {
  if (!TEAM.id || navigator.onLine === false) return 0;
  let n = 0, kinds = new Set();
  try {
    const r = await fetch(`${SYNC_RELAY}${teamTopic()}/json?poll=1&since=${Math.floor((TEAM.since || Date.now() - TEAM_BACK_MS) / 1000)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    for (const line of (await r.text()).split('\n').filter(Boolean)) {
      try { const k = await _teamIngest(JSON.parse(line)); if (k) { n++; kinds.add(k); } } catch (e) { _swallow(e); }
    }
    TEAM.err = '';
  } catch (e) { TEAM.err = '중계에 닿지 못함'; }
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
    if (!p || p.t <= t) TEAM.peers.set(o.m, { name: _teamClean(o.n) || '?', r: o.r, t });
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
  TEAM.members.set(p.m, { name: _teamClean(p.n) || '?', lat: la, lon: lo, alt: Math.round(a), gs: Math.round(g), trk: ((Math.round(k) % 360) + 360) % 360, src, t });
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
  const it = { id: o.id, ty: o.ty, from: o.m, n: _teamClean(o.n) || '?', r: o.r === 'mon' ? 'mon' : 'ac', to, t, forMe };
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
    // 사진 — 파일은 중계 주소(https://ntfy.sh/file/…)만 받는다. 열쇠로 풀리는지는 내려받을 때 본다(이 소식의 id 에 묶여 있다)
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
    if (it.ty === 'pt' && typeof tpFolders === 'function') {
      let fi = tpFolders().findIndex(f => f.name === TEAM_PT_FOLDER);
      if (fi < 0) fi = tpFolderCreate(TEAM_PT_FOLDER);
      it.pts.forEach(p => tpSavePointTo(fi, { name: p.n, lat: p.la, lon: p.lo }));
      return TEAM_PT_FOLDER;
    }
    if (it.ty === 'trk' && typeof tpTrkFolders === 'function') {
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
  const nm = _teamClean(o.n) || '?';
  let ch = false;
  o.re.slice(0, 30).forEach(id => {
    const it = TEAM.msgs.find(x => x.id === id && x.mine);
    if (it && !(it.acks || []).some(a => a.m === o.m)) { (it.acks = it.acks || []).push({ m: o.m, n: nm }); ch = true; }
  });
  if (ch) _teamSaveMsgs();
  return ch;
}

// ── 실시간 연결(SSE) — 끊기면 3초 · 6초 · … 3분 뒤 다시. 안 되는 동안은 읽기(teamPoll)로 ──
function _teamWantRead() { return !!TEAM.id && (TEAM.on || TEAM.mon || (TEAM.view && !appHidden())); }
function _teamLiveClose() {
  if (TEAM.es) { try { TEAM.es.close(); } catch (e) { _swallow(e); } }
  TEAM.es = null; TEAM.esOk = false; TEAM.esTopic = '';
}
function _teamLive(want) {
  if (!want || typeof EventSource === 'undefined' || navigator.onLine === false) { _teamLiveClose(); return; }
  const topic = teamTopic();
  if (TEAM.es && TEAM.esTopic === topic) return;
  _teamLiveClose();
  if (Date.now() < TEAM.esNext) return;
  let es;
  try { es = new EventSource(`${SYNC_RELAY}${topic}/sse?since=${Math.floor((TEAM.since || Date.now() - TEAM_BACK_MS) / 1000)}`); } catch (e) { return; }
  TEAM.es = es; TEAM.esTopic = topic; TEAM.esAt = Date.now();
  const alive = () => { if (TEAM.es === es) TEAM.esAt = Date.now(); };
  es.onopen = () => { if (TEAM.es === es) { TEAM.esOk = true; TEAM.esAt = Date.now(); TEAM.err = ''; } };
  es.addEventListener('open', alive); es.addEventListener('keepalive', alive);   // 중계가 보내는 이름 붙은 소식
  es.onmessage = ev => {
    if (TEAM.es !== es) return;
    TEAM.esFail = 0; TEAM.esAt = Date.now();
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    _teamIngest(m).then(k => { if (k) { if (k === 'pos') _teamDraw(); _teamChanged(k); } }).catch(_swallow);
  };
  es.onerror = () => {
    if (TEAM.es !== es) return;
    _teamLiveClose();
    TEAM.esFail = Math.min(TEAM.esFail + 1, 7);
    const wait = 3000 * 2 ** (TEAM.esFail - 1);
    TEAM.esNext = Date.now() + wait;
    setTimeout(() => { try { _teamLive(_teamWantRead()); } catch (e) { _swallow(e); } }, wait + 50);
  };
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

// ══════════════════════════════════════════════════════════════════
//  지도 '따라가기' — ✈ 내 위치 · 📡 추적기(그룹 항공기)
// ══════════════════════════════════════════════════════════════════
// 따라가기 단추를 누르면(꺼져 있을 때) 단추 옆에 고르는 창이 뜬다:
//   ✈ 내 위치 — 종전 따라가기(toggleFollow).   📡 추적기 — 그룹 항공기 하나(또는 전체)를 지도가 따라간다.
// 켜져 있을 때 누르면 어느 쪽이든 끈다. 둘은 함께 켜지지 않는다.
// 추적기는 그 항공기 위치가 올 때마다(실시간 · 30초 · 끌어 옮김) 지도를 옮긴다. 따라가는 동안 지도는
// 손으로 끌리지 않는다(내 위치 따라가기와 같다 — 확대 · 축소는 된다).
const TRK = { id: '', all: false, lastName: '' };
const teamTrackActive = () => !!(TRK.id || TRK.all);
function _followBtnRender() {
  const b = document.getElementById('follow-btn'); if (!b) return;
  const on = teamTrackActive(), was = b.classList.contains('trk');
  if (on === was && b.dataset.trk === (TRK.all ? '*' : TRK.id)) return;
  b.classList.toggle('trk', on);
  b.dataset.trk = TRK.all ? '*' : TRK.id;
  b.innerHTML = `${icon(on ? 'broadcast' : 'follow')}<span>${on ? '추적기' : '따라가기'}</span>`;
  b.title = on ? `추적기 — ${TRK.all ? '그룹 항공기 전체' : TRK.lastName}를 지도가 따라갑니다(누르면 끔)` : '따라가기 — 내 위치 · 추적기(그룹 항공기)';
}
function _teamDragSync() {
  try {
    const lock = teamTrackActive() || (typeof followMode !== 'undefined' && followMode) || (typeof mapHdgUp !== 'undefined' && mapHdgUp);
    if (lock) leafMap.dragging.disable(); else leafMap.dragging.enable();
    // 가운데 십자는 따라가는 동안 숨긴다(내 위치 따라가기와 같다) — 추적하는 항공기 표지를 가리지 않게
    const ch = document.getElementById('map-crosshair');
    if (ch) ch.style.display = teamTrackActive() || (typeof followMode !== 'undefined' && followMode) ? 'none' : '';
  } catch (e) { _swallow(e); }
}
function teamTrackOn(id) {
  followPopClose();
  const all = id === '*';
  if (!all && !TEAM.members.has(id)) { uiToast('그 항공기 위치가 아직 없습니다', 'warn'); return false; }
  if (all && !TEAM.members.size) { uiToast('따라갈 그룹 항공기가 없습니다', 'warn'); return false; }
  try { if (typeof followMode !== 'undefined' && followMode) toggleFollow(); } catch (e) { _swallow(e); }
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  if (!uiSheetIsOpen() && typeof _soloCurrent !== 'undefined' && _soloCurrent !== 'map' && !(typeof splitActive === 'function' && splitActive())) { try { navGo('map'); } catch (e) { _swallow(e); } }
  TRK.id = all ? '' : id; TRK.all = all; TRK.lastName = all ? '' : TEAM.members.get(id).name; TRK.at = 0;
  _followBtnRender(); _teamDragSync();
  _teamTrackApply(true);
  uiToast(all ? `📡 추적기 — 그룹 항공기 ${TEAM.members.size}대를 지도에 담습니다` : `📡 추적기 — ${TRK.lastName}를 지도가 따라갑니다`);
  return true;
}
function teamTrackOff(why) {
  if (!teamTrackActive()) return false;
  const nm = TRK.lastName;
  TRK.id = ''; TRK.all = false;
  _followBtnRender(); _teamDragSync();
  try { updateCenterCoord(); } catch (e) { _swallow(e); }
  if (why === 'gone') uiToast(`📡 ${nm} 위치가 끊겨 추적기를 멈췄습니다`, 'warn', 8000);
  else if (why !== 'quiet') uiToast('추적기를 껐습니다');
  return true;
}
// 지도를 따라가는 그 항공기 이름(가운데 좌표 이름표 · 05-gps updateCenterCoord)
function teamTrackLabel() { return TRK.id && TEAM.members.has(TRK.id) ? `📡 ${escHtml(TEAM.members.get(TRK.id).name)}` : ''; }
// 위치가 오거나 그릴 때마다 — 한 대면 그 자리를 가운데로, 전체면 모두가 화면 안에 들게
function _teamTrackApply(force) {
  if (!teamTrackActive() || typeof leafMap === 'undefined') return;
  if (typeof followMode !== 'undefined' && followMode) { teamTrackOff('quiet'); return; }   // 내 위치 따라가기가 켜졌다(이륙 등)
  if (TRK.id && !TEAM.members.has(TRK.id)) { teamTrackOff('gone'); return; }
  if (TRK.all && !TEAM.members.size) { teamTrackOff('gone'); return; }
  try {
    if (leafMap.dragging.enabled()) leafMap.dragging.disable();
    const v3 = typeof _view3dOn !== 'undefined' && _view3dOn && typeof _ml3d !== 'undefined' && _ml3d && typeof _ml3dReady !== 'undefined' && _ml3dReady;
    if (TRK.id) {
      const m = TEAM.members.get(TRK.id);
      if (v3) _ml3d.easeTo({ center: [m.lon, m.lat], duration: force ? 0 : 600 });
      const a = leafMap.latLngToContainerPoint([m.lat, m.lon]), c = leafMap.latLngToContainerPoint(leafMap.getCenter());
      if (force || Math.hypot(a.x - c.x, a.y - c.y) > 2) leafMap.panTo([m.lat, m.lon], { animate: !force, duration: 0.6 });
    } else {
      const ll = [...TEAM.members.values()].map(m => [m.lat, m.lon]);
      const b = L.latLngBounds(ll);
      if (force || !leafMap.getBounds().pad(-0.12).contains(b)) {
        if (ll.length === 1) leafMap.setView(ll[0], Math.max(leafMap.getZoom(), 10), { animate: !force });
        else leafMap.fitBounds(b.pad(0.3), { maxZoom: 12, animate: !force });
      }
    }
  } catch (e) { _swallow(e); }
  try { updateCenterCoord(); } catch (e) { _swallow(e); }
}
// 따라가기 단추 — 켜져 있으면 끄고, 꺼져 있으면 고르는 창
function followBtnPress() {
  if (teamTrackActive()) { teamTrackOff(); return; }
  if (typeof followMode !== 'undefined' && followMode) { toggleFollow(); return; }
  followPopToggle();
}
function followMine() {
  followPopClose();
  teamTrackOff('quiet');
  try { if (!followMode) toggleFollow(); } catch (e) { _swallow(e); }
}
function followPopClose() { const p = document.getElementById('follow-pop'); if (p) p.classList.remove('open'); }
function followPopToggle(force) {
  let p = document.getElementById('follow-pop');
  const open = typeof force === 'boolean' ? force : !(p && p.classList.contains('open'));
  if (!open) { followPopClose(); return; }
  const wrap = document.getElementById('map-wrap'), btn = document.getElementById('follow-btn');
  if (!wrap || !btn) return;
  if (!p) { p = document.createElement('div'); p.id = 'follow-pop'; p.setAttribute('role', 'menu'); wrap.appendChild(p); }
  try { if (typeof mapMoreOpen !== 'undefined' && mapMoreOpen) mapMoreToggle(false); } catch (e) { _swallow(e); }
  const now = Date.now();
  const acs = [...TEAM.members.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  let h = `<div class="fp-h">따라가기</div><button class="fp-b" data-act="followMine">${icon('follow')}<b>내 위치</b><small>내 항공기를 화면에 두고 지도가 따라 움직입니다</small></button>` +
    `<div class="fp-h">${icon('broadcast')} 추적기 <small>그룹 항공기를 지도가 따라갑니다</small></div>`;
  if (!TEAM.id) h += `<button class="fp-b fp-off" data-act="teamOpen">${icon('broadcast')}<b>위치 공유 그룹이 없습니다</b><small>${teamGroups().length ? '눌러서 내 그룹 고르기 · 만들기' : '눌러서 그룹 만들기 · 들어가기'}</small></button>`;
  else if (!acs.length) h += `<div class="fp-note">아직 위치를 보낸 ${TEAM.on ? '다른 ' : ''}그룹 항공기가 없습니다${TEAM.on || TEAM.mon ? '' : ' — 위치 공유에서 항공기 · 모니터링을 켜면 받습니다'}</div>`;
  else {
    acs.forEach(([id, m]) => {
      const tag = _teamSrcTag(m), d = distance(S.lat, S.lon, m.lat, m.lon);
      h += `<button class="fp-b fp-ac" ${act('teamTrackOn', id)}>${icon('plane')}<b>${escHtml(m.name)}${tag ? ` <span class="tm-src">${tag}</span>` : ''}</b>` +
        `<small>${d.toFixed(1)}NM · ${(m.alt || 0).toLocaleString()}ft · ${_tmAge(m.t)}</small></button>`;
    });
    if (acs.length >= 2) h += `<button class="fp-b fp-ac" ${act('teamTrackOn', '*')}>${icon('broadcast')}<b>전체 ${acs.length}대</b><small>모두가 화면 안에 들게</small></button>`;
  }
  p.innerHTML = h;
  p.classList.add('open');
  const W = wrap.getBoundingClientRect(), B = btn.getBoundingClientRect(), rail = (document.getElementById('map-lsk') || btn).getBoundingClientRect();
  const left = Math.round(rail.right - W.left + 8);
  p.style.left = left + 'px';
  p.style.maxWidth = Math.max(180, W.width - left - 8) + 'px';
  p.style.maxHeight = Math.max(120, W.height - 16) + 'px';
  const ph = p.offsetHeight;
  p.style.top = Math.round(Math.max(8, Math.min(B.top - W.top, W.height - ph - 8))) + 'px';
}
// 창 밖을 누르면 닫는다
document.addEventListener('pointerdown', e => {
  const p = document.getElementById('follow-pop');
  if (!p || !p.classList.contains('open')) return;
  if (p.contains(e.target) || e.target.closest('#follow-btn')) return;
  followPopClose();
}, true);
// 다른 곳에서 내 위치 따라가기를 켜면(이륙 · 비행 시작 · 3D 시점) 추적기는 멈춘다 — 1초마다 맞춘다
appEvery('followTrk', 1000, () => { if (teamTrackActive() && typeof followMode !== 'undefined' && followMode) teamTrackOff('quiet'); });

// ── 지도 상태 칩 — 공유 · 모니터링하는 동안 늘 보이게(누르면 그룹 화면) · 새 메시지 ──────────────
// 칩 접기(13-polish)에서 앞자리를 받도록 warn 을 달고, 색은 그룹 색(보라)으로 따로 칠한다.
appOn('status:chips', () => {
  if (!TEAM.id) return '';
  let h = '';
  if (TEAM.on) h += `<span class="st-chip tm-chip" title="비행 위치 공유 중${TEAM.members.size ? ` · 다른 항공기 ${TEAM.members.size}대` : ''} — 누르면 그룹 화면" data-act="teamOpen">📡 위치 공유 중${TEAM.members.size ? ` · ${TEAM.members.size}대` : ''}</span>`;
  else if (TEAM.mon) h += `<span class="st-chip tm-chip" title="모니터링 중 — 누르면 그룹 화면" data-act="teamOpen">🖥 모니터링 ${TEAM.members.size}대</span>`;
  if (TEAM.unread) h += `<span class="st-chip tm-chip tm-new" title="새 메시지 — 누르면 대화" data-act="teamChatOpen">💬 ${TEAM.unread}</span>`;
  return h;
});
function _teamChipRefresh() { try { if (typeof _mapStatusTick === 'function') _mapStatusTick(); } catch (e) { _swallow(e); } }
// 무엇이 바뀌면 — 칩 · CDU 홈 띠 · 열린 화면을 고친다(대화 칸에 쓰던 글은 그대로 둔다)
function _teamChanged(kind) {
  _teamChipRefresh();
  _teamHomeEnsure();
  if (uiSheetIsOpen('team') && _tmView === 'main') teamOpen();
  if (uiSheetIsOpen('teammsg') && (!kind || /msg|ack/.test(kind))) _teamThreadRefresh();
}

// ══════════════════════════════════════════════════════════════════
//  CDU 홈 — 위치 공유 띠
// ══════════════════════════════════════════════════════════════════
// CDU 홈 키 판에 띠를 넣거나 고친다. 09-cdu 가 이 파일보다 먼저 읽혀 첫 홈 화면을 그리므로
// (앱을 CDU 로 시작하면 띠가 빠져 있었다) 읽히자마자 한 번 넣는다. 그 뒤 홈을 다시 그리면 09-cdu 가 넣는다.
function _teamHomeEnsure() {
  try {
    const keys = document.querySelector('#mainContentArea .home-keys');
    if (!keys) return;
    const el = keys.querySelector('[data-home="team"]');
    if (el) el.outerHTML = teamHomeBar(); else keys.insertAdjacentHTML('beforeend', teamHomeBar());
  } catch (e) { _swallow(e); }
}
function teamHomeBar() {
  const nG = TEAM.id ? 0 : teamGroups().length;
  const st = !TEAM.id ? (nG ? `내 그룹 ${nG}개에서 고르기` : '그룹 만들기 · 들어가기')
    : TEAM.on ? (TEAM.members.size ? `● 공유 중 · 항공기 ${TEAM.members.size}대` : '● 내 위치 보내는 중')
      : TEAM.mon ? `● 모니터링 ${TEAM.members.size}대`
        : teamGroupName();
  return `<div class="home-wide${TEAM.on || TEAM.mon ? ' on' : ''}" data-home="team" data-grp="team" style="--sec:#e040fb;" ${act('teamOpen')}>` +
    `<span class="hw-ic">${icon('broadcast')}</span><span class="hw-t">위치 공유</span><span class="hw-s">${escHtml(st)}</span>` +
    (TEAM.unread ? `<span class="hw-n" title="새 메시지">${TEAM.unread}</span>` : '') + `</div>`;
}

// ══════════════════════════════════════════════════════════════════
//  화면 — 그룹
// ══════════════════════════════════════════════════════════════════
let _tmView = 'main';
const _tmAge = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}초 전` : `${Math.round(s / 60)}분 전`; };
function teamOpen() {
  _tmView = 'main';
  if (!TEAM.id) {
    const mine = teamGroups();
    uiSheetOpen('team', '위치 공유', (mine.length ? `<div class="sh-sec">내 그룹 ${mine.length} — 누르면 바로 들어갑니다</div><div class="tm-glist">${_tmGroupRows()}</div>` : '') +
      `<div class="sh-sub">같은 그룹에 든 기기끼리 항공기 위치를 지도에 보고, 모니터링 쪽에서 항공기에 포인트 · 트랙 · 메시지 · 사진을 보냅니다(Push). 항공기 쪽에서도 메시지 · 사진을 주고받습니다.</div>` +
      `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('teamCreateOpen')}>그룹 만들기</div><div class="ui-btn block" ${act('teamJoinOpen')}>그룹 들어가기</div></div>` +
      `<div class="ui-btns"><div class="ui-btn block" ${act('qrScanStart')}>초대 QR 비추기</div></div>` +
      `<div class="rm-note">모든 소식은 그룹 열쇠로 암호화해 공개 중계(ntfy.sh)를 거칩니다. 중계가 늦거나 끊길 수 있어 참고용입니다 — 보는 눈과 무선 교신을 대신하지 않습니다.</div>`);
    return;
  }
  const now = Date.now();
  const acs = [...TEAM.members.entries()].sort((a, b) => b[1].t - a[1].t);
  const mons = [...TEAM.peers.entries()].filter(([, p]) => p.r === 'mon' && now - p.t < TEAM_GONE_MS + TEAM_HI_MS);
  const gps = typeof gpsMode !== 'undefined' && gpsMode;
  const st = TEAM.on ? `● 항공기 — 내 위치 보내는 중 (${escHtml(teamCallsign())}) · ${gps ? 'GPS 위치' : S.running ? '모의 비행 위치' : 'GPS 꺼짐 — 지도에서 옮긴 자리(수동)'}`
    : TEAM.mon ? `● 모니터링 중 — 항공기 ${acs.length}대`
      : TEAM.view ? '역할을 고르세요 — 지금은 그룹 항공기 위치만 봅니다' : '공유 · 보기 꺼짐';
  const acRow = ([id, m]) => `<div class="tm-row"><div class="tm-who"><b>✈ ${escHtml(m.name)}${_teamSrcTag(m) ? ` <span class="tm-src">${_teamSrcTag(m)}</span>` : ''}</b><span>${distance(S.lat, S.lon, m.lat, m.lon).toFixed(1)}NM · ${(m.alt || 0).toLocaleString()}ft · ${m.gs}kt · ${_tmAge(m.t)}</span></div>` +
    `<div class="tm-acts"><span class="ui-btn sm" ${act('teamFocus', id)}>지도</span>${TEAM.mon ? `<span class="ui-btn sm primary" ${act('teamPushOpen', id)}>📤 Push</span>` : ''}</div></div>`;
  uiSheetOpen('team', '위치 공유', `<div class="tm-gh"><b>${escHtml(teamGroupName())}</b>${TEAM.code ? `<span class="tm-code">${teamCodeFmt(TEAM.code)}</span>` : ''}${TEAM.pw ? '<span class="tm-lock" title="비밀번호 그룹">🔒</span>' : ''}` +
      `<span class="tm-gsw" ${act('teamGroupsOpen')} title="내 그룹 목록 — 다른 그룹으로 바꾸기 · 새 그룹">${icon('list')}내 그룹 ${teamGroups().length}</span></div>` +
    `<div class="tm-st ${TEAM.on || TEAM.mon ? 'on' : ''}">${st}${TEAM.err ? ` · ${escHtml(TEAM.err)}` : ''}</div>` +
    `<div class="tm-roles">` +
      `<div class="tm-role${TEAM.on ? ' on' : ''}" ${act(TEAM.on ? 'teamStop' : 'teamStart')}><b>✈ 항공기</b><small>${TEAM.on ? '내 위치 보내는 중 — 누르면 끔' : '내 위치 보내기 · 다른 항공기 보기'}</small></div>` +
      `<div class="tm-role${TEAM.mon ? ' on' : ''}" ${act(TEAM.mon ? 'teamMonitorStop' : 'teamMonitorStart')}><b>🖥 모니터링</b><small>${TEAM.mon ? '보는 중 — 누르면 끔' : '항공기 위치 보기 · Push'}</small></div>` +
    `</div>` +
    `<div class="ui-btns"><div class="ui-btn block" ${act('teamChatOpen')}>💬 메시지${TEAM.unread ? ` <span class="tm-badge">${TEAM.unread}</span>` : ''}</div>` +
      (TEAM.mon ? `<div class="ui-btn block primary" ${act('teamPushOpen', '')}>📤 Push(전체)</div>` : '') + `</div>` +
    `<div class="sh-sec">${TEAM.on ? '다른 항공기' : '항공기'} ${acs.length}</div>` +
    (acs.length ? acs.map(acRow).join('') : `<div class="sh-note">${TEAM.on ? '같은 그룹에서 위치를 보내는 다른 항공기가 아직 없습니다.' : '아직 위치를 보낸 항공기가 없습니다.'}</div>`) +
    (mons.length ? `<div class="sh-sec">모니터링</div>` + mons.map(([, p]) => `<div class="tm-row"><div class="tm-who"><b>🖥 ${escHtml(p.name)}</b><span>${_tmAge(p.t)}</span></div></div>`).join('') : '') +
    `<div class="ui-btns" style="margin-top:10px;"><div class="ui-btn block" ${act('teamInviteOpen')}>초대(번호 · QR)</div><div class="ui-btn block" ${act('teamNameSet')}>호출부호</div><div class="ui-btn block danger" ${act('teamLeave')}>나가기</div></div>` +
    (!TEAM.on && !TEAM.mon ? `<div class="ui-btns"><div class="ui-btn block sm" ${act('teamViewToggle')}>${TEAM.view ? '그룹 항공기 위치 보기 끄기' : '그룹 항공기 위치 보기 켜기'}</div></div>` : '') +
    `<div class="rm-note">항공기는 30초마다 또는 0.5NM 움직일 때 보냅니다. 항공기끼리도 서로의 위치가 지도에 보입니다(모니터링 기기는 위치가 없습니다). GPS 가 꺼져 있으면 모의 비행 · 지도에서 옮긴 자리를 보내고 '모의' · '수동'으로 표시합니다(지도에서 항공기를 끌어 옮기면 곧바로). 받은 포인트 · 트랙은 포인트 · 트랙 화면의 '받은 …(위치 공유)' 폴더에 들어가고 지도에 바로 보입니다.</div>`);
}
// 내 그룹 목록 — 줄을 누르면 들어가기(바꾸기) · ✕ 목록에서 지우기. 지금 그룹은 표시만
const _tmWhen = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? '방금' : s < 3600 ? `${Math.round(s / 60)}분 전` : s < 86400 ? `${Math.round(s / 3600)}시간 전` : `${Math.round(s / 86400)}일 전`; };
function _tmGroupRows() {
  return teamGroups().map(g => {
    const cur = g.id === TEAM.id;
    return `<div class="tm-grp${cur ? ' cur' : ''}"><div class="tm-gpick" ${act(cur ? 'teamOpen' : 'teamSwitch', ...(cur ? [] : [g.id]))}>` +
      `<b>${escHtml(_teamGName(g))}${g.pw ? ' <span class="tm-lock" title="비밀번호 그룹">🔒</span>' : ''}${cur ? ' <span class="tm-now">지금 그룹</span>' : ''}</b>` +
      `<span>${g.code ? `<i class="tm-gc">${teamCodeFmt(g.code)}</i>` : '팀 QR'}${g.t ? ` · ${cur ? '쓰는 중' : `${_tmWhen(g.t)} 씀`}` : ''}</span></div>` +
      (cur ? '' : `<span class="tm-gx" ${act('teamGroupForget', g.id)} title="목록에서 지우기" aria-label="${escHtml(_teamGName(g))} 목록에서 지우기">✕</span>`) + `</div>`;
  }).join('');
}
function teamGroupsOpen() {
  _tmView = 'groups';
  const n = teamGroups().length;
  uiSheetOpen('team', '내 그룹', `<div class="sh-sub">이 기기에서 만들었거나 들어갔던 그룹입니다. 누르면 번호 · 비밀번호 없이 들어갑니다.</div>` +
    (n ? `<div class="tm-glist">${_tmGroupRows()}</div>` : `<div class="sh-note">아직 그룹이 없습니다.</div>`) +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block" ${act('teamCreateOpen')}>새 그룹 만들기</div><div class="ui-btn block" ${act('teamJoinOpen')}>번호로 들어가기</div></div>` +
    `<div class="ui-btns"><div class="ui-btn block" ${act('qrScanStart')}>초대 QR 비추기</div>${TEAM.id ? `<div class="ui-btn block" ${act('teamOpen')}>그룹 화면</div>` : ''}</div>` +
    `<div class="rm-note">그룹은 번호를 아는 사람만 압니다 — 중계에 그룹 목록은 없습니다. 다른 사람이 만든 그룹은 한 번 번호(와 비밀번호)로 들어가면 여기에 생깁니다. 비밀번호는 저장하지 않고 열쇠만 이 기기에 둡니다(동기화 · 백업에 넣지 않음).</div>`);
}
// 그룹 만들기 · 들어가기 칸
const _tmField = (id, label, attrs) => `<label class="tm-f"><span>${label}</span><input id="${id}" ${attrs}></label>`;
function teamCreateOpen() {
  _tmView = 'create';
  uiSheetOpen('team', '그룹 만들기', `<div class="sh-sub">그룹 번호(8자리)가 만들어집니다. 함께 할 사람에게 번호(또는 QR)를 알려 주세요.</div>` +
    _tmField('tm-gname', '그룹 이름', `maxlength="24" placeholder="예: 제주 1편대" autocomplete="off"`) +
    _tmField('tm-gpw', '비밀번호 (선택)', `type="password" maxlength="40" placeholder="비워 두면 번호만 알면 들어옵니다" autocomplete="new-password"`) +
    _tmField('tm-me', '내 호출부호', `maxlength="16" placeholder="예: HL9631" autocomplete="off" value="${escHtml(TEAM.name)}"`) +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('teamCreateGo')}>만들기</div><div class="ui-btn block" ${act('teamOpen')}>뒤로</div></div>` +
    `<div class="rm-note">비밀번호를 걸면 번호와 비밀번호를 둘 다 아는 사람만 위치 · 메시지를 봅니다. 비밀번호는 이 기기에 저장하지 않고 열쇠만 남깁니다.</div>`);
}
const _tmVal = id => { const el = document.getElementById(id); return el ? el.value : ''; };
async function teamCreateGo() {
  const g = _tmVal('tm-gname').trim(), pw = _tmVal('tm-gpw'), me = _tmVal('tm-me');
  if (!g) { uiToast('그룹 이름을 넣어 주세요', 'warn'); return null; }
  if (!_teamClean(me) && !TEAM.name) { uiToast('내 호출부호를 넣어 주세요', 'warn'); return null; }
  if (TEAM.id && !(await uiConfirm(`새 그룹 "${_teamCleanG(g)}"을(를) 만들까요?\n\n지금 그룹(${teamGroupName()}${TEAM.on ? ' · 위치 공유 중' : TEAM.mon ? ' · 모니터링 중' : ''})에서 나갑니다. 지금 그룹은 '내 그룹' 목록에 남습니다.`, { okText: '만들기', cancelText: '그대로 두기' }))) return null;
  return teamCreate(g, pw, me);
}
function teamJoinOpen(code) {
  _tmView = 'join';
  uiSheetOpen('team', '그룹 들어가기', `<div class="sh-sub">그룹을 만든 사람에게 받은 번호(와 비밀번호)를 넣으세요.</div>` +
    _tmField('tm-code', '그룹 번호', `maxlength="9" placeholder="K7QM-2XPA" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escHtml(teamCodeFmt(typeof code === 'string' ? teamCodeNorm(code) : ''))}"`) +
    _tmField('tm-jpw', '비밀번호 (있으면)', `type="password" maxlength="40" autocomplete="off"`) +
    _tmField('tm-me', '내 호출부호', `maxlength="16" placeholder="예: HL9631" autocomplete="off" value="${escHtml(TEAM.name)}"`) +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('teamJoinGo')}>들어가기</div><div class="ui-btn block" ${act('teamOpen')}>뒤로</div></div>`);
}
async function teamJoinGo() {
  const me = _tmVal('tm-me');
  if (!_teamClean(me) && !TEAM.name) { uiToast('내 호출부호를 넣어 주세요', 'warn'); return false; }
  return teamJoinCode(_tmVal('tm-code'), _tmVal('tm-jpw'), me);
}
// 초대 — 번호 · QR
function teamInviteOpen() {
  if (!TEAM.id) { teamOpen(); return; }
  _tmView = 'invite';
  let svg = ''; try { svg = qrSvg(teamUrl(), 4); } catch (e) { _swallow(e); }
  uiSheetOpen('team', '그룹 초대', `<div class="tm-gh"><b>${escHtml(teamGroupName())}</b>${TEAM.pw ? '<span class="tm-lock">🔒</span>' : ''}</div>` +
    (TEAM.code ? `<div class="tm-big">${teamCodeFmt(TEAM.code)}</div>` : '') +
    `<div class="sy-qr">${svg}</div>` +
    `<div class="sh-sub">${TEAM.code ? '함께 할 사람이 [위치 공유 → 그룹 들어가기]에 이 번호를 넣거나 QR 을 비추면 들어옵니다(카메라 앱으로 비춰도 됩니다). ' : '함께 할 사람이 이 QR 을 비추면 들어옵니다. '}` +
    (TEAM.pw ? '비밀번호는 따로 알려 주세요 — QR · 번호에는 들어 있지 않습니다.' : '비밀번호가 없어 번호(QR)만 알면 누구나 들어옵니다 — 그룹 밖에 보이지 마세요.') + `</div>` +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block" ${act('teamInviteShare')}>번호 보내기(문자 · 카톡)</div><div class="ui-btn block primary" ${act('teamOpen')}>완료</div></div>`);
}
function teamInviteShare() {
  if (!TEAM.id) return;
  const t = `SkyCompass 위치 공유 — "${teamGroupName()}" 그룹\n` + (TEAM.code ? `그룹 번호: ${teamCodeFmt(TEAM.code)}${TEAM.pw ? ' (비밀번호는 따로 알려 드립니다)' : ''}\n` : '') + teamUrl();
  return shareText(t, '위치 공유 그룹 초대');
}

// ══════════════════════════════════════════════════════════════════
//  화면 — 메시지(그룹 대화)
// ══════════════════════════════════════════════════════════════════
function _tmWho(it) { return `${it.r === 'mon' ? '🖥 ' : '✈ '}${escHtml(it.n)}`; }
function _tmToTxt(it) {
  if (!it.to || !it.to.length) return '';
  const nm = id => id === TEAM.me ? '나' : escHtml((TEAM.members.get(id) || TEAM.peers.get(id) || {}).name || '?');
  return ` → ${it.to.map(nm).join(', ')}`;
}
function _tmItemBody(it) {
  if (it.ty === 'img') return _tmImgHtml(it);
  if (it.ty === 'msg') return `<div class="tm-tx">${escHtml(it.tx).replace(/\n/g, '<br>')}</div>`;
  if (it.ty === 'pt') {
    const few = it.pts.slice(0, 6);
    return `<div class="tm-tx">📍 <b>${escHtml(it.nm)}</b> — 포인트 ${it.pts.length}개</div>` +
      `<div class="tm-pts">${few.map((p, k) => `<span class="tm-pt">${escHtml(p.n)}${!it.mine ? ` <i ${act('teamItemDto', it.id, k)}>D→</i>` : ''}</span>`).join('')}${it.pts.length > few.length ? ' …' : ''}</div>` +
      `<div class="tm-iacts"><span class="ui-btn sm" ${act('teamItemShow', it.id)}>지도에서 보기</span>${it.saved ? `<small>'${escHtml(it.saved)}' 폴더에 넣음</small>` : ''}</div>`;
  }
  let d = 0; for (let k = 1; k < it.pts.length; k++) d += distance(it.pts[k - 1][0], it.pts[k - 1][1], it.pts[k][0], it.pts[k][1]);
  return `<div class="tm-tx">〰 <b>${escHtml(it.nm)}</b> — 트랙 ${it.pts.length}점 · ${d.toFixed(1)}NM</div>` +
    `<div class="tm-iacts"><span class="ui-btn sm" ${act('teamItemShow', it.id)}>지도에서 보기</span>${it.saved ? `<small>'${escHtml(it.saved)}' 폴더에 넣음</small>` : ''}</div>`;
}
function _tmItemHtml(it) {
  const tm = new Date(it.t), hm = `${String(tm.getHours()).padStart(2, '0')}:${String(tm.getMinutes()).padStart(2, '0')}`;
  if (it.mine) {
    const acks = it.acks || [];
    const st = it.st === 'send' ? '보내는 중…' : it.st === 'fail' ? `<b class="tm-fail" ${act('teamMsgRetry', it.id)}>못 보냄 — 다시</b>`
      : acks.length ? `받음 ${acks.length} · ${acks.map(a => escHtml(a.n)).join(', ')}` : '보냄';
    return `<div class="tm-msg me"><div class="tm-meta">${hm}${_tmToTxt(it) || ' → 전체'} · ${st}</div>${_tmItemBody(it)}</div>`;
  }
  return `<div class="tm-msg${it.forMe && it.to && it.to.length ? ' dm' : ''}"><div class="tm-meta"><b>${_tmWho(it)}</b> · ${hm}${_tmToTxt(it)}</div>${_tmItemBody(it)}</div>`;
}
function _teamThreadHtml() {
  const list = TEAM.msgs.slice(-60);
  return list.length ? list.map(_tmItemHtml).join('') : `<div class="sh-note">아직 메시지가 없습니다. 아래에 적거나 빠른 답을 누르세요.</div>`;
}
function _teamThreadRefresh() {
  const el = document.getElementById('tm-thread'); if (!el) return;
  el.innerHTML = _teamThreadHtml();
  el.scrollTop = el.scrollHeight;
  _teamImgFill(el);
  _teamMarkRead();
}
function _teamMarkRead() {
  if (!TEAM.unread && !TEAM.msgs.some(x => x.unread)) return;
  TEAM.msgs.forEach(x => { delete x.unread; });
  TEAM.unread = 0;
  _teamSaveMsgs();
  _teamChipRefresh();
  _teamHomeEnsure();
}
function teamChatOpen() {
  if (!TEAM.id) { teamOpen(); return; }
  const sh = uiSheetOpen('teammsg', `💬 ${escHtml(teamGroupName())}`, `<div class="tm-thread" id="tm-thread">${_teamThreadHtml()}</div>` +
    `<div class="tm-quick">${TEAM_QUICK.map(q => `<span class="tm-qk" ${act('teamQuick', q)}>${escHtml(q)}</span>`).join('')}</div>` +
    `<div class="tm-send"><div class="ui-btn tm-cam" ${act('teamPhotoPick', 'chat')} title="사진 보내기(찍기 · 고르기)" aria-label="사진 보내기">📷</div>` +
      `<input id="tm-tx" maxlength="${TEAM_TX_MAX}" placeholder="그룹 전체에 보낼 메시지" autocomplete="off"><div class="ui-btn primary" ${act('teamChatSend')}>보내기</div></div>` +
    `<div class="ui-btns" style="margin-top:6px;"><div class="ui-btn block sm" ${act('teamOpen')}>그룹 화면</div>${TEAM.mon ? `<div class="ui-btn block sm primary" ${act('teamPushOpen', '')}>📤 Push</div>` : ''}</div>`, { size: 'full' });
  const inp = sh.querySelector('#tm-tx');
  if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); teamChatSend(); } });
  _teamThreadRefresh();
  _teamChipRefresh();
}
async function teamChatSend() {
  const el = document.getElementById('tm-tx');
  const tx = el ? el.value : '';
  if (!_teamCleanTx(tx)) return false;
  if (el) el.value = '';
  return teamMsgSend(tx, []);
}
function teamQuick(q) { return teamMsgSend(q, []); }
// 받은 포인트 · 트랙을 지도에서
function teamItemShow(id) {
  const it = TEAM.msgs.find(x => x.id === id); if (!it || !it.pts) return;
  const ll = it.ty === 'pt' ? it.pts.map(p => [p.la, p.lo]) : it.pts.map(a => [a[0], a[1]]);
  uiSheetClose();
  try { cduOpenMap(); } catch (e) { _swallow(e); }
  try {
    if (ll.length === 1) leafMap.setView(ll[0], Math.max(leafMap.getZoom(), 11));
    else leafMap.fitBounds(L.latLngBounds(ll).pad(0.25));
  } catch (e) { _swallow(e); }
}
// 받은 포인트로 바로 가기(D→)
function teamItemDto(id, k) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'pt'); const p = it && it.pts[k];
  if (!p) return;
  uiSheetClose();
  try { mapDirectToPoint(_teamClean(p.n, 12).replace(/\s+/g, '') || 'PT', p.la, p.lo); uiToast(`D→ ${p.n}`); } catch (e) { _swallow(e); }
}

// ══════════════════════════════════════════════════════════════════
//  사진 — 줄이고(EXIF 지움) · 그룹 열쇠로 암호화해 중계에 파일로 올린다
// ══════════════════════════════════════════════════════════════════
// 보내기: 사진 → 긴 변 1600px 안팎 JPEG(450KB 넘으면 질 · 크기를 낮춘다) → AES-GCM(그룹 열쇠, 소식 id 에 묶음)
//   → POST 중계/주제?filename=…&message=NXTEAM|봉인한 설명  — 소식 하나에 파일과 설명이 함께 실린다.
// 받기: 설명을 풀고 중계가 붙인 파일 주소(https://ntfy.sh/file/…)에서 받아 풀어 기기(IndexedDB)에 둔다.
//   중계는 파일을 3시간쯤 뒤 지운다 — 받은 기기에는 남는다. 대화에서 밀려난 사진은 기기에서도 지운다.
const _teamImgUrls = new Map();          // id → blob: 주소(화면에 쓰는 동안)
let _teamImgDbP = null;
function _teamImgDb() {
  if (_teamImgDbP) return _teamImgDbP;
  _teamImgDbP = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no idb')); return; }
    const rq = indexedDB.open(appDbName('navaid-teamimg'), 1);
    rq.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains('img')) db.createObjectStore('img', { keyPath: 'id' }); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  _teamImgDbP.catch(() => { _teamImgDbP = null; });
  return _teamImgDbP;
}
function _teamImgTx(mode, fn) {
  return _teamImgDb().then(db => new Promise((res, rej) => {
    const tx = db.transaction('img', mode), rq = fn(tx.objectStore('img'));
    let out;
    if (rq) rq.onsuccess = () => { out = rq.result; };
    tx.oncomplete = () => res(out);
    tx.onerror = tx.onabort = () => rej(tx.error);
  }));
}
const _teamImgGet = id => _teamImgTx('readonly', st => st.get(id)).catch(() => null);
const _teamImgPut = rec => _teamImgTx('readwrite', st => st.put(rec));
// 대화에 없는 사진은 기기에서 지운다(all: 모두 — 그룹에서 나갈 때)
async function _teamImgGc(all) {
  try {
    const keep = new Set(all ? [] : TEAM.msgs.filter(x => x.ty === 'img').map(x => x.id));
    _teamImgUrls.forEach((u, k) => { if (!keep.has(k)) { try { URL.revokeObjectURL(u); } catch (e) { _swallow(e); } _teamImgUrls.delete(k); } });
    const keys = (await _teamImgTx('readonly', st => st.getAllKeys())) || [];
    const del = keys.filter(k => !keep.has(k));
    if (del.length) await _teamImgTx('readwrite', st => { del.forEach(k => st.delete(k)); return null; });
    return del.length;
  } catch (e) { _swallow(e); return 0; }
}
// 중계 파일 주소만 받는다(다른 곳에서 가져오게 하지 않는다)
function _teamImgUrlOk(u) {
  const base = SYNC_RELAY + 'file/';
  return typeof u === 'string' && u.startsWith(base) && /^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9]{1,16})?$/.test(u.slice(base.length));
}
// 암호화 — [1][iv 12][암호문] · 소식 id 를 함께 묶어(AAD) 다른 사진 파일로 바꿔치기하면 풀리지 않는다
const _teamImgAad = id => new TextEncoder().encode('skycompass-team-img|' + id);
async function _teamImgSeal(bytes, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: _teamImgAad(id) }, await _syKey(_unb64u(TEAM.key)), bytes));
  const out = new Uint8Array(13 + ct.length); out[0] = 1; out.set(iv, 1); out.set(ct, 13);
  return out;
}
async function _teamImgOpen(buf, id) {
  const bad = new Error('bad'); bad.bad = true;
  if (!(buf.length > 30 && buf[0] === 1)) throw bad;
  let pt;
  try { pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(1, 13), additionalData: _teamImgAad(id) }, await _syKey(_unb64u(TEAM.key)), buf.slice(13))); }
  catch (e) { throw bad; }
  if (!(pt[0] === 0xff && pt[1] === 0xd8)) throw bad;          // JPEG 만
  return pt;
}
// 줄이기 — 그림으로 다시 그려 JPEG 로(사진 속 EXIF · GPS 는 따라가지 않는다). 사진 방향(세로 촬영)은 맞춘다
function _teamImgEl(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); };
    im.src = u;
  });
}
async function _teamImgShrink(file) {
  let src = null;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) {
    try { src = await createImageBitmap(file); } catch (e2) { src = await _teamImgEl(file); }
  }
  const W0 = src.naturalWidth || src.width, H0 = src.naturalHeight || src.height;
  if (!(W0 > 0 && H0 > 0)) throw new Error('decode');
  let last = null, prevW = 0;
  try {
    for (const side of [TEAM_IMG_SIDE, 1280, 1024, 800]) {
      const s = Math.min(1, side / Math.max(W0, H0)), w = Math.max(1, Math.round(W0 * s)), h = Math.max(1, Math.round(H0 * s));
      if (w === prevW) continue;                                  // 이미 작은 사진 — 같은 크기로 다시 해 볼 것 없다
      prevW = w;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);              // 투명한 PNG 는 흰 바탕에
      g.drawImage(src, 0, 0, w, h);
      for (const q of [0.8, 0.68, 0.55]) {
        const b = await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
        if (!b) throw new Error('encode');
        last = { b, w, h };
        if (b.size <= TEAM_IMG_GOAL) return { bytes: new Uint8Array(await b.arrayBuffer()), w, h };
      }
    }
  } finally { try { if (src && src.close) src.close(); } catch (e) { _swallow(e); } }
  if (last && last.b.size <= TEAM_IMG_MAXB) return { bytes: new Uint8Array(await last.b.arrayBuffer()), w: last.w, h: last.h };
  throw new Error('big');
}
// 고르기 — 휴대폰은 '사진 찍기'와 '사진첩'을 함께 보여 준다
let _tmImgDraft = null;   // { bytes, w, h, url, to, from, tx }
function teamPhotoPick(from) {
  if (!TEAM.id) { teamOpen(); return false; }
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (f) teamPhotoPrep(f, from).catch(_swallow);
  });
  inp.click();
  return true;
}
async function teamPhotoPrep(file, from) {
  if (!TEAM.id || !file) return false;
  if (file.type && !/^image\//.test(file.type)) { uiAlert('사진 파일을 고르세요.'); return false; }
  if (file.size > 40 * 1024 * 1024) { uiAlert('사진이 너무 큽니다(40MB 넘음).'); return false; }
  const cap = from === 'chat' ? _tmVal('tm-tx') : '';
  let r;
  try { r = await _teamImgShrink(file); } catch (e) {
    uiAlert(e && e.message === 'big' ? '사진을 충분히 줄이지 못했습니다 — 다른 사진을 고르세요.' : '이 사진은 열 수 없습니다 — JPEG · PNG · WebP 사진을 고르세요.');
    return false;
  }
  teamPhotoCancel(true);
  _tmImgDraft = Object.assign(r, { url: URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' })), to: from === 'push' ? _tmPush.to.slice() : [], from: from === 'push' ? 'push' : 'chat', tx: _teamCleanTx(cap) });
  if (from === 'chat') { const el = document.getElementById('tm-tx'); if (el) el.value = ''; }
  _tmPhotoDraftOpen();
  return true;
}
function _tmPhotoDraftOpen() {
  const d = _tmImgDraft; if (!d) return;
  const toTxt = d.to.length ? d.to.map(id => `✈ ${escHtml((TEAM.members.get(id) || TEAM.peers.get(id) || {}).name || '?')}`).join(', ') : '그룹 전체';
  uiSheetOpen('teamimgsend', '📷 사진 보내기', `<div class="tm-prev"><img src="${d.url}" alt="보낼 사진"></div>` +
    `<div class="tm-imeta">${d.w}×${d.h} · ${Math.max(1, Math.round(d.bytes.length / 1024))}KB · 받는 쪽: ${toTxt}</div>` +
    _tmField('tm-icap', '설명(선택)', `maxlength="${TEAM_TX_MAX}" value="${escHtml(d.tx || '')}" placeholder="예: 표류자 발견 — 남쪽 0.5NM" autocomplete="off"`) +
    `<div class="ui-btns"><div class="ui-btn block" ${act('teamPhotoCancel')}>취소</div><div class="ui-btn block primary" ${act('teamPhotoSend')}>보내기</div></div>` +
    `<div class="rm-note">긴 변 ${TEAM_IMG_SIDE}px 안팎으로 줄이고 위치 정보(EXIF)를 지운 뒤, 그룹 열쇠로 암호화해 중계(ntfy.sh)에 올립니다. 중계는 파일을 약 3시간 뒤 지웁니다 — 받은 기기에는 남습니다.</div>`, { size: 'full' });
}
// 취소(quiet: 새 사진을 고르기 전에 지난 것을 치울 때)
function teamPhotoCancel(quiet) {
  const d = _tmImgDraft; _tmImgDraft = null;
  if (d && d.url) { try { URL.revokeObjectURL(d.url); } catch (e) { _swallow(e); } }
  if (quiet === true) return;
  if (d && d.from === 'push') teamPushOpen(); else teamChatOpen();
}
async function teamPhotoSend() {
  const d = _tmImgDraft;
  if (!d || !TEAM.id) return false;
  const tx = _teamCleanTx(_tmVal('tm-icap'));
  const it = Object.assign(_teamItem('img', d.to), { w: d.w, h: d.h, sz: d.bytes.length, img: 'ok' });
  if (tx) it.tx = tx;
  try { await _teamImgPut({ id: it.id, gid: TEAM.id, type: 'image/jpeg', data: d.bytes.buffer, w: d.w, h: d.h, t: it.t }); }
  catch (e) { uiAlert('사진을 기기에 담지 못했습니다(저장 공간이 모자랄 수 있습니다).'); return false; }
  _tmImgDraft = null;
  _teamImgUrls.set(it.id, d.url);                     // 미리 보기 주소를 대화에서 그대로 쓴다
  if (d.from === 'push') _tmPush.tx = '';
  teamChatOpen();
  const ok = await _teamSendItem(it);
  if (ok) { uiToast(`📷 사진을 ${d.to.length ? `${d.to.length}대에` : '그룹 전체에'} 보냈습니다`); _teamImgGc(); }
  return ok;
}
// 올리기 — 소식 하나(설명은 message, 파일은 몸통). 중계가 파일을 받았는지(attachment)도 본다
async function _teamImgPost(it) {
  if (!TEAM.id || navigator.onLine === false) { TEAM.err = '인터넷 없음'; return false; }
  try {
    const rec = await _teamImgGet(it.id);
    if (!rec || !rec.data) throw new Error('nodata');
    const payload = await _teamImgSeal(new Uint8Array(rec.data), it.id);
    const o = { m: TEAM.me, n: teamCallsign(), r: TEAM.mon ? 'mon' : 'ac', ty: 'img', id: it.id, to: it.to, t: it.t, w: it.w, h: it.h };
    if (it.tx) o.tx = it.tx;
    if (TEAM.gname) o.gn = TEAM.gname;
    const msg = 'NXTEAM|' + await syncSeal(o, TEAM.key);
    if (msg.length > 3800) throw new Error('too big');
    const r = await fetch(`${SYNC_RELAY}${teamTopic()}?filename=${_syRand(6)}.bin&message=${encodeURIComponent(msg)}`, { method: 'POST', body: new Blob([payload]), cache: 'no-store' });
    if (r.status === 413) throw new Error('relay big');
    if (r.status === 429) throw new Error('relay limit');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    let j = null; try { j = await r.json(); } catch (e) { _swallow(e); }
    if (j && !(j.attachment && j.attachment.url)) throw new Error('no file');
    TEAM.err = '';
    return true;
  } catch (e) {
    const k = e && e.message;
    TEAM.err = k === 'nodata' ? '사진이 기기에 없음' : k === 'too big' ? '설명이 너무 김' : k === 'relay big' ? '중계 한도(파일 크기 · 총량)'
      : k === 'relay limit' ? '중계 한도 — 잠시 뒤 다시' : k === 'no file' ? '중계가 파일을 받지 않음' : '중계에 닿지 못함';
    return false;
  }
}
// 받기 — 하나씩 차례로(중계 한도)
const _teamImgQ = [];
let _teamImgBusy = false;
function _teamImgQueue(id) {
  if (!_teamImgQ.includes(id)) _teamImgQ.push(id);
  _teamImgRun();
}
async function _teamImgRun() {
  if (_teamImgBusy) return;
  _teamImgBusy = true;
  try { while (_teamImgQ.length) await _teamImgFetch(_teamImgQ.shift()); } catch (e) { _swallow(e); } finally { _teamImgBusy = false; }
}
async function _teamImgFetch(id) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'img' && !x.mine);
  if (!it || it.img === 'ok' || !TEAM.id) return;
  const set = st => { it.img = st; _teamSaveMsgs(); _teamImgRefresh(id); };
  if (await _teamImgGet(id)) { set('ok'); return; }
  if (Date.now() > (it.exp || 0)) { set('exp'); return; }
  if (navigator.onLine === false) { set('fail'); return; }
  set('load');
  try {
    const r = await fetch(it.url, { cache: 'no-store' });
    if (r.status === 404 || r.status === 410) { set('exp'); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > TEAM_IMG_MAXB) { const e = new Error('bad'); e.bad = true; throw e; }
    const jpg = await _teamImgOpen(buf, id);
    if (!TEAM.msgs.includes(it)) return;               // 그 사이 그룹을 나갔다
    await _teamImgPut({ id, gid: TEAM.id, type: 'image/jpeg', data: jpg.buffer, w: it.w, h: it.h, t: it.t });
    set('ok');
  } catch (e) { set(e && e.bad ? 'bad' : 'fail'); }
}
function teamImgRetry(id) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'img' && !x.mine);
  if (!it) return false;
  if (it.img === 'fail' || it.img === 'wait') { it.img = 'wait'; _teamImgQueue(id); }
  return true;
}
// 말풍선 — 사진(누르면 크게) · 받는 중 · 지워짐 · 다시
const TEAM_IMG_ST = { wait: '📷 사진 받는 중…', load: '📷 사진 받는 중…', exp: '📷 사진이 중계에서 지워졌습니다(3시간 지남)', bad: '📷 사진을 열지 못했습니다', fail: '📷 사진을 받지 못했습니다 — 눌러서 다시', gone: '📷 사진이 이 기기에 없습니다' };
function _tmImgHtml(it) {
  const st = it.mine ? 'ok' : it.img || 'wait';
  const ar = it.w && it.h ? ` style="aspect-ratio:${it.w} / ${it.h}"` : '';
  const box = st === 'ok' ? `<div class="tm-img" ${act('teamImgView', it.id)}><img data-img="${it.id}" alt="사진"${ar}></div>`
    : `<div class="tm-img tm-img-st${st === 'fail' ? ' tap' : ''}"${st === 'fail' ? ` ${act('teamImgRetry', it.id)}` : ''}>${TEAM_IMG_ST[st] || '📷 사진'}</div>`;
  return `<div class="tm-imgw" data-imgbox="${it.id}">${box}${it.tx ? `<div class="tm-tx">${escHtml(it.tx).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
}
async function _teamImgSrc(id) {
  if (_teamImgUrls.has(id)) return _teamImgUrls.get(id);
  const rec = await _teamImgGet(id);
  if (!rec || !rec.data) return '';
  const u = URL.createObjectURL(new Blob([rec.data], { type: rec.type || 'image/jpeg' }));
  _teamImgUrls.set(id, u);
  return u;
}
function _teamImgFill(root) {
  if (!root) return;
  // 대화 맨 아래를 보고 있었으면 — 사진이 늦게 그려져 키가 늘어도 맨 아래에 둔다
  const stick = root.id === 'tm-thread' && root.scrollHeight - root.scrollTop - root.clientHeight < 40;
  root.querySelectorAll('img[data-img]').forEach(im => {
    if (im.getAttribute('src')) return;
    if (stick) im.addEventListener('load', () => { root.scrollTop = root.scrollHeight; }, { once: true });
    _teamImgSrc(im.dataset.img).then(u => {
      if (u) { im.src = u; return; }
      const box = im.closest('.tm-img');
      if (box) { box.className = 'tm-img tm-img-st'; box.removeAttribute('data-act'); box.textContent = TEAM_IMG_ST.gone; }
    }).catch(_swallow);
  });
}
function _teamImgRefresh(id) {
  const it = TEAM.msgs.find(x => x.id === id);
  const el = document.querySelector(`#tm-thread [data-imgbox="${id}"]`);
  if (it && el) { el.outerHTML = _tmImgHtml(it); _teamImgFill(document.getElementById('tm-thread')); }
}
// 크게 보기 · 저장
let _tmImgViewId = '';
async function teamImgView(id) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'img');
  if (!it) return false;
  const u = await _teamImgSrc(id);
  if (!u) { uiToast(TEAM_IMG_ST[it.mine ? 'gone' : it.img] || TEAM_IMG_ST.gone, 'warn'); return false; }
  _tmImgViewId = id;
  const tm = new Date(it.t), hm = `${String(tm.getHours()).padStart(2, '0')}:${String(tm.getMinutes()).padStart(2, '0')}`;
  uiSheetOpen('teamimg', '📷 사진', `<div class="tm-view"><img src="${u}" alt="사진"></div>` +
    `<div class="tm-imeta">${it.mine ? '내가 보냄' : _tmWho(it)} · ${hm}${_tmToTxt(it)}${it.w ? ` · ${it.w}×${it.h}` : ''}</div>` +
    (it.tx ? `<div class="tm-tx">${escHtml(it.tx).replace(/\n/g, '<br>')}</div>` : '') +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block" ${act('teamChatOpen')}>대화로</div><div class="ui-btn block primary" ${act('teamImgSave', id)}>저장 · 공유</div></div>`, { size: 'full' });
  return true;
}
async function teamImgSave(id) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'img');
  const rec = await _teamImgGet(id);
  if (!it || !rec || !rec.data) { uiToast(TEAM_IMG_ST.gone, 'warn'); return 'none'; }
  const d = new Date(it.t), p2 = v => String(v).padStart(2, '0');
  const name = `skycompass_${_teamClean(it.mine ? teamCallsign() : it.n, 16).replace(/[^\w가-힣-]+/g, '_') || 'photo'}_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.jpg`;
  const blob = new Blob([rec.data], { type: 'image/jpeg' });
  try {
    const f = new File([blob], name, { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return 'shared'; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    uiToast(`사진을 저장했습니다 — ${name}`);
    return 'download';
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); uiToast('사진을 저장하지 못했습니다', 'warn'); return 'fail'; }
}
// 앱을 다시 열면 — 받다 만 사진을 이어 받고, 대화에서 밀려난 사진은 지운다
setTimeout(() => {
  try {
    if (!TEAM.id) return;
    TEAM.msgs.forEach(x => { if (x.ty === 'img' && !x.mine && (x.img === 'wait' || x.img === 'load' || x.img === 'fail')) _teamImgQueue(x.id); });
    _teamImgGc();
  } catch (e) { _swallow(e); }
}, 3000);

// ══════════════════════════════════════════════════════════════════
//  화면 — Push(모니터링 → 항공기)
// ══════════════════════════════════════════════════════════════════
const _tmPush = { to: [], tab: 'msg', sel: new Set(), trk: '', tx: '' };
function _tmAcList() {
  const out = new Map();
  TEAM.members.forEach((m, id) => out.set(id, m.name));
  TEAM.peers.forEach((p, id) => { if (p.r === 'ac' && !out.has(id) && Date.now() - p.t < TEAM_GONE_MS) out.set(id, p.name); });
  return [...out.entries()];
}
function teamPushOpen(id) {
  if (!TEAM.id) { teamOpen(); return; }
  if (typeof id === 'string') { _tmPush.to = id ? [id] : []; _tmPush.sel.clear(); _tmPush.trk = ''; _tmPush.tx = ''; }
  _tmPushRender();
}
function _tmPushRender() {
  const keepTx = document.getElementById('tm-ptx'); if (keepTx) _tmPush.tx = keepTx.value;
  const acs = _tmAcList();
  const chip = (id, label) => `<span class="tm-chip2${(id ? _tmPush.to.includes(id) : !_tmPush.to.length) ? ' on' : ''}" ${act('teamPushTo', id)}>${label}</span>`;
  const tab = (k, label) => `<span class="tm-tab${_tmPush.tab === k ? ' on' : ''}" ${act('teamPushTab', k)}>${label}</span>`;
  let body = '';
  if (_tmPush.tab === 'msg') {
    body = `<textarea id="tm-ptx" rows="3" maxlength="${TEAM_TX_MAX}" placeholder="항공기에 보낼 메시지">${escHtml(_tmPush.tx)}</textarea>` +
      `<div class="ui-btns" style="margin-top:6px;"><div class="ui-btn block primary" ${act('teamPushGo')}>보내기</div></div>`;
  } else if (_tmPush.tab === 'pt') {
    const f = typeof tpFolders === 'function' ? tpFolders() : [];
    let rows = '', n = 0;
    f.forEach((fd, fi) => {
      if (!fd.pts.length || n >= 200) return;
      rows += `<div class="sh-sec">${escHtml(fd.name)}</div>`;
      fd.pts.forEach((p, pi) => {
        if (n++ >= 200) return;
        const k = `${fi}:${pi}`;
        rows += `<div class="sh-row tm-pick" ${act('teamPushPick', k)}><span class="rm-chk${_tmPush.sel.has(k) ? ' on' : ''}"></span><span><b>${escHtml(p.name)}</b><small>${_tpDMS(p.lat, true)} ${_tpDMS(p.lon, false)}</small></span></div>`;
      });
    });
    body = `<div class="ui-btns"><div class="ui-btn block sm" ${act('teamPushCenter')}>지도 가운데를 포인트로</div><div class="ui-btn block sm" ${act('teamPushFile', 'pt')}>파일에서(GPX · KML)</div></div>` +
      (rows || `<div class="sh-note">저장된 포인트가 없습니다 — 지도 가운데를 보내거나 파일에서 보내세요.</div>`) +
      `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary${_tmPush.sel.size ? '' : ' off'}" ${act('teamPushGo')}>고른 포인트 ${_tmPush.sel.size}개 보내기</div></div>`;
  } else if (_tmPush.tab === 'img') {
    body = `<div class="ui-btns"><div class="ui-btn block primary" ${act('teamPhotoPick', 'push')}>📷 사진 찍기 · 고르기</div></div>` +
      `<div class="sh-note">고른 사진을 미리 보고 설명을 붙여 보냅니다. 긴 변 ${TEAM_IMG_SIDE}px 안팎으로 줄이고 위치 정보(EXIF)를 지운 뒤 그룹 열쇠로 암호화해 올립니다.</div>`;
  } else {
    const f = typeof tpTrkFolders === 'function' ? tpTrkFolders() : [];
    let rows = '';
    f.forEach((fd, fi) => {
      if (!fd.trks.length) return;
      rows += `<div class="sh-sec">${escHtml(fd.name)}</div>`;
      fd.trks.forEach((t, ti) => {
        const k = `${fi}:${ti}`;
        rows += `<div class="sh-row tm-pick" ${act('teamPushPickTrk', k)}><span class="rm-chk${_tmPush.trk === k ? ' on' : ''}"></span><span><b>${escHtml(t.name)}</b><small>${(t.pts || []).length}점</small></span></div>`;
      });
    });
    body = `<div class="ui-btns"><div class="ui-btn block sm" ${act('teamPushFile', 'trk')}>파일에서(GPX · KML)</div></div>` +
      (rows || `<div class="sh-note">저장된 트랙이 없습니다 — 파일에서 보내세요.</div>`) +
      `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary${_tmPush.trk ? '' : ' off'}" ${act('teamPushGo')}>고른 트랙 보내기</div></div>`;
  }
  uiSheetOpen('teampush', '📤 Push — 항공기에 보내기', `<div class="sh-sec">받는 항공기</div>` +
    `<div class="tm-chips">${chip('', '전체')}${acs.map(([id, nm]) => chip(id, `✈ ${escHtml(nm)}`)).join('')}</div>` +
    `<div class="tm-tabs">${tab('msg', '💬 메시지')}${tab('pt', '📍 포인트')}${tab('trk', '〰 트랙')}${tab('img', '📷 사진')}</div>` + body +
    `<div class="rm-note">항공기는 받은 포인트 · 트랙을 곧바로 지도에 보고, 사진은 메시지 화면에서 봅니다. 받으면 '받음'이 돌아옵니다(메시지 화면).</div>`, { size: 'full' });
}
function teamPushTo(id) {
  if (!id) _tmPush.to = [];
  else _tmPush.to = _tmPush.to.includes(id) ? _tmPush.to.filter(x => x !== id) : _tmPush.to.concat(id);
  _tmPushRender();
}
function teamPushTab(k) { _tmPush.tab = k; _tmPushRender(); }
function teamPushPick(k) { if (_tmPush.sel.has(k)) _tmPush.sel.delete(k); else _tmPush.sel.add(k); _tmPushRender(); }
function teamPushPickTrk(k) { _tmPush.trk = _tmPush.trk === k ? '' : k; _tmPushRender(); }
async function _tmPushed(ok, what) {
  if (!ok) return false;
  uiToast(`📤 ${what}을(를) ${_tmPush.to.length ? `${_tmPush.to.length}대에` : '그룹 전체에'} 보냈습니다`);
  _tmPush.sel.clear(); _tmPush.trk = ''; _tmPush.tx = '';
  teamChatOpen();
  return true;
}
async function teamPushGo() {
  if (_tmPush.tab === 'msg') {
    const tx = _tmVal('tm-ptx');
    if (!_teamCleanTx(tx)) { uiToast('보낼 메시지를 적어 주세요', 'warn'); return false; }
    return _tmPushed(await teamMsgSend(tx, _tmPush.to), '메시지');
  }
  if (_tmPush.tab === 'pt') {
    const f = tpFolders();
    const pts = [..._tmPush.sel].map(k => { const [fi, pi] = k.split(':').map(Number); return f[fi] && f[fi].pts[pi]; }).filter(Boolean);
    if (!pts.length) { uiToast('보낼 포인트를 고르세요', 'warn'); return false; }
    return _tmPushed(await teamPushPoints(pts, _tmPush.to), `포인트 ${pts.length}개`);
  }
  const [fi, ti] = (_tmPush.trk || '').split(':').map(Number);
  const fd = tpTrkFolders()[fi], t = fd && fd.trks[ti];
  if (!t) { uiToast('보낼 트랙을 고르세요', 'warn'); return false; }
  return _tmPushed(await teamPushTrack(t, _tmPush.to), `트랙 "${t.name}"`);
}
// 지도 가운데 — 지도를 그 자리로 옮기고 누른다(수색 지점 등)
async function teamPushCenter() {
  let c; try { c = leafMap.getCenter(); } catch (e) { return false; }
  const name = await uiPrompt(`지도 가운데(${_tpDMS(c.lat, true)} ${_tpDMS(c.lng, false)})를 보냅니다 — 포인트 이름`, 'PT1');
  if (name === null) return false;
  return _tmPushed(await teamPushPoints([{ name: name || 'PT1', lat: c.lat, lon: c.lng }], _tmPush.to), '포인트');
}
function teamPushFile(kind) {
  _tpPickFile(async (text, fname) => {
    const base = String(fname || '').replace(/\.[^.]+$/, '');
    if (kind === 'pt') {
      let pts = []; try { pts = _parsePointsFile(text); } catch (e) { _swallow(e); }
      if (!pts.length) { uiAlert('파일에서 포인트를 찾지 못했습니다.\n(GPX wpt / KML Placemark Point 지원)'); return; }
      if (!(await uiConfirm(`"${base}"의 포인트 ${pts.length}개를 ${_tmPush.to.length ? `${_tmPush.to.length}대에` : '그룹 전체에'} 보낼까요?`, { okText: '보내기' }))) return;
      _tmPushed(await teamPushPoints(pts, _tmPush.to, base), `포인트 ${pts.length}개`);
    } else {
      let pts = []; try { pts = _parseTrackFile(text); } catch (e) { _swallow(e); }
      if (pts.length < 2) { uiAlert('파일에서 트랙(경로)을 찾지 못했습니다.\n(GPX rte/trk / KML LineString 지원)'); return; }
      if (!(await uiConfirm(`"${base}" 트랙(${pts.length}점)을 ${_tmPush.to.length ? `${_tmPush.to.length}대에` : '그룹 전체에'} 보낼까요?`, { okText: '보내기' }))) return;
      _tmPushed(await teamPushTrack({ name: base, pts }, _tmPush.to), `트랙 "${base}"`);
    }
  });
}

// ── 초대 링크로 열렸을 때(#grp= · 예전 #team=) ──
function teamCheckHash() {
  const g = /[#&]grp=([^&]+)/.exec(location.hash || ''), m = /[#&]team=([^&]+)/.exec(location.hash || '');
  if (!g && !m) return false;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  try { if (typeof splashStart === 'function') splashStart(); } catch (e) { _swallow(e); }
  return g ? teamJoinLink(decodeURIComponent(g[1])) : teamJoin(m[1]);
}
setTimeout(teamCheckHash, 1500);
window.addEventListener('hashchange', teamCheckHash);

try { if (TEAM.id && !teamGroups().some(g => g.id === TEAM.id)) _teamGroupRemember(); } catch (e) { _swallow(e); }
_teamHomeEnsure();
_SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => ACT(act('teamOpen'), '위치 공유', TEAM.id ? (TEAM.on ? `항공기 · 공유 중 — ${teamGroupName()}` : TEAM.mon ? `모니터링 중 — ${teamGroupName()}` : `${teamGroupName()} · 공유 꺼짐`) : '그룹을 만들어 항공기 위치 · 메시지 · 포인트 · 트랙을 나눈다(암호화 중계)') });
appRegister({ followBtnPress, followMine, teamTrackOn, teamTrackOff, teamUseHandPos, teamOpen, teamCreate, teamSwitch, teamGroupForget, teamGroupsOpen, teamCreateOpen, teamCreateGo, teamJoinOpen, teamJoinGo, teamInviteOpen, teamInviteShare, teamStart, teamStop, teamLeave, teamNameSet, teamViewToggle,
  teamMonitorStart, teamMonitorStop, teamFocus, teamChatOpen, teamChatSend, teamQuick, teamMsgRetry, teamItemShow, teamItemDto,
  teamPushOpen, teamPushTo, teamPushTab, teamPushPick, teamPushPickTrk, teamPushGo, teamPushCenter, teamPushFile,
  teamPhotoPick, teamPhotoSend, teamPhotoCancel, teamImgView, teamImgSave, teamImgRetry });

(function teamCss() {
  const st = document.createElement('style');
  st.textContent = `
.team-ic { pointer-events:auto; } .team-ic .team-l { position:absolute; left:24px; top:2px; white-space:nowrap; font:700 11px/1.2 -apple-system,Segoe UI,Roboto,sans-serif; text-shadow:0 0 3px #000, 0 0 3px #000; }
.st-chip.tm-chip { border-color:#b04cd0; color:#e9a6ff; background:rgba(40,8,48,.9); } .st-chip.tm-chip.tm-new { background:#6a1b9a; color:#fff; border-color:#e9a6ff; }
.tm-st { margin:6px 0; padding:6px 10px; border-radius:10px; background:rgba(255,255,255,.05); color:#9fb0bf; font-size:12.5px; font-weight:600; } .tm-st.on { color:#e9a6ff; background:rgba(224,64,251,.1); }
.tm-gh { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:15px; color:#f3e5ff; margin:2px 0 4px; } .tm-code { font:800 13px/1 ui-monospace,Menlo,Consolas,monospace; letter-spacing:1.5px; color:#e9a6ff; border:1px solid #6a3a80; border-radius:6px; padding:4px 7px; }
.tm-gsw { margin-left:auto; cursor:pointer; display:inline-flex; align-items:center; gap:4px; font-size:12.5px; font-weight:700; color:#e9a6ff; border:1px solid #6a3a80; border-radius:14px; padding:5px 10px; background:rgba(224,64,251,.08); white-space:nowrap; } .tm-gsw svg.ic { width:14px; height:14px; }
.tm-glist { display:flex; flex-direction:column; gap:6px; margin:4px 0 8px; }
.tm-grp { display:flex; align-items:stretch; border:1px solid #3a2a48; background:#141019; border-radius:10px; min-height:48px; } .tm-grp.cur { border-color:#e040fb; background:rgba(224,64,251,.12); }
.tm-gpick { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; justify-content:center; gap:2px; padding:7px 10px; cursor:pointer; }
.tm-gpick b { font-size:14px; color:#f3e5ff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .tm-gpick span { font-size:12px; color:#9fb0bf; } .tm-gc { font-style:normal; font-family:ui-monospace,Menlo,Consolas,monospace; letter-spacing:.5px; }
.tm-now { font:700 11px/16px -apple-system,Segoe UI,Roboto,sans-serif; color:#fff; background:#8e24aa; border-radius:6px; padding:0 5px; vertical-align:1px; }
.tm-gx { flex:none; display:flex; align-items:center; justify-content:center; width:44px; cursor:pointer; color:#8a94a0; font-size:15px; border-left:1px solid #2a2234; }
.tm-big { text-align:center; font:800 30px/1.2 ui-monospace,Menlo,Consolas,monospace; letter-spacing:4px; color:#f3e5ff; margin:6px 0 2px; }
.tm-roles { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:8px 0; }
.tm-role { border:1px solid #3a2a48; background:#141019; border-radius:10px; padding:10px; cursor:pointer; min-height:44px; display:flex; flex-direction:column; gap:3px; }
.tm-role b { font-size:14px; color:#e6edf3; } .tm-role small { font-size:12px; color:#9fb0bf; } .tm-role.on { border-color:#e040fb; background:rgba(224,64,251,.14); } .tm-role.on b, .tm-role.on small { color:#f3c6ff; }
.tm-row { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 2px; border-bottom:1px solid rgba(255,255,255,.06); font-size:12.5px; }
.tm-who { display:flex; flex-direction:column; min-width:0; } .tm-who b { color:#e9a6ff; } .tm-who span { color:#9fb0bf; } .tm-acts { display:flex; gap:5px; flex:none; }
.tm-src { display:inline-block; margin-left:4px; padding:0 5px; border-radius:6px; border:1px solid #ffb74d; color:#ffcc80; font-size:11px; font-weight:700; line-height:16px; vertical-align:1px; }
.tm-badge { display:inline-block; min-width:18px; padding:0 5px; border-radius:9px; background:#e040fb; color:#fff; font-size:12px; line-height:18px; }
.tm-f { display:block; margin:8px 0; } .tm-f span { display:block; font-size:12px; color:#9fb0bf; margin-bottom:4px; font-weight:700; }
.tm-f input, .tm-send input, #tm-ptx { width:100%; box-sizing:border-box; min-height:42px; padding:8px 12px; border-radius:8px; background:#0a1116; border:1px solid #2a3a4a; color:#e6edf3; font-size:16px; font-family:inherit; }
#tm-ptx { resize:vertical; }
.tm-thread { max-height:46vh; min-height:120px; overflow-y:auto; display:flex; flex-direction:column; gap:6px; padding:4px 2px 8px; }
.tm-msg { align-self:flex-start; max-width:86%; background:#17202a; border:1px solid #263544; border-radius:10px 10px 10px 3px; padding:6px 9px; }
.tm-msg.me { align-self:flex-end; background:#2a1436; border-color:#5d2f73; border-radius:10px 10px 3px 10px; } .tm-msg.dm { border-color:#e040fb; }
.tm-meta { font-size:11.5px; color:#8fa3b5; margin-bottom:2px; } .tm-meta b { color:#e9a6ff; } .tm-fail { color:#ff8a80; cursor:pointer; text-decoration:underline; }
.tm-tx { font-size:14px; color:#eef3f7; line-height:1.4; word-break:break-word; }
.tm-pts { display:flex; flex-wrap:wrap; gap:4px; margin:4px 0; } .tm-pt { font-size:12px; color:#dfe8ef; background:rgba(255,255,255,.06); border-radius:6px; padding:2px 6px; }
.tm-pt i { font-style:normal; font-weight:800; color:#ffcc80; cursor:pointer; margin-left:2px; padding:0 3px; }
.tm-iacts { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:4px; } .tm-iacts small { color:#8fa3b5; font-size:11.5px; }
.tm-quick { display:flex; gap:5px; flex-wrap:wrap; margin:4px 0 6px; }
.tm-qk, .tm-chip2, .tm-tab { cursor:pointer; border:1px solid #3a4a5a; border-radius:14px; padding:6px 11px; font-size:13px; color:#cfe0ee; background:#0f1820; min-height:20px; }
.tm-chip2.on, .tm-tab.on { border-color:#e040fb; color:#f3c6ff; background:rgba(224,64,251,.16); }
.tm-chips, .tm-tabs { display:flex; gap:6px; flex-wrap:wrap; margin:4px 0 8px; } .tm-tabs { margin-top:10px; }
.tm-send { display:flex; gap:6px; align-items:stretch; } .tm-send input { flex:1 1 auto; min-width:0; }
.tm-send .tm-cam { flex:none; min-width:44px; padding:0 10px; font-size:18px; display:flex; align-items:center; justify-content:center; }
.tm-img { margin:2px 0 4px; border-radius:8px; overflow:hidden; background:#0b1218; cursor:zoom-in; max-width:260px; }
.tm-img img { display:block; width:100%; height:auto; max-height:300px; object-fit:cover; min-height:60px; }
.tm-img.tm-img-st { cursor:default; padding:16px 12px; font-size:13px; color:#9fb0bf; border:1px dashed #3a4a5a; } .tm-img.tm-img-st.tap { cursor:pointer; color:#ffcc80; border-color:#ffb74d; }
.tm-prev, .tm-view { display:flex; justify-content:center; background:#05090c; border-radius:10px; overflow:hidden; margin:4px 0 6px; }
.tm-prev img { display:block; max-width:100%; max-height:46vh; object-fit:contain; } .tm-view img { display:block; max-width:100%; max-height:66vh; object-fit:contain; }
.tm-imeta { font-size:12px; color:#9fb0bf; margin:2px 0 6px; }
.pp-dto.tm-pp { background:#4a148c; }
#follow-btn.trk { background: rgba(40,8,48,0.92); border-color: #e040fb; color: #f3c6ff; box-shadow: 0 0 8px rgba(224,64,251,0.45); }
#follow-pop { display:none; position:absolute; z-index:1265; width:236px; box-sizing:border-box; padding:6px; overflow-y:auto; overscroll-behavior:contain;
  background:rgba(8,14,20,0.97); border:1px solid #3a4653; border-radius:10px; box-shadow:0 8px 22px rgba(0,0,0,.6); flex-direction:column; gap:5px; }
#follow-pop.open { display:flex; }
#follow-pop .fp-h { display:flex; align-items:center; gap:5px; font:800 11.5px/1.2 -apple-system,Segoe UI,Roboto,sans-serif; color:#9fb0bf; padding:4px 4px 0; }
#follow-pop .fp-h small { font-weight:600; color:#6f8293; }
#follow-pop .fp-h svg.ic { width:13px; height:13px; color:#e9a6ff; }
#follow-pop .fp-b { display:grid; grid-template-columns:20px 1fr; column-gap:8px; align-items:center; text-align:left; min-height:44px; padding:6px 9px; box-sizing:border-box;
  background:rgba(20,26,32,0.95); border:1px solid #3a4653; border-radius:8px; color:#e6edf3; cursor:pointer; touch-action:manipulation; font-family:inherit; }
#follow-pop .fp-b svg.ic { grid-row:1 / span 2; width:18px; height:18px; color:#ffcc44; }
#follow-pop .fp-b b { font-size:13.5px; } #follow-pop .fp-b small { font-size:11.5px; color:#9fb0bf; grid-column:2; }
#follow-pop .fp-ac { border-color:#6a3a80; } #follow-pop .fp-ac svg.ic { color:#e040fb; } #follow-pop .fp-ac b { color:#f3c6ff; }
#follow-pop .fp-off { opacity:.85; } #follow-pop .fp-off svg.ic { color:#8a94a0; }
#follow-pop .fp-note { font-size:12px; color:#9fb0bf; padding:6px 6px 8px; line-height:1.35; }`;
  document.head.appendChild(st);
})();
