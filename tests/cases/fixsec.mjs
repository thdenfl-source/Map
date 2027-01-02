// 개선30 보안·화면 — 점검에서 찾은 문제를 고친 것을 지킨다
//   1. 링크 · QR · 파일로 들어온 자료 다듬기 · 화면 글 속 호출(data-onclick) 허용 목록
//   2. 공유 포인트 폴더의 기호 · 색   3. 팀 위치 값 거르기   4. 팀 공유를 저절로 다시 켜지 않음 · 지도 칩 · 팀 바꾸기 확인
//   5. 팀원 표지를 다시 만들지 않음(설명창 유지)   7. 개발판(/Map/)과 저장소 나누기   8. 차트 보기 메모리
//   9. 누르는 자리 44px   10. 대비   11. 조사(을(를))   6. 처리방침 · 약관
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { ROOT, buildEnv, openAppHttp } from '../lib/env.mjs';
export const name = '개선30 보안·화면';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// 소스에서 화면 글 속 호출이 부르는 함수 이름을 모두 모은다(템플릿 글 · cduFooter · 설명창 단추 onclick 칸 포함)
function inlineNamesFromSource() {
  const files = ['index.html', ...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js').map(f => 'js/' + f)];
  const names = new Map();
  const add = (code, f) => {
    const s = String(code).replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/\$\{[^}]*\}/g, '0');
    for (const m of s.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (m[1] === 'stopPropagation') continue;          // event.stopPropagation() 은 따로 알아듣는다
      if (!names.has(m[1])) names.set(m[1], f);
    }
  };
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/data-on(?:click|change)=\\?"((?:[^"\\]|\\.)*?)\\?"/g)) add(m[1], f);
    for (const m of src.matchAll(/\bonclick:\s*([`'])((?:(?!\1)[^\\]|\\.)*)\1/g)) add(m[2], f);         // { onclick: `fn(…)` }
    for (const m of src.matchAll(/cduFooter\(([^)]*\)[^)]*)\)/g)) { const q = m[1].match(/["'`]([A-Za-z_$][\w$]*\([^"'`]*\))["'`]/g); if (q) q.forEach(x => add(x.slice(1, -1), f)); }
    for (const m of src.matchAll(/_aspcGrpHead\([^;]*\);/g)) for (const q of m[0].matchAll(/[`']([A-Za-z_$][\w$]*\((?:[^`']|'[^']*')*\))[`']/g)) add(q[1], f);
  }
  return names;
}

export async function run(page, t) {
  // ══ 1-a. 화면 글 속 호출 — 허용 목록 ═══════════════════════════════
  const src = [...inlineNamesFromSource().entries()];
  const ih = await page.evaluate((names) => {
    const bad = names.filter(([n]) => typeof inlineResolve(n) !== 'function').map(([n, f]) => `${n}(${f})`);
    window.__pwn = 0; window.__pwnFn = () => { window.__pwn = 1; };
    const el = document.createElement('span');
    el.setAttribute('data-onclick', "__pwnFn(); backupApply(null); teamLeave(); _teamOn()");
    document.body.appendChild(el); el.click(); el.remove();
    return { bad, pwn: window.__pwn, blocked: ['__pwnFn', 'backupApply', '_teamOn', 'fplCheckSharedHash', 'localStorage', 'eval', 'Function', 'setTimeout']
      .filter(n => inlineResolve(n) !== null), oneList: typeof INLINE_FNS === 'undefined' };
  }, src);
  t.ok(src.length > 40 && ih.bad.length === 0, `소스의 data-onclick · data-onchange 가 부르는 함수 ${src.length}개가 모두 풀린다${ih.bad.length ? ' — 못 푸는 것: ' + ih.bad.join(', ') : ''}`);
  t.ok(ih.pwn === 0 && ih.blocked.length === 0 && ih.oneList, `등록(appRegister)하지 않은 전역 함수는 부르지 않는다 — 따로 둔 허용 목록 없이${ih.blocked.length ? ' — 풀린 것: ' + ih.blocked.join(', ') : ''}`);

  // 주요 화면을 열어 지금 DOM 에 있는 호출이 모두 풀리는지(단추가 죽지 않는지)
  const dom = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const seen = new Map();
    const grab = (where) => document.querySelectorAll('[data-onclick],[data-onchange]').forEach(el => {
      for (const a of ['data-onclick', 'data-onchange']) {
        const c = el.getAttribute(a); if (!c) continue;
        if (!seen.has(c)) seen.set(c, where);
      }
    });
    const tryDo = async (where, fn) => { try { await fn(); } catch (e) { /* 없는 화면 */ } await wait(150); grab(where); };
    grab('처음');
    await tryDo('지도', () => navGo('map'));
    await tryDo('레이어', () => toggleLayerGroup(true));
    await tryDo('PP 메뉴', () => togglePpMenu(true));
    await tryDo('PLAN', () => { S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }]; navGo('plan'); fpGo('LIST'); });
    for (const m of ['IFR', 'REF', 'LIB']) await tryDo('PLAN ' + m, () => fpGo(m));
    await tryDo('CDU', () => navGo('cdu'));
    for (const m of ['HOME', 'SETTINGS', 'CHARTS', 'UTIL', 'NAV_INPUT', 'AIRFIELD', 'TRACKPOINT', 'NRST', 'XTRA', 'NAVRADIO', 'FLIGHTLOG', 'MAPS', 'DIAG'])
      await tryDo('CDU ' + m, () => switchMode(m));
    // 지도 설명창(포인트 · 픽스)
    await tryDo('설명창', () => {
      localStorage.setItem('tpFolders', JSON.stringify([{ name: '시험', pts: [{ name: 'A', lat: 37.5, lon: 127, show: true }] }]));
      _tpRenderMapPoints(); navGo('map');
      _tpPointLayer.eachLayer(m => m.openPopup());
    });
    const out = { n: seen.size, bad: [] };
    for (const [c, where] of seen) {
      let prog = null;
      try { prog = _ihParse(c); } catch (e) { out.bad.push(`${where}: ${c} (${e.message})`); continue; }
      prog.filter(s => s.fn && typeof inlineResolve(s.fn) !== 'function').forEach(s => out.bad.push(`${where}: ${s.fn}`));
    }
    try { leafMap.closePopup(); } catch (e) { /* */ }
    localStorage.removeItem('tpFolders'); try { _tpRenderMapPoints(); } catch (e) { /* */ }
    return out;
  });
  t.ok(dom.n >= 15 && dom.bad.length === 0, `주요 화면을 열었을 때의 호출 ${dom.n}가지가 모두 풀린다${dom.bad.length ? ' — ' + dom.bad.join(' | ') : ''}`);

  // ══ 1-b. 들어오는 자료 다듬기 ═════════════════════════════════════════
  const ext = await page.evaluate(async () => {
    const out = {};
    const keepC = uiConfirm;
    // 식별부호 규칙 — 실제 자료는 그대로 지난다
    const real = [];
    [typeof VFR_POINTS !== 'undefined' ? VFR_POINTS : [], typeof TERMINAL_FIXES !== 'undefined' ? Object.values(TERMINAL_FIXES) : []]
      .forEach(a => (Array.isArray(a) ? a : []).forEach(p => { if (p && typeof p.ident === 'string') real.push(p.ident); }));
    out.realN = real.length; out.realBad = real.filter(s => extIdent(s) !== s.replace(/\s+/g, ' ').trim()).slice(0, 5);
    out.id1 = extIdent(`<img src=x onerror=alert(1)>`); out.id2 = extIdent(`A');alert('1`); out.id3 = extIdent('', 'WP3'); out.id4 = extIdent('IYAN D9');
    out.nm1 = extName('"><svg onload=x> 제주 → 김포'); out.nm2 = extName('x'.repeat(200)).length;
    // #fpl= 링크 — 글자 거르기 · 엉터리 좌표는 통째로 받지 않는다
    const enc = s => encodeURIComponent(s);
    const d1 = fplShareDecode(enc(`<b>계획</b>|<script>,37.5,127;'AB',36.9,127.2`));
    out.dec = d1 && { name: d1.name, ids: d1.wps.map(w => w.ident) };
    out.decBad = fplShareDecode(enc(`x|A,37,127;B,Infinity,1`)) === null && fplShareDecode(enc(`x|A,91,127`)) === null;
    // 받기 전에 묻는다 — 버리면 보관함에 넣지 않는다
    localStorage.setItem('fplLib', '[]');
    uiConfirm = async (m) => { out.askMsg = out.askMsg || String(m); return false; };
    history.replaceState(null, '', '#fpl=' + enc(`버릴 계획|RKSS,37.55,126.79;RKTU,36.71,127.49`));
    await fplCheckSharedHash();
    out.libAfterNo = fplLib().length;
    // QR 계획 — 엉터리 좌표는 빼고 글자를 거른다
    uiConfirm = async () => true;
    const S0 = JSON.stringify(S.wps);
    const qr = await nxImport({ k: 'fpl', n: '<i>큐알</i>', w: [['<b>X</b>', 37, 127], ['BAD', 999, 1], ["Q');alert('1", 37.1, 127.1], 'junk'] });
    out.qr = qr && { n: qr.n, name: qr.name, ids: fplLib()[0].wps.map(w => w.ident), keys: Object.keys(fplLib()[0].wps[0]).join(',') };
    S.wps = JSON.parse(S0);
    // JSON 파일 — 모르는 칸 · 모르는 단계는 버리고, 아는 칸(홀딩 · DME 호)은 지킨다
    const pj = fplParseImport(JSON.stringify({ type: 'navaid-fpl', plans: [{ name: '파일 <계획>', wps: [
      { ident: 'RKSS', lat: 37.5, lon: 126.8, phase: '<img src=x onerror=1>', evil: '<script>', onclick: 'x()' },
      { ident: 'NOORI', lat: 35.0764, lon: 128.6687, phase: 'app', arc: { clat: 35.0045, clon: 128.8833, dir: 'R', x: 1 }, hold: { dir: 'L', crs: 90, legType: 'TIME', legVal: 60, bad: '<' } },
      { ident: 'X', lat: '37.1', lon: 127, vnavAlt: 'abc', inCrs: '1e9' }] }] }));
    const w0 = pj[0] && pj[0].wps;
    out.json = w0 && { name: pj[0].name, k0: Object.keys(w0[0]).join(','), ph1: w0[1].phase, arc: JSON.stringify(w0[1].arc), hold: JSON.stringify(w0[1].hold), k2: Object.keys(w0[2]).join(',') };
    // GPX 파일 — 이름 글자 거르기 · 범위 밖은 뺀다
    const pg = fplParseImport(`<?xml version="1.0"?><gpx><rte><name>&lt;b&gt;경로</name><rtept lat="37.5" lon="126.8"><name>A&lt;script&gt;</name></rtept><rtept lat="95" lon="1"><name>Z</name></rtept><rtept lat="36.7" lon="127.5"><name>B</name></rtept></rte></gpx>`);
    out.gpx = pg[0] && { name: pg[0].name, ids: pg[0].wps.map(w => w.ident).join(',') };
    uiConfirm = keepC;
    localStorage.setItem('fplLib', '[]');
    return out;
  });
  t.ok(ext.realN > 100 && ext.realBad.length === 0, `실제 지점 식별부호 ${ext.realN}개가 거르기를 그대로 지난다${ext.realBad.length ? ' — ' + ext.realBad.join(', ') : ''}`);
  t.ok(!/[<>'"=]/.test(ext.id1 + ext.id2) && ext.id3 === 'WP3' && ext.id4 === 'IYAN D9' && !/[<>"]/.test(ext.nm1) && /제주 → 김포/.test(ext.nm1) && ext.nm2 === 60,
    `식별부호 · 이름 글자 거르기 (${ext.id1} · ${ext.id2} · ${ext.nm1})`);
  t.ok(ext.dec && !/[<>']/.test(ext.dec.name + ext.dec.ids.join('')) && ext.dec.ids.length === 2 && ext.decBad, `#fpl= 링크 — 글자를 거르고 엉터리 좌표는 받지 않는다 (${ext.dec && ext.dec.ids.join(',')})`);
  t.ok(/받을까요/.test(ext.askMsg || '') && ext.libAfterNo === 0, '#fpl= 링크 — 받을지 먼저 묻고, 버리면 보관함에 넣지 않는다');
  t.ok(ext.qr && ext.qr.n === 2 && !/[<>']/.test(ext.qr.name + ext.qr.ids.join('')) && ext.qr.keys === 'ident,lat,lon', `QR 계획 — 엉터리는 빼고 글자를 거른다 (${ext.qr && ext.qr.ids.join(',')})`);
  t.ok(ext.json && ext.json.k0 === 'ident,lat,lon' && ext.json.ph1 === 'APP' && /"dir":"R"/.test(ext.json.arc) && !/"x"/.test(ext.json.arc) &&
    /"legVal":60/.test(ext.json.hold) && !/bad/.test(ext.json.hold) && ext.json.k2 === 'ident,lat,lon' && !/[<>]/.test(ext.json.name),
    `JSON 파일 — 모르는 칸 · 모르는 단계는 버리고 홀딩 · DME 호는 지킨다 (${ext.json && ext.json.k0} / ${ext.json && ext.json.ph1})`);
  t.ok(ext.gpx && ext.gpx.ids === 'Ascript,B' && !/[<>]/.test(ext.gpx.name), `GPX 파일 — 글자 거르기 · 범위 밖 지점 빼기 (${ext.gpx && ext.gpx.ids})`);

  // ══ 2. 공유 포인트 · 트랙 폴더 — 기호 · 색 ═══════════════════════════════
  const fo = await page.evaluate(async () => {
    const keepC = uiConfirm; uiConfirm = async () => true;
    localStorage.removeItem('tpFolders'); localStorage.removeItem('tpTrkFolders');
    const evil = '<img src=x onerror="window.__pwn3=1">';
    await folderImportData({ k: 'pt', n: '<b>받은</b> 폴더', i: evil, m: { shape: 'circle', color: 'red" onmouseover="window.__pwn3=1', size: 'XXL', label: 'on', evil: 1 },
      p: [['<i>P1</i>', 37.5, 127.0, evil], ['P2', 37.6, 127.1, '⭐'], ['P3', 91, 127, 0], ['P4', 37.7, 127.2, 'sym:없는기호']] });
    await folderImportData({ k: 'trk', n: '트랙', s: { color: 'url(javascript:alert(1))', weight: 99, dash: '"><x', arrows: 'yes' },
      t: [['<b>T</b>', [['<A>', 37, 127], ['B', 37.1, 127.1], ['C', 'x', 1]]]] });
    const f = tpFolders()[0], tf = tpTrkFolders()[0];
    _tpRenderMapPoints(); navGo('map'); tpRenderTracks();
    let html = '';
    _tpPointLayer.eachLayer(m => { html += m.options.icon.options.html; m.openPopup(); html += document.querySelector('.leaflet-popup-content')?.innerHTML || ''; });
    leafMap.closePopup();
    // 예전에 거르지 않고 저장된 폴더도 그릴 때 다시 거른다
    const old = tpMarkerHtml(tpFolderMk({ mk: { shape: 'square', color: '#fff" onload="x' } }), null, 'n', true) + tpMarkerHtml({ size: 'M' }, '<svg onload=x>', 'n', false);
    const trkSt = tpTrkStyle({ st: { color: 'red;x', weight: 3 } });
    uiConfirm = keepC;
    const r = { name: f.name, icon: f.icon || null, mk: JSON.stringify(f.mk || null), pts: f.pts.map(p => `${p.name}:${p.icon || ''}`).join('|'),
      tname: tf.name, st: JSON.stringify(tf.st || null), tpts: tf.trks[0].pts.map(p => p.ident).join(','), html, old, trkCol: trkSt.color, pwn: window.__pwn3 === 1 };
    localStorage.removeItem('tpFolders'); localStorage.removeItem('tpTrkFolders'); _tpRenderMapPoints(); tpRenderTracks();
    return r;
  });
  t.ok(fo.icon === null && fo.mk === '{"shape":"circle","label":"on"}' && fo.pts === 'iP1/i:|P2:⭐|P4:' && !/[<>]/.test(fo.name),
    `포인트 폴더 — 모르는 기호 · 색 · 크기는 버리고 TP_ICONS · 기호 모음만 (${fo.pts} · ${fo.mk})`);
  t.ok(fo.st === 'null' && fo.tpts === 'A,B' && !/[<>]/.test(fo.tname), `트랙 폴더 — 엉터리 선 모양은 버리고 지점 이름을 거른다 (${fo.tpts} · ${fo.st} · ${fo.tname})`);
  t.ok(!/onerror|onmouseover|onload|<img/.test(fo.html + fo.old) && !fo.pwn && fo.trkCol === '#00e5ff', '지도 기호 · 설명창 HTML 에 바깥 글이 끼지 않는다(저장된 옛 값도)');

  // ══ 3 · 5. 팀 위치 값 · 표지 ════════════════════════════════════════
  const tm = await page.evaluate(async () => {
    localStorage.removeItem('teamCfg'); Object.assign(TEAM, { id: 'TESTTEAM01', key: 'k'.repeat(43), on: false, wasOn: false }); TEAM.members.clear();
    const now = Date.now();
    const r = {};
    r.badK = teamReceive({ m: 'A1', n: 'x', la: 37, lo: 127, a: 1000, g: 90, k: '45deg);background:url(x', t: now });
    r.badA = teamReceive({ m: 'A2', n: 'x', la: 37, lo: 127, a: NaN, g: 90, k: 45, t: now });
    r.badLa = teamReceive({ m: 'A3', n: 'x', la: 97, lo: 127, a: 0, g: 0, k: 0, t: now });
    r.badId = teamReceive({ m: '<b>', n: 'x', la: 37, lo: 127, a: 0, g: 0, k: 0, t: now });
    r.ok = teamReceive({ m: 'B1', n: '<b>HL1</b>', la: 37.5, lo: 127.0, a: 1500.4, g: 95, k: 400, t: now + 3600e3 });
    const b = TEAM.members.get('B1');
    r.mem = b && { name: b.name, trk: b.trk, alt: b.alt, future: b.t > Date.now() };
    r.n = TEAM.members.size;
    // 표지 — 한 번 만든 것을 고쳐 쓴다(열린 설명창이 닫히지 않는다)
    _teamDraw();
    const e1 = TEAM.marks.get('B1'); e1.m.openPopup();
    const pop1 = e1.m.getPopup().getContent();
    await new Promise(res => setTimeout(res, 20));
    teamReceive({ m: 'B1', n: 'HL1', la: 37.52, lo: 127.02, a: 1600, g: 96, k: 90, t: Date.now() });
    _teamDraw();
    const e2 = TEAM.marks.get('B1');
    r.same = e1 === e2 && e1.m === e2.m && TEAM.layer.getLayers().length === 1;
    r.open = e2.m.isPopupOpen();
    r.moved = Math.abs(e2.m.getLatLng().lat - 37.52) < 1e-9;
    r.pop = String(e2.m.getPopup().getContent());
    r.pop1 = String(pop1);
    r.iconHtml = e2.m.options.icon.options.html;
    leafMap.closePopup();
    TEAM.members.clear(); _teamDraw();
    r.cleared = !TEAM.layer && TEAM.marks.size === 0;
    return r;
  });
  t.ok(!tm.badK && !tm.badA && !tm.badLa && !tm.badId && tm.ok && tm.n === 1, '팀 위치 — 수가 아니거나 범위 밖이면 그 소식은 버린다');
  t.ok(tm.mem && !/[<>]/.test(tm.mem.name) && /HL1/.test(tm.mem.name) && tm.mem.trk === 40 && tm.mem.alt === 1500 && !tm.mem.future, `팀 위치 — 이름 거르기 · 방향 0~359 · 시각은 지금보다 뒤일 수 없다 (${JSON.stringify(tm.mem)})`);
  t.ok(!/<b>HL1|&lt;b/.test(tm.pop1 + tm.iconHtml) && /rotate\(90deg\)/.test(tm.iconHtml) && !/동반/.test(tm.pop), '팀원 표지 · 설명창 HTML 에 바깥 글이 끼지 않는다');
  t.ok(tm.same && tm.open && tm.moved && /1,600ft/.test(tm.pop) && tm.cleared, '팀원 표지는 다시 만들지 않고 자리 · 설명만 고친다 — 열린 설명창이 그대로');

  // #team= 링크 — 지금 팀이 있으면 바꿀지 묻는다
  const tj = await page.evaluate(async () => {
    const keepC = uiConfirm; const r = {};
    const other = 'OTHERTEAM9.' + 'z'.repeat(43);
    uiConfirm = async (m) => { r.msg = String(m); return false; };
    r.no = await teamJoin(other); r.keptNo = TEAM.id === 'TESTTEAM01';
    uiConfirm = async () => true;
    r.yes = await teamJoin(other); r.changed = TEAM.id === 'OTHERTEAM9';
    uiConfirm = keepC;
    try { uiSheetClose('team'); } catch (e) { /* */ }
    // 링크로 열린 경우(#team=) — 진짜 확인 창이 뜬다
    history.replaceState(null, '', '#team=TESTTEAM01.' + 'k'.repeat(43));
    const p = teamCheckHash();
    await new Promise(res => setTimeout(res, 200));
    r.dlg = document.querySelector('.ui-dlg-back')?.innerText || '';
    document.querySelector('.ui-dlg-back button:not(.ui-dlg-ok)')?.click();
    r.hashRes = await p; r.stay = TEAM.id === 'OTHERTEAM9';
    return r;
  });
  t.ok(/다른 팀으로 바꿀까요/.test(tj.msg || '') && tj.no === false && tj.keptNo && tj.yes && tj.changed, '팀 QR · 링크 — 지금 팀이 있으면 바꿀지 묻는다(그대로 두면 바뀌지 않는다)');
  t.ok(/다른 팀으로 바꿀까요/.test(tj.dlg) && tj.hashRes === false && tj.stay, '#team= 주소로 열려도 확인 창을 거친다');

  // ══ 4. 팀 공유 — 다시 열면 저절로 켜지 않는다 · 지도 칩 ══════════════════
  {
    const app = await openAppHttp(page.context().browser(), {
      init: () => { try { localStorage.setItem('navaid:teamCfg', JSON.stringify({ id: 'RESUMETEAM', key: 'r'.repeat(43), name: 'HL0001', me: 'ME0001', on: true, view: true })); } catch (e) { /* */ } },
    });
    try {
      const p = app.page;
      // 위치 공유 중계로 보낸 것만 센다 — 지도의 랜드마크 · 장애물(OSM)도 POST 로 묻는다 · 관리자에게 열쇠 맡기기(v1/keys)는 위치가 아니다
      await p.evaluate(() => { window.__posts = []; const f = window.fetch; window.fetch = async (u, o) => { if (o && o.method === 'POST' && String(u).startsWith(SYNC_RELAY) && !String(u).includes('/relay/v1/')) window.__posts.push(String(u)); return f(u, o); }; });
      await p.waitForTimeout(4600);
      const r = await p.evaluate(async () => {
        const out = { on: TEAM.on, wasOn: TEAM.wasOn, id: TEAM.id };
        gpsMode = true; teamTick(); await new Promise(r => setTimeout(r, 100)); gpsMode = false;
        out.posts = window.__posts.length;
        const toast = [...document.querySelectorAll('.ui-toast')].find(x => /위치 공유/.test(x.textContent));
        out.toast = toast ? toast.textContent : '';
        out.chip0 = !!document.querySelector('#map-status .tm-chip');
        const btn = toast && toast.querySelector('.ui-toast-act');
        if (btn) btn.click();
        await new Promise(r => setTimeout(r, 300));
        out.on2 = TEAM.on;
        _mapStatusTick();
        const chip = document.querySelector('#map-status .tm-chip');
        out.chip = chip ? chip.textContent : '';
        if (chip) chip.click();
        await new Promise(r => setTimeout(r, 300));
        out.sheet = uiSheetIsOpen('team');
        try { uiSheetClose('team'); } catch (e) { /* */ }
        teamStop(true); _mapStatusTick();
        out.chipOff = !document.querySelector('#map-status .tm-chip');
        return out;
      });
      t.ok(r.id === 'RESUMETEAM' && r.on === false && r.wasOn === true && r.posts === 0, `지난번에 켜 둔 공유를 다시 열 때 저절로 켜지 않는다 (보낸 것 ${r.posts})`);
      t.ok(/다시 켜기/.test(r.toast) && /지금은 꺼져/.test(r.toast) && !r.chip0, `대신 다시 켤지 알림으로 묻는다 (${r.toast})`);
      t.ok(r.on2 && /위치 공유 중/.test(r.chip) && r.sheet && r.chipOff, `공유하는 동안 지도에 '📡 위치 공유 중' 칩 — 누르면 팀 화면 · 끄면 사라진다 (${r.chip})`);
      t.eq(p.errors.length, 0, '다시 열기 검사 — 페이지 오류 없음' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
    } finally { await app.close(); }
  }

  // ══ 7. 개발판(/Map/)과 저장소 나누기 ══════════════════════════════════
  {
    const { dir } = buildEnv();
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
    const srv = http.createServer((q, r) => {
      const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/(Map|sky-compass)\//, '').replace(/^\/+/, '');
      const fp = path.resolve(dir, rel);
      if (!fp.startsWith(dir)) { r.statusCode = 403; r.end(); return; }
      fs.readFile(fp, (e, d) => { if (e) { r.statusCode = 404; r.end(); return; } r.setHeader('Content-Type', types[path.extname(fp)] || 'application/octet-stream'); r.end(d); });
    }).listen(0, '127.0.0.1');
    await new Promise(res => srv.on('listening', res));
    const base = `http://127.0.0.1:${srv.address().port}`;
    const ctx = await page.context().browser().newContext({ viewport: { width: 1200, height: 800 } });
    try {
      const open = async (p) => {
        const pg = await ctx.newPage();
        await pg.route(/\/sw\.js$/, r => r.abort());
        await pg.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, r => r.abort('internetdisconnected'));
        await pg.addInitScript(() => { try { if (!localStorage.getItem('navaid:gpsDenied')) localStorage.setItem('gpsDenied', '1'); } catch (e) { /* */ } });
        pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
        await pg.goto(base + p);
        await pg.waitForFunction(() => typeof S === 'object' && typeof leafMap === 'object', null, { timeout: 20000 });
        await pg.waitForTimeout(300);
        return pg;
      };
      const rel = await open('/sky-compass/index.html');
      const a = await rel.evaluate(async () => {
        localStorage.setItem('fplFuel', '30'); localStorage.setItem('zzRel', 'rel');
        await flogAll();
        return { prefix: localStorage.__prefix, db: appDbName('CduCharts'), raw: localStorage.__raw.getItem('navaid:fplFuel'), dev: APP_IS_DEV };
      });
      await rel.close();
      const dev = await open('/Map/index.html');
      const b = await dev.evaluate(async () => {
        const raw = localStorage.__raw;
        const out = { prefix: localStorage.__prefix, dev: APP_IS_DEV, db: appDbName('CduCharts'), dbs: [appDbName('navaid-logbook'), appDbName('navaid-hazard')],
          fuel: localStorage.getItem('fplFuel'), migrated: raw.getItem('navaid-dev:zzRel') };
        localStorage.setItem('fplFuel', '45');
        out.relKeep = raw.getItem('navaid:fplFuel'); out.devVal = raw.getItem('navaid-dev:fplFuel');
        await flogAll();
        try { out.idb = (await indexedDB.databases()).map(d => d.name).sort().join(','); } catch (e) { out.idb = 'n/a'; }
        return out;
      });
      await dev.close();
      const dev2 = await open('/Map/index.html');
      const c = await dev2.evaluate(() => {
        // 개발판 값이 이미 있으면 다시 복사하지 않는다(개발판에서 바꾼 값을 지킨다)
        return { fuel: localStorage.getItem('fplFuel') };
      });
      await dev2.close();
      t.ok(a.prefix === 'navaid:' && a.db === 'CduCharts' && a.raw === '30' && a.dev === false, '배포판(/sky-compass/)은 예전 이름 그대로(navaid: · CduCharts)');
      t.ok(b.dev && b.prefix === 'navaid-dev:' && b.db === 'CduCharts-dev' && b.dbs.join() === 'navaid-logbook-dev,navaid-hazard-dev', `개발판(/Map/)은 navaid-dev: · 이름-dev (${b.db})`);
      t.ok(b.fuel === '30' && b.migrated === 'rel', '개발판을 처음 열면 배포판 설정을 한 번 복사해 온다');
      t.ok(b.relKeep === '30' && b.devVal === '45' && c.fuel === '45', '개발판에서 바꾼 값은 배포판에 닿지 않고, 다시 열어도 다시 복사하지 않는다');
      t.ok(b.idb === 'n/a' || (/navaid-logbook-dev/.test(b.idb) && /(^|,)navaid-logbook(,|$)/.test(b.idb)), `IndexedDB 도 따로 (${b.idb})`);
    } finally { await ctx.close(); srv.close(); }
  }
  const idbSrc = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js').map(f => [f, read('js/' + f)])
    .flatMap(([f, s]) => [...s.matchAll(/indexedDB\.open\(([^,)]*)/g)].map(m => `${f}:${m[1].trim()}`));
  const rawIdb = idbSrc.filter(x => !/appDbName\(/.test(x) && x !== '28-check.js:ck');   // 28-check 는 ck = appDbName('navaid-ck')
  t.ok(idbSrc.length >= 4 && rawIdb.length === 0, `indexedDB.open 은 모두 appDbName 을 거친다${rawIdb.length ? ' — ' + rawIdb.join(', ') : ''}`);

  // ══ 8. 차트 보기 — 다시 열면 앞 문서 · 크기 감시를 치운다 ═══════════════
  const pdf = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'charts', 'AD', 'RKSI', '(1) TEST CHART.pdf')).toString('base64');
  await page.setViewportSize({ width: 1400, height: 900 });
  const cv = await page.evaluate(async (b64) => {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await idbPut('ZZZZ|T-1', new Blob([u], { type: 'application/pdf' }));
    setSolo('cdu');
    await new Promise(r => setTimeout(r, 300));
    const out = {};
    await openChart('ZZZZ', 'T-1', '');
    const d1 = _pdfDoc, o1 = _pdfResizeObs;
    out.first = !!d1 && d1.numPages;
    let destroyed1 = false, disc1 = false;
    if (d1) { const f = d1.destroy.bind(d1); d1.destroy = () => { destroyed1 = true; return f(); }; }
    if (o1) { const f = o1.disconnect.bind(o1); o1.disconnect = () => { disc1 = true; return f(); }; }
    await openChart('ZZZZ', 'T-1', '');
    const d2 = _pdfDoc;
    out.reopen = { destroyed1, disc1, newDoc: !!d2 && d2 !== d1, overlays: document.querySelectorAll('#pdfViewerOverlay').length };
    let destroyed2 = false;
    if (d2) { const f = d2.destroy.bind(d2); d2.destroy = () => { destroyed2 = true; return f(); }; }
    closePdfViewer();
    out.close = { destroyed2, doc: _pdfDoc === null, obs: _pdfResizeObs === null, overlay: !document.getElementById('pdfViewerOverlay') };
    // 읽는 사이 닫으면 늦게 온 문서는 버린다
    const p = openChart('ZZZZ', 'T-1', '');
    for (let k = 0; k < 200 && !document.getElementById('pdfViewerOverlay'); k++) await new Promise(r => setTimeout(r, 2));
    closePdfViewer();
    await p;
    out.late = _pdfDoc === null && !document.getElementById('pdfViewerOverlay');
    await idbDeleteByPrefix('ZZZZ|');
    return out;
  }, pdf);
  t.ok(cv.first === 3 && cv.reopen.destroyed1 && cv.reopen.disc1 && cv.reopen.newDoc && cv.reopen.overlays === 1, `차트를 다시 열면 앞 문서를 놓고(destroy) 크기 감시를 끊는다 (${JSON.stringify(cv.reopen)})`);
  t.ok(cv.close.destroyed2 && cv.close.doc && cv.close.obs && cv.close.overlay && cv.late, `닫으면 문서를 놓는다 · 읽는 사이 닫으면 늦게 온 문서도 버린다 (${JSON.stringify(cv.close)} · ${cv.late})`);

  // ══ 9. 누르는 자리 44px(폰 360×640) · 10. 대비 ═════════════════════════
  await page.setViewportSize({ width: 360, height: 640 });
  const hit = await page.evaluate(async () => {
    setSolo('pfd'); await new Promise(r => setTimeout(r, 400));
    const sel = '.ctrl-bar .obs-btn, .ctrl-bar .brg-tog-btn, .ctrl-bar .susp-btn, .ctrl-bar .rnp-btn, .ctrl-bar .sw-btn, .ctrl-bar .cbtn, .ctrl-bar .ctrl-lbl-btn';
    const size = el => {
      const r = el.getBoundingClientRect(), a = getComputedStyle(el, '::after');
      const aw = a.content !== 'none' && a.position === 'absolute' ? parseFloat(a.width) || 0 : 0, ah = a.content !== 'none' && a.position === 'absolute' ? parseFloat(a.height) || 0 : 0;
      return { w: Math.max(r.width, aw), h: Math.max(r.height, ah), r };
    };
    const small = [];
    let n = 0, edgeOk = true;
    document.querySelectorAll(sel).forEach(b => {
      const s = size(b); if (!s.r.width) return; n++;
      if (s.w < 43.5 || s.h < 43.5) small.push(`${b.id || b.className.split(' ')[0]} ${Math.round(s.w)}×${Math.round(s.h)}`);
      // 보이는 단추 안쪽 끝은 이웃의 넓힌 자리에 먹히지 않고, 바로 바깥(1px)은 빈 바닥이 아니라 단추다
      const y = s.r.top + s.r.height / 2;
      for (const x of [s.r.left + 1, s.r.right - 1]) { const h = document.elementFromPoint(x, y); if (!h || h.closest(sel) !== b) edgeOk = false; }
      if (s.r.width < 43) for (const x of [s.r.left - 1, s.r.right + 1]) { const h = document.elementFromPoint(x, y); if (!h || !h.closest(sel)) edgeOk = false; }
    });
    const obs = document.querySelector('.ctrl-bar .obs-btn:not(.on)') || document.querySelector('.ctrl-bar .obs-btn');
    const lum = c => { const m = c.match(/[\d.]+/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
    const cs = getComputedStyle(obs);
    const ratio = (Math.max(lum(cs.color), lum(cs.backgroundColor)) + 0.05) / (Math.min(lum(cs.color), lum(cs.backgroundColor)) + 0.05);
    setSolo('map'); await new Promise(r => setTimeout(r, 300));
    L.popup().setLatLng(leafMap.getCenter()).setContent('<b>시험</b> 설명창 글').openOn(leafMap);
    await new Promise(r => setTimeout(r, 200));
    const cb = document.querySelector('.leaflet-popup-close-button'), cbs = size(cb);
    leafMap.closePopup();
    return { n, small, edgeOk, ratio: +ratio.toFixed(2), close: `${Math.round(cbs.w)}×${Math.round(cbs.h)}` };
  });
  t.ok(hit.n >= 10 && hit.small.length === 0 && hit.edgeOk, `PFD 조작부 단추 ${hit.n}개 — 누르는 자리가 모두 44×44 이상${hit.small.length ? ' — 작은 것: ' + hit.small.join(', ') : ''}`);
  t.eq(hit.close, '44×44', '지도 설명창 닫기(✕) 누르는 자리 44×44');
  t.ok(hit.ratio >= 4.5, `OBS · SUSP 꺼짐 글자 대비 4.5:1 이상 (${hit.ratio}:1)`);

  // ══ 6 · 10 · 11. 글 ═══════════════════════════════════════════════════
  const all = ['privacy.html', 'terms.html', 'README.md'].filter(f => fs.existsSync(path.join(ROOT, f))).concat([...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js').map(f => 'js/' + f)]);
  const old = all.filter(f => /동반 (비행 )?(위치 )?공유/.test(read(f)));
  t.ok(old.length === 0, `옛 이름 '동반 비행 공유' 가 남지 않았다${old.length ? ' — ' + old.join(', ') : ''}`);
  const share = read('js/21-share.js');
  t.ok(!/\$\{[^}]+\}'? 를 /.test(share) && /을\(를\) 넣었습니다/.test(share), "공유 알림의 조사 — '…'을(를)");
  const cdu = read('js/09-cdu.js');
  t.ok(!/color:#44[56];/.test(cdu), 'CDU 도움말 · 단위 글자에 어두운 #445 · #446 을 쓰지 않는다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
