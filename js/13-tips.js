// ══════════════════════════════════════════════════════════════════
//  13-tips — 새 기능을 처음 볼 때 한 번씩 짚어 주는 말풍선
// ══════════════════════════════════════════════════════════════════
// 시작 안내(오버레이)는 예전 화면 기준이라, 그 뒤에 생긴 기능(구간 고도 · 우회 · 바람 추정 ·
// 브리핑 · 경로 단면 …)은 알아채기 어려웠다. 그 기능이 화면에 처음 나타나는 순간 그 곁에
// 짧은 말풍선을 한 번 띄운다. 본 것은 기기에 남기고(tipSeen), Setting 에서 다시 볼 수 있다.
// 한 번에 하나만, 12초 뒤 저절로 접힌다. 자동 검사(브라우저 자동화) 중에는 띄우지 않는다.

const TIPS = [
  { key: 'legalt', sel: '.fp-alt', text: '⬆ 구간마다 계획 고도를 넣으면 지형 · MSA · 장애물 · 공역 높이와 견줘 ✓ / ▲주의 / ✖문제 로 알려 줍니다.' },
  { key: 'avoid', sel: '.fp-avoid', text: '↷ 우회 — 금지·제한구역을 1NM 띄워 비켜 가는 지점을 넣습니다. 알림의 되돌리기로 원래대로.' },
  { key: 'brief', sel: '[data-act="briefOpen"]', text: '📝 브리핑 — 출발 전에 기상 · 연료 · 일몰 · 공역 · 장애물을 한 장으로 봅니다.' },
  { key: 'search', sel: '.id-sugg .id-row', text: '공항 · VOR · 픽스 · NDB · 헬기장 · 내 포인트를 이름으로 찾습니다. 눌러서 바로 넣기.' },
  { key: 'flyover', sel: '.wpt-fly b', text: '선회 방식 — 미리 돌기(fly-by)는 지점 앞에서, 지나서 돌기(fly-over)는 지점 위를 지난 뒤 돕니다.' },
  { key: 'wind', sel: '.st-chip[data-act="windEstApply"]', text: '🌬 선회하며 GPS 로 잰 바람입니다. 누르면 PLAN 계획 바람에 넣습니다.' },
  { key: 'stmore', sel: '.st-chip.more', text: '⋯ 접힌 상태 칩이 더 있습니다. 누르면 펼칩니다.' },
  { key: 'tcutseg', sel: '#tcut-seg', text: '전방 | 경로 — 경로 단면은 계획한 길을 따라 지형 · 장애물 · 계획 고도를 보여 줍니다.' },
  { key: 'legend', sel: '.lg-open', text: '지도 기호와 경보 색이 헷갈리면 여기서 한 장으로 봅니다.' },
];
const TIP_SHOW_MS = 12000;
let tipsForce = false, _tipEl = null, _tipT = 0, _tipCur = null;
function _tipSeen() { try { return JSON.parse(localStorage.getItem('tipSeen') || '{}') || {}; } catch (e) { return {}; } }
function _tipMark(key) { const s = _tipSeen(); s[key] = Date.now(); try { localStorage.setItem('tipSeen', JSON.stringify(s)); } catch (e) { _swallow(e); } }
function _tipsOn() { return tipsForce || !(navigator.webdriver); }
function _tipVisible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}
function tipShow(t, anchor) {
  tipHide();
  _tipCur = t;
  _tipMark(t.key);
  const el = document.createElement('div');
  el.className = 'app-tip';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="tip-t">${t.text}</div><div class="tip-b"><span data-act="tipHide">알겠어요</span></div>`;
  document.body.appendChild(el);
  // 가리키는 것 바로 아래(자리가 없으면 위)에, 화면 밖으로 나가지 않게
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const below = r.bottom + 8 + h < innerHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  el.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
  el.classList.add(below ? 'down' : 'up');
  el.style.setProperty('--ax', Math.max(12, Math.min(w - 12, r.left + r.width / 2 - parseFloat(el.style.left))) + 'px');
  _tipEl = el;
  clearTimeout(_tipT);
  _tipT = setTimeout(tipHide, TIP_SHOW_MS);
}
function tipHide() { clearTimeout(_tipT); if (_tipEl) { _tipEl.remove(); _tipEl = null; } _tipCur = null; }
// 화면에 처음 나타난 기능이 있으면 그 곁에 하나
function tipsTick() {
  if (!_tipsOn() || _tipEl) return;
  const seen = _tipSeen();
  for (const t of TIPS) {
    if (seen[t.key]) continue;
    const el = [...document.querySelectorAll(t.sel)].find(_tipVisible);
    if (el) { tipShow(t, el); return; }
  }
}
function tipsReset() {
  try { localStorage.removeItem('tipSeen'); } catch (e) { _swallow(e); }
  uiToast('새 기능 안내를 다시 보여 드립니다 — 그 기능이 화면에 나올 때 한 번씩');
}
appEvery('tips', 1500, tipsTick, { visual: true });
if (typeof _SETTINGS_EXTRA !== 'undefined')
  _SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('tipsReset'), '💡 새 기능 안내 다시 보기', '구간 고도 · 우회 · 바람 추정 · 브리핑 · 경로 단면 … 처음 볼 때의 말풍선') });
appRegister({ tipHide, tipsReset });
