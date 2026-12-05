// 바깥 글 막기 — 바깥에서 온 글이 화면 HTML 로 끼어들지 않는다
//   NOTAM(수집 자료 · 파일) · 팀 대화(보낸 이 · 글 · 포인트 · 트랙 · 사진 설명) · 차트 목록(eAIP 목록 · ZIP 안 파일 이름 · 백업)
// 받을 때 거르는 것(개선30 보안 · fixsec)과 따로, 그릴 때도 글자로만 넣는지 본다 — 예전에 저장된 자료나
// 거르기를 지나온 글자가 있어도 화면에 요소 · 속성으로 살아나지 않아야 한다.
export const name = '바깥 글 막기';

const EVIL = `<b class="pwn">굵게</b><img src="x" class="pwn-img">" onmouseover="window.__pwn=1" x="'&amp;`;

export async function run(page, t) {
  const r = await page.evaluate(async (EVIL) => {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const SEL = '.pwn, .pwn-img, img[src="x"], [onmouseover]';
    const parse = html => { const tp = document.createElement('template'); tp.innerHTML = html; return tp.content; };
    const bad = root => root.querySelectorAll(SEL).length;
    const shows = (root, s) => (root.textContent || '').includes(s);
    const out = {};

    // ── NOTAM ─────────────────────────────────────────────────────
    const pop = parse(_notamPopupHtml(EVIL, EVIL, ''));
    out.notamPop = { bad: bad(pop), txt: shows(pop, '<b class="pwn">') };
    _notamDraw({ notams: [{ no: EVIL, loc: EVIL, raw: EVIL, text: EVIL, qcode: 'QXXXX' }] }, { gen: Date.now() });
    const panel = document.getElementById('notam-panel');
    _notamRenderPanel(true); await wait(50);
    out.notamPanel = { bad: bad(panel), txt: shows(panel, '<b class="pwn">') };
    _notamState = { file: true, name: EVIL, shown: 0 }; _notamRenderPanel(true);
    out.notamFile = { bad: bad(panel), txt: shows(panel, '<b class="pwn">') };
    try { closeNotamPanel(); _notamClear(); } catch (e) {}

    // ── 팀 대화 ───────────────────────────────────────────────────
    const keep = { msgs: TEAM.msgs, me: TEAM.me };
    const memId = 'zzEvil';
    TEAM.members.set(memId, { name: EVIL });
    const now = Date.now();
    TEAM.msgs = [
      { id: 'e1', ty: 'msg', t: now, n: EVIL, r: 'ac', tx: EVIL + '\n둘째 줄' },
      { id: 'e2', ty: 'msg', t: now, n: EVIL, r: 'mon', tx: EVIL, to: [memId], forMe: true },
      { id: 'e3', ty: 'pt', t: now, n: EVIL, nm: EVIL, pts: [{ n: EVIL, lat: 37.5, lon: 127 }, { n: 'B', lat: 37.6, lon: 127.1 }] },
      { id: 'e4', ty: 'trk', t: now, n: EVIL, nm: EVIL, pts: [[37.5, 127], [37.6, 127.1]] },
      { id: 'e5', ty: 'img', t: now, n: EVIL, tx: EVIL, url: 'https://ntfy.sh/file/x', sz: 10, w: 10, h: 10, img: 'wait' },
      { id: 'e6', ty: 'msg', t: now, n: 'me', mine: true, st: 'ok', tx: EVIL, to: [memId], acks: [{ n: EVIL }] },
    ];
    let th;
    try { th = parse(_teamThreadHtml()); } finally { TEAM.msgs = keep.msgs; TEAM.members.delete(memId); }
    out.team = { bad: bad(th), txt: shows(th, '<b class="pwn">'), n: th.querySelectorAll('.tm-msg').length };

    // ── 차트 목록(CDU CHARTS) ─────────────────────────────────────
    const saved = localStorage.getItem('savedCharts');
    const Q = "RK'Q\\X", QN = "1'2\\";   // 따옴표 · \ 가 든 공항 · 차트 번호 — 누르면 불리는 인자가 그대로여야 한다
    localStorage.setItem('savedCharts', JSON.stringify([
      { icao: Q, chartNum: QN, chartName: '따옴표 공항', airac: '2401', url: "https://x.test/q'.pdf", status: 'unverified' },
      { icao: 'RKSS', chartNum: EVIL, chartName: EVIL, airac: EVIL, url: "https://x.test/a'b.pdf", status: 'unverified' },
      { icao: EVIL, chartNum: '1-1', chartName: '바깥 공항', airac: '2401', url: 'https://x.test/c.pdf', status: 'unverified' },
    ]));
    try {
      setSolo('cdu'); switchMode('CHARTS'); await wait(150);
      if (expandedAirport !== 'RKSS') toggleExpand('RKSS'); await wait(150);
      const area = document.getElementById('mainContentArea');
      out.charts = { bad: bad(area), txt: shows(area, '<b class="pwn">'), rows: area.querySelectorAll('[data-onclick^="openChart("]').length };
      toggleExpand(EVIL); await wait(150);
      out.chartsGrp = { bad: bad(area), grpTxt: shows(area, '바깥 공항') };
      toggleExpand(Q); await wait(150);
      const qRow = area.querySelector('[data-onclick^="openChart("]'), qHdr = document.getElementById('chart-hdr-' + Q);
      const call = el => { try { const s = _ihParse(el.getAttribute('data-onclick')).filter(x => x.fn)[0]; return [s.fn, ...s.args.map(a => a.v)]; } catch (e) { return ['오류 ' + e.message]; } };
      out.quote = { row: qRow && call(qRow), hdr: qHdr && call(qHdr), del: call(area.querySelector('.chart-del-one')), star: !!(qRow && qRow.querySelector('.ch-star')), bad: bad(area) };
    } finally {
      if (saved == null) localStorage.removeItem('savedCharts'); else localStorage.setItem('savedCharts', saved);
      expandedAirport = null;
      try { switchMode('HOME'); setSolo('map'); } catch (e) {}
    }

    out.whole = bad(document);
    out.pwn = typeof window.__pwn;
    return out;
  }, EVIL);

  t.ok(r.notamPop.bad === 0 && r.notamPop.txt, `NOTAM 설명창 — 번호 · 본문이 글자로만 (${JSON.stringify(r.notamPop)})`);
  t.ok(r.notamPanel.bad === 0 && r.notamPanel.txt, `NOTAM 창 — 지도에 없는 고시보 목록도 글자로만 (${JSON.stringify(r.notamPanel)})`);
  t.ok(r.notamFile.bad === 0 && r.notamFile.txt, 'NOTAM 창 — 불러온 파일 이름도 글자로만');
  t.ok(r.team.bad === 0 && r.team.txt && r.team.n === 6, `팀 대화 — 보낸 이 · 받는 이 · 글 · 포인트 · 트랙 · 사진 설명 · 받음 표시가 글자로만 (${JSON.stringify(r.team)})`);
  t.ok(r.charts.bad === 0 && r.charts.txt && r.charts.rows >= 1, `차트 목록 — 차트 번호 · 이름 · AIRAC 이 글자로만, ★ 이 붙는 줄 모양은 그대로 (${JSON.stringify(r.charts)})`);
  t.ok(r.chartsGrp.bad === 0 && r.chartsGrp.grpTxt, '차트 목록 — 엉터리 공항 이름(묶음 머리 · 지우기 단추)도 글자로만');
  const q = r.quote, Q = "RK'Q\\X", QN = "1'2\\";
  t.ok(q.row && q.row[0] === 'openChart' && q.row[1] === Q && q.row[2] === QN && q.row[3] === 'https://x.test/q%27.pdf' &&
       q.hdr && q.hdr[0] === 'toggleExpand' && q.hdr[1] === Q && q.del[0] === 'chartDelOneAsk' && q.del[1] === Q && q.del[2] === QN && q.star && q.bad === 0,
    `차트 목록 — 이름에 따옴표 · \\ 가 있어도 누르면 그 차트 그대로 불린다 · ★ 도 붙는다 (${JSON.stringify(q)})`);
  t.ok(r.whole === 0 && r.pwn === 'undefined', `화면 어디에도 끼어든 요소 · 처리기가 없다 (${r.whole} · ${r.pwn})`);
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
