// ─────────────────────────────────────────────────────────────
// 00-ui.js — 인앱 알림/확인/입력 다이얼로그
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
//
// 브라우저 기본 alert/confirm/prompt 는 모달이 뜬 동안 스크립트를 멈춘다.
// 시뮬레이터는 requestAnimationFrame 으로 계속 돌아가야 하는데, 모달이 뜨면
// 그 루프가 통째로 정지하고 iOS 사파리에서는 복귀 후 화면이 튀거나 전체화면이
// 풀린다. 그래서 여기 있는 uiAlert / uiConfirm / uiPrompt 로 모두 대체했다.
//
// 셋 다 Promise 를 돌려준다(브라우저 원본과 달리 동기 반환이 아니다).
//   await uiAlert('메시지')            → undefined
//   await uiConfirm('물음')            → true / false
//   await uiPrompt('라벨', '기본값')   → 문자열 또는 null(취소)
//   await uiPrompt('라벨', 0, {numeric:true})  → 모바일에서 숫자 키패드
//   await uiConfirm('물음', {linkHref:'https://…'})  → 확인 버튼이 새 탭 링크
// 호출부는 async 함수로 바꾸고 await 를 붙여야 한다.
//
// uiToast 는 대기 없이 잠깐 떴다 사라지는 알림이다. 결과를 알리기만 하고
// 사용자의 응답이 필요 없는 자리에 쓴다.
// ─────────────────────────────────────────────────────────────

// HTML 에 글자를 넣을 때 꺾쇠 · 따옴표를 바꿔 넣는다(앱 전체가 함께 쓴다 — 모듈마다 따로 두던 것을 하나로)
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// 글 복사 — 보안 연결이면 클립보드, 아니면(구형 · http) 숨은 글상자로. 되었으면 true
//   진단 · 기기 점검 · 좌표 · 브리핑 · 위치 보고 · 링크 · QR 이 함께 쓴다(실패하면 부른 쪽이 글을 보여 준다)
function copyText(txt) {
  try {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(txt).then(() => true, () => false);
  } catch (e) { _swallow(e); }
  try {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Promise.resolve(ok);
  } catch (e) { return Promise.resolve(false); }
}
// 화면 글 속 호출 data-onclick="함수('…')" 의 '글' 인자로 바깥 글을 넣을 때 — 따옴표 · \ 를 막아(00-app 의 읽개가 푼다)
// 인자 밖으로 새지 않게 하고, 속성 값으로도 감싼다. 바깥 글은 되도록 act()(data-arg JSON)로 넘기고, 이것은 그럴 수 없는 곳에.
function escArg(s) {
  return escHtml(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

// 켜는 동안 가려 둔 화면(index.html body.booting)은 14-navaid.js 가 창을 고른
// 뒤 연다. 중간 스크립트가 죽어 그 자리까지 못 가더라도 화면이 영영 가려진
// 채 남지 않도록, 문서가 다 읽히면 어쨌든 연다.
document.addEventListener('DOMContentLoaded', () => document.body.classList.remove('booting'));

(function () {
  const CSS = `
  .ui-dlg-back{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);
    display:flex;align-items:center;justify-content:center;padding:16px;
    -webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}
  .ui-dlg{background:#1b1f26;color:#e8eaed;border:1px solid #3a424e;border-radius:10px;
    box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:min(440px,94vw);width:100%;
    font-size:14px;line-height:1.5;overflow:hidden}
  .ui-dlg-msg{padding:18px 18px 14px;white-space:pre-wrap;word-break:break-word;
    max-height:52vh;overflow:auto}
  .ui-dlg-in{display:block;width:calc(100% - 36px);margin:0 18px 14px;padding:9px 10px;
    background:#11151b;color:#e8eaed;border:1px solid #4a5464;border-radius:6px;
    font-size:16px;font-family:inherit}
  .ui-dlg-in:focus{outline:none;border-color:#5a9cff}
  .ui-dlg-btns{display:flex;gap:8px;justify-content:flex-end;padding:0 14px 14px}
  .ui-dlg-btns button{min-width:76px;padding:9px 14px;border-radius:6px;cursor:pointer;
    font-size:14px;font-family:inherit;border:1px solid #4a5464;background:#2a313b;color:#e8eaed}
  .ui-dlg-btns .ui-dlg-ok{background:#2f6fd0;border-color:#2f6fd0;color:#fff}
  .ui-dlg-btns a.ui-dlg-ok{min-width:76px;padding:9px 14px;border-radius:6px;cursor:pointer;
    font-size:14px;font-family:inherit;border:1px solid #2f6fd0;text-align:center}
  .ui-dlg-btns button:active,.ui-dlg-btns a:active{filter:brightness(1.25)}
  .ui-dlg-list{max-height:46vh;overflow-y:auto;margin:0 0 8px;border-top:1px solid #333;border-bottom:1px solid #333}
  .ui-dlg-row{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px 18px;font-size:12px;cursor:pointer;border-bottom:1px solid #222}
  .ui-dlg-row input{width:18px;height:18px;flex-shrink:0}
  .ui-dlg-row .nm{flex:1;min-width:0}
  .ui-dlg-row .sz{color:#999;font-size:11px;white-space:nowrap}
  .ui-dlg-sum{font-size:12px;color:#ccc;padding:0 18px 10px}
  .ui-dlg-btns .ui-dlg-extra{margin-right:auto}
  .ui-toast-wrap{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 60px);transform:translateX(-50%);
    z-index:100001;display:flex;flex-direction:column;gap:8px;align-items:center;
    pointer-events:none;max-width:92vw}
  .ui-toast{background:rgba(24,28,34,.95);color:#e8eaed;border:1px solid #3a424e;
    border-radius:8px;padding:10px 16px;font-size:13.5px;white-space:pre-wrap;
    box-shadow:0 6px 20px rgba(0,0,0,.5);opacity:0;transition:opacity .18s ease}
  .ui-toast.on{opacity:1}
  .ui-toast{pointer-events:auto;cursor:pointer;touch-action:manipulation}
  .ui-toast.warn{border-color:#b4632a}
  .ui-toast.has-act{display:flex;align-items:center;gap:12px;pointer-events:auto}
  .ui-toast-act{flex:0 0 auto;background:#00303c;color:#00e5ff;border:1px solid #00e5ff;border-radius:6px;
    padding:6px 12px;font-size:13px;font-weight:bold;font-family:inherit;cursor:pointer}
  .ui-toast.err{border-color:#c04a4a}
  `;
  const st = document.createElement('style');
  st.textContent = CSS;
  (document.head || document.documentElement).appendChild(st);
})();

// 다이얼로그가 열려 있는 동안 그 아래 화면으로 클릭이 새지 않게 하나만 띄운다.
// 이미 열려 있는데 또 열리면 뒤에 줄을 세운다(먼저 뜬 것이 닫혀야 다음이 뜬다).
let _uiDlgQueue = Promise.resolve();

function _uiDialog(opts) {
  const run = () => new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'ui-dlg-back';
    if (opts.id) back.id = opts.id;
    const dlg = document.createElement('div');
    dlg.className = 'ui-dlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');

    const msg = document.createElement('div');
    msg.className = 'ui-dlg-msg';
    msg.textContent = String(opts.msg == null ? '' : opts.msg);
    dlg.appendChild(msg);

    let input = null;
    if (opts.kind === 'prompt') {
      input = document.createElement('input');
      input.className = 'ui-dlg-in';
      input.type = 'text';
      // 숫자 입력칸은 모바일에서 숫자 키패드가 바로 뜨게 한다(type=number 는
      // 선행 0·부호 편집이 브라우저마다 달라 text + inputmode 로 둔다).
      if (opts.numeric) { input.inputMode = 'decimal'; input.autocomplete = 'off'; }
      if (opts.password) { input.type = 'password'; input.autocomplete = 'off'; }
      input.value = opts.def == null ? '' : String(opts.def);
      dlg.appendChild(input);
    }
    // 체크 목록(uiChecklist) — 줄마다 체크 칸 · 이름 · 덧말, 아래에 고른 것 요약
    let checks = null;
    if (opts.kind === 'check') {
      const list = document.createElement('div');
      list.className = 'ui-dlg-list';
      const sum = document.createElement('div');
      sum.className = 'ui-dlg-sum';
      if (opts.sumId) sum.id = opts.sumId;
      const upd = () => { if (opts.summary) sum.textContent = String(opts.summary(checks.map(c => c.checked)) || ''); };
      checks = (opts.items || []).map(it => {
        const row = document.createElement('label');
        row.className = 'ui-dlg-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!it.checked;
        if (it.key != null) cb.dataset.key = it.key;
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = String(it.label == null ? '' : it.label);
        row.append(cb, nm);
        if (it.note) { const sz = document.createElement('span'); sz.className = 'sz'; sz.textContent = String(it.note); row.appendChild(sz); }
        cb.addEventListener('change', upd);
        list.appendChild(row);
        return cb;
      });
      dlg.appendChild(list);
      if (opts.summary) { dlg.appendChild(sum); upd(); }
      checks.upd = upd;
    }

    const btns = document.createElement('div');
    btns.className = 'ui-dlg-btns';
    let done = false;
    const close = (val) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      try { back.remove(); } catch (e) { _swallow(e); }
      resolve(val);
    };

    // 닫기(취소 · 배경 · Esc) 값 — 확인은 false, 알림은 undefined, 그 밖(입력 · 체크 목록)은 null
    const nope = () => opts.kind === 'confirm' ? false : opts.kind === 'alert' ? undefined : null;
    if (checks && opts.allText) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'ui-dlg-extra';
      all.textContent = opts.allText;
      all.onclick = () => { const v = !checks.every(c => c.checked); checks.forEach(c => { c.checked = v; }); checks.upd(); };
      btns.appendChild(all);
    }
    if (opts.kind !== 'alert') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = opts.cancelText || '취소';
      cancel.onclick = () => close(nope());
      btns.appendChild(cancel);
    }
    // linkHref 가 있으면 확인 버튼을 <a target="_blank"> 로 만든다.
    // await 뒤에 window.open() 을 부르면 사용자 제스처와 끊겨 팝업 차단에 걸리는데,
    // 사용자가 직접 누르는 링크는 차단되지 않는다.
    const ok = document.createElement(opts.linkHref ? 'a' : 'button');
    if (opts.linkHref) {
      ok.href = opts.linkHref;
      ok.target = '_blank';
      ok.rel = 'noopener noreferrer';
      ok.style.textDecoration = 'none';
      ok.style.display = 'inline-block';
    } else {
      ok.type = 'button';
    }
    ok.className = 'ui-dlg-ok';
    ok.textContent = opts.okText || '확인';
    ok.onclick = () => close(opts.kind === 'confirm' ? true
      : opts.kind === 'prompt' ? input.value
      : checks ? checks.map(c => c.checked) : undefined);
    btns.appendChild(ok);
    dlg.appendChild(btns);

    // 배경 클릭 = 취소(알림은 확인과 같다)
    back.onclick = (ev) => {
      if (ev.target !== back) return;
      close(nope());
    };
    function onKey(ev) {
      if (ev.key === 'Escape') {
        ev.preventDefault(); ev.stopPropagation();
        close(nope());
      } else if (ev.key === 'Enter' && (opts.kind !== 'prompt' || ev.target === input)) {
        ev.preventDefault(); ev.stopPropagation();
        ok.onclick();
      }
    }
    document.addEventListener('keydown', onKey, true);

    back.appendChild(dlg);
    document.body.appendChild(back);
    // 입력창은 바로 포커스하되, 모바일에서 키보드가 화면을 덮는 걸 피해 선택만 한다.
    if (input) { try { input.focus(); input.select(); } catch (e) { _swallow(e); } }
    else { try { ok.focus(); } catch (e) { _swallow(e); } }
  });
  const p = _uiDlgQueue.then(run, run);
  _uiDlgQueue = p.then(() => {}, () => {});
  return p;
}

function uiAlert(msg) { return _uiDialog({ kind: 'alert', msg }); }

// ── 화면 상태 세 가지 — 비었음 · 불러오는 중 · 못 받음(어느 화면이든 같은 모양) ──────────
//   비었음: 그림 · 한 줄 제목 · 할 일 안내   불러오는 중: 뼈대 줄(반짝임 — 움직임 줄이기면 멈춤) + 글
//   못 받음: ⚠ 까닭 + '다시 시도' 단추(retryAttrs — act('함수', …))
function uiEmptyHtml(ic, title, desc, cls) {
  return `<div class="ui-empty${cls ? ' ' + cls : ''}">${ic ? `<div class="ui-empty-ic">${ic}</div>` : ''}<div class="ui-empty-t">${title}</div>${desc ? `<div class="ui-empty-d">${desc}</div>` : ''}</div>`;
}
function uiLoadingHtml(text, rows) {
  const n = Math.max(1, Math.min(6, rows || 3));
  return `<div class="ui-loading" role="status" aria-live="polite">${'<div class="ui-skel"></div>'.repeat(n)}<div class="ui-loading-t">${text || '불러오는 중…'}</div></div>`;
}
function uiErrorHtml(msg, retryAttrs) {
  return `<div class="ui-error" role="alert"><div class="ui-error-t">⚠ ${msg}</div>${retryAttrs ? `<div class="ui-btn sm ui-error-retry" ${retryAttrs}>↻ 다시 시도</div>` : ''}</div>`;
}
function uiConfirm(msg, opts) {
  return _uiDialog(Object.assign({ kind: 'confirm', msg }, opts || {}));
}
function uiPrompt(msg, def, opts) {
  return _uiDialog(Object.assign({ kind: 'prompt', msg, def }, opts || {}));
}
// 여럿 고르기 — items: [{ label, note, checked, key }] → 줄마다 체크했는지 [true/false …](취소면 null)
// opts: okText · cancelText · allText(모두 고르기 / 풀기 단추) · summary(checked[] → 요약 글) · id(창) · sumId(요약 줄)
function uiChecklist(msg, items, opts) {
  return _uiDialog(Object.assign({ kind: 'check', msg, items }, opts || {}));
}

// 바깥 사이트를 여는 유일한 통로.
//
// window.open('...','_blank') 은 기기마다 결과가 갈린다. 홈 화면에 설치한
// PWA(standalone)에서는 새 탭이 아니라 앱 창 자체를 그 주소로 덮어써서
// 시뮬레이터가 통째로 사라지고 돌아올 길이 없어진다(차트에서 겪은 그 증상이다).
// 사용자가 누른 <a target="_blank"> 는 어느 기기에서도 바깥 브라우저로 나간다.
// 그래서 앵커를 만들어 즉시 클릭한다 — 사용자 제스처 안에서 불러야 한다.
function uiOpenExternal(url) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { try { a.remove(); } catch (e) { _swallow(e); } }, 0);
}

// 손가락으로 쓰는 기기인가. 데스크톱 크롬의 기기 시뮬레이션까지 맞힐 필요는 없고,
// "모바일 안내를 보여 줄 만한가"만 가리면 된다.
function uiIsMobile() {
  return /Android|Mobile/.test(navigator.userAgent || '') || uiIsIOS();
}
// 아이폰 · 아이패드 — iPadOS 13+ 는 Mac 으로 자신을 밝혀 터치 점 수로 가린다(앱 곳곳에서 같은 잣대)
function uiIsIOS() {
  return /iP(ad|hone|od)/.test(navigator.userAgent || '') ||
         (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// 알림은 화면 위쪽에 띄운다 — 아래쪽에 두면 PLAN·CDU 의 버튼 줄과 지도 설명창을 가렸다.
// 다만 가장 자주 읽는 숫자는 가리지 않는다 — 지도의 자료 띠(#map-databar)와 PFD 맨 윗줄
// (GS·HDG·ALT·VS)이 떠 있으면 그 아래로 내린다. 지도 경보 띠(#alert-stack)도 마찬가지다.
let _uiToastWrap = null;
function _uiToastBelow() {
  let y = 0;
  const below = (el, extra) => {
    if (!el || !el.isConnected || el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < innerHeight) y = Math.max(y, Math.round(r.top + (extra != null ? extra : r.height) + 6));
  };
  try { below(document.getElementById('alert-stack')); } catch (e) { _swallow(e); }
  try {
    const db = document.getElementById('map-databar');
    if (db && !db.closest('.page-hidden')) below(db);
  } catch (e) { _swallow(e); }
  try {
    const pw = document.getElementById('pfd-wrap');
    // PFD 맨 윗줄은 캔버스 위쪽에 그린다(03-pfd.js) — 그 높이만큼 내려 준다
    if (pw && !pw.classList.contains('page-hidden') && typeof fmaStripH === 'function')
      below(pw, FMA_MARGIN + fmaStripH());
  } catch (e) { _swallow(e); }
  return y;
}
function _uiToastPlace() {
  if (!_uiToastWrap) return;
  const y = _uiToastBelow();
  _uiToastWrap.style.top = y ? `max(calc(env(safe-area-inset-top,0px) + 60px), ${y}px)` : 'calc(env(safe-area-inset-top,0px) + 60px)';
}
// opts.action = { label, fn } — 알림 안에 단추 하나(예: 되돌리기). 그때는 조금 더 오래 띄운다.
function uiToast(msg, kind, ms, opts) {
  if (typeof appEmit === 'function') appEmit('toast:shown', msg, kind);   // 26-dark: 경고 · 주의면 화면을 켠다(01-events 가 뒤에 읽힌다)
  try {
    if (!_uiToastWrap || !_uiToastWrap.isConnected) {
      _uiToastWrap = document.createElement('div');
      _uiToastWrap.className = 'ui-toast-wrap';
      document.body.appendChild(_uiToastWrap);
    }
    _uiToastPlace();
    const t = document.createElement('div');
    t.className = 'ui-toast' + (kind ? ' ' + kind : '');
    const act = opts && opts.action;
    let done = false;
    const close = () => {
      if (done) return; done = true;
      t.classList.remove('on');
      setTimeout(() => { try { t.remove(); } catch (e) { _swallow(e); } }, 250);
    };
    if (act) {
      t.classList.add('has-act');
      const sp = document.createElement('span');
      sp.textContent = String(msg == null ? '' : msg);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ui-toast-act'; b.textContent = act.label || '되돌리기';
      b.onclick = (ev) => { ev.stopPropagation(); close(); try { act.fn(); } catch (e) { _swallow(e); } };
      t.appendChild(sp); t.appendChild(b);
    } else {
      t.textContent = String(msg == null ? '' : msg);
    }
    // 누르면 곧바로 닫힌다 — 읽었으면 손가락 한 번으로 치운다(감싸개는 누름을 그대로 흘린다)
    t.addEventListener('click', close);
    _uiToastWrap.appendChild(t);
    requestAnimationFrame(() => t.classList.add('on'));
    setTimeout(close, ms || (act ? 6000 : 2600));
    return t;
  } catch (e) { _swallow(e); }
}
// 지운 뒤 '되돌리기' — 확인 창을 한 번 더 띄우는 대신, 지우고 6초 동안 되살릴 수 있게 한다
function uiUndoToast(msg, undoFn) {
  return uiToast(msg, '', 6000, { action: { label: '↶ 되돌리기', fn: () => { undoFn(); uiToast('되돌렸습니다'); } } });
}
