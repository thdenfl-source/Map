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
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('admOpsOpen')}>📡 수집 상태(서버)</div><div class="ui-btn block" ${act('admErrOpen')}>🐞 오류 모음(14일)</div></div>` +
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

// ── 📡 수집 상태(서버) — 기기에서 받은 것(자료 유효기간 화면)과 달리, 지금 서버에 올라 있는 자료를 바로 본다 ──
// 자료마다 만든 시각(generated) · 차트 수집 상태(chart-status: 실패 까닭 · 저장소 크기) · 수집 작업(Actions)의 마지막 결과.
// 기준 시간(maxH)을 넘으면 ⚠ — 수집 간격의 몇 배(GitHub 예약이 한두 시간 늦는 일은 넘긴다).
const ADM_OPS = [
  { name: 'ATIS', b: 'atis-data', f: 'atis.json', maxH: 2 },
  { name: 'METAR · TAF · SIGMET', b: 'wx-data', f: 'metar.json', maxH: 2 },
  { name: '해상특보 · 파고', b: 'wx-data', f: 'marine.json', maxH: 2 },
  { name: 'NOTAM', b: 'notam-data', f: 'notam.json', maxH: 6 },
  { name: 'eAIP 갱신', b: 'aip-data', f: 'aip.json', maxH: 30 },
  { name: '차트', b: 'chart-data', f: 'charts.json', maxH: 50 },
];
function _admAgo(ms) { const m = Math.round(ms / 6e4); return m < 60 ? `${m}분` : m < 2880 ? `${Math.round(m / 60)}시간` : `${Math.round(m / 1440)}일`; }
async function admOpsCollect() {
  const now = Date.now();
  const rows = await Promise.all(ADM_OPS.map(async o => {
    try {
      const j = (await relayJson(o.b, o.f, { ms: 12000 })).j, g = Date.parse(j.generated || '');
      const age = isFinite(g) ? now - g : null, n = j.count ?? (j.charts || j.list || j.notams || []).length;
      return Object.assign({}, o, { age, n, warn: age == null || age > o.maxH * 3600e3 });
    } catch (e) { return Object.assign({}, o, { err: (e && e.message) || '받지 못함', warn: true }); }
  }));
  let st = null, runs = null;
  try { st = (await relayJson('chart-status', 'status.json', { ms: 8000 })).j; } catch (e) { st = null; }
  try {
    const r = await fetchTo(`https://api.github.com/repos/${DATA_RELAY_REPOS[0]}/actions/runs?per_page=40`, { headers: { accept: 'application/vnd.github+json' }, cache: 'no-store' }, 12000);
    if (r.ok) {
      const last = {};
      ((await r.json()).workflow_runs || []).forEach(w => { if (!last[w.name]) last[w.name] = w; });
      runs = Object.values(last).map(w => ({ name: w.name, st: w.status, c: w.conclusion, at: Date.parse(w.updated_at || w.created_at || ''), url: w.html_url }));
    }
  } catch (e) { runs = null; }
  return { rows, st, runs, at: now };
}
function admOpsHtml(d) {
  const li = (warn, b, t) => `<div class="br-li${warn ? ' warn' : ''}"><b>${warn ? '⚠ ' : ''}${escHtml(b)}</b> — ${escHtml(t)}</div>`;
  const runOk = w => w.st !== 'completed' || w.c === 'success' || w.c === 'skipped';
  return `<div class="br-sec"><div class="br-h">서버 자료(${escHtml(DATA_RELAY_REPOS[0])})</div>` +
      d.rows.map(r => li(r.warn, r.name, r.err ? `받지 못함 (${r.err})` : `${r.age == null ? '만든 시각 없음' : _admAgo(r.age) + ' 전'}${r.n != null ? ` · ${r.n}개` : ''} · 기준 ${r.maxH}시간`)).join('') + `</div>` +
    (d.st ? `<div class="br-sec"><div class="br-h">차트 수집</div>` +
      li(d.st.state === 'failed', `상태 ${d.st.state}`, `${d.st.reason || '이상 없음'}${d.st.updated ? ' · ' + _admAgo(d.at - Date.parse(d.st.updated)) + ' 전' : ''}`) +
      (d.st.repo_mb != null ? li(!!d.st.repo_warn, '저장소 크기', d.st.repo_warn || `${d.st.repo_mb.toLocaleString()} MB(권장 5GB 안)`) : '') + `</div>` : '') +
    `<div class="br-sec"><div class="br-h">수집 작업(Actions) 마지막 결과</div>` +
      (d.runs ? d.runs.map(w => li(!runOk(w), w.name, `${w.st === 'completed' ? (w.c || '') : w.st} · ${isFinite(w.at) ? _admAgo(d.at - w.at) + ' 전' : ''}`)).join('') :
        `<div class="br-li dim">GitHub 에 묻지 못했습니다(한 시간에 60번까지 — 잠시 뒤 ↻)</div>`) + `</div>` +
    `<div class="br-li dim">⚠ 이 있으면 skydata 저장소 → Actions 에서 그 작업의 기록을 보십시오. 사이트 구조가 바뀐 것이면 수집기를 고쳐야 합니다.</div>`;
}
async function admOpsOpen() {
  if (!ADM.on) { adminOpen(); return null; }
  uiSheetOpen('admops', '📡 수집 상태(서버)', `<div class="sh-sec tm-rh">지금 서버에 올라 있는 자료<span class="tm-rr" ${act('admOpsOpen')}>↻ 새로</span></div><div id="adm-ops">${uiLoadingHtml('서버 자료를 보는 중…')}</div>` +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('teamAdminOpen')}>↩ 관리자 화면</div></div>`, { size: 'full' });
  const d = await admOpsCollect();
  const el = document.getElementById('adm-ops');
  if (el) el.innerHTML = admOpsHtml(d);
  return d;
}

// ── 🐞 오류 모음 — 오류 보고(28-check)를 켠 기기들이 보낸 것을 같은 오류끼리 묶어 본다 ──
// 중계는 이 주제의 글을 14일 둔다(worker/index.js KEEP_LONG). 글 꼴: 'SkyCompass 판 · 기기 · 종류⏎오류 문장⏎@ 파일:줄'
function admErrGroup(lines) {
  const g = new Map();
  lines.forEach(m => {
    const [head = '', msg = '', at = ''] = String(m.message || '').split('\n');
    const h = /^SkyCompass\s+(.*?)\s+·\s+(\S+)\s+·\s+(\S+)/.exec(head) || [];
    const k = msg + '|' + at;
    const o = g.get(k) || { msg, at: at.replace(/^@\s*/, ''), kind: h[3] || '', n: 0, vers: new Set(), plats: new Set(), last: 0 };
    o.n++; if (h[1]) o.vers.add(h[1]); if (h[2]) o.plats.add(h[2]); o.last = Math.max(o.last, (m.time || 0) * 1000);
    g.set(k, o);
  });
  return [...g.values()].sort((a, b) => b.n - a.n || b.last - a.last);
}
let _admErrLast = null;
async function admErrOpen() {
  if (!ADM.on) { adminOpen(); return null; }
  uiSheetOpen('admerr', '🐞 오류 모음(14일)', `<div id="adm-err">${uiLoadingHtml('오류 보고를 받는 중…')}</div>` +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('admErrCopy')}>📋 요약 복사</div><div class="ui-btn block" ${act('teamAdminOpen')}>↩ 관리자 화면</div></div>`, { size: 'full' });
  let list = null;
  try {
    const r = await fetchTo(errEndpoint() + '/json?poll=1&since=all', { cache: 'no-store' }, 12000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    list = admErrGroup((await r.text()).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(m => m && m.event === 'message'));
  } catch (e) { list = null; }
  _admErrLast = list;
  const el = document.getElementById('adm-err');
  if (!el) return list;
  if (!list) { el.innerHTML = uiErrorHtml('오류 보고를 받지 못했습니다 — 인터넷 연결을 확인하십시오'); return null; }
  const total = list.reduce((a, o) => a + o.n, 0);
  el.innerHTML = !list.length ? uiEmptyHtml('지난 14일 동안 온 오류 보고가 없습니다') :
    `<div class="br-li dim">지난 14일 ${total}건 · ${list.length}가지 — 많이 온 것부터. 오류 보고는 사용자가 켠 기기만 보냅니다.</div>` +
    list.slice(0, 40).map(o => `<div class="br-li"><b>×${o.n}</b> ${escHtml(o.msg)}${o.at ? `<br><span class="dim">@ ${escHtml(o.at)}</span>` : ''}` +
      `<br><span class="dim">${escHtml(o.kind)} · ${escHtml([...o.vers].slice(-3).join(', '))} · ${escHtml([...o.plats].join(', '))} · 마지막 ${_admAgo(Date.now() - o.last)} 전</span></div>`).join('');
  return list;
}
async function admErrCopy() {
  const list = _admErrLast || [];
  const txt = [`[SkyCompass 오류 모음] ${new Date().toLocaleString('ko-KR')} · ${list.reduce((a, o) => a + o.n, 0)}건`]
    .concat(list.map(o => `×${o.n} [${o.kind}] ${o.msg}${o.at ? ' @ ' + o.at : ''} (${[...o.vers].join(', ')} · ${[...o.plats].join(', ')})`)).join('\n');
  const ok = await copyText(txt);
  uiToast(ok ? '오류 모음 요약을 복사했습니다' : '복사하지 못했습니다', ok ? '' : 'warn');
  return ok;
}
appRegister({ adminOpen, adminOff, teamAdminOpen, teamAdminJoin, admRoomsLoad, admOpsOpen, admErrOpen, admErrCopy });
