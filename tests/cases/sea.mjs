// 해상 기상(32-sea) — marine.json(파고 격자 · 해상 특보)을 받아 지도 · 창 · 브리핑에
//
// 바깥 서버는 부르지 않는다 — fetch 를 가로채 wx-data/marine.json 만 돌려준다.
export const name = '해상 기상 — 파고 · 특보';

const body = now => ({
  generated: new Date(now - 20 * 60000).toISOString().replace(/\.\d+Z$/, 'Z'),
  wave: { src: 'Open-Meteo Marine (CC BY 4.0)', t0: new Date(now - 60 * 60000).toISOString().slice(0, 16) + 'Z', step: 3, pts: [
    [35.0, 128.0, [1.2, 1.4, 1.6], [180, 190, 200], [5.1, 5.2, 5.3]],
    [35.5, 128.0, [3.4, 3.6, 3.8], [0, 10, 20], [7.0, 7.1, 7.2]],
    [34.5, 126.0, [0.6, null, 0.4], [270, null, 270], [4, null, 4]],
  ] },
  warn: { src: '기상청 날씨누리', issued: '2026-12-06 15:00', list: [
    { kind: '풍랑', lv: '주의보', area: '남해동부앞바다(부산앞바다)', issued: '2026-12-05 19:00', eff: '2026-12-05 21:00', clear: '7일 밤' },
    { kind: '풍랑', lv: '예비', area: '서해중부먼바다', issued: '2026-12-06 16:00', eff: '2026-12-07 오후(12~18시)', clear: '' },
    { kind: '풍랑', lv: '경보', area: '동해중부먼바다<img src=x data-x=1>', issued: '2026-12-06 00:00', eff: '2026-12-06 02:00', clear: '' },
    { kind: '호우', lv: '주의보', area: '부산', issued: '2026-12-06 00:00', eff: '2026-12-06 01:00', clear: '' },
  ] },
});

const MOCK = (mode, b) => `(() => {
  const mode = ${JSON.stringify(mode)}, b = ${JSON.stringify(b)};
  window.__seaHits = 0;
  window.fetch = (u) => {
    u = String(u);
    if (!(u.includes('wx-data/marine.json'))) return Promise.reject(new Error('blocked'));
    window.__seaHits++;
    if (mode === 'fail') return Promise.reject(new TypeError('offline'));
    return Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(b)) });
  };
})()`;

export async function run(page, t) {
  const now = await page.evaluate(() => Date.now());
  await page.evaluate(MOCK('ok', body(now)));

  const a = await page.evaluate(async () => {
    _sea = null; _seaAt = 0;
    await seaLoad();
    const hits1 = window.__seaHits; await seaLoad(); const hits2 = window.__seaHits;   // 10분 안에는 다시 받지 않는다
    const k = seaIdx(), near = seaWaveAt(35.1, 128.05), far = seaWaveAt(37, 131), hole = seaWaveAt(34.5, 126.0, Date.now() + 3 * 3600000);
    leafMap.setView([35.2, 128.0], 7, { animate: false });
    seaToggle(true);
    const n7 = _seaLayer ? _seaLayer.getLayers().length : 0;
    const html = _seaLayer ? _seaLayer.getLayers().map(l => l.options.icon.options.html).join('') : '';
    leafMap.setZoom(5, { animate: false }); seaDraw();
    const n5 = _seaLayer ? 1 : 0;
    leafMap.setZoom(7, { animate: false }); seaDraw();
    return { hits1, hits2, k, near, far, hole, n7, n5, html, rows: appCollect('layers:rows').join('') };
  });
  t.ok(a.hits1 === 1 && a.hits2 === 1, '한 번 받으면 10분 동안 다시 받지 않는다');
  t.eq(a.k, 0, '지금 시각의 칸(3시간 간격 중 가까운 것)');
  t.ok(a.near && a.near.h === 1.2 && a.near.per === 5.1, `가까운 칸의 파고 (${JSON.stringify(a.near)})`);
  t.eq(a.far, null, '0.45° 밖이면 없다(지어내지 않는다)');
  t.eq(a.hole, null, '그 시각 값이 빈 칸은 쓰지 않는다');
  t.ok(a.n7 === 3 && a.n5 === 0, `줌 7 에서 칸마다 숫자 · 줌 5 에서는 숨긴다 (${a.n7}/${a.n5})`);
  t.ok(/sea-h h3[^>]*>.*3\.4/.test(a.html) && /sea-h h1/.test(a.html) && /sea-h h0/.test(a.html), '파고 크기에 따라 색');
  t.ok(/seaToggle/.test(a.rows) && /풍랑 · 강풍 2건/.test(a.rows), `레이어 줄 — 켜고 끄기 · 특보 수(예비 뺌) (${(a.rows.match(/해상 특보[^<]*/) || [''])[0]})`);

  // ── 창 ──
  const s = await page.evaluate(async () => {
    window.__seaKeep = [S.lat, S.lon];
    S.lat = 35.45; S.lon = 128.02;
    seaOpen(); await new Promise(r => setTimeout(r, 50));
    const body = document.querySelector('#ui-sheet[data-id="sea"] .sh-body');
    const txt = body.innerText, img = !!body.querySelector('img'), first = (body.querySelector('.sea-w') || {}).className;
    const order = [...body.querySelectorAll('.sea-w b')].map(b => b.innerText);
    uiSheetClose();
    return { txt, img, first, order };
  });
  t.ok(/지금 자리 파고 3\.4 m/.test(s.txt), '지금 자리 파고');
  t.eq(s.order.join(','), '풍랑 경보,풍랑 주의보,풍랑 예비', '경보 → 주의보 → 예비 차례');
  t.ok(/bad/.test(s.first), '경보는 빨갛게');
  t.ok(!s.img && /<img src=x/.test(s.txt), '바깥에서 온 특보 글은 글자로만(HTML 로 끼어들지 않는다)');
  t.ok(/그 밖의 특보 1건 — 호우주의보/.test(s.txt), '풍랑 · 강풍이 아닌 특보는 한 줄로 접는다');
  t.ok(/중계 20분 전/.test(s.txt) && /참고용/.test(s.txt), '자료 나이 · 출처 · 참고용');

  // ── 브리핑 ──
  const b = await page.evaluate(() => {
    S.wps = [{ ident: 'A', lat: 35.0, lon: 127.9 }, { ident: 'B', lat: 35.5, lon: 128.1 }]; S.awp = 1;
    const B = briefData(), txt = briefText(B);
    S.wps = []; S.awp = -1;
    return { route: B.sea && B.sea.route, n: B.sea && B.sea.warns.length, txt };
  });
  t.ok(b.route && b.route.h === 3.4 && b.route.near === 'A → B', `경로 파고 최고 (${JSON.stringify(b.route)})`);
  t.ok(b.n === 2 && /해상: 경로 파고 최고 3\.4m/.test(b.txt) && /풍랑 경보 — 동해중부먼바다/.test(b.txt), '브리핑 글 — 파고 · 특보');

  // ── 오래된 자료 · 받지 못함 ──
  await page.evaluate(MOCK('ok', Object.assign(body(now), { generated: new Date(now - 5 * 3600000).toISOString() })));
  const o = await page.evaluate(async () => { await seaLoad(true); return _seaSheetHtml(); });
  t.ok(/오래된 자료입니다/.test(o), '3시간 넘은 자료는 오래됐다고 적는다');
  await page.evaluate(MOCK('fail', null));
  const f = await page.evaluate(async () => { _sea = null; _seaAt = 0; await seaLoad(true); const h = _seaSheetHtml(); return { h, sea: _sea }; });
  t.ok(f.sea === null && /받지 못했습니다/.test(f.h), '받지 못하면 그렇다고 적는다');

  await page.evaluate(() => { seaToggle(false); delete window.fetch; [S.lat, S.lon] = window.__seaKeep; });
}
