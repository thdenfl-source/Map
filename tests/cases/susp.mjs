// SUSP — 시퀀싱 보류
//
// 켜져 있으면 활성 웨이포인트를 지나도 다음으로 넘어가지 않고 그 구간의 코스를
// 계속 따라간다 — 홀딩·미스드어프로치를 계속 수행하기 위한 것이다. 눌러서 풀면
// (이미 지나친 자리라면) 다음 지점으로 넘어간다. 시퀀싱은 GPS 위치로 일어난다(gpsSeqCheck).
export const name = 'SUSP (시퀀싱 보류)';

export async function run(page, t) {
  // A → B → C. B 를 향해 날다가 B 를 지나면 보통 C 로 넘어간다.
  const setup = () => page.evaluate(() => {
    S.wps = [{ ident: 'AAA', lat: 37.0, lon: 127.0 },
             { ident: 'BBB', lat: 37.2, lon: 127.0 },
             { ident: 'CCC', lat: 37.4, lon: 127.3 }];
    S.awp = 1; S.fwp = 0; S.dtoLive = false;
    obsOn = false; navSrc = 'FMS';
    suspOn = false; updateSuspBtn();
    S.lat = 37.15; S.lon = 127.0; S.hdg = 360; S.spd = 120; S.bnk = 0; S.alt = 3000;
    _seqLast = { key: '', at: 0 };
    updateNav();
  });
  // B 를 1.5NM 지난 자리에 GPS 위치가 들어온다
  const pass = () => page.evaluate(() => {
    gpsMode = true; lastGpsMs = Date.now();
    S.lat = 37.225; S.lon = 127.0; updateNav();
    const moved = gpsSeqCheck();
    gpsMode = false;
    return { moved, awp: S.awp >= 0 ? S.wps[S.awp].ident : null, dN: (S.lat - 37.2) * 60,
             xtk: courseXtk(activeCourseLine()) };
  });

  // ── 종전 동작: 지나면 다음으로 넘어간다 ──
  await setup();
  const norm = await pass();
  t.eq(norm.awp, 'CCC', `SUSP 가 없으면 B 를 지나 C 로 넘어간다 (${norm.awp})`);

  // ── SUSP 를 켜면 넘어가지 않는다 ──
  await setup();
  const on = await page.evaluate(() => { document.getElementById('susp-btn').click(); return suspOn; });
  const held = await pass();
  const heldCls = await page.evaluate(() => document.getElementById('susp-btn').className);
  t.eq(on, true, '버튼을 누르면 SUSP 가 켜진다');
  t.eq(held.awp, 'BBB', `지나가도 활성 웨이포인트가 그대로다 (${held.awp})`);
  t.ok(held.dN > 1, `실제로 그 지점을 지나쳤다 (북쪽으로 ${held.dN.toFixed(1)}NM)`);
  t.ok(Math.abs(held.xtk) < 0.1,
    `지나온 구간의 코스가 그대로 기준선이다 (편차 ${held.xtk.toFixed(2)}NM)`);
  t.ok(/\bon\b/.test(heldCls), `버튼이 켜진 모양이다 (${heldCls})`);

  // ── 이름표는 위에, 버튼에는 ON/OFF 만 ──
  // 조작부가 실제로 보이는지 보는 자리다 — 계기 창을 띄워 놓고 잰다
  await page.evaluate(() => setSolo('pfd'));
  await page.waitForTimeout(250);
  const ui = await page.evaluate(async () => {
    const b = document.getElementById('susp-btn');
    const grp = b.closest('.susp-group');
    const lbl = grp && grp.querySelector('.ctrl-lbl');
    const box = e => e.getBoundingClientRect();
    // 켜진 SUSP 와 켜진 AP 버튼(.obs-btn.on)의 실제 색을 나란히 잰다.
    // 진짜 OBS 버튼은 상태(obsOn)에 따라 앱이 수시로 다시 칠하므로, 같은
    // 자리에 켜진 모양의 견본을 하나 세워 잰다.
    // 색은 0.15초에 걸쳐 바뀐다 — 바꾸자마자 읽으면 옛 색이 나온다.
    const obs = document.getElementById('obs-btn');
    const nav = document.createElement('button');
    nav.className = 'obs-btn on';
    obs.parentElement.appendChild(nav);
    await new Promise(r => setTimeout(r, 300));
    const cs = e => ({ border: getComputedStyle(e).borderTopColor,
                       text: getComputedStyle(e).color });
    const onCol = cs(b), navCol = cs(nav);
    nav.remove();
    return { lbl: lbl ? lbl.textContent.trim() : null,
             txt: b.textContent.trim(), onCol, navCol,
             lblAbove: lbl ? box(lbl).bottom <= box(b).top + 1 : false,
             shown: box(b).height > 0 };
  });
  t.eq(ui.lbl, 'SUSP', `버튼 위에 SUSP 이름표가 따로 선다 (${ui.lbl})`);
  t.eq(ui.shown, true, 'SUSP 은 항법용이라 보조 항법 모드에서도 화면에 남는다');
  t.ok(ui.lblAbove, '이름표가 자기 버튼 위에 있다');
  t.eq(ui.txt, 'SUSP', `버튼 글자는 늘 SUSP 다 (${ui.txt})`);
  // 켜짐은 AP 의 OBS 버튼과 같은 녹색으로 보인다 — 실제로 칠해진 색을 잰다
  t.ok(/^rgb\(0, 2[0-9][0-9], /.test(ui.onCol.border) && ui.onCol.border === ui.navCol.border,
    `켜지면 OBS 버튼과 같은 녹색이다 (${ui.onCol.border} · OBS ${ui.navCol.border})`);
  t.eq(ui.onCol.text, ui.navCol.text, `글자색도 같다 (${ui.onCol.text})`);

  // ── 풀면 그때 다음 지점으로 넘어간다 ──
  const rel = await page.evaluate(async () => {
    document.getElementById('susp-btn').click();     // 이미 지나친 자리 → 곧장 다음 지점
    return { on: suspOn, awp: S.wps[S.awp].ident };
  });
  t.eq(rel.on, false, '한 번 더 누르면 풀린다');
  const off = await page.evaluate(async () => {
    const b = document.getElementById('susp-btn');
    await new Promise(r => setTimeout(r, 300));   // 색 전환이 끝나기를 기다린다
    return { txt: b.textContent.trim(), cls: b.className,
             border: getComputedStyle(b).borderTopColor };
  });
  t.eq(off.txt, 'SUSP', '꺼져도 글자는 SUSP 그대로다 — 켜짐은 색으로 보인다');
  t.ok(!/\b(on|auto)\b/.test(off.cls) && !/rgb\(0, 2/.test(off.border),
    `꺼지면 녹색이 빠진다 (${off.border})`);
  t.eq(rel.awp, 'CCC', `풀고 나면 다음 지점으로 넘어간다 (${rel.awp})`);

  // 뒷정리
  await page.evaluate(() => { suspOn = false; updateSuspBtn(); gpsMode = false; lastGpsMs = 0; });
}
