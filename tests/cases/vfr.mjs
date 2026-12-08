// VFR 보고지점 · 회랑 · 초경량 비행구역(UA) · eAIP 자동 갱신(aip.json)
//
// 자료 파일(js/data/vfr-points.js)의 꼴, 지도 레이어 켜고 끄기, 통합 검색, 관제권 진입 전
// '다음 보고지점 · 호출 주파수' 안내, 그리고 수집기(scripts/aip_scrape.py)가 'aip-data' 가지에
// 올린 aip.json 을 받아 내장 자료에 덧씌우는 것을 본다. 바깥 서버는 부르지 않는다 — fetch 를 가로챈다.
export const name = 'VFR 보고지점 · 회랑 · UA · eAIP 갱신';

// 수집기가 내놓는 꼴 그대로(작게)
const AIP = {
  format: 1, published: '2026-11-25', generated: '2026-12-02T03:00:00Z', source: 'aim.koca.go.kr eAIP',
  airac: { eff: '2026-11-25', next: '2026-12-23' },
  asOf: { 'airfield-info': '2026-11-25', runways: '2026-11-25', 'vfr-points': '2026-11-25', 'ua-areas': '2026-11-25' },
  patches: {
    AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { elev: 59, rwy: '14L-32R / 14R-32L', twr: '118.1, 118.05, 240.9', app: '서울APP 119.05, 119.75' } }],
    RUNWAYS: [{ match: { apt: 'RKSS' }, set: { elev: 59, rwys: [{ id: '14L/32R', a: [37.570708, 126.778278], b: [37.547747, 126.807106], w: 45 }] } }],
    VFR_POINTS: [{ match: { id: 'CP-1' }, set: { name: 'Midpoint of Cheongdam Bridge (TEST)' } }],
  },
  add: { VFR_POINTS: [{ id: 'RKTEST-Q', ident: 'Q', name: 'Test Point', apt: 'RKSS', lat: 37.6, lon: 126.9, unit: '김포 TWR', freq: '118.1' }] },
  remove: {},
  replace: { UA_AREAS: [
    { id: 'UA-90', name: 'Testfield', alt: '500 ft AGL/SFC', poly: [[37.0, 127.0], [37.0, 127.05], [36.97, 127.05], [36.97, 127.0]] },
    { id: 'UA-91', name: 'Testcircle', alt: '500 ft AGL/SFC', circle: { c: [36.5, 127.5], r: 1 }, poly: [[36.52, 127.5], [36.5, 127.52], [36.48, 127.5], [36.5, 127.48]] },
  ] },
  status: { ad: 'ok 18/18', enr12: 'ok 48', enr55: 'ok 48' },
};

// mode: 'ok' | '404' | 'bad' | 'old' — aip-data 만 받는다(나머지는 끊는다)
const MOCK = (mode, body) => `(() => {
  const mode = ${JSON.stringify(mode)}, body = ${JSON.stringify(body)};
  window.__aipHits = 0;
  window.fetch = (u) => {
    u = String(u);
    if (!(u.includes('raw.githubusercontent.com') && u.includes('aip-data/aip.json'))) return Promise.reject(new Error('blocked'));
    window.__aipHits++;
    if (mode === '404') return Promise.resolve({ ok: false, status: 404, json: async () => { throw new Error('x'); } });
    if (mode === 'bad') return Promise.resolve({ ok: true, status: 200, json: async () => ({ format: 1, published: '2026-12-30', patches: {} }) });
    if (mode === 'old') return Promise.resolve({ ok: true, status: 200, json: async () => Object.assign({}, body, { published: '2026-10-28',
      patches: { AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { twr: '999.9' } }] } }) });
    return Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) });
  };
})()`;

export async function run(page, t) {
  // ── 자료 꼴 ────────────────────────────────────────────────────────
  const d = await page.evaluate(() => {
    const ids = new Set(VFR_POINTS.map(p => p.id));
    const badPt = VFR_POINTS.filter(p => !(p.id && Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat > 32 && p.lat < 39.5 && p.lon > 124 && p.lon < 132));
    const badCor = VFR_CORRIDORS.filter(c => !(c.via || []).every(v => ids.has(v)) || vfrCorridorPts(c).length < 2);
    const badUa = UA_AREAS.filter(a => !(/^UA-\d+$/.test(a.id) && a.name && typeof a.alt === 'string' && Array.isArray(a.poly) && a.poly.length >= 3 &&
      a.poly.every(q => Array.isArray(q) && q.length === 2 && q[0] > 32 && q[0] < 39.5 && q[1] > 124 && q[1] < 132)));
    const cp1 = VFR_POINTS.find(p => p.id === 'CP-1'), ny = VFR_POINTS.filter(p => p.apt === 'RKNY');
    // 비행장마다 — 지점이 그 비행장 둘레(25NM 안)에 있다(옮겨 적다 틀린 도 · 분을 잡는다)
    const far = VFR_POINTS.filter(p => p.apt).filter(p => {
      const a = AIRPORTS_KR.find(x => x.icao === p.apt);
      return !a || distance(a.lat, a.lon, p.lat, p.lon) > 25;
    }).map(p => p.id);
    const per = {}; VFR_POINTS.forEach(p => { if (p.apt) per[p.apt] = (per[p.apt] || 0) + 1; });
    // 김포 지점은 인천 표와 같은 자리 — same 이 가리키는 지점이 있고 좌표가 같다
    const ss = VFR_POINTS.filter(p => p.apt === 'RKSS');
    const ssSame = ss.every(p => { const q = VFR_POINTS.find(x => x.id === p.same); return q && q.lat === p.lat && q.lon === p.lon; });
    const ps = VFR_POINTS.find(p => p.id === 'RKPS-F');
    return { far, per, ssSame, psF: ps && [ps.lon.toFixed(4), /고쳐/.test(ps.note || '')],
             noteBad: VFR_APT_NOTE.filter(n => per[n.apt] || !AIRPORTS_KR.some(a => a.icao === n.apt)).map(n => n.apt),
             n: VFR_POINTS.length, uniq: ids.size, badPt: badPt.length, badCor: badCor.map(c => c.id), nCor: VFR_CORRIDORS.length,
             nUa: UA_AREAS.length, badUa: badUa.map(a => a.id), cp1: cp1 && [cp1.lat.toFixed(4), cp1.lon.toFixed(4), cp1.freq],
             ny: ny.map(p => p.ident).join(','), hg: VFR_CORRIDORS.some(c => /한강/.test(c.name)),
             ua9: (UA_AREAS.find(a => a.id === 'UA-9') || {}).poly };
  });
  t.ok(d.n >= 90 && d.uniq === d.n && d.badPt === 0, `VFR 보고지점 ${d.n}곳 — id 가 겹치지 않고 좌표가 국내 범위`);
  t.ok(d.nCor >= 7 && d.badCor.length === 0 && d.hg, `VFR 회랑 ${d.nCor}개(한강 회랑 포함) — 모든 경유 지점이 VFR_POINTS 에 있다 ${d.badCor.join(',')}`);
  t.ok(d.nUa >= 40 && d.badUa.length === 0, `UA 비행구역 ${d.nUa}곳 — {id:'UA-n', name, alt, poly:[[lat,lon]…]} 꼴 ${d.badUa.join(',')}`);
  t.eq(JSON.stringify(d.cp1), JSON.stringify(['37.5261', '127.0642', '125.3']), 'CP-1(청담대교) 좌표 · MCRC 호출 주파수(ENR 1.2)');
  t.eq(d.ny, 'N,W,P,E,K,D,C,I,G', '양양 VFR 보고지점 9곳(AD 2 표)');
  const want = { RKSI: 19, RKSS: 9, RKNY: 9, RKNW: 4, RKTU: 10, RKTL: 9, RKTH: 5, RKPU: 5, RKPK: 9, RKPS: 9, RKJY: 5, RKJB: 5, RKPC: 12, RKPD: 5, RKJJ: 11, RKSM: 10 };
  t.eq(JSON.stringify(d.per), JSON.stringify(want), '비행장 16곳의 AD 2 TEXT 보고지점(표 · 글 · 그림 · 방사선 거리)');
  t.ok(d.far.length === 0, `비행장 보고지점은 모두 그 비행장 25NM 안 ${d.far.join(',')}`);
  t.ok(d.ssSame, '김포 보고지점은 인천 표의 같은 이름 지점과 좌표가 같다(same)');
  t.ok(d.psF && d.psF[0] === '127.9697' && d.psF[1], `사천 F — AIP 표의 경도 오기(128°)를 방사선 · 거리대로 127°58'로 고치고 적어 둔다 (${d.psF})`);
  t.eq(d.noteBad.length, 0, `지도에 없는 비행장 알림(대구 · 군산)은 보고지점이 없는 곳만 ${d.noteBad}`);
  t.ok(d.ua9 && d.ua9.length === 4 && d.ua9[0][0] === 37.502778, 'UA-9 양평은 AIP 경계 네 점 그대로');

  // ── 광주 — 방사선 · 거리로 셈한 근사 위치 ───────────────────────────
  const jj = await page.evaluate(() => {
    const kwa = ENR_VORS.find(v => v.id === 'KWA');
    const pts = VFR_POINTS.filter(p => p.apt === 'RKJJ');
    // pos 'R 331 KWA/D2.2' 를 다시 셈해(자편차 8°W) 적힌 좌표와 견준다
    const off = pts.map(p => {
      const m = String(p.pos).match(/^R (\d{3}) KWA\/D([\d.]+)$/);
      if (!m) return 99;
      const q = destPoint(kwa.lat, kwa.lon, +m[1] - 8, +m[2]);
      return distance(q[0] != null ? q[0] : q.lat, q[1] != null ? q[1] : q.lon, p.lat, p.lon);
    });
    const e = pts.find(p => p.id === 'RKJJ-E');
    const pop = vfrPopupHtml(e), icon = _vfrIcon(e, true).options.html;
    // 북쪽 7.5NM 에서 남쪽으로 — 헬기는 헬기 경로점, 고정익은 제트기 진입점
    const k0 = _vfrKind;
    const lat = 35.12639 + 7.5 / 60, lon = 126.80889;
    _vfrKind = () => 'heli'; const h = vfrGuideCalc(lat, lon, 180, 90);
    _vfrKind = () => 'fixed'; const f = vfrGuideCalc(lat, lon, 180, 90);
    _vfrKind = k0;
    return { n: pts.length, allApprox: pts.every(p => p.approx === 1), off: Math.max(...off), pop, icon,
             h: h && h.point, f: f && f.point, hTxt: vfrGuideText(h), heliAlt: vfrAltFor(VFR_POINTS.find(p => p.id === 'RKJJ-JANGSUNG'), 'heli') };
  });
  t.ok(jj.n === 11 && jj.allApprox, `광주 보고지점 ${jj.n}곳 — 모두 근사(approx) 표시`);
  t.ok(jj.off < 0.05, `적힌 좌표는 KWA 방사선 · 거리(자편차 8°W)로 다시 셈한 값과 같다 (최대 ${jj.off.toFixed(3)} NM)`);
  t.ok(/≈ 근사 위치/.test(jj.pop) && /R 234 KWA\/D6\.4/.test(jj.pop) && /차트로 확인/.test(jj.pop) && /▲ ≈E/.test(jj.pop), '팝업 — 근사 위치 · 셈한 근거 · 차트 확인');
  t.ok(/stroke-dasharray/.test(jj.icon) && />≈E</.test(jj.icon), '지도 기호 — 점선 삼각형 · 이름 앞 ≈');
  t.ok(jj.h && /^RKJJ-[A-E]$/.test(jj.h.id) && jj.h.approx && /2 000 ft 이하/.test(jj.h.alt), `헬기는 헬기 경로점으로 안내 (${jj.h && jj.h.id} ${jj.h && jj.h.alt})`);
  t.ok(jj.f && !/^RKJJ-[A-E]$/.test(jj.f.id) && /ft/.test(jj.f.alt), `고정익은 제트기 진입점으로 안내 (${jj.f && jj.f.id} ${jj.f && jj.f.alt})`);
  t.ok(/다음 보고지점 ≈/.test(jj.hTxt) && jj.heliAlt === '', `안내 글에 ≈ · 제트기 진입점은 헬기 고도가 없다 (${jj.hTxt})`);

  // ── 서울(RKSM) — AD 2.22 그림의 SOL 방사선 · 거리(KSM VOR/DME 자리 · 자편차 8°W 로 셈한 근사) ──
  const sm = await page.evaluate(() => {
    const ksm = [37 + 26 / 60 + 54.3 / 3600, 127 + 6 / 60 + 41.6 / 3600];
    const pts = VFR_POINTS.filter(p => p.apt === 'RKSM');
    const off = pts.map(p => {
      const m = String(p.pos).match(/^R (\d{3}) SOL\/D([\d.]+)$/);
      if (!m) return 99;
      const q = destPoint(ksm[0], ksm[1], +m[1] - 8, +m[2]);
      return distance(q[0], q[1], p.lat, p.lon);
    });
    const heli = pts.filter(p => vfrAltFor(p, 'heli')).map(p => p.ident).join(','), fixed = pts.filter(p => vfrAltFor(p, 'fixed')).map(p => p.ident).join(',');
    const ctr = AIRSPACE_DB.find(a => a.id === 'CZ_서울_5');
    const far = pts.filter(p => distance(ctr.circle.c[0], ctr.circle.c[1], p.lat, p.lon) > 11).map(p => p.ident);
    const d = pts.find(p => p.id === 'RKSM-D');
    return { n: pts.length, allApprox: pts.every(p => p.approx === 1), off: Math.max(...off), heli, fixed, far,
             pop: vfrPopupHtml(d), noNote: !VFR_APT_NOTE.some(n => n.apt === 'RKSM') };
  });
  t.ok(sm.n === 10 && sm.allApprox && sm.noNote, `서울 보고지점 ${sm.n}곳 — 모두 근사(approx) · '지도에 없는 곳' 알림은 걷었다`);
  t.ok(sm.off < 0.05, `적힌 좌표는 SOL 방사선 · 거리(KSM 자리 · 8°W)로 다시 셈한 값과 같다 (최대 ${sm.off.toFixed(3)} NM)`);
  t.ok(sm.heli === 'A,D,J,C,B,SOUTH' && sm.fixed === 'E,F,H,O', `헬기 A · B · C · D · J · SOUTH · 고정익 E · F · H · O (${sm.heli} / ${sm.fixed})`);
  t.eq(sm.far.length, 0, `모두 서울 관제권 둘레(중심 11 NM 안) ${sm.far.join(',')}`);
  t.ok(/≈ 근사 위치/.test(sm.pop) && /R 293 SOL\/D3\.6/.test(sm.pop) && /헌릉로/.test(sm.pop) && /서울 TWR 126\.2/.test(sm.pop), '팝업 — 근사 위치 · 근거(SOL) · 절차 · 교신');

  // ── 지도 레이어 ────────────────────────────────────────────────────
  const ly = await page.evaluate(() => {
    leafMap.setView([37.53, 126.95], 11, { animate: false });
    vfrToggle(true);
    const cnt = () => { let m = 0, l = 0; if (_vfrGroup) _vfrGroup.eachLayer(x => { if (x._vfr) m++; if (x._vfrCor) l++; }); return { m, l }; };
    const on = cnt();
    const pop = vfrPopupHtml(VFR_POINTS.find(p => p.id === 'RKNY-E'));
    const popK = vfrPopupHtml(VFR_POINTS.find(p => p.id === 'RKSI-K'));
    const row = _lyPanelRows();
    vfrToggle(false);
    const off = { grp: !!_vfrGroup, saved: localStorage.getItem('vfrOn') };
    vfrToggle(true);
    leafMap.setView([37.53, 126.95], 6, { animate: false }); leafMap.fire('zoomend');
    const far = !!_vfrGroup;
    leafMap.setView([37.53, 126.95], 11, { animate: false }); leafMap.fire('zoomend');
    return { on, pop, popK, row: /VFR 보고지점 · 회랑/.test(row) && /vfrSetAll\(true\)/.test(row) && !/김포 RKSS/.test(row), off, far, back: !!_vfrGroup,
             yp1: (() => { let n = 0; _vfrGroup.eachLayer(x => { if (x._vfr && x._vfr.id === 'YP-1') n++; }); return n; })() };
  });
  t.ok(ly.on.m >= 90 && ly.on.l >= 7, `레이어를 켜면 보고지점 ${ly.on.m}개 · 회랑 ${ly.on.l}개를 그린다`);
  t.eq(ly.yp1, 0, '같은 자리의 다른 이름(YP-1 = CP-1)은 한 번만 그린다');
  t.ok(/Naksan beach/.test(ly.pop) && /양양 TWR 118\.85/.test(ly.pop) && /D→/.test(ly.pop), '보고지점 팝업 — 지물 이름 · 호출 기관 · 주파수 · D→');
  t.ok(/R 347 YAG\/D3\.4/.test(ly.pop) && /AIP AD 2 RKNY/.test(ly.pop), '팝업 — AIP 의 위치(방사선 · 거리)와 출처');
  t.ok(/= RKSS-K/.test(ly.popK) && /인천 TWR 118\.2 · 김포 TWR 118\.1/.test(ly.popK) && /RKSS-K: 고도 At or above 2 000 ft · 고정익 출발/.test(ly.popK),
    '같은 자리(인천 K = 김포 K) — 두 관제탑 · 김포 쪽 고도 · 덧붙임을 함께');
  t.ok(ly.row, 'INFO 창 \'기타\' 에 VFR 보고지점 · 회랑 묶음(처음엔 접힘)');
  t.ok(!ly.off.grp && ly.off.saved === '0', '끄면 걷히고 기기에 남는다');
  t.ok(!ly.far && ly.back, '멀리서(줌 8 미만)는 그리지 않고, 다가가면 다시');

  // ── 비행장마다 켜고 끄기(INFO 창) ──────────────────────────────────
  const gp = await page.evaluate(() => {
    leafMap.setView([37.5, 126.7], 11, { animate: false });
    vfrSetAll(true);
    const ids = () => { const r = []; if (_vfrGroup) _vfrGroup.eachLayer(x => { if (x._vfr) r.push(x._vfr.id); }); return r; };
    const cor = () => { let n = 0; if (_vfrGroup) _vfrGroup.eachLayer(x => { if (x._vfrCor) n++; }); return n; };
    _aspcOpen.vfrpts = true;
    const open = _lyPanelRows();
    const box = document.createElement('div'); box.innerHTML = open;
    const rows = [...box.querySelectorAll('input[data-onchange^="vfrGrpToggle("]')].map(i => i.getAttribute('data-onchange'));
    const all = ids();
    vfrGrpToggle('RKSI', false);                   // 인천을 끄면 같은 자리의 김포 이름으로 그린다
    const noSi = ids(), corA = cor();
    vfrGrpToggle('ENR', false);                    // ENR 1.2 를 끄면 회랑도 걷힌다
    const noEnr = ids(), corB = cor(), hide = localStorage.getItem('vfrHide');
    const box2 = document.createElement('div'); box2.innerHTML = _lyPanelRows();
    const siBox = box2.querySelector(`input[data-onchange^="vfrGrpToggle('RKSI'"]`);
    vfrSetAll(false);
    const offAll = { grp: !!_vfrGroup, on: localStorage.getItem('vfrOn') };
    vfrGrpToggle('RKNY', true);                    // 다 꺼진 때 하나를 켜면 그것만
    const only = ids(), onlyOn = vfrLayerOn;
    vfrGrpToggle('RKNY', false);                   // 마지막 하나를 끄면 전체 끔
    const last = { on: vfrLayerOn, hide: localStorage.getItem('vfrHide') };
    vfrSetAll(true);
    _aspcOpen.vfrpts = false;
    return {
      rows: rows.length, rkss: rows.some(r => r === "vfrGrpToggle('RKSS',this.checked)"), enrRow: /ENR 1\.2 — P73 · 한강 회랑 · 수색/.test(open),
      ssSub: /김포 RKSS <span class="aspc-sub">9곳 · 김포 TWR 118\.1/.test(open) && /AIP AD 2 비행장 16곳 · ENR 1\.2/.test(open), miss: !/성남 RKSM —/.test(open) && /대구 RKTN/.test(open) && !/광주 RKJJ —/.test(open),
      jjSub: /광주 RKJJ <span class="aspc-sub">11곳\(≈ 근사\)/.test(open) && /성남 RKSM <span class="aspc-sub">10곳\(≈ 근사\) · 서울 TWR 126\.2/.test(open),
      dupK: all.filter(x => x === 'RKSI-K' || x === 'RKSS-K').join(','), siOff: noSi.includes('RKSS-K') && !noSi.some(x => x.startsWith('RKSI-')),
      corA, corB, enrGone: !noEnr.some(x => /^(CP|YP|JP|SP)-/.test(x)), hide, siBox: siBox && siBox.checked,
      offAll, only: [...new Set(only.map(x => x.split('-')[0]))].join(','), onlyOn, last, back: ids().length === all.length,
    };
  });
  t.ok(gp.rows === 17 && gp.rkss && gp.enrRow && gp.ssSub && gp.jjSub, `펼치면 비행장 16곳 · ENR 1.2 한 줄씩(${gp.rows}줄) — 지점 수 · 관제탑 주파수`);
  t.ok(gp.miss, '지도에 없는 곳(대구 · 군산은 보고지점 없음)을 알린다 — 광주 · 서울은 근사로 그린다');
  t.eq(gp.dupK, 'RKSI-K', '인천 · 김포가 둘 다 켜져 있으면 같은 자리는 한 번(인천 이름)');
  t.ok(gp.siOff && gp.corA >= 7, '인천을 끄면 김포 이름으로 그리고, 회랑은 그대로');
  t.ok(gp.corB === 0 && gp.enrGone && gp.siBox === false, 'ENR 1.2 를 끄면 CP · YP · JP · SP 와 회랑이 걷힌다');
  t.eq(gp.hide, JSON.stringify(['RKSI', 'ENR']), '끈 비행장은 기기에 남는다(vfrHide)');
  t.ok(!gp.offAll.grp && gp.offAll.on === '0', '\'해제\' — 전체를 끈다');
  t.ok(gp.only === 'RKNY' && gp.onlyOn, `다 꺼진 때 한 비행장을 켜면 그것만 (${gp.only})`);
  t.ok(gp.last.on === false && gp.last.hide === '[]', '마지막 하나를 끄면 전체 끔(다음에 켜면 모두)');
  t.ok(gp.back, '\'모두\' — 다시 모두 보인다');

  // ── 통합 검색 ─────────────────────────────────────────────────────
  const se = await page.evaluate(() => {
    _idIdx = null;
    const a = identSearch('CP-12', 3)[0], b = identSearch('NAKSAN', 3)[0], r = identResolve('RKNY-K');
    const html = identSuggestHtml('CP-1');
    return { a: a && [a.kind, a.ident], b: b && [b.kind, b.ident], r: r && r.kind, html: /VFR 보고지점/.test(html) };
  });
  t.eq(JSON.stringify(se.a), JSON.stringify(['vrp', 'CP-12']), 'CP-12 를 치면 VFR 보고지점으로 찾는다');
  t.eq(JSON.stringify(se.b), JSON.stringify(['vrp', 'RKNY-E']), '지물 이름(Naksan)으로도 찾는다');
  t.ok(se.r === 'vrp' && se.html, 'Enter 로 바로 넣기 · 후보 목록에 \'VFR 보고지점\' 표시');

  // ── 관제권 진입 전 안내 ─────────────────────────────────────────────
  const g = await page.evaluate(() => {
    // 양양 관제권(5NM) 서쪽 8NM 에서 동쪽으로 90kt — 2분 뒤 관제권. 앞쪽 가장 가까운 지점은 N(4.7NM)
    const r1 = vfrGuideCalc(38.0614, 128.50, 90, 90);
    const r2 = vfrGuideCalc(38.0614, 128.50, 270, 90);          // 반대로 — 안내 없음
    const r3 = vfrGuideCalc(38.0614, 128.67, 90, 90);           // 이미 관제권 안 — 안내 없음
    const r4 = vfrGuideCalc(38.0614, 128.50, 90, 0);            // 멈춰 있음
    // 김포 — AD 2 그림의 김포 보고지점으로(인천을 지도에서 꺼 두어도 안내는 그대로)
    vfrGrpToggle('RKSS', false);
    const r5 = vfrGuideCalc(37.40, 126.62, 45, 120);
    vfrSetAll(true);
    // 서울(RKSM) — 남서쪽에서 들어오면 헬기는 헬기 보고지점(SOL 방사선 · 거리로 셈한 ≈)으로, 고정익은 E · F · H · O 로
    const k6 = _vfrKind;
    _vfrKind = () => 'heli'; const r6 = vfrGuideCalc(37.38, 127.00, 50, 120);
    _vfrKind = () => 'fixed'; const r6f = vfrGuideCalc(37.38, 127.00, 50, 120);
    _vfrKind = k6;
    // 날 때 — 토스트 한 번 · 상태 칩
    const toasts = []; const ot = uiToast; uiToast = (m) => { toasts.push(m); };
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, running: S.running };
    const gs0 = _flGsKt;
    try {
      S.lat = 38.0614; S.lon = 128.50; S.hdg = 90; S.running = true;
      _flGsKt = () => 90;
      vfrGuideTick(); vfrGuideTick();
    } finally { _flGsKt = gs0; }
    const chip = appCollect('status:chips').join('');
    uiToast = ot;
    Object.assign(S, keep); vfrGuideTick();
    return { r1, r2, r3, r4, r5: r5 && { icao: r5.icao, pt: r5.point && r5.point.id, freq: r5.freq },
             r6: r6 && { icao: r6.icao, pt: r6.point && r6.point.id, alt: r6.point && r6.point.alt, approx: r6.point && r6.point.approx },
             r6f: r6f && { pt: r6f.point && r6f.point.id, alt: r6f.point && r6f.point.alt }, toasts, chip, txt: vfrGuideText(r1), after: vfrGuide };
  });
  t.ok(g.r1 && g.r1.icao === 'RKNY' && g.r1.inMin === 2, `관제권 2분 앞을 알아챈다 (${g.r1 && g.r1.ctr})`);
  t.ok(g.r1 && g.r1.point && g.r1.point.ident === 'N', `가는 쪽(±70°)의 가장 가까운 보고지점 — N (${g.r1 && g.r1.point && g.r1.point.ident})`);
  t.ok(g.r1 && g.r1.unit === '양양 TWR' && g.r1.freq === '118.85', `호출 주파수 — ${g.r1 && g.r1.unit} ${g.r1 && g.r1.freq}`);
  t.ok(!g.r2 && !g.r3 && !g.r4, '멀어지거나 · 이미 안이거나 · 멈춰 있으면 안내하지 않는다');
  t.ok(g.r5 && g.r5.icao === 'RKSS' && /^RKSS-/.test(g.r5.pt), `김포 관제권 — 김포 보고지점으로 (${g.r5 && g.r5.icao} → ${g.r5 && g.r5.pt})`);
  t.ok(g.r6 && g.r6.icao === 'RKSM' && /^RKSM-(A|B|C|D|J|SOUTH)$/.test(g.r6.pt) && g.r6.approx && /^1 [05]00 ft$/.test(g.r6.alt),
    `서울 관제권 — 헬기는 헬기 보고지점으로 (${g.r6 && g.r6.icao} → ${g.r6 && g.r6.pt} ${g.r6 && g.r6.alt})`);
  t.ok(g.r6f && /^RKSM-[EFHO]$/.test(g.r6f.pt) && /^3 [05]00 ft$/.test(g.r6f.alt), `고정익은 E · F · H · O 로 (${g.r6f && g.r6f.pt} ${g.r6f && g.r6f.alt})`);
  t.ok(g.toasts.length === 1 && /양양\(RKNY\) 관제권 2분 앞/.test(g.toasts[0]) && /다음 보고지점 N /.test(g.toasts[0]) && /118\.85/.test(g.toasts[0]),
    `토스트는 한 번만 — ${g.toasts[0] || '(없음)'}`);
  t.ok(/🧭 N /.test(g.chip) && /vfrGuideTap/.test(g.chip), '상태 칩에 다음 보고지점 · 주파수(누르면 메모)');
  t.ok(!g.after, '안내 조건이 끝나면 칩도 사라진다');

  // ── eAIP 자동 갱신(aip.json) ──────────────────────────────────────
  await page.evaluate(m => eval(m), MOCK('ok', AIP));
  const up = await page.evaluate(async () => {
    const ss = AIRFIELD_INFO.find(a => a.code === 'SS'), rw = RUNWAYS.find(r => r.apt === 'RKSS');
    const before = { rwy: ss.rwy, asof: dataValidity().sets.find(s => s.file === 'airfield-info') };
    await aipUpdFetch(true);
    _idIdx = null;
    const v = dataValidity().sets;
    setSolo('cdu'); switchMode('DATAV');
    return {
      before, rwy: ss.rwy, twr: ss.twr, rwN: rw.rwys.length, rwId: rw.rwys[0].id,
      ua: UA_AREAS.map(a => a.id).join(','), cp1: VFR_POINTS.find(p => p.id === 'CP-1').name,
      added: !!VFR_POINTS.find(p => p.id === 'RKTEST-Q'), found: (identResolve('RKTEST-Q') || {}).kind,
      asof: v.find(s => s.file === 'airfield-info'), rwyAsof: v.find(s => s.file === 'runways').asOf,
      uaAsof: v.find(s => s.file === 'ua-areas').asOf,
      saved: !!localStorage.getItem('aipUpd'), scr: document.getElementById('mainContentArea').innerText,
      hits: window.__aipHits,
    };
  });
  t.ok(up.before.asof.warn && /지남/.test(up.before.asof.note), `받기 전 — 2022-01 자료라 '지남' 경고 (${up.before.asof.note})`);
  t.ok(up.rwy === '14L-32R / 14R-32L' && up.twr === '118.1, 118.05, 240.9', `aip.json 이 주파수 · 활주로를 고친다 (${up.rwy})`);
  t.ok(up.rwN === 1 && up.rwId === '14L/32R', '활주로 좌표(RUNWAYS)도 AIP 시단 좌표로');
  t.eq(up.ua, 'UA-90,UA-91', 'UA_AREAS 는 받은 판으로 통째로 바뀐다(replace)');
  t.ok(/TEST/.test(up.cp1) && up.added && up.found === 'vrp', 'VFR 보고지점 — 있는 것은 고치고 · 없는 것은 더하고 · 바로 검색된다');
  t.ok(up.asof.asOf === '2026-11-25' && !up.asof.warn && up.rwyAsof === '2026-11-25' && up.uaAsof === '2026-11-25',
    `자료 유효기간 화면의 기준일이 AIRAC 판으로 (${up.asof.asOf} · ${up.asof.src})`);
  t.ok(up.saved && /eAIP 자동 갱신 AIRAC 2026-11-25 판/.test(up.scr) && /다음 판 2026-12-23/.test(up.scr), '받은 판 · 다음 판을 자료 화면에 보이고 기기에 둔다');

  // 손으로 고친 data/updates.json 이 eAIP 위에 얹힌다
  const ov = await page.evaluate(() => {
    const ss = AIRFIELD_INFO.find(a => a.code === 'SS');
    dataUpd = { format: 1, published: '2026-12-01', asOf: {}, patches: { AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { twr: '118.15' } }] }, add: {}, remove: {} };
    aipUpdApply(aipUpd);
    const r = ss.twr;
    dataUpd = null; aipUpdApply(aipUpd);
    return { r, back: ss.twr };
  });
  t.ok(ov.r === '118.15' && ov.back === '118.1, 118.05, 240.9', '손으로 고친 갱신(updates.json)이 eAIP 자동 갱신보다 이긴다');

  // 못 받거나 · 이상하거나 · 옛 판이면 앞 자료를 덮지 않는다
  for (const mode of ['404', 'bad', 'old']) {
    await page.evaluate(m => eval(m), MOCK(mode, AIP));
    const r = await page.evaluate(async () => {
      const keep = localStorage.getItem('aipUpd');
      const toasts = []; const ot = uiToast; uiToast = (m, k) => { toasts.push([m, k]); };
      const u = await aipUpdFetch(true);
      uiToast = ot;
      return { u, same: localStorage.getItem('aipUpd') === keep, pub: aipUpd && aipUpd.published,
               twr: AIRFIELD_INFO.find(a => a.code === 'SS').twr, toast: toasts[0], hits: window.__aipHits };
    });
    // 못 받으면(404) 이 저장소 → 개발판(Map) 두 곳을 차례로 본다(js/00-app.js relayFetch). 받아졌으면 한 번.
    t.ok(r.hits === (mode === '404' ? 2 : 1) && r.u === null && r.same && r.pub === '2026-11-25' && r.twr === '118.1, 118.05, 240.9' && r.toast && r.toast[1] === 'warn',
      `${mode === '404' ? '못 받으면' : mode === 'bad' ? '꼴이 이상하면' : '옛 판이면'} 앞 자료를 그대로 쓰고 알린다`);
  }

  // 다시 켜도(새로 불러도) 기기에 받아 둔 eAIP 자료가 먼저 적용된다
  const boot = await page.evaluate(() => {
    const rec = JSON.parse(localStorage.getItem('aipUpd'));
    const ok = aipUpdValid(rec.u) && !aipUpdValid({ format: 1, published: 'x', patches: { AIRFIELD_INFO: [{}] } }) && !aipUpdValid(null);
    localStorage.removeItem('aipUpd');
    return ok;
  });
  t.ok(boot, '받아 둔 것이 쓸 만한지 따진다(판 날짜 · 비행장 갱신이 있어야)');

  // 공역 갱신(ENR 5.1) — 원 ↔ 다각형이 바뀌면 옛 모양을 걷고, 지운 구역은 빼고, 새 구역은 더한다
  const asp = await page.evaluate(() => {
    const keep = JSON.parse(JSON.stringify(AIRSPACE_DB));
    AIRSPACE_DB.push({ id: 'RA_T1', grp: '제한구역(R)', name: 'T1', alt: '1 000 ft/GND', circle: { c: [36, 127], r: 1 } },
                     { id: 'RA_T2', grp: '제한구역(R)', name: 'T2', alt: '1 000 ft/GND', poly: [[36, 127], [36, 127.1], [36.1, 127.1]] });
    const n = dataUpdApply({ format: 1, patches: { AIRSPACE_DB: [
        { match: { id: 'RA_T1' }, set: { alt: 'FL 150/GND', poly: [[36, 127], [36, 127.2], [36.2, 127.2]] } },
        { match: { id: 'RA_T2' }, set: { circle: { c: [36, 127], r: 2 } } }] },
      add: { AIRSPACE_DB: [{ id: 'DA_T3', grp: '위험구역(D)', name: 'T3', alt: 'UNL/SFC', circle: { c: [36, 128], r: 1 } }] },
      remove: { AIRSPACE_DB: [{ id: 'RA_T2' }] } });
    const t1 = AIRSPACE_DB.find(a => a.id === 'RA_T1'), t2 = AIRSPACE_DB.find(a => a.id === 'RA_T2'), t3 = AIRSPACE_DB.find(a => a.id === 'DA_T3');
    const out = { n, t1: [!!t1.poly, !!t1.circle, t1.alt], t2: !!t2, t3: !!t3,
                  r80: AIRSPACE_DB.some(a => a.id === 'RA_R80'), d72: AIRSPACE_DB.some(a => a.id === 'DA_D72'), gk: AIRSPACE_DB.some(a => a.id === 'CZ_강릉_5') };
    AIRSPACE_DB.splice(0, AIRSPACE_DB.length, ...keep);
    return out;
  });
  t.ok(asp.t1[0] && !asp.t1[1] && asp.t1[2] === 'FL 150/GND', '공역 갱신 — 원이 다각형으로 바뀌면 원을 걷는다');
  t.ok(!asp.t2 && asp.t3, '공역 갱신 — 지운 구역은 빼고 새 구역은 더한다');
  t.ok(!asp.r80 && asp.d72 && asp.gk, '내장 공역 — AIRAC 2026-11-25 대조(R80 지움 · D72 · 강릉 관제권)');

  // 바뀜 감시 — 그림에서 옮긴 보고지점 · ENR 4.4 의 지문이 내장 때와 다르면 '다시 확인'
  const wt = await page.evaluate(() => {
    const keep = aipUpd;
    aipUpd = { format: 1, published: '2026-12-23', patches: {}, watch: { fig: { RKSS: AIP_WATCH_BASE.fig.RKSS, RKTH: 'zzzzzzzzzzzz', RKXX: 'q' }, enr44: 'yyyyyyyyyyyy' } };
    const diff = aipWatchDiff(), V = dataValidity();
    const vfr = V.sets.find(x => x.file === 'vfr-points'), enr = V.sets.find(x => x.file === 'enr-routes'), asp = V.sets.find(x => x.file === 'airspace');
    switchMode('DATAV');
    const scr = document.getElementById('cdu-content') ? document.getElementById('cdu-content').innerText : document.body.innerText;
    aipUpd = { format: 1, published: '2026-11-25', patches: {}, watch: { fig: AIP_WATCH_BASE.fig, enr44: AIP_WATCH_BASE.enr44 } };
    const same = aipWatchDiff().length;
    aipUpd = keep; switchMode('HOME');
    return { keys: diff.map(x => x.key), vfr: [vfr.warn, vfr.note], enr: [enr.warn, enr.note], asp: asp.warn, scr: /RKTH AD 2 그림이 바뀌었습니다/.test(scr), same };
  });
  t.eq(wt.keys.join(','), 'RKTH,ENR 4.4', '바뀜 감시 — 지문이 다른 것만(모르는 비행장은 보지 않는다)');
  t.ok(wt.vfr[0] && /RKTH 다시 확인/.test(wt.vfr[1]) && wt.enr[0] && /ENR 4\.4/.test(wt.enr[1]), `자료 기준일 화면에 '다시 확인' (${wt.vfr[1]})`);
  t.ok(!wt.asp, '공역은 2026-11 대조 — 경고 없음');
  t.ok(wt.scr, 'DATA 화면에 바뀐 곳을 적는다');
  t.eq(wt.same, 0, '같은 지문이면 조용하다');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
