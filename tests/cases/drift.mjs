// 표류 예측(32-drift) — 풍압류(Allen 2005 대상표) + 해류, 시간별 데이텀 · 반경, 수색 패턴 기점으로
//
// 바깥 서버는 부르지 않는다 — fetch 를 가로채 Open-Meteo 꼴의 바람 · 해류를 돌려주거나 끊는다.
export const name = '표류 예측 — 풍압류 · 해류 · 데이텀';

export async function run(page, t) {
  const c = await page.evaluate(() => {
    const t0 = Date.parse('2026-12-08T00:00:00Z'), lat = 35.0, lon = 129.3;
    const W = (fromDeg, kt) => [{ t: t0, ..._drUV(fromDeg + 180, kt * 0.514444) }];
    const C = (toDeg, kt) => [{ t: t0, ..._drUV(toDeg, kt * 0.514444) }];
    const fin = r => { const e = r.track[r.track.length - 1]; return { d: distance(lat, lon, e.lat, e.lon), b: bearing(lat, lon, e.lat, e.lon), r50: e.r50, r90: e.r90, n: r.track.length, lee: r.leeKt, cur: r.curKt }; };
    const cur = fin(driftCalc({ lat, lon, t0, hours: 3, obj: 'NONE', x: 0, wind: W(0, 0), cur: C(90, 1) }));
    const piw = fin(driftCalc({ lat, lon, t0, hours: 6, obj: 'PIW-1', x: 0, wind: W(0, 20), cur: C(0, 0) }));
    const raft = fin(driftCalc({ lat, lon, t0, hours: 6, obj: 'RAFT-DB', x: 0, wind: W(0, 20), cur: C(0, 0) }));
    const drog = fin(driftCalc({ lat, lon, t0, hours: 6, obj: 'RAFT-DB-D', x: 0, wind: W(0, 20), cur: C(0, 0) }));
    const a = driftCalc({ lat, lon, t0, hours: 2, obj: 'FV-KR', x: 1, wind: W(270, 15), cur: C(45, 0.5) });
    const b = driftCalc({ lat, lon, t0, hours: 2, obj: 'FV-KR', x: 1, wind: W(270, 15), cur: C(45, 0.5) });
    // 시간에 따라 바뀌는 바람 — 앞 3시간 북풍, 뒤 3시간 남풍이면 거의 제자리로
    const turn = fin(driftCalc({ lat, lon, t0, hours: 6, obj: 'RAFT-NB', x: 0, cur: C(0, 0),
      wind: [{ t: t0, ..._drUV(180, 10) }, { t: t0 + 3 * 3600000 - 1, ..._drUV(180, 10) }, { t: t0 + 3 * 3600000 + 1, ..._drUV(0, 10) }, { t: t0 + 6 * 3600000, ..._drUV(0, 10) }] }));
    return { cur, piw, raft, drog, same: JSON.stringify(a.track) === JSON.stringify(b.track), turn, objs: Object.keys(DRIFT_OBJ).length };
  });
  t.ok(Math.abs(c.cur.d - 3) < 0.25 && Math.abs(c.cur.b - 90) < 4 && c.cur.n === 4, `해류만 1 kt · 090° · 3시간 → ${c.cur.d.toFixed(2)} NM ${c.cur.b.toFixed(0)}° (시간마다 데이텀 ${c.cur.n}개)`);
  t.ok(c.cur.r90 > 0.5 && c.cur.r90 < 2.5 && c.cur.r50 < c.cur.r90, `해류 오차로 퍼짐 — 50% ${c.cur.r50.toFixed(2)} · 90% ${c.cur.r90.toFixed(2)} NM`);
  t.ok(Math.abs(c.piw.b - 180) < 15 && c.piw.d > 0.9 && c.piw.d < 1.5, `물에 빠진 사람 · 북풍 20 kt · 6시간 → 남쪽 ${c.piw.d.toFixed(2)} NM (풍압류 ${c.piw.lee.toFixed(2)} kt ≈ 바람의 1 %)`);
  t.ok(Math.abs(c.raft.b - 180) < 15 && c.raft.d > 3.4 && c.raft.d < 4.4, `구명뗏목(깊은 밸러스트) → ${c.raft.d.toFixed(2)} NM (바람의 3.5 %)`);
  t.ok(c.drog.d < c.raft.d * 0.65, `해묘(드로그)를 내리면 덜 흐른다 — ${c.drog.d.toFixed(2)} NM`);
  t.ok(c.same, '같은 입력이면 같은 결과(씨앗 있는 난수)');
  t.ok(c.turn.d < 1.0, `바람이 시간마다 바뀌는 것을 따른다 — 북풍 3시간 · 남풍 3시간 → ${c.turn.d.toFixed(2)} NM`);
  t.ok(c.objs >= 20, `대상 ${c.objs}가지(사람 · 구명뗏목 · 어선 · 보트 · 잔해 …)`);

  // ── 창 · 예보 받기 · 지도 · 수색 패턴 ─────────────────────────────
  const u = await page.evaluate(async () => {
    const now = Date.now(), hrs = [...Array(80)].map((_, i) => Math.floor(now / 3600000) * 3600 - 48 * 3600 + i * 3600);
    const hits = [];
    const of = window.fetch;
    window.fetch = (url) => {
      url = String(url); hits.push(url.replace(/\?.*/, ''));
      if (url.includes('marine-api.open-meteo.com')) return Promise.resolve({ ok: true, json: async () => ({ hourly_units: { ocean_current_velocity: 'km/h' },
        hourly: { time: hrs, ocean_current_velocity: hrs.map(() => 3.6), ocean_current_direction: hrs.map(() => 90) } }) });
      if (url.includes('api.open-meteo.com')) return Promise.resolve({ ok: true, json: async () => ({ hourly_units: { wind_speed_10m: 'm/s' },
        hourly: { time: hrs, wind_speed_10m: hrs.map(() => 0), wind_direction_10m: hrs.map(() => 0) } }) });
      return Promise.reject(new Error('blocked'));
    };
    const out = {};
    try {
      mapLongPressAt(35.0, 129.3);
      out.lpBtn = !!document.querySelector('.map-lp-pop .map-lp-drift');
      document.querySelector('.map-lp-pop .map-lp-drift').click();
      out.sheet = !!document.querySelector('#ui-sheet[data-id="drift"]') && uiSheetIsOpen('drift');
      drSet('obj', 'NONE'); drSet('h', 2); drSet('ago', 60); drSet('x', 0); drSet('src', 'auto');
      _drWx = null;
      const r = await drRun();
      out.src = r.srcTxt; out.hits = hits.slice();
      const e = r.track[r.track.length - 1];
      out.endD = distance(35.0, 129.3, e.lat, e.lon); out.endB = bearing(35.0, 129.3, e.lat, e.lon);
      out.nowD = r.now ? distance(35.0, 129.3, r.now.lat, r.now.lon) : null;
      out.html = document.querySelector('#ui-sheet[data-id="drift"] .sh-body').innerHTML;
      out.layer = _drLayer ? _drLayer.getLayers().length : 0;
      out.txt = driftText();
      // 끊기면 손 입력으로
      window.fetch = () => Promise.reject(new TypeError('offline'));
      _drWx = null; drSet('wDir', 90); drSet('wKt', 0); drSet('cDir', 0); drSet('cKt', 2); drSet('ago', 0);
      const r2 = await drRun();
      const e2 = r2.track[r2.track.length - 1];
      out.src2 = r2.srcTxt; out.off = { d: distance(35.0, 129.3, e2.lat, e2.lon), b: bearing(35.0, 129.3, e2.lat, e2.lon) };
      drToSar();
      out.sar = { open: uiSheetIsOpen('sar'), lat: _sar.lat, lon: _sar.lon, e2 };
      out.sarHtml = document.querySelector('#ui-sheet[data-id="sar"] .sh-body').innerHTML;
      uiSheetClose(); drClear();
      out.cleared = !_drLayer;
    } finally { window.fetch = of; drSet('obj', 'PIW-1'); drSet('h', 6); drSet('x', 0.5); }
    return out;
  });
  t.ok(u.lpBtn && u.sheet, '길게 누른 창의 "여기서 표류 예측" → 표류 창');
  t.ok(/Open-Meteo/.test(u.src) && u.hits.some(h => /marine-api/.test(h)) && u.hits.some(h => /api\.open-meteo\.com\/v1\/forecast/.test(h)), `예보로 셈 — ${u.src}`);
  t.ok(Math.abs(u.endD - 3.89) < 0.3 && Math.abs(u.endB - 90) < 5, `해류 km/h 를 바꿔 쓴다 — 1 m/s(1.94 kt) · LKP(1시간 전)부터 2시간 → ${u.endD.toFixed(2)} NM ${u.endB.toFixed(0)}°`);
  t.ok(u.nowD != null && Math.abs(u.nowD - 1.94) < 0.25, `"본 때 60분 전" → 지금 데이텀 ${u.nowD && u.nowD.toFixed(2)} NM`);
  t.ok(/LKP\+2시간/.test(u.html) && /지금 데이텀/.test(u.html) && /반경 50%/.test(u.html) && /drToSar/.test(u.html) && u.layer > 400, `결과 · 지도(입자 · 원 · 데이텀 길 ${u.layer}개)`);
  t.ok(/표류 예측 — /.test(u.txt) && /\+1h /.test(u.txt) && /MGRS/.test(u.txt), '결과 글(복사)');
  t.ok(/손 입력/.test(u.src2) && Math.abs(u.off.d - 12) < 1 && Math.abs(u.off.b) < 5 || Math.abs(u.off.b - 360) < 5, `예보를 못 받으면 손 입력 — 해류 2 kt 북쪽 6시간 → ${u.off.d.toFixed(1)} NM ${u.off.b.toFixed(0)}°`);
  t.ok(u.sar.open && Math.abs(u.sar.lat - u.sar.e2.lat) < 1e-9 && /표류 데이텀/.test(u.sarHtml), '데이텀으로 수색 패턴(수색 창에 "표류 데이텀")');
  t.ok(u.cleared, '지도에서 지우기');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
