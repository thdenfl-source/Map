// 출시 준비 — 보안 정책(CSP) · 화면 글 속 호출 · 자료 중계(이 저장소 → 다른 저장소) · 앱 버전 · VWorld(설치형 앱) ·
// pdf.js 작업 파일(오프라인) · 설치형 앱 빌드 설정(Capacitor 8 · iOS 패치 · 출시 빌드 · 수집 워크플로)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, openAppHttp, swHas } from '../lib/env.mjs';
export const name = '출시 준비(CSP · 중계 · 버전 · 설치형 앱)';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const SW = read('sw.js');
// 자료 중계 저장소는 공개 저장소 skydata 하나다. 예비 저장소를 더했을 때의 차례(없으면 다음 저장소)는
// 시험 안에서 잠깐 하나(OTHER — 실제로는 없는 이름) 더해 보고 곧바로 뺀다.
const OWN = 'skydata', OTHER = 'relay-test-backup';

export async function run(filePage, t) {
  // ── 보안 정책 글 ──
  const html = read('index.html');
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const scriptSrc = (csp.match(/script-src ([^;]+)/) || [])[1] || '';
  t.ok(csp && /default-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), 'CSP 가 있다(default-src · object-src · base-uri)');
  t.ok(scriptSrc && !/unsafe-inline|unsafe-eval|\*/.test(scriptSrc), `script-src 에 unsafe-inline · unsafe-eval · * 이 없다 (${scriptSrc})`);
  t.ok(/worker-src 'self' blob:/.test(csp), 'worker-src 가 blob 작업 스레드(3D 지도)를 허락한다');

  // ── 진짜 출처에서, 보안 정책이 걸린 채로 ──
  const app = await openAppHttp(filePage.context().browser(), {
    init: () => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); },
  });
  const page = app.page;
  try {
    await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      const out = {};
      // 1) 바깥 글에 섞인 인라인 스크립트는 돌지 않는다
      const box = document.createElement('div');
      box.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onerror="window.__pwn=1"><button id="__x" onclick="window.__pwn2=1">x</button>';
      document.body.appendChild(box);
      document.getElementById('__x').click();
      await new Promise(r => setTimeout(r, 150));
      out.pwn = window.__pwn === 1 || window.__pwn2 === 1;
      box.remove();
      // 2) 화면 글 속 호출 — 인자 · this · event.stopPropagation · 부모 data-act 막기
      const got = [];
      // 화면 글 속 호출은 등록(appRegister)한 함수만 부른다
      appRegister({ __ihT: (...a) => got.push(a) });
      appRegister({ __ihParent: () => got.push(['parent']) });
      const wrap = document.createElement('div');
      wrap.setAttribute('data-act', '__ihParent');
      wrap.innerHTML = `<span id="__c1" data-onclick="event.stopPropagation(); __ihT('a b', -2.5, true, null, this)">c1</span>` +
        `<span id="__c2" data-onclick="__ihT('it\\'s')">c2</span>` +
        `<span id="__c3" data-onclick="fetch('https://example.com/x')">c3</span>`;
      document.body.appendChild(wrap);
      document.getElementById('__c1').click();
      out.c1 = got.length === 1 && got[0][0] === 'a b' && got[0][1] === -2.5 && got[0][2] === true && got[0][3] === null && got[0][4] && got[0][4].id === '__c1';
      got.length = 0;
      document.getElementById('__c2').click();
      out.c2 = got.length === 2 && got[0][0] === "it's" && got[1][0] === 'parent';   // 막지 않으면 부모도 불린다
      out.nativeBlocked = inlineResolve('fetch') === null && inlineResolve('alert') === null && typeof inlineResolve('switchMode') === 'function';
      wrap.remove();
      // 3) data-onchange · this.value=''
      const inp = document.createElement('input');
      inp.setAttribute('data-onchange', "__ihT(this.value); this.value=''");
      document.body.appendChild(inp);
      got.length = 0; inp.value = 'abc'; inp.dispatchEvent(new Event('change', { bubbles: true }));
      out.change = got.length === 1 && got[0][0] === 'abc' && inp.value === '';
      inp.remove();
      // 4) 지금 화면의 호출이 모두 해석된다
      out.parseBad = [...document.querySelectorAll('[data-onclick],[data-onchange]')]
        .map(el => el.getAttribute('data-onclick') || el.getAttribute('data-onchange'))
        .filter(c => { try { _ihParse(c); return false; } catch (e) { return true; } });
      // 5) 몇 화면을 열어 본다(층 패널 · 비행계획 · 설정)
      for (const m of ['FPL', 'SETTINGS', 'HOME']) { try { switchMode(m); } catch (e) { /* 없는 화면 */ } await new Promise(r => setTimeout(r, 120)); }
      try { if (typeof toggleLayerPanel === 'function') toggleLayerPanel(); } catch (e) { /* */ }
      await new Promise(r => setTimeout(r, 200));
      out.csp = window.__csp.filter(v => !/^script-src-elem data:|^img-src/.test(v) && !/__pwn/.test(v));
      out.cspAll = window.__csp.slice();
      return out;
    });
    t.ok(!r.pwn, '바깥 글에 섞인 onerror · onclick 스크립트는 돌지 않는다');
    t.ok(r.cspAll.some(v => /^script-src/.test(v)), '그 시도는 보안 정책 위반으로 잡힌다');
    t.ok(r.c1, '화면 글 속 호출 — 인자(글 · 음수 · true · null · this)와 event.stopPropagation(부모 data-act 막음)');
    t.ok(r.c2, '화면 글 속 호출 — 따옴표 이스케이프, 막지 않으면 부모 data-act 도 불린다');
    t.ok(r.nativeBlocked, '브라우저 내장 함수(fetch · alert)는 부르지 않는다');
    t.ok(r.change, "data-onchange — this.value 넘기기 · this.value='' 비우기");
    t.eq(r.parseBad.length, 0, `화면의 호출 글 전부 해석된다${r.parseBad.length ? ' — ' + r.parseBad.join(' | ') : ''}`);
    const inlineViol = r.cspAll.filter(v => /^script-src/.test(v)).length;
    t.ok(inlineViol <= 2, `앱이 켜지고 화면을 여는 동안 다른 스크립트 위반이 없다 (${r.cspAll.join(' | ') || '없음'})`);
    t.eq(app.page.errors.length, 0, `보안 정책 아래 페이지 오류 없음${app.page.errors.length ? ' — ' + app.page.errors.join(' | ') : ''}`);

    // ── 자료 중계: skydata — 예비 저장소를 더하면 차례로 ──
    const relay = await page.evaluate(async ([own, other]) => {
      const seen = [];
      const real = window.fetch;
      let mode = 'first404';
      window.fetch = async (u, init) => {
        seen.push(String(u));
        if (mode === 'first404' && String(u).includes('/' + own + '/')) return new Response('nf', { status: 404 });
        if (mode === 'abort') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
        if (mode === 'bothBad') return new Response('x', { status: 503 });
        return new Response('{"ok":1}', { status: 200 });
      };
      const out = {};
      try {
        out.only = relayUrls('atis-data', 'atis.json');
        DATA_RELAY_REPOS.push('thdenfl-source/' + other);
        out.urls = relayUrls('atis-data', 'atis.json');
        const r1 = await relayFetch('notam-data', 'notam.json', {});
        out.first = seen.slice(); out.r1 = (await r1.json()).ok === 1;
        seen.length = 0; mode = 'ok';
        await relayFetch('notam-data', 'notam.json', {});
        out.remember = seen.slice();
        seen.length = 0; mode = 'abort';
        try { await relayFetch('aip-data', 'aip.json', {}, '?t=1'); out.abort = 'none'; } catch (e) { out.abort = e.name; }
        out.abortTries = seen.length;
        seen.length = 0; mode = 'bothBad';
        try { await relayFetch('wx-data', 'sigmet.json', {}); out.bad = 'none'; } catch (e) { out.bad = e.message; }
        out.badTries = seen.length;
      } finally {
        window.fetch = real;
        if (DATA_RELAY_REPOS.length > 1) DATA_RELAY_REPOS.pop();
        for (const k in _relayGood) delete _relayGood[k];
      }
      out.prefix = APP_CACHE_PREFIX;
      out.after = DATA_RELAY_REPOS.slice();
      return out;
    }, [OWN, OTHER]);
    t.ok(relay.only.length === 1 && relay.only[0] === `https://raw.githubusercontent.com/thdenfl-source/${OWN}/atis-data/atis.json` &&
         relay.after.join() === `thdenfl-source/${OWN}`, `중계 주소는 공개 자료 저장소(${OWN}) 하나 (${relay.only.join(' | ')})`);
    t.ok(relay.urls[0] === `https://raw.githubusercontent.com/thdenfl-source/${OWN}/atis-data/atis.json` &&
         relay.urls[1] === `https://raw.githubusercontent.com/thdenfl-source/${OTHER}/atis-data/atis.json`, `예비 저장소를 더하면 ${OWN} 먼저, 그다음 예비`);
    t.ok(relay.r1 && relay.first.length === 2 && relay.first[1].includes(`/${OTHER}/`), `${OWN} 에 없으면(404) 예비 저장소 것을 받는다`);
    t.ok(relay.remember.length === 1 && relay.remember[0].includes(`/${OTHER}/`), '받아진 저장소를 기억해 다음엔 그것부터 본다');
    const swPrefix = (SW.match(/const APP_PREFIX = '([^']+)'/) || [])[1];
    t.ok(swPrefix && relay.prefix === swPrefix && (SW.match(/const CACHE = '([^']+)'/) || [])[1].startsWith(swPrefix),
      `앱의 캐시 이름 앞부분(APP_CACHE_PREFIX)이 sw.js 와 같다 (${relay.prefix})`);
    t.ok(relay.abort === 'AbortError' && relay.abortTries === 1, '중단(시간 초과)이면 다음 저장소로 넘어가지 않는다');
    t.ok(relay.bad === 'HTTP 503' && relay.badTries === 2, '둘 다 안 되면 마지막 오류를 던진다');

    // ── 앱 버전 ──
    const ver = await page.evaluate(async () => ({ v: APP_VERSION, label: await appVersionLabel(), cache: await appCacheVer() }));
    t.ok(/^\d+\.\d+\.\d+$/.test(ver.v), `APP_VERSION 이 x.y.z 모양 (${ver.v})`);
    t.ok(ver.label.startsWith(ver.v), `화면 버전 글 (${ver.label})`);

    // ── VWorld: 웹은 지금 주소, 설치형 앱은 등록 주소 ──
    const vw = await page.evaluate(() => {
      const out = { webDom: vworldDomain(), webTile: vworldTileQuery() };
      const keep = window.Capacitor;
      window.Capacitor = { isNativePlatform: () => true };
      try {
        out.natDom = vworldDomain(); out.natTile = vworldTileQuery(); out.natKey = vworldKey();
      } finally { if (keep === undefined) delete window.Capacitor; else window.Capacitor = keep; }
      return out;
    }).catch(e => ({ err: e.message }));
    t.ok(vw.webDom === '127.0.0.1' && vw.webTile === '', `웹: domain 은 지금 주소, 타일 주소엔 붙이지 않는다 (${vw.webDom})`);
    t.ok(vw.natDom === 'thdenfl-source.github.io' && vw.natTile === '?domain=thdenfl-source.github.io' && !!vw.natKey,
      `설치형 앱: 등록 주소를 domain 으로 넘긴다 (${vw.natTile || vw.err})`);
  } finally { await app.close(); }

  // ── 소스 · 설정 ──
  // pdf.js 는 처음 쓸 때 붙인다(appVendor) — 작업 파일 자리도 그때 정한다(00-app.js VENDOR_LIBS.pdf.init)
  const jsAll = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js').map(f => read('js/' + f)).join('\n');
  t.ok(!/cdnjs\.cloudflare\.com/.test(jsAll) && /workerSrc = 'vendor\/pdf\.worker\.min\.js'/.test(read('js/00-app.js')),
    'pdf.js 작업 파일은 앱 안의 사본(오프라인에서도 공항 정보를 읽는다)');
  t.ok(!/raw\.githubusercontent\.com\/thdenfl-source\/(Map|skydata)\//.test(jsAll), '앱 코드에 자료 주소를 직접 적지 않는다(relayFetch 를 쓴다)');
  // onclick 속성을 data-onclick 으로 바꾼 뒤 옛 이름으로 찾는 코드가 남으면 조용히 기능이 빠진다(★ 차트 단추가 그랬다)
  const oldSel = (jsAll.match(/\[on(click|change)[\]^*=]|getAttribute\(['"]on(click|change)['"]\)/g) || []);
  t.eq(oldSel.length, 0, `옛 onclick 속성으로 찾는 코드 없음${oldSel.length ? ' — ' + oldSel.join(', ') : ''}`);
  t.ok(swHas('js/00-app.js') && /<script defer src="js\/00-app\.js"><\/script>\s*<script defer src="js\/00-splash\.js">/.test(html),
    'js/00-app.js 를 맨 먼저 읽고 오프라인 캐시에 넣는다');
  // 수집 작업은 공개 저장소 skydata 에서 돈다 — 이 저장소(비공개일 수 있다)에 예약 수집이 남으면 Actions 사용 시간을 다 쓴다
  const wfLeft = ['aip', 'atis', 'notam', 'wx', 'chart'].filter(w => fs.existsSync(path.join(ROOT, `.github/workflows/${w}.yml`)));
  const sched = fs.readdirSync(path.join(ROOT, '.github/workflows')).filter(f => /schedule:/.test(read('.github/workflows/' + f)));
  t.ok(!wfLeft.length && !sched.length, `수집 · 예약 워크플로는 이 저장소에 없다(skydata 저장소에서 돈다)${wfLeft.concat(sched).length ? ' — ' + wfLeft.concat(sched).join(', ') : ''}`);
  // Cloudflare 배포 설정 · 앱 전용 중계(worker/index.js) — Worker 이름이 바뀌면 배포가 떨어지고, 중계 주소 꼴이 어긋나면
  // 위치 공유 · 동기화가 죽는다(2026-12 ntfy.sh 가 웹에서 올리는 글을 막아 옮겼다)
  const wr = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));
  const wk = read('worker/index.js'), ign = read('.assetsignore').split('\n').map(x => x.trim());
  t.ok(wr.name === 'map' && wr.main === 'worker/index.js' && wr.assets && wr.assets.directory === '.' && wr.assets.binding === 'ASSETS' &&
    wr.durable_objects.bindings.some(b => b.name === 'RELAY' && b.class_name === 'RelayTopic') && wr.migrations.some(m => (m.new_sqlite_classes || []).includes('RelayTopic')),
    "wrangler.jsonc — Worker 'map' · 화면 파일 · 중계(Durable Object, 무료 요금제의 SQLite 저장)");
  t.ok(['tests', 'scripts', 'worker', 'node_modules', '.git', 'wrangler.jsonc'].every(x => ign.includes(x)) && !ign.some(x => /^(js|css|vendor|data|points)$/.test(x)),
    '.assetsignore — 시험 · 도구 · 중계 스크립트는 화면 파일로 올리지 않는다(앱 파일은 그대로)');
  t.ok(/export class RelayTopic/.test(wk) && /acceptWebSocket/.test(wk) && /setWebSocketAutoResponse/.test(wk) && ["'json'", "'ws'", "'file'"].every(k => wk.includes(k)) &&
    /access-control-allow-origin': '\*'/.test(wk) && /SYNC_RELAY = 'https:\/\/map\.skycompass\.workers\.dev\/relay\/'/.test(jsAll) && !/https:\/\/ntfy\.sh/.test(jsAll),
    '중계 — 앱 주소(/relay/) · 읽기 · 실시간(WebSocket · 잠재우기) · 파일 · CORS, 앱에 ntfy.sh 주소가 남지 않았다');
  t.ok(/parts\[1\] === 'rooms'/.test(wk) && /ROOM_CODE_RE/.test(wk) && /ROOM_KEEP_S = 12 \* 3600/.test(wk) && /idFromName\(ROOMS_DO\)/.test(wk) && /ROOMS_DO = 'rooms:v1'/.test(wk) && /DELETE/.test(wk) &&
    /SYNC_RELAY \+ 'v1\/rooms'/.test(jsAll), "열린 방 목록(/relay/v1/rooms) — 번호 · 이름 · 비밀번호 여부만 · 12시간 알리지 않으면 뺀다 · 주제와 겹치지 않는 저장소 하나");
  t.ok(/parts\[1\] === 'keys'/.test(wk) && /KEYS_DO = 'keys:v1'/.test(wk) && /idFromName\(KEYS_DO\)/.test(wk) && /KEY_KEEP_S = 30 \* 86400/.test(wk) && /KEY_PER_ID = 3/.test(wk) && /KEY_PER_MIN/.test(wk) &&
    /SYNC_RELAY \+ 'v1\/keys'/.test(jsAll) && /admSeal\(/.test(jsAll),
    "관리자에게 맡긴 열쇠(/relay/v1/keys) — 봉한 상자만 · 그룹마다 3개 · 30일 · 분당 한도");
  t.ok(/pathname\.startsWith\('\/relay\/'\)\) return;/.test(SW), '서비스 워커는 중계(/relay/)를 가로채지 않는다(받아 두지 않는다)');
  // 설치형 앱(native/) · 안드로이드 빌드는 배포판(sky-compass)에만 있다 — 개발판은 웹앱만
  if (!fs.existsSync(path.join(ROOT, 'native'))) return;
  const pkg = JSON.parse(read('native/package.json'));
  t.ok(/^\^8\./.test(pkg.dependencies['@capacitor/android']) && /^\^8\./.test(pkg.devDependencies['@capacitor/cli']), 'Capacitor 8(안드로이드 대상 API 36)');
  t.ok(/patch-ios\.mjs/.test(pkg.scripts['ios:init']) && /patch-android\.mjs/.test(pkg.scripts['android:sync']), 'ios:init 이 iOS 패치를, android:sync 가 버전 · SDK 패치를 돌린다');
  const pa = read('native/scripts/patch-android.mjs');
  t.ok(/compileSdkVersion: 36/.test(pa) && /targetSdkVersion: 36/.test(pa) && /versionCode/.test(pa), 'patch-android — SDK 하한 36 · versionCode');
  const pi = read('native/scripts/patch-ios.mjs');
  t.ok(['NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription', 'NSLocalNetworkUsageDescription', 'UIBackgroundModes', 'MARKETING_VERSION'].every(k => pi.includes(k)),
    'patch-ios — 위치 · 로컬 네트워크 권한 문구 · 백그라운드 위치 · 버전');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'native/scripts/app-version.mjs')], { encoding: 'utf8' });
  const code = +(SW.match(/const CACHE = '[a-z]+-app-v(\d+)'/) || [])[1];
  t.ok(out.includes(`code=${code}`) && /name=\d+\.\d+\.\d+/.test(out), `app-version.mjs — 캐시 번호를 versionCode 로 (${out.trim().replace('\n', ' · ')})`);
  const rel = read('.github/workflows/android-release.yml');
  t.ok(/bundleRelease/.test(rel) && /android\.injected\.signing\.store\.file/.test(rel) && /com\.example\./.test(rel) && /secrets\.ANDROID_KEYSTORE_BASE64/.test(rel) && /rm -f/.test(rel),
    '출시 빌드 — 서명 AAB · 비밀값 · appId 확인 · 열쇠 지우기');
  t.ok(!/pull_request:/.test(read('.github/workflows/android.yml')) && /workflow_dispatch:/.test(read('.github/workflows/android.yml')), 'APK 빌드는 PR 마다 돌지 않는다 — 달라고 할 때만(손 실행)');
  const gi = read('.gitignore');
  t.ok(/\*\.jks/.test(gi) && /native\/android\//.test(gi), '.gitignore — 서명 열쇠 · 만들어지는 native 폴더');
}
