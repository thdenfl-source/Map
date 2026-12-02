// 수신기 연동(GDL90 · NMEA AIS · Web Serial) · 인터넷 AIS(Open Waters) · 주변 선박 · 화면 끄기(기록 계속)
export const name = '수신기·AIS·화면 끄기';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast; uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    uiConfirm = async () => true;
    // 검사용 인코더 — GDL90 교통 보고 · AIS 6비트
    window.gdlFrame = (id, o) => {
      const m = new Uint8Array(28); m[0] = id; m[1] = 0;
      const h = parseInt(o.hex, 16); m[2] = h >> 16; m[3] = (h >> 8) & 255; m[4] = h & 255;
      const s24 = v => (Math.round(v) + 0x1000000) % 0x1000000;
      const la = s24(o.lat * 0x800000 / 180), lo = s24(o.lon * 0x800000 / 180);
      m[5] = la >> 16; m[6] = (la >> 8) & 255; m[7] = la & 255; m[8] = lo >> 16; m[9] = (lo >> 8) & 255; m[10] = lo & 255;
      const alt = Math.round((o.alt + 1000) / 25); m[11] = alt >> 4; m[12] = ((alt & 15) << 4) | (o.gnd ? 0 : 0x08);
      m[13] = 0x88; const vv = (Math.round(o.vs / 64) + 0x1000) % 0x1000;
      m[14] = o.gs >> 4; m[15] = ((o.gs & 15) << 4) | (vv >> 8); m[16] = vv & 255;
      m[17] = Math.round(o.trk * 256 / 360) & 255; m[18] = 1;
      for (let i = 0; i < 8; i++) m[19 + i] = (o.cs.padEnd(8, ' ')).charCodeAt(i);
      const crc = gdl90Crc(m), body = [...m, crc & 255, crc >> 8], out = [0x7e];
      body.forEach(b => { if (b === 0x7e || b === 0x7d) out.push(0x7d, b ^ 0x20); else out.push(b); });
      out.push(0x7e); return Uint8Array.from(out);
    };
    window.aisSentences = (fields, nFrag) => {
      const bits = [];
      fields.forEach(([v, n, txt]) => {
        if (txt) { for (let i = 0; i < n; i++) { let c = (txt[i] || '@').charCodeAt(0); c = c >= 64 ? c - 64 : c; for (let k = 5; k >= 0; k--) bits.push((c >> k) & 1); } return; }
        const u = v < 0 ? 2 ** n + v : v; for (let k = n - 1; k >= 0; k--) bits.push(Math.floor(u / 2 ** k) % 2);
      });
      while (bits.length % 6) bits.push(0);
      let p = ''; for (let i = 0; i < bits.length; i += 6) { let v = 0; for (let k = 0; k < 6; k++) v = v * 2 + bits[i + k]; p += String.fromCharCode(v < 40 ? v + 48 : v + 56); }
      const parts = nFrag > 1 ? [p.slice(0, Math.ceil(p.length / 2)), p.slice(Math.ceil(p.length / 2))] : [p];
      return parts.map((pp, i) => { const b = `AIVDM,${parts.length},${i + 1},${parts.length > 1 ? 7 : ''},A,${pp},0`; let c = 0; for (const ch of b) c ^= ch.charCodeAt(0); return `!${b}*${c.toString(16).toUpperCase().padStart(2, '0')}`; });
    };
    window.feedText = txt => rxFeed(new TextEncoder().encode(txt));
  });

  // ── GDL90 ────────────────────────────────────────────────────────
  const g = await page.evaluate(() => {
    S.lat = 37.5; S.lon = 127.0; S.alt = 3000; S.hdg = 0; gpsMode = true;
    RX_AC.clear(); RX.bad = 0; RX.ownHex = '';
    const f = gdlFrame(20, { hex: '71c123', lat: 37.51, lon: 127.005, alt: 3500, gs: 120, trk: 90, vs: 640, cs: 'HL1234' });
    rxFeed(f.subarray(0, 9)); rxFeed(f.subarray(9));                  // 중간에서 끊겨 들어와도
    const a = RX_AC.get('71c123');
    const bad = gdlFrame(20, { hex: '71c999', lat: 37.6, lon: 127.1, alt: 2000, gs: 90, trk: 10, vs: 0, cs: 'X' }); bad[12] ^= 0x55; rxFeed(bad);
    rxFeed(gdlFrame(10, { hex: '7c0001', lat: 37.5, lon: 127.0, alt: 3000, gs: 100, trk: 0, vs: 0, cs: 'OWN' }));
    rxFeed(gdlFrame(20, { hex: '7c0001', lat: 37.5, lon: 127.0, alt: 3000, gs: 100, trk: 0, vs: 0, cs: 'OWN' }));
    return { a: a && { cs: a.cs, lat: +a.lat.toFixed(3), lon: +a.lon.toFixed(3), alt: a.alt, gs: a.gs, trk: Math.round(a.trk), vs: a.vs, gnd: a.gnd, src: a.src },
      bad: RX.bad, n: RX_AC.size, own: RX.ownHex, ownIn: RX_AC.has('7c0001') };
  });
  t.ok(g.a && g.a.cs === 'HL1234' && g.a.lat === 37.51 && g.a.lon === 127.005 && g.a.alt === 3500 && g.a.gs === 120 && g.a.trk === 90 && g.a.vs === 640 && !g.a.gnd,
    `GDL90 교통 보고 풀기 — ${JSON.stringify(g.a)}`);
  t.ok(g.bad === 1 && g.n === 1 && g.own === '7c0001' && !g.ownIn, 'CRC 가 틀린 틀은 버리고 · 자기 보고(10)의 내 기체는 교통에서 뺀다');

  const mg = await page.evaluate(() => {
    adsbToggle(true);
    _adsb.list = [{ hex: '71c123', cs: 'NET', lat: 37.7, lon: 127.2, alt: 9000, gs: 200, trk: 0, vs: 0, gnd: false, age: 5 },
                  { hex: 'aaaaaa', cs: 'FAR', lat: 37.9, lon: 127.5, alt: 9000, gs: 200, trk: 0, vs: 0, gnd: false, age: 5 }];
    const L = adsbList();
    __toasts.length = 0; _tfcWarned.clear(); trafficAlertsCheck();
    _adsbDraw();
    return { n: L.length, src: L.find(a => a.hex === '71c123').src, cs: L.find(a => a.hex === '71c123').cs, warn: __toasts.find(m => /TRAFFIC/.test(m)),
      markers: _adsbLayer ? _adsbLayer.getLayers().length : 0 };
  });
  t.ok(mg.n === 2 && mg.src === '수신기' && mg.cs === 'HL1234' && mg.markers === 2, '수신기 항공기가 인터넷 자료와 섞인다(같은 기체는 수신기 것이 이긴다)');
  t.ok(/TRAFFIC .*0\.6NM · 위 500ft \(HL1234\)/.test(mg.warn || ''), `가까우면 TRAFFIC 경고 — "${mg.warn}"`);

  // ── AIS(NMEA) ────────────────────────────────────────────────────
  const ai = await page.evaluate(() => {
    VESSELS.clear();
    const pos = aisSentences([[1, 6], [0, 2], [440123456, 30], [0, 4], [-128, 8], [123, 10], [1, 1], [Math.round(126.95 * 600000), 28], [Math.round(37.45 * 600000), 27], [455, 12], [44, 9], [0, 6], [0, 2], [0, 3], [0, 1], [0, 19]]);
    const st = aisSentences([[5, 6], [0, 2], [440123456, 30], [0, 2], [0, 30], [0, 7, 'DSXX'], [0, 20, 'SEOHAE STAR'], [72, 8], [0, 30], [0, 4], [0, 20], [0, 8], [0, 20, 'INCHEON'], [0, 1], [0, 1]], 2);
    feedText(pos[0] + '\r\n' + st[0] + '\r\n');
    const midName = (VESSELS.get(440123456) || {}).name;   // 첫 조각만 들어왔을 때 — 아직 이름이 없어야 한다
    feedText(st[1] + '\r\n');
    const b18 = aisSentences([[18, 6], [0, 2], [440999000, 30], [0, 8], [0, 10], [1, 1], [Math.round(127.02 * 600000), 28], [Math.round(37.52 * 600000), 27], [3600, 12], [511, 9], [0, 20]]);
    feedText(b18[0] + '\n');
    const badBefore = RX.bad; feedText(pos[0].replace(/\*..$/, '*00') + '\n');
    const v = VESSELS.get(440123456), b = VESSELS.get(440999000);
    return { v: { name: v.name, type: v.type, lat: +v.lat.toFixed(4), lon: +v.lon.toFixed(4), sog: v.sog, cog: v.cog, hdg: v.hdg, src: v.src },
      midName, b: { sog: b.sog, cog: b.cog, hdg: b.hdg, lat: +b.lat.toFixed(2) }, bad: RX.bad - badBefore, kind: aisKind(72)[0] };
  });
  t.ok(ai.v.lat === 37.45 && ai.v.lon === 126.95 && ai.v.sog === 12.3 && ai.v.cog === 45.5 && ai.v.hdg === 44 && ai.v.src === '수신기', `AIS 위치 보고(1) — ${JSON.stringify(ai.v)}`);
  t.ok(!ai.midName && ai.v.name === 'SEOHAE STAR' && ai.v.type === 72 && ai.kind === '화물선', '두 조각 정적 자료(5)를 이어 붙여 선명 · 선종');
  t.ok(ai.b.sog === 0 && ai.b.cog === null && ai.b.hdg === null && ai.b.lat === 37.52 && ai.bad === 1, 'B급(18) · 없음 값(3600 · 511) · 체크섬 틀린 줄은 버린다');

  const dr = await page.evaluate(() => {
    aisToggle(true); navGo('map'); _aisDraw();
    const markers = _aisLayer.getLayers().filter(l => l.getLatLng).length, vecs = _aisLayer.getLayers().filter(l => l.getLatLngs).length;
    const lbl = [...document.querySelectorAll('.ais-l')].map(e => e.textContent);
    const tag = document.getElementById('tfc-tag').textContent;
    const rows = trafficListOpen();
    const txt = document.getElementById('ui-sheet').innerText;
    uiSheetClose();
    const lay = appCollect('layers:rows').join('');
    return { markers, vecs, lbl, tag, rows, ship: /SEOHAE STAR/.test(txt) && /화물선/.test(txt) && /12\.3kt/.test(txt), plane: /HL1234/.test(txt), lay: /주변 선박 AIS/.test(lay) };
  });
  t.ok(dr.markers === 2 && dr.vecs === 1 && dr.lbl.some(s => /SEOHAE STAR/.test(s) && /12kt/.test(s)), `지도에 선박 ${dr.markers}척 · 움직이는 배는 6분 앞 침로선`);
  t.ok(/선박 2척/.test(dr.tag) && dr.rows === 4 && dr.ship && dr.plane && dr.lay, `통합 목록 — 항공기 · 선박 가까운 순(${dr.rows}) · 교통 칩 "${dr.tag.trim()}"`);

  // ── 인터넷 AIS(Open Waters) — WebSocket 흉내 ────────────────────
  const ws = await page.evaluate(async () => {
    const socks = []; const tick = ms => new Promise(r => setTimeout(r, ms));
    window.WebSocket = class { constructor(u) { this.url = u; this.readyState = 0; this.sent = []; socks.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 5); }
      send(d) { this.sent.push(JSON.parse(d)); } close() { this.readyState = 3; setTimeout(() => this.onclose && this.onclose(), 1); } };
    aisStreamClose(); localStorage.removeItem('aisSubFmt'); Object.assign(AISS, { fmt: 0, n: 0, err: '', retry: 0, _switched: false });
    S.lat = 37.5; S.lon = 127.0; VESSELS.clear();
    aisOn = true; aisStreamConnect(); await tick(30);
    const s0 = socks[0], sub0 = s0.sent[0];
    // ① aisstream 꼴 사건
    s0.onmessage({ data: JSON.stringify({ MessageType: 'PositionReport', MetaData: { MMSI: 440777000, ShipName: 'HANGANG 1 ' },
      Message: { PositionReport: { UserID: 440777000, Latitude: 37.48, Longitude: 127.03, Sog: 8.4, Cog: 270.2, TrueHeading: 268 } } }) });
    s0.onmessage({ data: JSON.stringify({ MessageType: 'ShipStaticData', MetaData: { MMSI: 440777000 }, Message: { ShipStaticData: { UserID: 440777000, Name: 'HANGANG 1', Type: 60 } } }) });
    // ② 원문 문장을 실은 사건(이름 모르는 칸)
    const raw = aisSentences([[1, 6], [0, 2], [440555000, 30], [0, 4], [0, 8], [95, 10], [0, 1], [Math.round(126.97 * 600000), 28], [Math.round(37.46 * 600000), 27], [1800, 12], [180, 9], [0, 6], [0, 2], [0, 3], [0, 1], [0, 19]])[0];
    s0.onmessage({ data: JSON.stringify({ source: 'volunteer', station: 'X', received: '2026-12-02T00:00:00Z', nmea: [raw] }) });
    // ③ 풀어 둔 값만 있는 사건
    s0.onmessage({ data: JSON.stringify({ mmsi: 440444000, lat: 37.55, lon: 127.05, sog: 3.2, cog: 90, heading: 91, name: 'MOKPO' }) });
    const v = VESSELS.get(440777000), r = VESSELS.get(440555000), d = VESSELS.get(440444000);
    const saved = localStorage.getItem('aisSubFmt');
    aisStreamClose();
    // ④ 구독 꼴이 틀려 오류가 오면 다른 꼴로 다시 붙는다
    Object.assign(AISS, { fmt: 0, n: 0, err: '', retry: 0, _switched: false }); localStorage.removeItem('aisSubFmt');
    aisStreamConnect(); await tick(30);
    const sA = socks[socks.length - 1];
    sA.onmessage({ data: JSON.stringify({ error: 'invalid subscription' }) });
    const errNow = AISS.err;
    await tick(30); AISS.timer && clearTimeout(AISS.timer); aisStreamConnect(); await tick(30);
    const sB = socks[socks.length - 1], subB = sB.sent[0];
    aisStreamClose(); aisOn = false;
    return { url: s0.url, sub0, saved, err: errNow, subB, nSocks: socks.length,
      v: v && { name: v.name, type: v.type, sog: v.sog, cog: v.cog, hdg: v.hdg, src: v.src },
      r: r && { lat: +r.lat.toFixed(2), sog: r.sog, cog: r.cog, src: r.src }, d: d && { name: d.name, sog: d.sog, hdg: d.hdg } };
  });
  const b0 = ws.sub0 && ws.sub0.BoundingBoxes && ws.sub0.BoundingBoxes[0];
  t.ok(ws.url === 'wss://ais.openwaters.io/v1/stream' && !('APIKey' in (ws.sub0 || {})) && b0 && b0[0][0] === 37 && b0[1][0] === 38 && b0[0][1] < 127 && b0[1][1] > 127,
    `Open Waters — 키 없이 둘레 상자로 구독 ${JSON.stringify(b0)}`);
  t.ok(ws.v && ws.v.name === 'HANGANG 1' && ws.v.type === 60 && ws.v.sog === 8.4 && ws.v.cog === 270.2 && ws.v.hdg === 268 && ws.v.src === 'Open Waters', `aisstream 꼴 사건 — ${JSON.stringify(ws.v)}`);
  t.ok(ws.r && ws.r.lat === 37.46 && ws.r.sog === 9.5 && ws.r.cog === 180 && ws.d && ws.d.name === 'MOKPO' && ws.d.sog === 3.2 && ws.d.hdg === 91 && ws.saved === '0',
    '원문 문장(!AIVDM)을 실은 사건 · 풀어 둔 값만 있는 사건도 받는다 · 잘 된 구독 꼴을 기억');
  const bB = ws.subB && ws.subB.BoundingBoxes && ws.subB.BoundingBoxes[0];
  t.ok(/invalid subscription/.test(ws.err) && Array.isArray(bB) && bB.length === 4 && bB[0] === 37 && bB[2] === 38, `구독 꼴이 거절되면 납작한 꼴로 다시 ${JSON.stringify(bB)}`);

  // ── USB 수신기(Web Serial 흉내) ──────────────────────────────────
  const se = await page.evaluate(async () => {
    let ctl = null, opened = null, fetched = 0;
    const of = window.fetch; window.fetch = (u, ...a) => { if (/adsb|airplanes/.test(String(u))) fetched++; return of(u, ...a); };
    const port = { open: async o => { opened = o; }, close: async () => {}, readable: new ReadableStream({ start(c) { ctl = c; } }) };
    Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => port, addEventListener() {} } });
    RX_AC.clear(); RX.port = null;
    const ok = await rxConnect('gdl90');
    ctl.enqueue(gdlFrame(20, { hex: '71c555', lat: 37.52, lon: 127.01, alt: 2500, gs: 95, trk: 180, vs: -320, cs: 'HL5555' }));
    await new Promise(r => setTimeout(r, 30));
    const live = rxLive(), got = RX_AC.has('71c555'), baud = opened && opened.baudRate;
    trafficTick();
    rxOpen(); const sheet = document.getElementById('ui-sheet').innerText; uiSheetClose();
    await rxDisconnect(true);
    window.fetch = of;
    return { ok, baud, live, got, fetched, conn: /연결됨/.test(sheet) && /115200/.test(sheet), wifi: /Stratux/.test(sheet) && /UDP/.test(sheet), after: RX.port === null };
  });
  t.ok(se.ok && se.baud === 115200 && se.live && se.got && se.after, 'USB 수신기(Web Serial) — 115200bps 로 열어 받은 교통을 바로 섞는다 · 끊기');
  t.ok(se.fetched === 0 && se.conn && se.wifi, '수신기가 살아 있으면 인터넷 ADS-B 는 받지 않는다 · 창에 상태와 Wi-Fi 수신기 안내');

  // ── 화면 끄기(기록 계속) ─────────────────────────────────────────
  const dk = await page.evaluate(async () => {
    const job = n => appJobs().find(j => j.name === n).runs;
    _trkRec = true;
    const btn = !!document.querySelector('#map-more #dark-btn');
    navGo('pfd'); await new Promise(r => setTimeout(r, 300));
    await darkStart();
    const on = { ov: !!document.getElementById('dark-ov'), cls: document.documentElement.classList.contains('dark-on'), dark: appDark(), wake: _wakeWanted(),
      appHidden: getComputedStyle(document.getElementById('app')).visibility };
    let draws = 0; const ctx2 = cvs.getContext('2d'), ofr = ctx2.fillRect; ctx2.fillRect = function () { draws++; return ofr.apply(this, arguments); };
    try { fitAppViewport(); } catch (e) {}       // 화면 크기를 다시 재는 길(직접 drawPFD 를 부른다)
    const c0 = job('clock'), r0 = job('rxTraffic');
    await new Promise(r => setTimeout(r, 1300));
    const c1 = job('clock'), r1 = job('rxTraffic');
    // 한 번 누르면 안내만, 두 번이면 켜진다
    const ov = document.getElementById('dark-ov');
    ov.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const hint = ov.querySelector('.dk-hint').textContent, still = appDark();
    ov.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const off = !appDark() && !document.getElementById('dark-ov');
    ctx2.fillRect = ofr;
    // 경고 알림이 뜨면 켠다
    await darkStart(); uiToast('TRAFFIC 12시 방향', 'warn'); const woke = !appDark();
    // 손대지 않으면 저절로
    darkAuto = true; _darkLastTouch = Date.now() - 4 * 60e3;
    _jobs.find(j => j.name === 'darkAuto').fn(); const auto = appDark(); darkStop(); darkAuto = false;
    _trkRec = false;
    const set = _SETTINGS_EXTRA.filter(x => x.grp === 'log').map(x => x.fn((...a) => a.join('|'), (...a) => a.join('|'))).join('\n');
    return { btn, on, draws, clock: c1 - c0, rx: r1 - r0, hint, still, off, woke, auto, set: /화면 끄기\(기록 계속\)/.test(set) && /darkAuto/.test(set) };
  });
  t.ok(dk.btn && dk.on.ov && dk.on.cls && dk.on.dark && dk.on.wake && dk.on.appHidden === 'hidden', '화면 끄기 — 검은 화면 · 화면 꺼짐 막기 유지 · 앱 그림은 숨김');
  t.ok(dk.draws === 0 && dk.clock === 0 && dk.rx >= 1, `그리기는 쉬고(PFD ${dk.draws} · 시계 ${dk.clock}) 기록 · 수신 같은 일은 돈다(${dk.rx})`);
  t.ok(dk.still && /기록 중/.test(dk.hint) && /한 번 더 누르면/.test(dk.hint) && dk.off, '한 번 누르면 흐린 안내만, 두 번 누르면 켜진다');
  t.ok(dk.woke && dk.auto && dk.set, '경고 · 주의 알림이 뜨면 저절로 켜진다 · 손대지 않으면 저절로 끄기(설정)');

  // 전원 단추로 정말 꺼졌다 돌아오면 — 빈 시간을 알린다
  const gap = await page.evaluate(() => {
    _trkRec = true; __toasts.length = 0;
    const vs = v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
    vs('hidden'); _darkHiddenAt = Date.now() - 5 * 60e3; vs('visible');
    delete document.visibilityState; _trkRec = false; gpsMode = false;
    return __toasts.find(m => /기록되지 않았습니다/.test(m));
  });
  t.ok(/화면이 꺼졌던 5분은 기록되지 않았습니다/.test(gap || ''), `돌아오면 빈 시간 알림 — "${gap}"`);
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
