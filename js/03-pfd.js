// ─────────────────────────────────────────────────────────────
// 03-pfd.js — PFD 캔버스(자세·속도·고도·HSI)
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// PFD CANVAS
// ══════════════════════════════════════════════════════
const cvs = document.getElementById('pfd');
const ctx = cvs.getContext('2d');
let pfdDrawN = 0;   // 계기를 그리라고 부른 수 — 성능 진단(23-help)이 잰다(함수를 가로채지 않는다)

// ── 계기 글씨 배율 ────────────────────────────────────────────────
// 폰에서는 계기 글씨가 너무 작다. 속도·고도 테이프는 폭이 최소값(56px)에 걸려
// 있어서 글씨도 Math.max(...) 하한에 붙어 버리기 때문이다.
//
// 글꼴을 지정하는 자리가 예순 곳이 넘는다. 하나씩 고치면 반드시 어딘가를
// 빠뜨리고, 나중에 새로 그리는 곳이 생기면 또 어긋난다. 그래서 이 캔버스의
// font 지정 자체를 한자리에서 가로채 배율을 곱한다. 이 캔버스에만 건다 —
// CanvasRenderingContext2D.prototype 을 건드리면 지도·차트까지 함께 커진다.
let pfdFontScale = 1;
(function installPfdFontScale() {
  const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
  if (!d || !d.set) return;                    // 지원하지 않는 브라우저면 배율 없이 간다
  Object.defineProperty(ctx, 'font', {
    configurable: true,
    get() { return d.get.call(this); },
    set(v) {
      d.set.call(this, (pfdFontScale === 1) ? v
        : String(v).replace(/(\d*\.?\d+)px/, (m, n) => (parseFloat(n) * pfdFontScale).toFixed(2) + 'px'));
    },
  });
})();
// 배율을 바꾸면 곧바로 다시 그린다(설정을 바꾸고 화면을 기다리게 하지 않는다)
function setPfdFontScale(s) {
  const v = Math.max(1, Math.min(1.6, Number(s) || 1));
  if (v === pfdFontScale) return;
  pfdFontScale = v;
  try { drawPFD(); } catch (e) { _swallow(e); }
}

// 그림판 크기를 상자에 맞춘다 — 같은 값을 다시 넣어도 그림판을 비우고 새로 잡으므로 바뀐 때만 넣는다.
// 바꿨으면 true(그때만 다시 그리면 된다)
function resizePFD() {
  const el = document.getElementById('pfd-wrap');
  const w = el.clientWidth, h = el.clientHeight;
  if (cvs.width === w && cvs.height === h) return false;
  cvs.width = w; cvs.height = h;
  return true;
}

function drawPFD() {
  pfdDrawN++;
  // 화면 끄기(26-dark) 중에는 어느 길로 불려도 그리지 않는다 — 켜질 때 frameWake 가 다시 그린다
  if (typeof appDark === 'function' && appDark()) return;
  const W = cvs.width, H = cvs.height;
  // 패널이 접혀 있거나(전체화면 MAP·분할 전환 직후) 아직 레이아웃 전이면 W·H 가
  // 0 이 되고, usableH = H - 조작부높이 가 음수가 되어 계기 반지름까지 음수로
  // 내려간다. 그러면 ctx.arc 가 예외를 던지며 그 프레임의 계기 그리기가 통째로
  // 중단된다. 그릴 수 없는 크기면 조용히 건너뛴다.
  if (!(W >= 80) || !(H >= 80)) return;
  const ctrlEl = document.querySelector('.ctrl-bar');
  const CTRL_H = ctrlEl ? ctrlEl.offsetHeight : 80;
  const usableH = H - CTRL_H;
  // 좌우 기둥(속도·고도 테이프와 승강계)은 걷어냈다. 폭이 가로의 8.2% 로 묶여
  // 있어 그 안에서는 숫자를 키울 수가 없었고, 정확한 값은 맨 윗줄 상자(GS·HDG·ALT·VS)
  // 에서 읽는다. 그만큼 자세계와 나침반이 화면 폭을 통째로 쓴다.
  const aiX = 0, aiW = W;
  // 나침반 칸은 비율이 아니라 실제로 차지할 높이로 잡는다. 위·아래 두 띠에
  // 모서리 글자판(FMS·NAV1·NAV2·TAS/GS/OAT)이 들어가고 그 사이가 나침반이다.
  const bandH   = hsiBandH();
  const hsiR    = aiW * 0.40;                            // 폭에 걸릴 때의 반지름
  const hsiWant = Math.round(hsiR * 2 + bandH * 2 + 10);
  // 절반을 넘기지 않는다. 나침반 칸은 위·아래 띠에 글자판을 이고 있어 그냥
  // 두면 자세계보다 커진다 — "빈 바탕이 너무 넓다" 던 자리로 되돌아간다.
  let hsiH = Math.max(Math.round(usableH * 0.34),
                      Math.min(Math.round(usableH * 0.50), hsiWant));
  // GPS 로 날면서 AHRS(기기 기울기 자세)를 켜지 않았으면 자세 정보가 없다 — 그런데도
  // 하늘·땅 그림이 화면의 1/3 을 차지했다. 그때는 자세계를 줄이고 나침반에 자리를 준다
  // (맨 윗줄 GS·HDG·ALT·VS 와 짧은 자세 띠는 남긴다).
  const noAtt = pfdNoAttitude();
  if (noAtt) {
    const minAi = FMA_MARGIN + fmaStripH() + Math.round(64 * pfdFontScale);
    hsiH = Math.max(hsiH, Math.min(hsiWant, usableH - minAi));
  }
  const aiH  = usableH - hsiH;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  // ── 가로로 눕힌 폰(낮고 넓은 칸) — 자세계와 나침반을 옆으로 나란히 ──
  // 위아래로 쌓으면 640×360 에서 자세계가 20px 띠로 눌리고, 나침반 칸도 NAV1·NAV2
  // 상자가 겹칠 만큼 낮아진다. 쌓은 모양이 그렇게 망가질 때만 좌우로 나눈다 —
  // 세로 폰·태블릿은 종전 그대로다(pfdSideBySide).
  if (pfdSideBySide(W, usableH, aiH, hsiH)) {
    const lw = Math.round(W * 0.44);   // 나침반 칸이 네 귀퉁이 글자판을 이고 있어 조금 더 넓게
    pfdLastLayout = { mode: 'side', ai: { x: 0, y: 0, w: lw, h: usableH }, hsi: { x: lw, y: 0, w: W - lw, h: usableH } };
    drawAI(0, 0, lw, usableH);
    if (noAtt) drawNoAttitude(0, 0, lw, usableH);
    _hsiFit = true;
    try { drawHSI(lw, 0, W - lw, usableH); } finally { _hsiFit = false; }
    ctx.strokeStyle = '#1e1e1e'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(lw + 0.5, 0); ctx.lineTo(lw + 0.5, usableH); ctx.stroke();
    return;
  }
  pfdLastLayout = { mode: 'stack', ai: { x: aiX, y: 0, w: aiW, h: aiH }, hsi: { x: aiX, y: aiH, w: aiW, h: hsiH } };

  // 자세계와 나침반 사이 경계선
  ctx.strokeStyle = '#1e1e1e'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, aiH); ctx.lineTo(W, aiH); ctx.stroke();

  drawAI(aiX, 0, aiW, aiH);
  if (noAtt) drawNoAttitude(aiX, 0, aiW, aiH);
  drawHSI(aiX, aiH, aiW, hsiH);
}
// 좌우 배치일 때만 켠다 — 나침반 원 자리를 글자판 사이에서 찾는다(hsiFitCompass)
let _hsiFit = false;
function hsiFitCompass(x, y, w, h) {
  const R = hsiHitBoxes.filter(b => b.act === 'navSrc' || b.act === 'oat').map(b => [b.x, b.y, b.w, b.h]);
  if (hsiCrsBox) R.push([hsiCrsBox.x, hsiCrsBox.y, hsiCrsBox.w, hsiCrsBox.h]);
  const MARGIN = 10;
  let best = { cx: x + w / 2, cy: y + h / 2, r: 0 };
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 12; j++) {
    const cx = x + w * (0.25 + 0.5 * i / 24), cy = y + h * (0.3 + 0.4 * j / 12);
    let r = Math.min(cx - x, x + w - cx, cy - y, y + h - cy);
    for (const [rx, ry, rw, rh] of R) r = Math.min(r, Math.hypot(Math.max(rx - cx, 0, cx - rx - rw), Math.max(ry - cy, 0, cy - ry - rh)));
    r -= MARGIN;
    if (r > best.r + 0.5) best = { cx, cy, r };
  }
  return best;
}
// 마지막으로 그린 배치(검사 · 디버그용) — { mode:'stack'|'side', ai, hsi }
let pfdLastLayout = null;
// 좌우 배치로 바꿀 때 — 칸이 높이보다 넉넉히 넓고(가로 폰), 위아래로 쌓으면
// 자세계 그림이 120px 아래로 눌리거나 나침반 칸에 NAV 상자 둘이 위아래로 안 들어갈 때.
const PFD_SIDE_MIN_AI = 120;
function pfdSideBySide(W, usableH, aiH, hsiH) {
  if (!(W >= usableH * 1.3)) return false;
  const aiContent = aiH - (FMA_MARGIN + fmaStripH());
  const navNeed = 2 * (navCornerBoxSize().h + HSI_BOX_PAD * 2 + HSI_PAD) + 6;
  return aiContent < PFD_SIDE_MIN_AI || hsiH < navNeed;
}
function pfdNoAttitude() {
  try { return typeof gpsMode !== 'undefined' && gpsMode && typeof ahrsOn !== 'undefined' && !ahrsOn; } catch (e) { return false; }
}
// 자세 정보가 없다는 것을 자세계 위에 흐리게 덮어 알린다(값처럼 읽히지 않게)
function drawNoAttitude(x, y, w, h) {
  const top = y + FMA_MARGIN + fmaStripH();
  const hh = h - (top - y);
  if (hh < 20) return;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.fillRect(x, top, w, hh);
  const fs = Math.max(11, Math.round(13 * pfdFontScale));
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffcc44';
  ctx.font = `bold ${fs}px -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif`;
  ctx.fillText('AHRS 꺼짐 — 자세 정보 없음', x + w / 2, top + hh / 2 - fs * 0.7);
  ctx.fillStyle = '#9fb0bf';
  ctx.font = `${Math.max(10, Math.round(11 * pfdFontScale))}px -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif`;
  ctx.fillText('GPS 항법 중 · 위쪽 AHRS 로 켤 수 있습니다', x + w / 2, top + hh / 2 + fs * 0.75);
  ctx.restore();
}

// ── 나침반 칸 배색 ──────────────────────────────────────────────
// 종전에는 나침반 칸이 자세계의 '땅' 과 같은 갈색(#654321)이었다. 시뮬레이터
// 시절 두 칸이 이어져 보이게 하려던 색인데, 계기로 쓰기에는 두 가지가 걸렸다.
//   · 갈색은 밝기가 어중간하다. 그 위에 얹은 파랑(#44aaff)·초록 글자가
//     묻혔고, 고른 NAV 소스의 검은 바탕도 덜 튀었다.
//   · 자세계의 땅과 같은 색이라 두 계기의 경계가 한눈에 안 잡혔다.
// 지금은 짙은 청회색이다. 실제 EFIS(G1000 계열)의 HSI 칸이 쓰는 계열이고,
// 이 앱의 다른 어두운 부분(맨 윗줄 값 상자·조작부)과 한 식구가 된다.
// 하늘색 자세계 → 짙은 청회색 나침반 → 검은 조작부로 위에서 아래로 어두워져
// 세 칸의 경계가 색만으로 읽힌다.
// 검정에 너무 붙이지 않는다 — 고른 NAV 소스를 검은 바탕으로 표시하므로,
// 칸 바탕이 검정이면 그 표시가 사라진다(대비 1.5 를 남겨 두었다).
const HSI_BG   = '#1f2d3b';   // 나침반 칸 바탕
const HSI_FACE = '#2e404f';   // 나침반 원판 — 바탕보다 한 단계 밝게 띄운다
const HSI_RIM  = '#0a0f14';   // 원판 테두리(그림자 몫)
// 눈금은 원판 위에서 세 단계로 읽힌다(30° · 10° · 5°).
const HSI_TICK30 = '#e2e8ef', HSI_TICK10 = '#93a3b5', HSI_TICK5 = '#66768d';

// 나침반 위·아래에 두는 OAT·CRS 글자판 띠의 높이(두 줄) — 그 두 자리는
// 그대로 옆으로 눕혀 적는다. NAV 소스 세 자리(FMS·NAV1·NAV2)는 아래에서
// 따로 잰다(navCornerBoxSize) — 넉 줄로 세로로 쌓아 모양이 다르다.
function hsiBandH() { return Math.round(38 * pfdFontScale); }

const HSI_PAD     = 6;   // 모서리 글자판과 계기 가장자리 사이
const HSI_BOX_PAD = 5;   // NAV 상자 테두리와 글자 사이
// NAV 소스 한 자리 = 이름표 한 줄(FMS 등) + 값 세 줄(식별부호·방위·거리).
// 거리 줄에서 단위(nm)를 뗀 만큼 상자 폭이 줄어, 그 여유를 도로 글씨 키우는
// 데 썼다 — 상자가 나침반을 밀어내지 않는 한(hsiRadius) 최대한 키운 값이다.
// 이보다 더 키우면 이 상자 자체가 반지름을 정하는 자리(rNav)로 바뀌어
// OAT·CRS 상자(rOat)보다 먼저 나침반을 눌러 버린다.
const NAV_LBL_FS = 12;    // 1줄 — 이름표
const NAV_VAL_FS = 17;    // 2·3·4줄 — 식별부호·방위·거리
const NAV_LEAD   = 1.0;   // 줄 간격(글자 크기의 배수)

// NAV 상자가 실제로 차지할 폭·높이 — 내용이 아니라 '가장 넓을 수 있는 값'
// 으로 잰다. 단위를 뗀 "999.9"(거리 세 자리)가 방위(000°)나 식별부호(자료상
// 가장 긴 것도 넉 자)보다 여전히 넓어, 이 값이 늘 상자 폭을 정한다. 튜닝한
// 국이 바뀌어 글자 길이가 달라질 때마다 나침반이 커졌다 작아졌다 하면
// 계기가 산만해진다.
// 나침반 칸이 아주 낮을 때(가로 폰 · 안전영역) NAV 상자 글씨를 줄이는 배율 — drawHSI 가 그리는
// 동안만 1 아래로 내려간다(그 밖에서는 늘 1 — 검사 · 다른 셈이 종전 값을 그대로 본다).
let _hsiK = 1;
function navCornerBoxSize() {
  const FONT = 'Helvetica Neue, Arial, sans-serif';
  ctx.font = `bold ${NAV_VAL_FS * _hsiK}px ${FONT}`;
  const w = ctx.measureText('999.9').width;
  const valPx = NAV_VAL_FS * _hsiK * pfdFontScale, lblPx = NAV_LBL_FS * _hsiK * pfdFontScale;
  const h = Math.round(NAV_LEAD * lblPx + 3 * NAV_LEAD * valPx);
  return { w, h };
}
// OAT·CRS 상자 폭·높이(종전 그대로 — 이름표+값을 한 줄에 나란히 적는다).
function oatCornerBoxSize() {
  const FONT = 'Helvetica Neue, Arial, sans-serif';
  const lblFs = Math.round(11 * 1.3), valFs = Math.round(16 * 1.3);
  ctx.font = `bold ${lblFs}px ${FONT}`;
  const oatLbl = ctx.measureText('OAT').width, crsLbl = ctx.measureText('CRS').width;
  ctx.font = `bold ${valFs}px ${FONT}`;
  const oatVal = ctx.measureText('-99°C').width, crsVal = ctx.measureText('349°').width;
  return { w: Math.max(oatLbl + 5 + oatVal, crsLbl + 5 + crsVal), h: hsiBandH() };
}

// ── 나침반 반지름 — 네 귀퉁이 글자 상자를 건드리지 않는 최대값 ───────
// 반지름 r 인 원은 정사각형의 네 귀퉁이까지는 닿지 않는다. 종전에는 위·아래
// 전체 폭에 걸쳐 header 띠(hsiBandH)를 예약해, 그 귀퉁이 여유를 쓰지 못하고
// 원이 통째로 밀려났다. NAV 소스를 옆으로 눕히지 않고 세로로 좁게 쌓으면
// 귀퉁이 한 뙈기만 차지하므로, 원은 남은 자리(위아래·좌우 가운데)로 자란다.
//
// drawHSI 와 검사(tests)가 모두 이 함수를 부른다. 셈을 두 곳에 두면 한쪽만
// 고쳐져 어긋난다 — 이 계기에서 실제로 여러 번 그랬다.
function hsiRadius(w, h) {
  const nav = navCornerBoxSize();
  const oat = oatCornerBoxSize();
  const cx = w / 2, cy = h / 2;
  // 원 밖으로 튀어나오는 것들의 여유 — 테두리 링(+3, 굵기 3)과 기수 삼각형
  // 꼭짓점(+1)에 숨 쉴 틈을 더했다.
  const MARGIN = 10;
  const fit = (px, py) => Math.hypot(cx - px, cy - py) - MARGIN;
  // NAV 상자는 테두리(HSI_BOX_PAD)를 두르므로 안쪽 꼭짓점이 그만큼 더 들어간다
  const rNav = fit(HSI_PAD + HSI_BOX_PAD * 2 + nav.w, HSI_PAD + HSI_BOX_PAD * 2 + nav.h);
  // OAT·CRS 는 테두리가 없다
  const rOat = fit(HSI_PAD + oat.w, HSI_PAD + oat.h);
  // 귀퉁이를 피하는 셈만으로는 안 된다 — 폭이 높이보다 훨씬 넓은 화면(패드·
  // 데스크톱)에서는 대각선 거리가 항상 크게 나와, 원이 계기 위·아래 테두리를
  // 뚫고 나갈 수 있다. 칸 자체의 높이·폭도 그대로 지켜야 한다.
  const rBoxH = h / 2 - MARGIN, rBoxW = w / 2 - MARGIN;
  return Math.max(24, Math.min(rNav, rOat, rBoxH, rBoxW));
}

// ────────────────────────────────────────
// 맨 윗줄 — 지금 값 네 가지 (GS · HDG · ALT · VS)
// ────────────────────────────────────────
// 종전에는 여기가 FMA(오토파일럿 모드 표시줄)였다. ALT | HDG | IAS 세 칸에
// 어느 축을 자동조종이 잡고 있는지 적었는데, 이 앱에는 자동조종이 없다 —
// 조작부(FCP)를 내린 뒤로는 늘 같은 글자가 떠 있는 자리였다.
//
// 그 자리에 지금 값을 큼직하게 적는다. 좌우 테이프는 폭이 좁아(56~76px)
// 숫자를 더 키울 수가 없다. 테이프는 '흐름'(오르는 중인가·빠라지는 중인가)을
// 보는 것이고, 정확한 숫자는 여기서 읽는다.
//
// 왼쪽은 GS(대지속도)다. IAS 가 아니다 — 이 앱에는 대기속도계가 없고 이
// 숫자는 GPS 가 준 대지속도다. 계기에 IAS 라 적으면 없는 센서를 있는 것처럼
// 보이게 한다(바람 표시를 내린 것과 같은 이유다).
//
// ── 칸 크기 (drawAI 와 CDU 의 터치 판정이 함께 쓴다) ──
const FMA_MARGIN = 2;
const FMA_GAP    = 3;
// 라벨 22 · 값 26 — 계기에서 가장 크게 읽는 줄이다. 나침반 모서리 글자판
// (이름표 14 · 값 21)보다 한 단계 크다.
const FMA_LBL_H  = 26;                    // 이름표 줄
const FMA_VAL_H  = 34;                    // 값 상자
const FMA_BOX_H  = FMA_LBL_H + FMA_VAL_H; // 배율 1 일 때의 줄 높이
// 글씨가 배율을 따라 커지므로(pfdFontScale) 칸도 함께 커져야 한다.
// 종전에는 높이만 20px 로 못 박아 두어, 폰에서 글씨가 상자를 넘었다.
function fmaStripH() { return Math.round(FMA_BOX_H * pfdFontScale); }

function drawTopReadout(x, y, w) {
  const MARGIN = FMA_MARGIN, GAP = FMA_GAP;
  const N = 4;                                   // GS · HDG · ALT · VS
  const cellW = Math.floor((w - MARGIN * 2 - GAP * (N - 1)) / N);
  const lblH  = Math.round(FMA_LBL_H * pfdFontScale);
  const valH  = Math.round(FMA_VAL_H * pfdFontScale);
  const Y0    = y + MARGIN;

  const met = unitAlt === 'm';
  const vsShown = met ? S.vs * 0.00508 : S.vs;
  // 승강계 바늘과 같은 색 규칙 — 오르면 초록, 내리면 빨강, 그 사이는 회색
  const vsCol = S.vs > 50 ? '#00cc44' : S.vs < -50 ? '#ff6644' : '#bbbbbb';
  const vsTxt = met ? vsShown.toFixed(1)
                    : String(Math.round(vsShown / 10) * 10);   // fpm 은 10 단위로 — 1 단위는 떨림만 보인다
  // GPS 가 없거나 끊겼으면 이름표 글(예: 'GPS 없음 · 마지막 값') — 없으면 '' (17-ux.js)
  const stale = typeof uxGpsStaleTag === 'function' ? uxGpsStaleTag() : '';
  const cells = [
    { lbl: 'GS',  unit: S_LBL(), val: String(Math.round(S.spd * S_CV())), col: '#00e07a' },
    // 기수방위 — 나침반 꼭대기 삼각형이 가리키는 눈금과 같은 값이다.
    // 눈금은 '어느 쪽인가' 를 보는 것이고, 정확한 숫자는 여기서 읽는다.
    { lbl: 'HDG', unit: '°M', val: fmtA(toMag(S.hdg)), col: '#ffffff' },
    // 고도가 없으면(GPS 가 고도를 주지 않음) 옛 값을 그대로 보이지 않고 '---' 를 주황으로
    (typeof altValid === 'function' && typeof gpsMode !== 'undefined' && gpsMode && !altValid()) ? { lbl: 'ALT', unit: A_LBL(), val: '---', col: '#ffab40' }
      : { lbl: 'ALT', unit: A_LBL(), val: String(Math.round(S.alt * A_CV())), col: '#ffffff' },
    { lbl: 'VS',  unit: met ? 'M/S' : 'FPM',
      val: (Math.abs(S.vs) < 10 ? '0' : (S.vs > 0 ? '+' : '') + vsTxt), col: vsCol },
  ];

  ctx.save();
  ctx.textBaseline = 'middle';

  // 글씨는 칸에 들어갈 만큼만 키운다. 좁은 폰에서는 칸이 45px 밖에 안 되는데
  // 다섯 자리 고도(12500)를 설계 크기로 적으면 66px 이라 옆 칸을 침범한다.
  // 가장 넓은 값을 재서, 넘칠 때만 그 비율로 줄인다.
  const FONT = 'Helvetica Neue, Arial, sans-serif';
  const fit = (want, texts, room, min) => {
    ctx.font = `bold ${want}px ${FONT}`;
    const wide = Math.max(...texts.map(tx => ctx.measureText(tx).width));
    return wide <= room ? want : Math.max(min, Math.floor(want * room / wide));
  };
  // 계기에서 가장 자주 읽는 숫자들이다 — 이름표 22 · 값 26 을 목표로 잡고,
  // 칸에 안 들어가면 그만큼만 줄인다. 단위(KT·°M·FT·FPM)는 한 단계 작게 둔다.
  // 칸이 셋에서 넷으로 늘어 폭이 3/4 로 줄었으므로, 좁은 폰에서는 여기서
  // 재서 줄인 크기가 실제로 쓰인다.
  const valFs  = fit(26, cells.map(c => c.val), cellW - 6, 11);
  const lblFs  = fit(22, cells.map(c => c.lbl + ' ' + c.unit), cellW - 4, 8);
  const unitFs = Math.max(7, Math.round(lblFs * 0.72));

  for (let i = 0; i < N; i++) {
    const bx = x + MARGIN + i * (cellW + GAP);

    // 이름표 — 값보다 작게, 단위를 옆에 붙여 적는다
    ctx.textAlign = 'center';
    const c = cells[i];
    ctx.font = `bold ${lblFs}px Helvetica Neue, Arial, sans-serif`;
    const w1 = ctx.measureText(c.lbl).width;
    ctx.font = `${unitFs}px Helvetica Neue, Arial, sans-serif`;
    const w2 = ctx.measureText(c.unit).width;
    const gap2 = 3;
    let px = bx + (cellW - (w1 + gap2 + w2)) / 2;
    const ly = Y0 + lblH / 2;
    ctx.textAlign = 'left';
    ctx.font = `bold ${lblFs}px Helvetica Neue, Arial, sans-serif`;
    ctx.fillStyle = '#8fa3b8';
    ctx.fillText(c.lbl, px, ly);
    ctx.font = `${unitFs}px Helvetica Neue, Arial, sans-serif`;
    ctx.fillStyle = '#5a6a7a';
    ctx.fillText(c.unit, px + w1 + gap2, ly);

    // 값 상자
    const by = Y0 + lblH;
    ctx.fillStyle = '#000';
    ctx.fillRect(bx, by, cellW, valH);
    ctx.strokeStyle = '#446688'; ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, cellW - 1, valH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = c.col;
    ctx.font = `bold ${valFs}px Helvetica Neue, Arial, sans-serif`;
    if (stale) ctx.globalAlpha = 0.35;          // GPS 가 없으면 마지막 값 — 흐리게
    ctx.fillText(c.val, bx + cellW / 2, by + valH / 2 + 1);
    ctx.globalAlpha = 1;
  }
  // GPS 가 없을 때 — 값 줄 바로 아래 왼쪽에 '왜 흐린지' 를 적는다(17-ux.js). 값을 가리지 않는다.
  if (stale) {
    const tag = stale;
    ctx.font = `bold ${Math.max(10, Math.round(lblFs * 0.6))}px Helvetica Neue, Arial, sans-serif`;
    const tw = ctx.measureText(tag).width + 14, th = Math.max(16, Math.round(lblFs * 0.95));
    const cx = x + MARGIN + tw / 2, cy = Y0 + lblH + valH + MARGIN + th / 2 + 2;
    ctx.fillStyle = 'rgba(40,24,0,0.92)'; ctx.fillRect(cx - tw / 2, cy - th / 2, tw, th);
    ctx.strokeStyle = '#ffab40'; ctx.lineWidth = 1; ctx.strokeRect(cx - tw / 2 + 0.5, cy - th / 2 + 0.5, tw - 1, th - 1);
    ctx.fillStyle = '#ffcc80'; ctx.textAlign = 'center';
    ctx.fillText(tag, cx, cy + 1);
  }
  ctx.restore();
}

// ────────────────────────────────────────
// ATTITUDE INDICATOR
// ────────────────────────────────────────
function drawAI(x, y, w, h) {
  const FMA_H = FMA_MARGIN + fmaStripH();   // 맨 윗줄(GS·HDG·ALT·VS)이 차지하는 높이
  const aiY   = y + FMA_H;               // AI content starts below AFCS strip
  const aiH   = h - FMA_H;
  const cx = x + w/2, cy = aiY + aiH * 0.47;
  const ppd = aiH / 28;

  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();

  // Inner clip: restrict all sky/horizon/bank-scale drawing to below the AFCS strip.
  // Without this the sky fillRect paints over the AFCS strip area.
  ctx.save();
  ctx.beginPath(); ctx.rect(x, aiY, w, aiH); ctx.clip();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-S.bnk * D2R);
  const skyY = S.pit * ppd;
  const sg = ctx.createLinearGradient(0,-h,0,0);
  sg.addColorStop(0,'#1e5f9e'); sg.addColorStop(1,'#4a90c8');
  ctx.fillStyle = sg;
  ctx.fillRect(-w*2,-h*2,w*4,h*2+skyY);
  const gg = ctx.createLinearGradient(0,skyY,0,skyY+h);
  gg.addColorStop(0,'#654321'); gg.addColorStop(1,'#654321');
  ctx.fillStyle = gg;
  ctx.fillRect(-w*2,skyY,w*4,h*2);
  ctx.strokeStyle='#fff'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.moveTo(-w*2,skyY); ctx.lineTo(w*2,skyY); ctx.stroke();

  ctx.font=`${Math.max(8,w*0.022)}px Helvetica Neue, Arial, sans-serif`;
  ctx.textAlign='center'; ctx.fillStyle='#fff';
  // 2.5° minor ticks (drawn first, thinner)
  for (let p=-25;p<=25;p+=2.5) {
    if (Math.round(p*10)%50===0) continue; // skip multiples of 5°
    const py=skyY-p*ppd;
    if (Math.abs(py)>h*1.1) continue;
    const lw=w*0.05;
    ctx.strokeStyle='#aaa'; ctx.lineWidth=0.8;
    ctx.beginPath(); ctx.moveTo(-lw/2,py); ctx.lineTo(lw/2,py); ctx.stroke();
  }
  for (let p=-25;p<=25;p+=5) {
    if (p===0) continue;
    const py=skyY-p*ppd;
    if (Math.abs(py)>h*1.1) continue;
    const lw=(p%10===0)?w*0.17:w*0.09;
    ctx.strokeStyle='#fff'; ctx.lineWidth=p%10===0?1.5:1;
    ctx.beginPath(); ctx.moveTo(-lw/2,py); ctx.lineTo(lw/2,py); ctx.stroke();
    if (p%10===0) {
      ctx.fillText(Math.abs(p),-lw/2-15,py+4);
      ctx.fillText(Math.abs(p), lw/2+15,py+4);
    }
  }
  ctx.restore();

  // Bank/roll scale — arc centre sits BELOW the panel top edge so the arc
  // appears within the clip region (old y+br*0.13+4 placed centre above clip,
  // making all tick marks and the pointer invisible).
  const br=Math.min(w,aiH)*0.44;
  const arcR=br*0.88;
  ctx.save(); ctx.translate(cx, aiY + arcR + 4);
  ctx.strokeStyle='#bbb'; ctx.lineWidth=1;
  for (const a of [-60,-45,-30,-20,-10,0,10,20,30,45,60]) {
    const r=(a-90)*D2R;
    const r2=arcR*(Math.abs(a)%30===0?0.84:0.91);
    ctx.beginPath(); ctx.moveTo(Math.cos(r)*arcR,Math.sin(r)*arcR);
    ctx.lineTo(Math.cos(r)*r2,Math.sin(r)*r2); ctx.stroke();
  }
  // Fixed roll reference index at 0° bank (cyan, does not rotate — aircraft reference)
  ctx.fillStyle='#00e5ff';
  ctx.beginPath();
  ctx.moveTo(0,-arcR+1); ctx.lineTo(-4,-arcR+9); ctx.lineTo(4,-arcR+9);
  ctx.closePath(); ctx.fill();
  // Rotating bank pointer (white, moves with aircraft bank)
  ctx.save(); ctx.rotate(-S.bnk*D2R);
  ctx.fillStyle='#fff'; ctx.beginPath();
  ctx.moveTo(0,-arcR); ctx.lineTo(-6,-arcR+11); ctx.lineTo(6,-arcR+11);
  ctx.closePath(); ctx.fill();
  ctx.restore(); ctx.restore();

  ctx.save(); ctx.translate(cx,cy);
  const ws=w*0.14;
  ctx.strokeStyle='#fff'; ctx.lineWidth=2.5;
  ctx.beginPath(); ctx.moveTo(-ws,0); ctx.lineTo(-ws*0.35,0); ctx.lineTo(-ws*0.12,ws*0.22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo( ws,0); ctx.lineTo( ws*0.35,0); ctx.lineTo( ws*0.12,ws*0.22); ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,3,0,Math.PI*2); ctx.fillStyle='#fff'; ctx.fill();
  ctx.restore();


  // ── 비행경로 벡터(FPV)는 내렸다 ──────────────────────────────
  // 자세계 한가운데 녹색 원으로 '지금 가고 있는 방향'(편류·경로각)을 그렸다.
  // 편류는 항적과 기수방위의 차이인데, 지금 기수방위는 나침반을 GPS 항적으로
  // 맞춰 쓰므로(HYBRID) 둘의 차이가 센서 보정 잔차에 가깝다 — 바람이 만든
  // 편류가 아니다. 경로각도 대기속도가 없어 대지속도로 대신 낸 값이다.
  // 자세를 보는 자리 한복판에서 그런 값이 떠다니면 읽기만 방해한다.
  ctx.restore();  // end inner clip (AI content area)

  // AFCS strip drawn last in outer clip — sky/horizon cannot overwrite it
  drawTopReadout(x, y, w);
  drawGlidePath(x, aiY, w, aiH);

  ctx.restore();
}


// ── 글라이드 패스 지시(ILS) — 자세계 오른쪽 끝 ────────────────────
// 종전에는 승강계 왼편에 있었다. 승강계를 걷어내면서 함께 사라질 뻔했는데,
// 이것은 자동조종이 아니라 항법 표시다 — ILS 를 맞춰 두면 강하선 대비 어디에
// 있는지 보여야 한다. 실제 PFD 들이 그러듯 자세계 오른쪽 끝에 세로 눈금으로
// 세운다. ILS 를 잡았을 때만 뜬다.
function drawGlidePath(x, y, w, h) {
  let gsv = null;
  try { gsv = gsDeviation(); } catch (e) { _swallow(e); }
  if (!gsv) return;
  ctx.save();
  const gx   = x + w - Math.max(10, Math.round(12 * pfdFontScale));   // 눈금 중심선
  const cy   = y + h * 0.5;
  const span = h * 0.34;                 // 최대편위(2점)까지의 길이
  const capt = true;   // 강하선은 ILS 를 고르면 늘 보인다(자동비행 G/S 포착은 걷어 냈다)
  // 눈금: 가운데 기준선 + 위아래 1·2점
  ctx.strokeStyle = '#cfd8e0'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(gx - 5, cy); ctx.lineTo(gx + 5, cy); ctx.stroke();
  ctx.fillStyle = '#cfd8e0';
  [-2, -1, 1, 2].forEach(n => {
    const dy = cy - n * span / 2;
    if (dy < y + 8 || dy > y + h - 8) return;
    ctx.beginPath(); ctx.arc(gx, dy, 2.2, 0, Math.PI * 2); ctx.fill();
  });
  // 마름모 — 최대편위를 넘으면 끝에 붙이고 속을 비운다(신뢰 구간 밖)
  const dots = Math.max(-2.4, Math.min(2.4, gsv.dots));
  const py2  = Math.max(y + 8, Math.min(y + h - 8, cy - dots * span / 2));
  const col  = capt ? '#ff44ff' : '#dd88ff';
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.8;
  const r2 = Math.max(5, Math.round(6 * pfdFontScale));
  ctx.beginPath();
  ctx.moveTo(gx, py2 - r2); ctx.lineTo(gx + r2, py2);
  ctx.lineTo(gx, py2 + r2); ctx.lineTo(gx - r2, py2); ctx.closePath();
  if (Math.abs(gsv.dots) > 2) ctx.stroke(); else ctx.fill();
  // 머리글 G/S — 붙잡았으면 밝게
  ctx.fillStyle = capt ? '#ff88ff' : '#bb99cc';
  ctx.font = 'bold 10px Helvetica Neue, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('G/S', gx, cy - span / 2 - 12);
  ctx.restore();
}

// ────────────────────────────────────────
// HSI
// ────────────────────────────────────────
function drawHSI(x, y, w, h) {
  if (!(w >= 40) || !(h >= 40)) return;   // 반지름이 음수가 되는 것을 원천 차단
  ctx.save();  // outer save — ensure lineWidth/strokeStyle don't bleed into drawPFD
  ctx.fillStyle=HSI_BG;
  ctx.fillRect(x,y,w,h);

  let cx   = x + w / 2;
  let cy   = y + h / 2;
  // 칸이 낮아 NAV1·NAV2 상자가 위아래로 안 들어가면 상자 글씨를 그만큼만 줄인다(0.7배까지).
  // 그보다 낮으면 drawHsiCorners 가 NAV2 를 옆으로 비켜 놓는다.
  _hsiK = 1;
  {
    const avail = (h - HSI_PAD * 2 - 4) / 2 - HSI_BOX_PAD * 2;
    const nh = navCornerBoxSize().h;
    if (nh > avail) _hsiK = Math.max(0.7, avail / nh);
  }
  // 네 모서리 글자 상자가 건드리지 않는 최대 반지름 — hsiRadius() 가 잰다.
  let r = hsiRadius(w, h);

  // 네 모서리 글자판 — 나침반보다 먼저 그려 눈금이 위로 오게 한다
  drawHsiCorners(x, y, w, h);
  // 좌우 배치(가로 폰)에서는 칸이 낮아 가운데 고정이면 왼쪽 아래 OAT·CRS 판에 걸려 원이 작아진다.
  // 실제로 그린 글자판(누르는 상자 · CRS 글자)을 피하는 가장 큰 원 자리를 찾는다.
  if (_hsiFit) { const f = hsiFitCompass(x, y, w, h); if (f.r > r) ({ cx, cy, r } = f); }
  hsiLastCompass = { cx, cy, r };   // 검사용
  const arrowR = r * 0.84;

  // ── BRG1·BRG2 좌우 패널은 아래 NAV SOURCE 3줄이 대신한다 ──
  // 그 3줄에 FMS·NAV1·NAV2 의 식별자·방위·거리가 이미 다 있어서, 좌측 BRG1
  // 패널은 같은 값을 한 번 더 적는 자리였다. 나침반의 BRG1·BRG2 니들은
  // brg1Visible·brg2Visible 토글로 그대로 유지된다 — 지우는 것은 숫자판뿐이다.

  // ── 바람 표시는 내렸다 ──────────────────────────────────────
  // 종전에는 HSI 왼쪽 위에 풍향/풍속(279°/00kt)을 적었다. 그런데 이 앱에는
  // 대기속도(IAS)가 없다 — 바람은 대기속도 벡터와 대지속도 벡터의 차로
  // 나오므로, 잴 방법이 없다 — 재지 않은 것을 잰 것처럼 내보이는 자리라
  // 없느니만 못했다.
  // (지도의 공항별 바람 표시는 실제 관측·예보라 그대로 둔다)

  // ── 나침반 옆 글자판은 네 모서리로 옮겼다 ──
  // 종전에는 여기(HSI 좌·우 여백)에 TAS·OAT·GS 와 NAV 소스 3줄을 그렸다.
  // 그러느라 나침반을 폭의 38% 로 줄여야 했고, 아래쪽 바탕이 넓게 남았다.
  // 지금은 위·아래 띠의 네 모서리에 나눠 적는다 — drawHsiCorners().

  // ── compass ──
  ctx.save(); ctx.translate(cx, cy);

  ctx.beginPath(); ctx.arc(0,0,r+3,0,Math.PI*2);
  ctx.strokeStyle=HSI_RIM; ctx.lineWidth=3; ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2);
  ctx.fillStyle=HSI_FACE; ctx.fill();
  // 원판 가장자리에 옅은 테를 둘러 바탕과 갈라 놓는다 — 두 색의 차가 작아
  // 테가 없으면 원판이 어디서 끝나는지 흐릿하다.
  ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2);
  ctx.strokeStyle='#5d7286'; ctx.lineWidth=1; ctx.stroke();

  // rotating rose
  ctx.save();
  ctx.rotate(-toMag(S.hdg) * D2R);   // 카드 눈금이 자북(°M)을 가리키게
  for (let a=0;a<360;a+=5) {
    const rad=a*D2R, is30=a%30===0, is10=a%10===0;
    const rOut=r*0.97, rIn=r*(is30?0.87:is10?0.915:0.955);
    ctx.strokeStyle=is30?HSI_TICK30:is10?HSI_TICK10:HSI_TICK5;
    ctx.lineWidth=is30?2:is10?1.5:0.8;
    ctx.beginPath();
    ctx.moveTo(Math.sin(rad)*rOut,-Math.cos(rad)*rOut);
    ctx.lineTo(Math.sin(rad)*rIn, -Math.cos(rad)*rIn);
    ctx.stroke();
  }
  const ROSE={0:'N',30:'3',60:'6',90:'E',120:'12',150:'15',180:'S',210:'21',240:'24',270:'W',300:'30',330:'33'};
  const fs=Math.max(9,r*0.115);
  for (const [ang,label] of Object.entries(ROSE)) {
    const a=Number(ang), rad=a*D2R, lr=r*0.82;
    ctx.save();
    ctx.translate(Math.sin(rad)*lr,-Math.cos(rad)*lr);
    ctx.rotate(rad);
    ctx.fillStyle=a===0?'#ff5555':'#ddd';
    ctx.font=`bold ${fs}px Helvetica Neue, Arial, sans-serif`;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(label,0,0);
    ctx.restore();
  }
  ctx.restore(); // end rose rotation

  // (지상 침로 마름모는 내렸다 — 헤딩이 곧 GPS 침로라 늘 기수 표식 밑에 겹쳐 있었다)

  // ── CRS arrow + CDB (Course Deviation Bar) ──
  const dotGap = r * 0.248;
  let cdiOff = 0, cdbActive = false, cdbWp = null;

  // ── 편차 축척은 소스와 무관하게 RNP 하나로 잡는다 (2점 = RNP) ──
  // 종전에는 FMS 만 RNP 를 따랐고, NAV1·NAV2 는 각도 15° 로 못 박혀 있었다.
  // 그래서 NAV 소스를 골라 둔 채 아래 RNP 버튼(4·2·1·0.3)을 눌러도 니들이
  // 꿈쩍하지 않았다 — 버튼은 켜지는데 계기는 그대로라 고장으로 보인다.
  //
  // 이 앱의 VOR·LOC 편차도 실제 수신기가 준 값이 아니다. 국(局)의 좌표와
  // GPS 위치로 계산한 값이라, 재는 자가 애초에 거리(NM)다. 그것을 각도로
  // 되돌려 보이는 것은 없는 수신기를 흉내 내는 셈이었다.
  // 이제 세 소스가 같은 자를 쓴다 — 어느 소스든 2점이 곧 RNP 다.
  //
  // 기준선(코스선)은 activeCourseLine() 이 소스에 맞게 낸다.
  //   FMS  — 구간(leg) · 지정 진입코스 · 홀딩 인바운드 · DME 아크
  //   NAV  — 국을 지나는 OBS 코스선
  // updateNav·지도 코스선·NAV 오토파일럿이 모두 이 선을 쓴다.
  const cdbHasSrc = (navSrc === 'FMS')
    ? (S.awp >= 0 && S.awp < S.wps.length)
    : (navLat !== null && navLon !== null);
  const cdbLine = cdbHasSrc ? activeCourseLine() : null;
  if (cdbLine) {
    cdbWp = (navSrc === 'FMS') ? S.wps[S.awp] : { lat: navLat, lon: navLon };
    // 코스 오른쪽으로 벗어나면(+) 니들은 왼쪽으로 간다 — 니들이 코스를 가리킨다
    const xtk = courseXtk(cdbLine);
    cdiOff = Math.max(-1, Math.min(1, -xtk / rnp)) * 2 * dotGap;
    cdbActive = true;
  }
  const CG = '#ffffff';
  const dispCrs = activeCrs(); // 현재 navSrc 에 맞는 표시 코스

  ctx.save();
  ctx.rotate((dispCrs - S.hdg) * D2R);

  // CRS course arrow — 머리: 화살촉, 꼬리: 선만
  ctx.strokeStyle = CG; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(0, -r*0.23); ctx.lineTo(0, -arrowR+14); ctx.stroke();
  ctx.fillStyle = CG; ctx.beginPath();
  ctx.moveTo(0, -arrowR); ctx.lineTo(-6, -arrowR+14); ctx.lineTo(6, -arrowR+14);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, r*0.23); ctx.lineTo(0, arrowR); ctx.stroke();

  // Deviation scale dots ±1, ±2
  for (let i = -2; i <= 2; i++) {
    if (i === 0) continue;
    // 편차 눈금 점 — 원판보다 어둡게 파고 밝은 테를 둘러 '구멍' 으로 읽힌다.
    // 종전(#333/#666)은 갈색 원판 위에서 잡혔지만 청회색 위에서는 흐렸다.
    ctx.beginPath(); ctx.arc(i * dotGap, 0, 3.5, 0, Math.PI*2);
    ctx.fillStyle = '#101820'; ctx.fill();
    ctx.beginPath(); ctx.arc(i * dotGap, 0, 3.5, 0, Math.PI*2);
    ctx.strokeStyle = '#a8b8c8'; ctx.lineWidth = 1; ctx.stroke();
  }

  // CDB needle — vertical bar that moves laterally
  if (cdbActive) {
    ctx.strokeStyle = CG; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cdiOff, -r * 0.38);
    ctx.lineTo(cdiOff,  r * 0.38);
    ctx.stroke();
    // TO / FROM flag
    const brgRef = bearing(S.lat, S.lon, cdbWp.lat, cdbWp.lon);
    const diff = normA(brgRef - dispCrs);
    const toFlag = diff < 90 || diff > 270;
    ctx.fillStyle = CG;
    ctx.font = `bold ${Math.max(8, r*0.095)}px Helvetica Neue, Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(toFlag ? 'TO' : 'FROM', 0, toFlag ? -r*0.34 : r*0.34);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // ── BRG1 needle (VOR/ILS → 파란 단선, 머리 화살촉·꼬리 선) ──
  const _b1st = brg1Visible ? brg1Station() : null;
  if (_b1st) {
    const brg1 = bearing(S.lat, S.lon, _b1st.lat, _b1st.lon);
    ctx.save(); ctx.rotate((brg1 - S.hdg) * D2R);
    const C1 = '#44aaff';
    ctx.strokeStyle = C1; ctx.fillStyle = C1; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0,-r*0.23); ctx.lineTo(0,-arrowR+14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0,-arrowR); ctx.lineTo(-6,-arrowR+14); ctx.lineTo(6,-arrowR+14); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0,r*0.23); ctx.lineTo(0,arrowR); ctx.stroke();
    ctx.restore();
  }

  // ── BRG2 needle (FMS active WP → 녹색 복선, 머리 화살촉·꼬리 선) ──
  if (brg2Visible && S.awp >= 0 && S.awp < S.wps.length) {
    const brg2fms = bearing(S.lat, S.lon, S.wps[S.awp].lat, S.wps[S.awp].lon);
    ctx.save(); ctx.rotate((brg2fms - S.hdg) * D2R);
    const C2 = '#00cc44', g = 5.5;
    ctx.strokeStyle = C2; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-g,-r*0.23); ctx.lineTo(-g,-arrowR+14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( g,-r*0.23); ctx.lineTo( g,-arrowR+14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-g,-arrowR+14); ctx.lineTo(0,-arrowR); ctx.lineTo(g,-arrowR+14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-g,r*0.23); ctx.lineTo(-g,arrowR); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( g,r*0.23); ctx.lineTo( g,arrowR); ctx.stroke();
    ctx.restore();
  }

  // ── center aircraft ──
  const mw=r*0.12;
  ctx.strokeStyle='#fff'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.moveTo(-mw,0); ctx.lineTo(-mw*0.35,0); ctx.lineTo(-mw*0.12,mw*0.6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo( mw,0); ctx.lineTo( mw*0.35,0); ctx.lineTo( mw*0.12,mw*0.6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0,-mw*0.85); ctx.lineTo(0,mw*0.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,3,0,Math.PI*2); ctx.fillStyle='#fff'; ctx.fill();

  // ── heading index ──
  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.moveTo(0,-r-1); ctx.lineTo(-9,-r+13); ctx.lineTo(9,-r+13); ctx.closePath(); ctx.fill();

  ctx.restore(); // end translate cx,cy

  // ── HDG·CRS 상자는 나침반 위에 없다 ──────────────────────────
  // HDG 는 뺐다. 나침반 꼭대기 삼각형이 가리키는 눈금이 곧 기수방위라,
  // 같은 값을 바로 그 위에 한 번 더 적는 자리였다.
  // CRS 는 나침반 왼쪽 아래(OAT 아래)로 내렸다 — drawHsiCorners().
  // 그만큼 나침반이 위아래로 넓어진다.
  ctx.restore();  // outer restore — matches save at function entry
  _hsiK = 1;
}

// ══════════════════════════════════════════════════════
// 계기 값 — 나침반 네 모서리에 적고, 고르는 버튼만 조작부에 둔다
// ══════════════════════════════════════════════════════
// 값이 놓인 자리가 세 번 옮겨 다녔다. 처음에는 나침반 좌·우 여백에 캔버스로
// 그렸고(그러느라 나침반이 폭의 38% 로 눌렸다), 다음에는 조작부 맨 윗줄로
// 옮겨 HTML 로 그렸다(나침반은 커졌지만 조작부가 넉 줄로 늘었다).
//
// 이제 좌우 기둥(속도·고도 테이프·승강계)을 걷어내 화면 폭이 통째로 남았다.
// 값은 나침반 네 모서리로 돌아간다 — 나침반을 보는 눈이 그대로 읽을 수 있고,
// 조작부에는 고르는 버튼 한 줄만 남는다.
//
//   왼쪽 위  FMS        오른쪽 위  NAV1
//   왼쪽 아래 TAS·GS·OAT 오른쪽 아래 NAV2

// TAS · GS — 계산은 종전 그대로다
function airInfo() {
  // TAS — 표시속도를 고도로 보정(1000ft 당 약 +2%)
  const tas = S.spd * (1 + 0.02 * S.alt / 1000);
  // GS — 바람을 잴 방법이 없으니(대기속도가 없다) TAS 그대로
  return { tas, gs: tas, oat: oatNow() };
}

// NAV 소스 세 가지 — FMS(활성 웨이포인트) · NAV1 · NAV2
// 각 줄에 이름·방위·래디얼·거리를 담아 돌려준다.
// ── 위치보고 보기 — PFD 아래 '위치보고' 단추(togglePosRpt) ──────────────
// 켜면 NAV1 · NAV2 상자의 아랫 두 줄이 관제에 알리는 꼴로 바뀐다:
//   방위(항공기 → 국, '225°')  →  래디얼(국 → 항공기, 'R045')
//   거리                       →  DME 거리('D12' — 10NM 아래는 소수 한 자리 'D9.5')
// "OSN VOR 045 래디얼 12 DME" 를 읽은 그대로 부르면 된다. 방위를 머릿속에서 뒤집다
// 틀리는 일(225 ↔ 045)을 없앤다. FMS(웨이포인트) 상자는 그대로 둔다.
// DME 는 늘 NM 이다(거리 단위를 km 로 골랐어도). 켠 상태는 기억한다(appStore 'posRpt').
let posRptOn = appStore.flag('posRpt', false);
function posRptDme(dNM) {
  if (!Number.isFinite(dNM)) return 'D--';
  return 'D' + (dNM < 9.95 ? dNM.toFixed(1) : String(Math.round(dNM)));
}
// 지금 맞춘 국마다 한 줄 — "OSN R045 / 12 DME". 맞춘 국이 없으면 빈 배열
function posRptLines() {
  return navInfoRows().filter(rw => rw.dme && rw.has)
    .map(rw => `${rw.ident} ${rw.rad} / ${rw.rptDst.slice(1)} DME`);
}
function updatePosRptBtn() {
  const b = document.getElementById('posrpt-btn');
  if (b) { b.classList.toggle('on', posRptOn); b.setAttribute('aria-pressed', posRptOn ? 'true' : 'false'); }
}
function togglePosRpt() {
  posRptOn = !posRptOn;
  appStore.setFlag('posRpt', posRptOn);
  updatePosRptBtn();
  if (typeof uiToast === 'function') {
    const ls = posRptOn ? posRptLines() : [];
    uiToast(!posRptOn ? '위치보고 끔 — 방위 · 거리로 돌아갑니다'
      : ls.length ? '위치보고 — ' + ls.join(' · ') : '위치보고 켬 — NAV1 · NAV2 에 맞춘 VOR 이 없습니다', 'info');
  }
  try { frameWake(); } catch (e) { _swallow(e); }
}
updatePosRptBtn();

function navInfoRows() {
  const rows = [];
  {
    const ok = S.awp >= 0 && S.awp < S.wps.length;
    const wp = ok ? S.wps[S.awp] : null;
    rows.push({ src: 'FMS', ident: ok ? (wp.ident || 'WPT') : '----',
                lat: ok ? wp.lat : null, lon: ok ? wp.lon : null, color: '#00cc44' });
  }
  ['NAV1', 'NAV2'].forEach(id => {
    const rr = navRadios[id] || {};
    const ok = rr.lat !== null && rr.lat !== undefined && rr.lon !== null && rr.lon !== undefined;
    rows.push({ src: id, ident: ok ? (rr.id || '----') : '----',
                lat: ok ? rr.lat : null, lon: ok ? rr.lon : null, color: '#44aaff',
                dme: true, elev: rr.elev || 0 });
  });
  return rows.map(rw => {
    const has = rw.lat !== null;
    // 방위(BRG) — 항공기에서 그 지점을 본 방향
    const brg = has ? fmtA(toMag(bearing(S.lat, S.lon, rw.lat, rw.lon))) + '°' : '---°';
    // 래디얼(R) — 그 지점에서 항공기를 본 방향. 관제에 위치를 알릴 때 쓰는 값이
    // 이쪽이다("OOO VOR 의 090 래디얼 12마일"). 방위의 반대편이지만 반대로
    // 뒤집어 쓰지 않고 곧장 낸다 — 먼 거리에서는 정확히 180° 가 아니다.
    const rad = has ? 'R' + fmtA(toMag(bearing(rw.lat, rw.lon, S.lat, S.lon))) : 'R---';
    // VOR/DME 는 경사거리(항공기↔국 직선거리), FMS 는 GPS 수평거리다
    const dNM = !has ? 0
              : rw.dme ? dmeDist(rw.lat, rw.lon, rw.elev)
              : distance(S.lat, S.lon, rw.lat, rw.lon);
    // 단위는 뺀다 — 한 줄에 하나씩만 적으니 이 상자에서 이 값은 늘 거리다,
    // "NM" 을 안 적어도 헷갈리지 않는다. 그만큼 줄어든 폭을 글씨 키우는 데 쓴다.
    return { ...rw, has, brg, rad,
             dst: has ? uDist(dNM, 1).replace(/ (NM|km)$/, '') : '--.-',
             rptDst: has ? posRptDme(dNM) : 'D--',
             sel: navSrc === rw.src };
  });
}

// ── 소스를 고르는 버튼은 조작부에서 내렸다 ────────────────────────
// 종전에는 조작부 맨 윗줄(#pfd-info)에 FMS·NAV1·NAV2 버튼 세 개가 있었다.
// 바로 위 나침반 모서리에 같은 이름이 이미 서 있어서, 한 화면에 같은 글자가
// 두 번 뜨는 자리였다 — 그리고 그 한 줄만큼 나침반이 눌렸다.
// 이제 모서리 글자판 자체가 버튼이다(사각 테두리, 누르면 그 소스로 바뀐다).
// 판정 상자는 hsiHitBoxes 에 적어 두고 09-session.js 의 onPfdTap 이 읽는다.

// ── 나침반 네 모서리 글자판 ──────────────────────────────────────
// 위 띠는 나침반 위, 아래 띠는 나침반 아래다. 왼쪽은 왼쪽 끝에, 오른쪽은
// 오른쪽 끝에 붙여 네 덩이가 서로 멀리 떨어지게 한다 — 가운데로 모으면
// 나침반 눈금과 겹친다.
// 나침반 모서리 글자판의 터치 판정 상자 — 그릴 때마다 새로 적는다.
// 09-session.js 의 onPfdTap 은 이것만 보고 어디를 눌렀는지 가른다. 같은 셈을
// 두 곳에 두면 한쪽만 고쳐져 엉뚱한 자리가 잡힌다(종전에 실제로 그랬다).
let hsiHitBoxes = [];

function drawHsiCorners(x, y, w, h) {
  const rows = navInfoRows();
  const air  = airInfo();
  hsiHitBoxes = [];

  const FONT = 'Helvetica Neue, Arial, sans-serif';
  const nav  = navCornerBoxSize();     // 넉 줄(NAV) 상자의 고정 폭·높이
  const oatB = oatCornerBoxSize();     // 두 줄(OAT·CRS) 상자의 고정 폭·높이
  const lblFs = NAV_LBL_FS * _hsiK, valFs = NAV_VAL_FS * _hsiK;   // 낮은 칸에서만 1 아래(drawHSI)
  const valPx = valFs * pfdFontScale, lblPx = lblFs * pfdFontScale;
  const lineHLbl = NAV_LEAD * lblPx, lineHVal = NAV_LEAD * valPx;

  // NAV 소스 한 자리 = 사각 테두리 안에 넉 줄. 테두리째가 버튼이다.
  //   1줄 소스 이름(FMS 등) · 2줄 식별부호 · 3줄 방위 · 4줄 거리 — 늘 이 순서다.
  // 옆으로 눕혀 두 줄로 적던 종전에는 값마다 서로 다른 글자를 한 줄에
  // 우겨넣어야 했다. 세로로 쌓으면 한 줄에 하나씩이라 폭이 값 하나만큼만
  // 있으면 되고, 그만큼 나침반 원이 자란다(hsiRadius).
  //
  // 상자는 늘 같은 크기(navCornerBoxSize)로 그린다 — 내용에 맞춰 커지고
  // 작아지면 나침반 반지름도 함께 흔들린다.
  //
  // 고른 소스는 바탕을 검게 깐다. 칸 바탕(#1f2d3b)이 짙어도 검정은 그보다
  // 한참 어두워, 흰 테두리와 함께 어느 것을 골랐는지 멀리서도 읽힌다.
  const navBlock = (rw, bx, by, align) => {
    const boxX = (align === 'left' ? bx : bx - nav.w) - HSI_BOX_PAD;
    const boxY = by - HSI_BOX_PAD;
    const boxW = nav.w + HSI_BOX_PAD * 2, boxH = nav.h + HSI_BOX_PAD * 2;
    ctx.save();
    if (rw.sel) { ctx.fillStyle = '#000'; ctx.fillRect(boxX, boxY, boxW, boxH); }
    ctx.strokeStyle = rw.sel ? '#ffffff' : '#6b7d90';
    ctx.lineWidth   = rw.sel ? 2 : 1;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.restore();
    // 누를 자리 — 테두리 그대로다
    hsiHitBoxes.push({ act: 'navSrc', src: rw.src, x: boxX, y: boxY, w: boxW, h: boxH });

    // 래디얼(R###)은 뺐다. 방위의 반대편이라 한쪽만 읽으면 나머지는 머릿속에서
    // 나온다.
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    const col = rw.has ? rw.color : '#667';
    let top = by;
    ctx.font = `bold ${lblFs}px ${FONT}`;
    ctx.fillStyle = col;
    ctx.fillText(rw.src, bx, top + lineHLbl * 0.78); top += lineHLbl;
    ctx.font = `bold ${valFs}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(rw.ident, bx, top + lineHVal * 0.78); top += lineHVal;
    // 위치보고 보기(posRptOn)면 VOR/DME 상자의 두 줄을 래디얼 · DME 로 — 호박색으로 달리 칠해
    // 방위 · 거리와 헷갈리지 않게 한다(글자 앞 'R' · 'D' 도 그 표시다)
    const rpt = posRptOn && rw.dme;
    ctx.fillStyle = rpt && rw.has ? '#ffb733' : col;
    ctx.fillText(rpt ? rw.rad : rw.brg, bx, top + lineHVal * 0.78); top += lineHVal;
    ctx.fillStyle = !rw.has ? '#667' : rpt ? '#ffb733' : '#cccc66';
    ctx.fillText(rpt ? rw.rptDst : rw.dst, bx, top + lineHVal * 0.78);
  };

  // 글자 자리는 테두리 안쪽이다 — 테두리가 계기 가장자리에 물리지 않도록
  // 안쪽 여백(HSI_BOX_PAD)만큼 들여 잡는다.
  ctx.save();
  const navBx = { left: x + HSI_PAD + HSI_BOX_PAD, right: x + w - HSI_PAD - HSI_BOX_PAD };
  const navByTop = y + HSI_PAD + HSI_BOX_PAD, navByBot = y + h - HSI_PAD - HSI_BOX_PAD - nav.h;
  const boxOuterW = nav.w + HSI_BOX_PAD * 2, boxOuterH = nav.h + HSI_BOX_PAD * 2;
  // 칸이 낮아 NAV1·NAV2 가 위아래로 안 들어가면(겹치면) NAV2 를 NAV1 왼쪽 옆으로 붙인다 —
  // 글자("SEL"+"CJU")도, 누르는 자리도 겹치지 않게.
  const navStackOk = navByBot - navByTop >= boxOuterH + 4;
  navBlock(rows[0], navBx.left,  navByTop, 'left');    // 왼쪽 위 — FMS
  navBlock(rows[1], navBx.right, navByTop, 'right');   // 오른쪽 위 — NAV1
  if (navStackOk) navBlock(rows[2], navBx.right, navByBot, 'right');   // 오른쪽 아래 — NAV2
  else navBlock(rows[2], navBx.right - boxOuterW - 6, navByTop, 'right');

  // ── 왼쪽 아래 — OAT(윗줄) · CRS(아랫줄) ──
  // TAS·GS 는 뺐다. 맨 윗줄에 GS 가 이미 크게 서 있고, TAS 는 대기속도계가
  // 없는 이 앱에서는 대지속도에 고도 보정을 먹인 값이라 GS 와 거의 같은
  // 숫자가 나란히 뜬다 — 어느 쪽이 실제인지 헷갈리기만 했다.
  //
  // OAT 는 지금 고도의 기온이다. 받아 둔 지면 기온(기상청 격자 → METAR)에
  // 표준 감률(1000ft 당 2°C)을 먹여 낸다 — oatNow(). 자료가 없으면 '---' 로
  // 비운다. 누르면 어디서 온 값인지 알려 준다(09-session.js 의 onPfdTap).
  //
  // CRS 는 나침반 위 검은 상자에서 이리로 내려왔다. 바탕은 깔지 않는다 —
  // 검은 바탕은 이제 '고른 NAV 소스' 하나만 쓰는 표시다.
  const oatLblFs = Math.round(11 * 1.3), oatValFs = Math.round(16 * 1.3);
  const l1 = oatB.h * 0.40, l2 = oatB.h * 0.82;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  let by = y + h - HSI_PAD - oatB.h, bx = x + HSI_PAD;
  // FMS 상자 바로 밑까지 닿지 못할 만큼 낮으면(CRS 가 FMS 거리와 겹친다) FMS 상자 오른쪽 옆으로 옮긴다
  const fmsBottom = navByTop - HSI_BOX_PAD + boxOuterH;
  if (by < fmsBottom + 2) { bx = x + HSI_PAD + boxOuterW + 8; by = y + HSI_PAD; }
  // 기온 자료가 없으면(---) OAT 줄은 적지 않는다 — 빈 칸을 늘 띄워 두면 읽을 값처럼 보인다
  if (air.oat.c !== null) {
    ctx.font = `bold ${oatLblFs}px ${FONT}`;
    ctx.fillStyle = '#8fa3b8'; ctx.fillText('OAT', bx, by + l1);
    const ow = ctx.measureText('OAT').width;
    ctx.font = `bold ${oatValFs}px ${FONT}`;
    ctx.fillStyle = '#ffd54f';
    const oatTxt = uTemp(air.oat.c);
    ctx.fillText(oatTxt, bx + ow + 5, by + l1);
    // OAT 를 누르면 출처를 알려 준다 — 그 글자만큼만 판정한다(아래 CRS 와 다투지 않게)
    hsiHitBoxes.push({ act: 'oat', x: bx - 4, y: by,
                       w: ow + 10 + ctx.measureText(oatTxt).width,
                       h: Math.round(oatB.h * 0.55) });
  }

  ctx.font = `bold ${oatLblFs}px ${FONT}`;
  ctx.fillStyle = '#00e5ff'; ctx.fillText('CRS', bx, by + l2);
  const cw2 = ctx.measureText('CRS').width;
  ctx.font = `bold ${oatValFs}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  const crsTxt = fmtA(toMag(activeCrs())) + '°';
  ctx.fillText(crsTxt, bx + cw2 + 5, by + l2);
  // CRS 글자가 차지한 자리(검사용 — 누르는 자리는 아니다)
  hsiCrsBox = { x: bx, y: by + l2 - oatValFs, w: cw2 + 5 + ctx.measureText(crsTxt).width, h: oatValFs + 2 };
  ctx.restore();
}
let hsiCrsBox = null;
let hsiLastCompass = null;   // 마지막으로 그린 나침반 원(검사용)
