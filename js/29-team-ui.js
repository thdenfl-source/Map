// ══════════════════════════════════════════════════════════════════
//  29-team-ui — 위치 공유 그룹의 화면: 따라가기 · CDU 홈 띠 · 그룹 · 메시지 · 사진 · Push · 초대 링크
// ══════════════════════════════════════════════════════════════════
// 29-team.js(그룹 · 열쇠 · 보내기 · 받기 · 지도)를 이어받는다 — 115 KB 한 파일을 둘로 나눴다(차례 그대로).
// 이 파일 맨 위 코드는 29-team.js 것만 쓴다(그 파일은 이 파일 것을 실행 중에만 부른다).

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
  if (!uiSheetIsOpen() && typeof _soloCurrent !== 'undefined' && _soloCurrent !== 'map' && !(splitActive())) { try { navGo('map'); } catch (e) { _swallow(e); } }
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
function _teamChipRefresh() { try { _mapStatusTick(); } catch (e) { _swallow(e); } }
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
    const blog = keys.querySelector('[data-home="blog"]');   // 옆 칸 '개발자 블로그'(09-cdu) 앞에 — 위치 공유가 왼쪽 반
    if (el) el.outerHTML = teamHomeBar();
    else if (blog) blog.insertAdjacentHTML('beforebegin', teamHomeBar());
    else keys.insertAdjacentHTML('beforeend', teamHomeBar());
  } catch (e) { _swallow(e); }
}
function teamHomeBar() {
  const nG = TEAM.id ? 0 : teamGroups().length;
  const st = !TEAM.id ? (nG ? `내 그룹 ${nG}개에서 고르기` : '그룹 만들기 · 들어가기')
    : TEAM.on ? (TEAM.members.size ? `● 공유 중 · 항공기 ${TEAM.members.size}대` : '● 내 위치 보내는 중')
      : TEAM.mon ? `● 모니터링 ${TEAM.members.size}대`
        : teamGroupName();
  return `<div class="home-wide${TEAM.on || TEAM.mon ? ' on' : ''}" data-home="team" data-grp="team" style="--sec:#e040fb;" ${act('teamOpen')}>` +
    `<span class="hw-ic">${icon('broadcast')}</span><span class="hw-tx"><span class="hw-t">위치 공유</span><span class="hw-s">${escHtml(st)}</span></span>` +
    (TEAM.unread ? `<span class="hw-n" title="새 메시지">${TEAM.unread}</span>` : '') + `</div>`;
}

// ══════════════════════════════════════════════════════════════════
//  화면 — 그룹
// ══════════════════════════════════════════════════════════════════
let _tmView = 'main';
const _tmAge = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}초 전` : `${Math.round(s / 60)}분 전`; };
// 운용 보안 안내 — 한 번 '알겠습니다'를 누를 때까지 위치 공유 창 맨 위에 둔다(창을 막지 않는다).
// 암호화돼도 '언제 · 얼마나 · 어느 중계에' 는 남는다. 민감한 임무는 부대 규정 · 보안 지침을 먼저 따른다.
function _tmOpsecNote() {
  try { if (appStore.flag('tmOpsecSeen', false)) return ''; } catch (e) { return ''; }
  return `<div class="tm-opsec" role="note"><b>🔐 운용 보안</b> 위치 · 메시지 · 사진은 그룹 열쇠로 암호화되지만 바깥 중계(Cloudflare)를 거쳐 ` +
    `<b>12시간</b>(사진 3시간) 남고, 보낸 시각 · 양은 중계가 압니다. 앱 관리자는 모든 방에 들어올 수 있습니다. ` +
    `작전 · 수사처럼 위치가 민감한 임무에서는 부대 보안 지침을 먼저 따르고, 필요하면 쓰지 마십시오.` +
    `<span class="ui-btn sm" ${act('teamOpsecOk')}>알겠습니다</span></div>`;
}
function teamOpsecOk() {
  try { appStore.setFlag('tmOpsecSeen', true); } catch (e) { _swallow(e); }
  document.querySelectorAll('.tm-opsec').forEach(n => n.remove());
}
function teamOpen() {
  _tmView = 'main';
  if (!TEAM.id) {
    const mine = teamGroups();
    uiSheetOpen('team', '위치 공유', _tmOpsecNote() + _tmAdminBar() + (mine.length ? `<div class="sh-sec">내 그룹 ${mine.length} — 누르면 바로 들어갑니다</div><div class="tm-glist">${_tmGroupRows()}</div>` : '') +
      _tmRoomsBox() +
      `<div class="sh-sub">같은 그룹에 든 기기끼리 항공기 위치를 지도에 보고, 모니터링 쪽에서 항공기에 포인트 · 트랙 · 메시지 · 사진을 보냅니다(Push). 항공기 쪽에서도 메시지 · 사진을 주고받습니다.</div>` +
      `<div class="ui-btns mt8"><div class="ui-btn block primary" ${act('teamCreateOpen')}>그룹 만들기</div><div class="ui-btn block" ${act('teamJoinOpen')}>그룹 들어가기</div></div>` +
      `<div class="ui-btns"><div class="ui-btn block" ${act('qrScanStart')}>초대 QR 비추기</div></div>` +
      `<div class="rm-note">모든 소식은 그룹 열쇠로 암호화해 앱 전용 중계(Cloudflare)를 거칩니다. 그룹 열쇠는 앱 관리자 열쇠로 봉해 중계에 맡겨, 앱 관리자는 비밀번호 없이 모든 방에 들어올 수 있습니다(들어오면 이름 앞에 🛡). 중계가 늦거나 끊길 수 있어 참고용입니다 — 보는 눈과 무선 교신을 대신하지 않습니다.</div>`);
    teamRoomsLoad();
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
  uiSheetOpen('team', '위치 공유', _tmOpsecNote() + `<div class="tm-gh"><b>${escHtml(teamGroupName())}</b>${TEAM.code ? `<span class="tm-code">${teamCodeFmt(TEAM.code)}</span>` : ''}${TEAM.pw ? '<span class="tm-lock" title="비밀번호 그룹">🔒</span>' : ''}${TEAM.listed ? '<span class="tm-now" title="열린 방 목록에 올라 있습니다">목록</span>' : ''}${_tmAdm() ? `<span class="tm-adm" ${act('teamAdminOpen')} title="관리자 모드 — 모든 방">🛡 관리자</span>` : ''}` +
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
    (TEAM.code ? `<div class="ui-btns"><div class="ui-btn block sm" ${act('teamListToggle')}>${TEAM.listed ? '📋 방 목록에 올라 있음 — 내리기' : '📋 방 목록에 올리기(누구나 찾게)'}</div></div>` : '') +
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
  uiSheetOpen('team', '내 그룹', _tmAdminBar() + `<div class="sh-sub">이 기기에서 만들었거나 들어갔던 그룹입니다. 누르면 번호 · 비밀번호 없이 들어갑니다.</div>` +
    (n ? `<div class="tm-glist">${_tmGroupRows()}</div>` : `<div class="sh-note">아직 그룹이 없습니다.</div>`) +
    _tmRoomsBox() +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('teamCreateOpen')}>새 그룹 만들기</div><div class="ui-btn block" ${act('teamJoinOpen')}>번호로 들어가기</div></div>` +
    `<div class="ui-btns"><div class="ui-btn block" ${act('qrScanStart')}>초대 QR 비추기</div>${TEAM.id ? `<div class="ui-btn block" ${act('teamOpen')}>그룹 화면</div>` : ''}</div>` +
    `<div class="rm-note">'방 목록에 올리기'를 고른 그룹만 '열린 방'에 이름 · 번호가 뜹니다(12시간 동안 아무도 쓰지 않으면 빠집니다). 나머지 그룹은 번호를 아는 사람만 압니다. 다른 사람이 만든 그룹은 한 번 들어가면 '내 그룹'에 생깁니다. 비밀번호는 저장하지 않고 열쇠만 이 기기에 둡니다(동기화 · 백업에 넣지 않음).</div>`);
  teamRoomsLoad();
}
// 관리자 모드(34-admin)면 맨 위에 '모든 방' 단추
const _tmAdm = () => typeof admIsOn === 'function' && admIsOn();
function _tmAdminBar() { return _tmAdm() ? `<div class="ui-btns"><div class="ui-btn block primary tm-admbar" ${act('teamAdminOpen')}>🛡 관리자 — 모든 방(비밀번호 없이)</div></div>` : ''; }
// ── 열린 방 — 중계의 방 목록(만든 사람이 올린 그룹). 누르면 번호를 채운 들어가기 칸(비밀번호 방은 비밀번호 칸) ──
let _tmRooms = [], _tmRoomsSeq = 0;
function _tmRoomsBox() {
  return `<div class="sh-sec tm-rh">열린 방<span class="tm-rr" ${act('teamRoomsLoad')} title="방 목록 새로 받기">↻ 새로</span></div>` +
    `<div class="tm-glist" id="tm-rooms"><div class="sh-note">방 목록을 받는 중…</div></div>`;
}
function _tmRoomRows(list) {
  const mine = new Map(teamGroups().filter(g => g.code).map(g => [g.code, g]));
  return list.map(r => {
    const cur = !!TEAM.code && r.code === TEAM.code, my = mine.has(r.code);
    return `<div class="tm-grp${cur ? ' cur' : ''}" data-room="${r.code}"><div class="tm-gpick" ${act('teamRoomPick', r.code)}>` +
      `<b>${escHtml(r.name)}${r.lock ? ' <span class="tm-lock" title="비밀번호 방">🔒</span>' : ''}${cur ? ' <span class="tm-now">지금 그룹</span>' : my ? ' <span class="tm-now">내 그룹</span>' : ''}</b>` +
      `<span><i class="tm-gc">${teamCodeFmt(r.code)}</i> · ${r.ago < 60e3 ? '방금' : _tmWhen(Date.now() - r.ago)} 씀${r.lock ? ' · 비밀번호 필요' : ''}</span></div></div>`;
  }).join('');
}
async function teamRoomsLoad() {
  const seq = ++_tmRoomsSeq, box = () => (seq === _tmRoomsSeq ? document.getElementById('tm-rooms') : null);
  const b0 = box();
  if (!b0) return null;
  b0.innerHTML = uiLoadingHtml('방 목록을 받는 중…', 2);
  let list;
  try { list = await teamRooms(); } catch (e) {
    const b = box();
    if (b) b.innerHTML = uiErrorHtml('방 목록을 받지 못했습니다 — 인터넷 연결을 확인해 주세요. 번호 · QR 로는 들어갈 수 있습니다.', act('teamRoomsLoad'));
    return null;
  }
  _tmRooms = list;
  const b = box();
  if (b) b.innerHTML = list.length ? _tmRoomRows(list) : `<div class="sh-note">아직 목록에 올린 방이 없습니다 — 그룹을 만들 때 '방 목록에 올리기'를 고르면 여기에 뜹니다.</div>`;
  return list;
}
async function teamRoomPick(code) {
  const r = _tmRooms.find(x => x.code === code);
  if (!r) { uiToast('목록에 없는 방입니다 — ↻ 로 새로 받아 주세요', 'warn'); return false; }
  if (TEAM.code === code) { teamOpen(); return true; }
  const g = teamGroups().find(x => x.code === code);
  if (g) return teamSwitch(g.id);           // 전에 들어갔던 방 — 열쇠가 이 기기에 있다
  if (_tmAdm()) {                            // 관리자 모드 — 맡긴 열쇠가 있으면 비밀번호 없이
    try { if (!ADM.list.some(x => x.code === code) || Date.now() - ADM.at > 60e3) await admRooms(); } catch (e) { _swallow(e); }
    const a = ADM.list.find(x => x.code === code);
    if (a) return teamAdminJoin(a.id);
  }
  teamJoinOpen(code, r);
  return true;
}
// 그룹 만들기 · 들어가기 칸
const _tmField = (id, label, attrs) => `<label class="tm-f"><span>${label}</span><input id="${id}" ${attrs}></label>`;
function teamCreateOpen() {
  _tmView = 'create';
  uiSheetOpen('team', '그룹 만들기', `<div class="sh-sub">그룹 번호(8자리)가 만들어집니다. 함께 할 사람에게 번호(또는 QR)를 알려 주세요.</div>` +
    _tmField('tm-gname', '그룹 이름', `maxlength="24" placeholder="예: 제주 1편대" autocomplete="off"`) +
    _tmField('tm-gpw', '비밀번호 (선택)', `type="password" maxlength="40" placeholder="비워 두면 번호만 알면 들어옵니다" autocomplete="new-password"`) +
    _tmField('tm-me', '내 호출부호', `maxlength="16" placeholder="예: HL9631" autocomplete="off" value="${escHtml(TEAM.name)}"`) +
    `<label class="tm-chk"><input type="checkbox" id="tm-glist" checked><span><b>방 목록에 올리기</b> — 위치 공유 화면의 '열린 방'에 이 방 이름이 떠서 번호 없이 눌러 들어옵니다</span></label>` +
    `<div class="ui-btns mt8"><div class="ui-btn block primary" ${act('teamCreateGo')}>만들기</div><div class="ui-btn block" ${act('teamOpen')}>뒤로</div></div>` +
    `<div class="rm-note">비밀번호를 걸면 번호와 비밀번호를 둘 다 아는 사람만 위치 · 메시지를 봅니다. 비밀번호 없이 방 목록에 올리면 앱을 쓰는 누구나 들어와 위치를 봅니다 — 임무에는 비밀번호를 걸어 주세요. 비밀번호는 이 기기에 저장하지 않고 열쇠만 남깁니다. 앱 관리자는 관리자 비밀번호로 모든 방에 비밀번호 없이 들어올 수 있습니다(들어오면 이름 앞에 🛡).</div>`);
}
const _tmVal = id => { const el = document.getElementById(id); return el ? el.value : ''; };
async function teamCreateGo() {
  const g = _tmVal('tm-gname').trim(), pw = _tmVal('tm-gpw'), me = _tmVal('tm-me');
  const lc = document.getElementById('tm-glist'), list = !!(lc && lc.checked);
  if (!g) { uiToast('그룹 이름을 넣어 주세요', 'warn'); return null; }
  if (!_teamClean(me) && !TEAM.name) { uiToast('내 호출부호를 넣어 주세요', 'warn'); return null; }
  if (TEAM.id && !(await uiConfirm(`새 그룹 "${_teamCleanG(g)}"을(를) 만들까요?\n\n지금 그룹(${teamGroupName()}${TEAM.on ? ' · 위치 공유 중' : TEAM.mon ? ' · 모니터링 중' : ''})에서 나갑니다. 지금 그룹은 '내 그룹' 목록에 남습니다.`, { okText: '만들기', cancelText: '그대로 두기' }))) return null;
  if (list && !pw && !(await uiConfirm(`비밀번호 없이 방 목록에 올릴까요?\n\n앱을 쓰는 누구나 '열린 방'에서 "${_teamCleanG(g)}"을(를) 눌러 들어와 위치 · 메시지를 봅니다.`, { okText: '그대로 만들기', cancelText: '돌아가기' }))) return null;
  return teamCreate(g, pw, me, list);
}
// room — '열린 방'에서 골랐으면 그 방: 번호를 채우고, 비밀번호 방일 때만 비밀번호 칸
let _tmJoinRoom = null;
function teamJoinOpen(code, room) {
  _tmView = 'join';
  _tmJoinRoom = room && _teamCodeOk(room.code) ? room : null;
  const r = _tmJoinRoom;
  uiSheetOpen('team', r ? '방 들어가기' : '그룹 들어가기', (r ? `<div class="tm-gh"><b>${escHtml(r.name)}</b>${r.lock ? '<span class="tm-lock" title="비밀번호 방">🔒</span>' : ''}</div>` +
      `<div class="sh-sub">${r.lock ? '비밀번호가 걸린 방입니다 — 만든 사람에게 받은 비밀번호를 넣으세요.' : '내 호출부호를 넣고 들어가세요.'}</div>`
    : `<div class="sh-sub">그룹을 만든 사람에게 받은 번호(와 비밀번호)를 넣으세요.</div>`) +
    _tmField('tm-code', '그룹 번호', `maxlength="9" placeholder="K7QM-2XPA" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escHtml(teamCodeFmt(typeof code === 'string' ? teamCodeNorm(code) : ''))}"`) +
    (!r || r.lock ? _tmField('tm-jpw', r ? '비밀번호' : '비밀번호 (있으면)', `type="password" maxlength="40" autocomplete="off"`) : '') +
    _tmField('tm-me', '내 호출부호', `maxlength="16" placeholder="예: HL9631" autocomplete="off" value="${escHtml(TEAM.name)}"`) +
    `<div class="ui-btns mt8"><div class="ui-btn block primary" ${act('teamJoinGo')}>들어가기</div><div class="ui-btn block" ${act('teamOpen')}>뒤로</div></div>`);
}
async function teamJoinGo() {
  const me = _tmVal('tm-me');
  if (!_teamClean(me) && !TEAM.name) { uiToast('내 호출부호를 넣어 주세요', 'warn'); return false; }
  const code = teamCodeNorm(_tmVal('tm-code')), r = _tmJoinRoom && _tmJoinRoom.code === code ? _tmJoinRoom : null;
  return teamJoinCode(code, _tmVal('tm-jpw'), me, r);
}
// 초대 — 번호 · QR
function teamInviteOpen() {
  if (!TEAM.id) { teamOpen(); return; }
  _tmView = 'invite';
  uiSheetOpen('team', '그룹 초대', `<div class="tm-gh"><b>${escHtml(teamGroupName())}</b>${TEAM.pw ? '<span class="tm-lock">🔒</span>' : ''}</div>` +
    (TEAM.code ? `<div class="tm-big">${teamCodeFmt(TEAM.code)}</div>` : '') +
    `<div class="sy-qr"></div>` +
    `<div class="sh-sub">${TEAM.code ? '함께 할 사람이 [위치 공유 → 그룹 들어가기]에 이 번호를 넣거나 QR 을 비추면 들어옵니다(카메라 앱으로 비춰도 됩니다). ' : '함께 할 사람이 이 QR 을 비추면 들어옵니다. '}` +
    (TEAM.pw ? '비밀번호는 따로 알려 주세요 — QR · 번호에는 들어 있지 않습니다.' : '비밀번호가 없어 번호(QR)만 알면 누구나 들어옵니다 — 그룹 밖에 보이지 마세요.') + `</div>` +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('teamInviteShare')}>번호 보내기(문자 · 카톡)</div><div class="ui-btn block primary" ${act('teamOpen')}>완료</div></div>`);
  qrInto(document.querySelector('#ui-sheet .sy-qr'), teamUrl(), 4);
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
    `<div class="ui-btns mt6"><div class="ui-btn block sm" ${act('teamOpen')}>그룹 화면</div>${TEAM.mon ? `<div class="ui-btn block sm primary" ${act('teamPushOpen', '')}>📤 Push</div>` : ''}</div>`, { size: 'full' });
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
// 받기: 설명을 풀고 중계가 붙인 파일 주소(중계/그룹 주제/file/…)에서 받아 풀어 기기(IndexedDB)에 둔다.
//   중계는 파일을 3시간쯤 뒤 지운다 — 받은 기기에는 남는다. 대화에서 밀려난 사진은 기기에서도 지운다.
const _teamImgUrls = new Map();          // id → blob: 주소(화면에 쓰는 동안)
let _teamImgDbP = null;
function _teamImgDb() {
  if (_teamImgDbP) return _teamImgDbP;
  _teamImgDbP = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no idb')); return; }
    const rq = indexedDB.open(appDbName('navaid-teamimg'), 1);
    rq.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains('img')) db.createObjectStore('img', { keyPath: 'id' }); };
    rq.onsuccess = () => res(idbWatch(rq.result, () => { _teamImgDbP = null; }));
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
// 중계 파일 주소만 받는다(다른 곳 · 다른 그룹 주제에서 가져오게 하지 않는다)
function _teamImgUrlOk(u) {
  const base = SYNC_RELAY + teamTopic() + '/file/';
  return typeof u === 'string' && u.startsWith(base) && /^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9]{1,16})?$/.test(u.slice(base.length));
}
// 암호화 — [1][iv 12][암호문] · 소식 id 를 함께 묶어(AAD) 다른 사진 파일로 바꿔치기하면 풀리지 않는다
const _teamImgAad = id => new TextEncoder().encode('skycompass-team-img|' + id);
async function _teamImgSeal(bytes, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: _teamImgAad(id) }, await _syKey(TEAM.key), bytes));
  const out = new Uint8Array(13 + ct.length); out[0] = 1; out.set(iv, 1); out.set(ct, 13);
  return out;
}
async function _teamImgOpen(buf, id) {
  const bad = new Error('bad'); bad.bad = true;
  if (!(buf.length > 30 && buf[0] === 1)) throw bad;
  let pt;
  try { pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(1, 13), additionalData: _teamImgAad(id) }, await _syKey(TEAM.key), buf.slice(13))); }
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
    `<div class="rm-note">긴 변 ${TEAM_IMG_SIDE}px 안팎으로 줄이고 위치 정보(EXIF)를 지운 뒤, 그룹 열쇠로 암호화해 앱 중계에 올립니다. 중계는 파일을 약 3시간 뒤 지웁니다 — 받은 기기에는 남습니다.</div>`, { size: 'full' });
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
    const r = await fetchTo(it.url, { cache: 'no-store' }, 45000);
    if (r.status === 404 || r.status === 410) { set('exp'); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    // 크기를 먼저 본다 — 너무 큰 것은 받지 않는다(다 받은 뒤 버리면 데이터만 쓴다)
    if (+r.headers.get('Content-Length') > TEAM_IMG_MAXB) { const e = new Error('bad'); e.bad = true; throw e; }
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
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('teamChatOpen')}>대화로</div><div class="ui-btn block primary" ${act('teamImgSave', id)}>저장 · 공유</div></div>`, { size: 'full' });
  return true;
}
async function teamImgSave(id) {
  const it = TEAM.msgs.find(x => x.id === id && x.ty === 'img');
  const rec = await _teamImgGet(id);
  if (!it || !rec || !rec.data) { uiToast(TEAM_IMG_ST.gone, 'warn'); return 'none'; }
  const d = new Date(it.t), p2 = v => String(v).padStart(2, '0');
  const name = `skycompass_${_teamClean(it.mine ? teamCallsign() : it.n, 16).replace(/[^\w가-힣-]+/g, '_') || 'photo'}_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.jpg`;
  try { return await shareFile(name, new Blob([rec.data], { type: 'image/jpeg' }), 'image/jpeg', name, `사진을 저장했습니다 — ${name}`); }
  catch (e) { _swallow(e); uiToast('사진을 저장하지 못했습니다', 'warn'); return 'fail'; }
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
      `<div class="ui-btns mt6"><div class="ui-btn block primary" ${act('teamPushGo')}>보내기</div></div>`;
  } else if (_tmPush.tab === 'pt') {
    const f = tpFolders();
    let rows = '', n = 0;
    f.forEach((fd, fi) => {
      if (!fd.pts.length || n >= 200) return;
      rows += `<div class="sh-sec">${escHtml(fd.name)}</div>`;
      fd.pts.forEach((p, pi) => {
        if (n++ >= 200) return;
        const k = `${fi}:${pi}`;
        rows += `<div class="sh-row tm-pick" ${act('teamPushPick', k)}><span class="rm-chk${_tmPush.sel.has(k) ? ' on' : ''}"></span><span><b>${escHtml(p.name)}</b><small>${coordFmt(p.lat, p.lon)}</small></span></div>`;
      });
    });
    body = `<div class="ui-btns"><div class="ui-btn block sm" ${act('teamPushCenter')}>지도 가운데를 포인트로</div><div class="ui-btn block sm" ${act('teamPushFile', 'pt')}>파일에서(GPX · KML)</div></div>` +
      (rows || `<div class="sh-note">저장된 포인트가 없습니다 — 지도 가운데를 보내거나 파일에서 보내세요.</div>`) +
      `<div class="ui-btns mt8"><div class="ui-btn block primary${_tmPush.sel.size ? '' : ' off'}" ${act('teamPushGo')}>고른 포인트 ${_tmPush.sel.size}개 보내기</div></div>`;
  } else if (_tmPush.tab === 'img') {
    body = `<div class="ui-btns"><div class="ui-btn block primary" ${act('teamPhotoPick', 'push')}>📷 사진 찍기 · 고르기</div></div>` +
      `<div class="sh-note">고른 사진을 미리 보고 설명을 붙여 보냅니다. 긴 변 ${TEAM_IMG_SIDE}px 안팎으로 줄이고 위치 정보(EXIF)를 지운 뒤 그룹 열쇠로 암호화해 올립니다.</div>`;
  } else {
    const f = tpTrkFolders();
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
      `<div class="ui-btns mt8"><div class="ui-btn block primary${_tmPush.trk ? '' : ' off'}" ${act('teamPushGo')}>고른 트랙 보내기</div></div>`;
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
  const name = await uiPrompt(`지도 가운데(${coordFmt(c.lat, c.lng)})를 보냅니다 — 포인트 이름`, 'PT1');
  if (name === null) return false;
  return _tmPushed(await teamPushPoints([{ name: name || 'PT1', lat: c.lat, lon: c.lng }], _tmPush.to), '포인트');
}
function teamPushFile(kind) {
  pickTextFile(async (text, fname) => {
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
  try { splashStart(); } catch (e) { _swallow(e); }
  return g ? teamJoinLink(decodeURIComponent(g[1])) : teamJoin(m[1]);
}
setTimeout(teamCheckHash, 1500);
window.addEventListener('hashchange', teamCheckHash);

try { if (TEAM.id && !teamGroups().some(g => g.id === TEAM.id)) _teamGroupRemember(); } catch (e) { _swallow(e); }
_teamHomeEnsure();
_SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => ACT(act('teamOpen'), '위치 공유', TEAM.id ? (TEAM.on ? `항공기 · 공유 중 — ${teamGroupName()}` : TEAM.mon ? `모니터링 중 — ${teamGroupName()}` : `${teamGroupName()} · 공유 꺼짐`) : '그룹을 만들어 항공기 위치 · 메시지 · 포인트 · 트랙을 나눈다(암호화 중계)') });
appRegister({ teamOpsecOk, followBtnPress, followMine, teamTrackOn, teamTrackOff, teamUseHandPos, teamOpen, teamCreate, teamRoomsLoad, teamRoomPick, teamListToggle, teamSwitch, teamGroupForget, teamGroupsOpen, teamCreateOpen, teamCreateGo, teamJoinOpen, teamJoinGo, teamInviteOpen, teamInviteShare, teamStart, teamStop, teamLeave, teamNameSet, teamViewToggle,
  teamMonitorStart, teamMonitorStop, teamFocus, teamChatOpen, teamChatSend, teamQuick, teamMsgRetry, teamItemShow, teamItemDto,
  teamPushOpen, teamPushTo, teamPushTab, teamPushPick, teamPushPickTrk, teamPushGo, teamPushCenter, teamPushFile,
  teamPhotoPick, teamPhotoSend, teamPhotoCancel, teamImgView, teamImgSave, teamImgRetry });
