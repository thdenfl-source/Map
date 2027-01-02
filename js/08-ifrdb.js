// IFR_FIXES 는 js/data/ifr-fixes.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// 항로망은 AIP ENR 3.1/3.2 기반 ENR_ROUTES(53개)로 런타임에 채워진다.
// (syncIfrDbFromAip에서 이 객체를 비우고 다시 채우므로 초기값은 비어 있어야 한다)
const IFR_AIRWAYS = {};

// IFR_DB 는 js/data/ifr-procedures.js 로 분리했다(로드 순서상 이 파일보다 먼저 실행된다).

// ── Korean airports providing METAR/TAF (single source of truth) ─────────────
// Used for: always-visible map weather icons, background METAR refresh, and the
// WX panel quick-select buttons. Covers civil airports plus military/joint-use
// air bases (Osan, Gunsan, Seoul, Suwon, Pyeongtaek, Yecheon, Wonju) which
// report METAR/TAF to aviationweather.gov / NOAA.
// 마스터 데이터에서 파생
const WX_AIRPORTS = AIRPORTS_KR.map(a => ({ icao: a.icao, name: a.name, lat: a.lat, lon: a.lon }));
const APT_LATLNG  = Object.fromEntries(AIRPORTS_KR.map(a => [a.icao, [a.lat, a.lon]]));
const APT_NAME    = Object.fromEntries(AIRPORTS_KR.map(a => [a.icao, a.name]));

// ── 공항 기본정보 (차트탭의 AIP TEXT PDF에서 추출·캐시) ──
//  TEXT PDF 는 ZIP 가져오기 · '🔄 차트 갱신'(수집기가 eAIP 비행장 페이지를 찍은 'AD/RKSS/(TEXT) AD 2 TEXT.pdf')으로 들어온다.
//  찍은 PDF 는 표 칸이 세로 가운데라 값(좌표)이 이름표 줄보다 한 줄 위에 오기도 한다 — AD 2.2 의 첫 좌표가 ARP 다.
//  ELEV / ARP / 활주로 / 주파수(TWR·GND·APP·ATIS 등) → METAR 팝업에 표시
async function _getAptInfo(icao) {
  try {
    const cache = appStore.get('aptInfoDB2', {});
    if (cache[icao]) return cache[icao];
    // 차트 저장소에서 해당 공항 TEXT PDF 탐색
    const keys = await idbGetAllKeys();
    const key = keys.find(k => typeof k === 'string' && k.startsWith(icao + '|') && /TEXT/i.test(k));
    if (!key) return null;
    const blob = await idbGet(key);
    if (!blob) return null;
    await appVendor('pdf');   // 처음 쓸 때 붙인다 — 앱 안의 사본이라 오프라인(비행 중)에서도 읽는다
    const doc = await pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
    const info = { elevM: null, arp: '', rwys: [], freqs: {} };
    let sec = '';
    for (let p = 1; p <= doc.numPages; p++) {
      const rows = _pdfPageRows(await doc.getPage(p).then(pg => pg.getTextContent()));
      for (const r of rows) {
        const T = r.text;
        // 섹션 헤더만 인정: 'AD 2.n 제목' 형태 + 참조 문구(REFER/SEE 등) 제외 + 번호 역행 금지
        const sm = T.match(/\bAD 2\.(\d+)\b\s+[A-Z]/);
        if (sm && !/REFER|SEE |PARAGRAPH|ITEM/.test(T) && (+sm[1]) >= (+sec || 0)) sec = sm[1];
        if (sec === '2') {
          let m = T.match(/(?:^|[^\d.])(\d{6})N\s*(\d{7})E/);
          if (m && !info.arp) info.arp = m[1] + 'N ' + m[2] + 'E';
          m = T.match(/ELEVATION[^0-9]{0,40}?([\d.]+)\s*M\b/i);
          if (m && info.elevM == null) info.elevM = parseFloat(m[1]);
        } else if (sec === '12') {
          const dm = T.match(/^(\d{2}[LRC]?)\b/);
          const sz = T.match(/(\d[\d ]{2,4})\s*[X×]\s*(\d{2,3})\b/);
          if (dm && sz && info.rwys.length < 8 && !info.rwys.some(x => x.startsWith(dm[1] + ' ')))   // 같은 활주로 끝의 RESA 등은 빼고 처음 것만
            info.rwys.push(dm[1] + ' ' + sz[1].replace(/ /g, '') + '×' + sz[2] + 'm');
        } else if (sec === '18') {
          const kw = T.match(/\b(TWR|TOWER|GND|GROUND|APP|APPROACH|ATIS|DEL|DELIVERY|DEP|RADAR|PMSV|OPS)\b/);
          if (kw) {
            const fr = T.match(/\b(1[0-3]\d\.\d{1,3}|[23]\d{2}\.\d{1,3})\b/g) || [];
            if (fr.length) {
              const k = { TOWER: 'TWR', GROUND: 'GND', APPROACH: 'APP', DELIVERY: 'DEL' }[kw[1]] || kw[1];
              info.freqs[k] = (info.freqs[k] || []);
              fr.forEach(f => { if (!info.freqs[k].includes(f) && info.freqs[k].length < 4) info.freqs[k].push(f); });
            }
          }
        }
      }
      // (조기 종료 제거 — 참조 문구로 인한 섹션 오인 시 데이터 누락 방지)
    }
    if (info.elevM == null && !info.arp && !info.rwys.length && !Object.keys(info.freqs).length) return null;
    cache[icao] = info;
    appStore.set('aptInfoDB2', cache);
    return info;
  } catch(e) { return null; }
}
function _aptInfoHtml(info) {
  if (!info) return '';
  const li = [];
  if (info.elevM != null) li.push(`ELEV ${Math.round(info.elevM * 3.28084)} ft (${info.elevM} m)`);
  if (info.arp) li.push(`ARP ${info.arp}`);
  if (info.rwys.length) li.push('RWY ' + info.rwys.join(' · '));
  const order = ['ATIS', 'DEL', 'GND', 'TWR', 'APP', 'DEP', 'RADAR', 'PMSV', 'OPS'];
  order.forEach(k => { if (info.freqs[k]) li.push(`${k} ${info.freqs[k].join(' ')}`); });
  Object.keys(info.freqs).forEach(k => { if (!order.includes(k)) li.push(`${k} ${info.freqs[k].join(' ')}`); });
  if (!li.length) return '';
  return `<div style="border-top:1px solid #1e3a2a;margin-top:8px;padding-top:6px;">
    <div style="color:#ffcc00;font-size:20px;font-weight:bold;margin-bottom:5px;letter-spacing:0.5px;">공항 정보 (AIP)</div>` +
    li.map(x => `<div style="color:#cfe8dc;font-size:18px;line-height:1.6;margin-bottom:4px;">${escHtml(x)}</div>`).join('') + '</div>';
}

let _aptWxCtl = null;

async function showAptWx(icao, name, latlng) {
  if (_aptWxCtl) _aptWxCtl.abort();
  _aptWxCtl = new AbortController();
  const ctl = _aptWxCtl;

  const div = document.createElement('div');
  div.style.cssText = 'background:#0a1a0a;padding:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;';
  div.innerHTML = `<div style="color:#00ff88;font-size:15px;font-weight:bold;margin-bottom:6px;">${escHtml(icao)} — ${escHtml(name)}</div><div style="color:#888;font-size:13px;">조회 중...</div>`;

  const popup = L.popup({ maxWidth: 340, className: 'apt-wx-popup', closeButton: true, autoClose: false })
    .setLatLng(latlng).setContent(div).openOn(leafMap);

  const AMO_LINK = `<div style="margin-top:4px;font-size:12px;"><a href="https://global.amo.go.kr/observation/metar.do" target="_blank" style="color:#66aaff;">AMO METAR 조회</a></div>`;
  const sig = ctl.signal;

  try {
    // TAF(공식 중계 taf.json) — METAR 와 함께 받기 시작하고, 오면 METAR 바로 아래에 붙인다
    const tafP = typeof tafGet === 'function' ? tafGet(icao).catch(() => null) : Promise.resolve(null);
    // 공식(aviationweather.gov 중계) 먼저 — 없거나 오래됐으면 IVAO · VATSIM · metar-taf.com(비공식)
    let m = null;
    try { m = await metarGet(icao, sig, { scrape: true }); } catch { m = null; }
    if (ctl.signal.aborted) return;
    if (m && m.raw.length >= 8) {
      renderWxMetar(m.raw, div, icao, m);
      if (!m.official) div.insertAdjacentHTML('beforeend', AMO_LINK);
    } else {
      div.innerHTML = `<div style="color:#00ff88;font-size:15px;font-weight:bold;">${escHtml(icao)} — ${escHtml(name)}</div><div style="color:#ff8800;font-size:13px;margin-top:4px;">METAR 없음</div>${AMO_LINK}`;
    }
    const tafSlot = document.createElement('div');
    tafSlot.className = 'apt-taf';
    div.appendChild(tafSlot);
    popup.update();
    tafP.then(t => {
      if (ctl.signal.aborted || !t || typeof tafBlockHtml !== 'function') return;
      tafSlot.style.cssText = 'border-top:1px solid #1e3a2a;margin-top:8px;padding-top:6px;';
      tafSlot.innerHTML = tafBlockHtml(t, { fs: 15, open: true });
      popup.update();
    }).catch(() => {});
    // 공항 기본정보 섹션(차트탭 AIP TEXT에서 추출) — 비동기 로드 후 팝업에 덧붙임
    _getAptInfo(icao).then(info => {
      if (ctl.signal.aborted) return;
      const html = _aptInfoHtml(info);
      if (!html) return;
      const sec = document.createElement('div');
      sec.innerHTML = html;
      div.appendChild(sec);
      popup.update();
    }).catch(() => {});
  } catch (e) {
    if (ctl.signal.aborted) return;
    div.innerHTML = `<div style="color:#ff5544;font-size:13px;padding:4px;">${escHtml(icao)}: 조회 실패</div>`;
    popup.update();
  }
}

// ── ATIS 창 ─────────────────────────────────────────────────────
// 지도 공항 아이콘 → 'ATIS' 버튼으로 연다. 문자 ATIS(D-ATIS)를 받을 수
// 있으면 그 원문을 그대로 띄운다 — 미국 공항은 FAA, 국내 공항은 항공기
// ACARS 요청에서 모은 atis.guru. 받은 원문이 오래됐거나 없으면 ATIS
// 주파수와 같은 관측을 담은 METAR 로 받친다 — 없는 것을 있는 척하지 않는다.
let _aptAtisCtl = null;
let _aptAtisPopup = null;   // 앞서 연 ATIS 창 — 새로 열 때 닫는다(창이 쌓이지 않게)
const ATIS_FRESH_MIN = 90;  // 이보다 오래된 원문은 '지났을 수 있다' 고 알린다
const ATIS_DROP_MIN = 24 * 60;   // 이보다 오래된 원문은 아예 보이지 않는다(몇 달 묵은 것도 섞여 온다)

function _atisAgeTxt(min) {
  if (min === null) return '';
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 24 ? `${Math.floor(h / 24)}일 전` : `${h}시간${m ? ` ${m}분` : ''} 전`;
}

function _atisBlock(d) {
  const top = appCollect('atis:top', d).join('');   // 맨 위 한눈 요약(23-terrain)
  const acars = d.src !== 'FAA';
  const age = (typeof _atisAgeMin === 'function') ? _atisAgeMin(d) : null;
  const stale = acars && (age === null || age > ATIS_FRESH_MIN);
  const tag = [d.type, d.code ? `INFO ${d.code}` : '', d.time].filter(Boolean).map(escHtml).join(' · ');
  const ageTxt = _atisAgeTxt(age);
  return top + `<div style="margin-top:8px;">` +
    `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px;">` +
      `<span style="color:#00ff88;font-size:16px;font-weight:bold;">D-ATIS</span>` +
      (tag ? `<span style="color:#77aa88;font-size:15px;">${tag}</span>` : '') +
      (ageTxt ? `<span style="color:${stale ? '#ffaa44' : '#66ccff'};font-size:15px;">${ageTxt}</span>` : '') +
    `</div>` +
    (acars ? `<div style="color:#88aa99;font-size:13px;margin-bottom:3px;">` +
               `atis.guru · 항공기 ACARS 요청으로 수집된 원문</div>` : '') +
    (stale ? `<div style="color:#ffaa44;font-size:14px;margin-bottom:3px;">` +
               `${age === null ? '발표 시각을 알 수 없습니다' : '지난 ATIS 일 수 있습니다'} — 주파수로 확인하십시오.</div>` : '') +
    `<div style="color:#cfe8dc;font-size:16px;line-height:1.6;word-break:break-word;` +
      `border-left:2px solid ${stale ? '#5a4420' : '#1a3a1a'};padding-left:6px;max-height:40vh;overflow-y:auto;">` +
      `${escHtml(d.text)}</div></div>`;
}

async function showAptAtis(icao, name, latlng) {
  if (_aptAtisCtl) _aptAtisCtl.abort();
  // 창을 닫지 않으면(autoClose:false) 공항을 옮겨 누를 때마다 지도에 쌓인다
  if (_aptAtisPopup) { try { leafMap.closePopup(_aptAtisPopup); } catch (e) { _swallow(e); } }
  _aptAtisCtl = new AbortController();
  const ctl = _aptAtisCtl;
  const sig = ctl.signal;

  const div = document.createElement('div');
  div.style.cssText = 'background:#0a1a0a;padding:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;';
  const head = `<div style="color:#00ff88;font-size:20px;font-weight:bold;margin-bottom:5px;letter-spacing:0.5px;">` +
               `${escHtml(icao)} — ATIS${name ? ` <span style="color:#77aa88;font-size:16px;font-weight:normal;">${escHtml(String(name))}</span>` : ''}</div>`;
  div.innerHTML = head + `<div style="color:#888;font-size:16px;">조회 중...</div>`;

  const popup = L.popup({ maxWidth: 340, className: 'apt-wx-popup', closeButton: true, autoClose: false })
    .setLatLng(latlng).setContent(div).openOn(leafMap);
  _aptAtisPopup = popup;
  // 읽는 동안에는 왼쪽 버튼 줄을 비켜 둔다(창이 그 아래 깔려 글자가 잘린다)
  try {
    document.body.classList.add('map-read-open');
    popup.on('remove', () => document.body.classList.remove('map-read-open'));
  } catch (e) { _swallow(e); }

  // FAA 는 미국 공항에만 있으므로 그때만 부른다. FAA(공식 원문) → 모아 둔 atis.guru(_atisRelay) →
  // 프록시로 직접 받은 atis.guru 순으로 앞세운다. 두 atis.guru 가 모두 있으면 더 새것을 쓴다.
  // 프록시로 직접 받기는 모아 둔 것에 새 원문(ATIS_FRESH_MIN 안)이 없을 때만 한다 — 공짜 프록시를 덜 쓴다.
  const relay = _atisRelay(icao, sig);
  const hasFresh = l => l.some(d => { const a = _atisAgeMin(d); return a !== null && a <= ATIS_FRESH_MIN; });
  const jobs = [/^[KP][A-Z0-9]{3}$/.test(icao) ? _faaDatis(icao, sig) : Promise.reject(new Error('not US')),
                relay, relay.then(l => (hasFresh(l) ? [] : _atisGuru(icao, sig)), () => _atisGuru(icao, sig))];
  const tries = await Promise.allSettled(jobs);
  if (ctl.signal.aborted) return;
  const val = i => (tries[i].status === 'fulfilled' ? tries[i].value : []);
  const newest = l => Math.min(...l.map(d => { const a = _atisAgeMin(d); return a === null ? 1e9 : a; }));
  let got = val(0);
  let dropped = null;   // 너무 묵어 숨긴 원문 중 가장 새것의 나이(분)
  if (!got.length) {
    const a = val(1), b = val(2);
    got = !a.length ? b : !b.length ? a : (newest(b) < newest(a) ? b : a);
    // 하루 넘게 묵은 ACARS 원문은 경고를 붙여도 오해를 부른다 — 숨기고 나이만 알린다
    const keep = got.filter(d => { const m = _atisAgeMin(d); return m === null || m <= ATIS_DROP_MIN; });
    if (keep.length < got.length) dropped = newest(got.filter(d => !keep.includes(d)));
    got = keep;
  }

  // 받은 원문이 모두 지났거나(ACARS 수집분) 아예 없으면 주파수와 METAR 로 받친다
  const fresh = got.some(d => d.src === 'FAA' ||
    ((a => a !== null && a <= ATIS_FRESH_MIN)(_atisAgeMin(d))));
  const fr = (typeof atisFreqOf === 'function') ? atisFreqOf(icao) : [];
  let html = head;
  if (got.length) {
    html += got.map(_atisBlock).join('');
  } else {
    html += `<div style="color:#ffcc00;font-size:16px;line-height:1.6;margin-top:4px;">` +
      `지금 받아 볼 수 있는 문자 ATIS(D-ATIS)가 없습니다.` +
      `</div>` +
      `<div style="color:#88aa99;font-size:15px;line-height:1.6;margin-top:3px;">` +
      `국내 공항의 문자 ATIS 는 항공기가 ACARS 로 요청할 때만 수집됩니다 — 아래 주파수로 들으십시오.` +
      `</div>`;
    const why = dropped !== null
      ? `atis.guru 마지막 원문이 ${_atisAgeTxt(dropped)} 것이라 표시하지 않습니다`
      : tries[1].status === 'rejected' && typeof _atisWhyTxt === 'function' ? _atisWhyTxt(tries[1].reason) : '';
    if (why) html += `<div style="color:var(--c-text-3);font-size:13px;margin-top:3px;">${escHtml(why)}</div>`;
  }
  if (fr.length) {
    html += `<div style="margin-top:7px;display:flex;align-items:center;gap:7px;flex-wrap:wrap;">` +
      `<span style="color:var(--c-text-3);font-size:18px;">ATIS</span>` +
      fr.map(f => `<span style="color:#66ccff;font-size:20px;font-weight:bold;">${escHtml(f)}</span>`).join('') +
      `</div>`;
  }
  div.innerHTML = html;
  popup.update();

  // 믿을 만한 최신 원문이 없을 때만 METAR 를 덧붙인다 — 있으면 그 원문이 곧 기상이다
  if (!fresh) {
    const wx = document.createElement('div');
    wx.style.cssText = 'border-top:1px solid #1e3a2a;margin-top:9px;padding-top:7px;';
    wx.innerHTML = `<div style="color:#888;font-size:15px;">METAR 조회 중...</div>`;
    div.appendChild(wx);
    popup.update();
    try {
      const m = await metarGet(icao, sig, { scrape: true });
      if (ctl.signal.aborted) return;
      if (m && m.raw && m.raw.length >= 8) renderWxMetar(m.raw, wx, icao, m);
      else wx.innerHTML = `<div style="color:#ff8800;font-size:15px;">METAR 없음</div>`;
    } catch (e) {
      if (ctl.signal.aborted) return;
      wx.innerHTML = `<div style="color:#ff8800;font-size:15px;">METAR 조회 실패</div>`;
    }
    popup.update();
  }
}

function initAirportLayer() {
  Object.entries(APT_LATLNG).forEach(([icao, latlng]) => {
    const name = APT_NAME[icao] || IFR_DB[icao]?.name || '';
    const icon = L.divIcon({
      html: `<div style="text-align:center;cursor:pointer;">
        <div style="width:14px;height:14px;background:#ffcc00;border:2px solid #000;margin:0 auto;transform:rotate(45deg);box-shadow:0 0 5px rgba(255,204,0,0.7);"></div>
        <div class="apt-lbl" style="color:#ffcc00;font:bold 11px -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;white-space:nowrap;margin-top:3px;text-shadow:1px 1px 2px #000,-1px -1px 2px #000;">${icao}</div>
      </div>`,
      iconSize: [52, 28], iconAnchor: [26, 8], className: ''
    });
    L.marker(latlng, { icon, title: `${icao} ${name}`, zIndexOffset: 200 })
      .bindPopup(() => {   // 열 때 생성: AIRFIELD_INFO·잠금해제 상태를 그 시점에 확인
        const extra = [{ label: '☁ METAR/TAF',
                         onclick: `mapAptWx('${icao}',${latlng[0]},${latlng[1]})`,
                         fg: '#0b6b8a', bg: '#e6f4f9' },
                       { label: '📻 ATIS',
                         onclick: `mapAptAtis('${icao}',${latlng[0]},${latlng[1]})`,
                         fg: '#6a4a00', bg: '#fdf0d5' }];
        if (_aptInfoAvailable(icao))
          extra.push({ label: 'ℹ 공항 정보', onclick: `_mapOpenAirfield('${icao}')`,
                       fg: '#7a5b00', bg: '#fff6e0' });
        return _mapSymPopup({ title: `◆ ${icao}`, color: '#a86b00', name: icao,
                              lat: latlng[0], lon: latlng[1], sub: name, extra });
      }, { maxWidth: 300 })
      .on('click', (e) => L.DomEvent.stopPropagation(e))
      .addTo(leafMap);
  });
}
initAirportLayer();

// ══════════════════════════════════════════════════════
// SID: AIP 등록 절차 + 사용자 정의 절차
// ══════════════════════════════════════════════════════
function customSids() {
  try { return appStore.get('customSids', {}); } catch(e) { return {}; }
}
function saveCustomSids(o) {
  appStore.set('customSids', o);
}
// 해당 공항의 SID 목록(AIP + 사용자). 표시 순서 = 인덱스
function allSids(icao) {
  const aip  = (IFR_DB[icao] && IFR_DB[icao].sids) || [];
  const user = customSids()[icao] || [];
  return aip.map(s => Object.assign({}, s, { _src: 'AIP' }))
     .concat(user.map((s, i) => Object.assign({}, s, { _src: 'USER', _ui: i })));
}
// AIP 공개 공항 목록(ICAO, 이름) — 사용자 SID는 모든 AIP 공항에서 만들 수 있다
function aipAirportList() {
  const out = [];
  try {
    AIRFIELD_INFO.forEach(a => {
      if (!a.pub || !a.code || a.code.length !== 2) return;
      out.push({ icao: 'RK' + a.code, name: a.name });
    });
  } catch(e) { _swallow(e); }
  Object.keys(IFR_DB).forEach(k => {
    if (!out.some(o => o.icao === k)) out.push({ icao: k, name: IFR_DB[k].name || '' });
  });
  return out.sort((a, b) => a.icao.localeCompare(b.icao));
}
// 절차 경유점 중 좌표를 해석하지 못한 이름 목록(입력 오류 검증용)
function procUnresolved(proc) {
  return (proc && proc.wps || []).filter(w => {
    if (IFR_FIXES[w.ident]) return false;
    return !(typeof w.lat === 'number' && typeof w.lon === 'number' && !isNaN(w.lat));
  }).map(w => w.ident);
}
// 경유점 좌표 해석(픽스 DB 우선)
// 절차의 경유점 좌표를 정한다. 픽스 DB 에 이름이 있으면 그 값을 쓰고, 없으면
// 절차에 적힌 값을 쓴다. SID 는 좌표를 생략하고 이름만 적은 항목이 많아서
// (RKSI·RKSS 등 476건) 이 조회가 없으면 그대로 죽는다.
function _resolveWp(w) {
  const f = IFR_FIXES[w.ident];
  if (f) return { ident: w.ident, lat: f.lat, lon: f.lon, arc: w.arc };
  return { ident: w.ident, lat: w.lat, lon: w.lon, arc: w.arc };
}

function loadSids() {
  const icao = document.getElementById('dep-icao').value;
  const sel  = document.getElementById('dep-sid');
  const rwyEl = document.getElementById('dep-rwy');
  if (!sel) return;
  const list = allSids(icao);

  // ── RWY 필터 옵션 채우기(현재 선택 유지) ──
  if (rwyEl) {
    const cur = rwyEl.value;
    const rwys = [];
    list.forEach(s => String(s.rwy || '').split('/').forEach(r => {
      r = r.trim(); if (r && !rwys.includes(r)) rwys.push(r);
    }));
    rwys.sort();
    rwyEl.innerHTML = '<option value="">전체</option>' +
      rwys.map(r => `<option value="${escHtml(r)}">${escHtml(r)}</option>`).join('');
    if (rwys.includes(cur)) rwyEl.value = cur;
  }
  const rwyF = rwyEl ? rwyEl.value : '';

  sel.innerHTML = '';
  list.forEach((sid, i) => {
    if (rwyF && !String(sid.rwy || '').split('/').map(x => x.trim()).includes(rwyF)) return;
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = (sid._src === 'USER' ? '★ ' : '') + sid.name + ' (' + (sid.rwy || '-') + ')';
    sel.appendChild(opt);
  });
  if (!sel.options.length) sel.innerHTML = '<option value="">— 해당 RWY 절차 없음 —</option>';
  onSidSelect();
}

// SID 선택 시: 경유점·검증 결과 표시 + 지도 미리보기 갱신
function onSidSelect() {
  const icao = document.getElementById('dep-icao')?.value;
  const sel  = document.getElementById('dep-sid');
  const box  = document.getElementById('sid-detail');
  if (!box) return;
  const sid = (sel && sel.value !== '') ? allSids(icao)[parseInt(sel.value)] : null;
  if (!sid) { box.innerHTML = ''; clearProcPreview(); return; }
  const bad = procUnresolved(sid);
  const chain = (sid.wps || []).map(w => {
    const ok = !bad.includes(w.ident);
    return `<span style="color:${ok ? '#9fe6c0' : '#ff8a65'};font-weight:bold;">${escHtml(w.ident)}${ok ? '' : ' ⚠'}</span>`;
  }).join('<span style="color:var(--c-text-3);"> › </span>');
  box.innerHTML =
    `<div style="border:1px solid #1e3a2a;border-radius:var(--r-xs);background:#08140e;padding:5px 7px;margin:4px 0;">` +
      `<div style="color:#6a8494;font-size:var(--fs-xs);letter-spacing:0.5px;margin-bottom:3px;">` +
        `${sid._src === 'USER' ? '★ 사용자 절차' : 'AIP 절차'} · ${(sid.wps || []).length}개 경유점</div>` +
      `<div style="font-size:var(--fs-xs);line-height:1.6;">${chain || '—'}</div>` +
      (bad.length
        ? `<div style="color:#ff8a65;font-size:var(--fs-xs);margin-top:4px;">⚠ 좌표 미해석: ${bad.map(escHtml).join(', ')} — 픽스 DB에 없는 이름입니다.</div>`
        : '') +
    `</div>`;
  procPreview((sid.wps || []).map(_resolveWp));
}

// ── 절차 지도 미리보기 ──
let _procPreviewLayer = null;
function clearProcPreview() {
  if (_procPreviewLayer) { try { leafMap.removeLayer(_procPreviewLayer); } catch(e) { _swallow(e); } _procPreviewLayer = null; }
}
function procPreview(wps) {
  clearProcPreview();
  const pts = (wps || []).filter(w => typeof w.lat === 'number' && !isNaN(w.lat)).map(w => [w.lat, w.lon]);
  if (!pts.length) return;
  const g = L.layerGroup();
  if (pts.length > 1) {
    L.polyline(pts, { color:'#ffd54f', weight:2.5, opacity:0.95, dashArray:'8 5', interactive:false }).addTo(g);
  }
  wps.filter(w => typeof w.lat === 'number' && !isNaN(w.lat)).forEach((w, i) => {
    L.circleMarker([w.lat, w.lon], { radius:4, color:'#ffd54f', weight:2, fillColor:'#000', fillOpacity:1, interactive:false }).addTo(g);
    L.marker([w.lat, w.lon], { interactive:false, icon: L.divIcon({ className:'', iconSize:[0,0],
      html:`<div style="transform:translate(7px,-15px);color:#ffd54f;font-size:var(--fs-xs);font-weight:bold;white-space:nowrap;text-shadow:1px 1px 2px #000;">${i+1}. ${escHtml(w.ident)}</div>` }) }).addTo(g);
  });
  _procPreviewLayer = g.addTo(leafMap);
}
// 미리보기를 지도 화면으로 열고 범위 맞추기
function sidShowOnMap() {
  if (!_procPreviewLayer) return;
  try {
    const b = L.latLngBounds([]);
    _procPreviewLayer.eachLayer(l => { if (l.getLatLng) b.extend(l.getLatLng()); });
    cduOpenMap();
    setTimeout(() => { try { leafMap.invalidateSize(); if (b.isValid()) leafMap.fitBounds(b, { padding:[45,45] }); } catch(e) { _swallow(e); } }, 120);
  } catch(e) { _swallow(e); }
}

function addSidWps() {
  const icao   = document.getElementById('dep-icao').value;
  const selEl  = document.getElementById('dep-sid');
  const sidIdx = parseInt(selEl && selEl.value);
  if (isNaN(sidIdx)) return;
  const sid = allSids(icao)[sidIdx];
  if (!sid) return;
  const mode = document.getElementById('dep-mode')?.value || 'append';
  if (mode === 'replace') clearFP();
  const ap = AIRPORTS.find(a => a.ident === icao);
  if (ap && S.wps.length === 0) pushWP({ident:ap.ident, lat:ap.lat, lon:ap.lon}, 'DEP');
  (sid.wps || []).forEach(wp => {
    const r = _resolveWp(wp);
    if (typeof r.lat !== 'number' || isNaN(r.lat)) return;   // 좌표 미해석 경유점은 제외
    pushWP({ident:r.ident, lat:r.lat, lon:r.lon, arc:r.arc}, 'DEP');
  });
  clearProcPreview();
  fpGo('LIST');
}

// 사용자 SID 삭제
async function deleteUserSid() {
  const icao = document.getElementById('dep-icao').value;
  const sel  = document.getElementById('dep-sid');
  const sid  = (sel && sel.value !== '') ? allSids(icao)[parseInt(sel.value)] : null;
  if (!sid || sid._src !== 'USER') { uiAlert('사용자가 만든 절차만 삭제할 수 있습니다.'); return; }
  if (!await uiConfirm(`사용자 절차 "${sid.name}" 을(를) 삭제할까요?`,
        { okText: '삭제', cancelText: '취소' })) return;
  const all = customSids();
  (all[icao] || []).splice(sid._ui, 1);
  saveCustomSids(all);
  loadSids();
}

function loadAirwayFixes() {
  const awy    = document.getElementById('enr-airway').value;
  const fixes  = IFR_AIRWAYS[awy];
  const entryEl = document.getElementById('enr-entry');
  const exitEl  = document.getElementById('enr-exit');
  entryEl.innerHTML = ''; exitEl.innerHTML = '';
  if (!fixes) return;
  fixes.forEach(f => {
    const o1 = document.createElement('option'); o1.value = f; o1.textContent = f; entryEl.appendChild(o1);
    const o2 = document.createElement('option'); o2.value = f; o2.textContent = f; exitEl.appendChild(o2);
  });
  if (fixes.length > 1) exitEl.selectedIndex = fixes.length - 1;
}

function addAirwaySegment() {
  const awy   = document.getElementById('enr-airway').value;
  const fixes = IFR_AIRWAYS[awy];
  const entry = document.getElementById('enr-entry').value;
  const exit  = document.getElementById('enr-exit').value;
  if (!fixes) return;
  const i1 = fixes.indexOf(entry), i2 = fixes.indexOf(exit);
  if (i1 < 0 || i2 < 0 || i1 >= i2) return;
  for (let i = i1; i <= i2; i++) {
    const f = fixes[i], fix = IFR_FIXES[f];
    if (fix) pushWP({ident:f, lat:fix.lat, lon:fix.lon}, 'ENR');
  }
  fpGo('LIST');
}

function addSingleFix() {
  const f   = document.getElementById('enr-fix').value;
  const fix = IFR_FIXES[f];
  if (fix) { pushWP({ident:f, lat:fix.lat, lon:fix.lon}, 'ENR'); fpGo('LIST'); }
}

function loadStars() {
  const icao = document.getElementById('app-icao').value;
  const sel  = document.getElementById('app-star');
  if (!sel) return;
  sel.innerHTML = '';
  const db = IFR_DB[icao];
  if (!db || !db.stars || db.stars.length === 0) {
    const opt = document.createElement('option');
    opt.value = ''; opt.textContent = '(없음)';
    sel.appendChild(opt);
    return;
  }
  db.stars.forEach((s, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = s.name + ' (' + s.rwy + ')';
    sel.appendChild(opt);
  });
}

function addStarWps() {
  const icao = document.getElementById('app-icao').value;
  const idx  = parseInt(document.getElementById('app-star').value);
  const db   = IFR_DB[icao];
  if (!db || !db.stars || isNaN(idx)) return;
  const star = db.stars[idx];
  if (!star) return;
  // SID 와 같은 방식으로 좌표를 푼다. 종전에는 STAR·접근절차만 절차에 적힌 값을
  // 그대로 썼는데, 좌표 없는 항목이 섞이면 NaN 경유점이 비행계획에 들어갔다.
  star.wps.forEach(wp => {
    const r = _resolveWp(wp);
    if (typeof r.lat !== 'number' || isNaN(r.lat)) return;
    pushWP({ident:r.ident, lat:r.lat, lon:r.lon, arc:r.arc}, 'APP');
  });
  fpGo('LIST');
}

function loadApproaches() {
  const icao = document.getElementById('app-icao').value;
  const sel  = document.getElementById('app-proc');
  if (!sel) return;
  sel.innerHTML = '';
  const db = IFR_DB[icao];
  if (!db) return;
  db.approaches.forEach((ap, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = ap.name;
    sel.appendChild(opt);
  });
}

function addAppWps() {
  const icao = document.getElementById('app-icao').value;
  const idx  = parseInt(document.getElementById('app-proc').value);
  const db   = IFR_DB[icao];
  if (!db || isNaN(idx)) return;
  const app = db.approaches[idx];
  if (!app) return;
  app.wps.forEach(wp => {
    const r = _resolveWp(wp);
    if (typeof r.lat !== 'number' || isNaN(r.lat)) return;
    pushWP({ident:r.ident, lat:r.lat, lon:r.lon, arc:r.arc}, 'APP');
  });
  try { appAutoTune(icao, app); } catch (e) { _swallow(e); }   // NAV1 = 그 공항 VOR · NAV2 = 그 활주로 LOC
  fpGo('LIST');
}

// ── 접근절차를 불러오면 무선을 맞춘다 ──
// NAV1 = 그 접근 공항의 VOR, NAV2 = 그 접근 활주로의 LOC(로컬라이저) 주파수.
// VOR 은 튜닝해 쓸 수 있는(좌표가 있는 · ENR_VORS) 국 가운데에서 고른다 —
//   ① 접근절차 경로에 든 VOR(예: 김해 VOR RWY 36R 의 KMH)
//   ② 비행장 자료(AIRFIELD_INFO)의 VOR 주파수 — 공항에서 APP_VOR_NEAR_NM 안의 국만
//      (제주 109.0 처럼 주파수가 같은 먼 국(청주 CHO)을 잡지 않게)
//   ③ 공항에서 가장 가까운 VOR(APP_VOR_MAX_NM 안)
// LOC 는 절차 이름의 활주로(… RWY 36R)와 같은 활주로의 것, 없으면 같은 방향(36), 그도 없으면
// 그 공항의 다른 LOC. 맞출 국이 없으면 그 무선은 그대로 둔다.
const APP_VOR_NEAR_NM = 25, APP_VOR_MAX_NM = 30;
function appTuneTargets(icao, app) {
  const apt = AIRPORTS.find(a => a.ident === icao) || null;
  const vors = ENR_VORS.filter(v => v.freq && Number.isFinite(v.lat));
  let vor = null;
  for (const w of (app.wps || [])) {                                  // ①
    const v = vors.find(x => x.id === w.ident);
    if (v) { vor = v; break; }
  }
  if (!vor && apt) {
    const info = AIRFIELD_INFO.find(f => 'RK' + f.code === icao);
    const freqs = (info && info.vor && info.vor.match(/\b1[01]\d\.\d{1,3}\b/g)) || [];
    for (const f of freqs) {                                         // ②
      const v = vors.find(x => Math.abs(parseFloat(x.freq) - parseFloat(f)) < 0.001 &&
                               distance(apt.lat, apt.lon, x.lat, x.lon) <= APP_VOR_NEAR_NM);
      if (v) { vor = v; break; }
    }
    if (!vor) {                                                      // ③
      let best = APP_VOR_MAX_NM;
      vors.forEach(x => { const d = distance(apt.lat, apt.lon, x.lat, x.lon); if (d <= best) { best = d; vor = x; } });
    }
  }
  const m = /RWY\s*(\d{2}[LRC]?)/i.exec(app.name || '');
  const rwy = m ? m[1].toUpperCase() : null;
  const locs = LOC_STATIONS.filter(L => L.apt === icao);
  const loc = (rwy && locs.find(L => L.rwy === rwy)) ||
              (rwy && locs.find(L => String(L.rwy).slice(0, 2) === rwy.slice(0, 2))) || locs[0] || null;
  return { vor, loc, rwy };
}
function appAutoTune(icao, app) {
  const { vor, loc } = appTuneTargets(icao, app);
  if (vor) setNavRadio('NAV1', vor.freq, vor.id);
  if (loc) setNavRadio('NAV2', loc.freq, loc.id);
  // 접근 절차가 맞춘 국(특히 LOC)을 자동 튜닝이 덮어쓰지 않게 — 자동 튜닝은 끈다(16-navauto.js)
  try { if ((vor || loc) && typeof navAutoManual === 'function') navAutoManual('approach'); } catch (e) { _swallow(e); }
  try { if (typeof cduNavSync === 'function') cduNavSync(); } catch (e) { _swallow(e); }
  const msg = [vor ? `NAV1 ${vor.id} ${vor.freq}` : '', loc ? `NAV2 ${loc.id} ${loc.freq}(RWY ${loc.rwy} LOC)` : '']
    .filter(Boolean).join(' · ');
  if (msg) { try { uiToast(`${msg} — 자동 튜닝`); } catch (e) { _swallow(e); } }
  return { vor, loc };
}
