// ══════════════════════════════════════════════════════════════════
//  16-radio — NAV 무선 화면 · 주파수 메모 · 스쿼크 메모
// ══════════════════════════════════════════════════════════════════
// 가민 연습용으로 만든 무선 패널(COM1/COM2 · MIC · 인터콤 · HF · SELCAL · XPDR)은 걷어 냈다.
// 이 앱은 실제 무선기 · 트랜스폰더를 조작할 수 없기 때문이다. 실제 비행에 쓰이는 것만 남긴다.
//   · NAV 무선 — NAV1 · NAV2 는 PFD 계기(CDI · 방위 지시침)가 쓴다. 자동 튜닝 스위치 · 지금 국 ·
//                손으로 고르기(국 이름 / 주파수).
//   · 주파수 메모 — 관제 · 공역 주파수를 누르면 여기에 남는다. 무선기에 손으로 넣을 때 크게 보고 읽는다.
//   · 스쿼크 메모 — 관제가 준 트랜스폰더 코드를 적어 둔다.

const COM_MEMO_MAX = 12;
let comMemo = [];
try { comMemo = JSON.parse(localStorage.getItem('comMemo') || '[]') || []; } catch (e) { _swallow(e); }
let squawkMemo = '';
try { squawkMemo = localStorage.getItem('squawkMemo') || ''; } catch (e) { _swallow(e); }

function _radioEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _comMemoSave() { try { localStorage.setItem('comMemo', JSON.stringify(comMemo)); } catch (e) { _swallow(e); } }
// 주파수를 메모에 — 같은 주파수는 맨 앞으로 올린다
function comMemoAdd(freq, label) {
  const f = String(freq || '').trim();
  if (!/^\d{3}\.\d{1,3}$/.test(f)) return false;
  comMemo = comMemo.filter(m => m.f !== f);
  comMemo.unshift({ f, l: String(label || '').trim().slice(0, 40), t: Date.now() });
  if (comMemo.length > COM_MEMO_MAX) comMemo.length = COM_MEMO_MAX;
  _comMemoSave();
  try { uiToast(`${f}${label ? ' · ' + label : ''} — 주파수 메모에 남김`); } catch (e) { _swallow(e); }
  try { if (window.currentMode === 'NAVRADIO') switchMode('NAVRADIO'); } catch (e) { _swallow(e); }
  return true;
}
function comMemoDel(i) {
  const was = comMemo.slice();
  comMemo.splice(i, 1); _comMemoSave();
  switchMode('NAVRADIO');
  try { uiUndoToast('주파수 메모를 지웠습니다', () => { comMemo = was; _comMemoSave(); switchMode('NAVRADIO'); }); } catch (e) { _swallow(e); }
}
async function comMemoPrompt() {
  const v = await uiPrompt('주파수 메모 — 주파수(예: 118.1)와 이름을 띄어 넣으세요\n예) 118.1 김포 TWR', '');
  if (v == null) return;
  const m = String(v).trim().match(/^(\d{3}\.\d{1,3})\s*(.*)$/);
  if (!m) { uiAlert('주파수를 118.1 처럼 넣어 주세요.'); return; }
  comMemoAdd(m[1], m[2]);
}
async function squawkSet() {
  const v = await uiPrompt('스쿼크 코드 — 관제가 준 트랜스폰더 코드(0~7 네 자리)', squawkMemo || '');
  if (v == null) return;
  const c = String(v).trim();
  if (c && !/^[0-7]{4}$/.test(c)) { uiAlert('0~7 숫자 네 자리로 넣어 주세요.'); return; }
  squawkMemo = c;
  try { localStorage.setItem('squawkMemo', squawkMemo); } catch (e) { _swallow(e); }
  switchMode('NAVRADIO');
}

// ── 가까운 관제 주파수 — 누르면 주파수 메모에 ─────────────────────────
// 비행장 정보(AIRFIELD_INFO)의 TWR · GND · APP 중 VHF(118~137MHz)만 — UHF 는 민간 무선기로 못 쓴다.
// 군 비행장 세부는 CDU INFO 처럼 잠금을 따른다. 가까운 순 두 곳(기준 공항을 골라 뒀으면 그곳 먼저).
function _radioVhf(str) {
  const m = String(str || '').match(/\d{3}\.\d{1,3}/g) || [];
  const f = m.find(x => +x >= 118 && +x < 137);
  return f || null;
}
function radioNearAtc(n) {
  if (typeof AIRFIELD_INFO === 'undefined' || typeof AIRPORTS_KR === 'undefined') return [];
  const out = [];
  const add = a => {
    if (!a || out.some(o => o.icao === a.icao)) return;
    let inf = null;
    try { const i = _afldIndexOf(a.icao); inf = i >= 0 ? AIRFIELD_INFO[i] : null; } catch (e) { _swallow(e); }
    if (!inf || !(inf.pub || window._afldUnlocked)) return;
    const fr = [['TWR', inf.twr], ['GND', inf.gnd], ['APP', inf.app]].map(([k, v]) => ({ k, f: _radioVhf(v) })).filter(x => x.f);
    if (!fr.length) return;
    out.push({ icao: a.icao, name: a.name, d: distance(S.lat, S.lon, a.lat, a.lon), fr });
  };
  try { if (typeof emergRefIcao !== 'undefined' && emergRefIcao) add(AIRPORTS_KR.find(a => a.icao === emergRefIcao)); } catch (e) { _swallow(e); }
  AIRPORTS_KR.slice().sort((a, b) => distance(S.lat, S.lon, a.lat, a.lon) - distance(S.lat, S.lon, b.lat, b.lon))
    .forEach(a => { if (out.length < (n || 2)) add(a); });
  return out.slice(0, n || 2);
}
function _radioAtcHtml() {
  const L = radioNearAtc(2);
  if (!L.length) return '';
  return `<div class="rd-h">가까운 관제 <span class="rd-hs">누르면 메모에</span></div>` + L.map(a =>
    `<div class="rd-atc"><b>${_radioEsc(a.icao)}</b><span>${_radioEsc(a.name)} · ${a.d < 10 ? a.d.toFixed(1) : Math.round(a.d)}NM</span>` +
    `<div class="rd-atc-f">${a.fr.map(x => `<i ${act('comMemoAdd', x.f, `${a.name} ${x.k}`)}>${x.k} <b>${x.f}</b></i>`).join('')}</div></div>`).join('');
}

// ── NAV 무선 화면 ────────────────────────────────────────────────
function _radioNavCard(k) {
  const r = navRadios[k] || {};
  const d = Number.isFinite(r.lat) && Number.isFinite(r.lon) ? distance(S.lat, S.lon, r.lat, r.lon) : null;
  const b = d != null ? fmtA(toMag(bearing(S.lat, S.lon, r.lat, r.lon))) + '°' : '---';
  const v = (typeof ENR_VORS !== 'undefined' ? ENR_VORS : []).find(x => x.id === r.id);
  const name = r.loc ? '로컬라이저' : v ? v.name : '';
  return `<div class="rd-nav" ${act('openNavSel', k.toLowerCase())}>` +
    `<div class="rd-k">${k}</div>` +
    `<div class="rd-id">${_radioEsc(r.id || '----')}<small>${_radioEsc(name)}</small></div>` +
    `<div class="rd-f">${_radioEsc(r.freq || '---.--')}</div>` +
    `<div class="rd-bd">${b} · ${d != null ? uDistC(d) : '---'}</div></div>`;
}
function renderNavRadioScreen(container, footer, title) {
  title.innerText = 'NAV 무선 · 주파수 메모';
  const on = typeof navAutoOn !== 'undefined' && navAutoOn;
  const memo = comMemo.length
    ? comMemo.map((m, i) => `<div class="rd-memo"><b>${_radioEsc(m.f)}</b><span>${_radioEsc(m.l || '')}</span>` +
        `<i ${act('comMemoDel', i)} title="지우기" aria-label="지우기">✕</i></div>`).join('')
    : `<div class="rd-none">관제 · 공역 주파수(지도 상태줄 📻 · 비행장 정보의 초록 주파수 · 접근 카드)를 누르면 여기에 남습니다.</div>`;
  container.innerHTML = `<div class="rd-wrap">` +
    `<div class="rd-auto${on ? ' on' : ''}" ${act('navAutoToggle')}>` +
      `<div><b>NAV AUTO TUNE</b><span>${on ? 'NAV1 = 가까운 비행장 VOR · NAV2 = 가까운 항로 VOR' : '꺼짐 — 손으로 맞춘 국 그대로'}</span></div>` +
      `<em>${on ? 'ON' : 'OFF'}</em></div>` +
    _radioNavCard('NAV1') + _radioNavCard('NAV2') +
    `<div class="rd-hint">NAV 칸을 누르면 국을 고르거나 주파수를 직접 넣습니다(손으로 맞추면 자동 튜닝은 꺼집니다).</div>` +
    _radioAtcHtml() +
    `<div class="rd-h">주파수 메모 <span ${act('comMemoPrompt')}>＋ 넣기</span></div>` + memo +
    `<div class="rd-h">스쿼크 메모</div>` +
    `<div class="rd-sq" ${act('squawkSet')}><b>${squawkMemo || '----'}</b><span>관제가 준 코드를 적어 두기 · 누르면 바꾸기</span></div>` +
    `<div class="rd-hint">비상 7700 · 무선 두절 7600 · 불법 간섭 7500</div>` +
    `</div>`;
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.NAVRADIO = renderNavRadioScreen;
// 자동 튜닝이 국을 바꾸거나 스위치가 바뀌면 이 화면도 맞춘다(16-navauto.js 가 cduNavSync 를 부른다)
appEvery('radioScreen', 2000, () => {
  if (window.currentMode !== 'NAVRADIO') return;
  const el = document.querySelector('#mainContentArea .rd-auto');
  const on = typeof navAutoOn !== 'undefined' && navAutoOn;
  if (el && el.classList.contains('on') !== on) switchMode('NAVRADIO');
}, { visual: true });

appRegister({ comMemoAdd, comMemoDel, comMemoPrompt, squawkSet });
