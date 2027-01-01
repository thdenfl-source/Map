// CHART '🔄 차트 갱신' — 단추 하나로 최신 AIRAC 차트를 받는다(js/11c-charts-relay.js)
//
// 수집기(skydata 저장소 scripts/chart_scrape.py)가 'chart-data' 가지에 올린 charts.json · PDF 를 받는다.
// 앱은 relayFetch 로 skydata 저장소 가지를 읽는다. 바깥 서버를 실제로 부르지 않게 fetch 를 가로챈다.
// 요점: 처음엔 다 받고 · 다시 누르면 받을 것이 없고 · 판이 바뀐 것만 다시 받고 · 빠진 차트는 지우고 ·
// 못 받으면 알리고 아무것도 지우지 않으며 · 공식 사이트(aim.koca.go.kr)는 앱이 두드리지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';

export const name = '차트 갱신 (한 번에 받기)';

const PDF = '%PDF-1.4\n%fake\n';
const idx = (charts, published = '2026-11-25') => ({
  format: 1, published, generated: '2026-12-03T01:20:00Z', source: 'aim.koca.go.kr',
  airac: { eff: published, next: '2026-12-23' }, charts, status: {},
});
const ch = (icao, num, name, sha1, extra = {}) => ({
  icao, num, name, file: icao === 'ENRT' ? `ENR/(${num}) ${name}.pdf` : `AD/${icao}/(${num}) ${name}.pdf`,
  src: `/eaipPub/Package/2026-11-25-AIRAC/pdf/AD/${icao}/(${num}) ${name}.pdf`, ver: '2026-11-25-AIRAC', size: PDF.length, sha1, ...extra,
});
const A = [
  ch('RKSS', '2-1', 'AD CHART', 'a1'),
  ch('RKSS', '2-29', 'INSTR APCH CHART', 'a2'),
  ch('RKSI', '2-14', 'SID', 'a3'),
  ch('ENRT', 'ENR 6-1', 'ENROUTE CHART', 'a4'),
];

// mode: 'ok' | 'offline' | 'badpdf' | '404'(목록 없음) | 'hang'(첫 PDF 에서 멈춤 — __crRelease() 로 푼다)
// status: 수집기 진행(chart-status/status.json) — 없으면 404
const mock = (page, body, mode = 'ok', status = null) => page.evaluate(([body, mode, PDF, status]) => {
  window.__crHits = []; window.__crOther = []; window.__crRelease = null;
  const RAW = 'https://raw.githubusercontent.com/thdenfl-source/';
  const BASE = RAW + 'skydata/chart-data/';
  window.fetch = (u) => {
    u = String(u).replace(/\?t=\d+$/, '');
    if (u === RAW + 'skydata/chart-status/status.json') {
      window.__crOther.push('status');
      if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(status ? { ok: true, status: 200, json: async () => JSON.parse(status) } : { ok: false, status: 404 });
    }
    // 바깥 기온(open-meteo)은 앱이 때마다 따로 묻는다 — 차트 받기와 무관하니 세지 않는다
    // (기기가 느리면 그 시각이 이 검사 사이에 끼어 "그 밖 3" 으로 실패하곤 했다)
    if (/^https:\/\/api\.open-meteo\.com\//.test(u)) return Promise.reject(new Error('blocked'));
    if (!u.startsWith(BASE)) { window.__crOther.push(u); return Promise.reject(new Error('blocked')); }
    window.__crHits.push(decodeURIComponent(u.slice(BASE.length)));
    if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (u.endsWith('charts.json')) {
      if (mode === '404') return Promise.resolve({ ok: false, status: 404 });
      return Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse(body) });
    }
    // 큰 차트 조각(file.part1 · part2 …) — part1 은 PDF 머리, 그 뒤 조각은 'TAIL' + 번호
    const pm = /\.part(\d+)$/.exec(u);
    const txt = mode === 'badpdf' ? '<html>404</html>' : pm ? (pm[1] === '1' ? PDF : 'TAIL' + pm[1]) : PDF;
    const bytes = new TextEncoder().encode(txt);
    const res = { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(0), blob: async () => new Blob([bytes]) };
    if (mode === 'hang' && !window.__crHung) { window.__crHung = true; return new Promise(r => { window.__crRelease = () => r(res); }); }
    return Promise.resolve(res);
  };
}, [JSON.stringify(body), mode, PDF, status && JSON.stringify(status)]);
const nowIso = (min = 0) => new Date(Date.now() + min * 6e4).toISOString().replace(/\.\d+Z$/, 'Z');

const keys = (page) => page.evaluate(async () => (await idbGetAllKeys()).filter(k => /^(RKSS|RKSI|ENRT)\|/.test(k)).sort());

export async function run(page, t) {
  await page.waitForFunction(() => typeof chartRelayUpdate === 'function' && typeof _saveChartEntries === 'function', null, { timeout: 30000 });
  await page.evaluate(async () => {
    ['savedCharts', 'chartRelayVer', 'chartRelayState'].forEach(k => localStorage.removeItem(k));
    await idbDeleteByPrefix('RKSS|'); await idbDeleteByPrefix('RKSI|'); await idbDeleteByPrefix('ENRT|');
    window.__alerts = []; window.__confirms = []; window.__toasts = [];
    window.uiAlert = async (m) => { window.__alerts.push(String(m)); };
    window.uiConfirm = async (m) => { window.__confirms.push(String(m)); return window.__confirmAns !== false; };
    window.uiToast = (m) => { window.__toasts.push(String(m)); };
    switchMode('CHARTS');
  });
  await page.waitForTimeout(200);

  // ── 단추가 CHART 화면에 있다 ──
  const btn0 = await page.evaluate(() => { const b = document.getElementById('chart-relay-btn'); return b && { act: b.dataset.act, txt: b.textContent.replace(/\s+/g, ' ').trim() }; });
  t.ok(btn0 && btn0.act === 'chartRelayUpdate' && /차트 갱신/.test(btn0.txt), `CHART 화면에 '🔄 차트 갱신' 단추 (${btn0 && btn0.txt})`);

  // ── 받기 전 묻고, '아니오'면 아무것도 받지 않는다 ──
  await mock(page, idx(A));
  await page.evaluate(async () => { window.__confirmAns = false; await chartRelayUpdate(); window.__confirmAns = true; });
  const no = await page.evaluate(() => ({ c: window.__confirms.slice(-1)[0] || '', pdf: window.__crHits.filter(h => h.endsWith('.pdf')).length }));
  t.ok(/새로 받을 차트 4개/.test(no.c) && /AIRAC 2612/.test(no.c) && no.pdf === 0, `받기 전에 묻는다 — 4개 · AIRAC 2612 · 아니오면 PDF 0개 (${no.c.split('\n')[0]})`);

  // ── 처음: 다 받는다 ──
  await mock(page, idx(A));
  await page.evaluate(() => chartRelayUpdate());
  const k1 = await keys(page);
  const s1 = await page.evaluate(() => {
    const sv = loadSavedCharts().filter(c => /^(RKSS|RKSI|ENRT)$/.test(c.icao));
    const v = JSON.parse(localStorage.getItem('chartRelayVer') || '{}');
    return { n: sv.length, enr: sv.some(c => c.icao === 'ENRT' && c.cat === 'ENR'), airac: [...new Set(sv.map(c => c.airac))],
             url: (sv.find(c => c.icao === 'RKSS' && c.chartNum === '2-1') || {}).url || '',
             v: Object.keys(v).length, pdf: window.__crHits.filter(h => h.endsWith('.pdf')).length, other: window.__crOther.length,
             alert: window.__alerts.slice(-1)[0] || '' };
  });
  t.ok(k1.join(',') === 'ENRT|ENR 6-1,RKSI|2-14,RKSS|2-1,RKSS|2-29', `처음 — PDF 4개가 기기에 (${k1.join(', ')})`);
  t.ok(s1.n === 4 && s1.enr && s1.airac.join() === '2612' && s1.v === 4, `차트 목록 4줄 · 항로 차트는 ENR · AIRAC 2612 · 받은 판 4개 기록`);
  t.ok(/^https:\/\/aim\.koca\.go\.kr\/eaipPub\/Package\/2026-11-25-AIRAC\/pdf\/AD\/RKSS\/\(2-1\)%20AD%20CHART\.pdf$/.test(s1.url), `↗ 외부 열기 주소는 eAIP 원본 (${s1.url})`);
  t.ok(s1.pdf === 4 && s1.other === 0, `raw.githubusercontent.com(이 저장소 → Map)에서만 받는다 — 공식 사이트는 두드리지 않는다(PDF ${s1.pdf} · 그 밖 ${s1.other})`);
  t.ok(/AIRAC 2612 차트 갱신/.test(s1.alert) && /PDF 저장: 4개/.test(s1.alert), `끝 알림 — ${s1.alert.split('\n').slice(0, 2).join(' / ')}`);

  // ── 다시 누르면: 받을 것 없음 ──
  await mock(page, idx(A));
  await page.evaluate(() => chartRelayUpdate());
  const s2 = await page.evaluate(() => ({ pdf: window.__crHits.filter(h => h.endsWith('.pdf')).length, toast: window.__toasts.slice(-1)[0] || '' }));
  t.ok(s2.pdf === 0 && /최신/.test(s2.toast), `다시 누르면 받지 않는다 — '${s2.toast}'`);

  // ── 판이 바뀐 것만 · 빠진 것은 지운다 ──
  const B = [ch('RKSS', '2-1', 'AD CHART', 'a1'), ch('RKSS', '2-29', 'INSTR APCH CHART', 'b2'), ch('ENRT', 'ENR 6-1', 'ENROUTE CHART', 'a4'), ch('RKPC', '2-1', 'AD CHART', 'c1')];
  await mock(page, idx(B, '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate());
  const s3 = await page.evaluate(async () => ({
    hits: window.__crHits.filter(h => h.endsWith('.pdf')).sort(),
    keys: (await idbGetAllKeys()).filter(k => /^(RKSS|RKSI|RKPC|ENRT)\|/.test(k)).sort(),
    saved: loadSavedCharts().filter(c => /^(RKSS|RKSI|RKPC|ENRT)$/.test(c.icao)).map(c => `${c.icao}|${c.chartNum}|${c.airac}`).sort(),
    c: window.__confirms.slice(-1)[0] || '',
  }));
  t.ok(s3.hits.join(',') === 'AD/RKPC/(2-1) AD CHART.pdf,AD/RKSS/(2-29) INSTR APCH CHART.pdf', `바뀐 것 · 새것만 받는다 (${s3.hits.join(', ')})`);
  t.ok(!s3.keys.includes('RKSI|2-14') && s3.keys.includes('RKPC|2-1') && !s3.saved.some(s => s.startsWith('RKSI|')), `AIP 에서 빠진 차트는 기기 · 목록에서 지운다 (${s3.keys.join(', ')})`);
  t.ok(/빠진 차트 1개/.test(s3.c) && s3.saved.includes('RKSS|2-29|2613') && s3.saved.includes('RKSS|2-1|2612'), `새로 받은 것만 AIRAC 2613 · 그대로인 것은 2612 (${s3.saved.join(', ')})`);

  // ── 못 받으면 알리고, 아무것도 지우지 않는다 ──
  await mock(page, idx(B, '2026-12-23'), 'offline');
  const before = await keys(page);
  await page.evaluate(() => chartRelayUpdate());
  const s4 = await page.evaluate(() => ({ a: window.__alerts.slice(-1)[0] || '', busy: chartRelayBusy, prog: importProgress }));
  t.ok(/연결하지 못했습니다/.test(s4.a) && /인터넷/.test(s4.a) && !s4.busy && !s4.prog && (await keys(page)).join() === before.join(), `통신이 끊기면 '인터넷 연결 확인' 을 알리고 기기 차트는 그대로`);

  // ── PDF 가 아닌 응답은 넣지 않는다 · 다음에 다시 받는다 ──
  await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('chartRelayVer')); v['RKPC|2-1'] = 'old'; localStorage.setItem('chartRelayVer', JSON.stringify(v)); });
  await mock(page, idx(B, '2026-12-23'), 'badpdf');
  await page.evaluate(() => chartRelayUpdate());
  const s5 = await page.evaluate(() => ({ v: JSON.parse(localStorage.getItem('chartRelayVer'))['RKPC|2-1'], a: window.__alerts.slice(-1)[0] || '' }));
  t.ok(s5.v === 'old' && /건너뜀: 1개/.test(s5.a) && /PDF 가 아닙니다/.test(s5.a), `PDF 가 아니면 건너뛰고 판을 적지 않는다(다음에 다시) — ${s5.a.split('\n').slice(1, 2).join('')}`);

  // ── 목록이 없을 때(404) — 서버 상태로 까닭을 알린다 ──
  const why = async (status) => {
    await mock(page, idx(B, '2026-12-23'), '404', status);
    await page.evaluate(() => chartRelayUpdate());
    return page.evaluate(() => ({ a: window.__alerts.slice(-1)[0] || '', btn: document.getElementById('chart-relay-btn')?.textContent.replace(/\s+/g, ' ').trim() || '', watching: !!_chartRelayWatchT }));
  };
  const run = await why({ state: 'fetching', published: '2026-11-25', total: 270, done: 120, need: 270, eta_s: 360, updated: nowIso(-0.2) });
  t.ok(/모으는 중/.test(run.a) && /120 \/ 270 \(44%\)/.test(run.a) && /약 6분 남음/.test(run.a) && !/HTTP/.test(run.a), `서버가 모으는 중 — 진행 · 남은 시간을 알린다 (${run.a.split('\n').filter(Boolean).slice(0, 2).join(' / ')})`);
  t.ok(/서버가 차트를 모으는 중 · 44% · 약 6분/.test(run.btn) && run.watching, `모으는 동안 단추에 진행 · 30초마다 다시 본다 (${run.btn})`);
  // 다 모이면 알린다
  await mock(page, idx([...B, ch('RKTU', '2-1', 'AD CHART', 'd1')], '2026-12-23'), 'ok', { state: 'done', published: '2026-11-25', charts: 5, updated: nowIso() });
  await page.evaluate(() => _chartRelayWatchTick());
  const fin = await page.evaluate(() => ({ toast: window.__toasts.slice(-1)[0] || '', watching: !!_chartRelayWatchT, btn: document.getElementById('chart-relay-btn')?.textContent.replace(/\s+/g, ' ').trim() || '' }));
  t.ok(/차트가 준비됐습니다 — 새 차트 2개/.test(fin.toast) && !fin.watching && /새 차트 2개/.test(fin.btn), `서버 수집이 끝나면 알린다 — '${fin.toast}'`);

  const stale = await why({ state: 'fetching', total: 270, done: 10, updated: nowIso(-40) });
  t.ok(/아직 차트를 모으지 않았습니다/.test(stale.a) && !stale.watching, '40분 넘게 소식 없는 진행은 멈춘 것으로 본다');
  const failed = await why({ state: 'failed', reason: '사이트에 연결하지 못했습니다', updated: nowIso(-5) });
  t.ok(/이번 수집이 실패/.test(failed.a) && /사이트에 연결하지 못했습니다/.test(failed.a) && /다음 수집: .*10:17\(한국 시각\)/.test(failed.a) && /ZIP 가져오기/.test(failed.a), `수집 실패 — 사유 · 다음 수집 시각 · 대안 (${failed.a.split('\n')[1]})`);
  const none = await why(null);
  t.ok(/첫 수집 전/.test(none.a) && /다음 수집: /.test(none.a), `서버에 아직 자료가 없으면 '첫 수집 전' · 다음 수집 시각`);

  // ── 단추 표시 — 새 차트가 있으면 알린다 ──
  await mock(page, idx([...B, ch('RKTU', '2-1', 'AD CHART', 'd1')], '2026-12-23'));
  await page.evaluate(() => chartRelayAutoCheck(true));
  await page.waitForTimeout(100);
  const b2 = await page.evaluate(() => document.getElementById('chart-relay-btn')?.textContent.replace(/\s+/g, ' ').trim() || '');
  t.ok(/새 차트 2개/.test(b2), `조용히 확인하면 단추에 '새 차트 N개' (${b2})`);

  // ── 받는 동안 — 받은 MB · 지금 받는 차트를 보인다 ──
  await page.evaluate(() => { window.__crHung = false; });
  await mock(page, idx([...B, ch('RKTU', '2-1', 'AD CHART', 'd1')], '2026-12-23'), 'hang');
  const pr = page.evaluate(() => chartRelayUpdate());
  await page.waitForFunction(() => typeof window.__crRelease === 'function', null, { timeout: 5000 });
  const mid = await page.evaluate(() => ({ box: (document.getElementById('charts-scroll') || document.body).parentElement.textContent.replace(/\s+/g, ' '), btn: document.getElementById('chart-relay-btn')?.textContent.replace(/\s+/g, ' ').trim() || '' }));
  await page.evaluate(() => window.__crRelease());
  await pr;
  t.ok(/받는 중 0\/2 · 0\.0 \/ 0\.0 MB/.test(mid.box) && /⬇ RKPC \(2-1\) AD CHART/.test(mid.box) && /받는 중 0\/2/.test(mid.btn), `받는 동안 진행 막대에 MB · 지금 받는 차트 · 단추에 n/N (${(mid.box.match(/받는 중[^⬇]*⬇[^·]*/) || [''])[0].trim()})`);

  // ── 장애물 차트 — 기본으로 받지 않고 '⛰ 장애물 차트 고르기'로 골라 받는다 ──
  const OB1 = ch('RKSS', '2-11', 'AD OBSTACLE CHART TYPE B', 'o1', { size: 70 * 1048576 });
  const OB2 = ch('RKPC', '2-5', 'AD OBSTACLE CHART TYPE A_1760589223', 'o2', { size: 30 * 1048576 });
  const C = [...B, ch('RKTU', '2-1', 'AD CHART', 'd1'), ch('RKTU', '2-2', 'PARKING CHART', 'e1'), OB1, OB2];
  await mock(page, idx(C, '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate());
  const ob0 = await page.evaluate(async () => ({ c: window.__confirms.slice(-1)[0] || '', pdf: window.__crHits.filter(h => h.endsWith('.pdf')),
    obst: document.getElementById('chart-obst-btn')?.textContent.replace(/\s+/g, ' ').trim() || '', k: (await idbGetAllKeys()).filter(k => /2-11|2-5/.test(k)) }));
  t.ok(/장애물 차트 2개\(약 100 MB\)는 받지 않습니다/.test(ob0.c) && /새로 받을 차트 1개/.test(ob0.c) && ob0.pdf.join() === 'AD/RKTU/(2-2) PARKING CHART.pdf' && !ob0.k.length,
    `장애물 차트는 기본으로 받지 않는다 — 묻는 창에 알린다 (${(ob0.c.split('\n').find(l => /장애물/.test(l)) || '').trim()})`);
  t.ok(/장애물 차트 고르기 · 0\/2개 받음/.test(ob0.obst) && /data-act="chartObstPick"/.test(await page.evaluate(() => document.getElementById('chart-obst-btn')?.outerHTML || '')), `CHART 화면에 '${ob0.obst}' 단추`);

  // 고르기 창 — RKSS 것만 고른다
  const pickDlg = async (fn) => {
    await page.evaluate(() => { window.__crHits = []; window.__op = chartObstPick(); });
    await page.waitForSelector('#chart-obst-dlg', { timeout: 5000 });
    const r = await page.evaluate(fn);
    await page.evaluate(async () => { document.querySelector('#chart-obst-dlg .ui-dlg-ok').click(); await window.__op; });
    return r;
  };
  const dlg1 = await pickDlg(() => {
    const rows = [...document.querySelectorAll('#chart-obst-dlg label')].map(l => l.textContent.replace(/\s+/g, ' ').trim());
    const cb = document.querySelector('#chart-obst-dlg input[data-key="RKSS|2-11"]'); cb.checked = true; cb.dispatchEvent(new Event('change'));
    return { rows, sum: document.getElementById('chart-obst-sum').textContent, checked: [...document.querySelectorAll('#chart-obst-dlg input:checked')].length };
  });
  const ob1 = await page.evaluate(async () => ({ pdf: window.__crHits.filter(h => h.endsWith('.pdf')), k: (await idbGetAllKeys()).filter(k => /2-11|2-5/.test(k)),
    v: JSON.parse(localStorage.getItem('chartRelayVer'))['RKSS|2-11'], obst: document.getElementById('chart-obst-btn')?.textContent.replace(/\s+/g, ' ').trim() || '' }));
  t.ok(dlg1.rows.length === 2 && /RKPC \(2-5\) TYPE A ?30 MB/.test(dlg1.rows.join('|')) && /RKSS \(2-11\) TYPE B ?70 MB/.test(dlg1.rows.join('|')) && /고른 것 1\/2개 · 새로 받을 양 약 70 MB/.test(dlg1.sum),
    `고르기 창 — 비행장 · 종류 · 크기 · 고른 양 (${dlg1.rows.join(' / ')} — ${dlg1.sum})`);
  t.ok(ob1.pdf.join() === 'AD/RKSS/(2-11) AD OBSTACLE CHART TYPE B.pdf' && ob1.k.join() === 'RKSS|2-11' && ob1.v === 'o1' && /1\/2개 받음/.test(ob1.obst), `고른 것만 받는다 (${ob1.pdf.join(', ')} · ${ob1.obst})`);

  // 고른 것은 다음 판에도 함께 갱신한다(고르지 않은 것은 여전히 받지 않는다)
  await mock(page, idx(C.map(x => x === OB1 ? { ...OB1, sha1: 'o1b' } : x), '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate());
  const ob2 = await page.evaluate(() => window.__crHits.filter(h => h.endsWith('.pdf')));
  t.ok(ob2.join() === 'AD/RKSS/(2-11) AD OBSTACLE CHART TYPE B.pdf', `받은 장애물 차트는 판이 바뀌면 함께 갱신 (${ob2.join(', ')})`);

  // 체크를 풀면 지운다
  await mock(page, idx(C.map(x => x === OB1 ? { ...OB1, sha1: 'o1b' } : x), '2026-12-23'));
  await pickDlg(() => { const cb = document.querySelector('#chart-obst-dlg input[data-key="RKSS|2-11"]'); cb.checked = false; cb.dispatchEvent(new Event('change')); });
  const ob3 = await page.evaluate(async () => ({ k: (await idbGetAllKeys()).filter(k => /2-11|2-5/.test(k)), v: 'RKSS|2-11' in JSON.parse(localStorage.getItem('chartRelayVer')),
    saved: loadSavedCharts().some(c => c.icao === 'RKSS' && c.chartNum === '2-11'), toast: window.__toasts.slice(-1)[0] || '', pdf: window.__crHits.filter(h => h.endsWith('.pdf')).length }));
  t.ok(!ob3.k.length && !ob3.v && !ob3.saved && ob3.pdf === 0 && /1개를 기기에서 지웠습니다/.test(ob3.toast), `체크를 풀면 기기 · 목록에서 지운다 — '${ob3.toast}'`);

  // ── 비행장 글(AD 2 TEXT) — 수집기가 eAIP 비행장 페이지를 찍은 PDF 도 함께 받는다 ──
  await page.evaluate(async () => {
    ['savedCharts', 'chartRelayVer', 'chartRelayState'].forEach(k => localStorage.removeItem(k));
    for (const p of ['RKSS|', 'RKSI|', 'RKPC|', 'RKTU|', 'ENRT|']) await idbDeleteByPrefix(p);
    appStore.set('aptInfoDB2', { RKSS: { elevM: 1, arp: '옛 값', rwys: [], freqs: {} }, RKSI: { elevM: 7, arp: '', rwys: [], freqs: {} } });
  });
  const TX = { ...ch('RKSS', 'TEXT', 'AD 2 TEXT', 't1'), src: '/eaipPub/Package/2026-12-23-AIRAC/html/eAIP/KR-AD-2.RKSS-en-GB.html', kind: 'text' };
  await mock(page, idx([...A, TX], '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate({ yes: true }));
  const tx = await page.evaluate(async () => {
    expandedAirport = 'RKSS'; renderCduContent();
    await new Promise(r => setTimeout(r, 100));
    const rows = [...document.querySelectorAll('#chart-grp-RKSS [data-onclick^="openChart"]')].map(e => e.textContent.replace(/\s+/g, ' ').trim());
    const s = loadSavedCharts().find(c => c.icao === 'RKSS' && c.chartNum === 'TEXT');
    const ai = appStore.get('aptInfoDB2', {});
    return { pdf: window.__crHits.filter(h => h.endsWith('.pdf')), k: (await idbGetAllKeys()).includes('RKSS|TEXT'), rows, cat: s && inferChartCat(s),
      url: s && s.url, v: JSON.parse(localStorage.getItem('chartRelayVer'))['RKSS|TEXT'], ai: Object.keys(ai).join(',') };
  });
  t.ok(tx.pdf.includes('AD/RKSS/(TEXT) AD 2 TEXT.pdf') && tx.k && tx.cat === 'TEXT' && tx.v === 't1',
    `비행장 글(AD 2 TEXT)도 차트 갱신으로 받는다 — 갈래 TEXT · 판 기록 (${tx.pdf.filter(x => /TEXT/.test(x)).join()})`);
  t.ok(/^\W*TEXT AD 2 TEXT — 비행장 정보/.test(tx.rows[0] || '') && tx.rows.length === 3 && /KR-AD-2\.RKSS-en-GB\.html$/.test(tx.url || ''),
    `차트 목록 맨 위에 '비행장 정보' · 원문은 eAIP 비행장 페이지 (${tx.rows[0]})`);
  t.ok(tx.ai === 'RKSI', `새 글이 오면 그 공항의 '공항 정보(AIP)'를 새 글에서 다시 읽는다 — 다른 공항은 그대로 (${tx.ai})`);
  // 찍은 PDF 에서 ELEV · ARP · 활주로 · 주파수를 읽는다(실제 김포 eAIP 페이지를 찍은 견본 — 그림만 뺐다)
  const b64 = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'aptext', 'RKSS (TEXT) AD 2 TEXT.pdf')).toString('base64');
  const ai = await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    await idbPut('RKSS|TEXT', new Blob([bin], { type: 'application/pdf' }));
    appStore.set('aptInfoDB2', {});
    return _getAptInfo('RKSS');
  }, b64);
  t.ok(ai && ai.elevM === 18 && ai.arp === '373325N 1264751E' && ai.rwys.join() === '14R 3200×60m,32L 3200×60m,14L 3600×45m,32R 3600×45m'
    && ai.freqs.TWR?.[0] === '118.1' && ai.freqs.ATIS?.[0] === '126.4' && ai.freqs.GND?.[0] === '121.9',
    `찍은 비행장 글에서 공항 정보를 읽는다 — ELEV 18m · ARP · 활주로 넷(RESA 중복 없음) · TWR · GND · ATIS ${JSON.stringify(ai)}`);

  // ── 100MB 넘는 차트 — 수집기가 조각(file.part1 · part2 …)으로 나눠 둔 것을 차례로 받아 잇는다 ──
  await page.evaluate(async () => {
    ['savedCharts', 'chartRelayVer', 'chartRelayState'].forEach(k => localStorage.removeItem(k));
    for (const p of ['RKSS|', 'RKSI|', 'RKPC|', 'RKTU|', 'ENRT|']) await idbDeleteByPrefix(p);
  });
  const BIG = ch('RKSI', '2-1', 'AD CHART', 'p1', { parts: 3, size: PDF.length + 10 });
  await mock(page, idx([BIG], '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate({ yes: true }));
  const pt = await page.evaluate(async () => {
    const b = await idbGet('RKSI|2-1');
    return { hits: window.__crHits.filter(h => /\.pdf|\.part\d$/.test(h)), txt: b ? await b.text() : null,
      v: (JSON.parse(localStorage.getItem('chartRelayVer')) || {})['RKSI|2-1'] };
  });
  t.ok(pt.hits.join() === ['1', '2', '3'].map(i => `AD/RKSI/(2-1) AD CHART.pdf.part${i}`).join() && pt.txt === '%PDF-1.4\n%fake\nTAIL2TAIL3' && pt.v === 'p1',
    `큰 차트는 조각 셋을 차례로 받아 온전한 PDF 하나로 둔다 (${pt.hits.length}번 · ${JSON.stringify(pt.txt)})`);
  // 조각이 모자라면(크기가 다르면) 저장하지 않는다 — 반쪽 PDF 를 두지 않는다
  await page.evaluate(async () => { localStorage.removeItem('chartRelayVer'); await idbDeleteByPrefix('RKSI|'); });
  await mock(page, idx([{ ...BIG, sha1: 'p2', size: PDF.length + 99 }], '2026-12-23'));
  await page.evaluate(() => chartRelayUpdate({ yes: true }));
  const pt2 = await page.evaluate(async () => ({ b: !!(await idbGet('RKSI|2-1')), v: (JSON.parse(localStorage.getItem('chartRelayVer')) || {})['RKSI|2-1'] || '' }));
  t.ok(!pt2.b && pt2.v !== 'p2', `조각 크기가 목록과 다르면 받지 않은 것으로 둔다 (저장 ${pt2.b} · 판 '${pt2.v}')`);

  await page.evaluate(async () => {
    ['savedCharts', 'chartRelayVer', 'chartRelayState'].forEach(k => localStorage.removeItem(k));
    for (const p of ['RKSS|', 'RKSI|', 'RKPC|', 'RKTU|', 'ENRT|']) await idbDeleteByPrefix(p);
    appStore.set('aptInfoDB2', {});
    switchMode('HOME');
  });
}
