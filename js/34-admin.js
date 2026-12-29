// ══════════════════════════════════════════════════════════════════
//  34-admin — 🛡 관리자 모드: 위치 공유의 모든 방에 비밀번호 없이 들어간다
// ══════════════════════════════════════════════════════════════════
// 여는 곳: 시작 화면(#splash-adm — 💡 건의사항 오른쪽) · 설정 → 앱 · 위치 공유 화면(관리자 모드일 때).
// 관리자 모드도 다른 것은 모두 같다 — 위치 공유 방에 비밀번호 없이 들어가는 것만 더한다.
//
// · 그룹 열쇠는 번호 + 비밀번호에서 나온다(29-team _teamDerive) — 중계도 운영자도 모른다. 그래서 그룹을 쓰는 기기가
//   그 열쇠를 '관리자 공개 열쇠'로 봉해 중계에 맡긴다(/relay/v1/keys · 그룹마다 하루 한 번 · 30일 안 오면 중계가 지운다).
//   봉한 상자는 누가 받아도 관리자만 연다(ECDH P-256 → SHA-256 → AES-256-GCM, 33-feedback 와 같은 꼴).
// · 관리자 비밀번호는 어디에도 두지 않는다 — 비밀번호로 잠근 관리자 개인 열쇠만 둔다(PBKDF2-SHA-256 31만 번 → AES-256-GCM).
//   건의사항(33-feedback)의 관리자 열쇠와는 다른 열쇠 · 다른 비밀번호다. 한글 자판인 채로 쳐도 같은 글쇠의 영문으로 맞춘다(fbQwerty).
//   열쇠 · 비밀번호를 바꿀 때는 새 P-256 열쇠쌍을 만들어 개인 열쇠({e: pkcs8})를 새 비밀번호로 잠가 ADM_KEYS 를 바꾼다
//   (그 전에 맡겨진 상자는 새 열쇠로 열리지 않는다 — 기기들이 하루 안에 새로 맡긴다).
// · 관리자 모드는 이 기기에만 남는다(admKey — 동기화 · 백업에 넣지 않음). '관리자 모드 끄기'로 지운다.
// · 관리자 모드로 보내는 소식에는 a:1 을 실어, 그룹 사람들 화면에 이름 앞 🛡 가 붙는다(몰래 보지 않는다).
const ADM_KEYS = {
  pub: 'BNxja69t2yjy5J6y1Wp+zVrmylIUrVueOmxxP23atfYuvSjdHLpyVk0OykhIQ0C5CCjo01nuUxHiMOUBk9Praa4=',
  lock: { s: 'a+DKbeZwpur1WJCQBoLvNQ==', i: 'D/ZUUevCRHxhaCOr', n: 310000, c: 'FbueiCDDgx2qOjaFyLdFxIpwgsSQpb1WLyXbfgsjzch0Fs0vBRxZkEt3rZh2IX0csDXYXFwIbNUs+mee15doqtJxuAxZ+IKON/q5BQ0yZfNTx8KA+d+uxJHniN93rrvbV70qjoNiVyvld+PJi8WrA5nrCoeYipfTjoPNrXNB8QMwFUEE51+Fj9mIYfC3JfCt5G0LF4ifuCN1/V0R/STE2xS/uGiLVLNBu/Wh113XlA/WVIp8O3yRf53OgaJ/O/p0SjnKWkIiFpTr0MaUpMmysg==' },
};
const ADM_ESC_KEY = 'teamEsc', ADM_ESC_MS = 24 * 3600e3, ADM_ESC_RETRY_MS = 5 * 60e3, ADM_ESC_MAX = 60;
const ADM = { on: false, priv: null, list: [], at: 0 };
try { ADM.on = !!appStore.str('admKey'); } catch (e) { _swallow(e); }
function admIsOn() { return ADM.on; }
const _admP = { name: 'ECDH', namedCurve: 'P-256' };

// ── 봉하기(누구나 — 그룹 열쇠 맡기기) · 관리자 열쇠 풀기 ──
async function admSeal(obj) {
  const S = crypto.subtle;
  const pub = await S.importKey('raw', b64Dec(ADM_KEYS.pub), _admP, false, []);
  const eph = await S.generateKey(_admP, true, ['deriveBits']), ephRaw = new Uint8Array(await S.exportKey('raw', eph.publicKey));
  const k = await _fbAes(await S.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256), ephRaw), iv = crypto.getRandomValues(new Uint8Array(12));
  return { e: b64Enc(ephRaw), i: b64Enc(iv), c: b64Enc(new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj))))) };
}
async function admUnlock(pw) {
  if (!(window.crypto && crypto.subtle) || !pw) return false;
  const S = crypto.subtle, L = ADM_KEYS.lock;
  let e;
  try {
    const base = await S.importKey('raw', new TextEncoder().encode(fbQwerty(pw)), 'PBKDF2', false, ['deriveKey']);
    const k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64Dec(L.s), iterations: L.n }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    e = JSON.parse(new TextDecoder().decode(await S.decrypt({ name: 'AES-GCM', iv: b64Dec(L.i) }, k, b64Dec(L.c)))).e;
    ADM.priv = await S.importKey('pkcs8', b64Dec(e), _admP, false, ['deriveBits']);
  } catch (err) { return false; }   // 비밀번호가 다르다(AES-GCM 이 풀리지 않는다)
  appStore.setStr('admKey', e);
  ADM.on = true; ADM.list = []; ADM.at = 0;
  return true;
}
async function _admPriv() {
  if (ADM.priv) return ADM.priv;
  const e = appStore.str('admKey');
  if (!e) { ADM.on = false; return null; }
  try { ADM.priv = await crypto.subtle.importKey('pkcs8', b64Dec(e), _admP, false, ['deriveBits']); } catch (err) { appStore.del('admKey'); ADM.on = false; return null; }
  return ADM.priv;
}

// ── 그룹 열쇠 맡기기 — 그룹을 쓰는 동안 하루 한 번(29-team teamTick 이 부른다). 몸통은 글(text/plain)로 ──
let _admEscBusy = false;
const _admEscTry = new Map();
async function teamEscrow(force) {
  if (!TEAM.id || !TEAM.key || !(window.crypto && crypto.subtle)) return false;
  const now = Date.now(), done = appStore.get(ADM_ESC_KEY, {}) || {};
  if (!force && (now - (+done[TEAM.id] || 0) < ADM_ESC_MS || now - (_admEscTry.get(TEAM.id) || 0) < ADM_ESC_RETRY_MS)) return false;
  if (_admEscBusy) return false;
  _admEscBusy = true; _admEscTry.set(TEAM.id, now);
  const id = TEAM.id;
  try {
    const box = await admSeal({ v: 1, id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: !!TEAM.pw, t: now });
    const r = await fetch(SYNC_RELAY + 'v1/keys', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id, box }) });
    if (!r.ok) return false;
    const m = appStore.get(ADM_ESC_KEY, {}) || {};
    m[id] = now;
    appStore.set(ADM_ESC_KEY, Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, ADM_ESC_MAX)));
    return true;
  } catch (e) { return false; } finally { _admEscBusy = false; }
}

// ── 모든 방(관리자) — 맡긴 상자를 받아 연다. 그룹마다 가장 최근에 맡긴, 열리는 상자 하나 ──
async function admRooms() {
  const priv = await _admPriv();
  if (!priv) return null;
  const r = await fetch(SYNC_RELAY + 'v1/keys', { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), now = Number(j && j.now) || Math.floor(Date.now() / 1000), by = new Map();
  for (const k of (j && Array.isArray(j.keys) ? j.keys : [])) {
    if (!k || by.has(k.id)) continue;
    try {
      const o = await fbUnseal(k.box, priv);
      if (!o || o.id !== k.id || !_teamIdOk(o.id) || typeof o.key !== 'string' || !/^[\w-]{40,48}$/.test(o.key)) continue;
      by.set(o.id, { id: o.id, key: o.key, code: _teamCodeOk(o.code) ? o.code : '', gname: _teamCleanG(o.gname), pw: !!o.pw, ago: Math.max(0, now - (Number(k.seen) || now)) * 1000 });
    } catch (e) { /* 관리자 열쇠로 열리지 않는 상자 — 건너뛴다 */ }
  }
  ADM.list = [...by.values()];
  ADM.at = Date.now();
  return ADM.list;
}
// 관리자로 들어가기 — 비밀번호 없이(맡긴 열쇠로). 지금 다른 그룹에 있으면 바꿀지 먼저 묻는다
async function teamAdminJoin(id) {
  if (!ADM.on) return false;
  const g = ADM.list.find(x => x.id === id);
  if (!g) { uiToast('목록에 없는 방입니다 — ↻ 로 새로 받아 주세요', 'warn'); return false; }
  if (TEAM.id === g.id && TEAM.key === g.key) { teamOpen(); return true; }
  if (TEAM.id && !(await uiConfirm(`🛡 "${_teamGName(g)}" 방으로 바꿀까요?\n\n지금 그룹(${teamGroupName()}${TEAM.on ? ' · 위치 공유 중' : TEAM.mon ? ' · 모니터링 중' : ''})에서 나갑니다. 지금 그룹은 '내 그룹' 목록에 남습니다.`,
      { okText: '들어가기', cancelText: '그대로 두기' }))) return false;
  _teamReset();
  Object.assign(TEAM, { id: g.id, key: g.key, code: g.code, gname: g.gname, pw: g.pw, listed: false, me: TEAM.me || _syRand(6), on: false, mon: false, wasOn: false, since: Date.now() - TEAM_BACK_MS });
  if (!_teamClean(TEAM.name)) TEAM.name = '관리자';
  _teamSave();
  _teamHello();
  uiToast(`🛡 관리자로 "${teamGroupName()}"에 들어왔습니다 — 그룹 사람들에게 이름 앞에 🛡 가 붙어 보입니다`, '', 7000);
  teamOpen();
  _teamChanged();
  return true;
}

// ── 화면 ──
// 로그인 · 관리자 화면. 시작 화면에서 누르면 로그인 뒤 앱으로 들어가 '모든 방'을 연다
async function adminOpen() {
  if (!ADM.on) {
    if (!(window.crypto && crypto.subtle)) { uiAlert('이 주소에서는 관리자 열쇠를 풀 수 없습니다 — https 주소에서 여십시오.'); return false; }
    const pw = await uiPrompt('🛡 관리자 비밀번호', '', { password: true, okText: '로그인', cancelText: '닫기', id: 'adm-login' });
    if (pw == null || pw === '') return false;
    if (!(await admUnlock(pw))) { uiAlert('관리자 비밀번호가 다릅니다.'); return false; }
    uiToast('🛡 관리자 모드를 켰습니다 — 위치 공유의 모든 방에 비밀번호 없이 들어갑니다', '', 6000);
  }
  try { if (typeof splashOn !== 'undefined' && splashOn) splashStart(); } catch (e) { _swallow(e); }
  teamAdminOpen();
  return true;
}
async function adminOff() {
  if (!ADM.on) return false;
  if (!(await uiConfirm('🛡 관리자 모드를 끌까요?\n이 기기에서 관리자 열쇠를 지웁니다. 다시 켜려면 관리자 비밀번호를 넣어야 합니다.', { okText: '관리자 모드 끄기', danger: true }))) return false;
  appStore.del('admKey');
  Object.assign(ADM, { on: false, priv: null, list: [], at: 0 });
  uiToast('관리자 모드를 껐습니다');
  if (uiSheetIsOpen('team')) teamOpen();
  _teamChanged();
  return true;
}
function teamAdminOpen() {
  if (!ADM.on) { adminOpen(); return; }
  _tmView = 'admin';
  uiSheetOpen('team', '🛡 관리자 모드', `<div class="tm-st on">🛡 관리자 모드 — 위치 공유의 모든 방에 비밀번호 없이 들어갑니다</div>` +
    `<div class="sh-sec tm-rh">모든 방<span class="tm-rr" ${act('admRoomsLoad')} title="방 목록 새로 받기">↻ 새로</span></div>` +
    `<div class="tm-glist" id="adm-rooms"><div class="sh-note">방 목록을 받는 중…</div></div>` +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('teamOpen')}>${TEAM.id ? '지금 그룹 화면' : '위치 공유 화면'}</div><div class="ui-btn block danger" ${act('adminOff')}>관리자 모드 끄기</div></div>` +
    `<div class="rm-note">이 앱을 쓰는 기기들이 그룹 열쇠를 관리자 열쇠로 봉해 맡긴 방입니다(그룹을 쓰는 동안 하루 한 번 · 30일 동안 쓰지 않으면 빠짐). ` +
    `관리자로 들어가면 그룹 사람들에게 이름 앞에 🛡 가 붙어 보입니다. 관리자 모드는 이 기기에만 남습니다(동기화 · 백업에 넣지 않음).</div>`);
  admRoomsLoad();
}
let _admSeq = 0;
async function admRoomsLoad() {
  const seq = ++_admSeq, box = () => (seq === _admSeq ? document.getElementById('adm-rooms') : null);
  if (!box()) return null;
  box().innerHTML = '<div class="sh-note">방 목록을 받는 중…</div>';
  let list;
  try { list = await admRooms(); } catch (e) { list = null; }
  const b = box();
  if (!b) return list;
  if (!list) { b.innerHTML = '<div class="sh-note">방 목록을 받지 못했습니다 — 인터넷 연결을 확인하고 ↻ 를 눌러 주세요.</div>'; return null; }
  b.innerHTML = list.length ? list.map(g => {
    const cur = g.id === TEAM.id && g.key === TEAM.key;
    return `<div class="tm-grp${cur ? ' cur' : ''}" data-adm="${escHtml(g.id)}"><div class="tm-gpick" ${act('teamAdminJoin', g.id)}>` +
      `<b>${escHtml(_teamGName(g))}${g.pw ? ' <span class="tm-lock" title="비밀번호 방">🔒</span>' : ''}${cur ? ' <span class="tm-now">지금 그룹</span>' : ''}</b>` +
      `<span>${g.code ? `<i class="tm-gc">${teamCodeFmt(g.code)}</i>` : '팀 QR'} · ${g.ago < 60e3 ? '방금' : _tmWhen(Date.now() - g.ago)} 맡김${g.pw ? ' · 비밀번호 없이 들어감' : ''}</span></div></div>`;
  }).join('') : '<div class="sh-note">아직 맡겨진 방이 없습니다 — 새 앱으로 그룹을 쓰는 기기가 생기면 여기에 뜹니다.</div>';
  return list;
}
appRegister({ adminOpen, adminOff, teamAdminOpen, teamAdminJoin, admRoomsLoad });
