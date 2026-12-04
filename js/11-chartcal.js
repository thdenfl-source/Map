// ─────────────────────────────────────────────────────────────
//  11-chartcal — 차트 위치 보정(아핀) · 항공기 위치 겹치기 · 좌표 읽기 · 픽스 뽑기
//  (11-charts.js 에서 나눴다 — 차트 목록 · ZIP 읽기 다음에 읽힌다)
// ─────────────────────────────────────────────────────────────

// ── 차트 위치 보정(다점 최소자승 아핀) + 항공기 위치 오버레이 ──
let _pdfChartKey = null;      // 현재 차트 키 (icao|chartNum)
let _pdfCalibration = null;   // { pts:[{fx,fy,lat,lon,name}], fit:{...} } — fx/fy는 페이지 비율(0~1)
let _pdfCalActive = false;    // 보정 수집 중 여부
let _pdfCalPts = [];          // 보정 수집 중 임시 점 목록
let _pdfAcTimer = null;       // 항공기 위치 갱신 타이머
let _pdfFixList = [];         // 현재 PDF에서 추출한 픽스 목록 [{name,lat,lon}]

// 직접 맞춘 위치는 쪽마다 따로 둔다('ICAO|번호#쪽'). 한 PDF 에 접근 절차 20여 장이 들어 있어
// 쪽마다 그림이 다르다 — 예전처럼 PDF 하나에 하나만 두면 3쪽에서 맞춘 것이 다른 쪽에도 덮여
// 엉뚱한 자리에 항공기가 그려졌다. 쪽 표시가 없는 예전 기록('ICAO|번호')은 쪽을 모르는 것으로 둔다.
function _loadChartCalib(key, page) {
    try {
        const m = JSON.parse(localStorage.getItem('chartCalib') || '{}');
        let cal = page != null ? m[`${key}#${page}`] : null;
        if (cal) cal.page = page;
        else { cal = m[key] || null; if (cal) cal.page = null; }
        if (!cal) return null;
        // 구버전({p1,p2}) 호환 → pts 배열로 변환
        if (!cal.pts && cal.p1 && cal.p2) cal.pts = [cal.p1, cal.p2];
        if (!cal.pts || cal.pts.length < 2) return null;
        cal.fit = _pdfFit(cal.pts);
        return cal;
    } catch(e) { return null; }
}
function _saveChartCalib(key, cal) {
    try {
        const m = JSON.parse(localStorage.getItem('chartCalib') || '{}');
        m[cal.page != null ? `${key}#${cal.page}` : key] = { pts: cal.pts };   // 원자료(점들)만 저장 — fit은 로드 시 재계산
        localStorage.setItem('chartCalib', JSON.stringify(m));
    } catch(e) { _swallow(e); }
}
function _pdfClearCalib() {
    try {
        const m = JSON.parse(localStorage.getItem('chartCalib') || '{}');
        const cal = _pdfCalibration;
        delete m[cal && cal.page != null ? `${_pdfChartKey}#${cal.page}` : _pdfChartKey];
        localStorage.setItem('chartCalib', JSON.stringify(m));
    } catch(e) { _swallow(e); }
    _pdfCalibration = _loadChartCalib(_pdfChartKey, _pdfCurPage); _pdfUpdateAcMarker();
}

// 위/경도 입력 파서 — 십진수(37.46) 또는 DMS(37 27 47 N / N37°27′) 허용
function _parseLatLonInput(s) {
    if (s == null) return null;
    s = ('' + s).trim(); if (!s) return null;
    if (/^[+-]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    const m = s.toUpperCase().match(/([NSEW])?\s*(\d+(?:\.\d+)?)[°\s]*(?:(\d+(?:\.\d+)?)['′\s]*)?(?:(\d+(?:\.\d+)?)["″\s]*)?([NSEW])?/);
    if (!m) return null;
    const hemi = m[1] || m[5];
    let v = parseFloat(m[2]) + (m[3] ? parseFloat(m[3]) / 60 : 0) + (m[4] ? parseFloat(m[4]) / 3600 : 0);
    if (isNaN(v)) return null;
    if (hemi === 'S' || hemi === 'W') v = -v;
    return v;
}

// 3×3 선형계 풀이(가우스 소거)
function _solve3(M, b) {
    const a = [[M[0][0], M[0][1], M[0][2], b[0]],
               [M[1][0], M[1][1], M[1][2], b[1]],
               [M[2][0], M[2][1], M[2][2], b[2]]];
    for (let i = 0; i < 3; i++) {
        let p = i;
        for (let r = i + 1; r < 3; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
        if (Math.abs(a[p][i]) < 1e-12) return null;
        [a[i], a[p]] = [a[p], a[i]];
        for (let r = 0; r < 3; r++) {
            if (r === i) continue;
            const f = a[r][i] / a[i][i];
            for (let c = i; c < 4; c++) a[r][c] -= f * a[i][c];
        }
    }
    return [a[0][3] / a[0][0], a[1][3] / a[1][1], a[2][3] / a[2][2]];
}

// 차트 보정용 작업 좌표 — 메르카토르(등각 투영).
// 종전에는 x = lon·cos(lat0), y = lat 의 정거원통(equirectangular)을 썼는데,
// 이 좌표계는 위도에 따라 동서 축척이 달라진다(cos(lat) 변화). 차트 범위가
// 위도로 0.5°만 되어도 동서 축척이 약 0.6% 어긋나, 40NM 차트에서 400m대의
// 계통 오차가 생긴다. 그 왜곡을 아핀의 비대칭 축척·전단이 억지로 흡수하면서
// 점이 적을 때 오차가 크게 튀었다.
// 메르카토르는 등각이라 국소적으로 축척이 등방(等方)이므로, 항공차트(LCC·
// 메르카토르 계열)를 회전+균일축척+평행이동(닮음변환)으로 정확히 모델링할 수 있다.
function _pdfGeoXY(lat, lon, lat0) {
    const φ = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
    return { x: lon, y: Math.log(Math.tan(Math.PI / 4 + φ / 2)) * 180 / Math.PI };
}

// 닮음변환(회전·균일축척·평행이동, 4파라미터) 최소자승 — Helmert 변환.
// 점 3개면 방정식 6개 / 미지수 4개라 여유도가 2 → 클릭 오차가 평균되어 걸러진다.
//
// ★ 반전(mirror)을 반드시 함께 본다.
//   PDF 페이지 좌표는 fy 가 아래로 증가하는데 위도는 위로 증가하므로,
//   지리→페이지 변환에는 사실상 항상 거울반전이 들어간다(행렬식 < 0).
//   회전만 모델링하면 보정점 자체는 맞아도 그 밖의 영역이 좌우로 뒤집혀
//   차트 반대편에서 수십 km씩 어긋난다.
//   그래서 정회전/반전 두 가지를 모두 맞춰 보고 잔차가 작은 쪽을 쓴다.
function _pdfFitSimilarity(points, lat0) {
    const n = points.length;
    const toXY = p => _pdfGeoXY(p.lat, p.lon, lat0);
    let mx = 0, my = 0, mfx = 0, mfy = 0;
    points.forEach(p => { const q = toXY(p); mx += q.x; my += q.y; mfx += p.fx; mfy += p.fy; });
    mx /= n; my /= n; mfx /= n; mfy /= n;
    let sxx = 0, n1 = 0, n2 = 0, m1 = 0, m2 = 0;
    points.forEach(p => {
        const q = toXY(p);
        const dx = q.x - mx, dy = q.y - my, dfx = p.fx - mfx, dfy = p.fy - mfy;
        sxx += dx * dx + dy * dy;
        n1 += dx * dfx + dy * dfy;      // 정회전 ra
        n2 += dx * dfy - dy * dfx;      // 정회전 rb
        m1 += dx * dfx - dy * dfy;      // 반전 ra
        m2 += dy * dfx + dx * dfy;      // 반전 rb
    });
    if (sxx < 1e-18) return null;
    const base = { lat0, kind: 'similarity', P1: { x: mx, y: my, fx: mfx, fy: mfy }, n };
    const cand = [
        Object.assign({}, base, { mir: 0, ra: n1 / sxx, rb: n2 / sxx }),
        Object.assign({}, base, { mir: 1, ra: m1 / sxx, rb: m2 / sxx }),
    ];
    cand.forEach(f => { f.rms = _pdfResidRms(f, points); });
    // 보정점이 일직선에 가깝거나 2점뿐이면 두 해의 잔차가 사실상 같아져
    // 반전 판정이 부동소수점 잡음으로 갈린다(2점은 자유도가 같아 둘 다 정확히 맞는다).
    // 페이지 fy 는 아래로, 위도는 위로 증가하므로 반전이 물리적으로 정상 —
    // 반전이 충분히 잘 맞으면 그대로 쓰고, 정회전은 "확실히 더 잘 맞을 때"만 채택한다.
    if (cand[1].rms <= 1e-9) return cand[1];
    return (cand[0].rms < cand[1].rms * 0.5) ? cand[0] : cand[1];
}

// 아핀 최소자승(6파라미터) — 점이 4개 이상일 때만 쓴다.
// 3점이면 방정식이 정확히 6개라 항상 잔차 0으로 "완벽히" 맞지만, 그건 클릭
// 오차까지 그대로 재현한 것일 뿐이라 차트 다른 곳에서 크게 어긋난다.
function _pdfFitAffine(points, lat0) {
    let Sxx = 0, Sxy = 0, Sx = 0, Syy = 0, Sy = 0, Sn = 0;
    let bxFx = 0, byFx = 0, bnFx = 0, bxFy = 0, byFy = 0, bnFy = 0;
    points.forEach(p => {
        const { x, y } = _pdfGeoXY(p.lat, p.lon, lat0);
        Sxx += x * x; Sxy += x * y; Sx += x; Syy += y * y; Sy += y; Sn += 1;
        bxFx += x * p.fx; byFx += y * p.fx; bnFx += p.fx;
        bxFy += x * p.fy; byFy += y * p.fy; bnFy += p.fy;
    });
    const M = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, Sn]];
    const abc = _solve3(M, [bxFx, byFx, bnFx]);
    const def = _solve3(M, [bxFy, byFy, bnFy]);
    if (!abc || !def) return null;
    return { lat0, kind: 'affine', abc, def, n: points.length };
}

// 변환식으로 한 점을 페이지비율로 투영
function _pdfApply(f, lat, lon) {
    const { x, y } = _pdfGeoXY(lat, lon, f.lat0);
    if (f.kind === 'affine') {
        return { fx: f.abc[0] * x + f.abc[1] * y + f.abc[2],
                 fy: f.def[0] * x + f.def[1] * y + f.def[2] };
    }
    const dx = x - f.P1.x, dy = y - f.P1.y;
    return f.mir
        ? { fx: f.P1.fx + f.ra * dx + f.rb * dy, fy: f.P1.fy + f.rb * dx - f.ra * dy }
        : { fx: f.P1.fx + f.ra * dx - f.rb * dy, fy: f.P1.fy + f.rb * dx + f.ra * dy };
}
function _pdfResidRms(f, points) {
    let se = 0;
    points.forEach(p => {
        const e = _pdfApply(f, p.lat, p.lon);
        se += (e.fx - p.fx) ** 2 + (e.fy - p.fy) ** 2;
    });
    return Math.sqrt(se / points.length);
}
// leave-one-out 교차검증 — 한 점씩 빼고 맞춘 뒤 뺀 점을 얼마나 맞히는지.
// 3점 아핀처럼 "잔차 0"이 나오는 모델의 실제 정확도를 정직하게 재는 지표.
function _pdfLooRms(points, builder, lat0) {
    // 4점 미만이면 한 점을 빼는 순간 남은 점이 미지수와 같거나 적어져
    // (닮음 4파라미터 ↔ 2점 4방정식) 교차검증 값이 발산한다. 의미 없으므로 생략.
    if (points.length < 4) return null;
    let se = 0, cnt = 0;
    for (let i = 0; i < points.length; i++) {
        const sub = points.filter((_, j) => j !== i);
        const f = builder(sub, lat0);
        if (!f) return null;
        const e = _pdfApply(f, points[i].lat, points[i].lon);
        se += (e.fx - points[i].fx) ** 2 + (e.fy - points[i].fy) ** 2;
        cnt++;
    }
    return cnt ? Math.sqrt(se / cnt) : null;
}

// 보정점들로부터 좌표→페이지비율 변환식 계산
//  2~3점 : 닮음변환(회전·균일축척·평행이동) — 자유도가 낮아 클릭 오차에 강하다
//  4점 이상: 닮음/아핀 중 leave-one-out 교차검증 오차가 작은 쪽을 고른다
//            (차트에 실제 비대칭 축척이 있으면 아핀이, 아니면 닮음이 이긴다)
// 보정점 배치의 '펼침 정도' — 0에 가까울수록 일직선(변환이 불안정).
// 점들의 2차 모멘트 고윳값 비(작은쪽/큰쪽)의 제곱근.
function _pdfSpread(points, lat0) {
    const n = points.length; if (n < 3) return 0;
    let mx = 0, my = 0;
    const q = points.map(p => _pdfGeoXY(p.lat, p.lon, lat0));
    q.forEach(v => { mx += v.x; my += v.y; }); mx /= n; my /= n;
    let a = 0, b = 0, c = 0;
    q.forEach(v => { const dx = v.x - mx, dy = v.y - my; a += dx * dx; b += dx * dy; c += dy * dy; });
    const tr = a + c, det = a * c - b * b;
    const disc = Math.max(0, tr * tr / 4 - det);
    const l1 = tr / 2 + Math.sqrt(disc), l2 = tr / 2 - Math.sqrt(disc);
    return l1 > 1e-18 ? Math.sqrt(Math.max(0, l2) / l1) : 0;
}

function _pdfFit(points) {
    const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
    if (points.length < 2) return null;
    const sim = _pdfFitSimilarity(points, lat0);
    if (points.length < 4) {
        if (!sim) return null;
        sim.rms = _pdfResidRms(sim, points);
        sim.loo = _pdfLooRms(points, _pdfFitSimilarity, lat0);
        sim.spread = _pdfSpread(points, lat0);
        return sim;
    }
    const aff = _pdfFitAffine(points, lat0);
    const simLoo = _pdfLooRms(points, _pdfFitSimilarity, lat0);
    const affLoo = _pdfLooRms(points, _pdfFitAffine, lat0);
    let pick = aff || sim;
    if (aff && sim && simLoo != null && affLoo != null && simLoo <= affLoo) pick = sim;
    if (!pick) return null;
    pick.rms = _pdfResidRms(pick, points);
    pick.loo = (pick.kind === 'affine') ? affLoo : simLoo;
    pick.spread = _pdfSpread(points, lat0);
    return pick;
}

// 위경도 → 지금 쪽의 비율 자리 { fx, fy, inside } — 직접 맞춘 것 또는 차트 눈금 자동 맞춤(11-chartgeo)
function _pdfLatLonToFrac(lat, lon) {
    const a = _pdfActiveGeo(); if (!a) return null;
    if (a.kind === 'auto') return chartGeoToFrac(a.g, lat, lon);
    const f = _pdfApply(a.cal.fit, lat, lon);
    return f ? Object.assign(f, { inside: true }) : null;
}

// 보정점 중 유난히 어긋난 점 찾기(4점 이상). 한 점을 잘못 찍으면 전체가 끌려간다.
// 잔차가 중앙값의 3배를 넘고 절대값도 의미 있게 클 때만 지목한다.
// 보정점끼리 모순되는지 검사.
// 각 쌍의 축척(지도상 거리 ÷ 페이지상 거리)은 모두 같아야 한다. 한 점의 좌표를
// 잘못 고르면 그 점이 낀 쌍의 축척만 어긋나므로 최대/최소 비가 커진다.
// 3점이면 어긋난 쌍이 둘이라 "누가 범인인지"는 특정할 수 없고 모순 여부만 알 수 있다.
function _pdfScaleCheck(points) {
    if (!points || points.length < 3) return null;
    const v = [];
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
        const fd = Math.hypot(points[i].fx - points[j].fx, points[i].fy - points[j].fy);
        const gd = distance(points[i].lat, points[i].lon, points[j].lat, points[j].lon) * 1852;
        if (fd > 0.02 && gd > 50) v.push(gd / fd);      // 너무 가까운 쌍은 잡음이라 제외
    }
    if (v.length < 3) return null;
    v.sort((a, b) => a - b);
    return { ratio: v[v.length - 1] / v[0], med: v[Math.floor(v.length / 2)] };
}

// 잘못 찍은 점 찾기(4점 이상).
// 단순 잔차로는 못 잡는다 — 최소자승이 오차를 모든 점에 고르게 나눠 실어서
// 한 점이 크게 틀려도 개별 잔차는 비슷해진다.
// 진짜 신호는 "그 점을 빼면 나머지가 갑자기 잘 맞는가" 다.
// 점 i 를 뺀 부분집합의 잔차가 다른 경우들보다 뚜렷이 작고, 동시에 뺀 점 i 의
// 예측 오차가 크면 그 점을 잘못 찍은 것으로 본다.
function _pdfWorstPoint(fit, points) {
    if (!points || points.length < 4) return null;
    const lat0 = points.reduce((a, p) => a + p.lat, 0) / points.length;
    const st = [];
    for (let i = 0; i < points.length; i++) {
        const sub = points.filter((_, j) => j !== i);
        const f = _pdfFitSimilarity(sub, lat0);
        if (!f) return null;
        const e = _pdfApply(f, points[i].lat, points[i].lon);
        st.push({ i, sub: f.rms, loo: Math.hypot(e.fx - points[i].fx, e.fy - points[i].fy),
                  name: points[i].name });
    }
    const med = st.map(r => r.sub).slice().sort((a, b) => a - b)[Math.floor(st.length / 2)] || 0;
    const best = st.reduce((a, b) => (b.sub < a.sub ? b : a));
    if (med <= 1e-9) return null;                  // 전부 잘 맞음
    if (best.sub > med * 0.34) return null;        // 특별히 튀는 점 없음
    if (best.loo < 0.01) return null;              // 페이지 1% 미만이면 무시
    return { label: best.name || `${best.i + 1}번`, d: best.loo };
}

// 보정 RMS 잔차를 미터로 근사 (가장 멀리 떨어진 두 점의 지리거리/비율거리 사용)
function _pdfCalibRmsMeters(pts, rmsFrac) {
    if (!pts || pts.length < 2 || !rmsFrac) return null;
    let best = 0, mpp = null;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const fd = Math.hypot(pts[i].fx - pts[j].fx, pts[i].fy - pts[j].fy);
        if (fd > best) {
            best = fd;
            const gd = distance(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon) * 1852; // NM→m
            mpp = fd > 0 ? gd / fd : null;
        }
    }
    return mpp ? rmsFrac * mpp : null;
}

// 이름 오인식을 막기 위한 불용어(약어/단위/제목 등)
const _PDF_FIX_STOP = new Set([
    'STATION','CHART','APPROACH','INSTRUMENT','APPROACHES','ELEV','ELEVATION','ALT','ALTITUDE',
    'VAR','BRG','DIST','HOLDING','EMERG','EMERGENCY','MAX','MIN','MNM','RVR','VIS','CAT','APCH',
    'MSA','IAF','FAF','MAPT','RWY','RUNWAY','AIP','KOREA','REPUBLIC','TRANS','LEVEL','FEET',
    'INBD','OUTBD','TRACK','COURSE','RADIAL','ARC','THR','THRESHOLD','MISSED','CLIMB','TURN',
    'NORTH','SOUTH','EAST','WEST','AND','THE','FOR','WITH','FROM','NOTE','WARNING','CAUTION',
    // 좌표표(WGS-84 테이블) 헤더/열 이름
    'WPT','FIX','NAME','POINT','LAT','LATN','LONG','LON','WGS','IDENT','TYPE','REMARK','REMARKS',
    'SEQ','GEO','COORD','COORDS','DEG','MIN','SEC','FT','NM','MSL','AMSL','AGL','MHZ','KHZ','CH','FREQ',
    // 영문 문장 전치사/짧은 단어(이름 오인 방지)
    'TO','AT','ON','OR','BY','NO','OF','IN','IF','UNABLE','THEN','UNTIL','ABOVE','BELOW',
    // 관제기관/통신 약어
    'APP','DEP','TWR','GND','CTR','ATIS','CTAF','FREQ','CONTACT'
]);

// PDF 텍스트 조각들을 시각적 '행(row)'으로 재구성
//  pdf.js 텍스트 아이템의 transform에서 x(=t[4]), y(=t[5])를 얻어
//  같은 y(허용오차 내)끼리 묶고 x 순으로 정렬 → 표의 실제 행을 복원
function _pdfPageRows(tc) {
    const items = [];
    for (const it of tc.items) {
        const s = (it.str || '').trim();
        if (!s) continue;
        const t = it.transform || [1,0,0,1,0,0];
        const h = Math.abs(t[3]) || Math.abs(t[0]) || 8;   // 글자 높이(행 병합 허용오차 기준)
        items.push({ s: s.toUpperCase(), x: t[4], y: t[5], h });
    }
    // y 내림차순(페이지 위→아래) 정렬 후 같은 행끼리 묶기
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of items) {
        const tol = Math.max(3, it.h * 0.6);
        const row = rows.length ? rows[rows.length - 1] : null;
        if (row && Math.abs(row.y - it.y) <= tol) {
            row.items.push(it);
            row.y = (row.y * (row.items.length - 1) + it.y) / row.items.length; // 평균 y 유지
        } else {
            rows.push({ y: it.y, items: [it] });
        }
    }
    rows.forEach(r => {
        r.items.sort((a, b) => a.x - b.x);
        r.text = r.items.map(i => i.s).join(' ');
    });
    return rows;
}

// ── 위도/경도 토큰 스캐너 ──────────────────────────────
// 지원 표기(접미형·접두형 모두):
//   컴팩트: 355032.0N / N355032.0        구분자: 35°50'32.0"N / 35 50 32.0 N / 35-50-32.0N
//   도분:   3550.53N                      접두 구분자: N35°50'32.0"
function _pdfScanCoordTokens(T, isLon) {
    const H = isLon ? '[EW]' : '[NS]';
    const degLen = isLon ? 3 : 2;
    const dmsLen = isLon ? 7 : 6;         // 컴팩트 DDDMMSS / DDMMSS
    const dmLen  = isLon ? 5 : 4;         // 도분 DDDMM.m / DDMM.m
    const found = [];
    const push = (start, end, hemi, deg, mn, sc) => {
        if (mn >= 60 || sc >= 60) return;
        if (!isLon && deg > 90) return;
        if (isLon && deg > 180) return;
        let v = deg + mn / 60 + sc / 3600;
        if (hemi === 'S' || hemi === 'W') v = -v;
        found.push({ v, start, end });
    };
    let m, re;
    // ── 반구문자를 어느 좌표의 것으로 볼지가 이 함수의 핵심 ──
    // 접미형에서 반구문자 뒤에 숫자가 바로 오면 그건 "다음 좌표의 접두문자"일 수
    // 있다. 단 `375944N1284412E` 처럼 붙여 쓴 좌표쌍이면 진짜 접미문자다.
    // → 뒤가 숫자가 아니거나, 반대쪽 좌표 모양이 이어질 때만 접미로 인정한다.
    const OPP = isLon ? '\\d{6}(?:\\.\\d+)?[NS]' : '\\d{7}(?:\\.\\d+)?[EW]';
    const SUF = '(' + H + ')(?=$|[^\\d]|' + OPP + ')';
    // 공백을 사이에 둔 접미형용 — 반구문자 뒤 공백까지 건너뛰고 같은 판단을 한다
    const OPPS = isLon ? '\\d{6}(?:\\.\\d+)?\\s*[NS]' : '\\d{7}(?:\\.\\d+)?\\s*[EW]';
    // 주의: [^\\d] 만 쓰면 \\s* 가 0개 매칭될 때 공백 자체가 '비숫자'로 인정되어
    // `37°59'44" E 128°44'12"` 의 E 를 앞 숫자의 접미문자로 잘못 붙인다.
    // 공백을 모두 건너뛴 다음 글자가 공백도 숫자도 아닐 때만 접미로 본다.
    const SUFSP = '(' + H + ')(?=\\s*$|\\s*[^\\s\\d]|\\s*' + OPPS + ')';
    // 접두형에서는 반대로, 반구문자가 "앞 좌표의 꼬리"이면 안 된다.
    // 예) `128°44'12"E 38°03'48"N` 에서 경도를 찾을 때 앞 경도의 끝 E 를 집어
    //     뒤 위도 숫자와 짝지으면 38°E 라는 엉뚱한 경도가 만들어진다.
    const PRE = '(^|[^\\d"″\'′.])';

    // ① 컴팩트 접미형: DDMMSS(.s)H — 붙여쓴 경우
    re = new RegExp('(\\d{' + dmsLen + '}(?:\\.\\d+)?)' + SUF, 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index, re.lastIndex, m[2], +m[1].slice(0, degLen), +m[1].slice(degLen, degLen + 2), +m[1].slice(degLen + 2));
    // ①b 컴팩트 접미형(공백 있음) — 뒤에 숫자가 오면 접두문자이므로 제외
    re = new RegExp('(\\d{' + dmsLen + '}(?:\\.\\d+)?)\\s+' + SUFSP, 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index, re.lastIndex, m[2], +m[1].slice(0, degLen), +m[1].slice(degLen, degLen + 2), +m[1].slice(degLen + 2));

    // ② 컴팩트 접두형: HDDMMSS(.s)
    re = new RegExp(PRE + '(' + H + ')\\s*(\\d{' + dmsLen + '}(?:\\.\\d+)?)(?!\\d)', 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index + m[1].length, re.lastIndex, m[2], +m[3].slice(0, degLen), +m[3].slice(degLen, degLen + 2), +m[3].slice(degLen + 2));

    // ③ 구분자 접미형: DD°MM'SS(.s)"H (반구문자가 바로 붙은 경우)
    re = new RegExp('(\\d{1,' + degLen + '})[°\\s-]+(\\d{2})[\'′\\s-]+(\\d{2}(?:\\.\\d+)?)["″]*' + SUF, 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index, re.lastIndex, m[4], +m[1], +m[2], +m[3]);
    // ③b 구분자 접미형(공백으로 떨어진 경우) — 뒤에 숫자가 오면 접두문자이므로 제외
    re = new RegExp('(\\d{1,' + degLen + '})[°\\s-]+(\\d{2})[\'′\\s-]+(\\d{2}(?:\\.\\d+)?)["″]?\\s+' + SUFSP, 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index, re.lastIndex, m[4], +m[1], +m[2], +m[3]);

    // ④ 구분자 접두형: H DD°MM'SS(.s)"
    re = new RegExp(PRE + '(' + H + ')\\s*(\\d{1,' + degLen + '})[°\\s-]+(\\d{2})[\'′\\s-]+(\\d{2}(?:\\.\\d+)?)["″]?', 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index + m[1].length, re.lastIndex, m[2], +m[3], +m[4], +m[5]);

    // ⑤ 도분형: DDMM.mH / HDDMM.m
    re = new RegExp('(\\d{' + dmLen + '}\\.\\d+)\\s*' + SUF, 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index, re.lastIndex, m[2], Math.floor(+m[1] / 100), (+m[1]) % 100, 0);
    re = new RegExp(PRE + '(' + H + ')\\s*(\\d{' + dmLen + '}\\.\\d+)(?!\\d)', 'g');
    while ((m = re.exec(T)) !== null)
        push(m.index + m[1].length, re.lastIndex, m[2], Math.floor(+m[3] / 100), (+m[3]) % 100, 0);

    // 위치순 정렬 + 겹치는 매치 제거(같은 숫자를 여러 패턴이 잡는 경우)
    found.sort((a, b) => (a.start - b.start) || (a.end - b.end));
    const out = [];
    for (const f of found) {
        if (out.length && f.start < out[out.length - 1].end) continue;
        out.push(f);
    }
    return out;
}
function _pdfRowCoords(T) {
    const lats = _pdfScanCoordTokens(T, false);
    const lons = _pdfScanCoordTokens(T, true);
    const out = [];
    let li = 0;
    for (const la of lats) {
        while (li < lons.length && lons[li].end <= la.start) li++;   // 위도보다 앞의 경도는 건너뜀
        if (li >= lons.length) break;
        out.push({ lat: la.v, lon: lons[li].v, start: la.start });
        li++;
    }
    return out;
}

// 한 행에서 포인트 이름·종류 추출 (좌표 앞부분 토큰 우선 = 표의 이름 열)
function _pdfRowNameType(T, coordStart) {
    const before = T.slice(0, coordStart);
    // 이름 후보: 2~5자 대문자 토큰(불용어 제외). 표에서는 맨 왼쪽 열이 포인트명이므로
    // '좌표 앞 구간에서 가장 마지막이 아니라 첫 번째' 유효 토큰을 우선한다.
    const toks = before.match(/\b[A-Z]{2,5}\b/g) || [];
    let nm = '';
    for (const t of toks) { if (!_PDF_FIX_STOP.has(t) && t.length >= 3) { nm = t; break; } }
    // 없으면 2자(항법시설 IDENT 등)도 허용
    if (!nm) for (const t of toks) { if (!_PDF_FIX_STOP.has(t)) { nm = t; break; } }

    // 행에 표기된 DME 거리 추출: '12.5 DME' / 'DME 12.5' / 'D12.5'
    // (단, 'KUZ DME'처럼 시설명 뒤의 DME는 거리 아님 → 숫자 동반 시에만)
    let dme = '';
    // DME 뒤 숫자는 소수점 필수(좌표 도分 숫자 오인 방지: 'VOR/DME 35 54…')
    let dm = T.match(/\b(\d{1,3}(?:\.\d+)?)\s*DME\b/) || T.match(/\bDME\s*(\d{1,3}\.\d+)\b/) || T.match(/\bD(\d{1,3}\.\d+)\b/);
    if (dm) dme = dm[1];

    // 접근절차 핵심 픽스(IAF/FAF/IF)와 항법시설(VOR/DME 등)을 최우선 추출
    if (/\bFAF\b/.test(T)) return { name: nm, type: 'FAF', priority: 3, dme };
    if (/\bIAF\b/.test(T)) return { name: nm, type: 'IAF', priority: 3, dme };
    // IF(중간픽스): (IF), IF/, /IF 라벨은 항상 인정.
    // 단독 IF는 영문 문장("IF UNABLE" 등)과 혼동되므로 짧은 표 행에서만 인정
    const alphaWords = (T.match(/\b[A-Z]{2,}\b/g) || []).length;
    if (/\(IF\)|\bIF\s*\/|\/\s*IF\b/.test(T) || (alphaWords <= 4 && /(^|\s)IF(\s|$)/.test(T)))
        return { name: nm, type: 'IF', priority: 3, dme };
    const nav = T.match(/\b([A-Z]{2,4})\s+(VORTAC|VOR\/DME|VOR|DME|TACAN|NDB)\b/);
    if (nav && !_PDF_FIX_STOP.has(nav[1])) return { name: nav[1], type: nav[2] === 'VOR/DME' ? 'VOR/DME' : nav[2], priority: 3, dme };
    if (/\b(WPT|WAYPOINT|FIX)\b/.test(T) && nm) return { name: nm, type: '', priority: 2, dme };
    if (nm) return { name: nm, type: '', priority: 1, dme };
    return { name: '', type: '', priority: 0, dme };
}

// PDF 전체 페이지에서 픽스(이름+좌표) 자동 추출 — 행(표) 기반
let _pdfNoTextLayer = false;   // 스캔본(텍스트 레이어 없음) 감지 플래그
async function _pdfExtractFixes() {
    _pdfFixList = [];
    _pdfNoTextLayer = false;
    if (!_pdfDoc) return;
    const seen = new Set();
    let totalChars = 0;
    for (let pg = 1; pg <= _pdfDoc.numPages; pg++) {
        let rows;
        try {
            const p = await _pdfDoc.getPage(pg);
            rows = _pdfPageRows(await p.getTextContent());
        } catch(e) { continue; }
        rows.forEach(r => { totalChars += r.text.length; });
        for (let ri = 0; ri < rows.length; ri++) {
            const T = rows[ri].text;
            let coords = _pdfRowCoords(T);
            // 위도만 있고 경도가 없는 행(셀 세로 배치): 다음 행에서 경도를 찾아 짝짓기
            if (coords.length === 0 && ri + 1 < rows.length) {
                const lats = _pdfScanCoordTokens(T, false);
                if (lats.length && _pdfScanCoordTokens(T, true).length === 0) {
                    const lonsNext = _pdfScanCoordTokens(rows[ri + 1].text, true);
                    coords = lats.slice(0, lonsNext.length)
                        .map((la, i) => ({ lat: la.v, lon: lonsNext[i].v, start: la.start }));
                }
            }
            for (const c of coords) {
                let info = _pdfRowNameType(T, c.start);
                // 셀 줄바꿈 등으로 이름이 윗행에 있는 경우: 윗행에서 이름만 보충
                if (!info.name && ri > 0) {
                    const up = _pdfRowNameType(rows[ri - 1].text, rows[ri - 1].text.length);
                    if (up.name) info = { name: up.name, type: info.type || up.type, priority: Math.max(info.priority, up.priority, 1) };
                }
                _pdfAddFix(info, c.lat, c.lon, seen);
            }
        }
    }
    // 텍스트가 거의 없으면 스캔 이미지 PDF로 판단(자동 추출 불가 안내용)
    if (totalChars < 40) _pdfNoTextLayer = true;
    _pdfPruneFixes();
    // IAF/FAF → 항법시설/WPT표 → 명명픽스 → 무명 순 정렬(매칭 편의)
    _pdfFixList.sort((a, b) => (b.priority - a.priority) || ((b.named ? 1 : 0) - (a.named ? 1 : 0)) || a.name.localeCompare(b.name));
}

// 추출 결과 정제 — 차트 한 장에 실린 픽스들은 서로 가까이 모여 있다.
// 표를 세로로 읽거나 정규식이 엉뚱한 숫자를 물면 경도가 위도값으로 잘못
// 읽히는 등의 좌표가 섞이는데(예: 38°03'48"N 38°03'48"E), 그런 점 하나가
// 보정 목록에 남아 선택되면 전체 매핑이 망가진다. 여기서 미리 걸러낸다.
const _PDF_FIX_MAX_NM = 300;   // 기준점에서 이만큼 넘게 떨어지면 오인식으로 본다
function _pdfPruneFixes() {
    if (_pdfFixList.length < 2) return;
    // 기준점: 차트 ICAO 의 공항 위치를 우선 사용, 없으면 좌표 중앙값
    let cLat = null, cLon = null;
    try {
        const icao = (_pdfChartKey || '').split('|')[0];
        const ap = (typeof APT_LATLNG !== 'undefined') ? APT_LATLNG[icao] : null;
        if (ap) { cLat = ap[0]; cLon = ap[1]; }
    } catch(e) { _swallow(e); }
    if (cLat === null) {
        const med = arr => { const v = arr.slice().sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
        cLat = med(_pdfFixList.map(f => f.lat));
        cLon = med(_pdfFixList.map(f => f.lon));
    }
    const keep = _pdfFixList.filter(f => distance(f.lat, f.lon, cLat, cLon) <= _PDF_FIX_MAX_NM);
    // 전부 걸러지면(기준점이 잘못된 경우) 원본을 유지한다
    if (keep.length >= 2 && keep.length < _pdfFixList.length) {
        _pdfFixDropped = _pdfFixList.length - keep.length;
        _pdfFixList = keep;
    } else _pdfFixDropped = 0;
}
let _pdfFixDropped = 0;
function _pdfAddFix(info, lat, lon, seen) {
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
    const nm = (info.name && /^[A-Z]{2,5}$/.test(info.name)) ? info.name : '';
    // 같은 좌표가 먼저 등록됐다면, 더 나은 정보(이름/우선순위)로 갱신
    const ck = lat.toFixed(4) + ',' + lon.toFixed(4);
    if (seen.has(ck)) {
        const ex = _pdfFixList.find(f => (f.lat.toFixed(4) + ',' + f.lon.toFixed(4)) === ck);
        if (ex && info.priority > (ex.priority || 0)) {
            if (nm) { ex.name = nm; ex.named = true; }
            ex.type = info.type || ex.type; ex.priority = info.priority;
            ex.dme = info.dme || ex.dme;
        }
        return;
    }
    seen.add(ck);
    _pdfFixList.push({ name: nm || `좌표${_pdfFixList.length + 1}`, lat, lon, named: !!nm, type: info.type || '', priority: info.priority || 0, dme: info.dme || '' });
}

// 차트 위 항공기 심볼 갱신 (현재 위치 S.lat/lon, 방향 S.hdg)
//  · 평면도 밖(단면도 · 표 · 확대도 자리)이면 그리지 않는다
//  · 차트가 돌아가 있으면(가로로 눕힌 SID 등) 기호도 그만큼 돌려 진북을 맞춘다
function _pdfUpdateAcMarker() {
    const area = document.getElementById('pdfViewArea'); if (!area) return;
    let m = document.getElementById('pdfAcMarker');
    const act = _pdfActiveGeo();
    const has = typeof S !== 'undefined' && S && S.lat != null && isFinite(S.lat) && isFinite(S.lon);
    const f = act && has ? _pdfLatLonToFrac(S.lat, S.lon) : null;
    _pdfGeoChip(act, f);
    _pdfCalBtnState(act);
    if (!f || !f.inside) { if (m) m.style.display = 'none'; return; }
    const fitX = f.fx * _pdfBaseW, fitY = f.fy * _pdfBaseH;
    const sx = _pdfOx + _pdfTx + fitX * _pdfScale;
    const sy = _pdfOy + _pdfTy + fitY * _pdfScale;
    if (!m) {
        m = document.createElement('div');
        m.id = 'pdfAcMarker';
        m.style.cssText = 'position:absolute;pointer-events:none;z-index:6;width:0;height:0;';
        m.innerHTML = '<svg width="36" height="36" viewBox="0 0 36 36" style="position:absolute;left:-18px;top:-18px;transform-origin:18px 18px;"><polygon points="18,3 28,31 18,24 8,31" fill="#ff1744" stroke="#fff" stroke-width="1.6"/></svg>';
        area.appendChild(m);
    }
    m.style.display = 'block';
    m.style.left = sx + 'px';
    m.style.top  = sy + 'px';
    const north = chartGeoNorthDeg(_pdfLatLonToFrac, S.lat, S.lon, _pdfBaseW, _pdfBaseH);
    m.dataset.north = String(Math.round(north));
    const svg = m.firstChild;
    if (svg) svg.style.transform = `rotate(${(S.hdg || 0) + north}deg)`;
}

// 차트 아래 왼쪽의 작은 띠 — 이 쪽에 위치를 어떻게 맞췄는지(자동 · 직접 · 못 함) · 지금 위치가 차트 안인지
function _pdfGeoChip(act, f) {
    const area = document.getElementById('pdfViewArea'); if (!area) return;
    let c = document.getElementById('pdfGeoChip');
    let txt = '', col = '#9e9e9e';
    if (act && act.kind === 'auto') {
        txt = `📍 차트 눈금으로 자동 맞춤 · 오차 약 ${_pdfGeoErrTxt(act.g.errM)}`;
        col = '#00e676';
    } else if (act) {
        txt = '📍 직접 맞춘 위치'; col = '#00e5ff';
    } else if (_pdfGeoInfo && !_pdfGeoInfo.ok && _pdfGeoInfo.page === _pdfCurPage) {
        const why = _pdfGeoInfo.why;
        if (why === 'nts') txt = '📍 축척 없는 차트(NOT TO SCALE) — 위치를 그리지 않습니다';
        else if (why === 'fit' || why === 'check') txt = '📍 차트 눈금이 서로 맞지 않아 자동 맞춤을 하지 않았습니다';
    }
    if (act && f && !f.inside) txt += f.hole ? ' · 지금 위치는 확대도 자리라 그리지 않음' : ' · 지금 위치는 이 차트 밖';
    else if (act && !f && !(typeof S !== 'undefined' && S && S.lat != null)) txt += ' · 위치 없음';
    if (!txt) { if (c) c.remove(); return; }
    if (!c) {
        c = document.createElement('div');
        c.id = 'pdfGeoChip';
        c.style.cssText = 'position:absolute;left:6px;bottom:6px;max-width:calc(100% - 12px);z-index:7;pointer-events:none;'
            + 'background:rgba(0,0,0,0.78);border:1px solid #333;border-radius:4px;padding:3px 7px;font-size:10px;line-height:1.35;';
        area.appendChild(c);
    }
    c.style.color = col;
    c.textContent = txt;
}
function _pdfGeoErrTxt(m) {
    if (!(m > 0)) return '-';
    return m >= 1852 ? `${(m / 1852).toFixed(1)} NM` : `${m >= 100 ? Math.round(m / 10) * 10 : Math.round(m)} m`;
}
// 📍 단추 색 — 위치를 그릴 수 있는 쪽이면 초록
function _pdfCalBtnState(act) {
    const b = document.getElementById('pdfCalBtn'); if (!b) return;
    const on = !!act;
    b.style.color = on ? '#00e676' : '#ff5252';
    b.style.borderColor = on ? '#00e676' : '#ff5252';
    b.style.background = on ? '#0d1a10' : '#1a1010';
}

// 보정 시작/재보정/삭제 토글
async function _pdfToggleCalibration() {
    if (_pdfCalActive) { _pdfCancelCalibration(); return; }
    const act = _pdfActiveGeo();
    // 이 쪽은 차트 눈금으로 자동 맞춤했다 — 알려 주고, 원하면 직접 맞춘다
    if (act && act.kind === 'auto') {
        const g = act.g;
        if (await uiConfirm(`이 쪽은 차트 테두리의 경위도 눈금(${g.n}개)을 읽어 위치를 자동으로 맞췄습니다.\n` +
              `예상 오차: 약 ${_pdfGeoErrTxt(g.errM)} (눈금 글자 어긋남 ${g.rmsPt.toFixed(1)}pt)\n\n` +
              `평면도 안에서만 현재 위치(▲)를 그립니다.\n⚠ 참고용입니다. 실제 항법에 사용하지 마세요.\n\n직접 점을 찍어 맞추시겠습니까?`,
              { okText: '직접 맞추기', cancelText: '닫기' })) _pdfStartCalibration();
        return;
    }
    if (_pdfCalibration) {
        if (await uiConfirm('이 차트는 이미 위치 보정되어 있습니다.',
              { okText: '다시 보정', cancelText: '보정 삭제' })) _pdfStartCalibration();
        else _pdfClearCalib();
    } else {
        _pdfStartCalibration();
    }
}
function _pdfStartCalibration() {
    if (!_pdfChartKey) return;
    _pdfCalActive = true;
    _pdfCalPts = [];
    _pdfShowCalOverlay();
    const hint = _pdfFixList.length
        ? `픽스 좌표 ${_pdfFixList.length}개 자동 인식됨.` +
          (_pdfFixDropped ? ` (오인식 ${_pdfFixDropped}개 제외)` : '') +
          `\n차트에서 픽스를 탭한 뒤 이름을 고르세요.`
        : (_pdfNoTextLayer
            ? `이 PDF는 스캔 이미지라 텍스트가 없어\n좌표 자동 추출이 불가합니다. [직접 입력]을 사용하세요.`
            : `좌표를 아는 지점을 탭한 뒤 좌표를 입력하세요.\n(이 차트에서 픽스 좌표를 못 찾았습니다)`);
    _pdfCalBanner(`위치 보정 · 3점 이상 권장\n${hint}`);
}
function _pdfCancelCalibration() {
    _pdfCalActive = false; _pdfCalPts = [];
    const o = document.getElementById('pdfCalOverlay'); if (o) o.remove();
    const pk = document.getElementById('pdfFixPicker'); if (pk) pk.remove();
}
function _pdfCalBanner(msg) {
    const b = document.getElementById('pdfCalBannerTxt');
    if (b) b.innerHTML = msg.replace(/\n/g, '<br>');
}
function _pdfShowCalOverlay() {
    const area = document.getElementById('pdfViewArea'); if (!area) return;
    let o = document.getElementById('pdfCalOverlay'); if (o) o.remove();
    o = document.createElement('div');
    o.id = 'pdfCalOverlay';
    o.style.cssText = 'position:absolute;inset:0;z-index:8;cursor:crosshair;touch-action:none;';
    o.innerHTML = `
        <div id="pdfCalBar" style="position:absolute;top:8px;left:8px;right:8px;background:rgba(0,0,0,0.88);color:#0ff;font-size:11px;padding:8px 10px;border:1px solid #0ff;border-radius:6px;text-align:center;line-height:1.5;">
            <div id="pdfCalBannerTxt"></div>
            <div style="margin-top:7px;display:flex;gap:8px;justify-content:center;">
                <span id="pdfCalUndoBtn" style="color:#ffca28;border:1px solid #ffca28;border-radius:4px;padding:5px 12px;cursor:pointer;">↶ 취소(점)</span>
                <span id="pdfCalDoneBtn" style="color:#00e676;border:1px solid #00e676;border-radius:4px;padding:5px 16px;cursor:pointer;font-weight:bold;">✔ 완료</span>
                <span id="pdfCalExitBtn" style="color:#ff5252;border:1px solid #ff5252;border-radius:4px;padding:5px 12px;cursor:pointer;">✕ 종료</span>
            </div>
        </div>`;
    area.appendChild(o);
    // 버튼은 pointerup으로 직접 처리(유령 클릭·캡처 문제 회피)
    const bind = (id, fn) => {
        const el = o.querySelector('#' + id);
        if (el) el.addEventListener('pointerup', e => { e.stopPropagation(); e.preventDefault(); fn(); });
    };
    bind('pdfCalUndoBtn', _pdfCalUndo);
    bind('pdfCalDoneBtn', _pdfCalFinish);
    bind('pdfCalExitBtn', _pdfCancelCalibration);

    let st = null, moved = false;
    o.addEventListener('pointerdown', e => {
        if (e.target.closest('#pdfCalBar')) return;   // 상단 바(버튼) 탭은 무시
        st = { x: e.clientX, y: e.clientY, tx: _pdfTx, ty: _pdfTy }; moved = false;
    });
    o.addEventListener('pointermove', e => {
        if (!st) return;
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
        if (moved) { _pdfTx = st.tx + dx; _pdfTy = st.ty + dy; _pdfApplyTransform(); }
    });
    o.addEventListener('pointerup', e => {
        if (e.target.closest('#pdfCalBar')) { st = null; return; }
        const wasTap = st && !moved; const wasMove = moved; st = null;
        if (wasTap) _pdfCalCapture(e);
        else if (wasMove) { _pdfScheduleQuality(); _pdfDrawCalDots(); }
    });
}

// 보정 중 찍은 점들을 오버레이에 작은 원으로 표시
function _pdfDrawCalDots() {
    const o = document.getElementById('pdfCalOverlay'); if (!o) return;
    o.querySelectorAll('.pdfCalDot').forEach(d => d.remove());
    _pdfCalPts.forEach((p, i) => {
        const sx = _pdfOx + _pdfTx + (p.fx * _pdfBaseW) * _pdfScale;
        const sy = _pdfOy + _pdfTy + (p.fy * _pdfBaseH) * _pdfScale;
        const d = document.createElement('div');
        d.className = 'pdfCalDot';
        d.style.cssText = `position:absolute;left:${sx}px;top:${sy}px;width:0;height:0;pointer-events:none;`;
        d.innerHTML = `<div style="position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;background:#00e676;border:2px solid #fff;box-shadow:0 0 3px #000;"></div><div style="position:absolute;left:9px;top:-8px;color:#00e676;font-size:10px;font-weight:bold;text-shadow:0 0 3px #000;">${i + 1}</div>`;
        o.appendChild(d);
    });
}

function _pdfCalUndo() {
    if (!_pdfCalPts.length) return;
    _pdfCalPts.pop();
    _pdfDrawCalDots();
    _pdfCalUpdateBanner();
}
function _pdfCalUpdateBanner() {
    let msg = `위치 보정 · ${_pdfCalPts.length}점 등록`;
    if (_pdfCalPts.length >= 2) {
        const fit = _pdfFit(_pdfCalPts);
        // 4점 이상이면 교차검증(loo), 그 미만이면 보정점 잔차를 보여준다.
        const rm = _pdfCalibRmsMeters(_pdfCalPts, fit.loo != null ? fit.loo : fit.rms);
        msg += ` · ${fit.kind === 'affine' ? '아핀' : '닮음'}`;
        if (rm != null) msg += `(${fit.loo != null ? '예상오차' : '잔차'} ≈ ${Math.round(rm)}m)`;
        // 보정점이 일직선에 가까우면 변환이 불안정해진다 — 삼각형이 되게 유도
        const bad = _pdfWorstPoint(fit, _pdfCalPts);
        const sc = _pdfScaleCheck(_pdfCalPts);
        if (bad)
            msg += `\n⚠ ${bad.label} 점이 많이 어긋납니다 — 지우고 다시 찍으세요`;
        else if (sc && sc.ratio > 1.25)
            msg += `\n⚠ 보정점끼리 맞지 않습니다(축척 ${sc.ratio.toFixed(2)}배 차이)` +
                   `\n  좌표를 잘못 고른 점이 있습니다 — 한 점 더 찍으면 범인을 찾아줍니다`;
        else if (fit.spread != null && fit.spread < 0.12 && _pdfCalPts.length >= 3)
            msg += `\n⚠ 점들이 일직선에 가깝습니다 — 삼각형이 되도록 찍으세요`;
        else msg += `\n점을 더 찍을수록 정확 · [✔ 완료]로 종료`;
    } else {
        msg += `\n픽스를 탭하고 이름을 선택하세요(3점 이상 권장)`;
    }
    _pdfCalBanner(msg);
}

function _pdfCalCapture(e) {
    const area = document.getElementById('pdfViewArea'); if (!area) return;
    const rc = area.getBoundingClientRect();
    const sx = e.clientX - rc.left, sy = e.clientY - rc.top;
    const fx = ((sx - _pdfOx - _pdfTx) / _pdfScale) / _pdfBaseW;
    const fy = ((sy - _pdfOy - _pdfTy) / _pdfScale) / _pdfBaseH;
    // 좌표 선택(추출된 픽스 목록) → 없으면 수동 입력
    _pdfPickCoord(coord => {
        if (!coord) return;
        _pdfCalPts.push({ fx, fy, lat: coord.lat, lon: coord.lon, name: coord.name || '' });
        _pdfDrawCalDots();
        _pdfCalUpdateBanner();
    });
}

// 좌표 선택 모달: 추출된 픽스 목록 + 수동 입력
function _pdfPickCoord(cb) {
    const area = document.getElementById('pdfViewArea'); if (!area) return;
    const ex = document.getElementById('pdfFixPicker'); if (ex) ex.remove();
    const box = document.createElement('div');
    box.id = 'pdfFixPicker';
    box.style.cssText = 'position:absolute;inset:0;z-index:10;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;';
    let listHtml = '';
    _pdfFixList.forEach((f, i) => {
        const isProc = f.type === 'IAF' || f.type === 'FAF' || f.type === 'IF';
        const nameCol = isProc ? '#00e676' : (f.priority >= 2 ? '#26c6da' : (f.named ? '#00e5ff' : '#888'));
        const tagCol  = isProc ? '#00e676' : '#ffca28';
        const tagTxt = [f.type, f.dme ? `D${f.dme}` : ''].filter(Boolean).join(' · ');
        const tag = tagTxt ? ` <span style="color:${tagCol};font-size:10px;font-weight:bold;">${tagTxt}</span>` : '';
        const nameTxt = f.named ? f.name : `· ${f.name}`;
        const dms = `${decToDMS(f.lat, true)} ${decToDMS(f.lon, false)}`;
        listHtml += `<div data-i="${i}" class="pdfFixRow" style="padding:11px 12px;border-bottom:1px solid #222;cursor:pointer;color:#eee;font-size:12px;display:flex;justify-content:space-between;gap:10px;align-items:center;">
            <span style="color:${nameCol};font-weight:bold;">${nameTxt}${tag}</span>
            <span style="color:#aaa;font-size:10px;white-space:nowrap;">${dms}</span></div>`;
    });
    box.innerHTML = `
        <div style="width:86%;max-width:340px;max-height:80%;background:#0c0c0c;border:1px solid #00e5ff;border-radius:8px;display:flex;flex-direction:column;overflow:hidden;">
            <div style="padding:9px 12px;background:#001a20;color:#00e5ff;font-size:12px;font-weight:bold;flex-shrink:0;">이 지점의 좌표 선택 <span style="color:#00e676;font-size:10px;">■ IAF/FAF/IF</span> <span style="color:#26c6da;font-size:10px;">■ VOR/DME</span></div>
            <div style="flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;">${listHtml || '<div style="padding:14px;color:#888;font-size:11px;text-align:center;">자동 인식된 픽스가 없습니다.<br>아래 [직접 입력]을 사용하세요.</div>'}</div>
            <div style="display:flex;border-top:1px solid #222;flex-shrink:0;">
                <div id="pdfFixManual" style="flex:1;padding:12px;text-align:center;color:#ffca28;font-size:12px;cursor:pointer;border-right:1px solid #222;">✎ 직접 입력</div>
                <div id="pdfFixCancel" style="flex:1;padding:12px;text-align:center;color:#ff5252;font-size:12px;cursor:pointer;">취소</div>
            </div>
        </div>`;
    area.appendChild(box);
    _pdfMD = null;   // 피커 열림 → 진행 중이던 차트 드래그 상태 해제
    // 유령 클릭 회피를 위해 click 대신 pointerup 사용 + 스크롤 드래그는 선택 제외
    let downY = null, moved = false;
    box.addEventListener('pointerdown', e => { downY = e.clientY; moved = false; });
    box.addEventListener('pointermove', e => { if (downY != null && Math.abs(e.clientY - downY) > 10) moved = true; });
    const pick = (row) => {
        if (moved) return;
        const f = _pdfFixList[+row.getAttribute('data-i')];
        box.remove(); cb({ lat: f.lat, lon: f.lon, name: f.name });
    };
    box.querySelectorAll('.pdfFixRow').forEach(row => {
        row.addEventListener('pointerup', e => { e.stopPropagation(); pick(row); });
    });
    box.querySelector('#pdfFixCancel').addEventListener('pointerup', e => { e.stopPropagation(); box.remove(); cb(null); });
    box.querySelector('#pdfFixManual').addEventListener('pointerup', async e => {
        e.stopPropagation();
        box.remove();
        const latS = await uiPrompt('위도(Latitude)\n십진수(예: 37.4631) 또는 DMS(예: 37 27 47 N)', '');
        if (latS === null) { cb(null); return; }
        const lat = _parseLatLonInput(latS);
        if (lat === null || lat < -90 || lat > 90) { uiAlert('위도 형식 오류'); cb(null); return; }
        const lonS = await uiPrompt('경도(Longitude)\n십진수(예: 126.4407) 또는 DMS(예: 126 26 27 E)', '');
        if (lonS === null) { cb(null); return; }
        const lon = _parseLatLonInput(lonS);
        if (lon === null || lon < -180 || lon > 180) { uiAlert('경도 형식 오류'); cb(null); return; }
        cb({ lat, lon, name: '' });
    });
}

async function _pdfCalFinish() {
    if (_pdfCalPts.length < 2) { uiAlert('점을 2개 이상 찍어야 합니다. (3개 이상 권장)'); return; }
    // 점들이 모두 너무 가까우면 거부
    let far = 0;
    for (let i = 0; i < _pdfCalPts.length; i++) for (let j = i + 1; j < _pdfCalPts.length; j++)
        far = Math.max(far, Math.hypot(_pdfCalPts[i].fx - _pdfCalPts[j].fx, _pdfCalPts[i].fy - _pdfCalPts[j].fy));
    if (far < 0.02) { uiAlert('점들이 너무 가깝습니다. 더 멀리 떨어진 지점을 포함하세요.'); return; }

    const pts = _pdfCalPts.slice();
    const fit = _pdfFit(pts);
    if (!fit) { uiAlert('보정식을 계산하지 못했습니다. 점을 다시 찍어 주세요.'); return; }

    // ── 품질 게이트 ──
    // 보정점끼리 모순되면(좌표를 잘못 고른 점이 있으면) 그대로 저장하지 않는다.
    // 종전에는 잔차가 수천 km 여도 "보정 완료" 로 끝나 사용자가 알 수 없었다.
    {
        const rm = _pdfCalibRmsMeters(pts, fit.rms);
        const sc = _pdfScaleCheck(pts);
        const bad = _pdfWorstPoint(fit, pts);
        // 보정점들이 덮는 지리 범위 — 잔차를 이 범위와 견준다
        let span = 0;
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
            span = Math.max(span, distance(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon) * 1852);
        const tooBig = (rm != null && span > 0 && rm > span * 0.08) || (rm != null && rm > 3700);
        const inconsistent = sc && sc.ratio > 1.25;
        if (tooBig || inconsistent) {
            let m = `⚠ 보정점들이 서로 맞지 않습니다.\n\n`;
            if (rm != null) m += `보정점 잔차: 약 ${Math.round(rm)}m (보정 범위 ${Math.round(span)}m)\n`;
            if (sc) m += `쌍별 축척 차이: ${sc.ratio.toFixed(2)}배 (1.00 이 정상)\n`;
            m += `\n`;
            if (bad) m += `▸ "${bad.label}" 점의 좌표가 어긋난 것으로 보입니다.\n  그 점을 지우고 다시 찍어 주세요.\n\n`;
            else m += `▸ 좌표를 잘못 고른 점이 있습니다.\n  한 점 더 찍으면 어느 점인지 짚어 드립니다.\n\n`;
            m += `찍은 점:\n` + pts.map((p, i) =>
                `  ${i + 1}. ${p.name || '(이름없음)'} ${decToDMS(p.lat, true)} ${decToDMS(p.lon, false)}`).join('\n');
            if (!await uiConfirm(m, { okText: '이대로 저장', cancelText: '계속 수정' })) return;
        }
    }

    _pdfCalibration = { pts, fit, page: _pdfCurPage };
    _saveChartCalib(_pdfChartKey, _pdfCalibration);
    _pdfCancelCalibration();
    _pdfUpdateAcMarker();
    const rmLoo = _pdfCalibRmsMeters(pts, fit.loo);
    const rmRes = _pdfCalibRmsMeters(pts, fit.rms);
    const kindTxt = (fit.kind === 'affine' ? '아핀 변환' : '닮음 변환') + `(${fit.n}점)`;
    uiAlert(`위치 보정 완료!\n방식: ${kindTxt}` +
          (rmLoo != null ? `\n예상 오차(교차검증): 약 ${Math.round(rmLoo)}m` : '') +
          (rmRes != null ? `\n보정점 잔차: 약 ${Math.round(rmRes)}m` : '') +
          (fit.spread != null && fit.spread < 0.12
             ? `\n\n⚠ 보정점이 일직선에 가까워 정확도가 떨어질 수 있습니다.\n삼각형이 되도록 다시 찍으면 좋아집니다.` : '') +
          (pts.length === 3 ? `\n\n※ 3점은 회전·축척·이동만 맞춥니다.\n한 점 더 찍으면 차트 왜곡까지 보정합니다.` : '') +
          `\n\n현재 위치(▲)가 차트에 표시됩니다.\n⚠ 참고용입니다. 실제 항법에 사용하지 마세요.`);
}
