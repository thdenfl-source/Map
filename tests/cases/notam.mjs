// NOTAM — 단추 하나로 국내 유효 고시보를 지도에 그린다
//
// 수집기(scripts/notam_scrape.py)가 'notam-data' 가지에 올린 notam.json 을 받아
// 그린다. 바깥 서버를 실제로 부르면 검사가 남의 사정에 흔들리므로 fetch 를 가로챈다.
// 요점: 누르면 그리고 · 다시 누르면 걷고 · 끝난 것은 거르고 · 시작 전은 점선 ·
// 못 받으면 기기에 남은 자료로(그렇다고 알리고) · 그것도 없으면 알리고 파일 길을 연다 ·
// 오래된 자료는 경고 · 지도는 옮기지 않는다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const name = 'NOTAM (자동 표시)';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KML = readFileSync(path.join(HERE, '..', 'fixtures', 'notam', 'shapes.kml'), 'utf8');

const iso = (minFromNow) => new Date(Date.now() + minFromNow * 6e4).toISOString().replace(/\.\d+Z$/, 'Z');

// 가짜 notam.json — 수집기가 내놓는 꼴 그대로
function fake(genMinAgo = 30) {
  return {
    generated: iso(-genMinAgo), source: 'aim.koca.go.kr', total: 8, count: 8,
    notams: [
      { seq: '1', no: 'E0001/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(-60), to: iso(590), geom: 'text',
        raw: '(E0001/26 NOTAMN\nQ)RKRR/QRTCA/IV/BO/W/000/070/3700N12700E005\nA)RKRR B)2612010000 C)2612050000\nE)TEMPO RESTRICTED AREA\nF)SFC G)7000FT AMSL)',
        polys: [[[37.0, 127.0], [37.05, 127.05], [37.0, 127.1]]] },
      { seq: '2', no: 'D0002/26', loc: 'RKRR', qcode: 'QRPCA', from: iso(-60), to: null, geom: 'text',
        raw: '(D0002/26 NOTAMN\nE)PROHIBITED)', circles: [{ c: [37.5, 127.0], r: 2 }, { c: [37.5, 127.0], r: 0.5, exc: true }] },
      { seq: '3', no: 'E0003/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(300), to: iso(900), geom: 'text',
        raw: '(E0003/26 NOTAMN\nE)LATER)', circles: [{ c: [36.0, 128.0], r: 3 }] },
      { seq: '4', no: 'E0004/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(-600), to: iso(-10), geom: 'text',
        raw: '(E0004/26 NOTAMN\nE)OVER)', circles: [{ c: [35.0, 129.0], r: 3 }] },
      { seq: '5', no: 'D0005/26', loc: 'RKRR', qcode: 'QRRCA', from: iso(-60), to: iso(300), geom: 'area',
        raw: '(D0005/26 NOTAMN\nE)RESTRICTED AREA RK R108A ACT)', areas: ['R108A'], center: [36.6, 126.2], radiusNm: 13 },
      { seq: '6', no: 'A0006/26', loc: 'RKSS', qcode: 'QMXLC', from: iso(-60), to: iso(300), geom: 'q',
        raw: '(A0006/26 NOTAMN\nE)TWY CLSD)', center: [37.55, 126.8], radiusNm: 5 },
      { seq: '7', no: 'C0007/26', loc: 'RKRR', qcode: 'QKKKK', from: iso(-60), to: iso(3000), geom: '',
        raw: '(C0007/26 NOTAMR\nE)CHECKLIST)', center: [35.5, 127.0], radiusNm: 999 },
      { seq: '8', no: 'C0008/26', loc: 'RKRR', qcode: 'QCTAS', from: iso(-60), to: iso(300), geom: 'q',
        raw: '(C0008/26 NOTAMN\nE)TAR U/S)', center: [36.7, 126.5], radiusNm: 300 },
    ],
  };
}

// mode: 'ok' | 'offline' | '404' | 'hang'
const MOCK = (mode, body) => `(() => {
  const mode = ${JSON.stringify(mode)}, body = ${JSON.stringify(body || '')};
  window.__ntmHits = 0;
  window.__ntmRelease = null;
  window.fetch = (u) => {
    u = String(u);
    if (!(u.includes('raw.githubusercontent.com') && u.includes('notam-data'))) return Promise.reject(new Error('blocked'));
    window.__ntmHits++;
    if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (mode === '404') return Promise.resolve({ ok: false, status: 404, text: async () => '404: Not Found' });
    if (mode === 'hang') return new Promise(res => { window.__ntmRelease = () => res({ ok: true, status: 200, text: async () => body }); });
    return Promise.resolve({ ok: true, status: 200, text: async () => body });
  };
})()`;

const state = (page) => page.evaluate(() => {
  const btn = document.getElementById('notam-btn');
  const pan = document.getElementById('notam-panel');
  let onMap = 0;
  leafMap.eachLayer(l => { if (l._notam) onMap++; });
  const nos = [...new Set(_notamLayers.map(l => l._notam))].sort();
  const dashed = _notamLayers.filter(l => l.options && l.options.dashArray === '6 5').map(l => l._notam);
  return {
    active: btn.classList.contains('active'), loading: btn.classList.contains('loading'),
    panelOpen: pan.classList.contains('open'), panel: pan.innerText.replace(/\s+/g, ' ').trim(),
    layers: _notamLayers.length, onMap, nos, dashed: [...new Set(dashed)],
    st: _notamState && { shown: _notamState.shown, upcoming: _notamState.upcoming, expired: _notamState.expired,
                         undrawn: _notamState.undrawn, fromCache: _notamState.fromCache },
  };
});

export async function run(page, t) {
  await page.evaluate(() => { setSolo('map'); try { localStorage.removeItem('notamRelayCache'); } catch (e) {} });
  await page.waitForTimeout(250);
  await page.evaluate(() => leafMap.setView([37.3, 127.2], 8, { animate: false }));
  await page.waitForTimeout(400);     // 화소 맞춤으로 중심이 살짝 움직인 뒤에 잰다
  const center0 = await page.evaluate(() => { const c = leafMap.getCenter(); return [c.lat, c.lng, leafMap.getZoom()]; });

  // ── ① 누르면 받아서 곧바로 그린다 ─────────────────────────────
  await page.evaluate(m => eval(m), MOCK('ok', JSON.stringify(fake(30))));
  await page.evaluate(() => toggleNotamLayer());
  await page.waitForTimeout(400);
  let s = await state(page);
  t.ok(s.active, 'NOTAM 단추가 켜진다');
  t.eq(await page.evaluate(() => window.__ntmHits), 1, '수집 자료를 한 번 받는다');
  t.ok(s.layers > 0 && s.onMap === s.layers, `도형이 지도에 올라간다 (${s.layers}개)`);
  t.eq(JSON.stringify(s.nos), JSON.stringify(['A0006/26', 'D0002/26', 'D0005/26', 'E0001/26', 'E0003/26']),
       '그릴 수 있는 것만 그린다(끝난 것 · 체크리스트 · 너무 넓은 Q반경 제외)');
  t.ok(!s.nos.includes('E0004/26'), '유효기간이 지난 고시보는 거른다');
  t.eq(s.st && s.st.expired, 1, '거른 건수를 센다');
  t.eq(s.st && s.st.upcoming, 1, '시작 전 고시보를 센다');
  t.eq(JSON.stringify(s.dashed), JSON.stringify(['E0003/26']), '시작 전 고시보는 점선으로 그린다');
  t.eq(s.st && s.st.undrawn, 2, '도형이 없는 것(체크리스트 · 300NM)은 그리지 않고 센다');
  t.ok(s.panelOpen, 'NOTAM 창이 열린다');
  t.ok(/지도에 없는 고시보 1건/.test(s.panel), '도형 없는 고시보(체크리스트 빼고)는 창에 글로 늘어놓는다');
  t.ok(/수집 \S+ \S+Z \(30분 전\)/.test(s.panel), `받은 시각과 지난 시간을 적는다 (${s.panel.slice(0, 80)})`);
  t.ok(s.panel.includes('파일로 불러오기'), "'파일로 불러오기' 길이 남아 있다");
  t.ok(!/오래됐|오프라인/.test(s.panel), '새 자료면 경고하지 않는다');
  // 이름만 적힌 공역(R108A)은 앱의 공역 자료에서 경계를 찾는다
  const area = await page.evaluate(() => {
    const l = _notamLayers.find(x => x._notam === 'D0005/26');
    return l && l.getLatLngs ? l.getLatLngs()[0].length : 0;
  });
  t.ok(area >= 4, `공역 이름(RK R108A)을 공역 자료의 경계로 그린다 (${area}점)`);
  // 원 반경은 NM → m
  const rad = await page.evaluate(() => _notamLayers.filter(x => x._notam === 'D0002/26').map(x => Math.round(x.getRadius())));
  t.eq(JSON.stringify(rad), JSON.stringify([3704, 926]), '본문 원(2NM)과 제외 원(0.5NM)을 그린다');
  // 팝업 — 발효 상태
  const pop = await page.evaluate(() => {
    const a = _notamLayers.find(x => x._notam === 'E0001/26'), b = _notamLayers.find(x => x._notam === 'E0003/26');
    const c = _notamLayers.find(x => x._notam === 'D0002/26');
    const txt = l => { const d = document.createElement('div'); d.innerHTML = l.getPopup().getContent(); return d.innerText; };
    return [txt(a), txt(b), txt(c)];
  });
  t.ok(/발효 중 · 9시간 남음/.test(pop[0]), `팝업에 발효 상태와 남은 시간 (${pop[0].slice(0, 60)})`);
  t.ok(/예정 · 5시간 뒤 시작/.test(pop[1]), `시작 전이면 언제 시작하는지 (${pop[1].slice(0, 60)})`);
  t.ok(/PERM/.test(pop[2]), '종료 없음(PERM)을 밝힌다');
  t.ok(/종류: 임시비행제한구역/.test(pop[0]), '원문 해석(종류 · 고도 등)도 그대로 보인다');
  const c1 = await page.evaluate(() => { const c = leafMap.getCenter(); return [c.lat, c.lng, leafMap.getZoom()]; });
  t.ok(Math.abs(c1[0] - center0[0]) < 1e-5 && Math.abs(c1[1] - center0[1]) < 1e-5 && c1[2] === center0[2],
       '지도를 옮기거나 축척을 바꾸지 않는다(비행 중)');
  const cached = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('notamRelayCache')).notams.length; } catch (e) { return 0; } });
  t.eq(cached, 8, '받은 자료를 기기에 남긴다(오프라인 대비)');

  // ── ② 다시 누르면 걷는다 ──────────────────────────────────
  await page.evaluate(() => toggleNotamLayer());
  await page.waitForTimeout(150);
  s = await state(page);
  t.ok(!s.active, '다시 누르면 단추가 꺼진다');
  t.eq(s.layers + s.onMap, 0, '지도에서 도형을 모두 걷는다');
  t.ok(!s.panelOpen, '창도 닫는다');

  // ── ③ 오프라인 — 기기에 남은 자료로 그리고 그렇다고 알린다 ────────
  await page.evaluate(m => eval(m), MOCK('offline'));
  await page.evaluate(() => toggleNotamLayer());
  await page.waitForTimeout(400);
  s = await state(page);
  t.ok(s.active && s.layers > 0, '못 받아도 기기에 남은 자료로 그린다');
  t.ok(s.st && s.st.fromCache, '마지막 자료로 그렸다고 표시한다');
  t.ok(/오프라인/.test(s.panel) && /인터넷에 닿지 않습니다/.test(s.panel), `창에 오프라인 · 까닭을 적는다 (${s.panel.slice(0, 120)})`);
  await page.evaluate(() => toggleNotamLayer());

  // ── ④ 오래된 자료 — 경고 ─────────────────────────────────
  await page.evaluate(m => eval(m), MOCK('ok', JSON.stringify(fake(600))));
  await page.evaluate(() => toggleNotamLayer());
  await page.waitForTimeout(400);
  s = await state(page);
  t.ok(s.active && /오래됐습니다/.test(s.panel), '수집이 오래 멈춘 자료면 창에 경고한다');
  t.ok(/10시간 전/.test(s.panel), `얼마나 오래됐는지 적는다 (${(s.panel.match(/\([^)]*전\)/) || [''])[0]})`);
  const badCls = await page.evaluate(() => !!document.querySelector('#notam-panel .ntm-bad'));
  t.ok(badCls, '지난 시간을 붉게 표시한다');
  await page.evaluate(() => toggleNotamLayer());

  // ── ⑤ 못 받고 남은 자료도 없으면 — 알리고 파일 길을 연다 ──────────
  await page.evaluate(m => eval(m), MOCK('404'));
  await page.evaluate(() => { localStorage.removeItem('notamRelayCache'); toggleNotamLayer(); });
  await page.waitForTimeout(400);
  s = await state(page);
  t.ok(!s.active && !s.loading, '자료가 없으면 단추는 꺼진 채로 둔다');
  t.eq(s.layers, 0, '아무것도 그리지 않는다');
  t.ok(s.panelOpen && /받지 못했습니다/.test(s.panel) && /첫 수집 전/.test(s.panel), `실패와 까닭을 알린다 (${s.panel.slice(0, 100)})`);
  const fileBtn = await page.evaluate(() => {
    let clicked = 0;
    const inp = document.getElementById('notamFileInput');
    const orig = inp.click; inp.click = () => { clicked++; };
    const b = [...document.querySelectorAll('#notam-panel button')].find(x => x.textContent.includes('파일로 불러오기'));
    if (b) b.click();
    inp.click = orig;
    return clicked;
  });
  t.eq(fileBtn, 1, "창의 '파일로 불러오기' 가 파일 고르기를 연다");
  await page.evaluate(() => closeNotamPanel());

  // ── ⑥ 받는 사이에 끄면 늦게 온 답은 그리지 않는다 ──────────────
  await page.evaluate(m => eval(m), MOCK('hang', JSON.stringify(fake(30))));
  await page.evaluate(() => toggleNotamLayer());
  await page.waitForTimeout(100);
  s = await state(page);
  t.ok(s.loading, '받는 동안 단추가 깜박인다');
  await page.evaluate(() => toggleNotamLayer());
  await page.evaluate(() => window.__ntmRelease && window.__ntmRelease());
  await page.waitForTimeout(300);
  s = await state(page);
  t.ok(!s.active && !s.loading && s.layers === 0, '받는 사이에 끄면 늦게 온 자료는 그리지 않는다');

  // ── ⑦ 종전 길 — 사이트에서 내려받은 KML 파일 ────────────────────
  await page.setInputFiles('#notamFileInput', { name: 'xNotamValid.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(KML) });
  await page.waitForTimeout(500);
  s = await state(page);
  const src = await page.evaluate(() => _notamSrc);
  t.ok(s.active && s.layers > 0 && src === 'file', `KML 파일로 불러오기도 된다 (${s.layers}개)`);
  await page.evaluate(() => toggleNotamLayer());
  s = await state(page);
  t.ok(!s.active && s.onMap === 0, '파일로 그린 것도 단추로 걷는다');
}
