// ─────────────────────────────────────────────────────────────
//  11-chartview — 차트 보기(열기 · 그리기 · 확대 · 넘기기) · CHARTS 화면 · 액션 등록
//  (11-charts.js 에서 나눴다)
// ─────────────────────────────────────────────────────────────

// 캔버스 픽셀 예산 — 이 한도 안에서 가능한 한 높은 해상도로 렌더한다.
// iOS Safari는 캔버스 최대 면적이 약 16.7M px라 이를 넘기면 빈 화면이 된다.
const _PDF_IS_IOS = uiIsIOS();
const _PDF_PX_BUDGET = _PDF_IS_IOS ? 16000000 : 60000000;

// 앱 안에서 못 여는 차트 — 새 탭으로 나가기 전에 알리고 고르게 한다.
// 확인 버튼은 <a target="_blank"> 라 팝업 차단에 걸리지 않는다.
async function _offerExternalChart(icao, chartNum, url) {
    if (!url) {
        uiToast(`${icao} (${chartNum}) 차트를 열 수 없습니다 — 이 기기에 저장돼 있지 않습니다.`, 'warn');
        return;
    }
    await uiConfirm(
        `${icao} · (${chartNum}) 차트가 이 기기에 저장돼 있지 않습니다.\n\n` +
        `앱을 벗어나 eAIP 공식 페이지가 새 탭에서 열립니다.\n` +
        `앱 안에서 보려면 CHART 화면의 [가져오기]로 AIRAC 파일을 한 번 넣어 주세요.\n` +
        `(차트 가져오기는 기기·브라우저마다 따로 저장됩니다)`,
        { okText: '새 탭에서 열기', cancelText: '취소', linkHref: url });
}

async function openChart(icao, chartNum, url) {
    const key = `${icao}|${chartNum}`;
    // 로컬 저장된 PDF가 있으면 항상 앱 내장 '한 페이지' 뷰어로 연다.
    // (localPdfKeys 캐시가 갱신 안 됐을 수 있으므로 IndexedDB를 직접 확인)
    let blob = null;
    try { blob = await idbGet(key); } catch(e) { _swallow(e); }
    // 이 기기에 가져온 PDF 가 없으면 종전에는 곧장 window.open 으로 외부 eAIP
    // 페이지를 새 탭에 띄웠다. 그러면 앱 화면이 통째로 사라져 "차트를 열었더니
    // 전체화면으로 바뀐다"로 보인다. 차트 가져오기는 기기·브라우저마다 따로라
    // (폰에서 가져와도 태블릿 브라우저에는 없다) 흔히 겪는다.
    // 무슨 일이 벌어질지 알리고 사용자가 고르게 한다.
    if (!blob) { await _offerExternalChart(icao, chartNum, url); return; }

    // 앞에 열어 둔 차트를 먼저 치운다 — 크기 감시(ResizeObserver) · 타이머 · pdf.js 문서(작업 스레드 메모리)
    closePdfViewer();
    const seq = ++_pdfOpenSeq;
    _pdfChartKey = key;
    _pdfCalibration = _loadChartCalib(key, 1);
    _pdfCalActive = false; _pdfCalPts = []; _pdfFixList = [];
    _pdfGeoReset();

    const ex = document.getElementById('pdfViewerOverlay');
    if (ex) ex.remove();
    const ov = document.createElement('div');
    ov.id = 'pdfViewerOverlay';
    // CDU 창(#cdu-wrap) 내부에 표시 — 전체 화면이 필요하면 Full Screen 탭 사용
    // 호스트는 언제나 CDU 창이다. 종전에는 없을 때 document.body 로 떨어져
    // position:fixed;inset:0 으로 뷰포트 전체를 덮었는데, 그 경로는 화면을
    // 통째로 가리는 사고밖에 만들지 않아 없앴다.
    const host = document.getElementById('cdu-wrap');
    if (!host) { uiToast('CDU 창을 찾지 못해 차트를 열 수 없습니다.', 'err'); return; }
    // CDU 안에 얹을 때는 inset:0(패널 전체)이 아니라 CDU 화면과 같은 사각형에 맞춘다.
    // 그래야 넓은 창(삼성 덱스 등)에서 차트가 패널을 통째로 덮지 않는다.
    // 차트는 CDU 화면들 중 유일하게 패널 영역을 다 쓴다. 다른 화면은 354×567
    // 계기 테두리 안에 그리지만, 차트는 글씨가 작아 넓게 볼수록 쓸모가 있다.
    // 그래도 패널 밖(상단 탭 줄·옆 창)으로는 절대 넘어가지 않는다.
    ov.dataset.host = 'cdu';
    ov.style.cssText = 'position:absolute;inset:0;z-index:60;'
        + 'background:#1a1a1a;display:flex;flex-direction:column;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;';
    ov.innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;padding:6px 10px;background:#000;border-bottom:1px solid #333;flex-shrink:0;">
            <div data-act="closePdfViewer" style="color:#0ff;font-size:11px;font-weight:bold;cursor:pointer;padding:4px 10px;border:1px solid #0ff;border-radius:var(--r-xs);white-space:nowrap;">← 목록</div>
            <span style="color:#aaa;font-size:var(--fs-xs);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(icao)} · (${escHtml(chartNum)})</span>
            <div style="display:flex;align-items:center;gap:2px;flex-shrink:0;">
                <div data-act="_pdfZoomOut" title="축소" style="color:#fff;font-size:16px;font-weight:bold;cursor:pointer;padding:2px 9px;background:#1a1a1a;border:1px solid #444;border-radius:var(--r-xs);line-height:1;user-select:none;">−</div>
                <div id="pdfZoomLabel" style="color:#aaa;font-size:var(--fs-xs);min-width:36px;text-align:center;padding:3px 2px;"></div>
                <div data-act="_pdfZoomIn"  title="확대" style="color:#fff;font-size:16px;font-weight:bold;cursor:pointer;padding:2px 9px;background:#1a1a1a;border:1px solid #444;border-radius:var(--r-xs);line-height:1;user-select:none;">+</div>
                <div data-act="_pdfZoomReset" title="배율 초기화" style="color:#888;font-size:var(--fs-xs);cursor:pointer;padding:3px 6px;background:#111;border:1px solid #333;border-radius:var(--r-xs);margin-left:2px;white-space:nowrap;">1:1</div>
                <div data-act="_pdfToggleCalibration" id="pdfCalBtn" title="현재 위치 표시 · 위치 맞춤" style="color:#ff5252;font-size:13px;cursor:pointer;padding:2px 8px;background:#1a1010;border:1px solid #ff5252;border-radius:var(--r-xs);margin-left:2px;line-height:1;user-select:none;">📍</div>
            </div>
            <span id="pdfPageNum" style="color:#888;font-size:var(--fs-xs);white-space:nowrap;"></span>
        </div>
        <div id="pdfViewArea" style="flex:1;overflow:hidden;position:relative;background:#555;touch-action:none;">
            <div style="color:#ccc;padding:50px;text-align:center;font-size:13px;">PDF 로딩 중...</div>
        </div>
        <div id="pdfNavBar" style="display:flex;border-top:1px solid #333;flex-shrink:0;">
            <div data-act="_pdfPrev" style="flex:1;padding:11px 0;text-align:center;background:#0a0a0a;color:#0ff;font-size:16px;cursor:pointer;border-right:1px solid #222;">◀</div>
            <div id="pdfPageLabel" style="flex:2;padding:11px 0;text-align:center;background:#0a0a0a;color:var(--c-text-3);font-size:var(--fs-xs);"></div>
            <div data-act="_pdfNext" style="flex:1;padding:11px 0;text-align:center;background:#0a0a0a;color:#0ff;font-size:16px;cursor:pointer;border-left:1px solid #222;">▶</div>
        </div>`;
    host.appendChild(ov);
    // 제스처 핸들러는 오버레이당 1회 등록(영역은 재렌더돼도 동일 element 유지)
    const viewArea = document.getElementById('pdfViewArea');
    _pdfAttachTouch(viewArea);
    _pdfAttachWheel(viewArea);
    _pdfAttachMouse(viewArea);
    // CDU 창 크기 변화(Full Screen 전환 등) 시 페이지를 새 크기에 맞춰 재렌더
    if (window.ResizeObserver) {
        let w0 = viewArea.clientWidth, h0 = viewArea.clientHeight;
        _pdfResizeObs = new ResizeObserver(() => {
            const w = viewArea.clientWidth, h = viewArea.clientHeight;
            if (!_pdfDoc || w === 0 || h === 0 || (w === w0 && h === h0)) return;
            w0 = w; h0 = h;
            clearTimeout(_pdfResizeT);
            _pdfResizeT = setTimeout(() => { if (_pdfDoc) _pdfRender(); }, 200);
        });
        _pdfResizeObs.observe(viewArea);
    }
    try {
        await appVendor('pdf');
        const doc = await pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
        // 읽는 동안 다른 차트를 열었거나 닫았으면 이 문서는 버린다
        if (seq !== _pdfOpenSeq || !document.getElementById('pdfViewerOverlay')) { _pdfDestroyDoc(doc); return; }
        _pdfDoc = doc;
        _pdfCurPage = 1;
        await _pdfRender();
        if (_pdfDoc !== doc) return;   // 그리는 동안 닫았다
        _pdfUpdateAcMarker();
        // GPS 위치 실시간 반영 — 주기 작업 한곳(01-events appEvery)에서: 화면이 꺼지거나 앱이 뒤에 있으면 쉰다
        appEveryStop('pdfAc'); appEvery('pdfAc', 1000, _pdfUpdateAcMarker, { visual: true }); _pdfAcTimer = true;
        _pdfExtractFixes();   // 텍스트 페이지에서 픽스 좌표 자동 추출(백그라운드)
    } catch(e) {
        const area = document.getElementById('pdfViewArea');
        if (area) area.innerHTML = `<div style="color:#f44336;padding:30px;font-size:12px;">오류: ${e.message}</div>`;
    }
}

// 페이지 전환/최초 표시: 뷰(이동·배율·품질)를 초기화하고 그린다
async function _pdfRender() {
    const doc = _pdfDoc;
    if (!doc) return;
    if (_pdfReqTimer) { clearTimeout(_pdfReqTimer); _pdfReqTimer = null; }
    _pdfTx = 0; _pdfTy = 0; _pdfScale = 1; _pdfRenderQ = 1;
    // 그리는 동안 차트를 닫았거나 다른 차트를 열었으면 여기서 멈춘다(닫힌 문서는 읽을 수 없다)
    try { await _pdfDrawPage(true); } catch (e) { if (_pdfDoc !== doc) return; throw e; }
    if (_pdfDoc !== doc) return;
    _pdfScheduleQuality();   // fit 상태에서도 보이는 영역 선명 렌더
    const lbl = document.getElementById('pdfPageLabel');
    if (lbl) lbl.textContent = `${_pdfCurPage} / ${_pdfDoc.numPages}`;
    const num = document.getElementById('pdfPageNum');
    if (num) num.textContent = `${_pdfCurPage}/${_pdfDoc.numPages}`;
    // 페이지가 1장뿐이면 ◀/▶ 네비게이션 바 숨김
    const nav = document.getElementById('pdfNavBar');
    if (nav) nav.style.display = _pdfDoc.numPages > 1 ? 'flex' : 'none';
    // 이 쪽의 위치 맞춤(직접 맞춘 것 · 차트 눈금으로 자동) — 뒤에서 풀고 항공기 기호를 올린다
    _pdfGeoRefresh();
}

// 현재 페이지를 _pdfRenderQ 품질(비트맵 해상도)로 그린다.
// resetLayout=true: fit 기준 CSS 박스·중앙정렬 재계산 / false: 현재 뷰 유지(품질만 교체)
async function _pdfDrawPage(resetLayout) {
    if (!_pdfDoc) return;
    const area = document.getElementById('pdfViewArea');
    if (!area) return;
    const token = ++_pdfRenderToken;
    if (resetLayout) area.innerHTML = '<div style="color:#ccc;padding:50px;text-align:center;font-size:12px;">렌더링 중...</div>';

    const page = await _pdfDoc.getPage(_pdfCurPage);
    if (token !== _pdfRenderToken) return;
    const dpr = window.devicePixelRatio || 1;
    const vp0 = page.getViewport({ scale: 1 });

    if (resetLayout) {
        const aW = area.clientWidth, aH = area.clientHeight;
        _pdfFitScale = Math.min(aW / vp0.width, aH / vp0.height);
        _pdfBaseW = vp0.width  * _pdfFitScale;   // 1배(fit)일 때 CSS 크기
        _pdfBaseH = vp0.height * _pdfFitScale;
        _pdfOx = (aW - _pdfBaseW) / 2;
        _pdfOy = (aH - _pdfBaseH) / 2;
    }

    // 비트맵은 fit × dpr × 품질배율 해상도로 렌더 → 확대해도 선명
    const viewport = page.getViewport({ scale: _pdfFitScale * dpr * _pdfRenderQ });
    const canvas = document.createElement('canvas');
    canvas.id = 'pdfCanvas';
    canvas.width  = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    // CSS 박스는 항상 fit 크기로 고정 → 이동·배율 transform 수식이 품질과 무관하게 동일
    canvas.style.cssText = `position:absolute;left:${_pdfOx}px;top:${_pdfOy}px;width:${_pdfBaseW}px;height:${_pdfBaseH}px;transform-origin:0 0;`;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (token !== _pdfRenderToken) return;   // 더 최신 렌더가 시작됐으면 폐기

    area.innerHTML = '';
    area.appendChild(canvas);
    _pdfApplyTransform();
}

// 확대/이동이 멈추면, '보이는 영역만' PDF 원본 해상도로 재렌더(디바운스).
// 화면에 보이는 부분만 그리므로 캔버스 크기가 화면 크기로 한정 →
// iOS 캔버스 면적 한도를 넘지 않으면서 어떤 배율에서도 선명하게 보인다.
function _pdfScheduleQuality() {
    if (_pdfReqTimer) clearTimeout(_pdfReqTimer);
    _pdfReqTimer = setTimeout(() => {
        _pdfReqTimer = null;
        _pdfRenderHi();
    }, 160);
}

let _pdfHiToken = 0;
// 현재 보이는 영역을 줌 배율 그대로의 해상도로 렌더해 선명한 오버레이로 표시
async function _pdfRenderHi() {
    if (!_pdfDoc) return;
    const area = document.getElementById('pdfViewArea');
    if (!area) return;
    const token = ++_pdfHiToken;

    const AW = area.clientWidth, AH = area.clientHeight;
    const S = _pdfScale;
    const left = _pdfOx + _pdfTx, top = _pdfOy + _pdfTy;   // 화면상 페이지 좌상단
    const pageW = _pdfBaseW * S, pageH = _pdfBaseH * S;     // 화면상 페이지 크기

    // 페이지와 뷰영역의 교집합(=실제로 보이는 부분, CSS px)
    const visL = Math.max(0, left), visT = Math.max(0, top);
    const visR = Math.min(AW, left + pageW), visB = Math.min(AH, top + pageH);
    const cssW = visR - visL, cssH = visB - visT;
    if (cssW <= 1 || cssH <= 1) return;

    // 디바이스 픽셀 배율 q (예산 안에서 최대 선명도)
    const dpr = window.devicePixelRatio || 1;
    let q = dpr;
    if (cssW * q * cssH * q > _PDF_PX_BUDGET) {
        q = Math.sqrt(_PDF_PX_BUDGET / (cssW * cssH));
    }
    const cw = Math.max(1, Math.round(cssW * q));
    const ch = Math.max(1, Math.round(cssH * q));

    // 전체 페이지를 (fit×S×q) 배율로 렌더하되, 보이는 sub-rect만 캔버스에 담는다.
    const page = await _pdfDoc.getPage(_pdfCurPage);
    if (token !== _pdfHiToken) return;
    const renderScale = _pdfFitScale * S * q;
    const viewport = page.getViewport({ scale: renderScale });
    const offX = (visL - left) * q;   // 보이는 영역의 페이지 내 디바이스 오프셋
    const offY = (visT - top) * q;

    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    try {
        await page.render({
            canvasContext: canvas.getContext('2d'),
            viewport,
            transform: [1, 0, 0, 1, -offX, -offY]   // 보이는 영역이 캔버스 원점에 오도록 이동
        }).promise;
    } catch(e) { return; }
    if (token !== _pdfHiToken) return;   // 더 최신 요청이 있으면 폐기

    // 이동/줌 중 새로 들어온 제스처로 위치가 바뀌었으면 무효
    const ex = document.getElementById('pdfHiCanvas');
    if (ex) ex.remove();
    canvas.id = 'pdfHiCanvas';
    canvas.style.cssText = `position:absolute;left:${visL}px;top:${visT}px;width:${cssW}px;height:${cssH}px;pointer-events:none;`;
    area.appendChild(canvas);
}

function _pdfApplyTransform() {
    _pdfClampPan();   // 이동 범위를 차트 안으로 제한(회색 여백으로 끌려나감 방지)
    const c = document.getElementById('pdfCanvas');
    if (c) c.style.transform = `translate(${_pdfTx}px,${_pdfTy}px) scale(${_pdfScale})`;
    // 이동/줌이 시작되면 선명 오버레이는 위치가 어긋나므로 제거(미리보기만 표시)
    const hi = document.getElementById('pdfHiCanvas');
    if (hi) hi.remove();
    const lz = document.getElementById('pdfZoomLabel');
    if (lz) lz.textContent = Math.round(_pdfScale * 100) + '%';
    _pdfUpdateAcMarker();   // 항공기 심볼도 이동/줌에 맞춰 갱신
    if (_pdfCalActive) _pdfDrawCalDots();   // 보정 점들도 이동/줌에 맞춰 갱신
}

const _PDF_ZOOM_STEP = 0.25;
const _PDF_ZOOM_MIN  = 1;      // 화면맞춤(fit)보다 더 축소 금지 → 회색 여백 증가 방지
const _PDF_ZOOM_MAX  = 8;

// 이동(pan) 범위를 차트(페이지) 안으로 제한한다.
// - 페이지가 뷰보다 큰 축: 가장자리가 뷰 안으로 들어오지 않게 clamp(회색 안 보임)
// - 페이지가 뷰보다 작은 축(예: fit 상태의 레터박스): 가운데 정렬 고정
function _pdfClampPan() {
    const area = document.getElementById('pdfViewArea');
    if (!area) return;
    const AW = area.clientWidth, AH = area.clientHeight;
    const pageW = _pdfBaseW * _pdfScale, pageH = _pdfBaseH * _pdfScale;
    // 화면상 페이지 좌상단 = _pdfO* + _pdfT*  →  이 값을 허용범위로 clamp
    if (pageW >= AW) {
        const minLeft = AW - pageW, maxLeft = 0;      // [AW-pageW, 0]
        let left = _pdfOx + _pdfTx;
        left = Math.min(maxLeft, Math.max(minLeft, left));
        _pdfTx = left - _pdfOx;
    } else {
        _pdfTx = (AW - pageW) / 2 - _pdfOx;            // 가운데 정렬
    }
    if (pageH >= AH) {
        const minTop = AH - pageH, maxTop = 0;
        let top = _pdfOy + _pdfTy;
        top = Math.min(maxTop, Math.max(minTop, top));
        _pdfTy = top - _pdfOy;
    } else {
        _pdfTy = (AH - pageH) / 2 - _pdfOy;
    }
}

function _pdfZoomIn() {
    const area = document.getElementById('pdfViewArea');
    if (!area) return;
    const cx = area.clientWidth / 2, cy = area.clientHeight / 2;
    _pdfZoomAt(Math.min(_pdfScale + _PDF_ZOOM_STEP, _PDF_ZOOM_MAX), cx, cy);
}
function _pdfZoomOut() {
    const area = document.getElementById('pdfViewArea');
    if (!area) return;
    const cx = area.clientWidth / 2, cy = area.clientHeight / 2;
    _pdfZoomAt(Math.max(_pdfScale - _PDF_ZOOM_STEP, _PDF_ZOOM_MIN), cx, cy);
}
function _pdfZoomReset() {
    _pdfTx = 0; _pdfTy = 0; _pdfScale = 1;
    _pdfApplyTransform();
    _pdfScheduleQuality();   // 품질 1배로 복귀(메모리 회수)
}
function _pdfZoomAt(newScale, cx, cy) {
    const r = newScale / _pdfScale;
    _pdfTx = (cx - _pdfOx) * (1 - r) + _pdfTx * r;
    _pdfTy = (cy - _pdfOy) * (1 - r) + _pdfTy * r;
    _pdfScale = newScale;
    _pdfApplyTransform();
    _pdfScheduleQuality();
}

// 마우스 휠 줌 (PC)
function _pdfAttachWheel(area) {
    area.addEventListener('wheel', e => {
        // 좌표 피커 위에서는 목록 스크롤이 되도록 줌을 막지 않음
        if (e.target.closest && e.target.closest('#pdfFixPicker')) return;
        e.preventDefault();
        const rc   = area.getBoundingClientRect();
        const cx   = e.clientX - rc.left;
        const cy   = e.clientY - rc.top;
        const step = e.deltaY < 0 ? _PDF_ZOOM_STEP : -_PDF_ZOOM_STEP;
        const ns   = Math.min(Math.max(_pdfScale + step, _PDF_ZOOM_MIN), _PDF_ZOOM_MAX);
        _pdfZoomAt(ns, cx, cy);
    }, { passive: false });
}

// 마우스 드래그 패닝 (PC) — 확대 후 클릭해서 화면 이동
let _pdfMD = null;               // 드래그 상태(전역)
let _pdfMouseDocInit = false;    // document 리스너 1회 등록 가드
function _pdfAttachMouse(area) {
    area.style.cursor = 'grab';
    area.addEventListener('mousedown', e => {
        // 좌표 피커·보정 상단바 위에서 시작된 클릭은 드래그로 취급하지 않음
        // (피커가 선택 즉시 제거되면 mouseup이 유실되어 드래그 상태가 남는 문제 방지)
        if (e.target.closest && e.target.closest('#pdfFixPicker, #pdfCalBar')) return;
        e.preventDefault();
        _pdfMD = { x0: e.clientX, y0: e.clientY, tx0: _pdfTx, ty0: _pdfTy };
        area.style.cursor = 'grabbing';
    });
    if (_pdfMouseDocInit) return;
    _pdfMouseDocInit = true;
    // move/up은 document에 1회만 등록(영역 밖으로 나가도 드래그 유지)
    document.addEventListener('mousemove', e => {
        if (!_pdfMD || !document.getElementById('pdfViewerOverlay')) return;
        // 피커가 열려 있는 동안은 차트 패닝 금지 + 잔여 드래그 상태 해제
        if (document.getElementById('pdfFixPicker')) { _pdfMD = null; return; }
        // 마우스 버튼이 이미 떼어졌는데 상태가 남아있으면 해제(mouseup 유실 대비)
        if (e.buttons === 0) { _pdfMD = null; return; }
        _pdfTx = _pdfMD.tx0 + e.clientX - _pdfMD.x0;
        _pdfTy = _pdfMD.ty0 + e.clientY - _pdfMD.y0;
        _pdfApplyTransform();
    });
    document.addEventListener('mouseup', () => {
        if (_pdfMD) { _pdfMD = null; const a = document.getElementById('pdfViewArea'); if (a) a.style.cursor = 'grab'; _pdfScheduleQuality(); }
    });
}

function _pdfAttachTouch(area) {
    let t = null;
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    // 좌표 피커·보정 상단바 위의 터치는 차트 제스처로 처리하지 않음(목록 스크롤 허용)
    const skipUi = e => e.target.closest && e.target.closest('#pdfFixPicker, #pdfCalBar');
    area.addEventListener('touchstart', e => {
        if (skipUi(e)) { t = null; return; }
        e.preventDefault();
        const rc = area.getBoundingClientRect();
        if (e.touches.length === 1) {
            t = { mode: 'pan', x0: e.touches[0].clientX, y0: e.touches[0].clientY, tx0: _pdfTx, ty0: _pdfTy };
        } else if (e.touches.length >= 2) {
            const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rc.left;
            const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rc.top;
            t = { mode: 'pinch', d0: dist(e.touches[0], e.touches[1]), s0: _pdfScale, cx, cy, tx0: _pdfTx, ty0: _pdfTy };
        }
    }, { passive: false });
    area.addEventListener('touchmove', e => {
        if (skipUi(e)) return;
        e.preventDefault();
        if (!t) return;
        if (t.mode === 'pan' && e.touches.length === 1) {
            _pdfTx = t.tx0 + e.touches[0].clientX - t.x0;
            _pdfTy = t.ty0 + e.touches[0].clientY - t.y0;
            _pdfApplyTransform();
        } else if (t.mode === 'pinch' && e.touches.length >= 2) {
            const newScale = Math.min(Math.max(t.s0 * dist(e.touches[0], e.touches[1]) / t.d0, _PDF_ZOOM_MIN), _PDF_ZOOM_MAX);
            const r = newScale / t.s0;
            _pdfScale = newScale;
            _pdfTx = (t.cx - _pdfOx) * (1 - r) + t.tx0 * r;
            _pdfTy = (t.cy - _pdfOy) * (1 - r) + t.ty0 * r;
            _pdfApplyTransform();
        }
    }, { passive: false });
    area.addEventListener('touchend', e => {
        if (e.touches.length === 1 && t?.mode === 'pinch') {
            t = { mode: 'pan', x0: e.touches[0].clientX, y0: e.touches[0].clientY, tx0: _pdfTx, ty0: _pdfTy };
        } else if (e.touches.length === 0) {
            // 핀치 줌·패닝 끝 → 보이는 영역 선명도 보정
            if (t) _pdfScheduleQuality();
            t = null;
        }
    }, { passive: false });
}

async function _pdfPrev() { if (_pdfDoc && _pdfCurPage > 1) { _pdfCurPage--; await _pdfRender(); } }
async function _pdfNext() { if (_pdfDoc && _pdfCurPage < _pdfDoc.numPages) { _pdfCurPage++; await _pdfRender(); } }
let _pdfOpenSeq = 0;
function _pdfDestroyDoc(doc) {
    if (!doc || typeof doc.destroy !== 'function') return;
    try { Promise.resolve(doc.destroy()).catch(_swallow); } catch (e) { _swallow(e); }
}
function closePdfViewer() {
    _pdfOpenSeq++;                       // 읽는 중인 문서가 있으면 다 읽힌 뒤 버린다
    const doc = _pdfDoc;
    _pdfDoc = null; _pdfMD = null;
    _pdfDestroyDoc(doc);                 // pdf.js 문서 · 작업 스레드 쪽 메모리를 놓는다
    if (_pdfReqTimer) { clearTimeout(_pdfReqTimer); _pdfReqTimer = null; }
    if (_pdfAcTimer) { appEveryStop('pdfAc'); _pdfAcTimer = null; }
    if (_pdfResizeObs) { try { _pdfResizeObs.disconnect(); } catch(e){ _swallow(e); } _pdfResizeObs = null; }
    if (_pdfResizeT) { clearTimeout(_pdfResizeT); _pdfResizeT = null; }
    _pdfCalActive = false; _pdfCalPts = []; _pdfFixList = [];
    _pdfGeoReset();
    _pdfRenderToken++;   // 진행 중 렌더 무효화
    const ov = document.getElementById('pdfViewerOverlay'); if (ov) ov.remove();
}

function deleteSavedChart(icao, chartNum) {
    let saved = loadSavedCharts().filter(c => !(c.icao === icao && c.chartNum === chartNum));
    appStore.setStr('savedCharts', JSON.stringify(saved));
    idbDeleteByPrefix(`${icao}|${chartNum}`).then(() => refreshLocalPdfKeys());
}

async function deleteAirportCharts(icao) {
    let saved = loadSavedCharts().filter(c => c.icao !== icao);
    appStore.setStr('savedCharts', JSON.stringify(saved));
    await idbDeleteByPrefix(`${icao}|`);
    await refreshLocalPdfKeys();
}

// ── 목록의 지우기 단추 — 공항 묶음은 되묻고, 차트 한 장은 6초 되돌리기 ─────────────
// 종전에는 누르자마자 지웠다(받아 둔 PDF 까지). 장갑 낀 손가락이 ▶ 옆의 작은 ✕ 를 스치면
// 공항 차트 묶음이 통째로 사라졌다.
async function chartDelAirportAsk(icao) {
    const n = loadSavedCharts().filter(c => c.icao === icao).length;
    const ok = await uiConfirm(`${icao} 차트 ${n}개를 모두 지울까요?\n기기에 받아 둔 PDF 도 함께 지워져, 다시 가져와야 볼 수 있습니다.`,
        { okText: '모두 지우기', cancelText: '그대로', danger: true });
    if (!ok) return;
    await deleteAirportCharts(icao);
    uiToast(`${icao} 차트를 지웠습니다`);
}
// 차트 한 장 — 목록에서 곧바로 빼고, 받아 둔 PDF 는 되돌리기 시간이 지난 뒤에 지운다
const _chartDelPending = new Map();   // 'ICAO|번호' → 타이머
function chartDelOneAsk(icao, chartNum) {
    const all = loadSavedCharts();
    const idx = all.findIndex(c => c.icao === icao && c.chartNum === chartNum);
    if (idx < 0) return;
    const item = all[idx];
    appStore.setStr('savedCharts', JSON.stringify(all.filter((c, i) => i !== idx)));
    renderCduContent();
    const key = `${icao}|${chartNum}`;
    clearTimeout(_chartDelPending.get(key));
    _chartDelPending.set(key, setTimeout(() => {
        _chartDelPending.delete(key);
        idbDeleteByPrefix(key).then(() => refreshLocalPdfKeys()).catch(e => _swallow(e));
    }, 6500));
    uiUndoToast(`차트 ${chartNum || ''} 을(를) 지웠습니다`, () => {
        clearTimeout(_chartDelPending.get(key)); _chartDelPending.delete(key);
        const now = loadSavedCharts();
        if (!now.some(c => c.icao === icao && c.chartNum === chartNum)) { now.splice(Math.min(idx, now.length), 0, item); appStore.setStr('savedCharts', JSON.stringify(now)); }
        renderCduContent();
    });
}
appRegister({ chartDelAirportAsk, chartDelOneAsk });

let expandedAirport = null;
// 공항을 펼칠 때 목록 전체가 다시 그려지면서 스크롤이 맨 위(ENROUTE/GENERAL)로
// 튀던 문제를 막는다. 보던 위치를 그대로 되돌린 뒤, 펼쳐진 하부 목록이 화면에
// 걸치면 필요한 만큼만 스크롤해 자연스럽게 이어지게 한다.
function toggleExpand(icao) {
    const box = document.getElementById('charts-scroll');
    const prevTop = box ? box.scrollTop : 0;
    const opening = expandedAirport !== icao;
    expandedAirport = opening ? icao : null;
    renderCduContent();
    requestAnimationFrame(() => {
        const b2 = document.getElementById('charts-scroll');
        if (!b2) return;
        b2.scrollTop = prevTop;                       // 보던 위치 복원
        if (!opening) return;
        const grp = document.getElementById('chart-grp-' + icao);
        const hdr = document.getElementById('chart-hdr-' + icao);
        if (!grp || !hdr) return;
        const bb = b2.getBoundingClientRect();
        const gb = grp.getBoundingClientRect();
        const hb = hdr.getBoundingClientRect();
        if (hb.top < bb.top) {                        // 헤더가 위로 잘렸으면 헤더부터 보이게
            b2.scrollTop += hb.top - bb.top;
        } else if (gb.bottom > bb.bottom) {           // 하부 목록이 아래로 넘치면 최소한만 내림
            // 단, 헤더는 화면에 남도록 상한을 둔다
            b2.scrollTop += Math.min(gb.bottom - bb.bottom, hb.top - bb.top);
        }
    });
}

// (개별 다운로드 기능 제거 — ZIP 가져오기 방식으로 통일)

function getAiracInfo_charts() {
    const now = new Date();
    const ref = new Date(2024, 0, 25);
    const dayMs = 86400000;
    const offset = Math.floor((now - ref) / (28 * dayMs));
    const n1 = offset + 1;
    const yr = 2024 + Math.floor((n1 - 1) / 13);
    const cn = ((n1 - 1) % 13) + 1;
    const id = yr.toString().slice(2) + cn.toString().padStart(2, '0');
    const startDate = new Date(ref.getTime() + offset * 28 * dayMs);
    const endDate = new Date(startDate.getTime() + 27 * dayMs);
    const daysLeft = Math.ceil((endDate - now) / dayMs) + 1;
    const fmt = d => d.toISOString().slice(0, 10).replace(/-/g, '/');
    const startUrl = startDate.toISOString().slice(0, 10);
    return { id, start: fmt(startDate), end: fmt(endDate), daysLeft: Math.max(1, daysLeft), startUrl };
}

function renderChartsScreen(container, footer, title) {
    title.innerText = "차트";

    const airac = getAiracInfo_charts();
    const saved = loadSavedCharts();
    const savedByIcao = {};
    saved.forEach(c => {
        if (_isJunkChart(c)) return;   // macOS ._ 메타데이터 등 오류 항목 숨김
        if (!savedByIcao[c.icao]) savedByIcao[c.icao] = { name: c.name, charts: [] };
        savedByIcao[c.icao].charts.push(c);
    });
    const daysColor = airac.daysLeft <= 7 ? '#f44336' : airac.daysLeft <= 14 ? '#ff9800' : '#4caf50';


    let html = `<div style="padding:0 2px;height:100%;display:flex;flex-direction:column;overflow:hidden;">`;

    // AIRAC 헤더 + 가져오기 버튼
    // 버튼을 한 줄에 다 넣으면 CDU 폭(354px)에서 좌측 정보 칸이 눌려
    // "패키지 목록 ↗" 이 한 글자씩 세로로 쪼개지고, 그 탓에 상자가 길어져
    // 초록 여백만 커졌다. 정보 줄과 버튼 줄을 갈라 각자 제 폭을 쓰게 한다.
    const impBtn = (act, icon, label, hint, color, bg) => `
        <div ${importProgress ? '' : act} title="${hint}" style="background:${importProgress ? '#1a1a1a' : bg};color:${importProgress ? '#444' : color};border:1px solid ${importProgress ? '#333' : color};border-radius:var(--r-xs);padding:4px 2px;cursor:${importProgress ? 'default' : 'pointer'};text-align:center;line-height:1.2;overflow:hidden;">
            <div style="font-size:13px;">${importProgress ? '⏳' : icon}</div>
            <div style="font-size:var(--fs-xs);font-weight:bold;white-space:nowrap;">${label}</div>
            <div style="font-size:var(--fs-xs);opacity:0.65;white-space:nowrap;">${hint}</div>
        </div>`;
    html += `
    <div style="background:#1a2a1a;border:1px solid #4caf50;border-radius:var(--r-xs);padding:5px 6px;margin-bottom:5px;">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;">
            <div style="flex:1;min-width:0;">
                <div style="color:#4caf50;font-size:var(--fs-xs);font-weight:bold;letter-spacing:1px;white-space:nowrap;">AIRAC ${airac.id}</div>
                <div style="color:#aaa;font-size:var(--fs-xs);white-space:nowrap;">${airac.start} ~ ${airac.end}</div>
            </div>
            <a href="https://aim.koca.go.kr/eaipPub/Package/history-en-GB.html?language=ko_KR" target="_blank" style="color:#4caf50;font-size:var(--fs-xs);text-decoration:none;white-space:nowrap;">패키지 목록 ↗</a>
            <div style="text-align:center;flex-shrink:0;">
                <div style="color:${daysColor};font-size:17px;font-weight:bold;line-height:1;">${airac.daysLeft}</div>
                <div style="color:var(--c-text-3);font-size:var(--fs-xs);">일 남음</div>
            </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;">
            ${impBtn('data-act="openAimPackage"', '🌐', 'AIM eAIP', '공식 배포처', '#4caf50', '#0a2a0a')}
            ${impBtn('data-onclick="triggerZipImport()"', '📂', 'ZIP 가져오기', 'AIRAC 묶음', '#29b6f6', '#0a1a2a')}
            ${impBtn('data-onclick="triggerFolderImport()"', '📁', '폴더 가져오기', '메모리 부족시', '#ffb74d', '#1a140a')}
        </div>
        ${typeof chartRelayBtnHtml === 'function' ? chartRelayBtnHtml() : ''}
    </div>`;
    if (typeof chartRelayAutoCheck === 'function') chartRelayAutoCheck();   // 11c — 3시간에 한 번 조용히 새 차트 확인

    // ZIP 가져오기 진행 바
    if (importProgress) {
        const pct = importProgress.total > 0 ? (importProgress.done / importProgress.total * 100).toFixed(0) : 0;
        const mb = v => (v / 1048576).toFixed(1);
        const relay = importProgress.totalBytes != null;   // 11c 차트 갱신 — 받은 MB · 지금 받는 차트
        const label = importProgress.phase === 'reading' ? 'ZIP 읽는 중...'
            : relay ? `받는 중 ${importProgress.done}/${importProgress.total} · ${mb(importProgress.bytes || 0)} / ${mb(importProgress.totalBytes)} MB`
            : `저장 중 ${importProgress.done}/${importProgress.total} (PDF ${importProgress.found}개 발견)`;
        html += `
        <div style="background:#0a1020;border:1px solid #29b6f6;border-radius:var(--r-xs);padding:5px 8px;margin-bottom:5px;">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                <div style="color:#29b6f6;font-size:var(--fs-xs);font-weight:bold;">${importProgress.title || '📂 ZIP 가져오기'}</div>
                <div style="color:#29b6f6;font-size:var(--fs-xs);">${label}</div>
            </div>
            <div style="background:#000;border-radius:var(--r-xs);height:6px;overflow:hidden;">
                <div style="background:#29b6f6;height:100%;width:${pct}%;transition:width 0.1s;"></div>
            </div>
            ${relay && importProgress.cur ? `<div id="chart-relay-cur" style="color:#7fb7d6;font-size:var(--fs-xs);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">⬇ ${importProgress.cur}${importProgress.skipped ? ` · 건너뜀 ${importProgress.skipped}` : ''}</div>` : ''}
        </div>`;
    }

    // 저장된 차트 목록 — 펼침 시 스크롤 위치를 유지하려고 id를 둔다
    html += `<div id="charts-scroll" style="flex:1;overflow-y:auto;">`;
    if (saved.length === 0) {
        html += `<div style="text-align:center;color:var(--c-text-3);font-size:var(--fs-xs);margin-top:30px;line-height:2.2;">차트 없음<br><span style="font-size:var(--fs-xs);color:#ffd54f;">🔄 차트 갱신 — 최신 AIRAC 차트를 한 번에 받기</span><br><span style="font-size:var(--fs-xs);color:#4caf50;">🌐 AIM eAIP — AIM Korea 사이트에서 AIRAC ZIP 다운</span><br><span style="font-size:var(--fs-xs);color:#29b6f6;">📂 ZIP 가져오기 — 받은 ZIP 파일 선택 후 자동 분류</span></div>`;
    } else {
        // 특수 섹션(ENROUTE/GENERAL)을 맨 위로, 그 외 공항은 ICAO 이름순 정렬
        const icaoKeys = Object.keys(savedByIcao).sort((a, b) => {
            const sa = SECTION_GROUPS[a], sb = SECTION_GROUPS[b];
            if (sa && sb) return sa.order - sb.order;
            if (sa) return -1;
            if (sb) return 1;
            return a.localeCompare(b);
        });
        icaoKeys.forEach(icao => {
            const grp = savedByIcao[icao];
            const section = SECTION_GROUPS[icao];
            const isOpen = expandedAirport === icao;
            // 각 그룹 내 차트를 차트번호 기준 오름차순으로 정렬(번호 없으면 이름)
            // 비행장 글(TEXT · AD 2 TEXT)은 맨 위 — 그 비행장의 위치 · 운영 · 활주로 · 주파수 · 지역 규정
            grp.charts.sort((c1, c2) => {
                const t1 = c1.chartNum === 'TEXT', t2 = c2.chartNum === 'TEXT';
                if (t1 !== t2) return t1 ? -1 : 1;
                const k1 = (c1.chartNum || c1.chartName || '');
                const k2 = (c2.chartNum || c2.chartName || '');
                return k1.localeCompare(k2, undefined, { numeric: true, sensitivity: 'base' });
            });
            const headTitle = section
                ? `<span style="color:${section.color};">${section.label}</span> <span style="color:#aaa;font-size:var(--fs-xs);font-weight:normal;">${section.sub}</span>`
                : `${escHtml(icao)} <span style="color:#aaa;font-size:var(--fs-xs);font-weight:normal;">${escHtml(grp.name)}</span>`;
            // 차트 목록은 바깥(eAIP 목록 · ZIP 안 파일 이름 · 백업 파일)에서 온다 — 글자 그대로 보이게(e…), 호출 인자는 따옴표까지 막아(a…)
            const eIcao = escHtml(icao), aIcao = escArg(icao);
            html += `
            <div id="chart-grp-${eIcao}" style="margin-bottom:4px;border:1px solid ${section ? section.color : '#333'};border-radius:var(--r-xs);overflow:hidden;">
                <div id="chart-hdr-${eIcao}" data-onclick="toggleExpand('${aIcao}')" style="display:flex;align-items:center;padding:3px 6px;background:#151515;cursor:pointer;gap:4px;">
                    <div style="color:#0ff;font-size:11px;font-weight:bold;">${isOpen ? '▼' : '▶'}</div>
                    <div style="flex:1;min-width:0;line-height:1.2;">
                        <div style="color:#fff;font-size:11px;font-weight:bold;">${headTitle}</div>
                        <div style="color:var(--c-text-3);font-size:var(--fs-xs);">${grp.charts.length}개</div>
                    </div>
                    <div class="chart-del-grp" role="button" aria-label="${eIcao} 차트 모두 지우기" data-onclick="event.stopPropagation(); chartDelAirportAsk('${aIcao}')" style="color:#f44336;font-size:12px;font-weight:bold;cursor:pointer;min-width:52px;min-height:30px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;margin-left:10px;border:1px solid #f44336;border-radius:var(--r-s);white-space:nowrap;">삭제</div>
                </div>`;
            if (isOpen) {
                grp.charts.forEach(c => {
                    const status = c.status || 'unverified';
                    const cat = inferChartCat(c);
                    const catColor = chartCatColors[cat] || '#888';
                    const safeUrl = escArg((c.url || '').replace(/'/g, '%27'));
                    const eNum = escHtml(c.chartNum), eName = escHtml(c.chartName), aNum = escArg(c.chartNum);
                    const link = isSectionLink(c);
                    const isLocal = !link && localPdfKeys.has(`${c.icao}|${c.chartNum}`);
                    const leftIcon = link
                        ? `<div style="font-size:12px;padding:0 4px;line-height:1;width:16px;text-align:center;flex-shrink:0;">🔗</div>`
                        : isLocal
                            ? `<div style="font-size:12px;padding:0 4px;line-height:1;width:16px;text-align:center;flex-shrink:0;color:#29b6f6;">📂</div>`
                            : `<div style="width:16px;flex-shrink:0;"></div>`;
                    const titleLine = link ? eName : c.chartNum === 'TEXT' ? `${eName} — 비행장 정보(AD 2.1~2.23)` : `(${eNum}) ${eName}`;
                    const subLine = link
                        ? `eAIP 공식 페이지 · 모든 ${cat} 차트 포함`
                        : `AIRAC ${escHtml(c.airac || '-')}${isLocal ? ' · 로컬 저장됨' : ''}`;
                    const bgColor = isLocal ? '#040d12' : link ? '#0d1418' : '#0a0a0a';
                    const arrowColor = isLocal ? '#29b6f6' : '#4caf50';
                    const onclickAction = link
                        ? `uiOpenExternal('${safeUrl}')`
                        : `openChart('${aIcao}','${aNum}','${safeUrl}')`;
                    html += `
                    <div data-onclick="${onclickAction}" style="display:flex;align-items:center;padding:2px 8px;border-top:1px solid #222;gap:5px;background:${bgColor};cursor:pointer;-webkit-tap-highlight-color:rgba(41,182,246,0.15);">
                        ${leftIcon}
                        <span style="background:${catColor}22;color:${catColor};border:1px solid ${catColor}55;border-radius:var(--r-xs);font-size:var(--fs-xs);padding:1px 4px;min-width:30px;text-align:center;font-weight:bold;flex-shrink:0;">${cat}</span>
                        <div style="flex:1;min-width:0;line-height:1.2;">
                            <div style="color:#fff;font-size:var(--fs-xs);font-weight:bold;">${titleLine}</div>
                            <div style="color:${isLocal ? '#5fa8c8' : 'var(--c-text-3)'};font-size:var(--fs-xs);">${subLine}</div>
                        </div>
                        <span style="color:${arrowColor};font-size:12px;flex-shrink:0;">${isLocal ? '▶' : '↗'}</span>
                        <div class="chart-del-one" role="button" aria-label="이 차트 지우기" data-onclick="event.stopPropagation(); chartDelOneAsk('${aIcao}','${aNum}')" style="color:#f44336;font-size:16px;cursor:pointer;width:44px;align-self:stretch;margin:-2px -8px -2px 12px;border-left:1px solid #2a2a2a;display:flex;align-items:center;justify-content:center;line-height:1;flex-shrink:0;">✕</div>
                    </div>`;
                });
            }
            html += `</div>`;
        });
    }
    html += `</div></div>`;

    container.innerHTML = html;
    footer.innerHTML = cduFooter("switchMode('HOME')");
}

// renderCduContent는 CDU 내부의 renderContent를 가리킴
function renderCduContent() {
    try {
        if (window._cduRenderContent) window._cduRenderContent();
    } catch(e) { console.warn('renderCduContent error:', e); }
}


// ── 위임 액션 등록 (인라인 onclick 에서 옮겨온 것들) ──
// 여기 없는 이름을 data-act 로 쓰면 콘솔에 경고가 남으므로,
// 예전처럼 버튼이 조용히 죽지 않는다.
appRegister({
  _pdfNext,
  _pdfPrev,
  _pdfToggleCalibration,
  _pdfZoomIn,
  _pdfZoomOut,
  _pdfZoomReset,
  _rulerReset,
  _rulerUndo,
  addAirwaySegment,
  addAppWps,
  addSidWps,
  addSingleFix,
  addStarWps,
  clearFP,
  closeHelp,
  closePdfViewer,
  deleteUserSid,
  fcpSync,
  fpBackToCdu,
  fpBksp,
  fpConfirmIdent,
  fpConfirmGrid,
  fpGridClear,
  fpGo,
  fpAddPP,
  fpAddPreset,
  fpWptOpen,
  fpWptNoop,
  fpWptDirect,
  fpWptDel,
  fpWptSavePt,
  fpWptSaveTo,
  fpWptSaveNew,
  fpWptRename,
  fpWptCoord,
  fpWptNum,
  fpConfirmWptNum,
  fpHoldNum,
  fpConfirmHoldNum,
  fpHoldOpen,
  fpGeoPick,
  fpGeoSearch,
  fpGoCduHome,
  fpHoldApply,
  fpHoldRemove,
  fpHoldSet,
  fpRefNum,
  fpPadClr,
  fpConfirmRefNum,
  fpRefApply,
  fpRefBksp,
  fpRefOpen,
  fpType,
  hardReload,
  oatInfo,
  openAimPackage,
  setNavSrc,
  setRnp,
  setSolo,
  sidNewAddFix,
  sidNewSave,
  sidShowOnMap,
  swReset,
  swSetMode,
  swToggle,
  switchMode,
  tiltAdj,
  toggle3dMap,
  toggleAwyLayer,
  toggleSusp,
  toggleBrg1,
  togglePosRpt,
  toggleBrg2,
  toggleFollow,
  toggleGPS,
  toggleInhib,
  toggleInhibMenu,
  toggleMapOrient,
  toggleMapRail,
  toggleNotamLayer,
  toggleAhrs,
  toggleObs,
  togglePpMenu,
  openGeoSearch,
  closeGeoSearch,
  runGeoSearch,
  geoPick,
  setVworldKey,
  toggleRuler,
  toggleHoldEntry,
  toggleTcut,
  toggleTrackRec,
  toggleWind,
  // data-onclick · data-onchange 로 부르는 것(예전에는 00-app.js 의 허용 목록 INLINE_FNS 에 따로 적었다)
  // 09-cdu(appRegister) 보다 먼저 읽히는 파일(00-ui · 06-nav · 08-ifrdb · 09-session)의 함수도 여기서 등록한다.
  uiOpenExternal, ppAddWaypoint, chAddWaypoint,
  fpConfirmCoord, fpSetIfrPhase, sidNewDelFix, fpRefPick, fpRefChoose, fpRefSetCat, fpRefType,
  loadSids, loadStars, loadApproaches, loadAirwayFixes, onSidSelect,
  fixCopyCoord, fixAddToPlan, mapTuneNav, mapAptWx, mapAptAtis, _mapOpenAirfield, _mapOpenWpt, _mapSaveWptPt,
  toggleFixLayer, toggleAwyCat, _awySetAll, _aspcToggleGrp, _aspcGroupSet, _aspcTmaSet, toggleAspcItem,
  loadNotamFile, _notamShowFlat, loadNotamRelay, openNotamFile, closeNotamPanel,
  handleZipFile, triggerZipImport, triggerFolderImport,
  toggleExpand, deleteAirportCharts, deleteSavedChart, openChart,
});
