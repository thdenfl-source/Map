// GPS 바람 추정 · (걷어 낸) 구간 고도 계획
//
// 구간 고도 넣기와 그 판정 경고(지형 · MSA · 장애물 · 공역 ✓/주의/문제)와 공역 우회는 걷어 냈다 —
// 비행 중에는 T-CUT(전방 · 경로 단면)과 지형 경보로 확인한다.
export const name = '바람 추정 · 구간 고도 정리';

const MOCK = `(() => {
  const v = 100 + 32768; const R = Math.floor(v / 256), G = Math.floor(v - R * 256);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = 'rgb(' + R + ',' + G + ',0)'; x.fillRect(0, 0, 256, 256);
  const blobP = new Promise(res => c.toBlob(res, 'image/png'));
  window.fetch = (u, o) => {
    if (String(u).includes('terrarium')) return blobP.then(b => ({ ok: true, blob: async () => b }));
    if (String(u).includes('interpreter')) return Promise.resolve({ ok: true, json: async () => ({ elements: [] }) });
    return Promise.reject(new Error('blocked'));
  };
  hzReset();
})()`;

const normAS = d => ((d % 360) + 540) % 360 - 180;

export async function run(page, t) {
  await page.evaluate(m => eval(m), MOCK);

  // ── GPS 바람 추정 ───────────────────────────────────────────────
  const wf = await page.evaluate(() => {
    // TAS 100kt, 바람 270°T 에서 20kt — 2분 동안 한 바퀴 선회(3°/s)
    const mk = (span, noise) => {
      const out = [], t0 = 1e12;
      for (let k = 0; k <= 60; k++) {
        const h = (k / 60) * span, wTo = 90;
        const vx = 100 * Math.sin(h * D2R) + 20 * Math.sin(wTo * D2R) + (noise ? Math.sin(k * 7.3) * noise : 0);
        const vy = 100 * Math.cos(h * D2R) + 20 * Math.cos(wTo * D2R) + (noise ? Math.cos(k * 3.1) * noise : 0);
        out.push({ t: t0 + k * 2000, gs: Math.hypot(vx, vy), trk: (Math.atan2(vx, vy) / D2R + 360) % 360 });
      }
      return out;
    };
    const full = windFit(mk(360, 1)), half = windFit(mk(200, 0)), small = windFit(mk(90, 0));
    // 실제 흐름 — GPS 로 날며 표본을 넣으면 추정값 · 상태 칩 · 계획 바람
    localStorage.removeItem('fplWind'); windEst = null; _windSamples.length = 0; _windToastAt = 0;
    const now = Date.now();
    mk(360, 0).forEach((s, k) => windFeed({ t: now - 120000 + k * 2000, gs: s.gs, trk: s.trk }, now - 120000 + k * 2000));
    windEst.t = Date.now();
    gpsMode = true; lastGpsMs = Date.now();
    const chip = mapStatusHtml();
    windEstApply();
    const saved = JSON.parse(localStorage.getItem('fplWind') || 'null');
    const pw = fpPlanWind();
    gpsMode = false;
    return { full, half, small, chip, saved, pw, txt: windEstText(), halfOk: windEstOk(half) };
  });
  t.ok(wf.full && Math.abs(normAS(wf.full.dir - 270)) < 2 && Math.abs(wf.full.kt - 20) < 1 && Math.abs(wf.full.tas - 100) < 1,
    `한 바퀴 선회로 바람 270°/20kt · TAS 100kt 를 찾는다 (${wf.full && `${wf.full.dir.toFixed(1)}°/${wf.full.kt.toFixed(1)}kt · TAS ${wf.full.tas.toFixed(1)} · 오차 ${wf.full.rms.toFixed(2)}`})`);
  t.ok(wf.halfOk && Math.abs(wf.half.kt - 20) < 0.5, `200° 만 돌아도 된다 (${wf.half && wf.half.span.toFixed(0)}°)`);
  t.ok(wf.small && wf.small.weak, `90° 만 돌면 믿지 않는다 (${wf.small && wf.small.span.toFixed(0)}°)`);
  t.ok(/🌬/.test(wf.chip) && /windEstApply/.test(wf.chip), `상태 칩에 추정 바람 (${wf.txt})`);
  t.ok(wf.saved && Math.abs(normAS(wf.saved.dir - 270)) <= 1 && wf.saved.kt === 20 && wf.pw && wf.pw.kt === 20, '칩을 누르면 PLAN 계획 바람(진방위)으로 들어간다');

  // ── 구간 고도 넣기 · 판정 경고는 없다 — 경로 단면 · 브리핑은 그대로 ──────────
  const gone = await page.evaluate(async () => {
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05, legAlt: 500 }, { ident: 'C', lat: 36.55, lon: 128.15 }];
    S.awp = 1; S.lat = 36.42; S.lon = 127.93; S.alt = 800; updateWpMarkers();
    setSolo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 300));
    const plan = document.getElementById('fp-content-area').innerText;
    const ui = document.querySelectorAll('.fp-alt, .fp-altsum, .fp-avoid, [data-act="legAltSet"], [data-act="routeAvoid"]').length;
    const fns = ['legAltSet', 'legCheck', 'routeAvoid', 'legCruiseSet'].filter(n => typeof window[n] === 'function');
    setSolo('map');
    if (document.getElementById('map-wrap').classList.contains('tcut-off')) toggleTcut();
    vsdSetMode('route');
    await new Promise(r => setTimeout(r, 200));
    const vsd = drawVsd();
    vsdSetMode('fwd'); toggleTcut();
    const B = briefData(), txt = briefText(B);
    setSolo('cdu'); switchMode('BRIEF');
    const scr = document.getElementById('br-route')?.innerText || '';
    return { plan, ui, fns, vsd, legs: B.legs, txt, scr };
  });
  t.eq(gone.ui, 0, 'PLAN 에 구간 고도 칸 · 판정 · 우회 단추가 없다');
  t.ok(!/고도 넣기|구간 고도|문제|주의/.test(gone.plan), 'PLAN 목록에 고도 판정 글이 없다');
  t.eq(gone.fns.join(','), '', `구간 고도 함수가 남아 있지 않다 (${gone.fns.join(',') || '없음'})`);
  t.ok(gone.vsd, 'T-CUT 경로 단면은 그대로 그린다');
  t.ok(!gone.legs && !/구간 고도/.test(gone.txt) && !/구간 고도/.test(gone.scr), '브리핑에도 구간 고도 판정이 없다');

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; localStorage.removeItem('fplWind'); });
}
