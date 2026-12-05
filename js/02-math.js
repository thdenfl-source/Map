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
//  표기: decToDMS(도·분·초 37°27′47″N) · coordFmtDdm(도·분 37°27.8′N 126°26.4′E)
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
function _cpFmt(v, isLon) {
  const a = Math.abs(v); let d = Math.floor(a), m = Math.round((a - d) * 600) / 10;
  if (m >= 60) { d += 1; m = 0; }
  return `${d}°${m.toFixed(1)}′${isLon ? (v < 0 ? 'W' : 'E') : (v < 0 ? 'S' : 'N')}`;
}
function coordFmtDdm(lat, lon) { return `${_cpFmt(lat, false)} ${_cpFmt(lon, true)}`; }
function coordParse(input) {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw || !/\d/.test(raw)) return null;
  const ok = (lat, lon, extra) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
    ? Object.assign({ lat, lon, label: coordFmtDdm(lat, lon) }, extra || {}) : null;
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
