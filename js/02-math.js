// ─────────────────────────────────────────────────────────────
// 02-math.js — 수학 유틸·표시 단위
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// MATH
// ══════════════════════════════════════════════════════
const D2R = Math.PI / 180;
// 한국 자기편차 — 현행 AIP AD 2 차트 기준 9°W (MAG = TRUE − VAR).
// 울진·청주·김해 차트에 'MAG VAR 8°W → 9°W' 개정 이력이 명시되어 있다.
const RULER_VAR = -9;
// 표시는 자북(°M), 내부 계산·좌표는 진북(대권) 기준을 유지한다.
// 지도의 선·거리는 진북 기하로 그려야 정확하므로 상태값은 바꾸지 않고,
// 화면에 숫자로 보여줄 때와 사용자가 절대 방위를 입력할 때만 변환한다.
const toMag  = t => normA(t - RULER_VAR);   // 진북 → 자북
const toTrue = m => normA(m + RULER_VAR);   // 자북 → 진북
const R_NM = 3440.065;

// ══════════════════════════════════════════════════════
// 표시 단위 설정 (정보 표시용) — PFD 계기는 항공 표준대로 ft/kt/NM 고정
// ══════════════════════════════════════════════════════
let unitAlt = 'ft', unitDist = 'NM', unitSpd = 'kt', unitTemp = 'C';
try {
  unitAlt  = localStorage.getItem('unitAlt')  || 'ft';
  unitDist = localStorage.getItem('unitDist') || 'NM';
  unitSpd  = localStorage.getItem('unitSpd')  || 'kt';
  unitTemp = localStorage.getItem('unitTemp') || 'C';
} catch(e) { _swallow(e); }
// 저장된 값이 깨져 있으면(예전 설정 화면 단추가 엉뚱한 글자를 넣었다) 기본값으로
if (!['ft', 'm'].includes(unitAlt)) unitAlt = 'ft';
if (!['NM', 'km'].includes(unitDist)) unitDist = 'NM';
if (!['kt', 'kmh'].includes(unitSpd)) unitSpd = 'kt';
if (!['C', 'F'].includes(unitTemp)) unitTemp = 'C';
// ── 계기(PFD)용 원시 변환·라벨 헬퍼 (숫자만 반환) ──
const A_CV = () => unitAlt  === 'm'   ? 0.3048  : 1;        // ft → 표시
const S_CV = () => unitSpd  === 'kmh' ? 1.852   : 1;        // kt → 표시
const A_LBL = () => unitAlt  === 'm'   ? 'M'    : 'FT';
const S_LBL = () => unitSpd  === 'kmh' ? 'KM/H' : 'KT';
const T_LBL = () => unitTemp === 'F'   ? '°F'   : '°C';
const tempCv = c => unitTemp === 'F' ? c * 9/5 + 32 : c;    // °C → 표시
function uTemp(c, dec) {
  if (c === null || c === undefined || isNaN(c)) return '---';
  return tempCv(c).toFixed(dec ?? 0) + T_LBL();
}
// 고도(ft 입력) → 설정 단위 문자열
function uAlt(ft, dec) {
  if (ft === null || ft === undefined || isNaN(ft)) return '---';
  return unitAlt === 'm' ? (ft * 0.3048).toFixed(dec ?? 0) + ' m' : Math.round(ft) + ' ft';
}
// 글 사이에 끼우는 짧은 꼴 — '1,500ft' · '457m' (천 단위 쉼표, 띄어쓰기 없음). ft 일 때는 종전 글과 같다
function uAltC(ft) {
  if (ft === null || ft === undefined || isNaN(ft)) return '---';
  return unitAlt === 'm' ? Math.round(ft * 0.3048).toLocaleString() + 'm' : Math.round(ft).toLocaleString() + 'ft';
}
// '1.8NM' · '12NM'(10 이상은 정수) · km 도 같은 규칙
function uDistC(nm) {
  if (nm === null || nm === undefined || isNaN(nm)) return '---';
  const v = unitDist === 'km' ? nm * 1.852 : nm;
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + (unitDist === 'km' ? 'km' : 'NM');
}
// ft → 설정 단위 숫자
const altFromFt = ft => unitAlt === 'm' ? ft * 0.3048 : ft;
// 거리(NM 입력) → 설정 단위 문자열
function uDist(nm, dec) {
  if (nm === null || nm === undefined || isNaN(nm)) return '---';
  return unitDist === 'km' ? (nm * 1.852).toFixed(dec ?? 1) + ' km' : nm.toFixed(dec ?? 1) + ' NM';
}
// 속도(kt 입력) → 설정 단위 문자열
function uSpd(kt, dec) {
  if (kt === null || kt === undefined || isNaN(kt)) return '---';
  return unitSpd === 'kmh' ? Math.round(kt * 1.852) + ' km/h' : Math.round(kt) + ' kt';
}
function setUnit(kind, val) {
  if (kind === 'alt')  { unitAlt  = val; appStore.setStr('unitAlt', val); }
  if (kind === 'dist') { unitDist = val; appStore.setStr('unitDist', val); }
  if (kind === 'spd')  { unitSpd  = val; appStore.setStr('unitSpd', val); }
  if (kind === 'temp') { unitTemp = val; appStore.setStr('unitTemp', val); }
  if (kind === 'coord') coordSysSet(val);                    // 좌표 체계(아래 '좌표 체계')
  try { drawPFD(); } catch(e) { _swallow(e); }
  try { updateNav(); } catch(e) { _swallow(e); }
  try { updateTerrainCut(); } catch(e) { _swallow(e); }
  try { if (rangeRingsOn) _updateRangeRings(); } catch(e) { _swallow(e); }
}
function normA(a)  { return ((a % 360) + 360) % 360; }
function normAS(a) { a = normA(a); return a > 180 ? a - 360 : a; }
function fmtA(a)   { return normA(Math.round(a)).toString().padStart(3,'0'); }

function bearing(la1,lo1,la2,lo2) {
  const f1=la1*D2R, f2=la2*D2R, dl=(lo2-lo1)*D2R;
  return normA(Math.atan2(Math.sin(dl)*Math.cos(f2),
    Math.cos(f1)*Math.sin(f2)-Math.sin(f1)*Math.cos(f2)*Math.cos(dl))*(180/Math.PI));
}
function distance(la1,lo1,la2,lo2) {
  const f1=la1*D2R,f2=la2*D2R,df=(la2-la1)*D2R,dl=(lo2-lo1)*D2R;
  const a=Math.sin(df/2)**2+Math.cos(f1)*Math.cos(f2)*Math.sin(dl/2)**2;
  return R_NM*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
function destPoint(lat, lon, brg, distNM) {
  const d = distNM / R_NM;
  const b = brg * D2R;
  const φ1 = lat * D2R, λ1 = lon * D2R;
  const φ2 = Math.asin(Math.sin(φ1)*Math.cos(d) + Math.cos(φ1)*Math.sin(d)*Math.cos(b));
  const λ2 = λ1 + Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(φ1), Math.cos(d)-Math.sin(φ1)*Math.sin(φ2));
  return [φ2/D2R, λ2/D2R];
}
// ── 일출·일몰·시민박명 (NOAA sunrise equation) ──
// lat/lon(십진도), date(대상 날짜) → {rise,set,dawn,dusk} Date | null(백야·극야)
// '날짜' 는 그 자리의 태양일(지방 평균 태양시 0시~24시)이다. 종전에는 UTC 날짜를 써서
// 한국(경도 127°)에서는 0시~9시(KST)에 어제의 해돋이 · 해넘이를 돌려줬다.
function _sunTimes(lat, lon, date) {
  const dayMs = 86400000, R2D = 180 / Math.PI;
  const jdate = Math.floor((date.getTime() + lon / 360 * dayMs) / dayMs) + 2440587.5;   // 그 자리 태양일의 00:00 UTC 날짜
  const n = Math.ceil(jdate - 2451545.0 + 0.0008);
  const Jstar = n + (-lon) / 360;                                  // lw = -lon(서경 +)
  const M = (357.5291 + 0.98560028 * Jstar) % 360;
  const C = 1.9148*Math.sin(M*D2R) + 0.0200*Math.sin(2*M*D2R) + 0.0003*Math.sin(3*M*D2R);
  const lam = (M + C + 180 + 102.9372) % 360;
  const Jt = 2451545.0 + Jstar + 0.0053*Math.sin(M*D2R) - 0.0069*Math.sin(2*lam*D2R);
  const sinDec = Math.sin(lam*D2R) * Math.sin(23.44*D2R);
  const dec = Math.asin(sinDec);
  const ev = altDeg => {
    const cosW = (Math.sin(altDeg*D2R) - Math.sin(lat*D2R)*sinDec) / (Math.cos(lat*D2R)*Math.cos(dec));
    if (cosW > 1 || cosW < -1) return null;
    const w = Math.acos(cosW) * R2D;
    return { rise: Jt - w/360, set: Jt + w/360 };
  };
  const toDate = J => new Date((J - 2440587.5) * dayMs);
  const sun = ev(-0.833), civ = ev(-6);
  return {
    rise: sun ? toDate(sun.rise) : null,
    set:  sun ? toDate(sun.set)  : null,
    dawn: civ ? toDate(civ.rise) : null,
    dusk: civ ? toDate(civ.set)  : null,
  };
}
// ── 달 — 위치 · 월출 · 월몰 · 월령 · 밝기(바깥 자료 없이 셈) ──────────────────────
// 간추린 달 궤도(평균 경도 · 평균 근점이각 · 승교점 이각 + 주된 섭동 항 하나) — 위치 오차 약 0.3°,
// 월출 · 월몰 오차 몇 분. 야간 비행 · 야간투시경(NVG) 계획 참고용이다(구름 · 빛공해는 셈하지 않는다).
const _MOON_E = 23.4397 * D2R;
const _mnDays = t => t / 86400000 - 0.5 + 2440588 - 2451545;          // J2000 부터 날 수
function _mnRaDec(l, b) {
  return { ra: Math.atan2(Math.sin(l) * Math.cos(_MOON_E) - Math.tan(b) * Math.sin(_MOON_E), Math.cos(l)),
           dec: Math.asin(Math.sin(b) * Math.cos(_MOON_E) + Math.cos(b) * Math.sin(_MOON_E) * Math.sin(l)) };
}
function _mnSun(d) {
  const M = D2R * (357.5291 + 0.98560028 * d);
  const L = M + D2R * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + D2R * 102.9372 + Math.PI;
  return _mnRaDec(L, 0);
}
function _mnCoords(d) {
  const L = D2R * (218.316 + 13.176396 * d), M = D2R * (134.963 + 13.064993 * d), F = D2R * (93.272 + 13.22935 * d);
  const c = _mnRaDec(L + D2R * 6.289 * Math.sin(M), D2R * 5.128 * Math.sin(F));
  c.dist = 385001 - 20905 * Math.cos(M);                                // km
  return c;
}
// 달 높이 · 방위(진북, 도) — 대기 굴절 더함
function moonPos(t, lat, lon) {
  const d = _mnDays(+t), c = _mnCoords(d), phi = lat * D2R;
  const H = D2R * (280.16 + 360.9856235 * d) + lon * D2R - c.ra;
  let h = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  if (h > 0) h += 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(c.dec) * Math.cos(phi));
  return { alt: h / D2R, az: ((az / D2R) + 180 + 360) % 360, dist: c.dist };
}
// 밝은 쪽 비율(0~1) · 위상(0 삭 · 0.25 상현 · 0.5 망 · 0.75 하현) · 월령(일) · 차는 중인지 · 위상각(도)
function moonIllum(t) {
  const d = _mnDays(+t), s = _mnSun(d), m = _mnCoords(d), sd = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sd * Math.sin(phi), m.dist - sd * Math.cos(phi));
  const ang = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  const phase = 0.5 + 0.5 * inc * (ang < 0 ? -1 : 1) / Math.PI;
  return { frac: (1 + Math.cos(inc)) / 2, phase, age: phase * 29.530589, waxing: phase < 0.5, psi: inc / D2R };
}
// 그날(기기 현지 0시부터 24시간)의 월출 · 월몰 — { rise, set: Date|null, up: 종일 떠 있음, down: 종일 짐 }
function moonTimes(lat, lon, date) {
  const t0 = new Date(date); t0.setHours(0, 0, 0, 0);
  const hc = 0.133, alt = hr => moonPos(t0.getTime() + hr * 3600000, lat, lon).alt - hc;
  let h0 = alt(0), rise = null, set = null, ye = 0;
  for (let i = 1; i <= 24; i += 2) {
    const h1 = alt(i), h2 = alt(i + 1);
    const a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2, xe = -b / (2 * a);
    ye = (a * xe + b) * xe + h1;
    const dd = b * b - 4 * a * h1;
    let roots = 0, x1 = 0, x2 = 0;
    if (dd >= 0) {
      const dx = Math.sqrt(dd) / (Math.abs(a) * 2);
      x1 = xe - dx; x2 = xe + dx;
      if (Math.abs(x1) <= 1) roots++;
      if (Math.abs(x2) <= 1) roots++;
      if (x1 < -1) x1 = x2;
    }
    if (roots === 1) { if (h0 < 0) rise = i + x1; else set = i + x1; }
    else if (roots === 2) { rise = i + (ye < 0 ? x2 : x1); set = i + (ye < 0 ? x1 : x2); }
    if (rise != null && set != null) break;
    h0 = h2;
  }
  const at = hr => hr == null ? null : new Date(t0.getTime() + hr * 3600000);
  return { rise: at(rise), set: at(set), up: rise == null && set == null && ye > 0, down: rise == null && set == null && ye <= 0 };
}
// 야간 조도 어림(lux) — 달빛(위상각에 따른 밝기 × 높이) + 별빛 · 대기광 약 0.002 lux.
//   보름달이 천정에 있으면 약 0.27 lux. 해가 −12° 위면(박명) null — 달빛보다 하늘이 밝다.
//   lv: 'bright'(0.05 lux 이상 — 지형 · 수평선이 맨눈에 보이는 정도) · 'mid' · 'dark'(0.005 아래 — 달 없음에 가까움)
function nightLight(t, lat, lon) {
  const d = _mnDays(+t), s = _mnSun(d), phi = lat * D2R;
  const Hs = D2R * (280.16 + 360.9856235 * d) + lon * D2R - s.ra;
  const sunAlt = Math.asin(Math.sin(phi) * Math.sin(s.dec) + Math.cos(phi) * Math.cos(s.dec) * Math.cos(Hs)) / D2R;
  const p = moonPos(t, lat, lon), I = moonIllum(t);
  const rel = Math.pow(10, -0.4 * (0.026 * I.psi + 4e-9 * Math.pow(I.psi, 4)));   // 보름달 대비 밝기(위상각)
  const moonLux = p.alt > 0 ? 0.27 * rel * Math.sin(p.alt * D2R) * Math.pow(0.8, 1 / Math.max(0.08, Math.sin(p.alt * D2R)) - 1) : 0;
  const lux = moonLux + 0.002;
  return { sunAlt, moonAlt: p.alt, moonAz: p.az, frac: I.frac, age: I.age, waxing: I.waxing, lux: sunAlt > -12 ? null : lux,
           lv: sunAlt > -12 ? 'twilight' : lux >= 0.05 ? 'bright' : lux >= 0.005 ? 'mid' : 'dark' };
}
// 오늘 밤(이날 시민박명 끝 ~ 다음 날 시민박명 시작) 달빛이 가장 밝은 때 — { t: Date, lux } | null(백야 · 극야)
function moonNightPeak(lat, lon, date) {
  const st = _sunTimes(lat, lon, date);
  if (!st || !st.dusk) return null;
  const nx = _sunTimes(lat, lon, new Date(date.getTime() + 86400000));
  const a = st.dusk.getTime(), b = nx && nx.dawn ? nx.dawn.getTime() : a + 10 * 3600000;
  let best = null;
  for (let t = a; t <= b; t += 15 * 60000) {
    const n = nightLight(t, lat, lon), lux = n.lux == null ? 0 : n.lux;
    if (!best || lux > best.lux) best = { t: new Date(t), lux };
  }
  return best;
}
const MOON_LV = { bright: '밝음', mid: '보통', dark: '어두움', twilight: '박명' };
function moonPhaseName(I) {
  const a = I.age;
  return a < 1.5 || a > 28 ? '삭(그믐 · 초승 사이)' : a < 6.4 ? '초승달' : a < 8.9 ? '상현' : a < 13.8 ? '차는 달' : a < 15.8 ? '보름' : a < 20.8 ? '기우는 달' : a < 23.3 ? '하현' : '그믐달';
}
function arcPoints(fromLat, fromLon, toLat, toLon, clat, clon, dir, n) {
  n = n || 32;
  const bFrom = bearing(clat, clon, fromLat, fromLon);
  const bTo   = bearing(clat, clon, toLat,   toLon);
  const r     = (distance(clat, clon, fromLat, fromLon) + distance(clat, clon, toLat, toLon)) / 2;
  if (r < 0.1) return [[toLat, toLon]];
  let sweep = bTo - bFrom;
  if (dir === 'R') { if (sweep <= 0) sweep += 360; }
  else             { if (sweep >= 0) sweep -= 360; }
  const pts = [];
  for (let i = 0; i <= n; i++) {
    pts.push(destPoint(clat, clon, normA(bFrom + sweep * (i / n)), r));
  }
  return pts;
}
function crossTrack(la1,lo1,la2,lo2,laA,loA) {
  const d13=distance(la1,lo1,laA,loA);
  const t12=bearing(la1,lo1,la2,lo2)*D2R;
  const t13=bearing(la1,lo1,laA,loA)*D2R;
  return Math.asin(Math.sin(d13/R_NM)*Math.sin(t13-t12))*R_NM;
}

// ══════════════════════════════════════════════════════════════════
//  좌표 — 해석 · 표기 한 곳(주소 검색 · D→ · 차트 보정 · NOTAM · 포인트 · 비상 화면이 함께 쓴다)
// ══════════════════════════════════════════════════════════════════
//  표기: coordFmt(설정한 좌표 체계 — 도 · 도분 · 도분초 · MGRS, 아래 '좌표 체계') ·
//        decToDMS(도·분·초 37°27′47″N) · coordFmtMgrs · coordFmtUtm
//  해석: coordParse(한 쌍 · VOR 래디얼) · coordAxis(한 축)
function decToDMS(deg, isLat) {
  const abs = Math.abs(deg);
  let d = Math.floor(abs);
  const mTotal = (abs - d) * 60;
  let m = Math.floor(mTotal);
  let s = Math.round((mTotal - m) * 60);
  // 초를 반올림하면 60 이 될 수 있다. 올려 주지 않으면 126.8 이 126°47′60″ 로 나온다.
  if (s === 60) { s = 0; m++; }
  if (m === 60) { m = 0; d++; }
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  return `${d}°${String(m).padStart(2,'0')}′${String(s).padStart(2,'0')}″${dir}`;
}
// ── 좌표로 곧장 — 수색·구조(SAR)에서 받은 좌표나 'VOR 래디얼 거리' 로 ────────────
// 받는 꼴:
//   십진 도   37.2, 125.8 · 37.2 125.8 · N37.2 E125.8 · 37.2N 125.8E · -33.9 151.2
//   도·분     3712.5N 12548.3E · 37 12.5N 125 48.3E · 37°12.5'N 125°48.3'E
//   도·분·초  37°12'30"N 125°48'18"E · 371230N 1254818E
//   VOR 래디얼·거리  SEL 270 20 · SEL270020 · SEL270/20 (래디얼은 자북 — toTrue 로 진북으로 바꿔 잰다)
// 돌려줌: { lat, lon, ident, label } 또는 null
function _cpAxis(txt, isLon) {
  const t = String(txt || '').trim();
  const nums = t.match(/\d+(?:\.\d+)?/g);
  if (!nums || !nums.length || nums.length > 3) return NaN;
  if (t.replace(/[\d.\s-]/g, '')) return NaN;
  let d, mi = 0, se = 0;
  if (nums.length === 1) {
    const [ip, fp] = nums[0].split('.');
    const n = ip.length, fr = fp ? '.' + fp : '';
    const dd = isLon ? (n === 4 || n === 6 ? 2 : 3) : 2;   // 경도 넉·여섯 자리는 두 자리 도(예: 9530.0W)
    if (n <= (isLon ? 3 : 2)) d = parseFloat(nums[0]);
    else if (n === dd + 2) { d = +ip.slice(0, dd); mi = parseFloat(ip.slice(dd) + fr); }
    else if (n === dd + 4) { d = +ip.slice(0, dd); mi = +ip.slice(dd, dd + 2); se = parseFloat(ip.slice(dd + 2) + fr); }
    else return NaN;
  } else {
    d = parseFloat(nums[0]); mi = parseFloat(nums[1]); se = nums[2] ? parseFloat(nums[2]) : 0;
    if (/\./.test(nums[0]) || (nums[2] && /\./.test(nums[1]))) return NaN;   // 소수는 맨 끝 자리에만
  }
  if (!(mi < 60) || !(se < 60)) return NaN;
  const v = d + mi / 60 + se / 3600;
  return v <= (isLon ? 180 : 90) ? v : NaN;
}
// 한 축(위도 또는 경도) — 반구 글자(앞 · 뒤) · 부호 · 십진 · 도분(초)(붙여 쓰기 · 띄어 쓰기 · ° ′ ″ 표시).
// '37.4631' · '-33.9' · '37 27 47 N' · 'N37°27′' · '3700N' · '370000N' · 'E12700' · '1270000E'
// 반구 글자가 축과 맞지 않으면(위도에 E 등) 또는 범위 밖이면 NaN.
function coordAxis(txt, isLon) {
  const t = String(txt == null ? '' : txt).toUpperCase().replace(/[°º˚]/g, ' ').replace(/[′'’`´]/g, ' ').replace(/[″"”]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^([NSEW])?\s*([+-]?)\s*([\d.\s]+?)\s*([NSEW])?$/.exec(t);
  if (!m || (m[1] && m[4])) return NaN;
  const h = m[1] || m[4];
  if (h && /[NS]/.test(h) === !!isLon) return NaN;
  if (h && m[2]) return NaN;
  const v = _cpAxis(m[3], !!isLon);
  if (!Number.isFinite(v)) return NaN;
  return (h === 'S' || h === 'W' || m[2] === '-' ? -1 : 1) * v;
}

// ── UTM · MGRS(군 격자) — WGS84 횡축 메르카토르(크뤼거 급수 n³, 존 안에서 mm 수준) ──────
//   utmFromLL → { zone, band, hemi, e, n } · llFromUtm(zone, hemi, e, n) → [lat, lon]
//   coordFmtUtm  52S 312345E 4123456N(글자는 위도 띠 — S 띠 = 북위 32~40°)
//   coordFmtMgrs 52S CG 12345 67890(1 m) · 자릿수를 줄이면 그 칸의 남서 모서리(군 관례대로 버림)
//   남 · 북극 둘레(북위 84° 위 · 남위 80° 아래, UPS)는 다루지 않는다 → null
const _UTM = (() => {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const n = f / (2 - f), n2 = n * n, n3 = n2 * n, e = Math.sqrt(f * (2 - f));
  const A = a / (1 + n) * (1 + n2 / 4 + n2 * n2 / 64);
  return { k0, e, A,
    al: [n / 2 - 2 * n2 / 3 + 5 * n3 / 16, 13 * n2 / 48 - 3 * n3 / 5, 61 * n3 / 240],
    be: [n / 2 - 2 * n2 / 3 + 37 * n3 / 96, n2 / 48 + n3 / 15, 17 * n3 / 480],
    de: [2 * n - 2 * n2 / 3 - 2 * n3, 7 * n2 / 3 - 8 * n3 / 5, 56 * n3 / 15] };
})();
const UTM_BANDS = 'CDEFGHJKLMNPQRSTUVWXX';
const _MGRS_COL = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], _MGRS_ROW = 'ABCDEFGHJKLMNPQRSTUV';
function utmZoneOf(lat, lon) {
  let z = Math.floor((((lon + 180) % 360 + 360) % 360) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;                   // 노르웨이
  if (lat >= 72 && lat < 84 && lon >= 0 && lon < 42) z = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;   // 스발바르
  return Math.min(60, z);
}
function utmFromLL(lat, lon, zone) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -80 || lat > 84) return null;
  const U = _UTM, z = zone || utmZoneOf(lat, lon);
  const phi = lat * D2R, lam = (((lon - (z * 6 - 183)) + 540) % 360 - 180) * D2R;
  const sp = Math.sin(phi), t = Math.sinh(Math.atanh(sp) - U.e * Math.atanh(U.e * sp));
  const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 3; j++) {
    xi += U.al[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += U.al[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  }
  const E = 500000 + U.k0 * U.A * eta;
  let N = U.k0 * U.A * xi;
  if (lat < 0) N += 10000000;
  return { zone: z, band: UTM_BANDS[Math.min(20, Math.floor(lat / 8 + 10))], hemi: lat < 0 ? 'S' : 'N', e: E, n: N };
}
function llFromUtm(zone, hemi, E, N) {
  if (!(zone >= 1 && zone <= 60) || !Number.isFinite(E) || !Number.isFinite(N)) return null;
  const U = _UTM;
  const xi = (N - (hemi === 'S' ? 10000000 : 0)) / (U.k0 * U.A), eta = (E - 500000) / (U.k0 * U.A);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 3; j++) {
    xi1 -= U.be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= U.be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let phi = chi;
  for (let j = 1; j <= 3; j++) phi += U.de[j - 1] * Math.sin(2 * j * chi);
  const lam = Math.atan2(Math.sinh(eta1), Math.cos(xi1));
  const lat = phi / D2R, lon = ((zone * 6 - 183) + lam / D2R + 540) % 360 - 180;
  return Number.isFinite(lat) && Math.abs(lat) <= 90 ? [lat, lon] : null;
}
function coordFmtUtm(lat, lon) {
  const u = utmFromLL(lat, lon);
  return u ? `${u.zone}${u.band} ${Math.floor(u.e)}E ${Math.floor(u.n)}N` : '';
}
function coordFmtMgrs(lat, lon, digits) {
  const u = utmFromLL(lat, lon);
  if (!u) return '';
  const k = Math.max(1, Math.min(5, digits || 5));
  const col = Math.floor(u.e / 100000), row = Math.floor(u.n / 100000) % 20;
  const sq = _MGRS_COL[(u.zone - 1) % 3][col - 1] + _MGRS_ROW[(row + (u.zone % 2 ? 0 : 5)) % 20];
  const cut = v => String(Math.floor((v % 100000) / Math.pow(10, 5 - k))).padStart(k, '0');
  return `${u.zone}${u.band} ${sq} ${cut(u.e)} ${cut(u.n)}`;
}
// 'MGRS 52SCG1234567890' · '52S CG 123 678' · '52S 312345E 4123456N' · '52 312345 4123456'
// 자릿수를 줄인 MGRS 는 그 칸의 가운데로(구조 현장 '여섯 자리 격자' 가 가리키는 100 m 칸)
function coordParseGrid(input) {
  const s = String(input || '').toUpperCase().replace(/^(MGRS|UTM)\s*/, '').replace(/\s+/g, ' ').trim();
  let m = s.match(/^(\d{1,2}) ?([C-HJ-NP-X]) ?([A-HJ-NP-Z])([A-HJ-NP-V]) ?(\d{1,5}) ?(\d{1,5})?$/);
  if (m) {
    const zone = +m[1], band = m[2];
    let de = m[5], dn = m[6];
    if (dn == null) { if (de.length % 2) return null; dn = de.slice(de.length / 2); de = de.slice(0, de.length / 2); }
    if (de.length !== dn.length || zone < 1 || zone > 60) return null;
    const col = _MGRS_COL[(zone - 1) % 3].indexOf(m[3]);
    const row = (_MGRS_ROW.indexOf(m[4]) - (zone % 2 ? 0 : 5) + 20) % 20;
    if (col < 0 || row < 0) return null;
    const unit = Math.pow(10, 5 - de.length);
    const E = (col + 1) * 100000 + (+de) * unit + unit / 2;
    let N = row * 100000 + (+dn) * unit + unit / 2;
    const bi = UTM_BANDS.indexOf(band), latS = (bi - 10) * 8, south = latS < 0;
    const b0 = utmFromLL(latS, zone * 6 - 183, zone);                    // 띠 남쪽 끝의 북향 거리(가운데 자오선)
    const floorN = Math.floor(b0.n / 100000) * 100000;
    while (N < floorN) N += 2000000;
    const ll = llFromUtm(zone, south ? 'S' : 'N', E, N);
    if (!ll || ll[0] < latS - 0.6 || ll[0] > latS + (band === 'X' ? 12 : 8) + 0.6) return null;   // 띠와 맞지 않음
    return { lat: ll[0], lon: ll[1], grid: `${zone}${band} ${m[3]}${m[4]} ${de} ${dn}` };
  }
  m = s.match(/^(\d{1,2}) ?([C-HJ-NP-X])? (\d{6}(?:\.\d+)?) ?M?E?[ ,]+(\d{1,7}(?:\.\d+)?) ?M?N?$/);
  if (m) {
    const zone = +m[1], band = m[2] || '', E = +m[3], N = +m[4];
    if (zone < 1 || zone > 60 || E < 100000 || E > 900000) return null;
    const south = band ? UTM_BANDS.indexOf(band) < 10 : false;
    const ll = llFromUtm(zone, south ? 'S' : 'N', E, N);
    if (!ll) return null;
    if (band) { const latS = (UTM_BANDS.indexOf(band) - 10) * 8; if (ll[0] < latS - 0.6 || ll[0] > latS + (band === 'X' ? 12 : 8) + 0.6) return null; }
    return { lat: ll[0], lon: ll[1], grid: `${zone}${band} ${m[3]}E ${m[4]}N` };
  }
  return null;
}

// ── 좌표 체계(설정) — 앱 곳곳의 좌표 표시 · 좌표 넣기가 이 하나를 따른다 ───────────
//   dd   도      37.46312°N 126.44123°E   (소수 5자리 ≈ 1 m)
//   ddm  도분    37°27.79′N 126°26.47′E   (분 소수 2자리 ≈ 18 m)
//   dms  도분초  37°27′47″N 126°26′28″E   (초 ≈ 30 m) — 처음 값(예전 표시 그대로)
//   mgrs MGRS   52S CG 21424 59640       (1 m) — 남 · 북극 둘레(UPS)는 도분으로
// 좌표를 받는 칸(D→ · 주소 찾기 · 수색 데이텀 · 표류 LKP)은 어느 꼴이든 읽는다(coordParse).
// 경로점 좌표 넣기(06-nav-wpt)는 고른 꼴에 맞춰 위도 · 경도 칸 또는 MGRS 한 칸을 띄운다.
const COORD_SYS = { dd: '도', ddm: '도분', dms: '도분초', mgrs: 'MGRS' };
let coordSys = 'dms';
try { const v = localStorage.getItem('coordSys'); if (COORD_SYS[v]) coordSys = v; } catch (e) { _swallow(e); }
function _cpDd(v, isLon) { return `${Math.abs(v).toFixed(5)}°${isLon ? (v < 0 ? 'W' : 'E') : (v < 0 ? 'S' : 'N')}`; }
function _cpDdm2(v, isLon) {
  const a = Math.abs(v); let d = Math.floor(a), m = Math.round((a - d) * 6000) / 100;
  if (m >= 60) { d += 1; m = 0; }
  return `${d}°${m.toFixed(2).padStart(5, '0')}′${isLon ? (v < 0 ? 'W' : 'E') : (v < 0 ? 'S' : 'N')}`;
}
// 고른 체계로 한 쌍 — sys 를 주면 그 꼴로(설정과 상관없이)
function coordFmt(lat, lon, sys) {
  lat = +lat; lon = +lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
  const k = COORD_SYS[sys] ? sys : coordSys;
  if (k === 'dd') return `${_cpDd(lat, false)} ${_cpDd(lon, true)}`;
  if (k === 'ddm') return `${_cpDdm2(lat, false)} ${_cpDdm2(lon, true)}`;
  if (k === 'mgrs') return coordFmtMgrs(lat, lon) || `${_cpDdm2(lat, false)} ${_cpDdm2(lon, true)}`;
  return `${decToDMS(lat, true)} ${decToDMS(lon, false)}`;
}
// 곁들이는 다른 꼴 한 줄 — MGRS 를 고르면 위경도(도분), 위경도를 고르면 MGRS
function coordFmtOther(lat, lon) {
  if (coordSys === 'mgrs') return coordFmt(lat, lon, 'ddm');
  const g = coordFmtMgrs(+lat, +lon);
  return g ? 'MGRS ' + g : '';
}
// 큰 좌표 밑의 작은 줄 — 다른 꼴 · 십진(도를 고르지 않았을 때)
function coordFmtSub(lat, lon) {
  const p = [coordFmtOther(lat, lon)];
  if (coordSys !== 'dd') p.push(`${(+lat).toFixed(5)}, ${(+lon).toFixed(5)}`);
  return p.filter(Boolean).join(' · ');
}
// 복사 · 보내기 글 — 고른 꼴 · 다른 꼴 · 십진(다른 앱에 붙여 넣기)
function coordFmtCopy(lat, lon) { return [coordFmt(lat, lon), coordFmtSub(lat, lon)].filter(Boolean).join(' · '); }
// 고르기 — 설정 화면 · 처음 설정 · CDU 좌표 화면이 부른다. 지금 떠 있는 좌표 글을 다시 그린다.
function coordSysSet(v) {
  if (!COORD_SYS[v]) return false;
  coordSys = v;
  appStore.setStr('coordSys', v);
  appEmit('coord:changed', v);
  return true;
}
// 좌표 넣기 안내 — axis 'lat' · 'lon' · 'grid'
function coordSysHint(axis) {
  if (coordSys === 'mgrs' || axis === 'grid') return '예: 52S CG 21424 59640 — 칸(52S CG)은 지금 자리로 채워 두었습니다 · 숫자만 고치세요';
  const H = {
    dd:  { lat: '예: 37.46312 (남위는 −)', lon: '예: 126.44123 (서경은 −)' },
    ddm: { lat: '예: 37 27.79 또는 3727.79', lon: '예: 126 26.47 또는 12626.47' },
    dms: { lat: '예: 37 27 47 또는 372747', lon: '예: 126 26 28 또는 1262628' },
  };
  return (H[coordSys] || H.dms)[axis === 'lon' ? 'lon' : 'lat'];
}
// 좌표를 받는 칸의 보기 글 — 고른 꼴을 앞에(칸은 어느 꼴이든 읽는다)
function coordSysEg() {
  const E = { dd: '37.208N 125.805E', ddm: '37 12.50N 125 48.30E', dms: '37 12 30N 125 48 18E', mgrs: 'MGRS 52S CG 123 456' };
  return `${E[coordSys] || E.dms} · ${coordSys === 'mgrs' ? E.ddm : E.mgrs}`;
}
// 위도 · 경도 한 축 넣기 — 고른 꼴과 상관없이 십진 · 도분 · 도분초(붙여 쓰기 · 띄어 쓰기)를 읽는다
function coordParseAxis(txt, isLon) {
  const v = coordAxis(txt, isLon);
  return Number.isFinite(v) ? v : NaN;
}
// MGRS 넣기 칸에 미리 채울 머리(지역 · 100 km 칸) — '52S CG '
function coordGridHead(lat, lon) {
  const g = coordFmtMgrs(+lat, +lon);
  return g ? g.split(' ').slice(0, 2).join(' ') + ' ' : '';
}
function coordParse(input) {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw || !/\d/.test(raw)) return null;
  const ok = (lat, lon, extra) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
    ? Object.assign({ lat, lon, label: coordFmt(lat, lon) }, extra || {}) : null;
  // ① VOR(또는 공항·픽스) 래디얼 · 거리
  let m = raw.match(/^([A-Z][A-Z0-9]{1,4})[\s\/]*(\d{3})[\s\/]+(\d{1,3}(?:\.\d)?)$/) || raw.match(/^([A-Z][A-Z0-9]{1,4}?)(\d{3})(\d{3})$/);
  if (m) {
    const id = m[1], rad = +m[2], dist = +m[3];
    if (rad > 360 || !(dist > 0) || dist > 250) return null;
    let b = null;
    if (typeof ENR_VORS !== 'undefined') { const v = ENR_VORS.find(x => x.id === id); if (v) b = { lat: v.lat, lon: v.lon }; }
    if (!b && typeof pbdBase === 'function') b = pbdBase(id);
    if (!b) return null;
    const q = destPoint(b.lat, b.lon, toTrue(rad % 360), dist);
    const r3 = String(rad % 360).padStart(3, '0');
    return ok(q[0], q[1], { ident: `${id}${r3}/${dist}`, via: `${id} R${r3} ${dist}NM` });
  }
  // ② MGRS · UTM(숫자로 시작하는 존 번호)
  if (/^(MGRS|UTM)?\s*\d{1,2}\s*[A-Z]?\s/.test(raw) || /^\d{1,2}[C-HJ-NP-X][A-Z]{2}\d/.test(raw)) {
    const g = coordParseGrid(raw);
    if (g) return ok(g.lat, g.lon, { grid: g.grid, via: g.grid });
  }
  if (/[A-DF-MO-RT-VX-Z]/.test(raw)) return null;   // N·S·E·W 말고 다른 글자가 있으면 좌표가 아니다
  const s = raw.replace(/[°º˚]/g, ' ').replace(/[′'’`´]/g, ' ').replace(/[″"”]/g, ' ').replace(/\s+/g, ' ').trim();
  // ② 반구 글자가 있는 꼴 — 위도 쪽 N/S 하나, 경도 쪽 E/W 하나
  m = s.match(/^([NS])?\s*([\d.\s]+?)\s*([NS])?\s*[,/]?\s*([EW])?\s*([\d.\s]+?)\s*([EW])?$/);
  if (m && (!!m[1] + !!m[3]) === 1 && (!!m[4] + !!m[6]) === 1) {
    const la = _cpAxis(m[2], false), lo = _cpAxis(m[5], true);
    return ok((m[1] || m[3]) === 'S' ? -la : la, (m[4] || m[6]) === 'W' ? -lo : lo);
  }
  if (/[NSEW]/.test(s)) return null;
  // ③ 글자 없이 숫자만 — 쉼표로 나눴으면 그대로, 아니면 둘 · 넷 · 여섯 개를 반으로
  const sg = x => /^\s*-/.test(x) ? -1 : 1;
  let parts = s.split(',');
  if (parts.length === 1) {
    const toks = s.split(' ');
    if (![2, 4, 6].includes(toks.length)) return null;
    parts = [toks.slice(0, toks.length / 2).join(' '), toks.slice(toks.length / 2).join(' ')];
  }
  if (parts.length !== 2) return null;
  const la = _cpAxis(parts[0].replace('-', ''), false), lo = _cpAxis(parts[1].replace('-', ''), true);
  return ok(sg(parts[0]) * la, sg(parts[1]) * lo);
}
