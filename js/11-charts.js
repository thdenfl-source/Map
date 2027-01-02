// ─────────────────────────────────────────────────────────────
// 11-charts.js — AIRAC 차트 목록 · 받기 · ZIP 읽기
// 이어서 11-chartcal(위치 보정 · 좌표 읽기) · 11-chartview(PDF 보기 · CHARTS 화면) 차례로 읽힌다.
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// CHARTS — AIRAC 차트 관리 기능
// ══════════════════════════════════════════════════════
let localPdfKeys = new Set();
let importProgress = null;

const chartCatColors = {
    AD: '#29b6f6', SID: '#4caf50', STAR: '#ff9800', IAP: '#e91e63', TEXT: '#9c27b0', ENR: '#26c6da', GEN: '#ffa726'
};

// 특정 공항에 속하지 않는 섹션(항로/일반)용 가상 그룹 코드
const ENROUTE_GROUP = 'ENRT';
const GENERAL_GROUP = 'GENL';
// 가상 그룹 표시 정보 (목록 상단에 별도 표시)
const SECTION_GROUPS = {
    [ENROUTE_GROUP]: { label: '🗺 ENROUTE', sub: '항로 차트', color: '#26c6da', name: 'ENROUTE (항로)', order: 0 },
    [GENERAL_GROUP]: { label: '📖 GENERAL', sub: '일반(GEN)',  color: '#ffa726', name: 'GENERAL (일반)', order: 1 },
};

const sectionTypes = [
    { cat: 'SID',  num: 'SID',  name: 'SID (표준 출발 절차)' },
    { cat: 'STAR', num: 'STAR', name: 'STAR (표준 도착 절차)' },
    { cat: 'IAP',  num: 'IAP',  name: 'IAP (계기 접근 절차)' },
    { cat: 'TEXT', num: 'HTML', name: 'AERODROME INFO (eAIP)' },
];

function isSectionLink(c) {
    return sectionTypes.some(st => st.num === c.chartNum);
}

const airportSpecificCharts = {
    RKSI: [
        { cat: 'AD',  num: '2-1',  name: 'AD CHART' },
        { cat: 'AD',  num: '2-18', name: 'AD OBSTACLE CHART TYPE B' },
        { cat: 'SID', num: '2-27', name: 'AREA CHART_DEP' },
        { cat: 'IAP', num: '2-51', name: 'INSTR APCH CHART' },
        { cat: 'IAP', num: '2-71', name: 'VISUAL APCH CHART' },
    ],
    RKSS: [
        { cat: 'AD',  num: '2-3',  name: 'AIRCRAFT PARKING DOCKING CHART' },
        { cat: 'AD',  num: '2-5',  name: 'AD GROUND MOVEMENT CHART' },
        { cat: 'AD',  num: '2-7',  name: 'AD OBSTACLE CHART TYPE A' },
        { cat: 'IAP', num: '2-29', name: 'INSTR APCH CHART' },
    ],
    RKPC: [
        { cat: 'AD',  num: '2-3',  name: 'AIRCRAFT PARKING DOCKING CHART' },
        { cat: 'IAP', num: '2-22', name: 'INSTR APCH CHART' },
    ],
    RKPK: [
        { cat: 'SID', num: '2-13', name: 'SID' },
        { cat: 'IAP', num: '2-25', name: 'INSTR APCH CHART' },
    ],
    RKTN: [
        { cat: 'AD',  num: '2-5',  name: 'AD OBSTACLE CHART TYPE A' },
    ],
    RKTU: [
        { cat: 'AD',  num: '2-9',  name: 'AD OBSTACLE CHART TYPE B' },
        { cat: 'IAP', num: '2-17', name: 'INSTR APCH CHART' },
    ],
    RKJB: [
        { cat: 'AD',  num: '2-5',  name: 'AD OBSTACLE CHART TYPE A' },
        { cat: 'AD',  num: '2-6',  name: 'AD OBSTACLE CHART TYPE B' },
        { cat: 'IAP', num: '2-13', name: 'INSTR APCH CHART' },
    ],
    RKJJ: [
        { cat: 'AD',  num: '2-10', name: 'AREA CHART' },
        { cat: 'SID', num: '2-11', name: 'SID' },
        { cat: 'IAP', num: '2-15', name: 'INSTR APCH CHART' },
    ],
    RKNY: [
        { cat: 'AD',  num: '2-2',  name: 'AIRCRAFT PARKING DOCKING CHART' },
        { cat: 'AD',  num: '2-6',  name: 'AD OBSTACLE CHART TYPE B' },
    ],
    RKTL: [
        { cat: 'AD',  num: '2-3',  name: 'AIRCRAFT PARKING DOCKING CHART' },
        { cat: 'IAP', num: '2-18', name: 'INSTR APCH CHART' },
    ],
    RKPD: [
        { cat: 'IAP', num: '2-13', name: 'INSTR APCH CHART' },
    ],
    RKSM: [
        { cat: 'IAP', num: '2-11', name: 'INSTR APCH CHART' },
    ],
};

function inferChartCat(c) {
    if (c.cat) return c.cat;
    const name = (c.chartName || '').toUpperCase();
    if (c.chartNum === 'HTML' || c.chartNum === 'TEXT') return 'TEXT';
    if (name.includes('VISUAL') || name.includes('APCH') || name.includes('ILS') || name.includes('VOR')) return 'IAP';
    if (name.includes('STAR') || name.includes('ARR')) return 'STAR';
    if (name.includes('SID') || name.includes('DEP')) return 'SID';
    return 'AD';
}

const chartAirportList = [
    { icao: 'RKSI', name: '인천국제', nameEn: 'Incheon Intl', cat: 'INT' },
    { icao: 'RKSS', name: '김포국제', nameEn: 'Gimpo Intl', cat: 'INT' },
    { icao: 'RKPC', name: '제주국제', nameEn: 'Jeju Intl', cat: 'INT' },
    { icao: 'RKPK', name: '김해국제', nameEn: 'Gimhae Intl', cat: 'INT' },
    { icao: 'RKTN', name: '대구국제', nameEn: 'Daegu Intl', cat: 'INT' },
    { icao: 'RKTU', name: '청주국제', nameEn: 'Cheongju Intl', cat: 'INT' },
    { icao: 'RKJB', name: '무안국제', nameEn: 'Muan Intl', cat: 'INT' },
    { icao: 'RKNY', name: '양양국제', nameEn: 'Yangyang Intl', cat: 'INT' },
    { icao: 'RKTF', name: '사천', nameEn: 'Sacheon', cat: 'DOM' },
    { icao: 'RKJJ', name: '광주', nameEn: 'Gwangju', cat: 'DOM' },
    { icao: 'RKTH', name: '포항경주', nameEn: 'Pohang', cat: 'DOM' },
    { icao: 'RKJY', name: '여수', nameEn: 'Yeosu', cat: 'DOM' },
    { icao: 'RKPU', name: '울산', nameEn: 'Ulsan', cat: 'DOM' },
    { icao: 'RKTL', name: '울진', nameEn: 'Uljin', cat: 'DOM' },
    { icao: 'RKPD', name: '정석(제주)', nameEn: 'Jeongseok', cat: 'DOM' },
    { icao: 'RKNN', name: '강릉', nameEn: 'Gangneung', cat: 'MIL' },
    { icao: 'RKJK', name: '군산', nameEn: 'Gunsan', cat: 'MIL' },
    { icao: 'RKNW', name: '원주', nameEn: 'Wonju', cat: 'MIL' },
    { icao: 'RKSO', name: '오산', nameEn: 'Osan AB', cat: 'MIL' },
    { icao: 'RKSM', name: '서울', nameEn: 'Seoul AB', cat: 'MIL' },
    { icao: 'RKSG', name: '평택', nameEn: 'Pyeongtaek', cat: 'MIL' },
    { icao: 'RKPS', name: '진해', nameEn: 'Jinhae', cat: 'MIL' },
];

// --- Charts Functions ---
function loadSavedCharts() {
    try {
        const raw = appStore.get('savedCharts', []);
        let dirty = false;
        raw.forEach(c => {
            if (c.url && c.url.startsWith('http://')) { c.url = c.url.replace('http://', 'https://'); dirty = true; }
        });
        if (!appStore.str('verifyFix_v1')) {
            raw.forEach(c => {
                if (c.status === 'verified' && !isSectionLink(c)) { c.status = 'unverified'; delete c.verifiedAt; dirty = true; }
            });
            appStore.setStr('verifyFix_v1', '1');
        }
        const seen = new Set();
        const deduped = [];
        raw.forEach(c => {
            const key = `${c.icao}|${c.chartNum}|${c.airac}`;
            if (!seen.has(key)) { seen.add(key); deduped.push(c); } else { dirty = true; }
        });
        if (dirty) appStore.setStr('savedCharts', JSON.stringify(deduped));
        return deduped;
    } catch(e) { return []; }
}

function openAimPackage() {
    uiOpenExternal('https://aim.koca.go.kr/eaipPub/Package/history-en-GB.html?language=ko_KR');
}

function buildChartPdfUrl(airacStart, icao, num, name) {
    return `https://aim.koca.go.kr/eaipPub/Package/${airacStart}-AIRAC/pdf/AD/${icao}/(${num})%20${name.replace(/ /g, '%20')}.pdf`;
}

// --- IndexedDB PDF Storage ---
let _idb = null;
function openIDB() {
    if (_idb) return Promise.resolve(_idb);
    return new Promise((res, rej) => {
        const req = indexedDB.open(appDbName('CduCharts'), 1);
        req.onupgradeneeded = e => e.target.result.createObjectStore('pdfs');
        req.onsuccess = e => { _idb = idbWatch(e.target.result, () => { _idb = null; }); res(_idb); };
        req.onerror = e => rej(e.target.error);
    });
}
async function idbPut(key, blob) {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction('pdfs', 'readwrite');
        tx.objectStore('pdfs').put(blob, key);
        tx.oncomplete = res; tx.onerror = e => rej(e.target.error); tx.onabort = () => rej(tx.error || new Error('저장 중단(저장 공간)'));
    });
}
// 연결을 닫아 iOS WebKit이 버퍼링한 blob 쓰기를 디스크로 flush하고 메모리를
// 회수하도록 유도한다(대량 저장 중 60% 부근 리셋 방지 핵심).
function idbClose() {
    if (_idb) { try { _idb.close(); } catch(e) { _swallow(e); } _idb = null; }
}
async function idbGet(key) {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction('pdfs', 'readonly');
        const req = tx.objectStore('pdfs').get(key);
        req.onsuccess = e => res(e.target.result || null);
        req.onerror = e => rej(e.target.error);
    });
}
async function idbDeleteByPrefix(prefix) {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction('pdfs', 'readwrite');
        const store = tx.objectStore('pdfs');
        store.getAllKeys().onsuccess = e => {
            e.target.result.filter(k => k.startsWith(prefix)).forEach(k => store.delete(k));
        };
        tx.oncomplete = res; tx.onerror = e => rej(e.target.error); tx.onabort = () => rej(tx.error || new Error('저장 중단(저장 공간)'));
    });
}
async function idbGetAllKeys() {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction('pdfs', 'readonly');
        const req = tx.objectStore('pdfs').getAllKeys();
        req.onsuccess = e => res(e.target.result);
        req.onerror = e => rej(e.target.error);
    });
}
async function refreshLocalPdfKeys() {
    try { const keys = await idbGetAllKeys(); localPdfKeys = new Set(keys); } catch(e) { localPdfKeys = new Set(); }
    renderCduContent();
}

// --- ZIP Import ---
function triggerZipImport() {
    document.getElementById('zipFileInput').click();
}

// 압축 해제된 폴더 가져오기 (메모리 절약 — JSZip 미사용)
function triggerFolderImport() {
    // 매번 새 input을 생성해 webkitdirectory를 프로퍼티로 설정
    // (정적 HTML 속성은 일부 브라우저에서 폴더 선택이 열리지 않는 문제가 있음)
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.style.display = 'none';

    // iOS/iPadOS Safari는 webkitdirectory 프로퍼티는 있으나 실제 폴더 선택이
    // 동작하지 않는다(파일 앱에 '열기' 메뉴가 없음). → 다중 파일 선택으로 처리.
    const isIOS = uiIsIOS();
    let folderSupported = false;
    if (!isIOS) {
        try {
            inp.webkitdirectory = true;
            inp.directory = true;
            folderSupported = ('webkitdirectory' in inp);
        } catch(e) { _swallow(e); }
    }

    if (!folderSupported) {
        // 폴더 선택 미지원(iPad/모바일) → 여러 PDF 파일 선택으로 대체
        inp.multiple = true;
        inp.accept = 'application/pdf,.pdf';
        if (isIOS) {
            uiAlert('아이패드/아이폰에서는 폴더 자체를 선택할 수 없습니다.\n\n파일 앱에서 압축을 푼 폴더로 들어간 뒤,\n그 안의 PDF들을 모두 선택해 주세요.\n(전체 선택: 우측 상단 ⋯ → 선택 → 모두 선택)');
        } else {
            uiAlert('이 브라우저는 폴더 선택을 지원하지 않습니다.\n압축을 푼 폴더 안의 PDF 파일들을 직접 여러 개 선택해 주세요.');
        }
    }

    inp.addEventListener('change', () => {
        handleFolderImport(inp);
        if (inp.parentNode) inp.parentNode.removeChild(inp);
    });
    document.body.appendChild(inp);
    inp.click();
}

// 이미 저장된 항목이 macOS AppleDouble(._) 등 오류 메타데이터인지 판별
function _isJunkChart(c) {
    const num = (c.chartNum || '').trim();
    const name = (c.chartName || '').trim();
    return /^\._/.test(num) || /^\._/.test(name) ||
           /^\(\._/.test(num) || /^\(\._/.test(name) ||
           /\._[A-Z0-9-]*-?TEXT/i.test(name);
}

// 파일 경로/이름에서 ICAO·차트번호·차트명 추출 (ZIP/폴더 공용)
// hintIcao: 경로에서 ICAO를 못 찾을 때(iOS 다중 파일 선택 등) 사용할 후보
function _parseChartPath(path, hintIcao) {
    if (!/\.pdf$/i.test(path)) return null;
    const baseName = path.split(/[\/\\]/).pop();
    // macOS 압축 해제 시 생기는 AppleDouble 메타데이터(._파일명, __MACOSX) 제외
    if (/^\._/.test(baseName) || /(^|[\/\\])__MACOSX([\/\\]|$)/.test(path)) return null;
    const fnUpper = baseName.toUpperCase();
    let icao = null, cat;
    const icaoM = path.match(/AD[\/\\]([A-Z]{4})[\/\\]/i);
    if (icaoM) {
        icao = icaoM[1].toUpperCase();
    } else if (/(^|[\/\\])ENR([\/\\]|[\s._-])/i.test(path) || /^\(?\s*ENR\b/.test(fnUpper)) {
        // Enroute(항로) 차트 — 특정 공항에 속하지 않음
        icao = ENROUTE_GROUP; cat = 'ENR';
    } else if (/(^|[\/\\])GEN([\/\\]|[\s._-])/i.test(path) || /^\(?\s*GEN\b/.test(fnUpper)) {
        // General(일반) 섹션 — 특정 공항에 속하지 않음
        icao = GENERAL_GROUP; cat = 'GEN';
    } else {
        // 경로에 폴더 구조가 없으면(iOS 등) 파일명에서 ICAO 토큰 탐색
        const tok = fnUpper.match(/\b([RZ][A-Z]{3})\b/); // 한국/동아시아 ICAO (RK**, ZK**)
        if (tok) icao = tok[1];
        else if (hintIcao) icao = hintIcao.toUpperCase();
        else return null;
    }
    const filename = path.split(/[\/\\]/).pop().replace(/\.pdf$/i, '').trim();
    const pm = filename.match(/^\(([^)]+)\)\s*(.*)/);
    let num, chartName;
    if (pm && pm[2]) { num = pm[1].trim(); chartName = pm[2].trim(); }
    else if (pm)     { num = pm[1].trim(); chartName = filename; }
    else {
        const anyNum = filename.match(/^(\d[\d\-A-Z.]*)\s+(.*)/i);
        if (anyNum)  { num = anyNum[1].trim(); chartName = anyNum[2].trim(); }
        else {
            // ENR 6-1 / GEN 3.2 형태 등: 앞쪽 식별자 토큰을 번호로
            const secNum = filename.match(/^((?:ENR|GEN)[\s\d.\-]*)\s*(.*)/i);
            if (secNum && secNum[2]) { num = secNum[1].trim(); chartName = secNum[2].trim(); }
            else { num = filename.slice(0, 12); chartName = filename; }
        }
    }
    if (!cat && /^TEXT$/i.test(num)) cat = 'TEXT';   // 비행장 글(AD 2 TEXT) — '(TEXT) AD 2 TEXT.pdf'(차트 갱신 · 수집기)
    return { icao, num, chartName, cat };
}

function catFromChartName(name) {
    const n = name.toUpperCase();
    if (n.includes('INSTR APCH') || n.includes('VISUAL APCH') || n.includes('ILS') || n.includes('VOR') || n.includes('NDB')) return 'IAP';
    if (n.includes('STAR') || n.includes('ARR')) return 'STAR';
    if (n.includes('SID') || n.includes('AREA CHART_DEP') || n.includes('DEP')) return 'SID';
    return 'AD';
}

function getSafeAiracInfo() {
    const airac = getAiracInfo_charts();
    if (airac.daysLeft >= 26) {
        const ref = new Date(2024, 0, 25);
        const dayMs = 86400000;
        const offset = Math.floor((new Date() - ref) / (28 * dayMs)) - 1;
        const n1 = offset + 1;
        const yr = 2024 + Math.floor((n1 - 1) / 13);
        const cn = ((n1 - 1) % 13) + 1;
        const id = yr.toString().slice(2) + cn.toString().padStart(2, '0');
        const startDate = new Date(ref.getTime() + offset * 28 * dayMs);
        const startUrl = startDate.toISOString().slice(0, 10);
        return { ...airac, id, startUrl };
    }
    return airac;
}

// ── 스트리밍 ZIP 리더 (저메모리) ─────────────────────────────
// ZIP 전체를 메모리에 올리지 않고, 파일을 조각내(file.slice) 중앙
// 디렉터리만 읽은 뒤 각 항목을 필요할 때 1개씩 슬라이스·해제(inflate)한다.
// → 대용량 AIRAC ZIP도 8GB 이하 기기에서 중단 없이 처리.
async function _zipReadSlice(file, start, len) {
    return new Uint8Array(await file.slice(start, start + len).arrayBuffer());
}
async function _streamZipEntries(file) {
    if (typeof DecompressionStream === 'undefined') throw new Error('DecompressionStream 미지원');
    // ① EOCD(End of Central Directory) 탐색 — 파일 끝 최대 65557바이트
    const tailLen = Math.min(65557, file.size);
    const tail = await _zipReadSlice(file, file.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
        if (tail[i] === 0x50 && tail[i+1] === 0x4b && tail[i+2] === 0x05 && tail[i+3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ZIP 중앙 디렉터리를 찾지 못함');
    const tv = new DataView(tail.buffer, tail.byteOffset);
    const cdSize = tv.getUint32(eocd + 12, true);
    const cdOff  = tv.getUint32(eocd + 16, true);
    if (cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) throw new Error('ZIP64 미지원');   // 폴백 유도
    // ② 중앙 디렉터리(작음) 읽어 항목 메타 파싱
    const cd = await _zipReadSlice(file, cdOff, cdSize);
    const cv = new DataView(cd.buffer, cd.byteOffset);
    const dec = new TextDecoder('utf-8');
    const out = [];
    let p = 0;
    while (p + 46 <= cd.length && cv.getUint32(p, true) === 0x02014b50) {
        const method   = cv.getUint16(p + 10, true);
        const compSize = cv.getUint32(p + 20, true);
        const nameLen  = cv.getUint16(p + 28, true);
        const extraLen = cv.getUint16(p + 30, true);
        const cmtLen   = cv.getUint16(p + 32, true);
        const lho      = cv.getUint32(p + 42, true);
        const name     = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
        if (lho !== 0xFFFFFFFF && compSize !== 0xFFFFFFFF && !name.endsWith('/')) {
            out.push({ name, method, compSize, lho });
        }
        p += 46 + nameLen + extraLen + cmtLen;
    }
    return out.map(e => ({
        path: e.name,
        getBuffer: async () => {
            const lh = await _zipReadSlice(file, e.lho, 30);
            const lv = new DataView(lh.buffer, lh.byteOffset);
            const dataStart = e.lho + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
            const comp = await _zipReadSlice(file, dataStart, e.compSize);   // 이 항목만 메모리에
            if (e.method === 0) return comp.buffer;   // stored(무압축)
            const stream = new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            return await new Response(stream).arrayBuffer();
        }
    }));
}

// ZIP 안의 파일 목록을 읽는다 — 저메모리 스트리밍 리더 우선, 실패하면 JSZip 폴백.
// ZIP 파일 가져오기와 저장소 가져오기가 함께 쓴다.
async function _readZipEntries(blob) {
    try {
        return await _streamZipEntries(blob);
    } catch(streamErr) {
        console.warn('스트리밍 ZIP 실패, JSZip 폴백:', streamErr.message);
        try { await appVendor('jszip'); }
        catch (e) { throw new Error('ZIP 파일을 읽을 수 없습니다.\n(' + streamErr.message + ')'); }
        let zip;
        try { zip = await JSZip.loadAsync(blob); }
        catch(e) {
            throw new Error('ZIP 파일을 읽을 수 없습니다.\n파일이 손상되었거나 올바른 ZIP 형식이 아닙니다.\n(' + e.message + ')');
        }
        const out = [];
        zip.forEach((path, entry) => { if (!entry.dir) out.push({ path, getBuffer: () => entry.async('arraybuffer') }); });
        return out;
    }
}

async function handleZipFile(file) {
    if (!file) return;

    importProgress = { phase: 'reading', done: 0, total: 0, found: 0, skipped: 0, error: null };
    renderCduContent();

    try {
        const rawEntries = await _readZipEntries(file);   // 실패하면 예외로 던진다

        // 차트 PDF만 필터링(메모리 절약 — blob 추출 X)
        const entries = [];
        rawEntries.forEach(e => {
            const meta = _parseChartPath(e.path);
            if (meta) entries.push({ getBuffer: e.getBuffer, ...meta });
        });

        if (entries.length === 0) {
            importProgress = null;
            renderCduContent();
            uiAlert('ZIP 파일 안에서 차트 PDF를 찾지 못했습니다.\nAIM Korea에서 받은 AIRAC ZIP 파일인지 확인해 주세요.\n(경로: .../AD/ICAO4/(번호) 차트명.pdf)');
            return;
        }

        await _saveChartEntries(entries);

    } catch(e) {
        console.error('ZIP import error:', e);
        uiAlert('ZIP 가져오기 중 오류가 발생했습니다:\n' + e.message);
        importProgress = null;
    }
    await refreshLocalPdfKeys();
}

// 선택한 파일들에서 그룹 공항코드(ICAO) 탐색
// 우선순위: ① 폴더 경로(AD/ICAO/), ② 모든 파일명의 ICAO 토큰, ③ txt 파일 내용
async function _detectGroupIcao(files) {
    // ① 폴더 경로에서
    for (const f of files) {
        const m = (f.webkitRelativePath || '').match(/AD[\/\\]([A-Z]{4})[\/\\]/i);
        if (m) return m[1].toUpperCase();
    }
    // ② 파일명(확장자 무관)에서 한국/동아시아 ICAO 토큰
    for (const f of files) {
        const name = (f.webkitRelativePath || f.name || '').toUpperCase();
        const m = name.match(/\b([RZ][A-Z]{3})\b/);
        if (m) return m[1];
    }
    // ③ txt 등 텍스트 보조 파일 내용에서 ICAO 탐색 (앞부분만 읽음)
    for (const f of files) {
        if (!/\.(txt|csv|json|xml|cfg|ini)$/i.test(f.name)) continue;
        try {
            const slice = f.slice ? f.slice(0, 65536) : f;
            const txt = (await slice.text()).toUpperCase();
            const m = txt.match(/\b([RZ][A-Z]{3})\b/);
            if (m) return m[1];
        } catch(e) { _swallow(e); }
    }
    return null;
}

// 압축 해제된 폴더에서 차트 가져오기 (JSZip 미사용 — 저메모리 기기용)
async function handleFolderImport(input) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;

    importProgress = { phase: 'reading', done: 0, total: 0, found: 0, skipped: 0, error: null };
    renderCduContent();

    try {
        // 선택한 파일들 중 공항코드 단서 탐색 (txt 등 보조 파일 포함)
        // 1) PDF 외 파일명에서 ICAO 토큰, 2) txt 파일 내용에서 ICAO
        let groupIcao = await _detectGroupIcao(files);

        // 1차 파싱 (경로/파일명에서 ICAO 추출, 없으면 그룹 ICAO 사용)
        const pdfFiles = files.filter(f => /\.pdf$/i.test(f.webkitRelativePath || f.name));
        let entries = [];
        for (const file of pdfFiles) {
            const path = file.webkitRelativePath || file.name;
            const meta = _parseChartPath(path, groupIcao);
            if (meta) entries.push({ getBuffer: () => file.arrayBuffer(), ...meta });
        }

        // 그래도 ICAO를 못 찾았으면 공항코드 입력 요청
        if (entries.length === 0 && pdfFiles.length > 0) {
            const hint = (await uiPrompt(
                'PDF 파일의 공항(ICAO 4코드)을 자동으로 찾지 못했습니다.\n' +
                '선택한 PDF들이 속한 공항코드를 입력해 주세요. (예: RKSI)\n' +
                '※ 한 번에 한 공항 폴더의 파일만 선택해 주세요.', ''
            ) || '').trim().toUpperCase();
            if (/^[A-Z]{4}$/.test(hint)) {
                for (const file of pdfFiles) {
                    const path = file.webkitRelativePath || file.name;
                    const meta = _parseChartPath(path, hint);
                    if (meta) entries.push({ getBuffer: () => file.arrayBuffer(), ...meta });
                }
            }
        }

        if (entries.length === 0) {
            importProgress = null;
            renderCduContent();
            uiAlert('선택한 항목에서 차트 PDF를 인식하지 못했습니다.\n\nPC: ZIP을 푼 상위 폴더를 선택\n아이패드/아이폰: 공항 폴더로 들어가 PDF들을 선택 후 공항코드 입력');
            return;
        }

        await _saveChartEntries(entries);

    } catch(e) {
        console.error('Folder import error:', e);
        uiAlert('폴더 가져오기 중 오류가 발생했습니다:\n' + e.message);
        importProgress = null;
    }
    await refreshLocalPdfKeys();
}

// ZIP/폴더 공용 저장 루프 — entries: [{ getBuffer:async()=>ArrayBuffer, icao, num, chartName }]
// opts.title — 진행 막대 제목(기본 '📂 ZIP 가져오기') · opts.head — 끝 알림 첫 줄 · opts.totalBytes — 받을 양(11c 차트 갱신)
async function _saveChartEntries(entries, opts) {
    importProgress = { phase: 'saving', done: 0, total: entries.length, found: 0, skipped: 0, error: null, title: opts && opts.title,
                       totalBytes: opts && opts.totalBytes != null ? opts.totalBytes : null, bytes: 0, cur: '' };
    renderCduContent();

    const safeAirac = getSafeAiracInfo();
    const today = new Date().toISOString().slice(0, 10);
    let saved = loadSavedCharts();
    let idbFailed = false;
    // 실패를 숫자로만 알리면 손쓸 방법이 없다. 사유별로 세어 함께 보여준다.
    const failReasons = new Map();
    let firstFailUrl = '';

    // 진행 중 부분 저장(크래시 복구용). 용량 초과 시 최근분만 보존.
    const persistSaved = () => {
        try {
            localStorage.setItem('savedCharts', JSON.stringify(saved));
        } catch(storageErr) {
            console.warn('localStorage 용량 초과, 최근 50개만 보존');
            try { localStorage.setItem('savedCharts', JSON.stringify(saved.slice(-50))); } catch(e2) { _swallow(e2); }
        }
    };

    for (let i = 0; i < entries.length; i++) {
        const { getBuffer, icao, num, chartName, cat } = entries[i];
        try {
            // PDF를 ArrayBuffer로 추출 → IDB 저장 → 즉시 해제
            let buf = await getBuffer();
            let blob = new Blob([buf], { type: 'application/pdf' });
            buf = null; // ArrayBuffer 즉시 해제 → GC 유도

            if (!idbFailed) {
                try {
                    await idbPut(`${icao}|${num}`, blob);
                    importProgress.found++;
                } catch(idbErr) {
                    idbFailed = true;
                    console.warn('IndexedDB 저장 실패:', idbErr.message);
                }
            }
            blob = null; // Blob 참조 즉시 해제 → 저메모리 기기 GC 유도

            const alreadyIn = saved.find(s => s.icao === icao && s.chartNum === num);
            if (!alreadyIn) {
                const section = SECTION_GROUPS[icao];
                const airport = chartAirportList.find(a => a.icao === icao);
                const known = (airportSpecificCharts[icao] || []).find(c => c.num === num);
                saved.push({
                    icao, name: section ? section.name : (airport?.nameEn || icao),
                    chartNum: num, chartName: known?.name || chartName,
                    cat: cat || known?.cat || catFromChartName(chartName),
                    url: section ? '' : buildChartPdfUrl(safeAirac.startUrl, icao, num, known?.name || chartName),
                    airac: safeAirac.id, savedAt: today, status: 'unverified'
                });
            }
        } catch(e) {
            console.warn('항목 처리 실패:', icao, num, e.message);
            const why = e.name === 'AbortError' ? '응답 없음(시간 초과)' : (e.message || String(e));
            failReasons.set(why, (failReasons.get(why) || 0) + 1);
            if (!firstFailUrl) firstFailUrl = `${icao} (${num})`;
            importProgress.skipped++;
        }

        importProgress.done = i + 1;
        // 렌더 빈도 축소(매 8개) → 메인스레드/메모리 부담 감소
        if (i % 8 === 0 || (opts && opts.renderEach)) renderCduContent();
        // 증분 저장(매 10개) → 도중 리셋돼도 진행분 보존
        if (i % 10 === 9) persistSaved();
        // 매 10개마다 IndexedDB 연결을 닫아 버퍼된 쓰기를 디스크로 flush →
        // WebKit 메모리 회수. 이어서 긴 여유(300ms)로 flush/GC 시간 확보.
        if (i % 10 === 9) {
            idbClose();
            await new Promise(r => setTimeout(r, 300));
        } else {
            await new Promise(r => setTimeout(r, 20));
        }
    }

    // 최종 저장
    persistSaved();
    idbClose();

    // 완료 알림
    const msgs = [];
    if (opts && opts.head) msgs.push(opts.head);
    if (importProgress.found > 0) msgs.push(`✅ PDF 저장: ${importProgress.found}개`);
    if (idbFailed) msgs.push('⚠️ 일부 PDF는 저장 공간 부족으로 메타데이터만 저장됨\n(차트 목록에서 ↗ 외부 열기 가능)');
    if (importProgress.skipped > 0) {
        msgs.push(`⏭ 받지 못해 건너뜀: ${importProgress.skipped}개`);
        const top = [...failReasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        if (top.length) {
            msgs.push('\n— 왜 실패했나 —');
            top.forEach(([why, n]) => msgs.push(`  · ${why} — ${n}개`));
            if (firstFailUrl) msgs.push(`  (처음 실패: ${firstFailUrl})`);
            // 가장 흔한 사유에 맞춰 다음에 할 일을 짚어 준다
            const w = top[0][0];
            if (/429|Too Many/i.test(w)) msgs.push('\n▸ 사이트가 요청 속도를 제한하고 있습니다.\n  잠시 뒤 공항 하나씩 [⤓ 받기] 로 나눠 받아 주세요.');
            else if (/HTTP 5(2[0-9]|0[24])/.test(w)) msgs.push('\n▸ 중계와 사이트 사이가 끊깁니다(522 등).\n  한꺼번에 많이 받으면 사이트가 한동안 막습니다.\n  10~30분 뒤 공항 하나씩 [⤓ 받기] 로 받아 주세요.');
            else if (/40[13]/.test(w)) msgs.push('\n▸ 접근이 거부됐습니다. 중계 코드가 eAIP 주소를 그대로\n  전달하는지 확인해 주세요.');
            else if (/시간 초과|Failed to fetch|Load failed/i.test(w)) msgs.push('\n▸ 연결이 끊깁니다. 통신 상태를 확인하고 공항 하나씩\n  [⤓ 받기] 로 나눠 받아 주세요.');
        }
    }
    if (msgs.length) await uiAlert(msgs.join('\n'));

    importProgress = null;
    // 차트를 받았으면 브라우저에 '지워지지 않게 보호'를 청한다(공간이 모자랄 때 차트를 통째로 지우지 않게 — 00-storage)
    if (importProgress === null && typeof appKeepPersist === 'function') setTimeout(() => { appKeepPersist().catch(_swallow); }, 1500);
}

// --- PDF Viewer ---
let _pdfDoc = null, _pdfCurPage = 1;
let _pdfTx = 0, _pdfTy = 0, _pdfScale = 1;
let _pdfOx = 0, _pdfOy = 0;
let _pdfFitScale = 1, _pdfBaseW = 0, _pdfBaseH = 0;   // fit(=1배) 레이아웃
let _pdfRenderQ = 1;          // 현재 비트맵 품질 배율(선명도)
let _pdfRenderToken = 0;      // 렌더 경쟁 방지 토큰
let _pdfReqTimer = null;      // 품질 재렌더 디바운스
let _pdfResizeObs = null;     // CDU 창 크기 변화 감시(Full Screen 전환 대응)
let _pdfResizeT = null;       // 리사이즈 재렌더 디바운스
