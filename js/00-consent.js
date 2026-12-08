// ══════════════════════════════════════════════════════════════════
//  00-consent — 처음 켤 때 동의(이용약관 · 면책 · 개인정보 · 위치정보 안내)
// ══════════════════════════════════════════════════════════════════
// 동의하기 전에는 GPS 를 저절로 붙이지 않는다(14-navaid 의 navAutoGps 가 여기를 본다).
// 약관 · 처리방침의 내용이 바뀌면 CONSENT_VER 를 올린다 — 다시 묻는다.
// 동의 기록은 기기마다다(백업 · 동기화로 옮기지 않는다 — 13-data · 24-sync 의 제외 목록).
// 자동 검사(navigator.webdriver)에서는 띄우지 않는다 — 검사는 consentShow() 로 직접 본다.
const CONSENT_VER = '2026-12-08';   // 2026-12-08 — 💡 건의사항(처리방침 1 · 2 · 3 · 6항)
function consentOk() {
  try { return localStorage.getItem('consentV') === CONSENT_VER; } catch (e) { return true; }   // 저장소를 못 쓰면 막지 않는다
}
function consentAt() { try { return +localStorage.getItem('consentAt') || 0; } catch (e) { return 0; } }

function consentShow() {
  if (document.getElementById('consent-ov')) return;
  const ov = document.createElement('div');
  ov.id = 'consent-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'cs-title');
  ov.innerHTML = `<div class="cs-box">
    <h2 id="cs-title">시작하기 전에</h2>
    <div class="cs-body">
      <div class="cs-item cs-warn"><b>보조 항법 도구입니다</b>
        인가된 항법장비 · 공식 항공정보(AIP · NOTAM · 기상)를 대신하지 않습니다. 표시되는 위치 · 고도 · 교통 · 기상 · 장애물은
        늦거나 틀릴 수 있으며, 비행 판단과 책임은 조종사에게 있습니다.</div>
      <div class="cs-item"><b>위치 정보는 이 기기 안에서</b>
        GPS 위치는 계기 · 지도 · 항적 기록을 위해 이 기기 안에서만 쓰고 저장합니다. 운영자는 따로 서버를 두지 않으며 위치를 모으지 않습니다.</div>
      <div class="cs-item"><b>켠 기능은 외부 서비스에 위치(범위)를 보냅니다</b>
        지도 그림 · 주변 항공기 · 주변 선박 · 날씨 · 장애물 · 주소 검색은 지금 위치나 화면 범위를 해당 서비스에 보내 자료를 받습니다.
        위치 보고 · 기기 동기화는 암호화해 공개 중계(ntfy.sh)를 거칩니다. 자세한 목록은 개인정보 처리방침에 있습니다.</div>
      <div class="cs-item"><b>만 14세 미만</b>은 보호자와 함께 읽고 보호자의 동의를 받아 쓰십시오.</div>
    </div>
    <label class="cs-chk"><input type="checkbox" id="cs-terms"> <span>[필수] <a href="terms.html" target="_blank" rel="noopener">이용약관 · 면책</a>에 동의합니다</span></label>
    <label class="cs-chk"><input type="checkbox" id="cs-priv"> <span>[필수] <a href="privacy.html" target="_blank" rel="noopener">개인정보 · 위치정보 처리방침</a>을 읽었고, 위 외부 전송에 동의합니다</span></label>
    <label class="cs-chk cs-all"><input type="checkbox" id="cs-all"> <span>모두 동의</span></label>
    <div class="cs-msg" id="cs-msg" aria-live="polite"></div>
    <div class="cs-btns"><button type="button" id="cs-no">동의하지 않음</button><button type="button" id="cs-ok" class="pri" disabled>동의하고 시작</button></div>
  </div>`;
  document.body.appendChild(ov);
  const $ = id => document.getElementById(id);
  const sync = () => { $('cs-ok').disabled = !($('cs-terms').checked && $('cs-priv').checked); $('cs-all').checked = !$('cs-ok').disabled; };
  $('cs-terms').addEventListener('change', sync);
  $('cs-priv').addEventListener('change', sync);
  $('cs-all').addEventListener('change', () => { $('cs-terms').checked = $('cs-priv').checked = $('cs-all').checked; sync(); });
  $('cs-ok').addEventListener('click', consentAccept);
  $('cs-no').addEventListener('click', () => {
    $('cs-msg').textContent = '동의하지 않으면 앱을 쓸 수 없습니다. 위 두 항목에 동의하면 시작합니다.';
  });
}
function consentAccept() {
  try { localStorage.setItem('consentV', CONSENT_VER); localStorage.setItem('consentAt', String(Date.now())); } catch (e) { /* 이번엔 그대로 들어간다 */ }
  const ov = document.getElementById('consent-ov'); if (ov) ov.remove();
  // 동의를 기다리던 GPS 자동 연결
  try { if (typeof _gpsAutoTried !== 'undefined') { _gpsAutoTried = false; navAutoGps(); } } catch (e) { /* GPS 단추로 켤 수 있다 */ }
  return true;
}
// 동의 철회 — 기록을 지우고 다시 묻는다(이 기기에 저장한 비행 자료는 그대로. 지우려면 설정 → 저장 공간)
async function consentWithdraw() {
  if (!(await uiConfirm('동의를 철회할까요?\n앱이 다시 시작되며, 다시 동의할 때까지 쓸 수 없습니다.\n이 기기에 저장된 비행 기록 · 계획은 지우지 않습니다.', { okText: '철회', danger: true }))) return;
  try { localStorage.removeItem('consentV'); localStorage.removeItem('consentAt'); } catch (e) { _swallow(e); }
  try { if (typeof stopGPS === 'function' && typeof gpsMode !== 'undefined' && gpsMode) stopGPS(); } catch (e) { _swallow(e); }
  consentShow();
}
// 설정 → 앱: 약관 · 처리방침 · 동의 기록
function legalOpen() {
  const at = consentAt();
  uiSheetOpen('legal', '약관 · 개인정보 · 면책', `<div class="cs-legal">
    <a class="ui-btn" href="terms.html" target="_blank" rel="noopener">이용약관 · 면책</a>
    <a class="ui-btn" href="privacy.html" target="_blank" rel="noopener">개인정보 · 위치정보 처리방침</a>
    <p>동의한 판: ${CONSENT_VER}${at ? ` · ${new Date(at).toLocaleString('ko-KR')}` : ''}</p>
    <p>이 앱은 보조 항법 도구입니다 — 인가된 항법장비와 공식 항공정보를 대신하지 않습니다.</p>
    <button class="ui-btn danger" data-act="consentWithdraw">동의 철회</button></div>`);
}

window.addEventListener('load', () => {
  try {
    _SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('legalOpen'), '약관 · 개인정보 · 면책', '이용약관 · 처리방침 보기 · 동의 철회') });
    appRegister({ legalOpen, consentWithdraw, consentShow });
  } catch (e) { /* 설정 줄이 없어도 동의 창은 돈다 */ }
  if (!consentOk() && !navigator.webdriver) consentShow();
});

(function consentCss() {
  const st = document.createElement('style');
  st.textContent = `
#consent-ov { position:fixed; inset:0; z-index:9990; background:rgba(3,6,10,.94); display:flex; align-items:center; justify-content:center;
  padding:max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); }
#consent-ov .cs-box { width:100%; max-width:520px; max-height:100%; overflow:auto; background:#0c131c; border:1px solid #1f2c3a; border-radius:18px;
  padding:18px 18px 14px; color:#dbe6f0; font:14px/1.55 -apple-system,Segoe UI,Roboto,'Noto Sans KR',sans-serif; box-shadow:0 20px 60px rgba(0,0,0,.6); }
#consent-ov h2 { margin:0 0 10px; font-size:19px; color:#fff; }
#consent-ov .cs-body { display:flex; flex-direction:column; gap:8px; margin-bottom:12px; }
#consent-ov .cs-item { background:rgba(255,255,255,.04); border-radius:12px; padding:10px 12px; font-size:12.5px; color:#b9c7d4; word-break:keep-all; }
#consent-ov .cs-item b { display:block; color:#e9f2fa; font-size:13.5px; margin-bottom:2px; }
#consent-ov .cs-warn { border-left:3px solid #ffb347; }
#consent-ov .cs-chk { display:flex; gap:10px; align-items:flex-start; padding:8px 2px; font-size:13.5px; cursor:pointer; word-break:keep-all; }
#consent-ov .cs-chk input { width:20px; height:20px; flex:none; margin:1px 0 0; accent-color:#3fd6f2; }
#consent-ov .cs-chk a { color:#8ac6ff; }
#consent-ov .cs-all { border-top:1px solid #1f2c3a; margin-top:4px; padding-top:10px; font-weight:700; }
#consent-ov .cs-msg { min-height:18px; color:#ffb347; font-size:12.5px; }
#consent-ov .cs-btns { display:flex; gap:8px; justify-content:flex-end; margin-top:6px; }
#consent-ov .cs-btns button { min-height:44px; padding:0 16px; border-radius:12px; border:1px solid #2a3a4b; background:transparent; color:#b9c7d4; font-size:14px; font-weight:600; }
#consent-ov .cs-btns .pri { background:#1aa6d8; border-color:#1aa6d8; color:#fff; }
#consent-ov .cs-btns .pri:disabled { opacity:.4; }
.cs-legal { display:flex; flex-direction:column; gap:10px; padding-bottom:8px; } .cs-legal p { margin:0; color:#9fb0bf; font-size:12.5px; }`;
  document.head.appendChild(st);
})();
