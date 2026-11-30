// ══════════════════════════════════════════════════════════════════
//  00-icons — 한 벌의 선 아이콘(SVG)
// ══════════════════════════════════════════════════════════════════
// 📡🌙📻 같은 이모지는 기기마다 모양·크기·색이 달라 칩 높이가 들쭉날쭉했다(iOS 는
// 컬러 그림, 안드로이드는 다른 그림, 오래된 기기는 네모). 지도 화면의 칩 · 버튼 ·
// 시트는 이 아이콘을 쓴다 — 24 칸 격자, 선 굵기 2, 색은 글자색(currentColor)을 따른다.
const ICON_PATHS = {
  gps: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  sunset: '<path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M5 9l1.5 1.5M19 9l-1.5 1.5"/><path d="M8 21h8"/>',
  radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="8" cy="14" r="2"/><path d="M14 12h4M14 16h4"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  rec: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  offline: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><path d="M3 3l18 18"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
  terrain: '<path d="M2 20l7-11 4 6 3-4 6 9z"/>',
  hold: '<path d="M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7z"/><path d="M12 4l3 3-3 3"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  brief: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  north: '<path d="M12 3l5 16-5-4-5 4z" fill="currentColor"/>',
  heading: '<path d="M12 2l3 7h-6z" fill="currentColor"/><circle cx="12" cy="14" r="6"/>',
  follow: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  direct: '<path d="M3 12h13"/><path d="M12 6l6 6-6 6"/><path d="M21 4v16"/>',
  nrst: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  heli: '<path d="M3 5h18M12 5v4"/><ellipse cx="11" cy="13" rx="5" ry="3.5"/><path d="M16 13h6M21 11v4M9 16.5L8 19h8"/>',
  sat: '<rect x="9" y="9" width="6" height="6" transform="rotate(45 12 12)"/><path d="M4 4l4 4M16 16l4 4M15 6l3-3 3 3-3 3M6 15l-3 3 3 3 3-3"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 8h6"/><path d="M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  power: '<path d="M2 20h20M7 20l5-16 5 16M8.5 15h7M10 10h4"/>',
  text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
};
function icon(name, cls) {
  const p = ICON_PATHS[name];
  if (!p) return '';
  return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}
// 이모지 → 아이콘. 칩·경보처럼 남이 만든 HTML 을 그대로 받아 바꿀 때 쓴다.
const ICON_EMOJI = [
  ['📡', 'gps'], ['🌙', 'moon'], ['🌅', 'sunset'], ['🌇', 'sunset'], ['☀️', 'sun'], ['☀', 'sun'], ['📻', 'radio'],
  ['🔊', 'speaker'], ['🔇', 'mute'], ['⚡', 'offline'], ['🌬️', 'wind'], ['🌬', 'wind'], ['⛰️', 'terrain'], ['⛰', 'terrain'],
  ['📏', 'ruler'], ['🔎', 'search'], ['🔍', 'search'], ['📝', 'brief'], ['⛽', 'fuel'], ['🕐', 'clock'], ['⏱', 'clock'],
];
function iconize(html) {
  if (!html) return html;
  let out = html;
  for (const [e, n] of ICON_EMOJI) if (out.indexOf(e) >= 0) out = out.split(e).join(icon(n));
  return out.replace(/️/g, '');
}
