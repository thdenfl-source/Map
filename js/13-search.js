// ══════════════════════════════════════════════════════════════════
//  13-search — 지점 이름 통합 검색(PLAN 이름 입력)
// ══════════════════════════════════════════════════════════════════
// 종전에는 이름 입력이 공항 ICAO 만 찾았다(VOR · 픽스 · NDB 는 지도에서 찍어야 했다).
// 이제 공항 · VOR · IFR 픽스 · 터미널 픽스 · NDB · VFR 보고지점 · 헬기장(받아 둔 것) · 내 포인트 · 계획 지점을
// 한꺼번에 찾고, 치는 동안 후보를 보여 준다(눌러서 바로 넣기). 'SEL270/15' 같은
// 방위·거리 지점(13-ops.js pbdResolve)도 여기서 푼다.

const ID_KIND = { apt: '공항', vor: 'VOR', fix: '픽스', tfix: '터미널 픽스', ndb: 'NDB', vrp: 'VFR 보고지점', heli: '헬기장', user: '내 포인트', plan: '계획 지점' };
const ID_ORDER = ['apt', 'vor', 'fix', 'ndb', 'tfix', 'vrp', 'heli', 'user', 'plan'];
let _idIdx = null, _idIdxAt = 0;
function identIndex() {
  if (_idIdx && Date.now() - _idIdxAt < 30000) return _idIdx;
  const out = [];
  const add = (kind, ident, lat, lon, name) => { if (ident && Number.isFinite(+lat) && Number.isFinite(+lon)) out.push({ kind, ident: String(ident).toUpperCase(), lat: +lat, lon: +lon, name: name || '' }); };
  try { AIRPORTS_KR.forEach(a => add('apt', a.icao, a.lat, a.lon, a.name)); } catch (e) { _swallow(e); }
  try { if (typeof ENR_VORS !== 'undefined') ENR_VORS.forEach(v => add('vor', v.id, v.lat, v.lon, v.name)); } catch (e) { _swallow(e); }
  try { if (typeof IFR_FIXES !== 'undefined') Object.keys(IFR_FIXES).forEach(k => add('fix', k, IFR_FIXES[k].lat, IFR_FIXES[k].lon)); } catch (e) { _swallow(e); }
  try { if (typeof TERMINAL_FIXES !== 'undefined') Object.keys(TERMINAL_FIXES).forEach(k => add('tfix', k, TERMINAL_FIXES[k][0], TERMINAL_FIXES[k][1])); } catch (e) { _swallow(e); }
  try { if (typeof NAVAID_NDB !== 'undefined') NAVAID_NDB.forEach(n => add('ndb', n.id, n.lat, n.lon, n.name)); } catch (e) { _swallow(e); }
  // VFR 보고지점 — 'RKNY-N' · 'CP-12' 처럼 찾고, 지물 이름(Naksan beach) · 공항 · 관제기관으로도 찾는다
  try { if (typeof VFR_POINTS !== 'undefined') VFR_POINTS.forEach(p => add('vrp', p.id, p.lat, p.lon, [p.name, p.apt, p.grp, p.unit && p.freq ? `${p.unit} ${p.freq}` : ''].filter(Boolean).join(' · '))); } catch (e) { _swallow(e); }
  try { if (typeof hzHelis === 'function') hzHelis().forEach(h => add('heli', h.icao || ('H-' + (h.name || '').replace(/\s+/g, '')).slice(0, 12), h.lat, h.lon, h.name)); } catch (e) { _swallow(e); }
  try { if (typeof tpFolders === 'function') tpFolders().forEach(fd => (fd.pts || []).forEach(p => add('user', p.name, p.lat, p.lon, fd.name))); } catch (e) { _swallow(e); }
  _idIdx = out; _idIdxAt = Date.now();
  return out;
}
// q 로 찾기 — 이름이 q 로 시작 > 이름에 q 가 있음 > 설명(한글 이름 등)에 q 가 있음, 같으면 가까운 것
function identSearch(q, n) {
  const v = String(q || '').trim().toUpperCase();
  if (!v) return [];
  const list = identIndex().concat((S.wps || []).map(w => ({ kind: 'plan', ident: String(w.ident || '').toUpperCase(), lat: w.lat, lon: w.lon, name: '' })));
  const scored = [];
  list.forEach(x => {
    let sc = x.ident === v ? 0 : x.ident.startsWith(v) ? 1 : x.ident.includes(v) ? 2 : (x.name && x.name.toUpperCase().includes(v)) ? 3 : -1;
    if (sc < 0) return;
    const d = Number.isFinite(S.lat) ? distance(S.lat, S.lon, x.lat, x.lon) : 0;
    scored.push(Object.assign({ sc, d }, x));
  });
  scored.sort((a, b) => a.sc - b.sc || ID_ORDER.indexOf(a.kind) - ID_ORDER.indexOf(b.kind) || a.d - b.d);
  // 같은 이름 · 같은 자리는 하나만
  const seen = new Set(), out = [];
  for (const x of scored) { const k = `${x.ident}@${x.lat.toFixed(3)},${x.lon.toFixed(3)}`; if (seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= (n || 8)) break; }
  return out;
}
// Enter 로 넣을 때 — 방위·거리 지점 · 정확히 같은 이름(여럿이면 가까운 것)
function identResolve(v) {
  const q = String(v || '').trim().toUpperCase();
  if (!q) return null;
  if (typeof pbdResolve === 'function') { const r = pbdResolve(q); if (r) return r; }
  const hit = identSearch(q, 20).filter(x => x.sc === 0 && x.kind !== 'plan');
  if (!hit.length) return null;
  const x = hit[0];
  return { ident: x.ident, lat: x.lat, lon: x.lon, kind: x.kind };
}
let _idSugg = [];
function identSuggestHtml(buf) {
  _idSugg = identSearch(buf, 6).filter(x => x.kind !== 'plan');
  if (!buf || !_idSugg.length) return buf ? `<div class="id-sugg none">찾는 지점이 없습니다 — 공항 · VOR · 픽스 · NDB · VFR 보고지점 · 헬기장 · 내 포인트를 찾습니다</div>` : '';
  return `<div class="id-sugg">` + _idSugg.map((x, k) =>
    `<div class="id-row" ${act('identPick', k)}><b>${x.ident}</b><span class="id-k k-${x.kind}">${ID_KIND[x.kind]}</span>` +
    `<span class="id-n">${String(x.name || '').replace(/[<>&]/g, '')}</span><span class="id-d">${Number.isFinite(x.d) ? uDist(x.d) : ''}</span></div>`).join('') + `</div>`;
}
function identPick(k) {
  const x = _idSugg[+k]; if (!x) return;
  fpMode = 'LIST'; fpInputBuf = '';
  pushWP({ ident: x.ident, lat: x.lat, lon: x.lon });
}
appRegister({ identPick });
