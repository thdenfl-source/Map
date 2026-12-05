// 위치 공유 그룹 — 두 기기(모니터링 · 항공기)를 띄우고, 둘 사이에 가짜 중계(ntfy)를 둔다.
// 진짜 중계와 같은 주소 꼴(POST /주제 · GET /주제/json?poll=1&since= · GET /주제/sse)로 받아 주고,
// 올라온 글을 그대로 쌓아 둔다 — 그래서 중계에 무엇이 실리는지(암호문만인지)도 본다.
//   · 그룹 만들기(비밀번호) · 틀린 비밀번호 · 비밀번호 없는 그룹 · 초대 링크
//   · 항공기 위치 → 모니터링 지도 · 그룹 화면
//   · Push: 메시지 · 포인트 · 트랙(조각내 보내기) → 항공기가 받아 폴더에 넣고 지도에
//   · 항공기 답장 · 받음(ack) · 다른 항공기에게 간 것은 안 보인다
//   · 실시간 연결(SSE)로 받기 · CDU 홈 띠 · 지도 칩 · 나가기
//   · 항공기끼리 — 공유 중인 항공기도 다른 항공기 위치를 본다 · 모니터링으로 바꾼 기기의 자리는 지운다
import { openApp, openAppHttp } from '../lib/env.mjs';
export const name = '위치 공유 그룹';

function fakeRelay() {
  const msgs = [];
  let seq = 0;
  const st = { msgs, sse: false, gets: 0 };
  const cors = { 'access-control-allow-origin': '*' };
  st.handle = async route => {
    const req = route.request(), u = new URL(req.url());
    const parts = u.pathname.split('/').filter(Boolean), topic = parts[0];
    if (req.method() === 'POST' && parts.length === 1) {
      const m = { id: 'k' + (++seq).toString(36).padStart(4, '0') + Math.random().toString(36).slice(2, 8), time: Math.floor(Date.now() / 1000), event: 'message', topic, message: req.postData() || '' };
      msgs.push(m);
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(m) });
    }
    const since = Number(u.searchParams.get('since')) || 0;
    const list = msgs.filter(m => m.topic === topic && m.time >= since);
    if (parts[1] === 'json') {
      st.gets++;
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/x-ndjson', body: list.map(m => JSON.stringify(m) + '\n').join('') });
    }
    if (parts[1] === 'sse') {
      if (!st.sse) return route.abort('connectionrefused');
      const body = `retry: 60000\n\nevent: open\ndata: ${JSON.stringify({ id: 'open', event: 'open', topic })}\n\n` +
        list.map(m => `id: ${m.id}\ndata: ${JSON.stringify(m)}\n\n`).join('');
      return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }, cors), body });
    }
    return route.abort();
  };
  return st;
}
// 조건이 맞을 때까지(배경 읽기와 겹쳐도 결과만 본다)
const until = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);

export async function run(page, t) {
  const relay = fakeRelay();
  const A = page;                                                  // 모니터링
  const B = await openApp(page.context().browser(), {});           // 항공기
  try {
    // ── 0. 앱을 CDU 로 시작해도 — 첫 홈 화면에 위치 공유 띠(09-cdu 가 29-team 보다 먼저 홈을 그린다) ──
    const first = await A.evaluate(() => ({ bar: !!document.querySelector('#mainContentArea .home-keys .home-wide[data-home="team"]'),
      home: !!document.querySelector('#mainContentArea .home-keys [data-home="fpl"]') }));
    t.ok(first.home && first.bar, `앱을 열자마자 CDU 홈에 '위치 공유' 띠가 있다(홈을 다시 그리지 않아도) (${JSON.stringify(first)})`);
    for (const p of [A, B]) {
      await p.route(/^https:\/\/ntfy\.sh\//, relay.handle);
      await p.evaluate(() => {
        window.__alerts = []; window.__toasts = [];
        uiAlert = async m => { window.__alerts.push(String(m)); };
        uiConfirm = async () => true;
        const keepT = uiToast; uiToast = (m, ...a) => { window.__toasts.push(String(m)); return keepT(m, ...a); };
        localStorage.removeItem('teamCfg'); localStorage.removeItem('teamMsgs');
        Object.assign(TEAM, { id: '', key: '', code: '', on: false, mon: false, view: true }); TEAM.members.clear(); TEAM.msgs = []; TEAM.unread = 0;
      });
    }

    // ── 1. CDU 홈 띠 → 그룹 만들기(비밀번호) ─────────────────────────────
    const mk = await A.evaluate(async () => {
      setSolo('cdu'); switchMode('HOME');
      const bar = document.querySelector('#mainContentArea .home-wide[data-home="team"]');
      const r = { bar0: bar ? bar.textContent : '' };
      bar.click();
      await new Promise(res => setTimeout(res, 50));
      r.sheet0 = document.querySelector('#ui-sheet .sh-body').textContent;
      document.querySelector('#ui-sheet [data-act="teamCreateOpen"]').click();
      await new Promise(res => setTimeout(res, 50));
      r.form = ['tm-gname', 'tm-gpw', 'tm-me'].every(id => !!document.getElementById(id));
      r.pwType = document.getElementById('tm-gpw').type;
      document.getElementById('tm-gname').value = '제주 1편대';
      document.getElementById('tm-gpw').value = 'pw-1234';
      document.getElementById('tm-me').value = '<b>MON1</b>';
      r.url = await teamCreateGo();
      r.code = TEAM.code; r.pw = TEAM.pw; r.gname = TEAM.gname; r.name = TEAM.name;
      r.invite = document.querySelector('#ui-sheet .sh-body').textContent;
      r.qr = !!document.querySelector('#ui-sheet .sy-qr svg');
      r.cfg = localStorage.getItem('teamCfg') || '';
      teamMonitorStart();
      await new Promise(res => setTimeout(res, 300));
      switchMode('HOME');
      r.bar1 = document.querySelector('#mainContentArea [data-home="team"]').textContent;
      r.barOn = document.querySelector('#mainContentArea [data-home="team"]').classList.contains('on');
      return r;
    });
    t.ok(/위치 공유/.test(mk.bar0) && /그룹 만들기/.test(mk.bar0) && /그룹 만들기/.test(mk.sheet0) && /그룹 들어가기/.test(mk.sheet0), `CDU 홈 '위치 공유' 띠 → 그룹 만들기 · 들어가기 (${mk.bar0})`);
    t.ok(mk.form && mk.pwType === 'password', '그룹 이름 · 비밀번호(선택) · 내 호출부호 칸');
    t.ok(/#grp=[A-HJ-NP-Z2-9]{8}\.p$/.test(mk.url || '') && mk.pw && mk.gname === '제주 1편대' && mk.name === 'bMON1/b', `만들면 번호 8자리 · 비밀번호 그룹 표시(.p) · 이름 거르기 (${mk.url} · ${mk.name})`);
    t.ok(mk.qr && mk.invite.includes(`${mk.code.slice(0, 4)}-${mk.code.slice(4)}`) && /비밀번호는 따로/.test(mk.invite), '초대 화면 — 번호 · QR · 비밀번호는 따로 알리라는 안내');
    t.ok(!/pw-1234/.test(mk.cfg) && !/pw-1234/.test(mk.url) && JSON.parse(mk.cfg).key.length >= 40, '비밀번호는 저장 · 주소 어디에도 없다(열쇠만 남긴다)');
    t.ok(/모니터링/.test(mk.bar1) && mk.barOn, `모니터링을 켜면 홈 띠에 표시 (${mk.bar1})`);
    const topic = relay.msgs.length ? relay.msgs[0].topic : '';
    t.ok(/^navaid-team-g[\w-]{15}$/.test(topic) && !topic.includes(mk.code) && relay.msgs.every(m => /^NXTEAM\|/.test(m.message) && !/제주|MON1/.test(m.message)),
      `중계 주제는 번호의 해시 · 실리는 것은 암호문만 (${topic})`);

    // ── 2. 들어가기 — 틀린 비밀번호 · 비밀번호 없이 · 초대 링크 ─────────────────
    const jn = await B.evaluate(async code => {
      const r = {};
      r.bad = await teamJoinCode(code, 'wrong', 'HL9631'); r.badMsg = window.__alerts.pop() || ''; r.badId = TEAM.id;
      r.none = await teamJoinCode(code, '', 'HL9631'); r.noneMsg = window.__alerts.pop() || '';
      r.badCode = await teamJoinCode('IIII0000', '', 'x'); r.badCodeMsg = window.__alerts.pop() || '';
      // 초대 링크(#grp=번호.p) — 비밀번호 칸이 번호를 채운 채 뜬다
      r.link = await qrHandleText(`https://x.example/app/#grp=${code}.p`);
      r.codeField = (document.getElementById('tm-code') || {}).value || '';
      document.getElementById('tm-jpw').value = 'pw-1234';
      document.getElementById('tm-me').value = 'HL9631';
      r.ok = await teamJoinGo();
      r.gname = TEAM.gname; r.code = TEAM.code; r.name = TEAM.name;
      r.sheet = document.querySelector('#ui-sheet .sh-body').textContent;
      return r;
    }, mk.code);
    t.ok(jn.bad === false && /비밀번호가 맞지 않습니다/.test(jn.badMsg) && !jn.badId, '틀린 비밀번호 — 들어가지 않고 알려 준다');
    t.ok(jn.none === false && /비밀번호가 걸려/.test(jn.noneMsg), '비밀번호 그룹에 비밀번호 없이 — 비밀번호를 넣으라고 알려 준다');
    t.ok(jn.badCode === false && /8자리/.test(jn.badCodeMsg), '번호 꼴이 틀리면(I · O · 0 · 1) 알려 준다');
    t.ok(jn.codeField === `${mk.code.slice(0, 4)}-${mk.code.slice(4)}`, `초대 링크를 열면 번호가 채워진 들어가기 화면 (${jn.codeField})`);
    t.ok(jn.ok === true && jn.gname === '제주 1편대' && jn.code === mk.code && /항공기/.test(jn.sheet) && /모니터링/.test(jn.sheet), '맞는 비밀번호로 들어가면 그룹 이름을 알아 오고 역할(항공기 · 모니터링)을 고른다');

    // ── 3. 항공기 위치 → 모니터링 지도 ────────────────────────────────────
    const bId = await B.evaluate(async () => {
      await teamStart();
      gpsMode = true; S.lat = 33.51; S.lon = 126.49; S.alt = 1200; S.spd = 90; S.hdg = 75; TEAM.last = null;
      await teamSend(true);
      gpsMode = false;
      return TEAM.me;
    });
    const gotPos = await until(A, id => { teamPoll(); const m = TEAM.members.get(id); return !!m && m.lat === 33.51; }, bId);
    const mon = await A.evaluate(async id => {
      const m = TEAM.members.get(id), p = TEAM.peers.get(id);
      teamOpen();
      const sh = document.querySelector('#ui-sheet .sh-body');
      _mapStatusTick();
      const chip = [...document.querySelectorAll('#map-status .tm-chip')].map(c => c.textContent).join(' ');
      return { name: m && m.name, lat: m && m.lat, src: m && m.src, role: p && p.r, marks: TEAM.layer ? TEAM.layer.getLayers().length : 0,
        row: sh.textContent, push: !!sh.querySelector(`[data-act="teamPushOpen"][data-arg='["${id}"]']`), chip };
    }, bId);
    t.ok(gotPos && mon.name === 'HL9631' && mon.lat === 33.51 && mon.src === 'g' && mon.role === 'ac' && mon.marks === 1, `모니터링 지도에 항공기 위치 — GPS (${mon.name} · ${mon.lat} · ${mon.src})`);
    t.ok(/✈ HL9631/.test(mon.row) && mon.push && /모니터링 1대/.test(mon.chip), `그룹 화면에 항공기 줄 · [Push] · 지도 칩 '${mon.chip}'`);
    // ── 3-1. GPS 가 꺼져 있어도 — 지도에서 끌어 옮긴 자리 · 모의 비행 자리를 보낸다(출처를 함께) ──
    const drag = (p, lat, lon) => p.evaluate(([lat, lon]) => {
      acMarker.setLatLng([lat, lon]);
      acMarker.fire('drag', { latlng: L.latLng(lat, lon) });
      acMarker.fire('dragend');
    }, [lat, lon]);
    const memOf = (lat) => until(A, ([id, lat]) => { teamPoll(); const m = TEAM.members.get(id); return !!m && m.lat === lat; }, [bId, lat]);
    await B.evaluate(() => { gpsMode = false; S.running = false; });
    await drag(B, 33.7, 126.8);
    const bS = await B.evaluate(() => ({ lat: S.lat, lon: S.lon }));
    const gotHand = await memOf(33.7);
    const hand = await A.evaluate(id => {
      const m = TEAM.members.get(id); _teamDraw(); teamOpen();
      const e = TEAM.marks.get(id);
      return { src: m.src, lon: m.lon, row: document.querySelector('#ui-sheet .sh-body').textContent, label: e.m.options.icon.options.html, pop: String(e.m.getPopup().getContent()) };
    }, bId);
    t.ok(Math.abs(bS.lat - 33.7) < 1e-9 && gotHand && hand.src === 'm' && hand.lon === 126.8, `GPS 꺼짐 — 지도에서 끌어 옮기면 그 자리를 곧바로 보낸다 (${hand.src} · ${hand.lon})`);
    t.ok(/HL9631\s*수동/.test(hand.row) && /수동/.test(hand.label) && /수동\(지도에서 옮김\)/.test(hand.pop) && /실제 위치가 아닐 수/.test(hand.pop), '모니터링에는 \'수동\' 위치로 표시(목록 · 지도 이름표 · 설명창)');
    await B.evaluate(async () => { S.lat = 33.75; S.lon = 126.85; S.running = true; const p = teamSend(true); S.running = false; await p; });
    const gotSim = await memOf(33.75);
    const sim = await A.evaluate(id => { const m = TEAM.members.get(id); _teamDraw(); return { src: m.src, label: TEAM.marks.get(id).m.options.icon.options.html }; }, bId);
    t.ok(gotSim && sim.src === 's' && /모의/.test(sim.label), `모의 비행 자리는 '모의'로 (${sim.src})`);
    // GPS 가 켜져 있으면 끌어 옮겨도 위성 위치로 돌아간다 — 'GPS 끄고 이 자리로'를 고르면 그 자리를 보낸다
    await B.evaluate(() => { gpsMode = true; window.__toasts.length = 0; });
    await drag(B, 33.9, 126.95);
    const gt = await B.evaluate(async () => {
      const r = { toast: window.__toasts.join(' | ') };
      const el = [...document.querySelectorAll('.ui-toast')].find(x => /GPS 끄고 이 자리로/.test(x.textContent));
      const btn = el && el.querySelector('.ui-toast-act');
      r.btn = !!btn; if (btn) btn.click();
      await new Promise(res => setTimeout(res, 200));
      r.gps = gpsMode; r.lat = S.lat; r.lon = S.lon;
      return r;
    });
    const gotGps = await memOf(33.9);
    const gm = await A.evaluate(id => TEAM.members.get(id).src, bId);
    t.ok(/위성 위치로 돌아갑니다/.test(gt.toast) && gt.btn && gt.gps === false && gt.lat === 33.9 && gotGps && gm === 'm',
      `GPS 가 켜진 채 끌어 옮기면 알리고 — 'GPS 끄고 이 자리로'로 그 자리를 보낸다 (${JSON.stringify(gt).slice(0, 120)})`);

    const acBar = await B.evaluate(() => { setSolo('cdu'); switchMode('HOME'); return document.querySelector('#mainContentArea [data-home="team"]').textContent; });
    t.ok(/내 위치 보내는 중/.test(acBar), `항공기 쪽 홈 띠 (${acBar})`);

    // ── 4. Push — 메시지 · 포인트 · 트랙(조각) · 다른 항공기에게 간 것 ─────────────
    const n0 = relay.msgs.length;
    const ps = await A.evaluate(async id => {
      const r = {};
      teamPushOpen(id);
      const sh = document.querySelector('#ui-sheet');
      r.title = sh.querySelector('.sh-title').textContent;
      r.chipOn = !!sh.querySelector(`.tm-chip2.on[data-arg='["${id}"]']`);
      r.tabs = [...sh.querySelectorAll('.tm-tab')].map(x => x.textContent).join('|');
      document.getElementById('tm-ptx').value = '수색 구역 변경 — 새 포인트 확인 바람 <img src=x>';
      r.msgOk = await teamPushGo();
      r.chatOpen = uiSheetIsOpen('teammsg');
      r.pt = await teamPushPoints([{ name: '수색 A', lat: 33.30, lon: 126.40 }, { name: '수색 B', lat: 33.32, lon: 126.45 }], [id], '수색점');
      // 트랙 900점(구불구불) — 800점 아래로 줄이고, 커서 조각으로 나눈다
      const pts = []; for (let i = 0; i < 900; i++) pts.push({ lat: 33.2 + i * 0.0004 + Math.sin(i * 0.37) * 0.003, lon: 126.3 + Math.cos(i * 0.21) * 0.01 + i * 0.0003, altM: 300 + (i % 40) });
      r.trk = await teamPushTrack({ name: '수색 경로', pts }, [id]);
      r.other = await teamMsgSend('다른 항공기에게만', ['ZZZ999']);
      r.states = TEAM.msgs.filter(x => x.mine).map(x => x.st).join(',');
      return r;
    }, bId);
    const sent = relay.msgs.slice(n0);
    const parts = sent.filter(m => /^NXTEAMP\|/.test(m.message));
    t.ok(/Push/.test(ps.title) && ps.chipOn && /메시지/.test(ps.tabs) && /포인트/.test(ps.tabs) && /트랙/.test(ps.tabs), `Push 화면 — 받는 항공기 · 메시지 / 포인트 / 트랙 (${ps.tabs})`);
    t.ok(ps.msgOk && ps.chatOpen && ps.pt && ps.trk && ps.other && /^(sent,){3}sent$/.test(ps.states), `보내면 대화 화면에 '보냄' (${ps.states})`);
    t.ok(parts.length >= 2 && parts.every(m => m.message.length <= 3100) && sent.every(m => !/수색|HL9631/.test(m.message)), `큰 트랙은 조각(${parts.length})으로 · 모두 암호문`);

    const gotPush = await until(B, () => { teamPoll(); return TEAM.msgs.filter(x => !x.mine).length >= 3; }, null);
    await B.waitForTimeout(300);
    const rx = await B.evaluate(() => {
      const r = {};
      const got = TEAM.msgs.filter(x => !x.mine);
      r.kinds = got.map(x => x.ty).sort().join(',');
      r.other = got.some(x => /다른 항공기에게만/.test(x.tx || ''));
      r.unread = TEAM.unread;
      const fp = tpFolders().find(f => f.name === '받은 포인트(위치 공유)');
      r.pts = fp ? fp.pts.map(p => p.name).join(',') : '';
      const ft = tpTrkFolders().find(f => f.name === '받은 트랙(위치 공유)');
      const tr = ft && ft.trks[0];
      r.trk = tr ? { name: tr.name, n: tr.pts.length, alt: tr.pts[5].altM, show: tr.show } : null;
      r.toasts = window.__toasts.filter(m => /💬|📥/.test(m)).join(' | ');
      _mapStatusTick();
      r.chip = [...document.querySelectorAll('#map-status .tm-chip')].map(c => c.textContent).join(' ');
      setSolo('cdu'); switchMode('HOME');
      r.badge = (document.querySelector('#mainContentArea [data-home="team"] .hw-n') || {}).textContent || '';
      return r;
    });
    t.ok(gotPush && rx.kinds === 'msg,pt,trk' && !rx.other, `항공기가 메시지 · 포인트 · 트랙을 받는다 — 다른 항공기에게 간 것은 안 보인다 (${rx.kinds})`);
    t.ok(rx.pts === '수색 A,수색 B', `받은 포인트는 '받은 포인트(위치 공유)' 폴더에 (${rx.pts})`);
    t.ok(rx.trk && rx.trk.n >= 100 && rx.trk.n <= 800 && rx.trk.alt >= 300 && rx.trk.show && /수색 경로/.test(rx.trk.name), `받은 트랙은 '받은 트랙(위치 공유)' 폴더에 — 지도에 바로 (${rx.trk && rx.trk.n}점)`);
    t.ok(/💬 🖥 bMON1\/b: 수색 구역/.test(rx.toasts) && /📥/.test(rx.toasts), `받으면 알림 (${rx.toasts.slice(0, 80)}…)`);
    t.ok(rx.unread === 3 && rx.badge === '3' && /💬 3/.test(rx.chip), `안 읽은 수 — 홈 띠 · 지도 칩 (${rx.unread} · ${rx.badge} · ${rx.chip})`);

    // ── 5. 항공기 쪽 대화 — 글은 글로만 · 답장 · 받음 ───────────────────────
    const ch = await B.evaluate(async () => {
      const r = {};
      teamChatOpen();
      const th = document.getElementById('tm-thread');
      r.img = th.querySelectorAll('img').length; r.esc = /&lt;img src=x&gt;/.test(th.innerHTML);
      r.unread = TEAM.unread;
      r.quick = [...document.querySelectorAll('.tm-qk')].map(x => x.textContent).join(',');
      const inp = document.getElementById('tm-tx');
      inp.value = '수신 양호, 수색점으로 이동';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise(res => setTimeout(res, 400));
      r.cleared = inp.value === '';
      document.querySelector('.tm-qk').click();
      await new Promise(res => setTimeout(res, 400));
      r.mine = TEAM.msgs.filter(x => x.mine).map(x => `${x.tx}:${x.st}`).join(' / ');
      return r;
    });
    t.ok(ch.img === 0 && ch.esc && ch.unread === 0, '대화를 열면 읽음 · 받은 글의 HTML 은 글자로만');
    t.ok(/확인/.test(ch.quick) && /귀환/.test(ch.quick) && ch.cleared && /수신 양호, 수색점으로 이동:sent/.test(ch.mine) && /확인:sent/.test(ch.mine), `항공기도 메시지를 보낸다 — Enter · 빠른 답 (${ch.mine})`);
    // 받음(ack)은 2초 모아 한 번에
    const acked = await until(A, () => { teamPoll(); const m = TEAM.msgs.filter(x => x.mine); return m.length >= 4 && m.every(x => x.to.includes('ZZZ999') || (x.acks || []).length === 1); }, null, 10000);
    const ma = await A.evaluate(() => {
      const r = {};
      r.replies = TEAM.msgs.filter(x => !x.mine && x.ty === 'msg').map(x => `${x.n}:${x.tx}`).join(' / ');
      r.acks = TEAM.msgs.filter(x => x.mine).map(x => (x.acks || []).map(a => a.n).join('+')).join(',');
      teamChatOpen();
      r.thread = document.getElementById('tm-thread').textContent;
      r.dmSeen = /다른 항공기에게만/.test(r.thread);
      return r;
    });
    t.ok(/HL9631:수신 양호, 수색점으로 이동/.test(ma.replies) && /HL9631:확인/.test(ma.replies), `모니터링이 항공기 답장을 받는다 (${ma.replies})`);
    t.ok(acked && /받음 1 · HL9631/.test(ma.thread), `보낸 쪽에 '받음 1 · HL9631' (${ma.acks})`);
    t.ok(ma.dmSeen, '모니터링은 다른 항공기에게 간 것도 본다');

    // ── 6. 실시간 연결(SSE) ───────────────────────────────────────────
    // 읽기(poll)는 막아 두고 실시간 연결로만 받는지 본다
    relay.sse = true;
    await A.evaluate(() => teamMsgSend('실시간 시험', []));
    await B.evaluate(() => { window.__keepPoll = teamPoll; teamPoll = async () => 0; _teamLiveClose(); TEAM.esNext = 0; TEAM.esFail = 0; _teamLive(true); });
    const live = await until(B, () => TEAM.msgs.some(x => x.tx === '실시간 시험'), null, 6000);
    await B.evaluate(() => { teamPoll = window.__keepPoll; });
    relay.sse = false;
    t.ok(live, '실시간 연결(SSE)로 받는다(읽기를 막아도)');
    // 열린 채 조용해진 연결은 닫고 다시 잇는다(그 사이 읽기로)
    const wd = await B.evaluate(async () => {
      const fake = { close() { fake.closed = true; } };
      _teamLiveClose(); TEAM.es = fake; TEAM.esTopic = teamTopic(); TEAM.esOk = true; TEAM.esNext = 0; TEAM.esAt = Date.now() - 60000;
      teamTick(); const kept = TEAM.es === fake && !fake.closed;
      TEAM.esAt = Date.now() - 200000; teamTick();
      return { kept, closed: !!fake.closed, re: !!TEAM.es && TEAM.es !== fake };
    });
    t.ok(wd.kept && wd.closed && wd.re, `조용히 끊긴 실시간 연결은 2분 반 뒤 다시 잇는다 (${JSON.stringify(wd)})`);

    // ── 7. 비밀번호 없는 그룹 · QR 로 바로 · 나가기 ──────────────────────────
    const op = await A.evaluate(async () => {
      const url = await teamCreate('훈련', '', 'MON2');
      return { url, code: TEAM.code, pw: TEAM.pw };
    });
    const oj = await B.evaluate(async url => {
      const r = {};
      r.res = (await qrHandleText(url)).kind;
      r.code = TEAM.code; r.gname = TEAM.gname; r.msgs = TEAM.msgs.length; r.on = TEAM.on;
      await teamLeave();
      r.left = !TEAM.id && !localStorage.getItem('teamCfg') && !localStorage.getItem('teamMsgs');
      setSolo('cdu'); switchMode('HOME');
      r.bar = document.querySelector('#mainContentArea [data-home="team"]').textContent;
      return r;
    }, op.url);
    t.ok(!/\.p$/.test(op.url) && !op.pw && oj.res === 'done' && oj.code === op.code && oj.gname === '훈련' && oj.msgs === 0 && !oj.on, `비밀번호 없는 그룹 — 번호(QR)만으로 들어온다 · 지난 그룹 대화는 비운다 (${op.url.slice(-16)})`);
    t.ok(oj.left && /그룹 만들기/.test(oj.bar), '나가면 그룹 · 대화를 지우고 홈 띠가 처음으로');

    // ── 8. 받은 값 거르기 ─────────────────────────────────────────────
    const sec = await A.evaluate(() => {
      const r = {};
      r.badTo = teamHandle({ ty: 'msg', m: 'ZZ1', n: 'x', r: 'ac', id: 'abcdef', to: 'all', tx: 'hi', t: Date.now() });
      r.noId = teamHandle({ ty: 'msg', m: 'ZZ1', n: 'x', r: 'ac', id: '<x>', tx: 'hi', t: Date.now() });
      r.badPt = teamHandle({ ty: 'pt', m: 'ZZ1', n: 'x', r: 'ac', id: 'pt0001', pts: [{ n: 'a', la: 99, lo: 1 }], t: Date.now() });
      r.longTx = teamHandle({ ty: 'msg', m: 'ZZ1', n: 'x', r: 'ac', id: 'long01', tx: 'ㄱ'.repeat(5000), t: Date.now() });
      const it = TEAM.msgs.find(x => x.id === 'long01');
      r.len = it ? it.tx.length : -1;
      r.mine = teamHandle({ ty: 'msg', m: TEAM.me, n: 'x', id: 'mine01', tx: 'hi', t: Date.now() });
      r.nameOk = TEAM.peers.get('ZZ1') && TEAM.peers.get('ZZ1').name === 'x';
      return r;
    });
    t.ok(sec.badTo === 'msg' && sec.noId === '' && sec.badPt === '' && sec.len === 300 && sec.mine === '' && sec.nameOk, `받은 값 거르기 — 받는 이 · id · 좌표 · 글 길이(300) · 내 것 (${JSON.stringify(sec)})`);

    // ── 10. 지도 따라가기 — ✈ 내 위치 · 📡 추적기 ──────────────────────────
    const tk = await A.evaluate(async () => {
      const r = {}, wait = ms => new Promise(res => setTimeout(res, ms));
      try { uiSheetClose(); } catch (e) { /* */ }
      navGo('map'); await wait(200);
      if (followMode) toggleFollow();
      const now = Date.now();
      TEAM.members.clear(); TEAM.trails.clear();
      TEAM.members.set('AC1', { name: 'HL9631', lat: 33.40, lon: 126.30, alt: 1200, gs: 90, trk: 75, src: 'g', t: now });
      TEAM.members.set('AC2', { name: 'HL9632', lat: 33.60, lon: 126.90, alt: 900, gs: 80, trk: 120, src: 'm', t: now });
      _teamDraw();
      const btn = document.getElementById('follow-btn');
      r.label0 = btn.textContent;
      btn.click(); await wait(100);
      const pop = document.getElementById('follow-pop');
      r.popOpen = !!pop && pop.classList.contains('open');
      r.popTxt = pop ? pop.textContent : '';
      r.rows = pop ? pop.querySelectorAll('.fp-ac').length : 0;
      r.beside = pop.getBoundingClientRect().left >= btn.getBoundingClientRect().right - 1;
      pop.querySelector(`[data-act="teamTrackOn"][data-arg='["AC1"]']`).click(); await wait(900);
      r.trk = TRK.id; r.popClosed = !pop.classList.contains('open');
      r.label1 = btn.textContent; r.cls = btn.classList.contains('trk'); r.follow = followMode;
      let c = leafMap.getCenter(); r.c1 = [+c.lat.toFixed(4), +c.lng.toFixed(4)];
      r.drag = leafMap.dragging.enabled(); r.cross = document.getElementById('map-crosshair').style.display;
      r.coord = document.getElementById('center-coord').textContent;
      // 그 항공기가 움직이면 지도가 따라간다
      teamReceive({ m: 'AC1', n: 'HL9631', la: 33.45, lo: 126.38, a: 1300, g: 90, k: 75, p: 'g', t: Date.now() });
      _teamDraw(); await wait(1000);
      c = leafMap.getCenter(); r.c2 = [+c.lat.toFixed(4), +c.lng.toFixed(4)];
      // 다시 누르면 끈다
      btn.click(); await wait(100);
      r.off = !teamTrackActive() && /따라가기/.test(btn.textContent) && !btn.classList.contains('trk') && leafMap.dragging.enabled() && document.getElementById('map-crosshair').style.display === '' && !pop.classList.contains('open');
      // 전체 — 모두가 화면 안에
      btn.click(); await wait(100);
      document.querySelector(`#follow-pop [data-act="teamTrackOn"][data-arg='["*"]']`).click(); await wait(1000);
      const bb = leafMap.getBounds();
      r.all = TRK.all && [...TEAM.members.values()].every(m => bb.contains([m.lat, m.lon]));
      btn.click(); await wait(100);
      // 내 위치 — 종전 따라가기
      btn.click(); await wait(100);
      document.querySelector('#follow-pop [data-act="followMine"]').click(); await wait(200);
      r.mine = followMode && !teamTrackActive() && btn.classList.contains('active');
      btn.click(); await wait(100);
      r.mineOff = !followMode && !pop.classList.contains('open');
      // 추적 중 내 위치 따라가기가 켜지면(이륙 등) 추적기는 멈춘다
      teamTrackOn('AC2'); await wait(100);
      toggleFollow(); _teamTrackApply();
      r.yield = !teamTrackActive() && followMode && !btn.classList.contains('trk');
      toggleFollow();
      // 따라가던 항공기 소식이 끊기면 멈추고 알린다
      teamTrackOn('AC2'); await wait(100);
      window.__toasts.length = 0;
      TEAM.members.get('AC2').t = Date.now() - 11 * 60000; _teamDraw();
      r.gone = !teamTrackActive() && window.__toasts.some(m => /끊겨 추적기를 멈췄습니다/.test(m)) && leafMap.dragging.enabled();
      // 항공기 설명창에도 '추적기'
      const e = TEAM.marks.get('AC1'); r.popupBtn = !!e && /추적기/.test(String(e.m.getPopup().getContent()));
      // 그룹이 없으면 — 만들기로 안내
      const keep = TEAM.id; TEAM.id = '';
      btn.click(); await wait(100);
      r.noGrp = /위치 공유 그룹이 없습니다/.test(pop.textContent) && !!pop.querySelector('[data-act="teamOpen"]');
      followPopClose(); TEAM.id = keep;
      // 창 밖을 누르면 닫힌다
      btn.click(); await wait(50);
      document.getElementById('map').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      r.outside = !pop.classList.contains('open');
      TEAM.members.clear(); _teamDraw();
      return r;
    });
    t.ok(/따라가기/.test(tk.label0) && tk.popOpen && tk.beside && /내 위치/.test(tk.popTxt) && /추적기/.test(tk.popTxt) && tk.rows === 3 && /HL9631/.test(tk.popTxt) && /전체 2대/.test(tk.popTxt),
      `따라가기를 누르면 단추 옆에 '내 위치' · '추적기'(그룹 항공기 · 전체) (${tk.rows}줄)`);
    t.ok(tk.trk === 'AC1' && tk.popClosed && /추적기/.test(tk.label1) && tk.cls && !tk.follow && !tk.drag && tk.cross === 'none' && Math.abs(tk.c1[0] - 33.40) < 1e-3 && Math.abs(tk.c1[1] - 126.30) < 1e-3 && /📡 HL9631/.test(tk.coord),
      `추적기 — 그 항공기를 지도 가운데로 · 단추는 '추적기' · 가운데 좌표 이름표 (${tk.c1} · ${tk.coord.slice(0, 30)})`);
    t.ok(Math.abs(tk.c2[0] - 33.45) < 1e-3 && Math.abs(tk.c2[1] - 126.38) < 1e-3, `그 항공기가 움직이면 지도가 따라간다 (${tk.c2})`);
    t.ok(tk.off && tk.all, '다시 누르면 끈다 · 전체를 고르면 모두가 화면 안에');
    t.ok(tk.mine && tk.mineOff, "'내 위치'는 종전 따라가기 — 다시 누르면 끈다");
    t.ok(tk.yield && tk.gone, '내 위치 따라가기가 켜지거나 그 항공기 소식이 끊기면 추적기를 멈춘다');
    t.ok(tk.popupBtn && tk.noGrp && tk.outside, "항공기 설명창에 '추적기' · 그룹이 없으면 만들기로 안내 · 창 밖을 누르면 닫힌다");

    // ── 11. 항공기끼리 — 공유 중인 항공기도 같은 그룹의 다른 항공기 위치를 본다(모니터링 기기는 위치가 없다) ──
    {
      const C = await openApp(page.context().browser(), {});           // 둘째 항공기
      try {
        await C.route(/^https:\/\/ntfy\.sh\//, relay.handle);
        const cId = await C.evaluate(async code => {
          uiAlert = async () => {}; uiConfirm = async () => true;
          localStorage.removeItem('teamCfg'); localStorage.removeItem('teamMsgs');
          Object.assign(TEAM, { id: '', key: '', code: '', on: false, mon: false, view: true }); TEAM.members.clear(); TEAM.msgs = [];
          await teamJoinCode(code, '', 'HL9632');
          await teamStart();
          gpsMode = true; S.lat = 33.30; S.lon = 126.20; S.alt = 800; S.spd = 80; S.hdg = 200; TEAM.last = null;
          await teamSend(true);
          gpsMode = false;
          return TEAM.me;
        }, op.code);
        // 7 에서 만든 '훈련' 그룹 — 모니터링(A) · 항공기 둘(B · C)
        const aId = await A.evaluate(() => { if (!TEAM.mon) teamMonitorStart(); TEAM.members.clear(); TEAM.trails.clear(); _teamDraw(); return TEAM.me; });
        const bIn = await B.evaluate(async code => { try { uiSheetClose(); } catch (e) { /* */ } await teamJoinCode(code, '', 'HL9631'); _teamOn(); return TEAM.code === code && TEAM.on; }, op.code);
        const gotB = await until(B, id => { teamPoll(); return TEAM.members.has(id); }, cId);
        const ac = await B.evaluate(async ([cId, aId]) => {
          const wait = ms => new Promise(res => setTimeout(res, ms));
          _teamDraw();
          const r = { on: TEAM.on, n: TEAM.members.size, mon: TEAM.members.has(aId) };
          const e = TEAM.marks.get(cId);
          r.label = e ? e.m.options.icon.options.html : '';
          teamOpen();
          r.sheet = document.querySelector('#ui-sheet .sh-body').textContent;
          r.push = !!document.querySelector('#ui-sheet [data-act="teamPushOpen"]');
          uiSheetClose();
          setSolo('cdu'); switchMode('HOME');
          r.bar = document.querySelector('#mainContentArea [data-home="team"]').textContent;
          navGo('map'); await wait(200);
          if (followMode) toggleFollow();
          _mapStatusTick();
          r.chip = [...document.querySelectorAll('#map-status .tm-chip')].map(c => c.textContent).join(' ');
          document.getElementById('follow-btn').click(); await wait(100);
          const pop = document.getElementById('follow-pop');
          r.pop = pop ? pop.textContent : '';
          r.rows = pop ? pop.querySelectorAll('.fp-ac').length : 0;
          const b = pop && pop.querySelector(`[data-act="teamTrackOn"][data-arg='["${cId}"]']`);
          if (b) b.click();
          await wait(900);
          const c = leafMap.getCenter(); r.c = [+c.lat.toFixed(4), +c.lng.toFixed(4)]; r.trk = TRK.id;
          teamTrackOff('quiet');
          return r;
        }, [cId, aId]);
        t.ok(bIn && gotB && ac.on && ac.n === 1 && !ac.mon && /HL9632/.test(ac.label), `공유 중인 항공기도 같은 그룹의 다른 항공기 위치를 지도에 본다 — 모니터링 기기는 없다 (${ac.n}대)`);
        t.ok(/다른 항공기 1/.test(ac.sheet) && /✈ HL9632/.test(ac.sheet) && !ac.push, '그룹 화면 — 다른 항공기 줄(Push 는 모니터링만)');
        t.ok(/항공기 1대/.test(ac.bar) && /위치 공유 중 · 1대/.test(ac.chip), `CDU 홈 띠 · 지도 칩에 다른 항공기 수 (${ac.bar} · ${ac.chip})`);
        t.ok(ac.rows === 1 && /HL9632/.test(ac.pop) && ac.trk === cId && Math.abs(ac.c[0] - 33.30) < 1e-3 && Math.abs(ac.c[1] - 126.20) < 1e-3,
          `따라가기 → 추적기에 다른 항공기 · 지도가 따라간다 (${ac.rows}줄 · ${ac.c})`);
        // 모니터링으로 바꾸면 — 항공기였을 때 남은 자리를 다른 기기에서 지운다 · 모니터링이 보낸 위치는 두지 않는다
        const gotA = await until(A, id => { teamPoll(); return TEAM.members.has(id); }, cId);
        await C.evaluate(() => teamMonitorStart());
        const goneB = await until(B, id => { teamPoll(); return !TEAM.members.has(id); }, cId);
        const goneA = await until(A, id => { teamPoll(); return !TEAM.members.has(id); }, cId);
        const fake = await B.evaluate(() => {
          const k = teamHandle({ m: 'MONX01', n: 'MON9', r: 'mon', la: 33.1, lo: 126.1, a: 0, g: 0, k: 0, t: Date.now() });
          _teamDraw();
          return { k, has: TEAM.members.has('MONX01'), marks: TEAM.marks.size };
        });
        t.ok(gotA && goneB && goneA && fake.k === '' && !fake.has && fake.marks === 0,
          `모니터링으로 바꾼 기기의 자리는 지도에서 지운다 · 모니터링이 보낸 위치는 두지 않는다 (${gotA} · ${goneB} · ${goneA} · ${JSON.stringify(fake)})`);
        t.eq(C.errors.length, 0, '둘째 항공기 페이지 오류 없음' + (C.errors.length ? ': ' + C.errors.join(' | ') : ''));
      } finally { await C.close(); }
    }

    // ── 9. 다시 열기 — 그룹 · 모니터링 · 대화는 이어 가고, 항공기 위치 보내기는 저절로 켜지 않는다 ──
    {
      const app = await openAppHttp(page.context().browser(), {
        init: () => {
          const cfg = JSON.stringify({ id: 'gABCDEFGHIJKLMNO', key: 'q'.repeat(43), code: 'K7QM2XPA', gname: '제주 1편대', pw: true, name: 'MON1', me: 'ME0001', on: false, mon: true, view: true });
          const msgs = JSON.stringify({ id: 'gABCDEFGHIJKLMNO', list: [{ id: 'aaaa0001', ty: 'msg', from: 'X1', n: 'HL1', r: 'ac', to: [], t: Date.now() - 60000, tx: '안녕', unread: true }, { id: 'aaaa0002', ty: 'msg', from: 'ME0001', n: 'MON1', r: 'mon', to: [], t: Date.now() - 30000, tx: '확인', mine: true, st: 'sent', acks: [] }] });
          try { for (const p of ['navaid:', 'navaid-dev:']) { localStorage.setItem(p + 'teamCfg', cfg); localStorage.setItem(p + 'teamMsgs', msgs); } } catch (e) { /* */ }
        },
      });
      try {
        await app.page.route(/^https:\/\/ntfy\.sh\//, relay.handle);
        const rl = await app.page.evaluate(() => {
          setSolo('cdu'); switchMode('HOME');
          return { code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, mon: TEAM.mon, on: TEAM.on, n: TEAM.msgs.length, unread: TEAM.unread,
            bar: document.querySelector('#mainContentArea [data-home="team"]').textContent };
        });
        t.ok(rl.code === 'K7QM2XPA' && rl.gname === '제주 1편대' && rl.pw && rl.mon && !rl.on && rl.n === 2 && rl.unread === 1 && /모니터링/.test(rl.bar),
          `다시 열면 그룹 · 모니터링 · 대화(안 읽은 1)를 이어 간다 (${JSON.stringify(rl)})`);
        t.eq(app.page.errors.length, 0, '다시 열기 — 페이지 오류 없음' + (app.page.errors.length ? ': ' + app.page.errors.join(' | ') : ''));
      } finally { await app.close(); }
    }

    await A.evaluate(() => { try { uiSheetClose(); } catch (e) { /* */ } teamMonitorStop(); });
    t.eq(A.errors.length, 0, '모니터링 쪽 페이지 오류 없음' + (A.errors.length ? ': ' + A.errors.join(' | ') : ''));
    t.eq(B.errors.length, 0, '항공기 쪽 페이지 오류 없음' + (B.errors.length ? ': ' + B.errors.join(' | ') : ''));
  } finally {
    await B.close();
  }
}
