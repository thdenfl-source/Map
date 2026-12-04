// 지도 FIX 패널(항로 픽스만) · 비행계획 지점 → 포인트 저장
// (CDU 홈 키 모양은 design.mjs 의 'CDU 홈' 에서 본다)
export const name = 'FIX 패널 · 지점 포인트 저장';

export async function run(page, t) {
  // ── FIX 패널 — 접근절차(태안) 픽스는 없고 항로 픽스만 ───────────────
  const fx = await page.evaluate(() => {
    setSolo('map');
    const p = document.getElementById('awy-panel');
    if (!p.classList.contains('open')) toggleAwyLayer();
    // INFO 창의 '픽스' 칸 — 머리글 다음, 항로(AWY) 머리글 앞까지
    const hs = [...p.querySelectorAll('.aspc-grp')], fx = hs.find(h => /^픽스/.test(h.textContent.trim()));
    let txt = fx ? fx.textContent : '', boxes = 0;
    for (let el = fx && fx.nextElementSibling; el && !el.classList.contains('aspc-grp'); el = el.nextElementSibling) {
      txt += ' ' + el.innerText; boxes += el.querySelectorAll('input[type=checkbox]').length;
    }
    toggleAwyLayer();
    return { txt, boxes, db: typeof APP_FIX_DB, fn: typeof toggleAppFixGrp, saved: localStorage.getItem('appFixOn') };
  });
  t.ok(/ENR 항로 픽스/.test(fx.txt) && !/접근절차|태안|RNP/.test(fx.txt) && fx.boxes === 1, `INFO 창의 픽스 칸은 항로 픽스 하나만 (${fx.txt.replace(/\s+/g, ' ').trim()})`);
  t.ok(fx.db === 'undefined' && fx.fn === 'undefined' && fx.saved === null, '접근절차 픽스 자료 · 켜기 상태도 걷어 냈다');

  // ── 비행계획 지점 화면 → 포인트 저장 ────────────────────────────────
  const sv = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    localStorage.setItem('tpFolders', '[]');
    clearFP();
    pushWP({ ident: 'ALPHA', lat: 37.1234567, lon: 126.7654321 }); pushWP({ ident: 'BRAVO', lat: 37.3, lon: 126.9 });
    setSolo('plan'); fpWptOpen(1); await wait(50);
    const area = document.getElementById('fp-content-area');
    const btn = area.querySelector('[data-act="fpWptSavePt"]');
    const label = btn && btn.innerText.replace(/\s+/g, ' ');
    btn.click(); await wait(50);
    const pick = [...area.querySelectorAll('.fp-save-fd')].map(e => e.innerText.replace(/\s+/g, ' '));
    const toasts = [];
    const keepT = uiToast; uiToast = (m, k) => { toasts.push(m); return keepT(m, k); };
    const keepP = uiPrompt; uiPrompt = async () => '구조 지점';
    area.querySelector('[data-act="fpWptSaveNew"]').click(); await wait(80);
    uiPrompt = keepP;
    const f1 = JSON.parse(localStorage.getItem('tpFolders'));
    const closed = !area.querySelector('.fp-save-fd');
    // 같은 지점을 같은 폴더에 한 번 더 — 겹쳐 넣지 않는다
    area.querySelector('[data-act="fpWptSavePt"]').click(); await wait(50);
    const pick2 = [...area.querySelectorAll('.fp-save-fd')].map(e => e.innerText.replace(/\s+/g, ' '));
    area.querySelector('[data-act="fpWptSaveTo"]').click(); await wait(50);
    const f2 = JSON.parse(localStorage.getItem('tpFolders'));
    uiToast = keepT;
    // 지도에 바로 보인다
    const onMap = !!_tpPointLayer && _tpPointLayer.getLayers().length === 1;
    // 지도의 비행계획 지점 설명창에도 '포인트 저장'
    const pop = _mapSymPopup({ title: 'X', color: '#000', name: 'BRAVO', lat: 37.3, lon: 126.9, noAdd: true,
      extra: [{ label: '📍 포인트 저장', onclick: '_mapSaveWptPt(1)', fg: '#000', bg: '#fff' }] });
    let mk = null; try { updateWpMarkers(); mk = wpMarkers[1]; } catch (e) { /* */ }
    const popHtml = mk ? (typeof mk.getPopup().getContent() === 'function' ? mk.getPopup().getContent()() : mk.getPopup().getContent()) : '';
    fpSavePick = false;
    _mapSaveWptPt(0); await wait(50);
    const fromMap = { idx: fpWptIdx, pick: fpSavePick, picker: !!document.querySelector('#fp-content-area .fp-save-fd') };
    localStorage.setItem('tpFolders', '[]'); try { _tpRenderMapPoints(); } catch (e) { /* */ }
    return { label, pick, pick2, f1, f2, closed, toasts, onMap, popHtml: String(popHtml), fromMap, popOk: /_mapSaveWptPt\(1\)/.test(pop) };
  });
  t.ok(/포인트 저장/.test(sv.label || ''), `지점 화면에 '📍 포인트 저장' (${sv.label})`);
  t.ok(sv.pick.length === 1 && /새 폴더/.test(sv.pick[0]), `폴더가 없으면 '＋ 새 폴더' 만 (${sv.pick.join(' / ')})`);
  const p1 = sv.f1 && sv.f1[0] && sv.f1[0].pts[0];
  t.ok(sv.f1.length === 1 && sv.f1[0].name === '구조 지점' && p1 && p1.name === 'BRAVO' && p1.lat === 37.3 && p1.lon === 126.9 && p1.show === true,
    `새 폴더를 만들고 지점 이름 · 좌표로 저장 (${JSON.stringify(sv.f1)})`);
  t.ok(sv.closed && sv.toasts.some(m => /BRAVO.*구조 지점.*저장/.test(m)), '저장하면 고르기를 닫고 알려 준다');
  t.ok(sv.pick2.some(x => /구조 지점/.test(x) && /1개/.test(x)), `다음에는 있는 폴더가 보인다 (${sv.pick2.join(' / ')})`);
  t.ok(sv.f2[0].pts.length === 1 && sv.toasts.some(m => /이미/.test(m)), '같은 지점을 같은 폴더에 다시 넣지 않는다');
  t.ok(sv.onMap, '저장한 포인트는 지도에 바로 보인다');
  t.ok(sv.popOk && /_mapSaveWptPt\(1\)/.test(sv.popHtml), '지도의 비행계획 지점 설명창에도 포인트 저장');
  t.ok(sv.fromMap.idx === 0 && sv.fromMap.pick && sv.fromMap.picker, '지도에서 누르면 CDU 지점 화면이 열리고 폴더 고르기가 펼쳐진다');
}
