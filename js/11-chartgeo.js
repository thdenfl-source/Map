// ─────────────────────────────────────────────────────────────
//  11-chartgeo — 차트 자동 위치 맞춤(손으로 점을 찍지 않는다)
//  (11-chartcal 다음 · 11-chartview 앞에 읽힌다)
// ─────────────────────────────────────────────────────────────
// AIP 차트(계기접근 · SID · STAR · 시계접근 · 비행장 · 공역 차트 등)의 평면도 테두리에는
// 경위도 눈금 글자(126°30'E · 37°40'N · 37°34'30''N …)가 글자(텍스트)로 들어 있다.
// 그 글자의 자리가 곧 그 경선 · 위선이 지나는 자리다. 쪽마다 이 글자들을 모아
//   · 차트 투영(람베르트 정각원추 — 우리나라 항공차트 투영, 경선이 위로 갈수록 모인다)을 두고
//   · 쪽 → 투영 평면의 닮음변환(회전 · 균일축척 · 평행이동)을 최소자승으로 푼다.
// 경선 글자 하나는 '이 점이 그 경선 위에 있다', 위선 글자 하나는 '이 점이 그 위선 위에 있다'는
// 식 하나씩이라, 쪽이 돌아가 있어도(가로로 눕힌 SID 등) 그대로 풀린다.
// 맞지 않는 글자(표의 좌표 · 다른 그림의 눈금)는 하나씩 빼 가며 다시 푼다.
// 다 푼 뒤에는 같은 쪽에 적힌 픽스 좌표(37°37'07" N / 126°43'05" E)가 그 픽스 이름 곁에
// 오는지로 한 번 더 확인한다.
//
// 안 하는 것: 축척이 없는 차트(NOT TO SCALE) · 글자가 그림으로만 든 쪽(스캔본) · 눈금이 없는 쪽.
// 그런 쪽은 종전처럼 📍로 직접 맞출 수 있다.

const CHARTGEO_MIN_LABELS = 4;        // 눈금 글자가 이만큼은 있어야 푼다
const CHARTGEO_MAX_RMS_PT = 3.0;      // 맞춘 뒤 글자 자리 오차(쪽 단위 pt, 1pt ≈ 0.35mm)가 이보다 크면 쓰지 않는다
const CHARTGEO_LABEL_PT = 1.5;        // 글자를 눈금 한가운데 두지 않았을 수 있는 몫(오차 어림에 더한다)

// ── 글자 조각 → 한 줄 글자(같은 방향 · 같은 기준선에 붙어 있는 조각을 잇는다) ──
// pdf.js 는 '37°' 와 "34'00''N" 처럼 한 눈금 글자를 둘로 쪼개 주기도 한다.
function _cgRuns(items) {
    const runs = [];
    let cur = null;
    for (const it of items) {
        const s = it.str || '';
        if (!s.trim()) { if (cur && s.length) cur.gap = true; continue; }
        const t = it.transform || [1, 0, 0, 1, 0, 0];
        const sx = Math.hypot(t[0], t[1]) || 1, sy = Math.hypot(t[2], t[3]) || 1;
        const dx = t[0] / sx, dy = t[1] / sx;                  // 글자 나아가는 방향
        const h = it.height || sy, w = it.width || 0;
        const o = [t[4], t[5]];
        if (cur) {
            const same = dx * cur.dx + dy * cur.dy > 0.995;
            const rx = o[0] - cur.o[0], ry = o[1] - cur.o[1];
            const along = rx * cur.dx + ry * cur.dy, across = -rx * cur.dy + ry * cur.dx;
            if (same && Math.abs(across) < 0.35 * cur.h && along > cur.w - 0.6 * cur.h && along < cur.w + 0.9 * cur.h) {
                const sp = (cur.gap || along > cur.w + 0.25 * cur.h) ? ' ' : '';
                cur.s += sp + s;
                cur.w = Math.max(cur.w, along + w);
                cur.gap = false;
                continue;
            }
        }
        cur = { s, o, dx, dy, w, h, gap: false };
        runs.push(cur);
    }
    // 한가운데 자리(PDF 사용자 좌표 · 위쪽이 +y) — 기준선에서 글자 높이의 0.35배 위
    runs.forEach(r => {
        const ux = -r.dy, uy = r.dx;                           // 글자 위쪽 방향
        r.cx = r.o[0] + r.dx * r.w / 2 + ux * r.h * 0.35;
        r.cy = r.o[1] + r.dy * r.w / 2 + uy * r.h * 0.35;
        r.s = r.s.trim();
    });
    return runs;
}

// ── 한 줄 글자가 좌표 하나뿐인가 — 37°40'N · N37°40' · 126°46'30''E · 37°34'06.2"N ──
// 반환 { axis:'lat'|'lon', v, sec, dec } 또는 null
const _CG_RE = /^([NSEW])?\s*(\d{1,3})\s*[°º˚]\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’`´]?\s*)?(?:(\d{1,2})(\.\d+)?\s*(?:''|"|″|”|′′|’’)\s*)?([NSEW])?$/;
function _cgParse(s) {
    const m = _CG_RE.exec(String(s).toUpperCase().replace(/\s+/g, ' ').trim());
    if (!m) return null;
    const h = m[1] || m[6];
    if (!h || (m[1] && m[6])) return null;
    const deg = +m[2], mn = m[3] != null ? +m[3] : 0, sec = m[4] != null ? +m[4] : null;
    if (mn >= 60 || (sec != null && sec >= 60)) return null;
    const axis = (h === 'N' || h === 'S') ? 'lat' : 'lon';
    if (axis === 'lat' && deg > 90) return null;
    if (axis === 'lon' && deg > 180) return null;
    let v = deg + mn / 60 + (sec || 0) / 3600 + (m[5] ? +m[5] / 3600 : 0);
    if (h === 'S' || h === 'W') v = -v;
    return { axis, val: v, sec, dec: !!m[5] || /\./.test(m[3] || '') };
}
// 눈금 글자다운 값인가 — 눈금은 둥근 값(분까지 · 초는 00/30)이고 소수 초가 없다.
// 픽스 좌표(37°37'07")나 좌표표(37°40'40.0")는 여기서 대부분 빠지고, 우연히 둥근 값인 것은 맞춤에서 빠진다.
function _cgRound(p) { return !p.dec && (p.sec == null || p.sec === 0 || p.sec === 30); }

// ── 람베르트 정각원추(접원추 — 표준위선 하나, 차트 가운데 위도) ──
function _cgLcc(lat0, lon0) {
    const D = Math.PI / 180, f0 = lat0 * D;
    const n = Math.sin(f0);
    const t = f => Math.tan(Math.PI / 4 + f / 2);
    const F = Math.cos(f0) * Math.pow(t(f0), n) / n;
    const rho = lat => F / Math.pow(t(Math.max(-85, Math.min(85, lat)) * D), n);
    return { lat0, lon0, n, F, rho0: rho(lat0), rho, th: lon => n * (lon - lon0) * D };
}
function _cgFwd(L, lat, lon) {
    const r = L.rho(lat), th = L.th(lon);
    return { X: r * Math.sin(th), Y: L.rho0 - r * Math.cos(th) };
}

// n×n 선형계(가우스 소거 · 부분 피벗)
function _cgSolve(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < n; i++) {
        let p = i;
        for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
        if (Math.abs(M[p][i]) < 1e-14) return null;
        [M[i], M[p]] = [M[p], M[i]];
        for (let r = 0; r < n; r++) {
            if (r === i) continue;
            const f = M[r][i] / M[i][i];
            for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
        }
    }
    return M.map((r, i) => r[n] / r[i]);
}

// ── 쪽(정규화한 u,v · 위쪽 +v) → 투영 평면 닮음변환 풀이 ──
//   X = a·u − b·v + c,  Y = b·u + a·v + d
//   경선 글자(θ): X·cosθ + Y·sinθ = ρ0·sinθ                     (원추 꼭짓점을 지나는 직선)
//   위선 글자(ρ): X·sinθ̂ + (ρ0 − Y)·cosθ̂ = ρ  (θ̂ 는 지금 풀이로 본 그 점의 경선각 — 세 번 고쳐 푼다)
// 글자가 경선 쪽 한 줄 · 위선 쪽 한 줄에만 있으면(예: 위 변과 왼 변에만 눈금) 회전을 글자만으로 정할 수 없다 —
// 돌린 격자도 같은 글자들을 지난다. 그때는 경도가 커지는 쪽(동쪽)을 가장 가까운 직각 방향으로 본다.
// 반환: 그 회전각(라디안) 또는 null(글자만으로 정해진다)
function _cgRotPrior(labs) {
    const line = arr => {
        if (arr.length < 3) return true;
        let mu = 0, mv = 0; arr.forEach(q => { mu += q.u; mv += q.v2; }); mu /= arr.length; mv /= arr.length;
        let a = 0, b = 0, c = 0; arr.forEach(q => { const du = q.u - mu, dv = q.v2 - mv; a += du * du; b += du * dv; c += dv * dv; });
        const tr = a + c, det = a * c - b * b, l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
        return Math.sqrt(Math.max(0, l2) / arr.length) < 0.004;          // 줄에서 벗어남 0.4% 아래(A4 에서 3pt쯤)
    };
    const lon = labs.filter(q => q.axis === 'lon'), lat = labs.filter(q => q.axis === 'lat');
    if (!(line(lon) && line(lat))) return null;
    // 동쪽 방향: 경선 글자가 둘 이상이면 경도가 커지는 쪽, 아니면 위선 글자에서 위도가 커지는 쪽(북)을 90° 돌린 쪽
    let du = 0, dv = 0;
    const dir = (arr, k) => { for (let i = 0; i < arr.length; i++) for (let j = 0; j < arr.length; j++) { const d = arr[j].val - arr[i].val; if (d > 0) { du += k[0](arr[j], arr[i]) * d; dv += k[1](arr[j], arr[i]) * d; } } };
    if (new Set(lon.map(q => q.val)).size >= 2) dir(lon, [(p, q) => p.u - q.u, (p, q) => p.v2 - q.v2]);
    else dir(lat, [(p, q) => p.v2 - q.v2, (p, q) => -(p.u - q.u)]);
    if (!du && !dv) return 0;
    const phi = Math.round(Math.atan2(dv, du) / (Math.PI / 2)) * (Math.PI / 2);   // 쪽에서 동쪽이 가리키는 각(직각 단위)
    return -phi;
}
function _cgFit(L, labs) {
    let P = null;
    const rot = _cgRotPrior(labs);
    for (let it = 0; it < 4; it++) {
        const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], B = [0, 0, 0, 0];
        for (const q of labs) {
            let row, rhs;
            if (q.axis === 'lon') {
                const th = L.th(q.val), c = Math.cos(th), s = Math.sin(th);
                row = [q.u * c + q.v2 * s, -q.v2 * c + q.u * s, c, s]; rhs = L.rho0 * s;
            } else {
                let th = 0;
                if (P) { const X = P[0] * q.u - P[1] * q.v2 + P[2], Y = P[1] * q.u + P[0] * q.v2 + P[3]; th = Math.atan2(X, L.rho0 - Y); }
                const c = Math.cos(th), s = Math.sin(th);
                // X·s − Y·c = ρ − ρ0·c
                row = [q.u * s - q.v2 * c, -q.v2 * s - q.u * c, s, -c]; rhs = L.rho(q.val) - L.rho0 * c;
            }
            for (let i = 0; i < 4; i++) { B[i] += row[i] * rhs; for (let j = 0; j < 4; j++) A[i][j] += row[i] * row[j]; }
        }
        if (rot != null) {
            // a·sinθ − b·cosθ = 0 (회전을 θ 로) — 글자 식보다 훨씬 무겁게
            const w = 1e4, row = [Math.sin(rot) * w, -Math.cos(rot) * w, 0, 0];
            for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) A[i][j] += row[i] * row[j];
        }
        const sol = _cgSolve(A, B);
        if (!sol) return null;
        P = sol;
    }
    return P;
}
// 글자 하나가 풀이에서 얼마나 벗어났나(정규화 쪽 단위) — 그 글자 자리에서 해당 경선/위선까지의 거리
function _cgResid(L, P, q) {
    const s = Math.hypot(P[0], P[1]);
    const X = P[0] * q.u - P[1] * q.v2 + P[2], Y = P[1] * q.u + P[0] * q.v2 + P[3];
    if (q.axis === 'lon') {
        const th = L.th(q.val);
        return Math.abs(X * Math.cos(th) - (L.rho0 - Y) * Math.sin(th)) / s;
    }
    return Math.abs(Math.hypot(X, L.rho0 - Y) - L.rho(q.val)) / s;
}
function _cgEnough(labs) {
    const lon = new Set(labs.filter(q => q.axis === 'lon').map(q => q.val.toFixed(5)));
    const lat = new Set(labs.filter(q => q.axis === 'lat').map(q => q.val.toFixed(5)));
    return labs.length >= CHARTGEO_MIN_LABELS && lon.size >= 1 && lat.size >= 1 && (lon.size >= 2 || lat.size >= 2) && lon.size + lat.size >= 3;
}

// 글자 무리 하나를 푼다.
//  ① 글자 4개씩 골라 풀어 보고 가장 많은 글자와 맞는 풀이를 고른다(합의 — 다른 그림의 눈금이 섞여도 휩쓸리지 않는다)
//  ② 그 글자들로 다시 풀고, 가장 어긋난 글자를 하나씩 빼며 다시 푼다(어긋남이 3pt 아래가 될 때까지)
//   반환 { L, P, labs(남은 글자), out(뺀 글자), rms(pt) } 또는 null
function _cgSolveLabs(labs, S, opts) {
    const latV = labs.filter(q => q.axis === 'lat').map(q => q.val);
    const lonV = labs.filter(q => q.axis === 'lon').map(q => q.val);
    const mid = a => (Math.min(...a) + Math.max(...a)) / 2;
    const L = _cgLcc(latV.length ? mid(latV) : (opts.lat0 || 37), lonV.length ? mid(lonV) : (opts.lon0 || 127));
    const resOf = (P, arr) => arr.map(q => _cgResid(L, P, q) * S);
    const out = [];
    // ① 합의 — 글자가 적으면 모든 4개 묶음, 많으면 정해진 순서의 무작위 묶음 600개
    const n = labs.length;
    if (n > 4) {
        let best = null, seed = 12345;
        const rnd = k => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
        const tryIdx = ix => {
            const sub = ix.map(i => labs[i]);
            if (!_cgEnough(sub)) return;
            const P = _cgFit(L, sub); if (!P) return;
            const r = resOf(P, labs);
            const ok = labs.filter((_, i) => r[i] <= CHARTGEO_MAX_RMS_PT + 1);
            const inl = ok.length;
            // 경선 · 위선 모두 두 값 이상을 지나는 풀이를 먼저 친다(한 줄 글자 + 아무 글자 하나는 무엇이든 맞는다)
            const full = new Set(ok.filter(q => q.axis === 'lon').map(q => q.val)).size >= 2
                      && new Set(ok.filter(q => q.axis === 'lat').map(q => q.val)).size >= 2 ? 1 : 0;
            const se = r.reduce((s, x) => s + Math.min(x, 10) ** 2, 0);
            if (!best || full > best.full || (full === best.full && (inl > best.inl || (inl === best.inl && se < best.se)))) best = { full, inl, se, r };
        };
        if (n <= 14) {
            for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) tryIdx([a, b, c, d]);
        } else {
            for (let k = 0; k < 600; k++) {
                const ix = new Set(); while (ix.size < 4) ix.add(rnd(n));
                tryIdx([...ix]);
            }
        }
        if (!best) return null;
        const keep = [];
        labs.forEach((q, i) => (best.r[i] <= CHARTGEO_MAX_RMS_PT + 1 ? keep : out).push(q));
        labs = keep;
        if (!_cgEnough(labs)) return null;
    }
    // ② 다듬기
    let P = null, res = [];
    for (let k = 0; k < 60; k++) {
        P = _cgFit(L, labs);
        if (!P) return null;
        res = resOf(P, labs);
        const sorted = res.slice().sort((a, b) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)];
        let wi = 0; res.forEach((r, i) => { if (r > res[wi]) wi = i; });
        if (res[wi] <= Math.max(CHARTGEO_MAX_RMS_PT, 4 * med)) break;
        const rest = labs.filter((_, i) => i !== wi);
        if (!_cgEnough(rest)) break;
        out.push(labs[wi]);
        labs = rest;
    }
    const rms = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / res.length);
    if (!(rms <= CHARTGEO_MAX_RMS_PT) || !_cgEnough(labs)) return null;
    return { L, P, labs, out, rms };
}
// 글자 자리의 테두리(쪽 비율 · fy 아래쪽 +). widen: 한쪽 변에만 글자가 있으면 그 방향은 쪽 끝까지
function _cgBox(labs, W, H, widen) {
    const us = labs.map(q => q.u0), vs = labs.map(q => q.v0);
    let x0 = Math.min(...us) / W, x1 = Math.max(...us) / W, y0 = 1 - Math.max(...vs) / H, y1 = 1 - Math.min(...vs) / H;
    if (widen && x1 - x0 < 0.25) { x0 = 0; x1 = 1; }
    if (widen && y1 - y0 < 0.25) { y0 = 0; y1 = 1; }
    return { x0, y0, x1, y1 };
}

// ── 한 쪽의 글자(pdf.js getTextContent 결과)와 쪽 크기로 자동 위치 맞춤 ──
//   vp: pdf.js 의 page.getViewport({scale:1}) (회전 · 잘라낸 상자 반영)
//   반환: 맞춤 { ok:true, … } 또는 { ok:false, why:'nts'|'notext'|'nogrid'|'fit'|'check' }
function chartGeoSolve(tc, vp, opts) {
    opts = opts || {};
    const items = (tc && tc.items) || [];
    const W = vp.width, H = vp.height;
    if (!items.some(it => (it.str || '').trim())) return { ok: false, why: 'notext' };
    const runs = _cgRuns(items);
    const all = runs.map(r => r.s.toUpperCase()).join(' ');
    // 축척 없음(NOT TO SCALE) 그림이 낀 쪽 — 눈금이 넉넉하고 아주 잘 맞을 때만 쓴다(아래)
    const nts = /NOT\s*TO\s*SCALE/.test(all);
    // 쪽(뷰포트) 좌표로 — 회전한 쪽도 화면에 보이는 그대로. u 오른쪽 +, v 위쪽 +
    const toUV = (x, y) => { const p = vp.convertToViewportPoint(x, y); return { u: p[0], v: H - p[1] }; };
    const toks = [];
    runs.forEach(r => {
        const p = _cgParse(r.s); if (!p) return;
        const q = toUV(r.cx, r.cy);
        toks.push(Object.assign(p, q, { h: r.h, s: r.s }));
    });
    // 픽스 좌표 짝(위도 · 경도 글자가 위아래나 한 줄로 붙어 있음) — 눈금이 아니다. 나중에 확인용으로 쓴다.
    const pairOf = new Map(), pairs = [];
    toks.forEach((a, i) => {
        if (a.axis !== 'lat' || pairOf.has(i)) return;
        let best = -1, bd = 1e9;
        toks.forEach((b, j) => {
            if (b.axis !== 'lon' || pairOf.has(j)) return;
            const du = Math.abs(a.u - b.u), dv = Math.abs(a.v - b.v), hh = Math.max(a.h, b.h);
            const stacked = du < 4 * hh && dv < 2.2 * hh;                 // 위도 아래 경도
            const row = dv < 0.6 * hh && du < 25 * hh;                     // 표의 한 줄
            const d = Math.hypot(du, dv);
            if ((stacked || row) && d < bd) { bd = d; best = j; }
        });
        if (best >= 0) {
            const b = toks[best];
            // 둘 다 눈금다운 둥근 값이면 모서리의 눈금 두 개일 수 있다 — 짝으로 묶지 않는다
            if (_cgRound(a) && _cgRound(b)) return;
            pairOf.set(i, best); pairOf.set(best, i);
            pairs.push({ lat: a.val, lon: b.val, u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 });
        }
    });
    let labs = toks.filter((q, i) => !pairOf.has(i) && _cgRound(q));
    // 값이 무리에서 크게 벗어난 글자(자편차 등편각선 '8°W' 등)는 눈금이 아니다
    ['lat', 'lon'].forEach(ax => {
        const v = labs.filter(q => q.axis === ax).map(q => q.val).sort((a, b) => a - b);
        if (!v.length) return;
        const med = v[v.length >> 1];
        labs = labs.filter(q => q.axis !== ax || Math.abs(q.val - med) <= 15);
    });
    if (!_cgEnough(labs)) return { ok: false, why: 'nogrid', labels: labs.length };

    // 숫자 다루기 쉽게 쪽 좌표를 가운데 0 · 크기 1 로
    const S = Math.max(W, H), uc = W / 2, vc = H / 2;
    labs = labs.map(q => Object.assign({}, q, { u0: q.u, v0: q.v, u: (q.u - uc) / S, v2: (q.v - vc) / S }));
    const m = _cgSolveLabs(labs, S, opts);
    if (!m) return { ok: false, why: 'fit', labels: labs.length };
    const { L, P, rms } = m;
    labs = m.labs;

    // 축척(쪽 1pt 가 땅에서 몇 m) — 투영 평면 단위는 지구 반지름(6371km)
    const mPerPt = Math.hypot(P[0], P[1]) / S * 6371008.8;
    if (!(mPerPt > 0.5 && mPerPt < 5000)) return { ok: false, why: 'fit', mPerPt };

    const g = { ok: true, L, P, S, uc, vc, W, H, n: labs.length, rmsPt: rms, mPerPt };
    // 눈금이 넉넉한가 — 경선 · 위선 모두 두 값 이상 · 글자 6개 이상
    const nLon = new Set(labs.filter(q => q.axis === 'lon').map(q => q.val.toFixed(5))).size;
    const nLat = new Set(labs.filter(q => q.axis === 'lat').map(q => q.val.toFixed(5))).size;
    g.strong = nLon >= 2 && nLat >= 2 && labs.length >= 6 && _cgRotPrior(labs) == null;
    g.rotDeg = Math.round(Math.atan2(P[1], P[0]) * 1800 / Math.PI) / 10;
    if (nts && !opts.noNts && !(g.strong && rms <= 1.5)) return { ok: false, why: 'nts' };
    g.nts = nts;
    // 눈금 글자들이 둘러싼 테두리 = 평면도 범위(쪽 비율). 한쪽 변에만 글자가 있으면 그 방향은 쪽 끝까지.
    g.box = _cgBox(labs, W, H, true);
    // 빠진 글자끼리 따로 맞는 눈금을 이루면 그것은 평면도 안의 확대도(예: ENR 'ENLARGED CHART OF SEOUL AREA')다.
    // 그 자리는 축척 · 자리가 달라 항공기를 그리지 않는다(구멍).
    g.holes = [];
    let rest = m.out;
    for (let k = 0; k < 3 && _cgEnough(rest); k++) {
        const m2 = _cgSolveLabs(rest, S, {});
        if (!m2) break;
        const n2Lon = new Set(m2.labs.filter(q => q.axis === 'lon').map(q => q.val.toFixed(5))).size;
        const n2Lat = new Set(m2.labs.filter(q => q.axis === 'lat').map(q => q.val.toFixed(5))).size;
        if (n2Lon >= 2 && n2Lat >= 2) {
            const b = _cgBox(m2.labs, W, H, false);
            // 글자는 확대도 테두리의 두 변쯤에만 붙는다 — 넉넉히 넓혀 잡는다(평면도 밖으로는 넘기지 않는다)
            const ex = Math.max(0.04, (b.x1 - b.x0) * 0.25), ey = Math.max(0.04, (b.y1 - b.y0) * 0.25);
            g.holes.push({ x0: Math.max(g.box.x0, b.x0 - ex), x1: Math.min(g.box.x1, b.x1 + ex),
                           y0: Math.max(g.box.y0, b.y0 - ey), y1: Math.min(g.box.y1, b.y1 + ey) });
        }
        rest = m2.out;
    }
    g.errM = Math.round(Math.hypot(rms, CHARTGEO_LABEL_PT) * mPerPt);

    // 같은 쪽에 적힌 픽스 좌표가 그 글자 곁(70pt 안)에 오는가 — 눈금이 넉넉하지 않을 때, 둘 이상인데 대부분 멀면 잘못 푼 것이다.
    // (눈금이 넉넉하면 묻지 않는다 — 비행장 차트의 활주로 시단 좌표표처럼 평면도 안의 표는 원래 멀다)
    const inBox = pairs.map(p => {
        const f = chartGeoToFrac(g, p.lat, p.lon);
        return f && f.inside ? Math.hypot(f.fx * W - p.u, (1 - f.fy) * H - p.v) : null;
    }).filter(d => d != null);
    g.checks = inBox.length;
    g.checkFar = inBox.filter(d => d > 70).length;
    if (!opts.noCheck && !g.strong && inBox.length >= 2 && g.checkFar > inBox.length / 2) return { ok: false, why: 'check', checks: inBox.length, far: g.checkFar };
    return g;
}

// 위경도 → 쪽 비율(fx 오른쪽, fy 아래쪽 0~1) · 평면도 안인가
function chartGeoToFrac(g, lat, lon) {
    if (!g || !g.ok) return null;
    const { X, Y } = _cgFwd(g.L, lat, lon);
    const [a, b, c, d] = g.P, det = a * a + b * b;
    const u = (a * (X - c) + b * (Y - d)) / det, v = (-b * (X - c) + a * (Y - d)) / det;
    const fx = (u * g.S + g.uc) / g.W, fy = 1 - (v * g.S + g.vc) / g.H;
    if (!isFinite(fx) || !isFinite(fy)) return null;
    const B = g.box, inR = r => fx >= r.x0 && fx <= r.x1 && fy >= r.y0 && fy <= r.y1;
    const hole = (g.holes || []).some(inR);
    return { fx, fy, inside: inR(B) && !hole, hole };
}

// 쪽 위에서 진북이 가리키는 방향(화면 시계방향 각도, 0 = 위) — 돌아간 차트에서 항공기 기호를 바로 세우려고
function chartGeoNorthDeg(toFrac, lat, lon, W, H) {
    const a = toFrac(lat, lon), b = toFrac(lat + 0.01, lon);
    if (!a || !b) return 0;
    const dx = (b.fx - a.fx) * W, dy = (b.fy - a.fy) * H;
    return Math.atan2(dx, -dy) * 180 / Math.PI;
}

// ── 열어 둔 차트의 쪽마다 맞춤을 한 번만 푼다 ──
const _pdfGeoCache = new Map();    // 쪽 번호 → 맞춤 결과(문서를 닫으면 비운다)
let _pdfGeo = null;                // 지금 쪽의 맞춤(없으면 null)
async function _pdfAutoGeo(pageNum) {
    if (!_pdfDoc) return null;
    const doc = _pdfDoc;
    if (_pdfGeoCache.has(pageNum)) return _pdfGeoCache.get(pageNum);
    let g;
    try {
        const pg = await doc.getPage(pageNum);
        const vp = pg.getViewport({ scale: 1 });
        const tc = await pg.getTextContent();
        const icao = (_pdfChartKey || '').split('|')[0];
        const ap = (typeof APT_LATLNG !== 'undefined') ? APT_LATLNG[icao] : null;
        g = chartGeoSolve(tc, vp, ap ? { lat0: ap[0], lon0: ap[1] } : {});
    } catch (e) { g = { ok: false, why: 'error' }; }
    if (doc !== _pdfDoc) return null;   // 그새 다른 차트를 열었다
    g.page = pageNum;
    _pdfGeoCache.set(pageNum, g);
    return g;
}
// 쪽을 그린 뒤 부른다 — 지금 쪽의 맞춤을 구해 항공기 기호와 알림 띠를 고친다
async function _pdfGeoRefresh() {
    const pn = _pdfCurPage;
    if (_pdfChartKey && !_pdfCalActive) _pdfCalibration = _loadChartCalib(_pdfChartKey, pn);   // 이 쪽에서 직접 맞춘 것
    const c = _pdfGeoCache.get(pn);
    _pdfGeo = c && c.ok ? c : null; _pdfGeoInfo = c || null;
    _pdfUpdateAcMarker();
    const g = await _pdfAutoGeo(pn);
    if (pn !== _pdfCurPage) return;
    _pdfGeo = g && g.ok ? g : null;
    _pdfGeoInfo = g;
    _pdfUpdateAcMarker();
}
let _pdfGeoInfo = null;            // 지금 쪽의 맞춤 결과(실패 까닭 포함) — 알림 띠에 쓴다
function _pdfGeoReset() { _pdfGeoCache.clear(); _pdfGeo = null; _pdfGeoInfo = null; }

// 지금 쪽에 쓸 위치 맞춤 — 이 쪽에서 직접 맞춘 것 > 자동 맞춤 > (쪽을 모르는) 예전 직접 맞춤
function _pdfActiveGeo() {
    const cal = _pdfCalibration;
    if (cal && cal.fit && cal.page != null && cal.page === _pdfCurPage) return { kind: 'manual', cal };
    if (_pdfGeo && _pdfGeo.page === _pdfCurPage) return { kind: 'auto', g: _pdfGeo };
    if (cal && cal.fit && cal.page == null) return { kind: 'manual', cal };
    return null;
}
