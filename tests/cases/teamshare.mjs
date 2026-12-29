// 위치 공유 그룹 — 두 기기(모니터링 · 항공기)를 띄우고, 둘 사이에 가짜 중계를 둔다.
// 진짜 중계(worker/index.js)와 같은 주소 꼴(POST /relay/주제 · GET /relay/주제/json?poll=1&since= · WebSocket /relay/주제/ws)로 받아 주고,
// 올라온 글을 그대로 쌓아 둔다 — 그래서 중계에 무엇이 실리는지(암호문만인지)도 본다.
//   · 그룹 만들기(비밀번호) · 틀린 비밀번호 · 비밀번호 없는 그룹 · 초대 링크
//   · 항공기 위치 → 모니터링 지도 · 그룹 화면
//   · Push: 메시지 · 포인트 · 트랙(조각내 보내기) → 항공기가 받아 폴더에 넣고 지도에
//   · 항공기 답장 · 받음(ack) · 다른 항공기에게 간 것은 안 보인다
//   · 실시간 연결(WebSocket)로 받기 · CDU 홈 띠 · 지도 칩 · 나가기
//   · 항공기끼리 — 공유 중인 항공기도 다른 항공기 위치를 본다 · 모니터링으로 바꾼 기기의 자리는 지운다
//   · 사진 — 줄이기(EXIF 지움) · 암호화해 파일로 올리기(?filename · ?message) · 받아 풀기 · 거르기 · 다시 받기
//   · 내 그룹 목록 — 나가도 남고 누르면 번호 · 비밀번호 없이 다시 들어간다 · 바꾸기 · 목록에서 지우기
import { openApp, openAppHttp } from '../lib/env.mjs';
export const name = '위치 공유 그룹';

const RELAY = 'https://map.skycompass.workers.dev/relay/';
function fakeRelay() {
  const msgs = [];
  let seq = 0;
  const st = { msgs, ws: false, wsOpen: 0, socks: new Set(), gets: 0, files: new Map(), uploads: [], fileFail: false, fileGets: 0, rooms: new Map(), roomReqs: [], roomsFail: false, keys: [] };
  const cors = { 'access-control-allow-origin': '*' };
  // 주소: /relay/<주제> · /relay/<주제>/json · /relay/<주제>/file/<id>.bin (worker/index.js 와 같은 꼴)
  st.handle = async route => {
    const req = route.request(), u = new URL(req.url());
    const parts = u.pathname.split('/').filter(Boolean).slice(1), topic = parts[0];
    // 관리자에게 맡긴 열쇠(/relay/v1/keys) — 봉한 상자 그대로(최근 것부터)
    if (parts[0] === 'v1' && parts[1] === 'keys') {
      const now = Math.floor(Date.now() / 1000);
      if (req.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ keys: [...st.keys].reverse(), now }) });
      if (req.method() === 'POST') { const b = JSON.parse(req.postData() || '{}'); st.keys.push({ id: b.id, box: b.box, seen: now, raw: req.postData() }); return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true}' }); }
      return route.fulfill({ status: 405, headers: cors, body: '{}' });
    }
    // 열린 방 목록(/relay/v1/rooms) — worker/index.js 와 같은 꼴
    if (parts[0] === 'v1' && parts[1] === 'rooms') {
      const m = req.method(), now = Math.floor(Date.now() / 1000);
      if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': '*' } });
      st.roomReqs.push({ m, body: req.postData() || '', q: u.search });
      if (m === 'GET') {
        if (st.roomsFail) return route.abort('connectionreset');
        const rooms = [...st.rooms.values()].sort((a, b) => b.seen - a.seen);
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ rooms, now }) });
      }
      if (m === 'DELETE') { st.rooms.delete(u.searchParams.get('code')); return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true}' }); }
      let b = {};
      try { b = JSON.parse(req.postData() || ''); } catch (e) { return route.fulfill({ status: 400, headers: cors, body: '{"error":"bad json"}' }); }
      if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(b.code || '') || !b.name) return route.fulfill({ status: 400, headers: cors, body: '{"error":"bad"}' });
      const old = st.rooms.get(b.code);
      st.rooms.set(b.code, { code: b.code, name: String(b.name).slice(0, 24), lock: !!b.lock, created: old ? old.created : now, seen: now });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true}' });
    }
    // 첨부 파일 받기 — 진짜 중계처럼 없거나 지워졌으면 404
    if (req.method() === 'GET' && parts[1] === 'file') {
      st.fileGets++;
      if (st.fileFail) return route.abort('connectionreset');
      const buf = st.files.get(String(parts[2] || '').replace(/\.[^.]*$/, ''));
      if (!buf) return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{"http":404,"error":"not found"}' });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/octet-stream', body: buf });
    }
    if (req.method() === 'POST' && parts.length === 1) {
      const m = { id: 'k' + (++seq).toString(36).padStart(4, '0') + Math.random().toString(36).slice(2, 8), time: Math.floor(Date.now() / 1000), event: 'message', topic, message: req.postData() || '' };
      // ?filename= — 몸통은 첨부 파일, 글은 ?message=
      const fname = u.searchParams.get('filename');
      if (fname) {
        const buf = req.postDataBuffer() || Buffer.alloc(0);
        const fid = 'f' + m.id;
        st.files.set(fid, buf);
        m.message = u.searchParams.get('message') || 'file';
        m.attachment = { name: fname, type: 'application/octet-stream', size: buf.length, expires: m.time + 3 * 3600, url: `${RELAY}${topic}/file/${fid}.bin` };
        st.uploads.push({ msg: m.message, buf });
      }
      msgs.push(m);
      for (const w of st.socks) if (w.topic === topic) { try { w.ws.send(JSON.stringify(m)); } catch (e) { /* 닫힘 */ } }
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(m) });
    }
    const since = Number(u.searchParams.get('since')) || 0;
    const list = msgs.filter(m => m.topic === topic && m.time >= since);
    if (parts[1] === 'json') {
      st.gets++;
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/x-ndjson', body: list.map(m => JSON.stringify(m) + '\n').join('') });
    }
    return route.abort();
  };
  // 실시간(WebSocket) — 연결하면 'open' · 지난 글, 그 뒤 올라오는 글. 'ping' → 'pong'. st.ws 가 거짓이면 곧바로 끊는다
  st.socket = ws => {
    const u = new URL(ws.url()), topic = u.pathname.split('/').filter(Boolean)[1];
    if (!st.ws) { ws.close({ code: 1011, reason: 'off' }); return; }
    st.wsOpen++;
    const w = { ws, topic };
    st.socks.add(w);
    ws.onMessage(d => { if (d === 'ping') ws.send('pong'); });
    ws.onClose(() => st.socks.delete(w));
    const since = Number(u.searchParams.get('since')) || 0;
    ws.send(JSON.stringify({ id: 'open', event: 'open', topic }));
    msgs.filter(m => m.topic === topic && m.time >= since).forEach(m => ws.send(JSON.stringify(m)));
  };
  st.attach = async p => {
    await p.route(/^https:\/\/map\.skycompass\.workers\.dev\/relay\//, st.handle);
    await p.routeWebSocket(/^wss:\/\/map\.skycompass\.workers\.dev\/relay\/[\w-]+\/ws/, st.socket);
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
      await relay.attach(p);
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
      for (let i = 0; i < 60 && !document.querySelector('#ui-sheet .sy-qr svg'); i++) await new Promise(res => setTimeout(res, 50));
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

    // ── 6. 실시간 연결(WebSocket) ─────────────────────────────────────
    // 읽기(poll)는 막아 두고 실시간 연결로만 받는지 본다(연결한 뒤 올라온 글도 그때그때)
    relay.ws = true;
    await A.evaluate(() => teamMsgSend('실시간 시험', []));
    await B.evaluate(() => { window.__keepPoll = teamPoll; teamPoll = async () => 0; _teamLiveClose(); TEAM.esNext = 0; TEAM.esFail = 0; _teamLive(true); });
    const live = await until(B, () => TEAM.msgs.some(x => x.tx === '실시간 시험'), null, 6000);
    await until(B, () => TEAM.esOk, null, 4000);
    await A.evaluate(() => teamMsgSend('연결 뒤 시험', []));
    const live2 = await until(B, () => TEAM.msgs.some(x => x.tx === '연결 뒤 시험'), null, 6000);
    // 살아 있나 묻기 — 'ping' 에 'pong' 이 오면 마지막 소식 시각(esAt)이 새로 된다
    const pg = await B.evaluate(async () => { TEAM.esPing = 0; TEAM.esAt = Date.now() - 100000; const a0 = TEAM.esAt; _teamLivePing(Date.now()); await new Promise(r => setTimeout(r, 400)); return { fresh: TEAM.esAt > a0 + 90000 }; });
    await B.evaluate(() => { teamPoll = window.__keepPoll; });
    // 중계가 연결을 끊으면 — 닫고 3초 뒤 다시 잇는다(그 사이 읽기로)
    relay.ws = false;
    await B.evaluate(() => { window.__es0 = TEAM.es; });
    for (const w of [...relay.socks]) { try { await w.ws.close({ code: 1011, reason: 'restart' }); } catch (e) { /* */ } }
    await until(B, () => TEAM.es !== window.__es0, null, 4000);
    const cut = await B.evaluate(() => ({ closed: TEAM.es !== window.__es0, fail: TEAM.esFail, next: TEAM.esNext > Date.now() }));
    t.ok(live && live2, '실시간 연결(WebSocket)로 받는다 — 지난 글도 · 연결 뒤 올라온 글도(읽기를 막아도)');
    t.ok(pg.fresh, "실시간 연결에 'ping' 을 보내고 'pong' 을 받는다");
    t.ok(cut.closed && cut.fail >= 1 && cut.next, `끊기면 기다렸다 다시 잇는다 (${JSON.stringify(cut)})`);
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
      await _teamHello();      // 만든 그룹의 첫 소식이 중계에 닿은 뒤(사람이 QR 을 찍는 때) — 바쁠 때 그룹 이름을 못 받던 것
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
    t.ok(oj.left && /내 그룹 2개에서 고르기/.test(oj.bar), `나가면 그룹 · 대화를 지우고 홈 띠는 '내 그룹'으로 (${oj.bar})`);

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
        await relay.attach(C);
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

    // ── 12. 사진 — 줄이기(EXIF 지움) · 암호화해 파일로 · 받아 풀기 · 받음 · 크게 보기 · Push · 거르기 · 다시 받기 ──
    {
      for (const p of [A, B]) {
        await p.evaluate(() => {
          // 시험 사진 — EXIF(APP1)에 위치 글을 넣어 둔다. 보낸 사진에 남으면 안 된다
          window.__mkPhoto = async (w, h, noise, secret) => {
            const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
            const g = cv.getContext('2d');
            if (noise) {
              const d = g.createImageData(w, h);
              for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.random() * 255; d.data[i + 1] = Math.random() * 255; d.data[i + 2] = (i >> 6) & 255; d.data[i + 3] = 255; }
              g.putImageData(d, 0, 0);
            } else {
              const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0a3d62'); gr.addColorStop(1, '#f6b93b');
              g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '120px sans-serif'; g.fillText('SKY', w / 3, h / 2);
            }
            const b = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.95));
            const u = new Uint8Array(await b.arrayBuffer());
            const pay = new TextEncoder().encode('Exif\0\0' + secret);
            const seg = new Uint8Array(4 + pay.length); seg[0] = 0xff; seg[1] = 0xe1; seg[2] = (pay.length + 2) >> 8; seg[3] = (pay.length + 2) & 255; seg.set(pay, 4);
            const out = new Uint8Array(u.length + seg.length); out.set(u.subarray(0, 2)); out.set(seg, 2); out.set(u.subarray(2), 2 + seg.length);
            return new File([out], 'IMG_0001.jpg', { type: 'image/jpeg' });
          };
          window.__has = (u8, s) => {
            const t = new TextEncoder().encode(s);
            outer: for (let i = 0; i + t.length <= u8.length; i++) { for (let j = 0; j < t.length; j++) if (u8[i + j] !== t[j]) continue outer; return true; }
            return false;
          };
        });
      }
      // 항공기(B) → 그룹 전체 — 대화 칸에 적어 둔 글이 설명으로
      const sent = await B.evaluate(async () => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const r = {};
        teamChatOpen(); await wait(50);
        r.cam = !!document.querySelector('#ui-sheet .tm-send [data-act="teamPhotoPick"]');
        const f = await window.__mkPhoto(2400, 1800, true, 'GPSLAT-SECRET-37.123');
        r.inSz = f.size;
        document.getElementById('tm-tx').value = '표류자 발견 — 남쪽';
        r.prep = await teamPhotoPrep(f, 'chat');
        const sh = document.querySelector('#ui-sheet .sh-body');
        r.prev = (sh.querySelector('.tm-prev img') || {}).src || '';
        r.meta = (sh.querySelector('.tm-imeta') || {}).textContent || '';
        r.cap = (document.getElementById('tm-icap') || {}).value || '';
        r.w = _tmImgDraft.w; r.h = _tmImgDraft.h; r.sz = _tmImgDraft.bytes.length;
        r.exif = window.__has(_tmImgDraft.bytes, 'GPSLAT-SECRET');
        sh.querySelector('[data-act="teamPhotoSend"]').click();
        for (let i = 0; i < 80 && !TEAM.msgs.some(x => x.ty === 'img' && x.mine && x.st === 'sent'); i++) await wait(100);
        const it = TEAM.msgs.find(x => x.ty === 'img' && x.mine);
        r.id = it && it.id; r.st = it && it.st; r.tx = it && it.tx;
        await wait(300);
        const th = document.getElementById('tm-thread');
        const im = th && th.querySelector(`img[data-img="${r.id}"]`);
        r.thImg = !!im && /^blob:/.test(im.src) && im.naturalWidth > 0;
        r.thTx = th ? th.textContent : '';
        return r;
      });
      const up = relay.uploads[relay.uploads.length - 1] || { msg: '', buf: Buffer.alloc(0) };
      t.ok(sent.cam && sent.prep && /^blob:/.test(sent.prev) && /×/.test(sent.meta) && /KB/.test(sent.meta) && /그룹 전체/.test(sent.meta) && sent.cap === '표류자 발견 — 남쪽',
        `대화 📷 → 미리 보기(크기 · 받는 쪽) · 대화 칸에 적은 글이 설명으로 (${sent.meta})`);
      t.ok(Math.max(sent.w, sent.h) <= 1600 && sent.sz <= 450 * 1024 && !sent.exif && sent.inSz > sent.sz,
        `사진을 줄인다 — 긴 변 ${Math.max(sent.w, sent.h)}px · ${Math.round(sent.sz / 1024)}KB(원본 ${Math.round(sent.inSz / 1024)}KB) · EXIF(위치) 지움`);
      t.ok(sent.st === 'sent' && sent.tx === '표류자 발견 — 남쪽' && sent.thImg && /표류자 발견/.test(sent.thTx), '보내면 내 대화에 사진 · 설명이 보인다');
      t.ok(up.buf.length > 1000 && up.buf[0] === 1 && !up.buf.includes(Buffer.from('JFIF')) && !up.buf.includes(Buffer.from('GPSLAT')) && /^NXTEAM\|/.test(up.msg) && !/표류자|HL9631/.test(up.msg),
        `중계에는 암호문만 — 파일(${up.buf.length}B) · 설명 모두`);
      // 모니터링(A)이 받는다
      const gotImg = await until(A, id => { teamPoll(); const it = TEAM.msgs.find(x => x.id === id); return !!it && it.img === 'ok'; }, sent.id, 12000);
      const rcv = await A.evaluate(async id => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const it = TEAM.msgs.find(x => x.id === id);
        const rec = await _teamImgGet(id);
        const u8 = rec ? new Uint8Array(rec.data) : new Uint8Array();
        const r = { w: it.w, h: it.h, tx: it.tx, url: it.url, jpg: u8[0] === 0xff && u8[1] === 0xd8, exif: window.__has(u8, 'GPSLAT-SECRET') };
        try { uiSheetClose(); } catch (e) { /* */ }
        teamChatOpen(); await wait(400);
        const im = document.querySelector(`#tm-thread img[data-img="${id}"]`);
        r.thImg = !!im && im.naturalWidth > 0;
        // 메모리의 주소를 버려도 — 기기(IndexedDB)에서 다시 꺼내 보인다
        _teamImgUrls.forEach(u => URL.revokeObjectURL(u)); _teamImgUrls.clear();
        teamChatOpen(); await wait(400);
        const im2 = document.querySelector(`#tm-thread img[data-img="${id}"]`);
        r.again = !!im2 && /^blob:/.test(im2.src) && im2.naturalWidth > 0;
        // 크게 보기 · 저장
        r.view = await teamImgView(id);
        const vs = document.querySelector('#ui-sheet .sh-body');
        r.vImg = !!vs.querySelector('.tm-view img'); r.vTxt = vs.textContent;
        window.__toasts.length = 0;
        r.save = await teamImgSave(id);
        r.saveToast = window.__toasts.join(' ');
        return r;
      }, sent.id);
      t.ok(gotImg && rcv.jpg && !rcv.exif && rcv.w === sent.w && rcv.h === sent.h && rcv.tx === '표류자 발견 — 남쪽' && rcv.thImg,
        `모니터링이 사진을 받아 풀어 대화에 보인다 (${rcv.w}×${rcv.h})`);
      t.ok(rcv.again, '받은 사진은 기기(IndexedDB)에 두어 다시 열어도 보인다');
      t.ok(rcv.view && rcv.vImg && /HL9631/.test(rcv.vTxt) && /표류자/.test(rcv.vTxt) && rcv.save === 'download' && /skycompass_HL9631_\d{8}_\d{4}\.jpg/.test(rcv.saveToast),
        `누르면 크게 · 저장 (${rcv.save} · ${rcv.saveToast})`);
      const acked = await until(B, id => { teamPoll(); const it = TEAM.msgs.find(x => x.id === id); return !!it && (it.acks || []).length > 0; }, sent.id, 10000);
      t.ok(acked, "받으면 보낸 항공기에 '받음'");
      // 모니터링 → 고른 항공기(Push '📷 사진')
      const ps = await A.evaluate(async bId => {
        const r = {};
        teamPushOpen(bId); teamPushTab('img');
        const sh = document.querySelector('#ui-sheet .sh-body');
        r.tab = /사진/.test(sh.textContent) && !!sh.querySelector('[data-act="teamPhotoPick"]');
        const f = await window.__mkPhoto(2000, 1500, false, 'GPSLAT-SECRET-2');
        r.prep = await teamPhotoPrep(f, 'push');
        r.to = _tmImgDraft.to.slice(); r.w = _tmImgDraft.w; r.h = _tmImgDraft.h;
        r.meta = document.querySelector('#ui-sheet .tm-imeta').textContent;
        document.getElementById('tm-icap').value = '수색 구역 사진';
        await teamPhotoSend();
        const it = TEAM.msgs.filter(x => x.ty === 'img' && x.mine).pop();
        r.id = it.id; r.st = it.st; r.chat = uiSheetIsOpen('teammsg');
        return r;
      }, bId);
      const gotPush = await until(B, id => { teamPoll(); const it = TEAM.msgs.find(x => x.id === id); return !!it && it.img === 'ok'; }, ps.id, 12000);
      const bp = await B.evaluate(id => { const it = TEAM.msgs.find(x => x.id === id) || {}; return { forMe: it.forMe, tx: it.tx, toast: window.__toasts.filter(x => /📷/.test(x)).join(' | ') }; }, ps.id);
      t.ok(ps.tab && ps.prep && ps.to.length === 1 && ps.to[0] === bId && Math.max(ps.w, ps.h) === 1600 && /HL9631/.test(ps.meta) && ps.st === 'sent' && ps.chat,
        `Push '📷 사진' — 고른 항공기에게 (${ps.w}×${ps.h} · ${ps.meta.split('받는 쪽')[1] || ''})`);
      t.ok(gotPush && bp.forMe && bp.tx === '수색 구역 사진' && /📷.*MON2.*사진/.test(bp.toast), `항공기가 받으면 '📷' 알림 (${bp.toast})`);
      // 거르기 — 중계에서 지워진 파일 · 다른 곳 주소 · 너무 큰 파일 · 바꿔치기한 파일 · 3시간 지난 소식
      const flt = await A.evaluate(async url => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const now = Date.now(), o = (id, extra) => Object.assign({ m: 'ACX001', n: 'HLX', r: 'ac', ty: 'img', id, to: [], t: now }, extra || {});
        const r = {}, F = SYNC_RELAY + teamTopic() + '/file/';
        r.other = teamHandle(o('imgothr1'), { url: SYNC_RELAY + 'navaid-team-gOTHERGROUP12345/file/abc.bin', size: 5000 });
        r.exp = teamHandle(o('imgexp01'), { url: F + 'zzzzzzzzzzzz.bin', size: 5000, expires: Math.floor(now / 1000) + 3600 });
        r.host = teamHandle(o('imghost1'), { url: 'https://evil.example/file/abc.bin', size: 5000 });
        r.big = teamHandle(o('imgbig01'), { url: F + 'abcdef.bin', size: 3 * 1024 * 1024 });
        r.swap = teamHandle(o('imgswap1'), { url, size: 5000, expires: Math.floor(now / 1000) + 3600 });
        r.old = teamHandle(o('imgold01', { t: now - 4 * 3600e3 }), { url: F + 'oldoldold.bin', size: 5000 });
        const st = id => (TEAM.msgs.find(x => x.id === id) || {}).img || '';
        for (let i = 0; i < 60 && !(st('imgexp01') === 'exp' && st('imgswap1') === 'bad' && st('imgold01') === 'exp'); i++) await wait(100);
        Object.assign(r, { sExp: st('imgexp01'), sSwap: st('imgswap1'), sOld: st('imgold01'), hasHost: TEAM.msgs.some(x => x.id === 'imghost1'), hasBig: TEAM.msgs.some(x => x.id === 'imgbig01'), hasOther: TEAM.msgs.some(x => x.id === 'imgothr1') });
        teamChatOpen(); await wait(100);
        r.thTxt = document.getElementById('tm-thread').textContent;
        return r;
      }, rcv.url);
      t.ok(flt.exp === 'msg' && flt.sExp === 'exp' && flt.sOld === 'exp' && /지워졌습니다/.test(flt.thTxt), `중계에서 지워진 사진(404 · 3시간 지남)은 '지워졌습니다' (${flt.sExp} · ${flt.sOld})`);
      t.ok(flt.swap === 'msg' && flt.sSwap === 'bad' && /열지 못했습니다/.test(flt.thTxt), `다른 사진 파일로 바꿔치기하면 풀리지 않는다 (${flt.sSwap})`);
      t.ok(flt.host === '' && !flt.hasHost && flt.big === '' && !flt.hasBig && flt.other === '' && !flt.hasOther, '중계 아닌 주소 · 다른 그룹 주제의 파일 · 2MB 넘는 파일은 받지 않는다');
      // 받다 끊기면 — 눌러서 다시
      relay.fileFail = true;
      const fs = await B.evaluate(async () => {
        const f = await window.__mkPhoto(800, 600, false, 'x');
        await teamPhotoPrep(f, 'chat'); await teamPhotoSend();
        return TEAM.msgs.filter(x => x.ty === 'img' && x.mine).pop().id;
      });
      const gotFail = await until(A, id => { teamPoll(); const it = TEAM.msgs.find(x => x.id === id); return !!it && it.img === 'fail'; }, fs, 12000);
      relay.fileFail = false;
      const rt = await A.evaluate(async id => {
        teamChatOpen();
        const tap = document.querySelector(`#tm-thread [data-imgbox="${id}"] .tap`);
        const r = { tap: !!tap && /다시/.test(tap.textContent) };
        if (tap) tap.click();
        for (let i = 0; i < 60 && (TEAM.msgs.find(x => x.id === id) || {}).img !== 'ok'; i++) await new Promise(res => setTimeout(res, 100));
        r.st = (TEAM.msgs.find(x => x.id === id) || {}).img;
        return r;
      }, fs);
      t.ok(gotFail && rt.tap && rt.st === 'ok', `받다 끊기면 '눌러서 다시' → 받는다 (${rt.st})`);
      // 그룹에서 나가면 기기에 둔 사진도 지운다
      const gc = await B.evaluate(async () => {
        const keys = async () => ((await _teamImgTx('readonly', st => st.getAllKeys())) || []).length;
        const n0 = await keys();
        try { uiSheetClose(); } catch (e) { /* */ }
        await teamLeave();
        await new Promise(res => setTimeout(res, 300));
        return { n0, n1: await keys() };
      });
      t.ok(gc.n0 >= 3 && gc.n1 === 0, `그룹에서 나가면 기기에 둔 사진도 지운다 (${gc.n0} → ${gc.n1})`);
    }

    // ── 13. 내 그룹 목록 — 만들었거나 들어갔던 그룹이 남아, 누르면 번호 · 비밀번호 없이 다시 들어간다 ──
    {
      // B: 2 에서 '제주 1편대'(비밀번호), 7 · 11 에서 '훈련'에 들어갔다가 12 에서 나갔다 — 지금은 그룹 없음
      const g0 = await B.evaluate(async () => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        window.__confirms = []; uiConfirm = async m => { window.__confirms.push(String(m)); return true; };
        const r = { id: TEAM.id, list: teamGroups().map(g => g.gname), raw: localStorage.getItem('teamGroups') || '' };
        setSolo('cdu'); switchMode('HOME');
        r.bar = document.querySelector('#mainContentArea [data-home="team"]').textContent;
        teamOpen(); await wait(50);
        const sh = document.querySelector('#ui-sheet .sh-body');
        r.sheet = sh.textContent;
        const MY = '.tm-glist:not(#tm-rooms) .tm-grp';          // '열린 방' 줄은 빼고 내 그룹만
        r.rows = sh.querySelectorAll(MY).length; r.x = sh.querySelectorAll(MY + ' [data-act="teamGroupForget"]').length;
        r.create = !!sh.querySelector('[data-act="teamCreateOpen"]');
        r.skip = SYNC_SKIP.test('teamGroups') && BACKUP_SKIP.test('teamGroups');
        // '제주 1편대'(비밀번호 그룹)를 누르면 — 비밀번호 없이 들어간다
        const row = [...sh.querySelectorAll(MY)].find(e => /제주 1편대/.test(e.textContent));
        row.querySelector('[data-act="teamSwitch"]').click();
        await wait(300);
        r.in = { code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, on: TEAM.on, conf: window.__confirms.length };
        r.keyOk = TEAM.key === (await _teamDerive(TEAM.code, 'pw-1234')).key;
        return r;
      });
      t.ok(!g0.id && /내 그룹 2개에서 고르기/.test(g0.bar) && g0.rows === 2 && g0.x === 2 && /훈련/.test(g0.sheet) && /제주 1편대/.test(g0.sheet) && g0.create && /내 그룹 2/.test(g0.sheet),
        `그룹이 없을 때 — 홈 띠 '${g0.bar}' · 그룹 화면에 내 그룹 ${g0.rows}개(✕) · 만들기`);
      t.ok(g0.list[0] === '훈련' && g0.list[1] === '제주 1편대' && !/pw-1234/.test(g0.raw) && g0.skip, `최근에 쓴 그룹부터 · 비밀번호는 두지 않음 · 동기화 · 백업에서 뺌 (${g0.list.join(', ')})`);
      t.ok(g0.in.code === mk.code && g0.in.gname === '제주 1편대' && g0.in.pw && !g0.in.on && g0.in.conf === 0 && g0.keyOk, "목록에서 누르면 번호 · 비밀번호 없이 들어간다(같은 열쇠) — 그룹이 없으면 묻지 않는다");
      // 그룹 안에서 — 머리의 '⇄ 내 그룹' → 목록 · 다른 그룹으로 바꾸기
      const g1 = await B.evaluate(async () => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        teamOpen(); await wait(50);
        const sw = document.querySelector('#ui-sheet .tm-gh [data-act="teamGroupsOpen"]');
        const r = { sw: sw ? sw.textContent : '' };
        sw.click(); await wait(50);
        const sh = document.querySelector('#ui-sheet .sh-body');
        const cur = sh.querySelector('.tm-glist:not(#tm-rooms) .tm-grp.cur');
        r.cur = cur ? cur.textContent : ''; r.curX = cur ? !!cur.querySelector('[data-act="teamGroupForget"]') : true;
        r.btns = !!sh.querySelector('[data-act="teamCreateOpen"]') && !!sh.querySelector('[data-act="teamJoinOpen"]');
        const other = [...sh.querySelectorAll('.tm-glist:not(#tm-rooms) .tm-grp:not(.cur)')].find(e => /훈련/.test(e.textContent));
        other.querySelector('[data-act="teamSwitch"]').click();
        await wait(300);
        r.conf = window.__confirms.pop() || '';
        r.code = TEAM.code; r.gname = TEAM.gname; r.list = teamGroups().map(g => g.gname).join(',');
        return r;
      });
      t.ok(/내 그룹 2/.test(g1.sw) && /제주 1편대/.test(g1.cur) && /지금 그룹/.test(g1.cur) && !g1.curX && g1.btns, `그룹 화면 '${g1.sw}' → 목록(지금 그룹 표시 · 새 그룹 · 번호로 들어가기)`);
      t.ok(g1.code === op.code && g1.gname === '훈련' && /훈련/.test(g1.conf) && /내 그룹' 목록에 남습니다/.test(g1.conf) && g1.list === '훈련,제주 1편대',
        '다른 그룹을 누르면 바꿀지 묻고 바꾼다 — 지금 그룹은 목록에 남는다');
      // 바꾼 그룹에서 소식이 통한다(모니터링 A 가 같은 '훈련' 그룹) — 저장해 둔 열쇠가 맞다
      const hiOk = await until(A, id => { teamPoll(); const p = TEAM.peers.get(id); return !!p && Date.now() - p.t < 20000; }, bId);
      t.ok(hiOk, '목록으로 들어간 그룹에서 모니터링과 소식이 통한다');
      // 목록에서 지우기 · 나가도 목록에는 남는다
      const g2 = await B.evaluate(async () => {
        const wait = ms => new Promise(res => setTimeout(res, ms));
        teamGroupsOpen(); await wait(50);
        const row = [...document.querySelectorAll('#ui-sheet .tm-glist:not(#tm-rooms) .tm-grp')].find(e => /제주 1편대/.test(e.textContent));
        row.querySelector('[data-act="teamGroupForget"]').click();
        await wait(100);
        const r = { forgetConf: window.__confirms.pop() || '', list1: teamGroups().map(g => g.gname).join(','), rows: document.querySelectorAll('#ui-sheet .tm-glist:not(#tm-rooms) .tm-grp').length };
        await teamLeave();
        r.leaveConf = window.__confirms.pop() || '';
        r.list2 = teamGroups().map(g => g.gname).join(',');
        setSolo('cdu'); switchMode('HOME');
        r.bar = document.querySelector('#mainContentArea [data-home="team"]').textContent;
        return r;
      });
      t.ok(/목록에서 지울까요/.test(g2.forgetConf) && g2.list1 === '훈련' && g2.rows === 1, `✕ — 묻고 목록에서 지운다 (${g2.list1})`);
      t.ok(/목록에 남아/.test(g2.leaveConf) && g2.list2 === '훈련' && /내 그룹 1개에서 고르기/.test(g2.bar), `나가도 목록에는 남는다 (${g2.bar})`);
    }

    // ── 14. 열린 방 목록 — 만들 때 '방 목록에 올리기' → 다른 기기의 위치 공유 화면에 뜨고, 눌러 들어간다 ──
    {
      const C = await openApp(page.context().browser(), {});           // 방을 만드는 쪽
      const D = await openApp(page.context().browser(), {});           // 목록에서 찾는 쪽
      try {
        for (const P of [C, D]) {
          await relay.attach(P);
          await P.evaluate(() => {
            window.__confirms = []; uiConfirm = async m => { window.__confirms.push(String(m)); return true; }; uiAlert = async () => {};
            localStorage.removeItem('teamCfg'); localStorage.removeItem('teamGroups');
            Object.assign(TEAM, { id: '', key: '', code: '', gname: '', pw: false, listed: false, on: false, mon: false, view: true }); TEAM.members.clear(); TEAM.msgs = [];
          });
        }
        relay.rooms.clear();
        // 만들기 칸 — '방 목록에 올리기'가 기본으로 켜져 있다. 비밀번호 없이 올리면 한 번 더 묻는다
        const mk = await C.evaluate(async () => {
          teamCreateOpen();
          const box = document.getElementById('tm-glist'), r = { def: !!(box && box.checked) };
          document.getElementById('tm-gname').value = '부산 <순찰>';
          document.getElementById('tm-me').value = 'HL9633';
          document.getElementById('tm-gpw').value = '';
          await teamCreateGo();
          r.code = TEAM.code; r.listed = TEAM.listed; r.ask = window.__confirms.some(x => /비밀번호 없이 방 목록에 올릴까요/.test(x));
          r.saved = JSON.parse(localStorage.getItem('teamCfg') || localStorage.getItem('navaid:teamCfg') || localStorage.getItem('navaid-dev:teamCfg') || '{}').ls;
          r.grp = (teamGroups().find(g => g.code === TEAM.code) || {}).ls;
          uiSheetClose();
          return r;
        });
        await C.waitForTimeout(300);
        const posted = relay.rooms.get(mk.code);
        t.ok(mk.def && mk.listed && mk.ask && mk.saved === true && mk.grp === true && posted && posted.name === '부산 순찰' && !posted.lock,
          `만들 때 '방 목록에 올리기'(기본 켜짐) — 중계 목록에 이름 · 번호만 (비밀번호 없이 올리면 한 번 더 묻는다) (${JSON.stringify({ ...mk, posted })})`);
        t.ok(relay.roomReqs.filter(x => x.m === 'POST').every(x => { const b = JSON.parse(x.body); return Object.keys(b).sort().join() === 'code,lock,name'; }),
          '방 목록에는 번호 · 이름 · 비밀번호 여부만 간다(위치 · 호출부호 · 열쇠 없음)');
        // 비밀번호 방 — 목록 끄고 만들면 올리지 않는다 · 걸고 올리면 🔒
        const pwRoom = await C.evaluate(async () => {
          const keep = { id: TEAM.id, key: TEAM.key, code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, listed: TEAM.listed };
          await teamCreate('비공개 편대', 'pw9', 'HL9633', false);
          const hidden = TEAM.code;
          await teamCreate('제주 2편대', 'pw7', 'HL9633', true);
          const locked = TEAM.code;
          uiSheetClose();
          return { hidden, locked, keep };
        });
        await C.waitForTimeout(300);
        t.ok(!relay.rooms.has(pwRoom.hidden) && relay.rooms.get(pwRoom.locked) && relay.rooms.get(pwRoom.locked).lock, "목록을 끄고 만든 방은 올리지 않는다 · 비밀번호 방은 🔒 로 올린다");

        // 찾는 쪽 — 위치 공유 화면에 '열린 방'
        await D.evaluate(() => { teamOpen(); });
        await D.waitForFunction(() => document.querySelectorAll('#tm-rooms [data-room]').length >= 2, null, { timeout: 5000 });
        const ls = await D.evaluate(code => {
          const rows = [...document.querySelectorAll('#tm-rooms [data-room]')].map(el => ({ code: el.dataset.room, tx: el.textContent }));
          return { rows, sec: /열린 방/.test(document.getElementById('ui-sheet').textContent), html: (document.querySelector(`#tm-rooms [data-room="${code}"]`) || {}).innerHTML || '' };
        }, mk.code);
        const rowP = ls.rows.find(r => r.code === mk.code), rowL = ls.rows.find(r => r.code === pwRoom.locked);
        t.ok(ls.sec && rowP && /부산 순찰/.test(rowP.tx) && /방금/.test(rowP.tx) && !/🔒/.test(rowP.tx) && rowL && /🔒/.test(rowL.tx) && /비밀번호 필요/.test(rowL.tx) && !ls.rows.some(r => r.code === pwRoom.hidden) && !/<순찰>|&lt;순찰/.test(ls.html),
          `그룹이 없는 기기의 위치 공유 화면에 '열린 방' — 이름 · 번호 · 🔒 · 언제 썼나 (${ls.rows.map(r => r.tx).join(' | ')})`);
        // 비밀번호 없는 방을 누르면 — 번호가 채워진 칸(비밀번호 칸 없음) → 호출부호만 넣고 들어간다
        const jn = await D.evaluate(async code => {
          await teamRoomPick(code);
          const r = { title: document.getElementById('ui-sheet').textContent.includes('방 들어가기'), code: document.getElementById('tm-code').value, pwField: !!document.getElementById('tm-jpw') };
          document.getElementById('tm-me').value = 'HL9634';
          r.ok = await teamJoinGo();
          r.id = TEAM.code; r.listed = TEAM.listed; r.gname = TEAM.gname; r.name = TEAM.name;
          return r;
        }, mk.code);
        t.ok(jn.title && jn.code === mk.code.slice(0, 4) + '-' + mk.code.slice(4) && !jn.pwField && jn.ok && jn.id === mk.code && jn.listed && jn.gname === '부산 순찰' && jn.name === 'HL9634',
          `열린 방을 누르면 번호를 채운 칸 — 호출부호만 넣고 들어간다 (${JSON.stringify(jn)})`);
        // 비밀번호 방을 누르면 — 비밀번호 칸이 있다. 틀리면 못 들어간다
        const jl = await D.evaluate(async code => {
          teamGroupsOpen(); await teamRoomsLoad();
          const mine = document.querySelector(`#tm-rooms .tm-grp.cur[data-room="${TEAM.code}"]`);
          await teamRoomPick(code);
          const r = { cur: !!mine, pwField: !!document.getElementById('tm-jpw') };
          return r;
        }, pwRoom.locked);
        t.ok(jl.cur && jl.pwField, `지금 그룹은 '지금 그룹'으로 표시 · 비밀번호 방은 비밀번호 칸이 함께 뜬다 (${JSON.stringify(jl)})`);
        // 전에 들어갔던 방 — 누르면 '내 그룹'처럼 바로(번호 · 비밀번호 없이)
        const back = await D.evaluate(async code => {
          await teamCreate('딴 방', '', 'HL9634', false);
          teamOpen(); teamGroupsOpen(); await teamRoomsLoad();
          const tag = (document.querySelector(`#tm-rooms [data-room="${code}"]`) || {}).textContent || '';
          await teamRoomPick(code);
          return { tag: /내 그룹/.test(tag), code: TEAM.code, listed: TEAM.listed };
        }, mk.code);
        t.ok(back.tag && back.code === mk.code && back.listed, `전에 들어갔던 방은 '내 그룹' 표시 · 누르면 바로 들어간다 (${JSON.stringify(back)})`);
        // 쓰는 동안 알리기 — 10분마다(그 사이는 보내지 않는다)
        const ping = await C.evaluate(async () => {
          await teamSwitch(teamGroups().find(g => g.gname === '부산 순찰').id);
          TEAM.listAt = Date.now(); const a = await _teamListPing();
          TEAM.listAt = Date.now() - TEAM_LIST_MS - 1000; const b = await _teamListPing();
          return { a, b };
        });
        t.ok(ping.a === false && ping.b === true, `방 목록 — 쓰는 동안 10분마다 아직 쓴다고 알린다 (${JSON.stringify(ping)})`);
        // 내리기 — 그룹 화면의 단추. 내리면 목록에서 빠지고 번호로는 계속
        const off = await C.evaluate(async () => {
          teamOpen();
          const btn = [...document.querySelectorAll('#ui-sheet .ui-btn')].find(b => /방 목록에 올라 있음/.test(b.textContent));
          const r = { btn: !!btn, tag: /목록/.test((document.querySelector('#ui-sheet .tm-gh') || {}).textContent || '') };
          await teamListToggle();
          r.listed = TEAM.listed; r.ask = window.__confirms.some(x => /방 목록에서 내릴까요/.test(x));
          r.btn2 = [...document.querySelectorAll('#ui-sheet .ui-btn')].some(b => /방 목록에 올리기/.test(b.textContent));
          r.sent = await _teamListPing(true);
          return r;
        });
        await C.waitForTimeout(300);
        t.ok(off.btn && off.tag && !off.listed && off.ask && off.btn2 && off.sent === false && !relay.rooms.has(mk.code),
          `그룹 화면에서 '방 목록에서 내리기' — 목록에서 빠지고 다시 알리지 않는다 (${JSON.stringify(off)})`);
        const on = await C.evaluate(async () => { await teamListToggle(); return { listed: TEAM.listed, ask: window.__confirms.some(x => /누구나 들어와 위치/.test(x)) }; });
        await C.waitForTimeout(200);
        t.ok(on.listed && on.ask && relay.rooms.has(mk.code), `다시 올리기 — 비밀번호가 없으면 누구나 들어온다고 알린다 (${JSON.stringify(on)})`);
        // 중계에 닿지 못하면 — 알리는 글
        relay.roomsFail = true;
        const fail = await D.evaluate(async () => { teamLeave && (TEAM.on = false); teamGroupsOpen(); const r = await teamRoomsLoad(); return { r, tx: document.getElementById('tm-rooms').textContent }; });
        relay.roomsFail = false;
        t.ok(fail.r === null && /받지 못했습니다/.test(fail.tx) && /번호 · QR/.test(fail.tx), `방 목록을 받지 못하면 그렇게 알린다 (${fail.tx})`);
        relay.rooms.clear();
        const empty = await D.evaluate(async () => { teamGroupsOpen(); await teamRoomsLoad(); return document.getElementById('tm-rooms').textContent; });
        t.ok(/아직 목록에 올린 방이 없습니다/.test(empty), '목록이 비었으면 어떻게 올리는지 알려 준다');
        t.eq(C.errors.length + D.errors.length, 0, '열린 방 — 페이지 오류 없음' + (C.errors.concat(D.errors).length ? ': ' + C.errors.concat(D.errors).join(' | ') : ''));
      } finally { await C.close(); await D.close(); }
    }

    // ── 15. 🛡 관리자 모드 — 그룹 열쇠를 관리자 열쇠로 봉해 맡기고, 관리자는 비밀번호 없이 모든 방에 들어간다 ──
    //   관리자 비밀번호는 시험에 적지 않는다 — 시험용 열쇠(시험 비밀번호)를 그 자리에서 만들어 ADM_KEYS 에 끼운다.
    //   진짜 ADM_KEYS 는 모양 · 틀린 비밀번호로 안 풀리는지만 본다.
    {
      const C = await openApp(page.context().browser(), {});           // 방을 만드는 쪽(비밀번호 방)
      const D = await openApp(page.context().browser(), {});           // 관리자
      try {
        for (const P of [C, D]) {
          await relay.attach(P);
          await P.evaluate(() => {
            window.__confirms = []; uiConfirm = async m => { window.__confirms.push(String(m)); return true; }; uiAlert = async () => {};
            localStorage.removeItem('teamCfg'); localStorage.removeItem('teamGroups'); localStorage.removeItem('admKey');
            Object.assign(TEAM, { id: '', key: '', code: '', gname: '', pw: false, listed: false, on: false, mon: false, view: true }); TEAM.members.clear(); TEAM.msgs = [];
          });
        }
        relay.keys.length = 0;
        // 진짜 관리자 열쇠 — 모양 · 비밀번호는 코드에 없다 · 틀린 비밀번호로 안 풀린다
        const real = await D.evaluate(async () => {
          const raw = b64Dec(ADM_KEYS.pub);
          const src = [...document.scripts].map(x => x.src).join(' ');
          return { len: raw.length, x04: raw[0] === 4, n: ADM_KEYS.lock.n, wrong: await admUnlock('not-the-password-1'), on: admIsOn(), differs: ADM_KEYS.pub !== FB_KEYS.pub, src: !!src };
        });
        t.ok(real.len === 65 && real.x04 && real.n >= 300000 && real.wrong === false && !real.on && real.differs,
          `진짜 관리자 열쇠 — P-256 공개 열쇠 · 31만 번 잠금 · 틀린 비밀번호로 안 풀림 · 건의사항 열쇠와 다름 (${JSON.stringify(real)})`);
        // 맡기기 — 그룹을 쓰는 기기가 열쇠를 관리자 열쇠로 봉해 올린다(하루 한 번)
        const TPW = 'dkssud!7', TPW_KO = '안녕!7';
        const K = await D.evaluate(async pw => {
          const S2 = crypto.subtle, b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
          const e = await S2.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
          const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
          const base = await S2.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
          const k2 = await S2.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 2000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
          const c = await S2.encrypt({ name: 'AES-GCM', iv }, k2, new TextEncoder().encode(JSON.stringify({ e: b64(await S2.exportKey('pkcs8', e.privateKey)) })));
          const K2 = { pub: b64(await S2.exportKey('raw', e.publicKey)), lock: { s: b64(salt), i: b64(iv), n: 2000, c: b64(c) } };
          Object.assign(ADM_KEYS, K2);
          return K2;
        }, TPW);
        await C.evaluate(K2 => Object.assign(ADM_KEYS, K2), K);
        const mk = await C.evaluate(async () => {
          await teamCreate('해경 비공개', 'secret-77', 'HL9640', false); uiSheetClose();
          const a = await teamEscrow(), b = await teamEscrow();         // 만든 직후 · 바로 또(하루 한 번)
          teamTick(); await new Promise(r => setTimeout(r, 300));
          return { id: TEAM.id, key: TEAM.key, code: TEAM.code, a, b, skip: SYNC_SKIP.test('admKey') && BACKUP_SKIP.test('admKey') && SYNC_SKIP.test('teamEsc') };
        });
        const esc = relay.keys.filter(k => k.id === mk.id);
        t.ok(mk.a === true && mk.b === false && esc.length === 1 && !esc.some(k => k.raw.includes(mk.key) || k.raw.includes(mk.code) || k.raw.includes('해경') || k.raw.includes('secret')) && mk.skip,
          `그룹을 쓰면 열쇠를 관리자 열쇠로 봉해 맡긴다 — 하루 한 번 · 중계에는 봉한 상자만(열쇠 · 번호 · 이름 · 비밀번호 없음) (${JSON.stringify({ a: mk.a, b: mk.b, n: esc.length })})`);
        // 로그인 — 시작 화면의 🛡 관리자(건의사항 오른쪽)
        const sp = await D.evaluate(() => {
          const f = document.getElementById('splash-fb'), a = document.getElementById('splash-adm');
          if (!f || !a) return null;
          const fr = f.getBoundingClientRect(), ar = a.getBoundingClientRect();
          return { act: a.dataset.act, row: f.parentElement === a.parentElement, right: ar.left >= fr.right - 1 || (fr.width === 0 && ar.width === 0) };
        });
        t.ok(sp && sp.act === 'adminOpen' && sp.row && sp.right, `시작 화면 — 💡 건의사항 오른쪽에 🛡 관리자 (${JSON.stringify(sp)})`);
        const login = await D.evaluate(async ([pw, ko]) => {
          const r = {};
          let ask = '';
          uiPrompt = async (m, d, o) => { ask = m + '|' + !!(o && o.password); return 'wrong-pass'; };
          let al = ''; uiAlert = async m => { al = String(m); };
          r.bad = await adminOpen(); r.badMsg = al; r.badOn = admIsOn(); r.ask = ask;
          uiPrompt = async () => ko;                                   // 한글 자판인 채로 친 같은 글쇠
          r.ok = await adminOpen(); r.on = admIsOn(); r.stored = !!localStorage.getItem('admKey') || !!localStorage.getItem('navaid:admKey') || !!localStorage.getItem('navaid-dev:admKey');
          r.sheet = document.getElementById('ui-sheet').textContent.includes('관리자 모드');
          await admRoomsLoad();
          r.rows = [...document.querySelectorAll('#adm-rooms [data-adm]')].map(e => ({ id: e.dataset.adm, tx: e.textContent }));
          r.settings = (() => { setSolo('cdu'); switchMode('SETTINGS'); return /🛡 관리자 모드/.test(document.getElementById('mainContentArea').textContent); })();
          return r;
        }, [TPW, TPW_KO]);
        const row = login.rows.find(x => x.id === mk.id);
        t.ok(!login.bad && /다릅니다/.test(login.badMsg) && !login.badOn && /관리자 비밀번호\|true/.test(login.ask) && login.ok && login.on && login.stored && login.sheet,
          `🛡 관리자 로그인 — 비밀번호 칸(가림) · 틀리면 거절 · 맞으면(한글 자판으로 쳐도) 관리자 모드 · 이 기기에 남는다 (${JSON.stringify({ ...login, rows: login.rows.length })})`);
        t.ok(row && /해경 비공개/.test(row.tx) && /🔒/.test(row.tx) && /비밀번호 없이/.test(row.tx) && login.settings, `관리자 화면 — 맡겨진 방이 모두(비밀번호 방도) · 설정 → 앱에도 🛡 관리자 모드 (${row && row.tx})`);
        // 비밀번호 없이 들어가기 → 같은 열쇠 · 메시지가 오간다 · 그룹 사람에게 🛡 가 보인다
        const jn = await D.evaluate(async id => {
          TEAM.name = 'ADMIN1';
          const ok = await teamAdminJoin(id); uiSheetClose();
          return { ok, id: TEAM.id, key: TEAM.key, code: TEAM.code, pw: TEAM.pw, gname: TEAM.gname, head: (() => { teamOpen(); const h = document.querySelector('#ui-sheet .tm-gh'); const x = h ? h.textContent : ''; uiSheetClose(); return x; })() };
        }, mk.id);
        t.ok(jn.ok && jn.key === mk.key && jn.code === mk.code && jn.pw && jn.gname === '해경 비공개' && /🛡 관리자/.test(jn.head), `관리자는 비밀번호 없이 들어간다 — 같은 그룹 열쇠 (${JSON.stringify({ ...jn, key: jn.key === mk.key })})`);
        await D.evaluate(() => teamMsgSend('관리자 확인'));
        const got = await until(C, () => { teamPoll(); return TEAM.msgs.some(m => m.tx === '관리자 확인'); }, null, 8000);
        const who = await C.evaluate(() => (TEAM.msgs.find(m => m.tx === '관리자 확인') || {}).n);
        t.ok(got && who === '🛡 ADMIN1', `그룹 사람에게는 관리자 이름 앞에 🛡 (${who})`);
        // 열린 방에서 비밀번호 방을 눌러도 — 관리자는 칸 없이 바로
        const pick = await D.evaluate(async () => {
          await teamCreate('딴 방', '', 'ADMIN1', false); uiSheetClose();
          return true;
        });
        const lc = await C.evaluate(async () => { await teamCreate('목록 비번 방', 'pw-x', 'HL9641', true); uiSheetClose(); await teamEscrow(true); return { code: TEAM.code, key: TEAM.key }; });
        await C.waitForTimeout(300);
        const rp = await D.evaluate(async code => { teamGroupsOpen(); await teamRoomsLoad(); const bar = !!document.querySelector('#ui-sheet .tm-admbar'); await teamRoomPick(code); return { bar, code: TEAM.code, key: TEAM.key, form: !!document.getElementById('tm-jpw') }; }, lc.code);
        t.ok(pick && rp.bar && rp.code === lc.code && rp.key === lc.key && !rp.form, `관리자는 '열린 방'의 비밀번호 방도 칸 없이 바로 들어간다 · 그룹 화면 위에 '🛡 모든 방' (${JSON.stringify({ ...rp, key: rp.key === lc.key })})`);
        // 끄기 — 이 기기의 관리자 열쇠를 지운다
        const off = await D.evaluate(async () => { const r = await adminOff(); return { r, on: admIsOn(), stored: !!(localStorage.getItem('admKey') || localStorage.getItem('navaid:admKey') || localStorage.getItem('navaid-dev:admKey')), msg: window.__confirms.some(x => /관리자 모드를 끌까요/.test(x)) }; });
        t.ok(off.r && !off.on && !off.stored && off.msg, '관리자 모드 끄기 — 묻고, 이 기기의 관리자 열쇠를 지운다');
        t.eq(C.errors.length + D.errors.length, 0, '관리자 모드 — 페이지 오류 없음' + (C.errors.concat(D.errors).length ? ': ' + C.errors.concat(D.errors).join(' | ') : ''));
      } finally { await C.close(); await D.close(); }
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
        await relay.attach(app.page);
        const rl = await app.page.evaluate(() => {
          setSolo('cdu'); switchMode('HOME');
          return { code: TEAM.code, gname: TEAM.gname, pw: TEAM.pw, mon: TEAM.mon, on: TEAM.on, n: TEAM.msgs.length, unread: TEAM.unread, groups: teamGroups().map(g => g.id).join(','),
            bar: document.querySelector('#mainContentArea [data-home="team"]').textContent };
        });
        t.ok(rl.code === 'K7QM2XPA' && rl.gname === '제주 1편대' && rl.pw && rl.mon && !rl.on && rl.n === 2 && rl.unread === 1 && /모니터링/.test(rl.bar) && rl.groups === 'gABCDEFGHIJKLMNO',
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
