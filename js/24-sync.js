// ══════════════════════════════════════════════════════════════════
//  24-sync — QR 동기화: 다른 기기의 설정 · 포인트 · 트랙 · 비행계획을 골라 받기
// ══════════════════════════════════════════════════════════════════
// 예) 휴대폰 → PC
//   1. PC: 설정 → 'QR 동기화 — 요청(받기)' → 받을 것을 고르고 [요청 QR 만들기] → QR 이 뜬다
//   2. 휴대폰: 설정 → 'QR 동기화 — 수락(보내기)' → 카메라로 PC 의 QR 을 비춘다(기본 카메라로 비춰도 된다)
//      → 보낼 것을 확인하고 [보내기]
//   3. PC: 받은 것을 미리 보고, 골라서 넣는다(합치기 / 바꾸기)
// 통로: 두 기기가 다른 망이어도 되도록 공개 중계(ntfy.sh)를 거친다. 자료는 PC 의 QR 안에만 있는
//   열쇠(AES-GCM 256)로 암호화해 보내므로 중계 서버는 내용을 볼 수 없다. 묶음은 몇 시간 뒤 지워진다.
//   중계가 안 되면: 휴대폰이 QR 여러 장을 띄우고 PC 카메라(웹캠)로 받거나, 파일로 옮긴다.
const SYNC_RELAY = 'https://ntfy.sh/', SYNC_CHUNK = 3000, SYNC_WAIT_MS = 10 * 60e3, SYNC_POLL_MS = 5000, SYNC_MAX_PARTS = 120;
// 공개 중계는 한 기기에서 잦은 요청을 막는다(약 60번 몰아서, 그 뒤 5초에 1번) — 받는 쪽은 5초마다 묻고,
// 보내는 쪽은 40조각 넘게는 5초 간격으로 보낸다. 아주 큰 자료(약 360KB 넘게)는 파일로 보내게 한다.
const SYNC_KINDS = { set: '설정', pt: '포인트 폴더', trk: '트랙 폴더', fpl: '비행계획' };
// 기기에 매인 것 · 캐시 · 큰 자료는 설정으로 보내지 않는다
const SYNC_SKIP = /^(tpFolders|tpTrkFolders|tpPoints|tpTracks|fplLib|fplSave|ftLog|ftCur|flightLogLS|flightSession|trkRecBackup|savedCharts|chartCalib|chartFavs|mapAreas|rmRun|uxFlightOn|chgSeen|curNoticed|phoneScreen|uiScale|uiState|setShut|lyrGroupOpen|dsTabsBottom|gpsDenied|debug|hzIndex|dataUpd|verifyFix_v1|aptInfoDB2|vwKeyCheck|lm:.*|elc:.*|sync.*)$/;
const _syEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _syRand = n => _b64u(crypto.getRandomValues(new Uint8Array(n)));
const _syDev = () => /Android|iPhone|iPod/.test(navigator.userAgent) ? '휴대폰' : /iPad|Tablet/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? '태블릿' : 'PC';

// ── 암호화 ───────────────────────────────────────────────────────
async function _syKey(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function syncSeal(obj, keyB64) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  const z = typeof CompressionStream !== 'undefined' ? await _qrStream(raw, CompressionStream, 'deflate-raw') : raw;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await _syKey(_unb64u(keyB64)), z));
  const out = new Uint8Array(1 + 12 + ct.length); out[0] = typeof CompressionStream !== 'undefined' ? 1 : 0; out.set(iv, 1); out.set(ct, 13);
  return _b64u(out);
}
async function syncOpen(sealed, keyB64) {
  const b = _unb64u(sealed), iv = b.slice(1, 13), ct = b.slice(13);
  let pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await _syKey(_unb64u(keyB64)), ct));
  if (b[0] === 1) pt = await _qrStream(pt, DecompressionStream, 'deflate-raw');
  return JSON.parse(new TextDecoder().decode(pt));
}

// ── 보낼 것 모으기 · 받은 것 넣기 ────────────────────────────────
function syncCollect(kinds) {
  const k = new Set(kinds || Object.keys(SYNC_KINDS)), out = { v: 1, from: _syDev(), at: Date.now(), parts: {} };
  const ls = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };
  if (k.has('set')) {
    const s = {};
    try { for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (!SYNC_SKIP.test(key) && !(typeof BACKUP_SKIP !== 'undefined' && BACKUP_SKIP.test(key))) s[key] = localStorage.getItem(key); } } catch (e) { _swallow(e); }
    out.parts.set = s;
  }
  if (k.has('pt')) out.parts.pt = tpFolders();
  if (k.has('trk')) out.parts.trk = tpTrkFolders();
  if (k.has('fpl')) { out.parts.fpl = fplLib(); const cur = ls('fplSave'); if (cur) out.parts.fplCur = cur; }
  return out;
}
function syncSummary(p) {
  const P = p.parts || {}, r = {};
  if (P.set) r.set = Object.keys(P.set).length;
  if (P.pt) r.pt = { n: P.pt.length, pts: P.pt.reduce((s, f) => s + (f.pts || []).length, 0) };
  if (P.trk) r.trk = { n: P.trk.length, trks: P.trk.reduce((s, f) => s + (f.trks || []).length, 0) };
  if (P.fpl) r.fpl = { n: P.fpl.length, cur: !!P.fplCur };
  return r;
}
// mode: 'merge'(같은 이름 · id 는 건너뜀) | 'replace'
function syncApply(p, pick, mode) {
  const P = p.parts || {}, done = {};
  const want = k => (!pick || pick.includes(k)) && P[k];
  if (want('set')) { Object.entries(P.set).forEach(([k, v]) => { if (typeof v === 'string' && !SYNC_SKIP.test(k)) { try { localStorage.setItem(k, v); } catch (e) { _swallow(e); } } }); done.set = Object.keys(P.set).length; }
  const mergeBy = (cur, inc, key) => { const have = new Set(cur.map(x => x[key])); return cur.concat(inc.filter(x => !have.has(x[key]))); };
  if (want('pt')) { const f = mode === 'replace' ? P.pt : mergeBy(tpFolders(), P.pt, 'name'); _tpSave('tpFolders', f); try { _tpRenderMapPoints(); } catch (e) { _swallow(e); } done.pt = P.pt.length; }
  if (want('trk')) { const f = mode === 'replace' ? P.trk : mergeBy(tpTrkFolders(), P.trk, 'name'); _tpSave('tpTrkFolders', f); try { tpRenderTracks(); } catch (e) { _swallow(e); } done.trk = P.trk.length; }
  if (want('fpl')) {
    _fplLibSave(mode === 'replace' ? P.fpl : mergeBy(fplLib(), P.fpl, 'id'));
    if (P.fplCur && (mode === 'replace' || !S.wps.length)) { try { localStorage.setItem('fplSave', P.fplCur); } catch (e) { _swallow(e); } }
    done.fpl = P.fpl.length;
  }
  return done;
}

// ══════════════════════════════════════════════════════════════════
//  받는 쪽(요청)
// ══════════════════════════════════════════════════════════════════
const SYR = { id: '', key: '', topic: '', want: [], t0: 0, timer: 0, got: new Map(), n: 0, data: null, state: '' };
let _syWant = ['set', 'pt', 'trk', 'fpl'];
function syncRequestOpen() {
  if (!crypto || !crypto.subtle) { uiAlert('이 브라우저는 암호화를 지원하지 않아 동기화를 쓸 수 없습니다(https 로 열어 주세요).'); return; }
  const row = k => `<div class="sh-row" ${act('syncWantToggle', k)}><span class="rm-chk${_syWant.includes(k) ? ' on' : ''}"></span><span><b>${SYNC_KINDS[k]}</b><small>${{ set: '화면 · 경보 · 단위 · 기체 · 레이어 등(기기마다 다른 글자 크기 · 탭 위치는 빼고)', pt: '모든 포인트 폴더(이름 · 모양 · 기호)', trk: '모든 트랙 폴더(선 모양)', fpl: '비행계획 보관함 + 지금 비행계획' }[k]}</small></span></div>`;
  uiSheetOpen('syncreq', 'QR 동기화 — 요청(받기)', `<div class="sh-sub">다른 기기에서 받을 것을 고르세요. 요청 QR 을 그 기기로 비추면 보내 옵니다.</div>` +
    Object.keys(SYNC_KINDS).map(row).join('') +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('syncRequestStart')}>요청 QR 만들기</div><div class="ui-btn block" ${act('syncFileImport')}>파일로 받기</div></div>`);
}
function syncWantToggle(k) { _syWant = _syWant.includes(k) ? _syWant.filter(x => x !== k) : _syWant.concat(k); syncRequestOpen(); }
function syncRequestUrl() { return `${location.origin}${location.pathname}#sync=${SYR.id}.${SYR.key}.${SYR.want.join('-')}.${encodeURIComponent(_syDev())}`; }
function syncRequestStart() {
  if (!_syWant.length) { uiToast('받을 것을 하나 이상 고르세요', 'warn'); return null; }
  syncRequestStop();
  Object.assign(SYR, { id: _syRand(9), key: _syRand(32), want: _syWant.slice(), t0: Date.now(), got: new Map(), n: 0, data: null, state: 'wait' });
  SYR.topic = 'navaid-sync-' + SYR.id.replace(/[^A-Za-z0-9_-]/g, '');
  const url = syncRequestUrl();
  let svg = ''; try { svg = qrSvg(url, 4); } catch (e) { _swallow(e); }
  uiSheetOpen('syncreq', 'QR 동기화 — 요청(받기)', `<div class="sy-qr">${svg}</div>` +
    `<div class="sh-sub"><b>보내는 기기</b>에서 설정 → <b>QR 동기화 — 수락(보내기)</b> → 이 QR 을 비추세요(기본 카메라로 비춰도 됩니다).<br>받을 것: ${SYR.want.map(k => SYNC_KINDS[k]).join(' · ')}</div>` +
    `<div class="sy-st" id="sy-st">기다리는 중…</div>` +
    `<div class="rm-note">두 기기가 인터넷에 이어져 있어야 합니다(같은 와이파이가 아니어도 됨). 자료는 이 QR 안의 열쇠로 암호화되어 중계(ntfy.sh)를 거치며, 중계는 내용을 볼 수 없습니다. 중계가 안 되면 보내는 기기의 "QR 로 보내기"를 이 기기 카메라로 받거나 "파일로 받기"를 쓰세요.</div>` +
    `<div class="ui-btns"><div class="ui-btn block" ${act('qrScanStart')}>카메라로 QR 받기</div><div class="ui-btn block" ${act('syncFileImport')}>파일로 받기</div><div class="ui-btn block danger" ${act('syncRequestStop')}>그만</div></div>`); // 시트를 닫아도(카메라로 받기 등) 10분까지 계속 기다린다 — [그만] 으로 멈춘다
  SYR.timer = setInterval(syncPoll, SYNC_POLL_MS);
  syncPoll();
  return url;
}
function syncRequestStop() { clearInterval(SYR.timer); SYR.timer = 0; if (SYR.state === 'wait') { SYR.state = 'stop'; _syStatus('멈췄습니다'); } }
function _syStatus(t) { const el = document.getElementById('sy-st'); if (el) el.innerHTML = t; }
async function syncPoll() {
  if (SYR.state !== 'wait') return;
  if (Date.now() - SYR.t0 > SYNC_WAIT_MS) { syncRequestStop(); _syStatus('10분이 지나 멈췄습니다 — 다시 요청하세요'); return; }
  try {
    const r = await fetch(`${SYNC_RELAY}${SYR.topic}/json?poll=1&since=${Math.floor(SYR.t0 / 1000) - 5}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    (await r.text()).split('\n').filter(Boolean).forEach(line => { try { const m = JSON.parse(line); if (m.event === 'message' && m.message) syncPart(m.message); } catch (e) { _swallow(e); } });
  } catch (e) { _syStatus('중계에 닿지 못했습니다 — 계속 시도합니다(또는 QR · 파일로)'); }
}
// 조각 하나 — 'NXSYNC|id|i|n|암호문 조각'
function syncPart(msg) {
  const m = /^NXSYNC\|([\w-]+)\|(\d+)\|(\d+)\|(.+)$/s.exec(String(msg));
  if (!m || m[1] !== SYR.id || SYR.state !== 'wait') return false;
  SYR.n = +m[3]; SYR.got.set(+m[2], m[4]);
  _syStatus(`받는 중 ${SYR.got.size} / ${SYR.n}`);
  if (SYR.got.size >= SYR.n) syncReceived([...Array(SYR.n)].map((_, i) => SYR.got.get(i + 1)).join(''));
  return true;
}
async function syncReceived(sealed, keyB64) {
  syncRequestStop();
  let data = null;
  try { data = await syncOpen(sealed, keyB64 || SYR.key); } catch (e) { _syStatus('풀지 못했습니다 — 요청 QR 이 바뀌었거나 자료가 상했습니다'); uiToast('동기화 자료를 풀지 못했습니다', 'err'); return null; }
  SYR.state = 'got'; SYR.data = data;
  syncPreview();
  return data;
}
let _syPick = null, _syMode = 'merge';
function syncPreview() {
  const d = SYR.data; if (!d) return;
  const s = syncSummary(d);
  if (!_syPick) _syPick = Object.keys(s);
  const txt = { set: s.set != null ? `${s.set}항목` : '', pt: s.pt ? `폴더 ${s.pt.n} · 포인트 ${s.pt.pts}` : '', trk: s.trk ? `폴더 ${s.trk.n} · 트랙 ${s.trk.trks}` : '', fpl: s.fpl ? `계획 ${s.fpl.n}${s.fpl.cur ? ' + 지금 계획' : ''}` : '' };
  uiSheetOpen('syncreq', `받음 — ${_syEsc(d.from || '다른 기기')}`, `<div class="sh-sub">${new Date(d.at).toLocaleString()} 에 보낸 것입니다. 넣을 것을 고르세요.</div>` +
    Object.keys(s).map(k => `<div class="sh-row" ${act('syncPickToggle', k)}><span class="rm-chk${_syPick.includes(k) ? ' on' : ''}"></span><span><b>${SYNC_KINDS[k]}</b><small>${txt[k]}</small></span></div>`).join('') +
    `<div class="ds-row" style="margin-top:6px;"><div class="ds-seg sm${_syMode === 'merge' ? ' on' : ''}" ${act('syncModeSet', 'merge')}><b>합치기</b><span>같은 이름은 건너뜀</span></div><div class="ds-seg sm${_syMode === 'replace' ? ' on' : ''}" ${act('syncModeSet', 'replace')}><b>바꾸기</b><span>이 기기 것을 지움</span></div></div>` +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('syncApplyNow')}>넣기</div><div class="ui-btn block" ${act('uiSheetClose')}>버리기</div></div>`);
}
function syncPickToggle(k) { _syPick = _syPick.includes(k) ? _syPick.filter(x => x !== k) : _syPick.concat(k); syncPreview(); }
function syncModeSet(m) { _syMode = m === 'replace' ? 'replace' : 'merge'; syncPreview(); }
async function syncApplyNow() {
  if (!SYR.data) return null;
  if (_syMode === 'replace' && !(await uiConfirm('바꾸기 — 고른 항목의 이 기기 자료를 지우고 받은 것으로 바꿉니다.', { okText: '바꾸기' }))) return null;
  const r = syncApply(SYR.data, _syPick, _syMode);
  SYR.data = null; _syPick = null; SYR.state = '';
  try { uiSheetClose(); } catch (e) { _swallow(e); }
  const msg = Object.entries(r).map(([k, n]) => `${SYNC_KINDS[k]} ${n}`).join(' · ');
  if (r.set) { if (await uiConfirm(`넣었습니다 — ${msg}\n설정은 앱을 다시 열어야 모두 적용됩니다. 지금 다시 열까요?`, { okText: '다시 열기', cancelText: '나중에' })) { try { _exitConfirmed = true; } catch (e) { _swallow(e); } location.reload(); } }
  else uiToast(`넣었습니다 — ${msg}`);
  return r;
}
function syncFileImport() {
  _tpPickFile(async text => {
    let o = null; try { o = JSON.parse(text); } catch (e) { _swallow(e); }
    if (!o || o.k !== 'sync' || !o.enc) { uiAlert('동기화 파일이 아닙니다.'); return; }
    if (o.id !== SYR.id || !SYR.key) { uiAlert('이 파일은 지금 요청에 맞지 않습니다 — 같은 요청 QR 로 보낸 파일을 고르세요.'); return; }
    await syncReceived(o.enc);
  });
}

// ══════════════════════════════════════════════════════════════════
//  보내는 쪽(수락)
// ══════════════════════════════════════════════════════════════════
const SYS = { id: '', key: '', want: [], to: '', sealed: '' };
let _sySend = [];
function syncAcceptOpen() {
  uiSheetOpen('syncacc', 'QR 동기화 — 수락(보내기)', `<div class="sh-sub">받을 기기(예: PC)에서 '요청 QR' 을 띄운 뒤, 이 기기 카메라로 비추세요.</div>` +
    `<div class="ui-btns"><div class="ui-btn block primary" ${act('qrScanStart')}>카메라로 요청 QR 비추기</div><div class="ui-btn block" ${act('qrFromImage')}>사진에서 읽기</div></div>`);
}
// QR · 주소에서 읽은 요청 — 'id.key.want.name'
function syncAccept(param) {
  const [id, key, want, name] = String(param || '').split('.');
  if (!id || !key || _unb64u(key).length !== 32) { uiAlert('동기화 요청 QR 을 읽지 못했습니다.'); return false; }
  Object.assign(SYS, { id, key, want: (want || '').split('-').filter(k => SYNC_KINDS[k]), to: decodeURIComponent(name || '다른 기기'), sealed: '' });
  _sySend = SYS.want.length ? SYS.want.slice() : Object.keys(SYNC_KINDS);
  syncSendPick();
  return true;
}
function syncSendPick() {
  const s = syncSummary(syncCollect(Object.keys(SYNC_KINDS)));
  const txt = { set: `${s.set}항목`, pt: `폴더 ${s.pt.n} · 포인트 ${s.pt.pts}`, trk: `폴더 ${s.trk.n} · 트랙 ${s.trk.trks}`, fpl: `계획 ${s.fpl.n}${s.fpl.cur ? ' + 지금 계획' : ''}` };
  uiSheetOpen('syncacc', `${_syEsc(SYS.to)} 로 보내기`, `<div class="sh-sub">${_syEsc(SYS.to)} 가 요청한 것: ${SYS.want.map(k => SYNC_KINDS[k]).join(' · ') || '전부'}. 보낼 것을 확인하세요.</div>` +
    Object.keys(SYNC_KINDS).map(k => `<div class="sh-row" ${act('syncSendToggle', k)}><span class="rm-chk${_sySend.includes(k) ? ' on' : ''}"></span><span><b>${SYNC_KINDS[k]}</b><small>${txt[k]}</small></span></div>`).join('') +
    `<div class="sy-st" id="sy-st2"></div>` +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block primary" ${act('syncSend')}>보내기</div><div class="ui-btn block" ${act('syncSendQr')}>QR 로 보내기</div><div class="ui-btn block" ${act('syncSendFile')}>파일로</div></div>` +
    `<div class="rm-note">보내기 — 인터넷 중계(암호화). QR 로 보내기 — 받는 기기 카메라(웹캠)로 비추게. 파일로 — 메일 · 메신저로 옮겨 "파일로 받기".</div>`);
}
function syncSendToggle(k) { _sySend = _sySend.includes(k) ? _sySend.filter(x => x !== k) : _sySend.concat(k); syncSendPick(); }
async function _sySealed() { if (!_sySend.length) { uiToast('보낼 것을 하나 이상 고르세요', 'warn'); return null; } return (SYS.sealed = await syncSeal(syncCollect(_sySend), SYS.key)); }
async function syncSend() {
  const sealed = await _sySealed(); if (!sealed) return null;
  const n = Math.ceil(sealed.length / SYNC_CHUNK), st = t => { const el = document.getElementById('sy-st2'); if (el) el.innerHTML = t; };
  if (n > SYNC_MAX_PARTS) { st(`자료가 너무 큽니다(${n}조각) — "파일로" 보내거나, 트랙 폴더를 빼고 보내 주세요`); return { ok: false, sent: 0, n, big: true }; }
  for (let i = 0; i < n; i++) {
    st(`보내는 중 ${i + 1} / ${n}`);
    let ok = false;
    for (let tr = 0; tr < 3 && !ok; tr++) {
      try { const r = await fetch(SYNC_RELAY + 'navaid-sync-' + SYS.id.replace(/[^A-Za-z0-9_-]/g, ''), { method: 'POST', body: `NXSYNC|${SYS.id}|${i + 1}|${n}|${sealed.slice(i * SYNC_CHUNK, (i + 1) * SYNC_CHUNK)}` }); ok = r.ok; }
      catch (e) { _swallow(e); }
      if (!ok) await new Promise(r => setTimeout(r, 5000 * (tr + 1)));   // 429(너무 잦음)도 여기서 기다렸다 다시
    }
    if (!ok) { st('중계에 닿지 못했습니다 — "QR 로 보내기" 나 "파일로" 를 써 주세요'); return { ok: false, sent: i, n }; }
    if (n > 8 && i + 1 < n) await new Promise(r => setTimeout(r, i >= 40 ? 5200 : 350));
  }
  st(`보냈습니다 (${n}조각) — ${_syEsc(SYS.to)} 에서 받은 것을 확인하세요`);
  uiToast('보냈습니다 — 받는 기기에서 확인하세요');
  return { ok: true, n };
}
async function syncSendQr() {
  const sealed = await _sySealed(); if (!sealed) return null;
  try { uiSheetClose(); } catch (e) { _swallow(e); }
  return qrShareOpen({ k: 'sync', id: SYS.id, enc: sealed }, `${SYS.to} 로 동기화`);
}
async function syncSendFile() {
  const sealed = await _sySealed(); if (!sealed) return null;
  return shareFile(`sync_${new Date().toISOString().slice(0, 10)}.navsync.json`, JSON.stringify({ k: 'sync', id: SYS.id, enc: sealed }), 'application/json', '동기화 파일');
}

// ── QR · 주소로 들어온 것 ────────────────────────────────────────
// #sync= (요청 QR 을 기본 카메라로 비춘 경우) · 앱 안 QR 받기 · 동기화 QR(k:'sync')
(function () {
  if (typeof qrHandleText === 'function') {
    const base = qrHandleText;
    qrHandleText = async function (txt, onProgress) {
      const m = /[#&]sync=([^&\s]+)/.exec(String(txt || ''));
      if (m) { syncAccept(m[1]); return { kind: 'done', res: { kind: 'sync-req' } }; }
      return base.apply(this, arguments);
    };
  }
  if (typeof nxImport === 'function') {
    const base = nxImport;
    nxImport = async function (o) {
      if (o && o.k === 'sync') {
        if (o.id !== SYR.id || !SYR.key) { uiAlert('이 동기화 QR 은 지금 요청에 맞지 않습니다 — 이 기기에서 요청 QR 을 다시 만들어 주세요.'); return null; }
        await syncReceived(o.enc); return { kind: 'sync' };
      }
      return base.apply(this, arguments);
    };
  }
})();
function syncCheckHash() {
  const m = /[#&]sync=([^&]+)/.exec(location.hash || '');
  if (!m) return false;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  try { if (typeof splashStart === 'function') splashStart(); } catch (e) { _swallow(e); }
  return syncAccept(m[1]);
}
setTimeout(syncCheckHash, 1400);
window.addEventListener('hashchange', syncCheckHash);

// ── 설정 ─────────────────────────────────────────────────────────
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('syncRequestOpen'), 'QR 동기화 — 요청(받기)', '다른 기기의 설정 · 포인트 · 트랙 · 비행계획을 골라 받습니다 — 요청 QR 을 그 기기로 비추게') });
_SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('syncAcceptOpen'), 'QR 동기화 — 수락(보내기)', '다른 기기의 요청 QR 을 비춰, 이 기기의 자료를 보냅니다') });

(function syCss() {
  const st = document.createElement('style');
  st.textContent = `
.sy-qr { background:#fff; border-radius:8px; width:240px; height:240px; margin:4px auto 8px; } .sy-qr svg { width:240px; height:240px; display:block; }
.sy-st { color:#7fe0b0; font-size:13px; font-weight:700; text-align:center; padding:6px 0; min-height:18px; }`;
  document.head.appendChild(st);
})();

appRegister({ syncRequestOpen, syncWantToggle, syncRequestStart, syncRequestStop, syncPickToggle, syncModeSet, syncApplyNow, syncFileImport,
  syncAcceptOpen, syncSendToggle, syncSend, syncSendQr, syncSendFile });
