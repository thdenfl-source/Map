// ══════════════════════════════════════════════════════════════════
//  20-ops2 — 새 버전 알림 · 주기 점검 알림 · 위치 보고 · 로그북 야간·최근 경험
//            · 비행 도우미(새 기능 모음 화면)
// ══════════════════════════════════════════════════════════════════
const _o2Flying = () => { try { return (typeof gpsMode !== 'undefined' && gpsMode && _flGsKt() > 30) || (!!ftCurrent()); } catch (e) { return false; } };

// ══════════════════════════════════════════════════════════════════
//  3. 새 버전 알림
// ══════════════════════════════════════════════════════════════════
// 서비스 워커가 새 파일을 받아 바뀌면(controllerchange) 띠를 띄운다 — 지금 화면은 옛 코드라
// 다시 열어야 새 기능이 돈다.
// 비행 중에는 새 판이 자리를 잡지 않는다(sw.js _anyFlying — 워커가 '날고 있나'를 묻고 여기서 답한다).
// 착륙하면(날지 않은 채 1분) 기다리던 새 판을 들이고, 그때 띠를 띄운다. 비행 중에 띠가 떠도(다른 창에서 바뀜) 착륙 뒤로 미룬다.
let _updShown = false, _updPend = false;
function appUpdateReady() {
  if (_updShown) return;
  if (_o2Flying()) { _updPend = true; return; }
  _updShown = true; _updPend = false;
  const bar = document.createElement('div');
  bar.id = 'upd-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `${icon('download', 's')}<span>${_o2Flying() ? '새 버전을 받았습니다 — 착륙한 뒤 다시 여세요' : '새 버전을 받았습니다 — 다시 열면 적용됩니다'}</span>` +
    `<button data-act="appUpdateReload">다시 열기</button><button class="x" data-act="appUpdateLater" aria-label="나중에">${icon('x', 's')}</button>`;
  document.body.appendChild(bar);
}
function appUpdateReload() { try { location.reload(); } catch (e) { _swallow(e); } }
function appUpdateLater() { const b = document.getElementById('upd-bar'); if (b) b.remove(); }
(function swWatch() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) appUpdateReady(); });
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.type === 'flying?' && e.ports && e.ports[0]) e.ports[0].postMessage({ flying: _o2Flying() });
  });
  // 착륙한 뒤 — 기다리던 새 판을 들이고(띠는 controllerchange 에서), 미뤄 둔 띠를 띄운다
  appEvery('swHeld', 60e3, () => {
    if (_o2Flying()) return;
    try { const w = window._swReg && window._swReg.waiting; if (w) w.postMessage({ type: 'skip' }); } catch (e) { _swallow(e); }
    if (_updPend) appUpdateReady();
  });
  // 받아 둔 앱 파일이 온전한지 워커에게 보게 한다 — 같은 주소의 다른 앱(시뮬레이터)이 새 판으로 올리며
  // 이 앱 캐시를 지우는 일이 있다. 켤 때 · 앞으로 돌아올 때 · 인터넷이 다시 될 때 알린다(워커가 30초에 한 번만 본다).
  const heal = () => { try { const a = window._swReg && window._swReg.active; if (a && navigator.onLine !== false) a.postMessage({ type: 'heal' }); } catch (e) { _swallow(e); } };
  navigator.serviceWorker.ready.then(reg => { window._swReg = reg; heal(); }).catch(_swallow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') heal(); });
  window.addEventListener('online', heal);
  // 오래 켜 둔 화면도 새 버전을 알아채게 — 30분마다 한 번 묻는다
  appEvery('swUpdate', 30 * 60e3, () => { if (navigator.onLine !== false && window._swReg) window._swReg.update().catch(() => {}); });
})();

// ══════════════════════════════════════════════════════════════════
//  13. 주기 점검 알림
// ══════════════════════════════════════════════════════════════════
// 비행이 시작되면(비행 시작 단추 · 자동 이륙 기록) 시계를 돌려, 항목마다 정해 둔 간격으로
// 알림 · 목소리 · 진동을 낸다. 비행이 끝나면 멈춘다.
const RM_DEF = [
  { id: 'eng', name: '연료 · 엔진 계기 점검', min: 30, on: true },
  { id: 'tank', name: '연료 탱크 전환', min: 60, on: false },
  { id: 'pos', name: '위치 보고', min: 20, on: false },
  { id: 'wx', name: '기상 다시 확인', min: 60, on: false },
];
const RM_MIN = 5, RM_MAX = 180, RM_STEP = 5;
function rmList() { const a = appStore.peek('rmList', null); return Array.isArray(a) && a.length ? a : RM_DEF.map(x => Object.assign({}, x)); }   // 매초 읽는다 — 고치면 _rmSave
function _rmSave(a) { appStore.set('rmList', a); }
function rmState() { return appStore.peek('rmRun', null); }           // { start, fired:{id:k} } — 매초 읽는다 · 고치면 appStore.set
let rmAuto = appStore.get('rmAuto', true) !== false;
function rmStart(at) {
  appStore.set('rmRun', { start: at || Date.now(), fired: {} });
  if (window.currentMode === 'REMIND') switchMode('REMIND');
}
function rmStop() { appStore.del('rmRun'); if (window.currentMode === 'REMIND') switchMode('REMIND'); }
function rmToggleRun() { if (rmState()) { rmStop(); uiToast('주기 점검 알림을 멈췄습니다'); } else { rmStart(); uiToast('주기 점검 알림을 시작했습니다'); } }
function rmNext(it, st, now) {
  if (!st || !it.on) return null;
  const per = it.min * 60000, k = Math.floor(((now || Date.now()) - st.start) / per) + 1;
  return st.start + k * per;
}
function rmFire(it) {
  const pos = it.id === 'pos';
  uiToast(`${it.name} — ${hhmm(Date.now())}`, 'warn', 15000, { action: { label: pos ? '보고 열기' : '확인', fn: () => { if (pos) posReportOpen(); } } });
  try { voiceSay(it.name + '.', 'rm-' + it.id, 60000); } catch (e) { _swallow(e); }
  try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) { _swallow(e); }
}
let _rmWasFlying = false;
function rmTick(nowMs) {
  const now = nowMs || Date.now();
  // 저절로 시작 · 멈춤 — 비행 시작 단추나 이륙 기록을 따른다
  const fl = (typeof uxFlightOn !== 'undefined' && uxFlightOn) || (!!ftCurrent());
  if (rmAuto && fl && !_rmWasFlying && !rmState()) { const c = ftCurrent(); rmStart(c && c.off ? c.off : now); }
  if (rmAuto && !fl && _rmWasFlying && rmState()) rmStop();
  _rmWasFlying = fl;
  const st = rmState();
  if (!st) return;
  let dirty = false;
  rmList().forEach(it => {
    if (!it.on) return;
    const k = Math.floor((now - st.start) / (it.min * 60000));
    if (k >= 1 && (st.fired[it.id] || 0) < k) { st.fired[it.id] = k; dirty = true; rmFire(it); }
  });
  if (dirty) appStore.set('rmRun', st);
}
appEvery('remind', 1000, rmTick);
function rmSet(id, key, val) {
  const a = rmList(), it = a.find(x => x.id === id);
  if (!it) return;
  if (key === 'on') it.on = !it.on;
  if (key === 'min') it.min = Math.max(RM_MIN, Math.min(RM_MAX, it.min + (+val) * RM_STEP));
  _rmSave(a);
  if (window.currentMode === 'REMIND') switchMode('REMIND');
}
async function rmAdd() {
  const v = await uiPrompt('새 알림 — 이름 / 간격(분)\n예: 산소 점검 / 15', '');
  if (!v) return;
  const [name, min] = String(v).split('/').map(s => s.trim());
  if (!name) return;
  const a = rmList();
  a.push({ id: 'u' + Date.now().toString(36), name: name.slice(0, 30), min: Math.max(RM_MIN, Math.min(RM_MAX, Math.round(+min || 30))), on: true, user: true });
  _rmSave(a); switchMode('REMIND');
}
function rmDelete(id) { _rmSave(rmList().filter(x => x.id !== id)); switchMode('REMIND'); }
function rmAutoToggle() { rmAuto = !rmAuto; appStore.set('rmAuto', rmAuto); if (window.currentMode === 'REMIND') switchMode('REMIND'); }
function renderRemindScreen(container, footer, title) {
  title.innerText = '주기 점검 알림';
  const st = rmState(), now = Date.now();
  const mm = ms => { const m = Math.max(0, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
  container.innerHTML =
    `<div class="rm-top ${st ? 'on' : ''}"><b>${st ? `돌고 있음 · ${hhmm(st.start)} 부터` : '멈춰 있음'}</b>` +
      `<div ${act('rmToggleRun')} class="ui-btn sm ${st ? '' : 'primary'}">${st ? '멈추기' : '지금 시작'}</div></div>` +
    `<div class="rm-auto" ${act('rmAutoToggle')}><span class="rm-chk${rmAuto ? ' on' : ''}"></span>비행이 시작되면 저절로 시작 · 끝나면 멈춤</div>` +
    rmList().map(it => {
      const nx = rmNext(it, st, now);
      return `<div class="rm-row${it.on ? '' : ' off'}" data-rm="${escHtml(it.id)}">` +
        `<span class="rm-chk${it.on ? ' on' : ''}" ${act('rmSet', it.id, 'on')} role="switch" aria-checked="${it.on}"></span>` +
        `<span class="rm-n"><b>${escHtml(it.name)}</b><small>${nx ? `다음 ${hhmm(nx)} (${mm(nx - now)} 뒤)` : it.on ? '시작하면 돕니다' : '꺼짐'}</small></span>` +
        `<span class="rm-step"><span class="ui-btn sm" ${act('rmSet', it.id, 'min', -1)} aria-label="줄이기">−</span><b>${it.min}분</b><span class="ui-btn sm" ${act('rmSet', it.id, 'min', 1)} aria-label="늘리기">＋</span></span>` +
        (it.user ? `<span class="ui-btn sm" ${act('rmDelete', it.id)} aria-label="지우기">${icon('x', 's')}</span>` : '') + `</div>`;
    }).join('') +
    `<div class="ui-btns mt6"><div ${act('rmAdd')} class="ui-btn block sm">＋ 알림 보태기</div>` +
      `<div ${act('posReportOpen')} class="ui-btn block sm">위치 보고 열기</div></div>` +
    `<div class="rm-note">알림은 화면 위 띠 · 목소리(설정의 음성 안내) · 진동으로 옵니다. 앱이 화면에 떠 있어야 울립니다.</div>`;
  footer.innerHTML = cduFooter("switchMode('XTRA')");
}
CDU_SCREENS.REMIND = renderRemindScreen;

// ══════════════════════════════════════════════════════════════════
//  15. 위치 보고 보내기
// ══════════════════════════════════════════════════════════════════
// 지금 위치 · 기준 공항에서의 방위·거리 · 고도 · 다음 지점과 예정 시각 · 목적지 도착 예정 ·
// 남은 연료를 한 덩어리 글로. 공유(카카오톡 · 문자 …) · 복사 · 문자 앱.
function posReportInfo() {
  const e = emergencyInfo();
  const ref = e.ref || (e.apt ? { icao: e.apt.icao, name: e.apt.name, d: e.apt.d, radial: toMag(bearing(e.apt.lat, e.apt.lon, S.lat, S.lon)),
    dir: EM_DIR8[Math.round(normA(bearing(e.apt.lat, e.apt.lon, S.lat, S.lon)) / 45) % 8] } : null);
  const o = { e, ref, ac: '', next: null, dest: null, fuel: null };
  try { const a = dsAircraft(); o.ac = a.name || ''; } catch (er) { _swallow(er); }
  try {
    if (S.wps.length) {
      const LT = fpLegTimes(), i = S.awp >= 0 ? S.awp : 0, w = S.wps[i], r = LT.rows[i];
      if (w && r && r.etaMs) o.next = { ident: w.ident, eta: r.etaMs, nm: r.toNm };
      const last = S.wps[S.wps.length - 1];
      if (S.wps.length > 1 && LT.etaEnd) o.dest = { ident: last.ident, eta: LT.etaEnd, nm: LT.toEndNm };
      if (LT.fuel && LT.fuelEnd != null) o.fuel = { end: Math.round(LT.fuelEnd), unit: LT.fuel.unit || '' };
    }
  } catch (er) { _swallow(er); }
  return o;
}
function posReportText(o) {
  const x = o || posReportInfo(), e = x.e, f3 = brg3;
  const L = [`[위치 보고] ${hhmm(e.at)}${x.ac ? ' · ' + x.ac : ''}`];
  if (x.ref) L.push(`${x.ref.icao}(${x.ref.name}) 기준 ${f3(x.ref.radial)}° ${x.ref.d.toFixed(1)}NM — ${x.ref.dir}쪽`);
  L.push(`좌표 ${coordFmtCopy(e.lat, e.lon)}`);
  L.push(`고도 ${e.altFt.toLocaleString()}ft · GS ${e.gs}kt${e.trk != null ? ' · 기수 ' + f3(e.trk) + '°' : ''}`);
  if (x.next) L.push(`다음 ${x.next.ident} ${hhmm(x.next.eta)} (${x.next.nm.toFixed(0)}NM)`);
  if (x.dest && (!x.next || x.dest.ident !== x.next.ident)) L.push(`목적지 ${x.dest.ident} 도착 예정 ${hhmm(x.dest.eta)}`);
  if (x.fuel) L.push(`도착 시 연료 ${x.fuel.end}${x.fuel.unit}`);
  return L.join('\n');
}
function posReportOpen() {
  const t = posReportText();
  uiSheetOpen('posrep', '위치 보고', `<pre class="pr-txt" id="pr-txt">${escHtml(t)}</pre>` +
    `<div class="ui-btns">${navigator.share ? `<div class="ui-btn primary block" ${act('posReportShare')}>공유(카톡 · 문자 …)</div>` : ''}` +
    `<div class="ui-btn block" ${act('posReportCopy')}>복사</div><a class="ui-btn block" id="pr-sms" href="sms:?&body=${encodeURIComponent(t)}">문자</a></div>` +
    `<div class="rm-note">운항관리 · 가족에게 보낼 때 씁니다. 관제 보고는 무선으로 하십시오. 기준 공항은 비상 화면에서 고릅니다.</div>`);
  return t;
}
function posReportShare() { const t = posReportText(); try { navigator.share({ title: '위치 보고', text: t }).catch(() => {}); } catch (e) { _swallow(e); } }
async function posReportCopy() {
  const t = posReportText();
  if (await copyText(t)) uiToast('위치 보고를 복사했습니다'); else uiAlert(t);
}

// ══════════════════════════════════════════════════════════════════
//  17. 로그북 — 야간 시간 · 이·착륙 횟수 · 최근 경험
// ══════════════════════════════════════════════════════════════════
// 이·착륙 기록(13-ops ftLog)마다 야간 비행 시간과 야간 착륙을 계산한다.
//   야간 기준: '일몰 ~ 일출'(국내 법령의 야간) 또는 '시민박명 끝 ~ 시작'
// 최근 경험: 최근 90일 이·착륙 3회(야간 3회). 법령 · 회사 기준과 맞는지는 직접 확인한다.
const CUR_DAYS = 90, CUR_N = 3;
let nightRule = appStore.get('nightRule', 'sun') === 'civil' ? 'civil' : 'sun';
function _ftPlaceLL(p) {
  const a = AIRPORTS_KR.find(x => x.icao === p);
  if (a) return [a.lat, a.lon];
  const m = String(p || '').match(/^(-?\d+\.\d+),(-?\d+\.\d+)$/);
  return m ? [+m[1], +m[2]] : [36.5, 127.8];
}
// [t0, t1] 안에서 밤인 시간(분) — 해 뜨고 지는 때를 앞뒤 하루씩 모아 훑는다
function nightMinutes(t0, t1, lat, lon, rule) {
  if (!(t1 > t0)) return 0;
  const ev = [];
  for (let d = -1; d <= Math.ceil((t1 - t0) / 86400e3) + 1; d++) {
    let st = null; try { st = _sunTimes(lat, lon, new Date(t0 + d * 86400e3)); } catch (e) { _swallow(e); }
    if (!st) continue;
    const up = rule === 'civil' ? st.dawn : st.rise, dn = rule === 'civil' ? st.dusk : st.set;
    if (up) ev.push({ t: up.getTime(), night: false });
    if (dn) ev.push({ t: dn.getTime(), night: true });
  }
  ev.sort((a, b) => a.t - b.t);
  if (!ev.length) return 0;
  let cur = ev.filter(x => x.t <= t0).pop(), night = cur ? cur.night : !ev[0].night, t = t0, sum = 0;
  ev.filter(x => x.t > t0 && x.t < t1).forEach(x => { if (night) sum += x.t - t; t = x.t; night = x.night; });
  if (night) sum += t1 - t;
  return Math.round(sum / 60000);
}
function isNightAt(t, lat, lon, rule) { return nightMinutes(t - 60000, t, lat, lon, rule) >= 1; }
function ftNight(r) {
  const [la, lo] = _ftPlaceLL(r.from), [lb, lob] = _ftPlaceLL(r.to);
  const ldg = Number.isFinite(r.ldg) ? r.ldg : 1;
  return { min: nightMinutes(r.off, r.on, (la + lb) / 2, (lo + lob) / 2, nightRule), ldg, nightLdg: isNightAt(r.on, lb, lob, nightRule) ? ldg : 0 };
}
// 최근 경험 — { n, nNight, ok, okNight, until, untilNight }
function currencyCalc(list, now) {
  const t = now || Date.now(), from = t - CUR_DAYS * 86400e3;
  const ldgs = [], night = [];
  (list || ftLog()).forEach(r => {
    if (!(r.on >= from)) return;
    const n = ftNight(r);
    for (let k = 0; k < n.ldg; k++) ldgs.push(r.on);
    for (let k = 0; k < n.nightLdg; k++) night.push(r.on);
  });
  const until = a => { const s = a.slice().sort((x, y) => y - x); return s.length >= CUR_N ? s[CUR_N - 1] + CUR_DAYS * 86400e3 : null; };
  return { n: ldgs.length, nNight: night.length, ok: ldgs.length >= CUR_N, okNight: night.length >= CUR_N, until: until(ldgs), untilNight: until(night) };
}
function _curHtml(c) {
  const d = ms => { const x = new Date(ms); return `${x.getMonth() + 1}/${x.getDate()}`; };
  const cell = (ok, n, lab, until) => `<div class="cur-c ${ok ? 'ok' : 'bad'}"><b>${n}/${CUR_N}</b><span>${lab}</span><small>${ok ? `${d(until)}까지` : '부족'}</small></div>`;
  return `<div class="cur-box" id="cur-box"><div class="cur-h">최근 ${CUR_DAYS}일 경험 <small>야간 기준: ${nightRule === 'civil' ? '시민박명' : '일몰~일출'} · <u ${act('nightRuleToggle')}>바꾸기</u></small></div>` +
    `<div class="cur-g">${cell(c.ok, c.n, '이·착륙', c.until)}${cell(c.okNight, c.nNight, '야간 착륙', c.untilNight)}</div>` +
    (!c.ok || !c.okNight ? `<div class="cur-w">${!c.ok ? `이·착륙 ${CUR_N - c.n}회 더 필요` : ''}${!c.ok && !c.okNight ? ' · ' : ''}${!c.okNight ? `야간 착륙 ${CUR_N - c.nNight}회 더 필요(야간 비행 전)` : ''} — 법령 · 회사 기준을 확인하세요</div>` : '') + `</div>`;
}
function nightRuleToggle() {
  nightRule = nightRule === 'civil' ? 'sun' : 'civil';
  appStore.set('nightRule', nightRule);
  if (window.currentMode === 'FTIMES') switchMode('FTIMES');
}
function ftLdgAdd(id, n) {
  const a = ftLog(), r = a.find(x => x.id === +id);
  if (!r) return;
  r.ldg = Math.max(1, Math.min(50, (Number.isFinite(r.ldg) ? r.ldg : 1) + (+n || 1)));
  _ftSave(a);
  if (window.currentMode === 'FTIMES') switchMode('FTIMES');
}
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'FTIMES') return;
  const a = ftLog();
  const sum = container.querySelector('.ft-sum');
  if (sum) {
    const nm = a.reduce((s, r) => s + ftNight(r).min, 0);
    sum.insertAdjacentHTML('beforeend', `<div><b>${(nm / 60).toFixed(1)}</b><span>야간(h)</span></div>`);
    sum.insertAdjacentHTML('afterend', _curHtml(currencyCalc(a)));
  }
  container.querySelectorAll('.ft-row').forEach((row, i) => {
    const r = a[i];
    if (!r) return;
    const n = ftNight(r);
    const m = row.querySelector('.ft-m span');
    if (m) m.insertAdjacentHTML('beforeend', ` · 착륙 ${n.ldg}${n.min ? ` · 야간 ${_opDur(n.min)}` : ''}${n.nightLdg ? ' (야간 착륙)' : ''}`);
    const d = row.querySelector('.ft-d');
    if (d) d.insertAdjacentHTML('afterend', `<div ${act('ftLdgAdd', r.id, 1)} class="ui-btn sm" title="같은 비행의 착륙(연습 이·착륙) 보태기">＋착륙</div>`);
  });
});
// CSV 에 야간 · 착륙 열(13-ops ftCsv)
appOn('ftcsv:cols', () => ({ head: ['착륙', '야간(분)', '야간 착륙'], row: r => { const n = ftNight(r); return [n.ldg, n.min, n.nightLdg]; } }));
appOn('brief:data', B => { B.cur = currencyCalc(); B.curNight = !!(B.sun && B.sun.etaAfterSet); });
appOn('brief:secs', (B, sec, li) => {
  const c = B.cur;
  if (!c) return '';
  const lv = !c.ok || (B.curNight && !c.okNight) ? 'warn' : '';
  return sec('cur', '최근 경험', li(`최근 ${CUR_DAYS}일 이·착륙 ${c.n}회 · 야간 착륙 ${c.nNight}회${!c.ok ? ' — 이·착륙 경험 부족' : ''}${B.curNight && !c.okNight ? ' — 일몰 뒤 도착인데 야간 경험 부족' : ''}`, lv));
});
appOn('brief:text', B => B.cur ? `\n최근 ${CUR_DAYS}일 이·착륙 ${B.cur.n}회 · 야간 착륙 ${B.cur.nNight}회${!B.cur.ok ? ' (경험 부족)' : ''}` : '');
// 하루 한 번 — 경험이 모자라면 알린다(기록이 있는 사람에게만)
setTimeout(() => {
  try {
    if (navigator.webdriver || !ftLog().length) return;
    const day = new Date().toDateString();
    if (appStore.get('curNoticed', '') === day) return;
    appStore.set('curNoticed', day);
    const c = currencyCalc();
    if (!c.ok) uiToast(`최근 ${CUR_DAYS}일 이·착륙 ${c.n}회 — 최근 경험(${CUR_N}회)이 부족합니다`, 'warn', 7000);
  } catch (e) { _swallow(e); }
}, 6000);

// ══════════════════════════════════════════════════════════════════
//  비행 도우미 — 새 기능을 한 화면에
// ══════════════════════════════════════════════════════════════════
function renderXtraScreen(container, footer, title) {
  title.innerText = '비행 도우미';
  const row = (attrs, ic, name, sub) => `<div class="xt-row" ${attrs}>${icon(ic)}<span><b>${name}</b><small>${sub}</small></span></div>`;
  const st = rmState();
  // 겹쳐 보기는 레이어 창(INFO · 10-mapinfo) 한 곳에서 켜고 끈다 — 여기서는 켜진 것만 알리고 그 창을 연다
  // (종전에는 같은 여섯 스위치가 여기에도 있어 두 곳을 맞추느라 APP_ACT 를 감싸 다시 그렸다)
  const lyOn = [[radarOn, '레이더'], [lgtOn, '낙뢰'], [sigmetOn, 'SIGMET'], [adsbOn, 'ADS-B'], [droneOn, '드론'], [elcLayerOn, '비상 착륙']].filter(x => x[0]).map(x => x[1]);
  container.innerHTML =
    `<div class="xt-h">비행 중</div>` +
    row(act('switchMode', 'REMIND'), 'clock', '주기 점검 알림', st ? `돌고 있음 · ${hhmm(st.start)} 부터` : '연료 · 엔진 점검, 탱크 전환, 위치 보고 …') +
    row(act('posReportOpen'), 'phone', '위치 보고 보내기', '기준 공항 방위 · 거리 · 고도 · 예정 시각을 카톡 · 문자로') +
    row(act('switchMode', 'EMERG'), 'shield', '비상 — 가까운 착륙 후보', '공항 · 헬기장 · 공터, D→ 한 번에') +
    `<div class="xt-h">지도에 겹쳐 보기</div>` +
    row(act('xtraLayers'), 'layers', '지도 레이어 열기', lyOn.length ? `켜짐 — ${lyOn.join(' · ')}` : '기상 레이더 · 낙뢰 · SIGMET · ADS-B · 드론 · 비상 착륙 후보') +
    `<div class="xt-h">출발 전</div>` +
    row(act('elcPrefetch'), 'download', '비상 착륙 후보 받기', '경로 양옆 5NM — 인터넷 될 때 한 번') +
    row(act('routePreview3d'), 'cube', '3D 경로 미리 날기', '지형 위로 계획 경로를 따라 날아 봅니다(가상 비행 · 경로 따라)') +
    row(act('switchMode', 'MAPS'), 'folder', '받아 둔 지도', '지역 · 용량 · 지우기 · 경로에서 빠진 곳') +
    row(act('switchMode', 'FTIMES'), 'logbook', '이·착륙 기록 · 최근 경험', '야간 시간 · 최근 90일 이·착륙');
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.XTRA = renderXtraScreen;
function xtraOpen() { try { setSolo('cdu'); } catch (e) { _swallow(e); } switchMode('XTRA'); try { mapMoreToggle(false); } catch (e) { _swallow(e); } }
// 지도로 가서 레이어 창(INFO)을 연다
function xtraLayers() {
  try { setSolo('map'); } catch (e) { _swallow(e); }
  try { navGo('map'); } catch (e) { _swallow(e); }
  const p = document.getElementById('awy-panel');
  if (p && !p.classList.contains('open')) toggleAwyLayer();
}
// 들어가는 곳 — 홈 아래 줄(Help · 09-cdu.js) · 지도 '더 보기' 서랍 · 설정
(function () {
  const more = document.getElementById('map-more');
  if (!more || document.getElementById('xtra-btn')) return;
  const b = document.createElement('button');
  b.id = 'xtra-btn'; b.className = 'sim-btn'; b.setAttribute('data-act', 'xtraOpen');
  b.innerHTML = `${icon('wrench')}<span>도우미</span>`;
  more.appendChild(b);
})();
_SETTINGS_EXTRA.push({ grp: 'log', fn: (TOG, ACT) => ACT(act('xtraOpen'), '비행 도우미', '주기 점검 알림 · 위치 보고 · 기상 · 교통 · 받아 둔 지도 · 3D 미리 날기') });

appRegister({ xtraLayers, appUpdateReload, appUpdateLater, rmToggleRun, rmSet, rmAdd, rmDelete, rmAutoToggle,
  posReportOpen, posReportShare, posReportCopy, nightRuleToggle, ftLdgAdd, xtraOpen });
