// 기기 점검 · 오류 보고(28-check.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '기기 점검 · 오류 보고';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    const out = {};
    const t0 = Date.now();
    const rows = await devCheckOpen();
    out.ms = Date.now() - t0;
    out.names = rows.map(x => x.name);
    out.sts = [...new Set(rows.map(x => x.st))];
    out.ui = document.getElementById('ck-body').innerText;
    out.relay = rows.find(x => /중계/.test(x.name));
    out.text = devCheckText(rows);
    window.__clip = null; const keepC = copyText; copyText = async s => { window.__clip = s; return true; };
    out.copied = await devCheckCopy(); out.clip = window.__clip; copyText = keepC;
    uiSheetClose('devcheck');
    // 다듬기
    out.s1 = errScrub('Cannot read lat 37.123456,127.987654 at https://thdenfl-source.github.io/Map/js/05-gps.js?v=3 for me@example.com key 87A3DC1E-7F8C-4BCE-A2F6-1A76DE643D75 id 123456',
      'at startGPS (https://thdenfl-source.github.io/Map/js/05-gps.js?v=3:120:15)');
    // 꺼져 있으면 보내지 않는다
    const keepF = window.fetch, sent = []; window.fetch = async (u, o) => { sent.push({ u, b: o && o.body, m: o && o.method }); return { ok: true }; };
    errRepOn = false; out.offQueued = errReport('uncaught', 'x', '');
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom 1', filename: 'https://a.test/js/x.js', lineno: 3, colno: 4 }));
    out.offSent = sent.length;
    // 켜기(확인 창 → 예)
    const keepU = uiConfirm; uiConfirm = async () => true; localStorage.removeItem('errRepDay');
    await errRepToggle(); out.on = errRepOn && localStorage.getItem('errRep') === '1';
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom at 37.5512, 126.9881', filename: 'https://a.test/js/x.js', lineno: 3, colno: 4 }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom at 37.5512, 126.9881', filename: 'https://a.test/js/x.js', lineno: 3, colno: 4 }));
    out.dup = _errQ.length;
    clearTimeout(_errTm); out.n = await errFlush();
    out.sent = sent.filter(x => String(x.u).startsWith(SYNC_RELAY));
    // 하루 한도
    for (let i = 0; i < 8; i++) errReport('uncaught', 'err ' + 'abcdefghij'[i], '');
    clearTimeout(_errTm); out.nLimit = await errFlush();
    out.preview = errRepPreview(); out.pv = document.querySelector('#ui-sheet') ? document.querySelector('#ui-sheet').innerText : '';
    uiSheetClose('errrep');
    await errRepToggle(); out.off = !errRepOn;
    uiConfirm = keepU; window.fetch = keepF; localStorage.removeItem('errRepDay');
    return out;
  });
  t.ok(['보안 연결(HTTPS)', '위치 권한', 'GPS 정확도', '나침반 · 자세 센서', '화면 꺼짐 막기', '저장 공간', '비행 기록 저장소(IndexedDB)', '카메라 QR 읽기', 'USB 수신기(ADS-B · AIS)', '주변 선박(Open Waters)'].every(n => r.names.includes(n)),
    `점검 항목 ${r.names.length}개 — 권한 · 센서 · 저장 · 장치 · 연결`);
  t.ok(r.ms < 15000 && r.relay && r.relay.st === 'bad' && /QR/.test(r.relay.v), `연결이 막히면 빨리 '닿지 않음'과 대안 (${r.ms}ms)`);
  t.ok(/✓/.test(r.ui) && /GPS 시험/.test(r.ui) && /보고서 복사/.test(r.ui), '점검 화면 — 결과 · GPS 시험 · 복사');
  t.ok(r.copied && /^\[기기 점검\]/.test(r.clip) && /■ 위치/.test(r.clip), '보고서 복사');
  t.ok(!/37\.12|127\.98|example\.com|87A3DC1E|123456|github\.io/.test(r.s1.msg) && /<05-gps\.js>/.test(r.s1.msg) && /<이메일>/.test(r.s1.msg), `오류 문장 다듬기 — "${r.s1.msg}"`);
  t.eq(r.s1.at, 'at startGPS (05-gps.js:120:15)', '위치는 파일 이름 · 줄 번호만');
  t.ok(!r.offQueued && r.offSent === 0, '꺼져 있으면 아무것도 보내지 않는다(기본 꺼짐)');
  t.ok(r.on && r.dup === 1 && r.n === 1, '켜면 보낸다 · 같은 오류는 한 번');
  t.ok(r.sent.length === 1 && r.sent[0].m === 'POST' && /^https:\/\/map\.skycompass\.workers\.dev\/relay\/skycompass-err-/.test(r.sent[0].u) && /^SkyCompass .* · uncaught\nboom at #, #\n@ x\.js:3:4$/.test(r.sent[0].b), `보내는 내용 — ${JSON.stringify(r.sent[0] && r.sent[0].b)}`);
  t.ok(r.nLimit === 4, `하루 5건까지 (${1 + r.nLimit}건)`);
  t.ok(/보내는 내용|위치/.test(r.pv) && r.off, '보내는 내용 미리 보기 · 다시 끄기');
  // 설정 → 앱 — 안드로이드 APK 받기 단추는 없다(공개 배포하지 않는다 — APK 는 PR 마다 파일로 건넨다)
  const apk = await page.evaluate(() => {
    switchMode('SETTINGS');
    const html = document.getElementById('mainContentArea').innerHTML;
    return { btn: !!document.querySelector('[data-act="apkDownload"]'), txt: /APK|안드로이드 앱/.test(html), fn: typeof apkDownload, dev: !!document.querySelector('#mainContentArea [data-act="switchMode"][data-arg*="DIAG"]') && !document.querySelector('#mainContentArea [data-act="devCheckOpen"]') };
  });
  t.ok(!apk.btn && !apk.txt && apk.fn === 'undefined' && apk.dev, `설정에 안드로이드 앱(APK) 받기가 없다 (${JSON.stringify(apk)})`);
  const doc = fs.readFileSync(path.join(ROOT, 'docs/device-checklist.md'), 'utf8');
  t.ok(['GPS', 'QR', 'USB', '화면 끄기', 'iOS', 'Android'].every(k => doc.includes(k)), '손으로 해 볼 점검 목록(docs/device-checklist.md)');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
