// ─────────────────────────────────────────────────────────────
//  09-cdu — CDU 화면 · 액션 위임(APP_ACT · CDU_ACT) · 화면 그리기 · 시작 위치
//  (세션 저장 · 종료 확인 · 야간 모드 · METAR/ATIS · 서비스 워커 등록은 09-session.js)
// ─────────────────────────────────────────────────────────────

// ── CDU Logic ──
// ── CDU 액션 위임 ────────────────────────────────────────────────────
// 인라인 data-act="foo" data-arg='["X"]'은 전역 스코프에서만 동작한다. 그래서 CDU 내부 함수를
// 캡슐화할 수 없고, 이름을 잘못 적어도 문자열이라 정적으로 잡히지 않아 버튼이
// 조용히 죽는다. data-act/data-arg로 바꾸고 여기서 이름→함수를 명시적으로 잇는다.
//   · data-act : 액션 이름(레지스트리 키)
//   · data-arg : 인자 JSON 배열. 문자열 "$event"는 실제 이벤트 객체로 치환된다.
// ── 앱 전역 액션 위임 ────────────────────────────────────────────
// 인라인 onclick 은 전역 스코프에서만 이름을 찾기 때문에, 함수를 모듈/IIFE 안으로
// 옮기는 순간 "버튼이 조용히 죽는다"(clBack 사례). 위임을 쓰면 등록된 이름만
// 부르므로 그런 사고가 나지 않고, 미등록이면 콘솔에 경고가 남는다.
//
// 레지스트리는 APP_ACT · CDU_ACT 둘이지만 "이름 → 함수" 는 한 곳에서만 푼다.
// 종전에는 듣는 자리로 갈랐다 — CDU 안(#cdu-wrap)은 CDU_ACT, 밖은 APP_ACT.
// 그런데 PDF 뷰어·Flight Plan 처럼 APP_ACT 에 등록된 화면이 CDU 안에 그려지면
// 어느 쪽도 처리하지 않아 버튼이 통째로 죽었다(◀/▶ 페이지 넘김, 📍 위치 보정 등).
// 이제 듣는 자리는 그대로 두되(중복 발화 방지) 조회는 양쪽을 다 본다.
const APP_ACT = {};
function appRegister(map) { Object.assign(APP_ACT, map); }
// 이름을 두 레지스트리에서 찾는다. 자기 쪽을 먼저 보고 없으면 반대쪽.
function _actLookup(name, mine, other) {
  const fn = mine[name];
  return typeof fn === 'function' ? fn : other[name];
}
(function initAppDelegation() {
  const run = (e, kind) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    // CDU 리스너(#cdu-wrap)가 먼저 잡았으면 여기서 또 부르지 않는다.
    // contains() 만으로는 부족하다 — 핸들러가 화면을 다시 그리면 el 이 DOM 에서
    // 떨어져 나가 contains() 가 false 가 되고, 같은 클릭이 두 번 실행된다
    // (체크리스트 Back 을 한 번 눌렀는데 두 단계 올라가 HOME 으로 튀던 증상).
    if (e.__actDone) return;
    const cdu = document.getElementById('cdu-wrap');
    if (cdu && cdu.contains(el)) return;
    if ((el.dataset.on || 'click') !== kind) return;
    const fn = _actLookup(el.dataset.act, APP_ACT, CDU_ACT);
    if (typeof fn !== 'function') { console.warn('[APP] 미등록 액션:', el.dataset.act); return; }
    let args = [];
    if (el.dataset.arg) {
      try { args = JSON.parse(el.dataset.arg); }
      catch (err) { console.warn('[APP] 인자 파싱 실패:', el.dataset.arg); return; }
    }
    args = args.map(a => a === '$event' ? e : (a === '$el' ? el : a));
    fn(...args);
  };
  document.addEventListener('click', e => run(e, 'click'));
  document.addEventListener('pointerdown', e => run(e, 'pointerdown'));
})();

const CDU_ACT = {};
function cduRegister(map) { Object.assign(CDU_ACT, map); }
// 다른 파일이 CDU 에 화면을 더할 때 — CDU_SCREENS['이름'] = (container, footer, title) => {...}
// 그 화면은 switchMode('이름') 으로 연다.
const CDU_SCREENS = {};
// cduFooter(함수) 로 지정한 Back 실행기
CDU_ACT.cduBack = () => { if (typeof _cduBackFn === 'function') _cduBackFn(); };
function act(name, ...args) {
  if (!args.length) return `data-act="${name}"`;
  return `data-act="${name}" data-arg='${JSON.stringify(args).replace(/'/g, "&#39;")}'`;
}
(function initCduDelegation() {
  const root = document.getElementById('cdu-wrap');
  if (!root) return;
  // 기본은 click. 볼륨 슬라이더처럼 누르는 즉시 반응해야 하는 요소는 data-on="pointerdown".
  const run = (e, kind) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    if ((el.dataset.on || 'click') !== kind) return;
    e.__actDone = true;    // 문서 리스너가 같은 클릭을 다시 처리하지 않게
    const fn = _actLookup(el.dataset.act, CDU_ACT, APP_ACT);
    if (typeof fn !== 'function') { console.warn('[CDU] 미등록 액션:', el.dataset.act); return; }
    let args = [];
    if (el.dataset.arg) {
      try { args = JSON.parse(el.dataset.arg); }
      catch (err) { console.warn('[CDU] 인자 파싱 실패:', el.dataset.arg); return; }
    }
    fn(...args.map(a => a === '$event' ? e : a === '$el' ? el : a));
  };
  root.addEventListener('click',       e => run(e, 'click'));
  root.addEventListener('pointerdown', e => run(e, 'pointerdown'));
})();

// ── CDU 캡슐화 ───────────────────────────────────────────────────────
// 이 IIFE 안의 이름 190여 개는 전역에 노출되지 않는다. 화면 버튼은 위에서 만든
// data-act 위임(CDU_ACT)으로 연결되므로 전역일 필요가 없다.
// 밖에서 실제로 쓰는 이름만 아래 '공개' 블록에서 명시적으로 내보낸다.
(function () {
    // --- State Variables ---
    let currentMode = 'HOME';
    // NAV 주파수 직접 입력(키패드) — 무선 흉내(COM · HF · SELCAL · 인터콤 · XPDR)는 걷어 냈다.
    // 이 앱은 실제 무선기를 조작할 수 없다. NAV 는 PFD 계기가 쓰므로 남기고, COM 은 '주파수 메모'(16-radio.js).
    let inputTarget = 'nav1';
    let currentInput = "";
    let hasStartedTyping = false;
    let utilTab    = 'MENU'; // 현재 페이지: MENU | DIST | COORD | WEIGHT | PRESS | FUEL | DENSALT
    let utilActive = 'm';    // focused field key for numpad input
    let utilInput  = '';     // numpad buffer
    // 항공유 유종별 밀도(lb/US gal). Jet A를 기본값으로.
    const _FUELS = [
      { name:'Jet A',        d:6.8 },
      { name:'Jet A-1',      d:6.7 },
      { name:'Avgas 100LL',  d:6.0 },
      { name:'Jet B',        d:6.4 },
    ];
    let fuelTypeIdx = 0;              // 현재 유종(_FUELS 인덱스)
    let fuelLbGal   = _FUELS[0].d;    // 현재 밀도(lb/US gal)
    const _UF = {
      m:    { label:'미터',       unit:'m',   neg:false, dec:3 },
      ft:   { label:'피트',       unit:'ft',  neg:false, dec:3 },
      km:   { label:'킬로미터',   unit:'km',  neg:false, dec:4 },
      nm:   { label:'해상마일',   unit:'NM',  neg:false, dec:4 },
      sm:   { label:'법정마일',   unit:'SM',  neg:false, dec:4 },
      dd:   { label:'십진도 DD',  unit:'°',   neg:true,  dec:6 },
      dmd:  { label:'DM 도',      unit:'°',   neg:true,  dec:0 },
      dmm:  { label:'DM 분',      unit:"'",   neg:false, dec:4 },
      dmsd: { label:'DMS 도',     unit:'°',   neg:true,  dec:0 },
      dmsm: { label:'DMS 분',     unit:"'",   neg:false, dec:0 },
      dmss: { label:'DMS 초',     unit:'"',   neg:false, dec:2 },
      // Weight / Mass
      wkg:  { label:'kilograms',        unit:'kg',  neg:false, dec:2 },
      wlb:  { label:'pounds',           unit:'lb',  neg:false, dec:2 },
      wg:   { label:'grams',            unit:'g',   neg:false, dec:0 },
      woz:  { label:'ounce',            unit:'oz',  neg:false, dec:2 },
      wmt:  { label:'metric ton',       unit:'t',   neg:false, dec:4 },
      // Pressure
      phpa: { label:'hectopascal / mbar', unit:'hPa',  neg:false, dec:2 },
      pinhg:{ label:'inch mercury',       unit:'inHg', neg:false, dec:2 },
      pkpa: { label:'kilopascal',         unit:'kPa',  neg:false, dec:2 },
      ppsi: { label:'pounds/sq inch',     unit:'psi',  neg:false, dec:2 },
      pmmhg:{ label:'millimeter mercury', unit:'mmHg', neg:false, dec:2 },
      patm: { label:'atmosphere',         unit:'atm',  neg:false, dec:4 },
      // Fuel
      flb:  { label:'pounds',        unit:'lb',  neg:false, dec:1 },
      fkg:  { label:'kilograms',     unit:'kg',  neg:false, dec:1 },
      fusgal:{ label:'US gallons',   unit:'gal', neg:false, dec:2 },
      fltr: { label:'litres',        unit:'L',   neg:false, dec:2 },
      // Density Altitude
      daIA: { label:'Indicated Alt',    unit:'ft',   neg:true,  dec:0 },
      daAS: { label:'Altimeter Setting',unit:'inHg', neg:false, dec:2 },
      daOAT:{ label:'Outside Air Temp', unit:'°C',   neg:true,  dec:0 },
      daOut:{ label:'Density Altitude', unit:'ft',   neg:true,  dec:0 },
      // VNAV
      vnavAlt:{ label:'타깃 고도',  unit:'ft',  neg:false, dec:0 },
      vnavAng:{ label:'강하/상승 각', unit:'°', neg:true,  dec:1 },
      // Speed
      skt:  { label:'노트',          unit:'kt',   neg:false, dec:2 },
      skmh: { label:'킬로미터/시',   unit:'km/h', neg:false, dec:2 },
      smph: { label:'마일/시',       unit:'mph',  neg:false, dec:2 },
      sms:  { label:'미터/초',       unit:'m/s',  neg:false, dec:3 },
      // Temperature
      tc:   { label:'섭씨',          unit:'°C',   neg:true,  dec:1 },
      tf:   { label:'화씨',          unit:'°F',   neg:true,  dec:1 },
      tk:   { label:'켈빈',          unit:'K',    neg:false, dec:1 },
      // Time / Speed / Distance
      tsdGs:   { label:'지상속도 GS', unit:'kt',  neg:false, dec:0 },
      tsdDist: { label:'거리',        unit:'NM',  neg:false, dec:1 },
      tsdTime: { label:'소요시간',    unit:'min', neg:false, dec:1 },
      // Fuel Endurance
      feQty:  { label:'잔여 연료',      unit:'lb',    neg:false, dec:0 },
      feFlow: { label:'연료 소모율',    unit:'lb/hr', neg:false, dec:0 },
      feGs:   { label:'지상속도 GS',    unit:'kt',    neg:false, dec:0 },
      feRsv:  { label:'예비연료(시간)', unit:'min',   neg:false, dec:0 },
      feEnd:  { label:'총 잔여시간',    unit:'min',   neg:false, dec:0 },
      feUse:  { label:'예비 제외 가용', unit:'min',   neg:false, dec:0 },
      feRange:{ label:'항속거리',       unit:'NM',    neg:false, dec:0 },
      // Wind Component
      wcCrs:  { label:'코스/활주로 방향', unit:'°',  neg:false, dec:0 },
      wcDir:  { label:'풍향 (from)',      unit:'°',  neg:false, dec:0 },
      wcSpd:  { label:'풍속',             unit:'kt', neg:false, dec:0 },
      wcHead: { label:'정풍(+) / 배풍(−)', unit:'kt', neg:true, dec:1 },
      wcCross:{ label:'측풍 (+우 / −좌)',  unit:'kt', neg:true, dec:1 },
      wcAng:  { label:'상대각',           unit:'°',  neg:true,  dec:0 },
      // True ↔ Magnetic
      mvTrue: { label:'진방위 TRUE',       unit:'°', neg:false, dec:0 },
      mvVar:  { label:'자기편차 (E+ / W−)', unit:'°', neg:true,  dec:1 },
      mvMag:  { label:'자방위 MAG',        unit:'°', neg:false, dec:0 },
      // Sunrise / Sunset
      sunLat: { label:'위도',  unit:'°', neg:true, dec:4 },
      sunLon: { label:'경도',  unit:'°', neg:true, dec:4 },
      // True ↔ Indicated Airspeed
      tasPA:  { label:'기압고도 PA',      unit:'ft', neg:true,  dec:0 },
      tasOAT: { label:'외기온도 OAT',     unit:'°C', neg:true,  dec:0 },
      tasIAS: { label:'지시대기속도 IAS', unit:'kt', neg:false, dec:1 },
      tasTAS: { label:'진대기속도 TAS',   unit:'kt', neg:false, dec:1 },
    };
    const _UV = { m:0, ft:0, km:0, nm:0, sm:0, dd:0, dmd:0, dmm:0, dmsd:0, dmsm:0, dmss:0,
      wkg:0, wlb:0, wg:0, woz:0, wmt:0,
      phpa:1013.25, pinhg:29.92, pkpa:101.325, ppsi:14.696, pmmhg:760.0, patm:1,
      flb:0, fkg:0, fusgal:0, fltr:0,
      daIA:0, daAS:29.92, daOAT:15, daOut:0,
      vnavAlt:0, vnavAng:-3,
      skt:0, skmh:0, smph:0, sms:0,
      tc:15, tf:59, tk:288.2,
      tsdGs:80, tsdDist:0, tsdTime:0,
      feQty:0, feFlow:600, feGs:80, feRsv:20, feEnd:0, feUse:0, feRange:0,
      wcCrs:0, wcDir:0, wcSpd:0, wcHead:0, wcCross:0, wcAng:0,
      mvTrue:0, mvVar:-8, mvMag:8,
      sunLat:37.5665, sunLon:126.9780,
      tasPA:0, tasOAT:15, tasIAS:100, tasTAS:100 };




    function switchMode(mode, target = '') {
        currentMode = mode;
        if(target) inputTarget = target;
        
        // 옛 이름 — 무선 화면(AUDIO)은 'NAV 무선' 화면으로, COM_INPUT 은 NAV 주파수 입력으로
        if (mode === 'AUDIO') { mode = currentMode = 'NAVRADIO'; }
        if (mode === 'COM_INPUT') { mode = currentMode = 'NAV_INPUT'; }
        if (mode === 'NAV_INPUT') {
            if (inputTarget !== 'nav1' && inputTarget !== 'nav2') inputTarget = 'nav1';
            currentInput = '';
            hasStartedTyping = false;
        } else if (mode === 'CHARTS') {
            expandedAirport = null;
        }

        renderContent();
    }




    // --- Modularized Render Functions ---
    
    // ── 홈 — CDU 키 모양의 정사각형 버튼 ──────────────────────────────
    // 비행 시뮬레이터 CDU 의 키처럼 도톰한 사각 키(윗면 밝게 · 아랫단 그림자 · 누르면 내려앉음).
    // 묶음 제목 글자는 두지 않는다. 순서는 묶음 차례(비행 준비 · 비상 · 항법 · 기상 · 도구) 그대로이고,
    // 묶음은 아이콘 색(--sec)으로만 갈린다. 칸 그림은 00-icons.js 한 벌(ICON_ALIAS).
    // 바깥 사이트로 나가는 것은 ↗ 로 표시한다.
    const HOME_SECTIONS = [
      { key: 'prep',  color: '#00e07a', items: [['fpl', '비행계획'], ['proc', 'PROC<br>절차'], ['sys', '포인트·<br>트랙']] },
      { key: 'emerg', color: '#ff8a80', items: [['emerg', '비상']] },
      { key: 'nav',   color: '#00e5ff', items: [['map', '지도'], ['navradio', 'NAV<br>무선'], ['vnav', 'VNAV'], ['afld', '공항<br>정보'], ['charts', '차트'], ['nrst', 'NRST<br>인근공항']] },
      { key: 'wx',    color: '#ffcc44', items: [['weather', 'Windy'], ['directTo', '저고도<br>날씨'], ['metar', 'METAR<br>TAF'], ['notam', 'NOTAM'], ['cctv', 'CCTV']] },
      { key: 'tool',  color: '#8ac6ff', items: [['util', '도구']] },
    ];
    function renderHomeScreen(container, footer, title) {
        title.innerText = "Home";
        const links = {
            'weather': "https://www.windy.com",
            'notam': "https://aim.koca.go.kr/xNotam/index.do?type=search2&language=ko_KR",
            'metar': "https://global.amo.go.kr/observation/metar.do",
            'directTo': "https://global.amo.go.kr/aami/lamis/main",
        };
        const actions = {
            sys: `data-act="switchMode" data-arg='["TRACKPOINT"]'`, navradio: `data-act="switchMode" data-arg='["NAVRADIO"]'`,
            fpl: `data-act="openFlightPlan"`, proc: `data-act="openProc"`, util: `data-act="utilOpen" data-arg='["MENU"]'`,
            map: `data-act="cduOpenMap"`, afld: `data-act="switchMode" data-arg='["AIRFIELD"]'`,
            cctv: `data-act="switchMode" data-arg='["CCTV"]'`, vnav: `data-act="utilOpen" data-arg='["VNAV"]'`,
            charts: `data-act="switchMode" data-arg='["CHARTS"]'`,
            nrst: `data-act="switchMode" data-arg='["NRST"]'`, emerg: `data-act="switchMode" data-arg='["EMERG"]'`,
        };
        const homeIcon = id => icon(id, 'ic-home');
        let keys = '';
        HOME_SECTIONS.forEach(sec => sec.items.forEach(([id, label]) => {
            const ext = !!links[id];
            const inner = `<div class="icon-box">${homeIcon(id)}</div><div class="icon-label">${label}</div>` +
                          (ext ? `<span class="home-ext" title="바깥 사이트로 열립니다">${icon('external')}</span>` : '');
            const attrs = `class="home-icon-wrapper home-key" data-home="${id}" data-grp="${sec.key}" style="--sec:${sec.color};"`;
            keys += ext
                ? `<a href="${links[id]}" target="_blank" rel="noopener noreferrer" ${attrs}>${inner}</a>`
                : `<div ${attrs} ${actions[id] || ''}>${inner}</div>`;
        }));
        // 아래 넓은 띠 — 위치 공유(29-team). 4×4 키 판은 그대로 두고 그 밑에 한 줄로.
        if (typeof teamHomeBar === 'function') { try { keys += teamHomeBar(); } catch (e) { _swallow(e); } }
        container.innerHTML = `<div class="home-keys" role="group" aria-label="CDU 메뉴">${keys}</div>`;
        footer.innerHTML = cduFooter('', `<div class="nav-btn" data-act="openUbikais"><span>🛰</span>UBIKAIS</div>`);
    }

    const UBIKAIS_URL = 'https://ubikais.fois.go.kr:8030/common/login?systemId=sysUbikais';

    // UBIKAIS 는 모바일 브라우저를 서버에서 걸러 낸다. 브라우저가 보내는
    // User-Agent 를 웹 페이지가 바꿀 방법은 없으므로 앱이 대신 통과시켜 줄 수는 없다.
    // 다만 브라우저의 '데스크톱 사이트' 설정을 켜면 UA 가 PC 것으로 바뀌어 열린다.
    // 그래서 모바일에서는 링크만 던지지 않고 그 한 단계를 함께 안내한다.
    // (PC 는 곧장 새 탭으로 연다 — 안내가 필요 없다)
    function openUbikais() {
        if (!uiIsMobile()) { uiOpenExternal(UBIKAIS_URL); return; }
        const ios = /iP(ad|hone|od)/.test(navigator.userAgent || '') ||
                    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const how = ios
            ? '사파리 주소창 왼쪽 [ㅏA] → "데스크탑 웹사이트 요청"'
            : '크롬 우측 상단 [⋮] → "데스크톱 사이트" 체크';
        uiConfirm(
            'UBIKAIS 는 모바일 브라우저로는 접속이 막혀 있습니다.\n' +
            '브라우저를 PC 모드로 바꾸면 그대로 열립니다.\n\n' +
            `① 아래 [새 탭에서 열기] 를 누릅니다\n` +
            `② ${how}\n` +
            '③ 새로고침하면 로그인 화면이 나옵니다\n\n' +
            '(한 번 켜 두면 그 브라우저는 다음부터 기억합니다)',
            { okText: '새 탭에서 열기', cancelText: '취소', linkHref: UBIKAIS_URL });
    }








    // NAV1 · NAV2 주파수 직접 입력 — 넣으면 곧장 튜닝(VOR · 로컬라이저 자동 매칭 · PFD 연동)
    function renderNavInputScreen(container, footer, title) {
        const k = inputTarget === 'nav2' ? 'NAV2' : 'NAV1', r = navRadios[k] || {};
        title.innerText = `${k} 주파수 입력`;
        let displayStr = currentInput;
        if (hasStartedTyping && displayStr.length > 3 && !displayStr.includes('.')) displayStr = displayStr.slice(0, 3) + '.' + displayStr.slice(3);
        const displayVal = hasStartedTyping ? (displayStr || '---.--') : (r.freq || '---.--');
        container.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; padding-top:10px;">
            <div style="text-align:center; color:white; font-size:11px; margin-bottom:10px;">
                지금 <b style="color:var(--text-green);">${r.id || '----'} ${r.freq || ''}</b></div>
            <div class="input-row" style="margin-top:0;">
                <div style="width:45px;"></div>
                <div class="freq-box-main">${displayVal}</div>
                <div class="item-btn" style="width:45px; height:45px;" data-act="backspaceInput" aria-label="지우기">⬅<br>지우기</div>
            </div>
            <div class="numpad-grid">
                ${[1,2,3,4,5,6,7,8,9].map(n => `<div class="num-circle" data-act="addInput" data-arg='["${n}"]'>${n}</div>`).join('')}
                <div></div><div class="num-circle" data-act="addInput" data-arg='["0"]'>0</div><div></div>
            </div></div>`;
        footer.innerHTML = cduFooter("switchMode('NAVRADIO')", `<div class="nav-btn enter-btn-blue" data-act="confirmInput"><span>↩</span>Enter</div>`);
    }



    // ── Utilities: Unit Converter (numpad-driven) ────────────────────────────

    // 페이지 정의 (메뉴에서 선택)
    const _UPAGES = {
      DIST:    { title:'길이 · 거리', fields:['m','ft','km','nm','sm'] },
      SPEED:   { title:'속도', fields:['skt','skmh','smph','sms'] },
      TEMP:    { title:'온도', fields:['tc','tf','tk'] },
      TSD:     { title:'시간 · 속도 · 거리', fields:['tsdGs','tsdDist','tsdTime'] },
      FUELEND: { title:'연료 체공 시간', inputs:['feQty','feFlow','feGs','feRsv'], answers:['feEnd','feUse','feRange'] },
      WIND:    { title:'바람 성분', inputs:['wcCrs','wcDir','wcSpd'], answers:['wcHead','wcCross','wcAng'] },
      SUN:     { title:'일출 · 일몰', sun:true },
      MAGVAR:  { title:'진방위 ↔ 자방위', fields:['mvTrue','mvVar','mvMag'] },
      COORD:   { title:'GPS 좌표', coord:true },
      WEIGHT:  { title:'무게', fields:['wkg','wlb','wg','woz','wmt'] },
      PRESS:   { title:'기압', fields:['phpa','pinhg','pkpa','ppsi','pmmhg','patm'] },
      FUEL:    { title:'연료 환산', fields:['flb','fkg','fusgal','fltr'], fuel:true },
      DENSALT: { title:'밀도 고도', densalt:true },
      TAS:     { title:'진대기속도 (IAS ↔ TAS)', fields:['tasPA','tasOAT','tasIAS','tasTAS'], tas:true },
      VNAV:    { title:'VNAV', fields:['vnavAlt','vnavAng'], vnav:true },
    };
    const _UMENU = [
      { id:'DIST',    name:'길이 · 거리', sub:'m · ft · km · NM · SM' },
      { id:'SPEED',   name:'속도',             sub:'kt · km/h · mph · m/s' },
      { id:'TEMP',    name:'온도',       sub:'°C · °F · K' },
      { id:'TSD',     name:'시간 · 속도 · 거리', sub:'GS · 거리 ↔ 소요시간' },
      { id:'FUELEND', name:'연료 체공 시간',    sub:'잔여연료 · 소모율 → 잔여시간 · 항속거리' },
      { id:'WIND',    name:'바람 성분',    sub:'코스 · 풍향풍속 → 정풍 · 측풍' },
      { id:'SUN',     name:'일출 · 일몰',  sub:'일출 · 일몰 · 시민박명 · 달' },
      { id:'MAGVAR',  name:'진방위 ↔ 자방위',   sub:'진방위 ↔ 자방위 (자기편차)' },
      { id:'COORD',   name:'GPS 좌표',   sub:'DD · DM · DMS · MGRS · UTM · 좌표 체계 고르기' },
      { id:'WEIGHT',  name:'무게',     sub:'kg · lb · g · oz · ton' },
      { id:'PRESS',   name:'기압',          sub:'inHg · hPa · kPa · psi · mmHg · atm' },
      { id:'FUEL',    name:'연료 환산',   sub:'gal · L · lb · kg' },
      { id:'DENSALT', name:'밀도 고도',  sub:'지시고도 · 고도계 수정치 · OAT → DA' },
      { id:'TAS',     name:'진대기속도 (IAS ↔ TAS)', sub:'PA · OAT → IAS ↔ TAS' },
    ];

    function utilOpen(id) {
      if (id === 'SETTINGS') { switchMode('SETTINGS'); return; }
      utilTab   = id;
      utilInput = '';
      if (id !== 'MENU') {
        const p = _UPAGES[id];
        utilActive = p.coord ? 'dd' : p.densalt ? 'daIA' : p.sun ? 'sunLat'
                   : (p.inputs ? p.inputs[0] : p.fields[0]);
      }
      switchMode('UTIL');
    }

    // 기압고도(ft)에서의 정압(hPa) — ISA 대류권 식
    function _tasPressHpa(ft) {
      return 1013.25 * Math.pow(1 - 6.87535e-6 * Math.max(-2000, Math.min(36089, ft)), 5.2558797);
    }
    // TAS / IAS 배율 = √(ρ0/ρ)
    function _tasRatio() {
      const T = _UV.tasOAT + 273.15;
      if (T <= 0) return 1;
      const rho = _tasPressHpa(_UV.tasPA) * 100 / (287.05287 * T);
      return rho > 0 ? Math.sqrt(1.225 / rho) : 1;
    }
    // 근거가 되는 값들을 같이 보여 준다 — 숫자 하나만 던지면 검산할 수가 없다
    function _tasNoteHtml() {
      const isa  = 15 - 1.98 * (_UV.tasPA / 1000);
      const dev  = _UV.tasOAT - isa;
      const da   = Math.round((_UV.tasPA + 120 * dev) / 10) * 10;
      const r    = _tasRatio();
      // 계산기 안에서 검산이 되도록 근거를 한 줄로 붙인다 — 화면을 길게 쓰면
      // 숫자판이 밀려 내려가므로 두 줄 안에 담는다.
      const line = (k, v) => `<span style="color:#556;">${k}</span> ` +
        `<span style="color:#8fb8bf;">${v}</span>`;
      return `<div style="font-size:10px;line-height:1.7;font-family:-apple-system,BlinkMacSystemFont,` +
        `Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;border-top:1px solid #1a2a30;` +
        `margin-top:8px;padding-top:5px;">` +
        `<div>` + line('ISA', isa.toFixed(1) + '°C · ' + (dev >= 0 ? '+' : '') + dev.toFixed(1) + '°C') +
        ` &nbsp;·&nbsp; ` + line('밀도고도', da.toLocaleString() + ' ft') +
        ` &nbsp;·&nbsp; ` + line('배율', '×' + r.toFixed(4)) + `</div>` +
        `<div style="color:#8a97a5;">밀도비 환산 (TAS = IAS × √(ρ₀/ρ)) · 압축성 보정 없음</div>` +
        `</div>`;
    }
    // 지금 비행 상태를 그대로 넣는다
    function utilTasHere() {
      try {
        _UV.tasPA  = Math.round(S.alt);
        // 계기가 보고 있는 것과 같은 기온을 넣는다(기상청 격자 → METAR 순).
        // 계산기 칸이라 빈 값을 둘 수 없으므로, 아무 자료도 없을 때만
        // 표준대기로 채운다.
        const _o = oatNow();
        _UV.tasOAT = Math.round(_o.c !== null ? _o.c : 15 - 1.98 * S.alt / 1000);
        _UV.tasIAS = +S.spd.toFixed(1);
        _utilConvert('tasIAS', _UV.tasIAS);
      } catch (e) { _swallow(e); }
      utilInput = '';
      switchMode('UTIL');
    }

    function utilFocus(fld) {
      utilActive = fld;
      utilInput  = '';
      switchMode('UTIL');
    }

    // ── Sunrise/Sunset: 현재 위치 채우기 + 결과 렌더 ──
    function utilSunHere() {
      try { _UV.sunLat = +S.lat.toFixed(4); _UV.sunLon = +S.lon.toFixed(4); } catch(e) { _swallow(e); }
      utilInput = '';
      switchMode('UTIL');
    }
    function _sunReadoutHtml() {
      let t = null;
      try { t = _sunTimes(_UV.sunLat, _UV.sunLon, new Date()); } catch(e) { _swallow(e); }
      if (!t) return `<div style="color:#e8a;font-size:11px;padding:8px 4px;">계산할 수 없습니다.</div>`;
      const hm = d => d ? String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0') : '--:--';
      const R = (l, v, c) => `<div style="display:flex;justify-content:space-between;padding:4px 6px;border-bottom:1px solid #12212c;">` +
        `<span style="color:#6a8494;font-size:10px;">${l}</span>` +
        `<span style="color:${c||'#dfeaf2'};font-size:13px;font-weight:bold;">${v}</span></div>`;
      let dayTxt = '--';
      if (t.rise && t.set) {
        const mins = Math.round((t.set - t.rise) / 60000);
        dayTxt = Math.floor(mins/60) + 'h ' + String(mins%60).padStart(2,'0') + 'm';
      }
      const today = new Date();
      const dstr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
      return `<div style="border:1px solid #223a4a;border-radius:6px;background:#08131c;padding:2px 6px;">` +
        R('날짜 (현지)', dstr, '#00e5ff') +
        R('시민박명 시작', hm(t.dawn), '#ffd54f') +
        R('일출', hm(t.rise), '#ffb74d') +
        R('일몰', hm(t.set), '#ff8a65') +
        R('시민박명 종료', hm(t.dusk), '#ba9bff') +
        R('주간 길이', dayTxt) +
        `</div>` +
        `<div style="color:#4a6274;font-size:10px;margin-top:5px;line-height:1.4;">※ 기기 현지시각 기준 · 오차 약 ±2분<br>야간비행 판단은 박명 시각을 기준으로 하십시오.</div>` +
        _moonReadoutHtml(hm, R);
    }
    // 지금 자리 — 도 · 도분 · 도분초 · MGRS · UTM(02-math). 고른 좌표 체계(앱 전체 표시)는 밝게 · 여기서 바로 바꾼다.
    // MGRS · UTM 을 넣어 가려면 D→ · 주소 찾기 칸에 그대로 넣는다.
    function _coordHereHtml() {
      if (!Number.isFinite(S.lat) || !Number.isFinite(S.lon)) return '';
      const R = (l, v, on) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 6px;border-bottom:1px solid #12212c;${on ? 'background:#00303c;' : ''}">` +
        `<span style="color:${on ? '#00e5ff' : '#6a8494'};font-size:10px;white-space:nowrap;">${on ? '● ' : ''}${l}</span><span class="cdu-here-${l}" style="color:${on ? '#00e5ff' : '#dfeaf2'};font-size:12px;font-weight:bold;text-align:right;">${v || '—'}</span></div>`;
      const chip = k => `<span class="cdu-csys${coordSys === k ? ' on' : ''}" data-act="setUnitSet" data-arg='["coord","${k}"]' style="cursor:pointer;padding:3px 9px;border-radius:4px;font-size:11px;font-weight:bold;` +
        `border:1px solid ${coordSys === k ? '#00e5ff' : '#3a4653'};background:${coordSys === k ? '#00303c' : '#161c23'};color:${coordSys === k ? '#00e5ff' : '#8a97a5'};">${COORD_SYS[k]}</span>`;
      return `<div class="cdu-rule">── 지금 자리 ─────────────</div>` +
        `<div style="border:1px solid #223a4a;border-radius:6px;background:#08131c;padding:2px 6px;">` +
        R('DD', coordFmt(S.lat, S.lon, 'dd'), coordSys === 'dd') + R('DM', coordFmt(S.lat, S.lon, 'ddm'), coordSys === 'ddm') +
        R('DMS', coordFmt(S.lat, S.lon, 'dms'), coordSys === 'dms') + R('MGRS', coordFmtMgrs(S.lat, S.lon), coordSys === 'mgrs') +
        R('UTM', coordFmtUtm(S.lat, S.lon), false) + `</div>` +
        `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:7px;"><span style="color:#8fb8bf;font-size:10px;">좌표 체계</span>` +
          Object.keys(COORD_SYS).map(chip).join('') + `</div>` +
        `<div style="color:#4a6274;font-size:10px;margin-top:5px;line-height:1.4;">고른 꼴로 지도 · 경로점 · 팝업 · 비상 화면 · 복사 글을 보이고, 경로점 좌표도 그 꼴로 넣습니다(설정 › 표시에서도 바꿈). ` +
        `D→ 찾기 칸은 어느 꼴이든 읽습니다(예: 52S CG 214 596 · 37 27.79N 126 26.47E)</div>`;
    }
    // 좌표 체계를 바꾸면 지금 보이는 좌표 화면을 다시 그린다
    appOn('coord:changed', () => { if (window.currentMode === 'UTIL' && utilTab === 'COORD') switchMode('UTIL'); });
    // 달 — 월출 · 월몰 · 월령 · 밝은 쪽 · 지금 높이 · 오늘 밤 조도 어림(02-math)
    function _moonReadoutHtml(hm, R) {
      const lat = _UV.sunLat, lon = _UV.sunLon, now = new Date();
      let mt, I, p, nl, night = null;
      try {
        mt = moonTimes(lat, lon, now); I = moonIllum(now); p = moonPos(now, lat, lon); nl = nightLight(now, lat, lon);
        night = moonNightPeak(lat, lon, now);
      } catch (e) { _swallow(e); return ''; }
      const lvC = { bright: '#9ccc65', mid: '#ffd54f', dark: '#ff8a65', twilight: '#90a4ae' };
      return `<div class="cdu-sec">MOON (오늘)</div>` +
        `<div style="border:1px solid #223a4a;border-radius:6px;background:#08131c;padding:2px 6px;">` +
        R('월출', mt.up ? '종일 떠 있음' : mt.down ? '뜨지 않음' : hm(mt.rise), '#e0e0e0') +
        R('월몰', mt.up || mt.down ? '—' : hm(mt.set), '#b0bec5') +
        R('월령 · 모양', `${I.age.toFixed(1)}일 · ${moonPhaseName(I)}`, '#fff59d') +
        R('밝은 쪽', `${Math.round(I.frac * 100)}% ${I.waxing ? '(차는 중)' : '(기우는 중)'}`, '#fff59d') +
        R('지금 달', p.alt > 0 ? `높이 ${Math.round(p.alt)}° · ${String(Math.round(p.az) % 360).padStart(3, '0')}°T` : '지평선 아래', p.alt > 0 ? '#dfeaf2' : '#6a8494') +
        R('지금 야간 조도', nl.lux == null ? '박명 · 낮' : `${MOON_LV[nl.lv]} ≈ ${nl.lux < 0.01 ? nl.lux.toFixed(3) : nl.lux.toFixed(2)} lux`, lvC[nl.lv]) +
        (night ? R('오늘 밤 달빛', night.lux > 0.0021 ? `가장 밝을 때 ${hm(night.t)} ≈ ${night.lux.toFixed(2)} lux` : '달빛 없음(별빛뿐)', night.lux >= 0.05 ? lvC.bright : night.lux >= 0.005 ? lvC.mid : lvC.dark) : '') +
        `</div>` +
        `<div style="color:#4a6274;font-size:10px;margin-top:5px;line-height:1.4;">※ 맑은 하늘 어림 — 구름 · 빛공해는 셈하지 않음 · 월출 · 월몰 오차 몇 분<br>보름달이 천정에 있으면 약 0.27 lux, 달이 없으면 약 0.002 lux(별빛)</div>`;
    }

    function utilFuelDensity() {
      fuelTypeIdx = (fuelTypeIdx + 1) % _FUELS.length;   // 유종 순환
      fuelLbGal   = _FUELS[fuelTypeIdx].d;
      _utilConvert('flb', _UV.flb);      // 현재 값 기준 재환산
      switchMode('UTIL');
    }

    function utilNumKey(k) {
      const cfg = _UF[utilActive];
      if (!cfg) return;
      if (k === 'CLR') {
        utilInput = utilInput.slice(0, -1);
      } else if (k === 'ENT') {
        const v = parseFloat(utilInput);
        if (!isNaN(v)) { _UV[utilActive] = v; _utilConvert(utilActive, v); }
        utilInput = '';
        switchMode('UTIL');
        return;
      } else if (k === '±') {
        if (!cfg.neg) return;
        utilInput = utilInput.startsWith('-') ? utilInput.slice(1) : (utilInput ? '-' + utilInput : '-');
      } else if (k === '.') {
        if (!utilInput.includes('.')) utilInput += '.';
      } else {
        if (utilInput.length < 12) utilInput += k;
      }
      const disp = document.getElementById('unp-disp');
      if (disp) disp.textContent = utilInput || _UV[utilActive].toFixed(cfg.dec);
    }

    function _utilConvert(src, v) {
      _UV[src] = v;
      // ── Length / Distance (base 미터) — m·ft·km·nm·sm 상호 변환 ──
      if (['m','ft','km','nm','sm'].includes(src)) {
        const meters = src==='m'?v : src==='ft'?v*0.3048 : src==='km'?v*1000 : src==='nm'?v*1852 : v*1609.344;
        _UV.m  = +meters.toFixed(3);        _UV.ft = +(meters/0.3048).toFixed(3);
        _UV.km = +(meters/1000).toFixed(4); _UV.nm = +(meters/1852).toFixed(4);
        _UV.sm = +(meters/1609.344).toFixed(4);
      }
      else if (src === 'dd') { _utilDDtoAll(v); }
      else if (src === 'dmd' || src === 'dmm') {
        const sgn = _UV.dmd < 0 ? -1 : 1;
        _utilDDtoAll(sgn * (Math.abs(_UV.dmd) + _UV.dmm / 60));
      }
      // ── Weight (base kg) ──
      else if (['wkg','wlb','wg','woz','wmt'].includes(src)) {
        const kg = src==='wkg'?v : src==='wlb'?v/2.20462 : src==='wg'?v/1000 : src==='woz'?v/35.27396 : v*1000;
        _UV.wkg=+kg.toFixed(2); _UV.wlb=+(kg*2.20462).toFixed(2); _UV.wg=+(kg*1000).toFixed(0);
        _UV.woz=+(kg*35.27396).toFixed(2); _UV.wmt=+(kg/1000).toFixed(4);
      }
      // ── Pressure (base hPa) ──
      else if (['phpa','pinhg','pkpa','ppsi','pmmhg','patm'].includes(src)) {
        const h = src==='phpa'?v : src==='pinhg'?v*33.8639 : src==='pkpa'?v*10 : src==='ppsi'?v*68.9476 : src==='pmmhg'?v/0.7500617 : v*1013.25;
        _UV.phpa=+h.toFixed(2); _UV.pinhg=+(h/33.8639).toFixed(2); _UV.pkpa=+(h/10).toFixed(2);
        _UV.ppsi=+(h/68.9476).toFixed(2); _UV.pmmhg=+(h*0.7500617).toFixed(2); _UV.patm=+(h/1013.25).toFixed(4);
      }
      // ── Fuel (base lb, 밀도 fuelLbGal) ──
      else if (['flb','fkg','fusgal','fltr'].includes(src)) {
        const d = fuelLbGal;
        const lb = src==='flb'?v : src==='fkg'?v*2.20462 : src==='fusgal'?v*d : (v/3.785412)*d;
        _UV.flb=+lb.toFixed(1); _UV.fkg=+(lb/2.20462).toFixed(1);
        _UV.fusgal=+(lb/d).toFixed(2); _UV.fltr=+(lb/d*3.785412).toFixed(2);
      }
      // ── Density Altitude (계산) ──
      else if (['daIA','daAS','daOAT'].includes(src)) {
        const pa  = _UV.daIA + (29.92 - _UV.daAS) * 1000;
        const isa = 15 - 1.98 * (pa / 1000);
        _UV.daOut = Math.round((pa + 120 * (_UV.daOAT - isa)) / 10) * 10;
      }
      // ── True ↔ Indicated Airspeed ──
      // 기압고도·외기온도로 공기밀도를 구해 밀도비로 환산한다(E6B·비행컴퓨터와 같은 방식).
      //   TAS = IAS × √(ρ0/ρ)
      // 압축성 보정은 넣지 않았다. 200kt 아래에서는 0.1% 수준이라 눈금에 안 보이고,
      // 넣으면 조종사가 원판 계산기로 검산한 값과 오히려 어긋난다.
      // IAS 를 넣으면 TAS 가, TAS 를 넣으면 IAS 가 나온다. PA·OAT 를 바꾸면
      // 지금 들어 있는 IAS 기준으로 TAS 를 다시 잡는다.
      else if (['tasPA','tasOAT','tasIAS','tasTAS'].includes(src)) {
        const r = _tasRatio();
        if (src === 'tasTAS') _UV.tasIAS = +(_UV.tasTAS / r).toFixed(1);
        else                  _UV.tasTAS = +(_UV.tasIAS * r).toFixed(1);
      }
      // ── Speed (base m/s) ──
      else if (['skt','skmh','smph','sms'].includes(src)) {
        const ms = src==='sms'?v : src==='skt'?v/1.94384 : src==='skmh'?v/3.6 : v/2.23694;
        _UV.sms=+ms.toFixed(3);          _UV.skt=+(ms*1.94384).toFixed(2);
        _UV.skmh=+(ms*3.6).toFixed(2);   _UV.smph=+(ms*2.23694).toFixed(2);
      }
      // ── Temperature (base °C) ──
      else if (['tc','tf','tk'].includes(src)) {
        const c = src==='tc'?v : src==='tf'?(v-32)*5/9 : v-273.15;
        _UV.tc=+c.toFixed(1); _UV.tf=+(c*9/5+32).toFixed(1); _UV.tk=+(c+273.15).toFixed(1);
      }
      // ── Time / Speed / Distance ──
      // GS·거리를 넣으면 시간이, 시간을 넣으면 거리가 계산된다
      else if (['tsdGs','tsdDist','tsdTime'].includes(src)) {
        if (src === 'tsdTime') {
          _UV.tsdDist = +(_UV.tsdGs * _UV.tsdTime / 60).toFixed(1);
        } else {
          _UV.tsdTime = _UV.tsdGs > 0 ? +(_UV.tsdDist / _UV.tsdGs * 60).toFixed(1) : 0;
        }
      }
      // ── Fuel Endurance (잔여연료·소모율 → 잔여시간·항속거리) ──
      else if (['feQty','feFlow','feGs','feRsv'].includes(src)) {
        const total = _UV.feFlow > 0 ? _UV.feQty / _UV.feFlow * 60 : 0;   // 총 잔여시간(min)
        const use   = Math.max(0, total - _UV.feRsv);                      // 예비 제외 가용(min)
        _UV.feEnd   = Math.round(total);
        _UV.feUse   = Math.round(use);
        _UV.feRange = Math.round(use / 60 * _UV.feGs);
      }
      // ── Wind Component (코스·풍향풍속 → 정풍/배풍·측풍) ──
      else if (['wcCrs','wcDir','wcSpd'].includes(src)) {
        const a = ((_UV.wcDir - _UV.wcCrs + 540) % 360) - 180;   // -180~+180
        _UV.wcAng   = Math.round(a);
        _UV.wcHead  = +(_UV.wcSpd * Math.cos(a * Math.PI/180)).toFixed(1);
        _UV.wcCross = +(_UV.wcSpd * Math.sin(a * Math.PI/180)).toFixed(1);
      }
      // ── True ↔ Magnetic (편차 East +, West −) ──
      else if (['mvTrue','mvVar','mvMag'].includes(src)) {
        const norm = d => ((Math.round(d) % 360) + 360) % 360;
        if (src === 'mvMag') _UV.mvTrue = norm(_UV.mvMag + _UV.mvVar);
        else                 _UV.mvMag  = norm(_UV.mvTrue - _UV.mvVar);
      }
      // ── Sunrise/Sunset: 입력만 저장(표시는 _sunReadoutHtml에서 계산) ──
      else if (src === 'sunLat' || src === 'sunLon') { /* no-op */ }
      // ── VNAV (타깃 고도·각도 입력 → 전역 상태 동기화, T-CUT 연동) ──
      else if (src === 'vnavAlt' || src === 'vnavAng') {
        try { vnavTgtAlt = _UV.vnavAlt; vnavAngle = _UV.vnavAng; vnavActive = true; } catch(e) { _swallow(e); }
        try { updateTerrainCut(); } catch(e) { _swallow(e); }
      }
      else {
        const sgn = _UV.dmsd < 0 ? -1 : 1;
        _utilDDtoAll(sgn * (Math.abs(_UV.dmsd) + _UV.dmsm / 60 + _UV.dmss / 3600));
      }
    }

    function _utilDDtoAll(dd) {
      _UV.dd = +dd.toFixed(6);
      const abs = Math.abs(dd), sgn = dd < 0 ? -1 : 1;
      const dInt = Math.floor(abs);
      const mTot = (abs - dInt) * 60;
      const mInt = Math.floor(mTot);
      const sec  = (mTot - mInt) * 60;
      _UV.dmd  = sgn * dInt;  _UV.dmm  = +mTot.toFixed(4);
      _UV.dmsd = sgn * dInt;  _UV.dmsm = mInt;  _UV.dmss = +sec.toFixed(2);
    }

    function renderUtilScreen(container, footer, title) {

      // ── 메뉴 목록 ──
      if (utilTab === 'MENU') {
        title.innerText = 'Utilities — Menu';
        container.innerHTML =
          `<div style="color:#556;font-size:10px;letter-spacing:1px;margin:2px 0 6px;">기능을 선택하세요</div>` +
          _UMENU.map(it =>
            `<div data-act="utilOpen" data-arg='["${it.id}"]' style="display:flex;align-items:center;justify-content:space-between;` +
              `padding:10px 10px;margin-bottom:5px;border:1px solid #1e3a4a;border-radius:5px;background:#0a1620;cursor:pointer;">` +
              `<div><div style="color:#00e5ff;font-size:12px;font-weight:bold;">${it.name}</div>` +
              `<div style="color:#567;font-size:10px;margin-top:1px;">${it.sub}</div></div>` +
              `<div style="color:#0090b0;font-size:14px;">›</div></div>`
          ).join('');
        footer.innerHTML = cduFooter("switchMode('HOME')");
        return;
      }

      const page = _UPAGES[utilTab];
      title.innerText = 'Utilities — ' + page.title;

      // 목록으로 돌아가기 버튼
      const backToMenu = `<div data-act="utilOpen" data-arg='["MENU"]' style="display:inline-flex;align-items:center;gap:4px;` +
        `padding:5px 10px;margin-bottom:7px;border:1px solid #2a4a5a;border-radius:4px;background:#0a1620;color:#00e5ff;` +
        `font-size:10px;font-weight:bold;cursor:pointer;">☰ 목록</div>`;

      // Tappable field row
      const ROW = (fld, answer) => {
        const c = _UF[fld], isAct = !answer && utilActive === fld;
        const val = (isAct && utilInput) ? utilInput : _UV[fld].toFixed(c.dec);
        const bg = answer ? '#0d2230' : (isAct ? '#001e28' : 'transparent');
        const bd = answer ? '#00e5ff' : (isAct ? '#00e5ff' : '#1a1a1a');
        const vc = answer ? '#00e5ff' : (isAct ? '#00e5ff' : '#aaa');
        const click = answer ? '' : `data-act="utilFocus" data-arg='["${fld}"]'`;
        return `<div ${click} style="` +
          `display:flex;align-items:center;justify-content:space-between;` +
          `padding:7px 8px;border-radius:4px;cursor:${answer?'default':'pointer'};margin-bottom:3px;` +
          `background:${bg};border:1px solid ${bd};">` +
          `<span style="color:${answer?'#8fb8bf':'#8a97a5'};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;letter-spacing:0.5px;">${c.label}</span>` +
          `<span style="color:${vc};font-size:14px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;letter-spacing:1px;">` +
            `${val}<span style="color:#7f8c99;font-size:10px;margin-left:3px;">${c.unit}</span>` +
          `</span></div>`;
      };

      let fieldsHtml = '';
      if (page.coord) {
        fieldsHtml =
          `<div class="cdu-rule first">── DD ──────────────────</div>` +
          ROW('dd') +
          `<div class="cdu-rule">── DM ──────────────────</div>` +
          ROW('dmd') + ROW('dmm') +
          `<div class="cdu-rule">── DMS ─────────────────</div>` +
          ROW('dmsd') + ROW('dmsm') + ROW('dmss') +
          _coordHereHtml();
      } else if (page.densalt) {
        fieldsHtml =
          `<div class="cdu-sec first">INPUT (값 입력 후 ENT)</div>` +
          ROW('daIA') + ROW('daAS') + ROW('daOAT') +
          `<div class="cdu-sec">ANSWER</div>` +
          ROW('daOut', true);
      } else if (page.vnav) {
        fieldsHtml =
          `<div class="cdu-sec first">INPUT (값 입력 후 ENT)</div>` +
          ROW('vnavAlt') + ROW('vnavAng') +
          `<div class="cdu-sec">VNAV (실시간)</div>` +
          `<div id="vnav-readout">${_vnavReadoutHtml()}</div>`;
      } else if (page.sun) {
        fieldsHtml =
          `<div data-act="utilSunHere" style="display:inline-flex;align-items:center;gap:4px;` +
            `padding:5px 10px;margin-bottom:7px;border:1px solid #2a4a5a;border-radius:4px;background:#0a1620;` +
            `color:#00e5ff;font-size:10px;font-weight:bold;cursor:pointer;">📍 현재 위치 사용</div>` +
          `<div class="cdu-sec first">POSITION (값 입력 후 ENT)</div>` +
          ROW('sunLat') + ROW('sunLon') +
          `<div class="cdu-sec">SUN (오늘)</div>` +
          _sunReadoutHtml();
      } else if (page.tas) {
        fieldsHtml =
          `<div data-act="utilTasHere" style="display:inline-flex;align-items:center;gap:4px;` +
            `padding:5px 10px;margin-bottom:7px;border:1px solid #2a4a5a;border-radius:4px;background:#0a1620;` +
            `color:#00e5ff;font-size:10px;font-weight:bold;cursor:pointer;">✈ 현재 비행상태 사용</div>` +
          `<div class="cdu-sec first">CONDITION (값 입력 후 ENT)</div>` +
          ROW('tasPA') + ROW('tasOAT') +
          `<div class="cdu-sec">SPEED (어느 쪽이든 넣으면 나머지가 나온다)</div>` +
          ROW('tasIAS') + ROW('tasTAS') +
          _tasNoteHtml();
      } else if (page.inputs) {
        // 입력 → 계산 결과(ANSWER) 형태의 범용 페이지
        fieldsHtml =
          `<div class="cdu-sec first">INPUT (값 입력 후 ENT)</div>` +
          page.inputs.map(f => ROW(f)).join('') +
          `<div class="cdu-sec">ANSWER</div>` +
          page.answers.map(f => ROW(f, true)).join('');
      } else if (page.fuel) {
        fieldsHtml =
          `<div data-act="utilFuelDensity" style="display:flex;align-items:center;justify-content:space-between;` +
            `padding:6px 8px;margin-bottom:6px;border:1px solid #2a4a6a;border-radius:4px;background:#0a1420;cursor:pointer;">` +
            `<span style="color:#88aacc;font-size:10px;">Fuel Type</span>` +
            `<span style="color:#8ac6ff;font-size:12px;font-weight:bold;">${_FUELS[fuelTypeIdx].name} · ${fuelLbGal.toFixed(1)} lb/gal ⟳</span></div>` +
          page.fields.map(f => ROW(f)).join('');
      } else {
        fieldsHtml = page.fields.map(f => ROW(f)).join('');
      }

      // Numpad
      const cfg = _UF[utilActive];
      const dispVal = utilInput || (cfg ? _UV[utilActive].toFixed(cfg.dec) : '0');
      // 주파수 입력창과 동일한 둥근(원형) 버튼 스타일 — 절반 크기(36px)로 축소
      const CB = `display:flex;align-items:center;justify-content:center;width:36px;height:36px;` +
        `background:radial-gradient(circle at 30% 30%, #444, #111);border:0.7px solid #555;border-radius:50%;` +
        `box-shadow:0 2px 4px rgba(0,0,0,0.55);cursor:pointer;user-select:none;` +
        `font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;color:#00e5ff;font-size:14px;`;
      // CLR/ENT는 키패드 우측에 세로 배치 → 높이 축소(한 화면에 들어오도록)
      const PBc = `display:flex;align-items:center;justify-content:center;flex:1;border-radius:12px;cursor:pointer;user-select:none;` +
        `font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;font-weight:bold;font-size:13px;`;
      const numpadHtml =
        `<div style="background:#050f14;border:1px solid #1a1a1a;border-radius:9px;padding:7px;margin-top:6px;">` +
          `<div id="unp-disp" style="background:#000;border:1.5px solid #333;border-radius:7px;` +
            `color:#00e5ff;font-size:17px;text-align:right;padding:4px 10px;margin-bottom:6px;` +
            `font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;min-height:26px;display:flex;align-items:center;justify-content:flex-end;` +
            `letter-spacing:1px;">${dispVal}</div>` +
          `<div style="display:flex;gap:6px;justify-content:center;align-items:stretch;">` +
            `<div style="display:grid;grid-template-columns:repeat(3,36px);gap:6px;">` +
              ['7','8','9','4','5','6','1','2','3'].map(n =>
                `<div style="${CB}" data-act="utilNumKey" data-arg='["${n}"]'>${n}</div>`
              ).join('') +
              `<div style="${CB}color:#aaa;" data-act="utilNumKey" data-arg='["±"]'>±</div>` +
              `<div style="${CB}" data-act="utilNumKey" data-arg='["0"]'>0</div>` +
              `<div style="${CB}color:#aaa;" data-act="utilNumKey" data-arg='["."]'>.</div>` +
            `</div>` +
            `<div style="display:flex;flex-direction:column;gap:6px;width:54px;">` +
              `<div style="${PBc}background:#2a0e0e;color:#ff6666;border:1px solid #663333;" data-act="utilNumKey" data-arg='["CLR"]'>CLR</div>` +
              `<div style="${PBc}background:#00252e;color:#00e5ff;border:1px solid #00e5ff;" data-act="utilNumKey" data-arg='["ENT"]'>ENT</div>` +
            `</div>` +
          `</div>` +
        `</div>`;

      // VNAV는 독립 기능이라 상단 '목록' 버튼 없이 표시하고, Back은 HOME으로
      container.innerHTML = (page.vnav ? '' : backToMenu) + fieldsHtml + numpadHtml;

      footer.innerHTML = cduFooter(page.vnav ? "switchMode('HOME')" : "utilOpen('MENU')");
    }


    // ── 설정(Settings) 화면 ──
    function _setToggle(which) {
      if (which === 'night') toggleNightMode();
      else if (which === 'rings') toggleRangeRings();
      else if (which === 'metar') { autoMetarOn = !autoMetarOn; appStore.setFlag('autoMetarOn', autoMetarOn); }
      else if (which === 'aspc') toggleInhib('aspc');
      else if (which === 'taws') toggleInhib('taws');
      else if (which === 'voice' && typeof voiceToggle === 'function') voiceToggle();
      else if (which === 'autorec' && typeof autoRecToggle === 'function') autoRecToggle();
      else if (which === 'ndb' && typeof ndbToggle === 'function') ndbToggle();
      else if (which === 'rwy' && typeof rwyToggle === 'function') rwyToggle();
      // 뒤 파일(13-*)이 보탠 켜고 끄기
      else if (typeof SET_TOGGLES !== 'undefined' && typeof SET_TOGGLES[which] === 'function') SET_TOGGLES[which]();
      switchMode('SETTINGS');
    }

    function setGrpToggle(id) {
      let shut = {}; try { shut = JSON.parse(localStorage.getItem('setShut') || '{}') || {}; } catch (e) { _swallow(e); }
      shut[id] = !shut[id];
      appStore.set('setShut', shut);
      const sc = document.getElementById('mainContentArea'), y = sc ? sc.scrollTop : 0;
      switchMode('SETTINGS');
      if (sc) sc.scrollTop = y;
    }

    function renderSettingsScreen(container, footer, title) {
      title.innerText = 'Settings';
      const back = `<div data-act="switchMode" data-arg='["HOME"]' style="display:inline-flex;align-items:center;gap:4px;` +
        `padding:5px 10px;margin-bottom:8px;border:1px solid #2a4a5a;border-radius:4px;background:#0a1620;color:#00e5ff;` +
        `font-size:10px;font-weight:bold;cursor:pointer;">🏠 홈</div>`;
      const TOG = (which, label, sub, on) =>
        `<div data-act="_setToggle" data-arg='["${which}"]' style="display:flex;align-items:center;justify-content:space-between;` +
          `padding:9px 10px;margin-bottom:5px;border:1px solid ${on ? '#00e5ff66' : '#1e2630'};border-radius:5px;` +
          `background:#0a1116;cursor:pointer;">` +
          `<div><div style="color:#cdd6df;font-size:12px;font-weight:bold;">${label}</div>` +
          `<div style="color:#567;font-size:10px;margin-top:1px;">${sub}</div></div>` +
          `<div style="flex:0 0 auto;width:46px;height:22px;border-radius:11px;background:${on ? '#00485a' : '#20262e'};` +
          `border:1px solid ${on ? '#00e5ff' : '#3a4653'};position:relative;">` +
          `<div style="position:absolute;top:1px;${on ? 'right:1px' : 'left:1px'};width:18px;height:18px;border-radius:50%;` +
          `background:${on ? '#00e5ff' : '#6b7683'};"></div></div></div>`;
      const ACT = (attrs, label, sub) =>
        `<div ${attrs} style="display:flex;align-items:center;justify-content:space-between;` +
          `padding:9px 10px;margin-bottom:5px;border:1px solid #2a3a4a;border-radius:5px;background:#0a1420;cursor:pointer;">` +
          `<div><div style="color:#8ac6ff;font-size:12px;font-weight:bold;">${label}</div>` +
          `<div style="color:#567;font-size:10px;margin-top:1px;">${sub}</div></div>` +
          `<div style="color:#4a7aaa;font-size:14px;">›</div></div>`;
      // 단위 선택(2지선다) 행
      const UNI = (kind, label, opts, cur) =>
        `<div style="display:flex;align-items:center;justify-content:space-between;` +
          `padding:8px 10px;margin-bottom:5px;border:1px solid #1e2630;border-radius:5px;background:#0a1116;">` +
          `<div style="color:#cdd6df;font-size:12px;font-weight:bold;">${label}</div>` +
          `<div style="display:flex;gap:4px;">` +
          opts.map(o => `<div data-act="setUnitSet" data-arg='["${kind}","${o.v}"]' ` +
            `style="cursor:pointer;padding:4px ${opts.length > 2 ? 8 : 12}px;border-radius:4px;font-size:11px;font-weight:bold;` +
            `border:1px solid ${cur===o.v?'#00e5ff':'#3a4653'};background:${cur===o.v?'#00303c':'#161c23'};` +
            `color:${cur===o.v?'#00e5ff':'#8a97a5'};">${o.t}</div>`).join('') +
          `</div></div>`;
      // 묶음 — 표시 · 경보 · 항법 보조 · 기록 · 앱. 제목을 누르면 접고 편다(기기에 남는다)
      // 뒤 파일(13-*)이 보탠 줄은 settingsExtraRows(묶음, …) 로 그 묶음 끝에 붙는다
      const xr = g => (typeof settingsExtraRows === 'function' ? settingsExtraRows(g, TOG, ACT) : '');
      let shut = {}; try { shut = JSON.parse(localStorage.getItem('setShut') || '{}') || {}; } catch (e) { _swallow(e); }
      const GRP = (id, label, body) => {
        const n = (body.match(/padding:(?:9|8)px 10px;margin-bottom:5px;/g) || []).length;   // 줄 수(TOG · ACT · UNI)
        return `<div class="set-grp${shut[id] ? ' shut' : ''}" data-grp="${id}">` +
          `<div class="set-gh" data-act="setGrpToggle" data-arg='["${id}"]'><span>${label}</span><i>${n}</i><b>${shut[id] ? '▸' : '▾'}</b></div>` +
          `<div class="set-gb">${body}</div></div>`;
      };
      container.innerHTML = back +
        GRP('display', '표시',
          `<div class="set-sub">단위 (정보 표시)</div>` +
          UNI('alt',  '고도', [{v:'ft',t:'ft'},   {v:'m',t:'m'}],      unitAlt) +
          UNI('dist', '거리', [{v:'NM',t:'NM'},   {v:'km',t:'km'}],    unitDist) +
          UNI('spd',  '속도', [{v:'kt',t:'kt'},   {v:'kmh',t:'km/h'}], unitSpd) +
          UNI('temp', '온도', [{v:'C',t:'°C'},    {v:'F',t:'°F'}],     unitTemp) +
          UNI('coord', '좌표', Object.keys(COORD_SYS).map(k => ({ v: k, t: COORD_SYS[k] })), coordSys) +
          `<div style="color:#4a5563;font-size:10px;margin:-1px 0 8px 2px;line-height:1.4;">` +
            `PFD 계기(속도·고도·VSI·BRG)와 지도·T-CUT·VNAV·INFO·경보에 모두 적용됩니다.<br>` +
            `좌표는 지도 · 경로점 · 팝업 · 비상 화면 · 복사 글에 그 꼴로 보이고, 경로점 좌표도 그 꼴로 넣습니다(도 · 도분 · 도분초 · MGRS).<br>` +
            `고도를 m로 두면 수직속도(VSI)는 m/s로 표시됩니다.</div>` +
          TOG('night', '야간 모드', '지도·화면 저휘도 + 붉은 딤', nightMode) +
          TOG('rings', '거리 링', `항공기 중심 거리·방위 링 — 축척에 맞춰 반지름을 저절로 고른다 (지금 ${ringRadii.map(r => _ringLbl(r)).join(' · ')})`, rangeRingsOn) +
          TOG('ndb', 'NDB 표시', '지도에 국내 NDB(무지향표지) 표시', typeof ndbLayerOn !== 'undefined' && ndbLayerOn) +
          TOG('rwy', '활주로 · 연장선', '확대하면 활주로 모양과 진입 연장선(3NM)을 그림', typeof rwyLayerOn !== 'undefined' && rwyLayerOn) +
          xr('display')) +
        GRP('alert', '경보',
          TOG('aspc', '공역 경보', inhibAspc ? 'INHIBIT(억제됨)' : '접근/진입 경보 사용', !inhibAspc) +
          TOG('taws', 'HTAWS 지형경보', inhibTaws ? 'INHIBIT(억제됨)' : '전방 지형 경보 사용', !inhibTaws) +
          TOG('voice', '음성 알림', (typeof voiceEnabled === 'function' && voiceEnabled()) ? '공역·지형·웨이포인트·강하 시작을 말로 알림' : '꺼짐 — 화면 경보만', typeof voiceEnabled === 'function' && voiceEnabled()) +
          xr('alert')) +
        GRP('nav', '항법 보조',
          TOG('metar', '자동 METAR', '근처 공항 METAR로 OAT 자동 반영', autoMetarOn) +
          xr('nav')) +
        GRP('log', '기록',
          TOG('autorec', '자동 녹화', '지상속도 30kt 를 30초 넘으면 항적 녹화 시작 · 2분 멈추면 끝(GPS)', typeof autoRecOn !== 'undefined' && autoRecOn) +
          xr('log') +
          ACT(act('switchMode', 'DIAG'), '🩺 진단 기록', '오류 · 저장 공간 · GPS 상태 — 문제가 생기면 복사해서 보내기')) +
        GRP('app', '앱 · 오프라인',
          ACT(act('pwaInstall'), '홈 화면에 추가', 'PWA 설치(앱처럼 실행)') +
          ACT(act('prefetchTiles'), '주변 지도 캐시', '현재 화면 주변 타일 미리 저장') +
          ACT(act('routePrefetch'), '🗺 경로 지도 미리 받기', '비행계획 경로 양옆 5NM · 줌 8~12 (오프라인 대비)') +
          ACT(act('backupExport'), '💾 전체 백업 내보내기', '설정 · 포인트·트랙 · 계획 보관함 · 비행 기록을 파일 하나로') +
          ACT(act('backupImport'), '♻ 백업에서 복원', '새 기기에서 백업 파일로 한 번에 되살리기') +
          ACT(act('showHelpOverlay'), '사용 안내 다시 보기', '시작 안내 오버레이 표시') +
          ACT(act('feedbackOpen'), '💡 건의사항', '프로그램 개선 의견 보내기(관리자만 읽게 암호화) · 관리자 보기') +
          xr('app'));
      footer.innerHTML = cduFooter("switchMode('HOME')");
    }

    // TRACK & POINT 화면은 js/13-trackpoint.js 로 옮겼다(CDU_SCREENS.TRACKPOINT).

    // --- Main Content Renderer Route ---
    function renderContent() {
        window._cduRenderContent = renderContent; // 전역 노출 (Charts 기능에서 참조)
        const container = document.getElementById('mainContentArea');
        const footer = document.getElementById('footerNav');
        const title = document.getElementById('modeTitle');
        container.innerHTML = '';

        switch(currentMode) {
            case 'HOME': renderHomeScreen(container, footer, title); break;
            case 'NAV_INPUT': renderNavInputScreen(container, footer, title); break;
            case 'NAV_SEL': renderNavSelectScreen(container, footer, title); break;
            case 'AIRFIELD': renderAirfieldScreen(container, footer, title); break;
            case 'CCTV': renderCctvScreen(container, footer, title); break;
            case 'AIRFIELD_DETAIL': renderAirfieldDetailScreen(container, footer, title); break;
            case 'UTIL': renderUtilScreen(container, footer, title); break;
            case 'SETTINGS': renderSettingsScreen(container, footer, title); break;
            case 'CHARTS': renderChartsScreen(container, footer, title); break;
            default:
                if (typeof CDU_SCREENS[currentMode] === 'function') CDU_SCREENS[currentMode](container, footer, title);
        }
        appEmit('cdu:screen', currentMode, container, footer, title);   // NRST 헬기장·회항 …
    }



    // ── NAV1/NAV2 VOR 튜닝 화면 ──
    let _navSelTarget = 'nav1';   // 현재 튜닝 대상 무선
    function openNavSel(id) { _navSelTarget = id; switchMode('NAV_SEL'); }
    function renderNavSelectScreen(container, footer, title) {
        title.innerText = (_navSelTarget === 'nav1' ? 'NAV1' : 'NAV2') + ' — 항행표지 선택';
        const _r = navRadios[_navSelTarget === 'nav2' ? 'NAV2' : 'NAV1'] || {}, cur = { id: _r.id, act: _r.freq };
        // 한 줄 = 한 표지소. VOR 은 하늘색, 로컬라이저는 분홍(지도 심볼과 같은 색).
        const row = (id, name, freq, col) => {
            const sel = (id === cur.id) ? 'border-color:#00e5ff;background:#03202a;' : '';
            return `<div data-act="pickNavVor" data-arg='["${id}"]' style="display:grid;grid-template-columns:56px 1fr 64px;align-items:center;gap:8px;
                padding:9px 10px;margin-bottom:6px;border:1px solid #234;border-radius:6px;cursor:pointer;${sel}">
                <span style="color:#fff;font-weight:bold;font-size:13px;">${id}</span>
                <span style="color:#9fb4c8;font-size:11px;">${name}</span>
                <span style="color:${col};font-weight:bold;font-size:12px;text-align:right;">${freq}</span>
            </div>`;
        };
        const grp = t => `<div style="color:#6a8494;font-size:10px;letter-spacing:1px;margin:10px 2px 5px;">${t}</div>`;
        // 표지소 이름(ANYANG VORTAC 등) 순이 아니라 식별부호(SEL 등) 순으로 늘어놓는다
        // — 조종사가 차트·관제에서 실제로 부르고 찾는 것은 그 약어다.
        const byId = (a, b) => a.id.localeCompare(b.id);
        const vorRows = ENR_VORS.filter(v => v.freq)
            .slice().sort(byId)
            .map(v => row(v.id, v.name, v.freq, '#00e5ff')).join('');
        // 로컬라이저는 공항끼리 주파수가 겹친다 — 이름으로 고르면 그 국이 확실히 잡힌다.
        const locs = LOC_STATIONS.slice().sort(byId);
        const locRows = locs.map(v => row(v.id, `${v.name} RWY ${v.rwy} LOC`, v.freq, '#f06292')).join('');
        const rows = grp('VOR · VORTAC') + vorRows +
                     (locRows ? grp(`로컬라이저(LOC) — ${locs.length}개소`) + locRows : '');
        container.innerHTML = `<div style="padding:8px 6px;overflow-y:auto;height:100%;">
            <div style="color:#9fb4c8;font-size:10px;margin-bottom:8px;">현재: <b style="color:#00e5ff;">${cur.id||'----'} ${cur.act||''}</b>
                &nbsp;·&nbsp;명칭을 선택하거나 아래 버튼으로 주파수를 직접 입력하세요.
                <br><span style="color:#6a8494;">로컬라이저는 여러 공항이 같은 주파수를 씁니다 —
                주파수만 넣으면 <b>가장 가까운 국</b>이 잡힙니다.</span></div>
            <div data-act="switchMode" data-arg='["NAV_INPUT","${_navSelTarget}"]' style="text-align:center;padding:9px;margin-bottom:10px;
                border:1px solid #b8860b;border-radius:6px;color:#facc15;font-weight:bold;font-size:12px;cursor:pointer;">⌨ 직접 주파수 입력</div>
            ${rows}
        </div>`;
        footer.innerHTML = cduFooter("switchMode('NAVRADIO')");
    }
    // 명칭 선택 → 무선 튜닝 + PFD 연동 (VOR · 로컬라이저 공용)
    function pickNavVor(vorId) {
        const v = _resolveVor(null, vorId);
        if (!v) return;
        try { setNavRadio(_navSelTarget === 'nav1' ? 'NAV1' : 'NAV2', v.freq, v.id); } catch(e) { _swallow(e); }
        try { if (typeof navAutoManual === 'function') navAutoManual(); } catch(e) { _swallow(e); }
        switchMode('NAVRADIO');
    }

    // ── 비행장 정보 화면 ──
    let _afldIdx = null;
    let _afldUnlocked = false;   // 군공항 포함 전체 공개 여부(보안)
    // 2자리 표준 코드는 ICAO(RK__)로 표기, 그 외(G515 등)는 원본 유지
    // icao 필드가 있으면 그것을 쓰고, 없으면 2자리 코드에서 'RK'+code로 파생한다.
    // (군 비행장 일부는 파생 규칙이 실제 ICAO와 다를 수 있어 데이터로 덮어쓸 수 있게 둔다)
    function _afldIcao(a) { return a.icao || ((a.code && a.code.length === 2) ? 'RK' + a.code : a.code); }
    let _afldMsg = '';   // 튜닝 결과 안내(상세 화면 상단)
    function openAirfield(i) { _afldIdx = i; _afldMsg = ''; _afldPending = null; switchMode('AIRFIELD_DETAIL'); }
    let _afldPending = null;   // 튜닝 대상 선택 대기: { freq, type:'COM'|'NAV' }
    // 주파수 문자열에서 VHF(COM)·NAV(VOR/LLZ) 주파수를 탭 가능한 링크로 변환(UHF/기타는 평문)
    function _afldFreqHtml(str) {
        if (!str) return '-';
        return String(str).replace(/\d{2,3}\.\d{1,3}/g, (m) => {
            const f = parseFloat(m);
            if (f >= 108 && f < 118)  return `<span data-act="afldPick" data-arg='["${m}","NAV"]' style="color:#9fd0ff;text-decoration:underline;cursor:pointer;">${m}</span>`;
            if (f >= 118 && f < 137)  return `<span data-act="afldPick" data-arg='["${m}","COM"]' style="color:#8fe6c8;text-decoration:underline;cursor:pointer;">${m}</span>`;
            return m;   // UHF(225~400)·기타(HF/CH)는 평문
        });
    }
    // 주파수 탭 → 어느 라디오에 넣을지 선택 대기
    // NAV 는 넣을 무선(1/2)을 고르고, COM 은 곧장 '주파수 메모'에 남긴다(앱이 무선기를 조작할 수 없다)
    function afldPick(freq, type) {
        if (type === 'COM') {
            const a = AIRFIELD_INFO[_afldIdx];
            try { if (typeof comMemoAdd === 'function') comMemoAdd(freq, a ? `${a.name}` : ''); } catch (e) { _swallow(e); }
            _afldPending = null; _afldMsg = `${freq} 주파수 메모에 남김`;
            switchMode('AIRFIELD_DETAIL'); return;
        }
        _afldPending = { freq, type }; _afldMsg = ''; switchMode('AIRFIELD_DETAIL');
    }
    function afldCancelPick() { _afldPending = null; switchMode('AIRFIELD_DETAIL'); }
    // NAV/LLZ → 선택한 NAV + VOR 매칭 + PFD 연동
    function afldPutNav(freq, id) {    // id: 'nav1' | 'nav2'
        // VOR 뿐 아니라 로컬라이저까지 찾는다(_resolveVor) — 종전에는 ILS 주파수를
        // 넣으면 명칭 칸이 빈 채로 남았다.
        const m = _resolveVor(freq, null);
        try { setNavRadio(id === 'nav1' ? 'NAV1' : 'NAV2', freq, m ? m.id : null); } catch(e) { _swallow(e); }
        try { if (typeof navAutoManual === 'function') navAutoManual(); } catch(e) { _swallow(e); }
        _afldMsg = `${id.toUpperCase()} ← ${freq}${m ? ' (' + m.id + ')' : ''}`;
        _afldPending = null;
        switchMode('AIRFIELD_DETAIL');
    }
    // 상단 ALL 버튼 — 코드 입력 시 전체(군공항 포함) 공개, 실패 시 AIP 공개 공항만
    async function afldToggleAll() {
        if (_afldUnlocked) { _afldUnlocked = false; switchMode('AIRFIELD'); return; }
        const p = await uiPrompt('전체 비행장 보기\n접근 코드를 입력하세요:', '', { password: true });
        if (p === 'thdenfl') { _afldUnlocked = true; }
        else { _afldUnlocked = false; if (p !== null) uiAlert('코드가 올바르지 않습니다.\nAIP 공개 공항만 표시됩니다.'); }
        switchMode('AIRFIELD');
    }
    // ── CCTV 선택 화면 (BADA / Park → 외부 사이트) ──
    function renderCctvScreen(container, footer, title) {
        title.innerText = 'CCTV';
        const item = (label, url, desc) => `<a href="${url}" target="_blank" style="text-decoration:none;display:block;">` +
            `<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 12px;margin-bottom:9px;border:1px solid #1e3a4a;border-radius:6px;background:#0a1620;">` +
            `<div><div style="color:#00e5ff;font-size:14px;font-weight:bold;">${label}</div>` +
            `<div style="color:#567;font-size:10px;margin-top:2px;">${desc}</div></div>` +
            `<div style="color:#0090b0;font-size:16px;">↗</div></div></a>`;
        container.innerHTML = `<div style="padding:10px 6px;">` +
            `<div style="color:#556;font-size:10px;letter-spacing:1px;margin-bottom:8px;">CCTV를 선택하세요 (외부 사이트)</div>` +
            item('바다 CCTV', 'https://www.badatime.com/cctv', '연안·해상 CCTV (바다타임)') +
            item('국립공원 CCTV', 'https://m.knps.or.kr/main/menuctrl.do?menuNo=10', '국립공원 탐방로 실시간 CCTV') +
            item('독도/울릉도', 'https://www.ulleung.go.kr/live/index.do', '울릉군 실시간 CCTV') +
            item('한라산', 'https://www.jeju.go.kr/tool/halla/cctv.html', '한라산 실시간 CCTV') +
            `</div>`;
        footer.innerHTML = cduFooter("switchMode('HOME')");
    }
    function renderAirfieldScreen(container, footer, title) {
        title.innerText = 'Airfield Info';
        const list = AIRFIELD_INFO;
        // 원래 인덱스를 유지한 채 이름 가나다순 정렬
        const rows = list
          .map((a, i) => ({ a, i }))
          .filter(o => _afldUnlocked || o.a.pub)      // 잠금 시 군공항 숨김
          .sort((x, y) => x.a.name.localeCompare(y.a.name, 'ko'))
          .map(({ a, i }) => {
            const mil = a.pub ? '' : ` <span style="color:#ff8a65;font-size:10px;">군</span>`;
            return `
            <div data-act="openAirfield" data-arg='[${i}]' style="display:grid;grid-template-columns:1fr 52px 64px;align-items:center;gap:6px;
                padding:9px 10px;margin-bottom:5px;border:1px solid #234;border-radius:6px;cursor:pointer;">
              <span style="color:#fff;font-weight:bold;font-size:13px;">${a.name}${a.code ? ` <span style="color:#7fe0c0;font-size:10px;">(${_afldIcao(a)})</span>` : ''}${mil}</span>
              <span style="color:#00e5ff;font-size:11px;text-align:right;">${a.elev != null ? uAlt(a.elev) : '-'}</span>
              <span style="color:#9fb4c8;font-size:10px;text-align:right;">${(a.rwy || '').split(' ')[0]}</span>
            </div>`;
        }).join('');
        const allBtn = `<div data-act="afldToggleAll" style="cursor:pointer;padding:6px 14px;border-radius:6px;font-weight:bold;font-size:12px;
            border:1px solid ${_afldUnlocked ? '#ff8a65' : '#4a90d9'};color:${_afldUnlocked ? '#ff8a65' : '#7ab8f5'};">${_afldUnlocked ? 'ALL ✓' : 'ALL'}</div>`;
        container.innerHTML = `<div style="padding:8px 6px;overflow-y:auto;height:100%;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;">
              <div style="color:#9fb4c8;font-size:10px;">국내 비행장 주파수 · VOR · ILS · RWY · 표고 (2022.1)${_afldUnlocked ? '' : ' · <span style="color:#ffab91;">AIP 공개 공항만</span>'}</div>
              ${allBtn}
            </div>
            ${rows}</div>`;
        footer.innerHTML = cduFooter("switchMode('HOME')");
    }
    function renderAirfieldDetailScreen(container, footer, title) {
        const list = AIRFIELD_INFO;
        const a = list[_afldIdx];
        if (!a || (!_afldUnlocked && !a.pub)) { switchMode('AIRFIELD'); return; }
        title.innerText = a.name + (a.code ? ` (${_afldIcao(a)})` : '');
        const row = (lbl, val, color) => `<div style="display:grid;grid-template-columns:74px 1fr;gap:8px;padding:7px 4px;border-bottom:1px solid #1a2a38;">
            <span style="color:#7a90a4;font-size:11px;font-weight:bold;">${lbl}</span>
            <span style="color:${color || '#e6eef6'};font-size:12px;line-height:1.45;word-break:break-all;">${val || '-'}</span></div>`;
        // 주파수 필드는 탭 튜닝 링크로 변환
        const frow = (lbl, val, color) => row(lbl, _afldFreqHtml(val), color);
        // 라디오 선택 대기 배너(COM1/COM2 또는 NAV1/NAV2)
        let msg;
        if (_afldPending) {
            const f = _afldPending.freq, isCom = _afldPending.type === 'COM';
            const btn = (id, label, col) => `<span ${act('afldPutNav', f, id)} style="cursor:pointer;padding:6px 14px;border-radius:5px;font-weight:bold;font-size:12px;border:1px solid ${col};color:${col};">${label}</span>`;
            msg = `<div style="background:#0a1626;border:1px solid #2a4a7a;border-radius:6px;padding:8px;margin-bottom:8px;">
                <div style="color:#cfe0f0;font-size:11px;margin-bottom:7px;"><b style="color:${isCom ? '#8fe6c8' : '#9fd0ff'};">${f}</b> — 어느 라디오에 넣을까요?</div>
                <div style="display:flex;gap:8px;align-items:center;">
                    ${btn('nav1','NAV1','#9fd0ff') + btn('nav2','NAV2','#9fd0ff')}
                    <span data-act="afldCancelPick" style="cursor:pointer;padding:6px 12px;border-radius:5px;font-size:12px;border:1px solid #555;color:#aaa;">취소</span>
                </div></div>`;
        } else if (_afldMsg) {
            msg = `<div style="background:#062a1c;border:1px solid #0a6;border-radius:5px;color:#4ade80;font-size:11px;font-weight:bold;padding:6px 8px;margin-bottom:8px;">✓ ${_afldMsg}${/메모/.test(_afldMsg) ? '' : ' 튜닝됨'}</div>`;
        } else {
            msg = `<div style="color:#7a90a4;font-size:10px;margin-bottom:8px;">파란(NAV) 주파수를 누르면 NAV1/NAV2 로 튜닝 · 초록(COM) 주파수를 누르면 주파수 메모에 남깁니다 (UHF 제외).</div>`;
        }
        container.innerHTML = `<div style="padding:8px 8px;overflow-y:auto;height:100%;">
            ${msg}
            ${row('표고', a.elev != null ? uAlt(a.elev) : '-', '#00e5ff')}
            ${row('RWY', a.rwy)}
            ${frow('TWR', a.twr, '#8fe6c8')}
            ${frow('APP', a.app)}
            ${frow('GND', a.gnd)}
            ${frow('VOR/ATIS', a.vor, '#ffd54f')}
            ${frow('ILS(LLZ)', a.ils, '#9fd0ff')}
            ${a.note ? row('비고', a.note, '#c8b0ff') : ''}
        </div>`;
        footer.innerHTML = cduFooter("switchMode('AIRFIELD')");
    }



    







    // --- Input Handling Logic ---
    function addInput(num) {
        if (!hasStartedTyping) {
            currentInput = num;
            hasStartedTyping = true;
        } else if (currentInput.length < 7) {
            currentInput += num;
        }
        renderContent();
    }

    function backspaceInput() {
        if (!hasStartedTyping) {
            hasStartedTyping = true;
        }
        currentInput = currentInput.slice(0, -1);
        renderContent();
    }





    function saveInputAndReturn() {
        if (hasStartedTyping && currentInput.length >= 3) {
            let v = currentInput;
            if (!v.includes('.') && v.length > 3) v = v.slice(0, 3) + "." + v.slice(3);
            // 입력 주파수를 곧장 튜닝 + VOR/로컬라이저 자동 매칭 + PFD 연동. 손으로 넣었으니 자동 튜닝은 물러난다.
            const match = _resolveVor(v, null);
            try { setNavRadio(inputTarget === 'nav2' ? 'NAV2' : 'NAV1', v, match ? match.id : null); } catch(e) { _swallow(e); }
            try { if (typeof navAutoManual === 'function') navAutoManual(); } catch(e) { _swallow(e); }
        }
        switchMode('NAVRADIO');
    }


    function confirmInput() { 
        saveInputAndReturn();
    }


switchMode('HOME');

    // ── CDU 액션 등록 ───────────────────────────────────────────────
    // data-act 이름 → 실제 함수. 여기 없는 이름을 쓰면 콘솔에 경고가 찍히므로,
    // 예전처럼 버튼이 조용히 죽지 않는다. 복합 동작은 아래에서 합성 액션으로 만든다.
    cduRegister({
      _setToggle,
      setGrpToggle,
      addInput,
      afldCancelPick,
      afldPick,
      afldPutNav,
      afldToggleAll,
      backspaceInput,
      cduOpenMap,
      confirmInput,
      openAirfield,
      openFlightPlan,
      openNavSel,
      openProc: () => { setSolo('plan'); fpGo('IFR'); },
      openUbikais,
      pickNavVor,
      prefetchTiles,
      pwaInstall,
      setUnit,
      showHelpOverlay: () => { document.getElementById('help-overlay').style.display = 'flex'; },
      switchMode,
      utilFocus,
      utilFuelDensity,
      utilNumKey,
      utilOpen,
      utilTasHere,
      utilSunHere,
    });

    // ── 밖으로 공개하는 이름 ───────────────────────────────────────
    // 함수: CDU 밖 JS 또는 위임이 닿지 않는 인라인 핸들러(지도 팝업)에서 호출
    window.switchMode        = switchMode;         // 앱 각처 + cduFooter의 인라인 문자열
    window.openAirfield      = openAirfield;       // 지도 공항 팝업 → INFO 열기
    window._afldIcao         = _afldIcao;          // 지도 ↔ INFO 매칭
    // NAV1/NAV2 무선(navRadios)이 CDU 밖에서 바뀌면(자동 튜닝 · 접근 절차) 열려 있는 NAV 화면을 다시 그린다
    window.cduNavSync = () => {
        try { if (currentMode === 'NAVRADIO' || currentMode === 'NAV_SEL') renderContent(); } catch (e) { _swallow(e); }
    };
    // 상태 변수: 밖에서 '현재 값'을 읽으므로 접근자로 공개(스냅샷이면 갱신이 안 됨)
    Object.defineProperties(window, {
      currentMode:    { get: () => currentMode,    configurable: true },
      utilTab:        { get: () => utilTab,        configurable: true },
      _afldUnlocked:  { get: () => _afldUnlocked,  configurable: true },
    });
})();

// ── Startup: place aircraft at current GPS position, fallback to Songdo ──
(function _initStartPos() {
  const SONGDO = { lat: 37.3895, lon: 126.6550 };

  function _applyStartPos(lat, lon) {
    S.lat = lat; S.lon = lon;
    leafMap.setView([lat, lon], 12, { animate: false });
    updateAcOnMap();
  }

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      pos => _applyStartPos(pos.coords.latitude, pos.coords.longitude),
      ()  => _applyStartPos(SONGDO.lat, SONGDO.lon),
      { timeout: 5000, maximumAge: 30000 }
    );
  } else {
    _applyStartPos(SONGDO.lat, SONGDO.lon);
  }
})();


