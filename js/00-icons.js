// ══════════════════════════════════════════════════════════════════
//  00-icons — 앱 전체가 쓰는 한 벌의 선 아이콘(SVG)
// ══════════════════════════════════════════════════════════════════
// 📡🌙📻🏠📂 같은 컬러 이모지는 기기마다 모양·크기·색이 달랐다(iOS 는 컬러 그림, 안드로이드는
// 다른 그림, 오래된 기기는 네모). 붉은 야간 모드에서도 원래 색 그대로 튀었다.
// 규격 — 24 칸 격자 · 선 굵기 2 · 둥근 끝 · 색은 글자색(currentColor).
//         크기는 세 단계: ic-s 14px · ic-m 18px · ic-l 24px (따로 안 주면 글자 크기의 1.15 배)
// CDU 홈 격자 · 버튼 줄 · 칩 · 시트 · 아래 단추 줄이 모두 여기서 그림을 가져온다(같은 뜻 = 같은 그림).
const ICON_PATHS = {
  // ── 항법 · 지도 ──
  gps: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  route: '<circle cx="5" cy="18" r="2"/><circle cx="12" cy="9.5" r="2"/><circle cx="19" cy="5" r="2"/><path d="M6.4 16.3 10.6 11.2M13.8 8.4 17.2 6"/>',
  proc: '<path d="M12 21v-8M12 13 6 5M12 13l6-8M4 5h4M16 5h4"/>',
  vnav: '<path d="M3 6h7l8 10h3M3 20h18"/>',
  direct: '<path d="M3 12h13"/><path d="M12 6l6 6-6 6"/><path d="M21 4v16"/>',
  nrst: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><path d="M9.5 10h5M12 7.5v5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.2"/>',
  follow: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
  north: '<path d="M12 3l5 16-5-4-5 4z" fill="currentColor"/>',
  heading: '<path d="M12 2l3 7h-6z" fill="currentColor"/><circle cx="12" cy="14" r="6"/>',
  hold: '<path d="M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7z"/><path d="M12 4l3 3-3 3"/>',
  altitude: '<path d="M12 19V5M7 10l5-5 5 5M5 21h14"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  terrain: '<path d="M2 20l7-11 4 6 3-4 6 9z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.4"/>',
  chart: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="11" r="4"/><path d="M12 6.5v9"/>',
  plane: '<path d="M21 15.5v-2L13.5 9V4a1.5 1.5 0 0 0-3 0v5L3 13.5v2l7.5-2.3V18l-2 1.5V21l3.5-1 3.5 1v-1.5l-2-1.5v-4.8z"/>',
  heli: '<path d="M3 5h18M12 5v4"/><ellipse cx="11" cy="13" rx="5" ry="3.5"/><path d="M16 13h6M21 11v4M9 16.5L8 19h8"/>',
  takeoff: '<path d="M3 20h18"/><path d="M4 14.5l2.5-.8 2.6 1.6 9.2-4.3a1.6 1.6 0 0 1 1.4 2.9L7.5 18 4 14.5z"/>',
  landing: '<path d="M3 20h18"/><path d="M5 9.5l2.3.9 1.3 2.6 9.8 2.6a1.6 1.6 0 0 1-.8 3.1L4.6 15.2 5 9.5z"/>',
  sat: '<rect x="9" y="9" width="6" height="6" transform="rotate(45 12 12)"/><path d="M4 4l4 4M16 16l4 4M15 6l3-3 3 3-3 3M6 15l-3 3 3 3 3-3"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  // ── 비행 준비 ──
  brief: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  checklist: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M8.5 12.5l2.5 2.5 4.5-5"/>',
  perf: '<path d="M4 20h16M7 20v-6M12 20V8M17 20v-9"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 8h6"/><path d="M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  logbook: '<path d="M5 4a2 2 0 0 1 2-2h12v18H7a2 2 0 0 0-2 2z"/><path d="M5 20V4M9 7h6"/>',
  // ── 기상 ──
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sunset: '<path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M5 9l1.5 1.5M19 9l-1.5 1.5"/><path d="M8 21h8"/>',
  lowwx: '<path d="M4 5h16M12 5v3"/><path d="M7 12a5 4 0 0 1 10 0v1a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z"/><path d="M17 12h4M9 19h6M12 16v3"/>',
  tide: '<path d="M3 9c2 2 4 2 6 0s4-2 6 0 4 2 6 0M3 15c2 2 4 2 6 0s4-2 6 0 4 2 6 0"/>',
  fire: '<path d="M12 21c-4 0-6-2.7-6-6 0-4 4-6 4-10 2 2 3 3.5 3 5.5 1-1 1.5-2 1.5-3 2 2 3.5 4.5 3.5 7.5 0 3.3-2 6-6 6z"/>',
  // ── 위험 · 상태(모양으로도 가른다: 경고 = 세모, 주의 = 동그라미 !, 안내 = i, 괜찮음 = ✓) ──
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  caution: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  shield: '<path d="M12 3 3 7v5c0 5 4 8.5 9 9 5-.5 9-4 9-9V7z"/><path d="M12 8v5M12 16v.4"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  hospital: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
  // ── 소리 · 통신 ──
  radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="8" cy="14" r="2"/><path d="M14 12h4M14 16h4"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  camera: '<rect x="3" y="7" width="12" height="10" rx="2"/><path d="M15 11l6-3v8l-6-3"/>',
  offline: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><path d="M3 3l18 18"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  power: '<path d="M2 20h20M7 20l5-16 5 16M8.5 15h7M10 10h4"/>',
  rec: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  // ── 조작 ──
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M10.3 3h3.4l.5 2.4 1.7.7 2-1.4 2.4 2.4-1.4 2 .7 1.7 2.4.5v3.4l-2.4.5-.7 1.7 1.4 2-2.4 2.4-2-1.4-1.7.7-.5 2.4h-3.4l-.5-2.4-1.7-.7-2 1.4-2.4-2.4 1.4-2-.7-1.7L3 13.7v-3.4l2.4-.5.7-1.7-1.4-2 2.4-2.4 2 1.4 1.7-.7z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  grip: '<path d="M5 8h14M5 12h14M5 16h14"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  broadcast: '<circle cx="12" cy="12" r="2"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.5M14 20.5h.5M17.5 17.5h3v3"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.5M10 10h.5M14 10h.5M18 10h.5M7 14h10"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M2 20h20"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18c1.7 0 2-1.3 1.3-2.4-.7-1.1 0-2.6 1.3-2.6H17a4 4 0 0 0 4-4c0-5-4-9-9-9z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  shapes: '<circle cx="7" cy="7" r="3.5"/><path d="M14 4h6v6h-6zM7 13l4 7H3zM14 17h6M17 14v6"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/><path d="M4 18h16"/>',
  keypad: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h1M11.5 12h1M15 12h1M8 16h1M11.5 16h1M15 16h1"/>',
  attitude: '<circle cx="12" cy="12" r="9"/><path d="M3 13.5h18M8 10h8M12 3v3"/>',
  split: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M14 4v16"/>',
  moonlock: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
};
// 같은 뜻의 다른 이름(CDU 홈 격자의 칸 이름 등)
const ICON_ALIAS = {
  fpl: 'route', sys: 'pin', afld: 'info', charts: 'chart', emerg: 'shield', weather: 'wind',
  directTo: 'lowwx', metar: 'cloud', notam: 'warn', cctv: 'camera', util: 'wrench', skyvector: 'globe',
  eravail: 'hospital', wildfire: 'fire', serv: 'headset', setting: 'gear', settings: 'gear', navradio: 'radio',
};
const ICON_SIZES = { s: 'ic-s', m: 'ic-m', l: 'ic-l' };
function icon(name, cls) {
  const nm = ICON_PATHS[name] ? name : ICON_ALIAS[name], p = ICON_PATHS[nm];
  if (!p) return '';
  const c = cls ? ' ' + (ICON_SIZES[cls] || cls) : '';
  return `<svg class="ic${c}" data-ic="${nm}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}

// ── 뜻의 색 — CDU 홈 묶음 색을 앱 전체에서 같은 규칙으로 ─────────────
//   비행 준비 = 초록 · 항법 = 청록 · 비상 = 빨강 · 기상 = 노랑 · 도구 = 파랑
// 상태 칩 · 경보처럼 색이 이미 '상태'를 뜻하는 자리에는 칠하지 않는다(그 글자색을 따른다).
const ICON_CAT = {
  prep: ['route', 'proc', 'perf', 'checklist', 'brief', 'fuel', 'clock', 'calendar', 'logbook', 'takeoff', 'landing'],
  nav: ['map', 'direct', 'nrst', 'pin', 'gps', 'vnav', 'hold', 'ruler', 'terrain', 'layers', 'info', 'chart', 'plane', 'heli', 'follow', 'north', 'heading', 'globe'],
  emerg: ['shield', 'hospital', 'fire'],
  wx: ['cloud', 'wind', 'sun', 'moon', 'sunset', 'lowwx', 'tide'],
  tool: ['wrench', 'gear', 'folder', 'save', 'qr', 'download', 'copy', 'edit', 'search', 'keyboard', 'stats', 'pulse', 'palette', 'shapes', 'bulb', 'text', 'link', 'external', 'broadcast', 'sat', 'radio', 'headset', 'camera', 'phone'],
};
const _icCatOf = {};
Object.entries(ICON_CAT).forEach(([c, list]) => list.forEach(n => { _icCatOf[n] = c; }));
function iconCat(name) { return _icCatOf[ICON_PATHS[name] ? name : ICON_ALIAS[name]] || ''; }

// ── 이모지 → 아이콘 ───────────────────────────────────────────────
// 글 속의 → · ▲ · ✓ · ✖ 같은 활자 기호는 그대로 둔다(글의 일부다). 바꾸는 것은 컬러 그림 문자뿐.
const ICON_EMOJI = [
  ['👨‍✈️', 'headset'], ['👨‍✈', 'headset'],
  ['📡', 'gps'], ['🌙', 'moon'], ['🌅', 'sunset'], ['🌇', 'sunset'], ['🌆', 'sunset'], ['☀️', 'sun'], ['☀', 'sun'], ['📻', 'radio'],
  ['🔊', 'speaker'], ['🔇', 'mute'], ['⚡', 'bolt'], ['🌬️', 'wind'], ['🌬', 'wind'], ['⛰️', 'terrain'], ['⛰', 'terrain'],
  ['📏', 'ruler'], ['🔎', 'search'], ['🔍', 'search'], ['📝', 'brief'], ['⛽', 'fuel'], ['🕐', 'clock'], ['⏱️', 'clock'], ['⏱', 'clock'],
  ['🏠', 'home'], ['⚙️', 'gear'], ['⚙', 'gear'], ['🛰️', 'sat'], ['🛰', 'sat'], ['📂', 'folder'], ['📁', 'folder'],
  ['🗺️', 'map'], ['🗺', 'map'], ['📱', 'qr'], ['✏️', 'edit'], ['✏', 'edit'], ['✎', 'edit'], ['📋', 'copy'], ['🎨', 'palette'],
  ['💾', 'save'], ['🛬', 'landing'], ['🛫', 'takeoff'], ['☁️', 'cloud'], ['☁', 'cloud'], ['🩺', 'pulse'], ['⌨️', 'keyboard'], ['⌨', 'keyboard'],
  ['📊', 'stats'], ['⏸️', 'pause'], ['⏸', 'pause'], ['📅', 'calendar'], ['🔣', 'shapes'], ['🔗', 'link'], ['🌐', 'globe'], ['🗑️', 'trash'], ['🗑', 'trash'],
  ['🔠', 'text'], ['💡', 'bulb'], ['✈️', 'plane'], ['✈', 'plane'], ['📍', 'pin'], ['⚠️', 'warn'], ['⚠', 'warn'], ['✅', 'ok'], ['ℹ️', 'info'], ['ℹ', 'info'],
  ['🚁', 'heli'], ['📖', 'logbook'], ['📒', 'logbook'], ['🧭', 'north'], ['📶', 'gps'], ['🏥', 'hospital'], ['🔥', 'fire'], ['🧰', 'wrench'], ['🔧', 'wrench'],
  ['🌦️', 'cloud'], ['🌦', 'cloud'], ['🌤', 'cloud'], ['⛅', 'cloud'], ['🌧', 'cloud'], ['♻️', 'refresh'], ['♻', 'refresh'], ['⏳', 'clock'], ['⌛', 'clock'], ['🆘', 'shield'], ['🛡️', 'shield'], ['🛡', 'shield'], ['📄', 'brief'], ['📃', 'brief'], ['🖨️', 'download'], ['⬇️', 'download'], ['📥', 'download'], ['📤', 'external'], ['↻', 'refresh'], ['🔄', 'refresh'], ['⟳', 'refresh'],
];
const _icRe = new RegExp(ICON_EMOJI.map(([e]) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
const _icByEmoji = new Map(ICON_EMOJI);
function iconize(html) {
  if (!html || !_icRe.test(html)) return html;
  _icRe.lastIndex = 0;
  return html.replace(_icRe, e => icon(_icByEmoji.get(e))).replace(/️/g, '');
}

// ── 화면에 그려진 글 속 이모지를 그 자리에서 아이콘으로 ─────────────
// CDU · PLAN · 시트 · 알림 · 대화 상자 · 지도 설명창은 수백 군데에서 글을 만들어 넣는다.
// 하나하나 고치는 대신, 그려진 뒤 글 마디(text node)만 찾아 바꾼다 — 단추의 data-act 와
// 손가락 처리는 그대로다. 사용자가 고른 포인트 기호(⚓ 🚁 …)와 지도 위 기호는 건드리지 않는다.
const ICON_SKIP = '[data-keep-emoji], [data-act="tpStyleSet"], [data-act="tpApplyIcon"], .leaflet-marker-pane, .leaflet-tooltip-pane, ' +
  '.leaflet-overlay-pane, #map-dock, #map-databar, #center-coord, #gps-status, svg, canvas, script, style, textarea, select, option, input';
// 아래 단추 줄(CDU · PLAN)의 그림 칸 — 활자 기호(↩ ＋ ✕)까지 이 자리에서는 아이콘으로
const FOOT_GLYPH = { '↩': 'back', '＋': 'plus', '+': 'plus', '✕': 'x', '📋': 'list', '🏠': 'home', '⚙': 'gear', '⚙️': 'gear', '🛰': 'sat', '🛰️': 'sat', '📂': 'folder', '↻': 'refresh' };
// 색이 이미 '상태'를 뜻하는 자리 — 뜻의 색(cat-*)을 칠하지 않는다
const ICON_NO_CAT = '.nav-btn, .fp-nav-btn, .st-chip, #alert-stack, #phone-bar, .ui-toast, .ui-btn.primary, .ui-btn.warn, .ui-btn.danger, .ui-btn.ok';
function iconizeDom(root) {
  if (!root || root.nodeType !== 1 && root.nodeType !== 11) return 0;
  if (root.nodeType === 1 && root.closest && root.closest(ICON_SKIP)) return 0;
  let n0 = 0;
  if (root.querySelectorAll) root.querySelectorAll('.nav-btn > span, .fp-nav-btn > span').forEach(sp => {
    if (sp.firstElementChild) return;
    const g = FOOT_GLYPH[sp.textContent.trim()];
    if (g) { sp.innerHTML = icon(g); n0++; }
  });
  const tc = root.textContent;
  if (!tc || !_icRe.test(tc)) { _icRe.lastIndex = 0; return n0; }
  _icRe.lastIndex = 0;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (_icRe.test(n.nodeValue) ? ((_icRe.lastIndex = 0), (n.parentElement && n.parentElement.closest(ICON_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)) : NodeFilter.FILTER_SKIP),
  });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach(n => {
    const s = n.nodeValue, frag = document.createDocumentFragment();
    let last = 0;
    s.replace(_icRe, (e, at) => {
      if (at > last) frag.appendChild(document.createTextNode(s.slice(last, at)));
      const name = _icByEmoji.get(e), t = document.createElement('template');
      const cat = n.parentElement && n.parentElement.closest(ICON_NO_CAT) ? '' : iconCat(name);
      t.innerHTML = icon(name, cat ? 'cat-' + cat : '');
      frag.appendChild(t.content.firstChild);
      last = at + e.length;
      return e;
    });
    let rest = s.slice(last).replace(/^️/, '');
    if (rest) frag.appendChild(document.createTextNode(rest));
    n.parentNode.replaceChild(frag, n);
  });
  return n0 + nodes.length;
}
// 새로 그려지는 것을 지켜본다 — 한 번에 몰아서(같은 틱 안의 변경은 한 번만).
// 화면 전체 감시자는 이것 하나다 — 바뀐 자리(target)만 넘겨 그림 바꾸기와, 뒤 파일이 붙인
// 일(appOn('dom:changed', fn(list)) — 16-iconui 의 단추 이름)이 그 자리만 본다(문서 전체를 다시 훑지 않는다).
(function iconObserve() {
  if (typeof MutationObserver === 'undefined' || !document.body) return;
  const pend = new Set();
  let q = false;
  const flush = () => {
    q = false;
    const list = [...pend].filter(el => el.isConnected); pend.clear();
    list.forEach(el => { try { iconizeDom(el); } catch (e) { /* 그림 바꾸기 실패는 글을 그대로 둔다 */ } });
    if (list.length && typeof appEmit === 'function') appEmit('dom:changed', list);
  };
  const mo = new MutationObserver(muts => {
    for (const m of muts) {
      const t = m.type === 'characterData' ? m.target.parentElement : m.target;
      if (!t || t.nodeType !== 1) continue;
      if (t.closest && t.closest('.leaflet-marker-pane, .leaflet-tooltip-pane, .leaflet-overlay-pane, .leaflet-tile-pane')) continue;
      pend.add(t);
    }
    if (pend.size && !q) { q = true; Promise.resolve().then(flush); }
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  const first = () => { try { iconizeDom(document.body); } catch (e) { /* 위와 같다 */ } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first); else setTimeout(first, 0);
})();
