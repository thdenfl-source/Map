// 구간 고도 계획 · 충돌 검사 · 공역 회피 · GPS 바람 추정
export const name = '구간 고도·공역 회피·바람 추정';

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

  // ── 구간 고도 · 충돌 검사 ────────────────────────────────────────
  const la = await page.evaluate(async () => {
    localStorage.removeItem('fplWind'); localStorage.removeItem('fplCruiseFt');
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05 }]; S.awp = 1;
    S.lat = 36.40; S.lon = 127.90; updateWpMarkers();
    legCheck(1, 1000);                                  // 표고 타일 받기
    await new Promise(r => setTimeout(r, 1500));
    const at = ft => { _legMemo.clear(); const c = legCheck(1, ft); return { lv: c.lv, msgs: c.msgs.join(' / '), terr: c.terrMax, msa: c.msaMax }; };
    const r = { none: at(null), low: at(500), mid: at(800), msa: at(1500), ok: at(2500) };
    setSolo('plan'); fpGo('LIST');
    _legMemo.clear(); S.wps[1].legAlt = 500; fpRender();
    const row = document.querySelector('.fp-wp-row[data-i="1"] .fp-alt');
    r.row = row ? row.className + ' | ' + row.innerText : '';
    r.sum = document.querySelector('.fp-altsum')?.innerText || '';
    // ⬆ 를 누르면 고도를 묻는다
    const keep = uiPrompt; uiPrompt = async () => '2500';
    await legAltSet(1); uiPrompt = keep;
    r.after = S.wps[1].legAlt;
    r.row2 = document.querySelector('.fp-wp-row[data-i="1"] .fp-alt')?.className || '';
    // 기본 순항 고도를 이어받는다
    S.wps.push({ ident: 'C', lat: 36.55, lon: 128.15 }); delete S.wps[1].legAlt; localStorage.setItem('fplCruiseFt', '3000');
    r.inh = [legAltOf(1), legAltOf(2)].map(x => x && x.ft + (x.cruise ? 'c' : '')).join(',');
    S.wps[1].legAlt = 4000;
    r.inh2 = legAltOf(2).ft;
    localStorage.removeItem('fplCruiseFt');
    return r;
  });
  t.eq(la.none.lv, 'none', '고도를 넣지 않으면 판정하지 않는다');
  t.ok(la.low.lv === 'bad' && /지형 여유 172ft/.test(la.low.msgs), `지형 여유 300ft 미만은 문제 (${la.low.msgs})`);
  t.ok(la.mid.lv === 'warn' && /지형 여유 472ft/.test(la.mid.msgs), `500ft 미만은 주의 (${la.mid.msgs})`);
  t.ok(la.msa.lv === 'warn' && /MSA 1,700 아래/.test(la.msa.msgs), `MSA 아래는 주의 (${la.msa.msgs})`);
  t.eq(la.ok.lv, 'ok', '넉넉하면 ✓');
  t.ok(/lv-bad/.test(la.row) && /500ft/.test(la.row) && /문제/.test(la.row), `PLAN 줄에 구간 고도와 판정 (${la.row})`);
  t.ok(/문제 1/.test(la.sum), `요약 줄 (${la.sum})`);
  t.ok(la.after === 2500 && /lv-ok/.test(la.row2), '⬆ 를 누르면 고도를 고친다');
  t.eq(la.inh, '3000c,3000c', '비운 구간은 기본 순항 고도');
  t.eq(la.inh2, 4000, '앞 구간 고도를 이어받는다');

  // ── 공역 — 제한구역을 지나는 구간 · 우회 ──────────────────────────
  const av = await page.evaluate(async () => {
    const R1 = AIRSPACE_DB.find(a => a.name === 'R1 Yongmun');
    const bb = _aspcBBox(R1), cLat = (bb[0] + bb[2]) / 2;
    const W = { ident: 'W', lat: cLat, lon: bb[1] - 0.15 }, E = { ident: 'E', lat: cLat, lon: bb[3] + 0.15 };
    S.wps = [W, E]; S.awp = 1; S.lat = W.lat; S.lon = W.lon; updateWpMarkers();
    legCheck(1, 3000);
    await new Promise(r => setTimeout(r, 1500));
    _legMemo.clear();
    const lo = legCheck(1, 3000), hi = legCheck(1, 7500);
    E.legAlt = 3000; _legMemo.clear(); fpRender();
    const btn = !!document.querySelector('.fp-wp-row[data-i="1"] [data-act="routeAvoid"]');
    const before = distance(W.lat, W.lon, E.lat, E.lon);
    const res = routeAvoid(1);
    const ids = S.wps.map(w => w.ident);
    _legMemo.clear();
    const clear = S.wps.slice(1).every((w, k) => !legCheck(k + 1).avoid.some(x => x.a.id === R1.id));
    const legs = S.wps.slice(1).map((w, k) => distance(S.wps[k].lat, S.wps[k].lon, w.lat, w.lon)).reduce((s, d) => s + d, 0);
    const inherit = S.wps[1].legAlt;
    const toast = [...document.querySelectorAll('.ui-toast')].map(x => x.innerText).find(x => /우회/.test(x)) || '';
    [...document.querySelectorAll('.ui-toast')].find(x => /우회/.test(x.innerText))?.querySelector('.ui-toast-act')?.click();
    await new Promise(r => setTimeout(r, 50));
    const back = S.wps.map(w => w.ident).join(',');
    // 출발점이 공역 안이면 비켜 갈 수 없다고 알린다
    const ctr = R1.poly.reduce((s, p) => [s[0] + p[0] / R1.poly.length, s[1] + p[1] / R1.poly.length], [0, 0]);
    const inside = avoidPath({ lat: ctr[0], lon: ctr[1] }, E, R1, 1);
    // 원형 공역도
    const C = AIRSPACE_DB.find(a => a.circle && /^(금지|제한)/.test(a.grp));
    const cw = { lat: C.circle.c[0], lon: C.circle.c[1] - (C.circle.r + 3) / 60 / Math.cos(C.circle.c[0] * D2R) };
    const ce = { lat: C.circle.c[0], lon: C.circle.c[1] + (C.circle.r + 3) / 60 / Math.cos(C.circle.c[0] * D2R) };
    const cp = avoidPath(cw, ce, C, 0.5);
    const cOk = cp.pts && cp.pts.length >= 1 && cp.pts.every(p => distance(p.lat, p.lon, C.circle.c[0], C.circle.c[1]) >= C.circle.r);
    return { lo: { lv: lo.lv, msgs: lo.msgs.join(' / '), avoid: lo.avoid.length }, hi: { lv: hi.lv, avoid: hi.avoid.length }, btn,
             ids: ids.join(','), extra: res && res.extra, clear, before, legs, inherit, toast, back, inside: inside.err,
             circ: C.name, cOk, cExtra: cp.extra };
  });
  t.ok(av.lo.lv === 'bad' && /R1 Yongmun 안/.test(av.lo.msgs) && av.lo.avoid === 1, `3,000ft 로 R1(GND~6,000) 을 지나면 문제 (${av.lo.msgs})`);
  t.ok(av.hi.avoid === 0, '7,500ft 면 위로 지나므로 문제 아님');
  t.ok(av.btn, '그 구간에 ↷ 우회 단추');
  t.ok(/^W,AVD\d+(,AVD\d+)*,E$/.test(av.ids), `우회 지점을 넣는다 (${av.ids})`);
  t.ok(av.clear, '새 구간들은 R1 을 지나지 않는다');
  t.ok(av.extra > 0 && Math.abs(av.legs - av.before - av.extra) < 0.3, `늘어난 거리 +${av.extra && av.extra.toFixed(1)}NM`);
  t.eq(av.inherit, 3000, '새 지점은 그 구간 고도를 이어받는다');
  t.ok(/R1 Yongmun 우회/.test(av.toast) && /위로는 6,300ft/.test(av.toast), `알림 · 위로 넘는 높이도 (${av.toast.split('\n')[0]})`);
  t.eq(av.back, 'W,E', '되돌리기');
  t.eq(av.inside, 'inside', '출발점이 공역 안이면 비켜 갈 수 없다고 한다');
  t.ok(av.cOk && av.cExtra > 0, `원형 공역(${av.circ})도 비켜 간다 (+${av.cExtra && av.cExtra.toFixed(1)}NM)`);

  // ── 수직 단면 · 브리핑 ───────────────────────────────────────────
  const vb = await page.evaluate(async () => {
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05, legAlt: 500 }, { ident: 'C', lat: 36.55, lon: 128.15, legAlt: 2500 }];
    S.awp = 1; S.lat = 36.42; S.lon = 127.93; S.alt = 800; _legMemo.clear(); updateWpMarkers();
    const V = vsdProfile();
    const steps = legAltProfile(V).map(s => s.ft + ':' + s.lv).join(' ');
    const top = vsdTopFt(V, 800);
    setSolo('map');
    if (document.getElementById('map-wrap').classList.contains('tcut-off')) toggleTcut();
    vsdSetMode('route');
    await new Promise(r => setTimeout(r, 200));
    const ok = drawVsd();
    vsdSetMode('fwd'); toggleTcut();
    const B = briefData(), txt = briefText(B);
    setSolo('cdu'); switchMode('BRIEF');
    const scr = document.getElementById('br-route')?.innerText || '';
    return { steps, top, ok, legs: B.legs, txt, scr };
  });
  t.eq(vb.steps, '500:bad 2500:ok', '경로 단면에 구간 고도를 계단으로(판정 색)');
  t.ok(vb.top >= 3000 && vb.ok, `단면의 위 끝이 계획 고도를 담는다 (${vb.top}ft)`);
  t.ok(vb.legs && vb.legs.bad === 1 && /구간 고도: 문제 1/.test(vb.txt), '브리핑 글에 구간 고도');
  t.ok(/구간 고도 — ✖ 문제 1/.test(vb.scr) && /A→B/.test(vb.scr), `브리핑 경로 묶음에 문제 구간 (${vb.scr.replace(/\n/g, ' / ')})`);

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; localStorage.removeItem('fplWind'); });
}
