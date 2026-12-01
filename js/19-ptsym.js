// ══════════════════════════════════════════════════════════════════
//  19-ptsym — 포인트 기호 모음(가민 스타일 · 기본 포인트)
// ══════════════════════════════════════════════════════════════════
// 포인트 · 폴더 아이콘에 이모지 말고도 고를 수 있는 기호 두 벌.
//   · 가민 스타일 — 마커 · 시민 · 마린 · 비행 · 운행 지원 · 야외 · 사냥 · 교통 · 비즈니스
//   · 기본 포인트 — 마커 · 일반 · 교통 · 관광 · 문화·오락 · 음식·숙박 · 쇼핑 · 자연 · 스포츠 · 보건·교육 · 공공기관 · 기타
// 그림은 이 앱이 새로 그린 것이다(다른 앱 · 회사의 그림을 베끼지 않았다) — 갈래와 뜻만 같다.
// 가민 기호에는 GPX <sym> 이름(Garmin 표준 기호 이름)을 붙여 두어, 내보낸 GPX 를 가민 기기에서
// 열면 그 기호로 보이고, 가민에서 받은 GPX 를 가져오면 이 기호로 바뀐다.
//
// 저장 값: 'sym:<벌>/<이름>' — 예) 'sym:g/airport', 'sym:b/fuel'. 이모지는 종전대로 글자 그대로.

// ── 그림(24×24 선 그림) ──────────────────────────────────────────
// 'ic:이름' → 00-icons.js 의 한 벌을 쓴다 · 't:글자' → 글자 · 'f:…' → 속이 찬 모양 · 그 밖은 선
const PS_G = {
  anchor: 'M12 3.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4M12 7.5V21M7 11h10M4.5 14.5a7.5 7.5 0 0 0 15 0',
  flag: 'M6 21V4M6 4h11l-2 4 2 4H6',
  phone: 'M5 4h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  hiker: 'M13 3.5a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2M11 21l2-7 3 3v5M9 12l2-4h3l2 4M8 21l2-6M17 11v10',
  bike: 'M6 17a3 3 0 1 0 0 .1M18 17a3 3 0 1 0 0 .1M6 17l4-7h5l3 7M10 10l2 7M14 7h3',
  swim: 'M3 17c2 0 2-1 4.5-1S10 17 12 17s2-1 4.5-1S19 17 21 17M6 13l4-4 3 2 3-3M17 5.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
  ski: 'M14 3.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M4 19l16-6M9 15l3-5 3 2 2-3',
  skate: 'M6 4v10h11a3 3 0 0 1 0 2H5M6 19h13',
  golf: 'M12 3v13M12 3l6 3-6 3M8 20c0-2 8-2 8 0',
  ball: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M8 6c2 3 2 9 0 12M16 6c-2 3-2 9 0 12',
  picnic: 'M4 10h16M7 10l-3 9M17 10l3 9M6 15h12M9 5h6l1 5H8z',
  tree: 'M12 3l6 9h-4l4 6H6l4-6H6zM12 18v3',
  trees: 'M8 4l4 7H9.5l3 5h-9l3-5H4zM8 16v4M16 6l4 7h-2.5l3 5h-9l3-5H12zM16 18v3',
  mountain: 'M2 20l7-12 4 6 3-4 6 10z',
  tent: 'M3 19L12 5l9 14zM9 19l3-5 3 5',
  cabin: 'M4 11l8-6 8 6v9H4zM10 20v-5h4v5',
  rv: 'M2 7h13l5 5v5H2zM6 19a2 2 0 1 0 0 .1M17 19a2 2 0 1 0 0 .1M5 10h3M10 10h3',
  shower: 'M5 20V6a2 2 0 0 1 2-2h5v3M9 9h6M10 12v1M13 12v1M16 12v1M10 15v1M13 15v1M16 15v1',
  drop: 'M12 3c3 5 6 8 6 11a6 6 0 1 1-12 0c0-3 3-6 6-11z',
  car: 'M4 16v-5l2-5h12l2 5v5zM4 16v3h3v-3M17 16v3h3v-3M6 11h12',
  truck: 'M2 7h12v9H2zM14 10h4l3 3v3h-7zM6 18a2 2 0 1 0 0 .1M17 18a2 2 0 1 0 0 .1',
  atv: 'M5 17a3 3 0 1 0 0 .1M19 17a3 3 0 1 0 0 .1M8 17h8l-2-6H9zM14 11l2-4h3',
  grave: 'M7 21V9a5 5 0 0 1 10 0v12zM5 21h14M10 12h4M12 10v5',
  steps: 'M8 4c2 0 3 2 3 4s-1 3-3 3-2-2-2-4 0-3 2-3zM8 13v2M16 10c2 0 3 2 3 4s-1 3-3 3-2-2-2-4 0-3 2-3zM16 19v2',
  deer: 'M12 21v-7M8 14h8l-2-3h-4zM9 11L7 5M7.5 7L5 6M15 11l2-6M16.5 7L19 6',
  paw: 'M12 13c3 0 5 3 5 5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2c0-2 2-5 5-5zM5.5 9a1.5 2 0 1 0 0 .1M18.5 9a1.5 2 0 1 0 0 .1M9 5a1.5 2 0 1 0 0 .1M15 5a1.5 2 0 1 0 0 .1',
  birds: 'M3 10c2-2 3-2 4.5 0c1.5-2 2.5-2 4.5 0M12 16c2-2 3-2 4.5 0c1.5-2 2.5-2 4.5 0',
  duck: 'M7 9a3 3 0 1 1 5 2l6 1c2 0 3 2 2 4-1 3-5 4-9 4s-6-2-6-4 2-3 4-3M3.5 9H7',
  fish: 'M3 12c4-6 11-6 15 0-4 6-11 6-15 0zM18 12l3-3v6zM8 11v.1',
  acorn: 'M6 11h12a6 6 0 0 1-12 0zM6 11a6 4 0 0 1 12 0M12 7V4',
  pond: 'M3 13c0-3 4-5 9-5s9 2 9 5-4 5-9 5-9-2-9-5zM7 13h4M13 15h4',
  grain: 'M12 21V9M12 9c-2-1-3-3-3-5 2 1 3 3 3 5zM12 9c2-1 3-3 3-5-2 1-3 3-3 5zM12 15c-2-1-3-3-3-5M12 15c2-1 3-3 3-5M6 21h12',
  blind: 'M4 21V9h16v12M3 9l9-5 9 5M8 13h8',
  ladder: 'M7 21V4M17 21V4M7 8h10M7 12h10M7 16h10',
  feather: 'M20 4C10 4 6 10 5 19M5 19l3-3M9 15h5M8 11h7M11 7h6',
  fuel: 'M5 21V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v16M3 21h13M5 10h9M14 8h2l2 2v8a1.5 1.5 0 0 0 3 0V9l-3-3',
  people: 'M8 4.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M16 4.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M6 21v-6H5l1-5h4l1 5h-1v6M16 10v11M14 10h4v6',
  fork: 'M7 3v8a2 2 0 0 0 4 0V3M9 3v18M16 3c-2 0-3 3-3 6s1 4 3 4v8',
  beer: 'M6 6h9v14H6zM15 9h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2M8.5 10v6M11.5 10v6',
  wine: 'M8 3h8l-1 6a3 3 0 0 1-6 0zM12 12v8M8 21h8',
  cup: 'M6 6h12l-2 15H8zM12 2.5V6',
  pizza: 'M4 6c5-3 11-3 16 0L12 21zM9 10v.1M14 9v.1M12 14v.1',
  cart: 'M3 4h3l3 11h10l2-7H7M10 20a1 1 0 1 0 0 .1M18 20a1 1 0 1 0 0 .1',
  bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2',
  bed: 'M3 19V7M3 13h18v6M21 13a3 3 0 0 0-3-3h-7v3M7 10a1.5 1.5 0 1 0 0 .1',
  bowling: 'M15 3a2 2 0 0 1 2 3 3 3 0 0 1 1 3l-1 9h-2l-1-9a3 3 0 0 1 1-3 2 2 0 0 1 0-3zM7 13a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  gym: 'M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12',
  movie: 'M3 9h18v11H3zM3 9l3-5h12l-3 5M8.5 4L7 9M14 4l-1.5 5',
  masks: 'M3 5h8v6a4 4 0 0 1-8 0zM13 9h8v6a4 4 0 0 1-8 0M5.5 8v.1M8.5 8v.1M15.5 12v.1M18.5 12v.1M5 12c1 1 3 1 4 0M15 17c1-1 3-1 4 0',
  museum: 'M3 9l9-5 9 5zM5 9v9M9 9v9M15 9v9M19 9v9M3 20h18',
  stadium: 'M3 9c0-2 4-3 9-3s9 1 9 3v6c0 2-4 3-9 3s-9-1-9-3zM3 9c0 2 4 3 9 3s9-1 9-3',
  wheel: 'M12 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M12 11l-4 10M12 11l4 10M12 4v14M5 11h14',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  hydrant: 'M8 21V10h8v11M7 21h10M5.5 13H8M16 13h2.5M10 10V7a2 2 0 0 1 4 0v3M9 5h6',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  bus: 'M5 4h14v13H5zM5 11h14M8 20v-3M16 20v-3M8 14v.1M16 14v.1',
  book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14',
  school: 'M4 21V10h16v11M2 10l10-5 10 5M12 5V2h4M10 21v-5h4v5',
  building: 'M5 21V4h14v17M3 21h18M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2',
  church: 'M12 2v4M10 4h4M7 21V11l5-4 5 4v10M3 21h18M10 21v-4h4v4',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  tank: 'M3 15h18v3H3zM6 15v-3h10v3M16 13h5',
  derrick: 'M8 21l4-18 4 18M9 15h6M10 10h4M5 21h14',
  mine: 'M4 20L14 10M7 4c5 0 10 5 13 10M14 4l6 6',
  tower: 'M8 21l4-15 4 15M9.5 15h5M10.5 10h3M6 7c1-2 2-3 3-3.5M18 7c-1-2-2-3-3-3.5',
  sail: 'M12 3v14M12 4l7 11h-7M12 7l-5 8h5M3 18c3 2 15 2 18 0',
  ship: 'M3 15l2 5h14l2-5zM6 15v-5h12v5M9 10V6h6v4',
  wreck: 'M5 18l1-6 12 3-1 5zM9 13l2-6 7 2M3 21c3 1 15 1 18 0',
  skull: 'M12 3a7 7 0 0 0-7 7c0 3 2 4 2 6h10c0-2 2-3 2-6a7 7 0 0 0-7-7zM9 10v.1M15 10v.1M9 19.5h6M10 16v3.5M14 16v3.5',
  umbrella: 'M3 12a9 9 0 0 1 18 0zM12 12v8M9 20h6',
  bridge: 'M2 17h20M5 17v-6M19 17v-6M2 11c3 4 17 4 20 0M9 13v4M15 13v4',
  dam: 'M4 6l4 14M8 20h12M9 6h11M10 6l2 14',
  light: 'M10 21l1-12h2l1 12M9 21h6M10 9h4M12 4v2M8 6h8M6 5L4 4M18 5l2-1',
  parachute: 'M3 11a9 9 0 0 1 18 0zM3 11l9 9 9-9M12 11v9',
  glider: 'M2 12l10-4 10 4-10-1zM12 11v6M9 17h6',
  ultralight: 'M12 3v18M3 9h18M8 19h8M6 9l6-3 6 3',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-6-3-4 0M12 7c2-4 6-3 4 0',
  shirt: 'M8 3L3 6l2 4 3-1v12h8V9l3 1 2-4-5-3c0 2-2 3-4 3S8 5 8 3z',
  basket: 'M3 10h18l-2 10H5zM7 10l4-6M17 10l-4-6M9 13v4M12 13v4M15 13v4',
  flower: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2',
  game: 'M6 9h12a3 3 0 0 1 3 3v2a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-2a3 3 0 0 1 3-3zM8 11v4M6 13h4M15 12v.1M17 14v.1',
  pet: 'M5 9l2-5 3 3h4l3-3 2 5-2 7H7zM10 12v.1M14 12v.1M11 15h2',
  cactus: 'M12 21V5a2 2 0 0 1 2 2v10M12 14H8a2 2 0 0 1-2-2V9M12 10h3a2 2 0 0 0 2-2V6M8 21h8',
  waves: 'M3 9c3-2 6 2 9 0s6-2 9 0M3 14c3-2 6 2 9 0s6-2 9 0M3 19c3-2 6 2 9 0s6-2 9 0',
  spring: 'M8 4c-1 2 1 3 0 5M12 4c-1 2 1 3 0 5M16 4c-1 2 1 3 0 5M4 14c0 3 4 6 8 6s8-3 8-6z',
  cave: 'M3 20c0-9 4-15 9-15s9 6 9 15zM9 20c0-4 1.5-7 3-7s3 3 3 7',
  volcano: 'M3 20l6-10h6l6 10zM10 10l2-3 2 3M12 7V3M9 4l1 2M15 4l-1 2',
  fall: 'M5 4h14M7 4v14M11 4v16M15 4v14M4 20h16',
  roundtree: 'M12 21v-6M12 15a6 5 0 1 0 0-10a6 5 0 1 0 0 10',
  climb: 'M14 3.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M7 21l3-6 3 2 2-5M10 15l2-6 3 1M18 4v17',
  kayak: 'M3 16c4 3 14 3 18 0zM5 8l14 6M12 7.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
  run: 'M14 3.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M6 21l4-6 3 2 1-6M8 10l4-2 3 3 3 1M10 15l-3-1',
  finish: 'M6 21V4h12v8H6M6 8h12M10 4v8M14 4v8',
  nope: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M7 12h10',
  smoke: 'M3 14h14v3H3zM19 14v3M21 14v3M19 11c0-2 2-2 2-4',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 14h8l1-14M10 11v6M14 11v6',
  recycle: 'M8 7l4-4 4 4M12 3v8M4 14l-1 4h6M20 14l1 4h-6M6 18l4-7M18 18l-4-7',
  wifi: 'M3 9c5-5 13-5 18 0M6 12.5c3.5-3 8.5-3 12 0M9 16c2-1.5 4-1.5 6 0M12 19v.1',
  chair: 'M11 4a1.5 1.5 0 1 0 0 .1M11 7v6h5l2 5M8 10a6 6 0 1 0 7 8',
  enter: 'M3 12h11M10 8l4 4-4 4M15 4h5v16h-5',
  exit: 'M10 12h11M17 8l4 4-4 4M9 4H4v16h5',
  train: 'M6 4h12v12H6zM6 11h12M9 19l-2 2M15 19l2 2M9 14v.1M15 14v.1',
  cable: 'M3 4l18 3M12 5.5V9M6 9h12v9H6zM6 13h12',
  toll: 'M6 21V8h4v13M4 21h8M10 11h11',
  tunnel: 'M3 20c0-9 4-15 9-15s9 6 9 15M9 20l1-6h4l1 6',
  cross_x: 'M4 4l16 16M20 4L4 20',
  scales: 'M12 4v16M7 20h10M4 8h16M5 8l-2 6h4zM19 8l-2 6h4z',
  key: 'M8 14a4 4 0 1 0 0-.1M11 12l9-9M17 6l3 3M15 8l2 2',
  tire: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 3v5M12 16v5M3 12h5M16 12h5',
  castle: 'M4 21V9h3V6h3v3h4V6h3v3h3v12zM10 21v-5h4v5',
  torii: 'M3 6c6 1 12 1 18 0M5 9h14M7 6v15M17 6v15',
  pagoda: 'M12 3l4 3H8zM5 9l7-3 7 3zM4 13l8-3 8 3zM7 13v8h10v-8',
  monument: 'M10 21V8l2-5 2 5v13M8 21h8',
  fountain: 'M12 8v8M8 6c2-2 6-2 8 0M5 11c3-3 11-3 14 0M4 16h16v4H4z',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  fire: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 3 3 5 0-4 1-7 1-9z',
  beach: 'M3 12a9 9 0 0 1 18 0zM12 12v6M3 20c3-2 15-2 18 0',
  hammer: 'M14 4l6 6-3 3-6-6zM12 9L4 17l3 3 8-8',
  palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 3 0 4-1 3-3 3-5c0-4-4-7-9-7zM7.5 11v.1M10 7v.1M15 7v.1M17 11v.1',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
  coffee: 'M4 9h13v6a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5zM17 11h2a2 2 0 0 1 0 4h-2M8 3c-1 2 1 3 0 5M12 3c-1 2 1 3 0 5',
  ice: 'M8 9a4 4 0 0 1 8 0zM8 9l4 12 4-12',
  teapot: 'M5 10h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 12h2l2-3M5 12l-2-2M10 7h2',
  house: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5',
  star: 'f:M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z',
  heart: 'f:M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z',
  moon: 'M20 15A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 11z',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  video: 'M3 7h12v10H3zM15 10l6-3v10l-6-3',
  speaker: 'M4 9h4l5-4v14l-5-4H4zM16 9c1.5 1.5 1.5 4.5 0 6M18.5 7c3 3 3 7 0 10',
  lips: 'M3 12c3-4 6-3 9-2 3-1 6-2 9 2-3 4-6 5-9 5s-6-1-9-5zM3 12h18',
  bank: 'M3 9l9-5 9 5zM5 9v9M9 9v9M15 9v9M19 9v9M3 20h18M12 6.5v.1',
  courthouse: 'M4 21h16M6 21V10M18 21V10M3 10h18L12 4zM10 21v-5h4v5',
  soldier: 'M5 13c0-4 3-7 7-7s7 3 7 7zM3 13h18M12 6V3',
  police: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  letter: 'M3 6h18v12H3zM3 6l9 7 9-7M3 18l7-6M21 18l-7-6',
  baby: 'M12 4a3 3 0 1 0 0 6a3 3 0 1 0 0-6M8 21l1-8h6l1 8M6 14l3-1M18 14l-3-1',
  board: 'M4 4h16v11H4zM8 19l4-4 4 4M7 8h4M7 11h7',
  grad: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6',
  medic: 'f:M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z',
  caduceus: 'M12 3v18M8 6c4 0 8 2 4 5s-4 5 0 6M16 6c-4 0-8 2-4 5M9 4l3-1 3 1',
  firstaid: 'M4 7h16v13H4zM9 7V4h6v3M12 10v7M8.5 13.5h7',
  binoc: 'M6 6h4v10H6zM14 6h4v10h-4zM10 9h4M4 16a2.5 2.5 0 1 0 5 0M15 16a2.5 2.5 0 1 0 5 0',
  ring: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  diamond4: 'M12 3l9 9-9 9-9-9zM12 8l4 4-4 4-4-4z',
  lifebuoy: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6',
  elevator: 'M5 3h14v18H5zM9 9l3-3 3 3M9 15l3 3 3-3',
};
// 마커 모양(가민 스타일 '마커' · 기본 '마커') — 색은 아래 목록이 정한다
const PS_MARK = {
  flag: c => `<path d="M6 21V3.5" stroke="#222" stroke-width="2"/><path d="M6.5 4c4-2 7 2 13 0v9c-6 2-9-2-13 0z" fill="${c}" stroke="#222" stroke-width="1"/>`,
  pin: c => `<path d="M4 20l5-5" stroke="#222" stroke-width="2.4" stroke-linecap="round"/><circle cx="13.5" cy="10" r="7" fill="${c}" stroke="#222" stroke-width="1"/><circle cx="11.5" cy="8" r="2" fill="#fff" opacity=".5"/>`,
  gem: c => `<path d="M4 9l4-5h8l4 5-8 11z" fill="${c}" stroke="#222" stroke-width="1"/><path d="M4 9h16M8 4l4 16 4-16" stroke="#fff" stroke-width=".8" opacity=".5" fill="none"/>`,
  tri: c => `<path d="M12 3l10 18H2z" fill="${c}" stroke="#222" stroke-width="1"/>`,
  square: c => `<rect x="4" y="4" width="16" height="16" rx="2" fill="${c}" stroke="#222" stroke-width="1"/>`,
  rect: c => `<rect x="2" y="8" width="20" height="9" rx="1.5" fill="${c}" stroke="#222" stroke-width="1"/>`,
  cube: c => `<path d="M12 2l9 5v10l-9 5-9-5V7z" fill="${c}" stroke="#222" stroke-width="1"/><path d="M3 7l9 5 9-5M12 12v10" stroke="#000" stroke-width="1" opacity=".35" fill="none"/>`,
  circle: c => `<circle cx="12" cy="12" r="9" fill="${c}" stroke="#222" stroke-width="1"/>`,
  oval: c => `<ellipse cx="12" cy="12" rx="10" ry="6" fill="${c}" stroke="#222" stroke-width="1"/>`,
  dot: c => `<circle cx="12" cy="12" r="3.2" fill="${c}" stroke="#222" stroke-width=".8"/>`,
  arrow: c => `<path d="M9 3h6v9h4l-7 9-7-9h4z" fill="${c}" stroke="#222" stroke-width="1"/>`,
  x: c => `<path d="M5 5l14 14M19 5L5 19" stroke="${c}" stroke-width="4" stroke-linecap="round"/>`,
  target: c => `<circle cx="12" cy="12" r="7" fill="#fff" stroke="${c}" stroke-width="3.5"/><circle cx="12" cy="12" r="2" fill="${c}"/>`,
  ball: c => `<circle cx="12" cy="12" r="7" fill="${c}" stroke="#222" stroke-width="1"/><circle cx="10" cy="10" r="2" fill="#fff" opacity=".45"/>`,
  down: c => `<path d="M3 8h18l-9 12z" fill="${c}" stroke="#222" stroke-width="1"/>`,
  box: c => `<rect x="3" y="3" width="18" height="18" rx="2" fill="#fff" stroke="#444" stroke-width="1.4"/>`,
  xcirc: c => `<circle cx="12" cy="12" r="9" fill="#eee" stroke="#222" stroke-width="1.4"/><path d="M8 8l8 8M16 8l-8 8" stroke="#111" stroke-width="2.4" stroke-linecap="round"/>`,
};
const PS_RED = '#e53935', PS_GREEN = '#43a047', PS_BLUE = '#1e6fd9', PS_YEL = '#fdd835', PS_CYAN = '#29b6f6';

// ── 목록 ─────────────────────────────────────────────────────────
// [이름, 한글 이름, 그림, 바탕색, 가민 GPX 기호 이름(있으면)]
const _m = (k, nm, shape, col, gx) => [k, nm, 'mk:' + shape + ':' + col, null, gx];
const PT_SYM_SETS = {
  g: { name: '가민 스타일', style: 'badge', cats: [
    ['마커', [
      _m('flag_r', '깃발 빨강', 'flag', PS_RED, 'Flag, Red'), _m('pin_r', '핀 빨강', 'pin', PS_RED, 'Pin, Red'), _m('gem_r', '보석 빨강', 'gem', PS_RED, 'Diamond, Red'),
      _m('tri_r', '세모 빨강', 'tri', PS_RED, 'Triangle, Red'), _m('sq_r', '네모 빨강', 'square', PS_RED, 'Square, Red'), _m('rect_r', '막대 빨강', 'rect', PS_RED, 'Rectangle, Red'),
      _m('cube_r', '상자 빨강', 'cube', PS_RED, 'Block, Red'), _m('circ_r', '원 빨강', 'circle', PS_RED, 'Circle, Red'), _m('oval_r', '타원 빨강', 'oval', PS_RED, 'Oval, Red'),
      _m('flag_g', '깃발 초록', 'flag', PS_GREEN, 'Flag, Green'), _m('pin_g', '핀 초록', 'pin', PS_GREEN, 'Pin, Green'), _m('gem_g', '보석 초록', 'gem', PS_GREEN, 'Diamond, Green'),
      _m('tri_g', '세모 초록', 'tri', PS_GREEN, 'Triangle, Green'), _m('sq_g', '네모 초록', 'square', PS_GREEN, 'Square, Green'), _m('rect_g', '막대 초록', 'rect', PS_GREEN, 'Rectangle, Green'),
      _m('cube_g', '상자 초록', 'cube', PS_GREEN, 'Block, Green'), _m('circ_g', '원 초록', 'circle', PS_GREEN, 'Circle, Green'), _m('oval_g', '타원 초록', 'oval', PS_GREEN, 'Oval, Green'),
      _m('flag_b', '깃발 파랑', 'flag', PS_BLUE, 'Flag, Blue'), _m('pin_b', '핀 파랑', 'pin', PS_BLUE, 'Pin, Blue'), _m('gem_b', '보석 파랑', 'gem', PS_BLUE, 'Diamond, Blue'),
      _m('tri_b', '세모 파랑', 'tri', PS_BLUE, 'Triangle, Blue'), _m('sq_b', '네모 파랑', 'square', PS_BLUE, 'Square, Blue'), _m('rect_b', '막대 파랑', 'rect', PS_BLUE, 'Rectangle, Blue'),
      _m('cube_b', '상자 파랑', 'cube', PS_BLUE, 'Block, Blue'), _m('circ_b', '원 파랑', 'circle', PS_BLUE, 'Circle, Blue'), _m('oval_b', '타원 파랑', 'oval', PS_BLUE, 'Oval, Blue'),
      _m('dot', '점', 'dot', '#222', 'Waypoint'), _m('box', '빈 네모', 'box', '#fff', 'Square, White'), _m('xc', '지우기 표', 'xcirc', '#eee', 'Navaid, White'),
      ['heart', '하트', 'heart', '#e53935', null], ['treasure', '보물 상자', 'gift', '#a1793a', 'Geocache'], ['qmark', '물음표', 't:?', '#7b3fbf', null], ['envelope', '편지', 'mail', '#9e9e9e', null],
    ]],
    ['시민', [
      ['medical', '의료', 'medic', '#1e6fd9', 'Medical Facility'], ['police', '경찰', 'police', '#c49a2c', 'Police Station'], ['hydrant', '소화전', 'hydrant', '#d32f2f', null],
      ['post', '우체국', 'mail', '#607d8b', 'Post Office'], ['residence', '주택', 'house', '#e08a3c', 'Residence'], ['schoolbus', '스쿨버스', 'bus', '#f9a825', null],
      ['library', '도서관', 'book', '#6d4c41', 'Library'], ['school', '학교', 'school', '#1565c0', 'School'], ['building', '건물', 'building', '#283593', 'Building'],
      ['church', '교회', 'church', '#5c6bc0', 'Church'], ['bell', '종', 'bell', '#f9a825', 'Bell'], ['city_s', '마을(작음)', 'mk:dot:' + PS_GREEN, null, 'City (Small)'],
      ['city_m', '도시(중간)', 'mk:ball:' + PS_GREEN, null, 'City (Medium)'], ['city_l', '도시(큼)', 'mk:circle:' + PS_GREEN, null, 'City (Large)'], ['capital', '수도', 'star', '#43a047', 'City (Capitol)'],
      ['flag_civ', '깃발', 'flag', '#d32f2f', 'Flag'], ['car_civ', '자동차', 'car', '#d32f2f', 'Car'], ['military', '군사 시설', 'flag', '#3949ab', 'Military'],
      ['tank', '전차', 'tank', '#558b2f', null], ['derrick', '유정', 'derrick', '#212121', 'Oil Field'], ['mine', '광산', 'mine', '#6d4c41', 'Mine'],
      ['tower_t', '높은 탑', 'tower', '#455a64', 'Tall Tower'], ['tower_s', '낮은 탑', 'tower', '#78909c', 'Short Tower'],
    ]],
    ['마린', [
      ['anchor', '닻', 'anchor', '#c49a2c', 'Anchor'], ['anch_no', '닻 금지', 'cross_x', '#c62828', 'Anchor Prohibited'], ['beacon', '등부표', 'rect', '#212121', 'Beacon'],
      ['marina', '마리나', 'sail', '#5e35b1', 'Marina'], ['ramp', '보트 슬로프', 'kayak', '#1e88e5', 'Boat Ramp'], ['fishing', '낚시', 'fish', '#1976d2', 'Fishing Area'],
      ['coastguard', '해양경찰', 't:CG', '#f9a825', null], ['port', '항구', 'ship', '#0277bd', null], ['fish_hot', '어장', 'fish', '#2e7d32', 'Fishing Hot Spot Facility'],
      ['bait', '미끼 · 낚시점', 'house', '#5d4037', 'Bait and Tackle'], ['diver1', '잠수 깃발', 'dive1', '#e53935', 'Diver Down Flag 1'], ['diver2', '잠수 깃발 2', 'dive2', '#1565c0', 'Diver Down Flag 2'],
      ['dock', '부두', 'bridge', '#455a64', null], ['buoy_w', '부표', 'ring', '#e53935', 'Buoy, White'], ['beach', '해변', 'umbrella', '#ef6c00', 'Beach'],
      ['shoal', '얕은 곳', 'waves', '#8d6e63', null], ['weed', '수초', 'grain', '#2e7d32', 'Weed Bed'], ['dropoff', '수심 급변', 'mountain', '#37474f', 'Drop-off'],
      ['stump', '그루터기', 'roundtree', '#795548', 'Stump'], ['danger', '위험(해골)', 'skull', '#424242', 'Skull and Crossbones'], ['wreck', '난파선', 'wreck', '#1565c0', 'Shipwreck'],
      ['lifebuoy', '구명부표', 'lifebuoy', '#e53935', 'Man Overboard'], ['light', '등대', 'light', '#00838f', 'Light'], ['bridge_m', '다리', 'bridge', '#c49a2c', 'Bridge'],
    ]],
    ['비행', [
      ['airport', '공항', 'ic:plane', '#1565c0', 'Airport'], ['heliport', '헬기장', 't:H', '#212121', 'Heliport'], ['private', '사설 비행장', 't:R', '#2e7d32', 'Private Field'],
      ['soft', '비포장 활주로', 'mk:ball:#bdbdbd', null, 'Soft Field'], ['glider', '활공장', 'glider', '#558b2f', 'Glider Area'], ['ultralight', '초경량 비행', 'ultralight', '#d32f2f', 'Ultralight Area'],
      ['parachute', '낙하산', 'parachute', '#1565c0', 'Parachute Area'], ['seaplane', '수상기 기지', 'anchor', '#c49a2c', 'Seaplane Base'],
    ]],
    ['운행 지원', [
      ['nav_w', '항행 표지 흰', 'mk:target:#9e9e9e', null, 'Navaid, White'], ['nav_r', '항행 표지 빨강', 'mk:target:' + PS_RED, null, 'Navaid, Red'], ['nav_g', '항행 표지 초록', 'mk:target:' + PS_GREEN, null, 'Navaid, Green'],
      ['nav_bl', '항행 표지 검정', 'mk:target:#212121', null, 'Navaid, Black'], ['nav_or', '항행 표지 주황', 'mk:target:#fb8c00', null, 'Navaid, Orange'], ['nav_v', '항행 표지 보라', 'mk:target:#8e24aa', null, 'Navaid, Violet'],
      ['vor', 'VOR', 'diamond4', '#1565c0', null], ['ndb', 'NDB', 'ring', '#8e24aa', null],
    ]],
    ['야외', [
      ['trail', '등산로', 'hiker', '#1565c0', 'Trail Head'], ['biketrail', '자전거길', 'bike', '#a1793a', 'Bike Trail'], ['waterski', '수상 스키', 'ski', '#0277bd', null],
      ['swim', '수영', 'swim', '#0277bd', 'Swimming Area'], ['skiing', '스키장', 'ski', '#1565c0', 'Ski Resort'], ['skating', '스케이트장', 'skate', '#0288d1', 'Ice Skating'],
      ['golf', '골프장', 'golf', '#43a047', 'Golf Course'], ['ballpark', '야구장', 'ball', '#d32f2f', 'Ball Park'], ['scenic', '경치 · 사진', 'ic:camera', '#455a64', 'Scenic Area'],
      ['picnic', '피크닉', 'picnic', '#2e7d32', 'Picnic Area'], ['tree', '나무', 'tree', '#2e7d32', 'Tree'], ['forest', '숲', 'trees', '#2e7d32', 'Forest'],
      ['summit', '산 정상', 'mountain', '#6d4c41', 'Summit'], ['camp', '캠핑장', 'tent', '#2e7d32', 'Campground'], ['lodge', '산장', 'cabin', '#6d4c41', 'Lodge'],
      ['rv', 'RV 캠핑', 'rv', '#455a64', 'RV Park'], ['shower', '샤워장', 'shower', '#0277bd', 'Shower'], ['water', '마실 물', 'drop', '#0288d1', 'Drinking Water'],
      ['4x4', '사륜 차량', 'car', '#c62828', null], ['atv', 'ATV', 'atv', '#c62828', 'ATV'], ['cemetery', '묘지', 'grave', '#757575', 'Cemetery'],
      ['steps', '발자국', 'steps', '#212121', 'Footprint'],
    ]],
    ['사냥', [
      ['biggame', '큰 짐승', 'deer', '#a1793a', 'Big Game'], ['blind', '잠복소', 'blind', '#6d4c41', 'Blind'], ['treestand', '나무 위 거치대', 'ladder', '#6d4c41', 'Tree Stand'],
      ['field', '사냥터', 'grain', '#a1793a', 'Hunting Area'], ['food', '먹이 · 도토리', 'acorn', '#a1793a', 'Food Source'], ['pond', '연못', 'pond', '#0288d1', null],
      ['tracks', '짐승 발자국', 'paw', '#212121', 'Animal Tracks'], ['bloodtrail', '혈흔 추적', 'drop', '#c62828', 'Blood Trail'], ['covey', '새 떼', 'birds', '#2e7d32', 'Covey'],
      ['deer', '사슴', 'deer', '#8d6e63', null], ['smallgame', '작은 짐승', 'paw', '#a1793a', 'Small Game'], ['upland', '산새', 'feather', '#8d6e63', 'Upland Game'],
      ['furbearer', '털짐승', 'paw', '#616161', 'Furbearer'], ['waterfowl', '물새', 'duck', '#558b2f', 'Waterfowl'],
    ]],
    ['교통', [
      ['gas', '주유소', 'fuel', '#43a047', 'Gas Station'], ['gas_plus', '주유소(편의점)', 'fuel', '#2e7d32', 'Convenience Store'], ['restroom', '화장실', 'people', '#1565c0', 'Restroom'],
      ['phone', '전화', 'phone', '#d32f2f', 'Telephone'], ['info', '안내', 'ic:info', '#1565c0', 'Information'], ['parking', '주차장', 't:P', '#d32f2f', 'Parking Area'],
      ['charge', '충전소', 't:E', '#1565c0', null], ['charge_pay', '유료 충전', 't:E€', '#1565c0', null], ['parking_pay', '유료 주차', 't:P$', '#c62828', null],
      ['transit', '대중교통', 'bus', '#1565c0', 'Ground Transportation'], ['truckstop', '화물 휴게소', 'truck', '#c49a2c', 'Truck Stop'], ['carrental', '렌터카', 'key', '#f9a825', 'Car Rental'],
      ['repair', '정비소', 'ic:wrench', '#d32f2f', 'Car Repair'], ['wrecker', '견인차', 'truck', '#d32f2f', 'Wrecker'], ['scales', '계근소', 'scales', '#6d4c41', 'Scales'],
      ['toll', '요금소', 'toll', '#d32f2f', 'Toll Booth'], ['crossing', '건널목', 'cross_x', '#f9a825', 'Crossing'], ['tunnel', '터널', 'tunnel', '#2e7d32', 'Tunnel'],
      ['stop', '멈춤', 'mk:square:#1565c0', null, null], ['train', '기차역', 'train', '#424242', 'Train Station'], ['milepost', '거리 표지', 't:MM', '#2e7d32', 'Mile Marker'],
      ['steep', '급경사', 'mountain', '#424242', null],
    ]],
    ['비즈니스', [
      ['bank', '은행 · ATM', 't:$', '#2e7d32', 'Bank'], ['euro', '유로', 't:€', '#c49a2c', null], ['pound', '파운드', 't:£', '#c49a2c', null], ['yen', '엔', 't:¥', '#c49a2c', null],
      ['restaurant', '식당', 'fork', '#1565c0', 'Restaurant'], ['bar', '술집', 'beer', '#f9a825', 'Bar'], ['winery', '와인', 'wine', '#ad1457', 'Winery'],
      ['fastfood', '음료 · 패스트푸드', 'cup', '#1976d2', 'Fast Food'], ['pizza', '피자', 'pizza', '#e65100', 'Pizza'], ['shopping', '쇼핑', 'cart', '#455a64', 'Shopping Center'],
      ['dept', '백화점', 'bag', '#f9a825', 'Department Store'], ['lodging', '숙소', 'bed', '#2e7d32', 'Lodging'], ['bowling', '볼링장', 'bowling', '#424242', 'Bowling'],
      ['fitness', '체육관', 'gym', '#2e7d32', 'Fitness Center'], ['movie', '영화관', 'movie', '#424242', 'Movie Theater'], ['theater', '공연장', 'masks', '#558b2f', 'Live Theater'],
      ['museum', '박물관', 'museum', '#616161', 'Museum'], ['stadium', '경기장', 'stadium', '#455a64', 'Stadium'], ['amuse', '놀이공원', 'wheel', '#c62828', 'Amusement Park'],
      ['pharmacy', '약국', 't:Rx', '#5d4037', 'Pharmacy'], ['zoo', '동물원', 'paw', '#616161', 'Zoo'],
    ]],
  ] },
  b: { name: '기본 포인트', style: 'pin', cats: [
    ['마커', [
      _m('a_r', '화살 빨강', 'arrow', PS_RED), _m('x_r', '엑스 빨강', 'x', PS_RED), _m('t_r', '과녁 빨강', 'target', PS_RED), _m('d_r', '점 빨강', 'ball', PS_RED), _m('v_r', '세모 빨강', 'down', PS_RED),
      _m('a_c', '화살 하늘', 'arrow', PS_CYAN), _m('x_c', '엑스 하늘', 'x', PS_CYAN), _m('t_c', '과녁 하늘', 'target', PS_CYAN), _m('d_c', '점 하늘', 'ball', PS_CYAN), _m('v_c', '세모 하늘', 'down', PS_CYAN),
      _m('a_g', '화살 초록', 'arrow', PS_GREEN), _m('x_g', '엑스 초록', 'x', PS_GREEN), _m('t_g', '과녁 초록', 'target', PS_GREEN), _m('d_g', '점 초록', 'ball', PS_GREEN), _m('v_g', '세모 초록', 'down', PS_GREEN),
      _m('a_y', '화살 노랑', 'arrow', PS_YEL), _m('x_y', '엑스 노랑', 'x', PS_YEL), _m('t_y', '과녁 노랑', 'target', PS_YEL), _m('d_y', '점 노랑', 'ball', PS_YEL), _m('v_y', '세모 노랑', 'down', PS_YEL),
    ]],
    ['일반', [
      ['home', '집', 'house', '#f9d000', null], ['office', '사무실', 'board', '#1e5fbf', null], ['building', '건물', 'building', '#1e5fbf', null], ['wc', '화장실', 'people', '#1e5fbf', null],
      ['wc_dis', '장애인 화장실', 't:WC', '#1e5fbf', null], ['disabled', '휠체어', 'chair', '#1e5fbf', null], ['enter', '들어가는 곳', 'enter', '#1e5fbf', null], ['exit', '나가는 곳', 'exit', '#1e5fbf', null],
      ['info', '안내', 'ic:info', '#1e5fbf', null], ['meet', '만나는 곳', 'diamond4', '#1e5fbf', null], ['warn', '주의', 'ic:warn', '#1e5fbf', null], ['noentry', '들어가지 말 것', 'nope', '#1e5fbf', null],
      ['nosmoke', '금연', 'nope', '#1e5fbf', null], ['smoke', '흡연', 'smoke', '#1e5fbf', null], ['trash', '쓰레기통', 'trash', '#1e5fbf', null], ['recycle', '재활용', 'recycle', '#1e5fbf', null],
      ['phone', '전화', 'phone', '#1e5fbf', null], ['wifi', '와이파이', 'wifi', '#1e5fbf', null], ['search', '찾기', 'ic:search', '#1e5fbf', null],
    ]],
    ['교통', [
      ['airport', '공항', 'ic:plane', '#7b4a2a', 'Airport'], ['bus', '버스', 'bus', '#7b4a2a', null], ['cable', '케이블카', 'cable', '#7b4a2a', null], ['car', '자동차', 'car', '#7b4a2a', null],
      ['rental', '렌터카', 'key', '#7b4a2a', null], ['charge', '충전소', 'fuel', '#7b4a2a', null], ['ferry', '여객선', 'ship', '#7b4a2a', null], ['tram', '전차', 'train', '#7b4a2a', null],
      ['gas', '주유소', 'fuel', '#7b4a2a', 'Gas Station'], ['port', '항구', 'anchor', '#7b4a2a', 'Anchor'], ['heli', '헬기장', 'ic:heli', '#7b4a2a', 'Heliport'], ['highway', '고속도로', 'tunnel', '#7b4a2a', null],
      ['pr', '환승 주차', 't:P+R', '#7b4a2a', null], ['parking', '주차장', 't:P', '#7b4a2a', 'Parking Area'], ['garage', '실내 주차', 't:P', '#5d3a1f', null], ['repair', '정비', 'ic:wrench', '#7b4a2a', 'Car Repair'],
      ['skilift', '스키 리프트', 'cable', '#7b4a2a', null], ['tire', '타이어', 'tire', '#7b4a2a', null], ['steam', '증기 기차', 'train', '#7b4a2a', null], ['taxi', '택시', 'car', '#7b4a2a', null],
      ['ticket', '매표소', 'board', '#7b4a2a', null], ['train', '기차역', 'train', '#7b4a2a', 'Train Station'], ['metro', '지하철', 'tunnel', '#7b4a2a', null],
    ]],
    ['관광', [
      ['attraction', '볼거리', 't:⌘', '#3aa33a', null], ['fireworks', '축제', 'sun', '#3aa33a', null], ['water', '마실 물', 'drop', '#3aa33a', 'Drinking Water'], ['picnic', '피크닉', 'picnic', '#3aa33a', 'Picnic Area'],
      ['campfire', '모닥불', 'fire', '#3aa33a', null], ['camping', '캠핑카', 'rv', '#3aa33a', 'Campground'], ['cross', '교차점', 'cross_x', '#3aa33a', null], ['beach', '해변', 'beach', '#3aa33a', 'Beach'],
      ['city', '도시', 'building', '#3aa33a', null], ['bridge', '다리', 'bridge', '#3aa33a', 'Bridge'], ['statue', '동상', 'monument', '#3aa33a', null], ['temple', '사찰', 'pagoda', '#3aa33a', null],
      ['castle', '성', 'castle', '#3aa33a', null], ['cemetery', '묘지', 'grave', '#3aa33a', 'Cemetery'], ['chapel', '성당', 'church', '#3aa33a', 'Church'], ['palace', '궁', 'castle', '#3aa33a', null],
      ['lighthouse', '등대', 'light', '#3aa33a', 'Light'], ['mine', '광산', 'hammer', '#3aa33a', 'Mine'], ['ruins', '유적', 'museum', '#3aa33a', null], ['monument', '기념비', 'monument', '#3aa33a', null],
      ['tower', '전망탑', 'tower', '#3aa33a', 'Tall Tower'], ['view', '전망대', 'eye', '#3aa33a', 'Scenic Area'], ['fountain', '분수', 'fountain', '#3aa33a', null], ['torii', '신사', 'torii', '#3aa33a', null],
    ]],
    ['문화 · 오락', [
      ['airshow', '에어쇼', 'ic:plane', '#9c2a9c', null], ['gallery', '미술관', 'palette', '#9c2a9c', null], ['casino', '카지노', 't:♠', '#9c2a9c', null], ['cinema', '영화관', 'movie', '#9c2a9c', 'Movie Theater'],
      ['music', '음악', 'music', '#9c2a9c', null], ['fun', '놀이 시설', 'wheel', '#9c2a9c', 'Amusement Park'], ['museum', '박물관', 'museum', '#9c2a9c', 'Museum'], ['concert', '공연', 'music', '#7b1f7b', null],
      ['theater', '극장', 'masks', '#9c2a9c', 'Live Theater'], ['zoo', '동물원', 'paw', '#9c2a9c', 'Zoo'],
    ]],
    ['음식 · 숙박', [
      ['hotel', '호텔', 'bed', '#5b2a8c', 'Lodging'], ['hostel', '숙소', 't:H', '#5b2a8c', null], ['cabin', '산장', 'cabin', '#5b2a8c', 'Lodge'], ['cafe', '카페', 'coffee', '#5b2a8c', null],
      ['restaurant', '식당', 'fork', '#5b2a8c', 'Restaurant'], ['fastfood', '패스트푸드', 'cup', '#5b2a8c', 'Fast Food'], ['icecream', '아이스크림', 'ice', '#5b2a8c', null], ['pizza', '피자', 'pizza', '#5b2a8c', 'Pizza'],
      ['pub', '술집', 'beer', '#5b2a8c', 'Bar'], ['tea', '찻집', 'teapot', '#5b2a8c', null], ['wine', '와인', 'wine', '#5b2a8c', 'Winery'],
    ]],
    ['쇼핑', [
      ['books', '서점', 'book', '#1f9b8f', null], ['clothes', '옷', 'shirt', '#1f9b8f', null], ['grocery', '식료품', 'basket', '#1f9b8f', 'Convenience Store'], ['florist', '꽃집', 'flower', '#1f9b8f', null],
      ['toys', '장난감', 'game', '#1f9b8f', null], ['gift', '선물', 'gift', '#1f9b8f', null], ['hardware', '공구', 'ic:wrench', '#1f9b8f', null], ['pets', '애완동물', 'pet', '#1f9b8f', null],
      ['market', '마트', 'cart', '#1f9b8f', 'Shopping Center'],
    ]],
    ['자연', [
      ['desert', '사막', 'cactus', '#1f6b2a', null], ['wetland', '습지', 'waves', '#1f6b2a', null], ['forest', '숲', 'trees', '#1f6b2a', 'Forest'], ['geyser', '간헐천', 'fountain', '#1f6b2a', null],
      ['valley', '골짜기', 'mountain', '#1f6b2a', null], ['hotspring', '온천', 'spring', '#1f6b2a', null], ['cave', '동굴', 'cave', '#1f6b2a', null], ['peak', '봉우리', 'mountain', '#1f6b2a', 'Summit'],
      ['pass', '고개', 'ski', '#1f6b2a', null], ['lake', '호수', 'waves', '#1f6b2a', null], ['tree', '나무', 'roundtree', '#1f6b2a', 'Tree'], ['volcano', '화산', 'volcano', '#1f6b2a', null],
      ['waterfall', '폭포', 'fall', '#1f6b2a', null],
    ]],
    ['스포츠', [
      ['climb', '암벽', 'climb', '#e06b0e', null], ['cycling', '자전거', 'bike', '#e06b0e', 'Bike Trail'], ['golf', '골프', 'golf', '#e06b0e', 'Golf Course'], ['hike', '걷기', 'hiker', '#e06b0e', 'Trail Head'],
      ['kayak', '카약', 'kayak', '#e06b0e', null], ['mtb', '산악자전거', 'bike', '#c05a0a', null], ['ski', '스키', 'ski', '#e06b0e', 'Ski Resort'], ['race', '경주', 'finish', '#e06b0e', null],
      ['sail', '요트', 'sail', '#e06b0e', 'Marina'], ['snowboard', '스노보드', 'ski', '#c05a0a', null], ['run', '달리기', 'run', '#e06b0e', null], ['swim', '수영', 'swim', '#e06b0e', 'Swimming Area'],
      ['start', '출발', 't:START', '#e06b0e', null], ['finish', '도착', 't:FINISH', '#e06b0e', null], ['startfinish', '출발 · 도착', 't:S/F', '#e06b0e', null],
    ]],
    ['보건 · 교육', [
      ['emergency', '응급 전화', 'phone', '#d32f2f', null], ['doctor', '병원 · 의사', 'caduceus', '#d32f2f', 'Medical Facility'], ['firstaid', '응급 처치', 'medic', '#d32f2f', null],
      ['hospital', '종합병원', 't:H', '#d32f2f', 'Medical Facility'], ['pharmacy', '약국', 'firstaid', '#d32f2f', 'Pharmacy'], ['kids', '어린이집', 'baby', '#e0a000', null],
      ['school', '학교', 'board', '#e0a000', 'School'], ['university', '대학', 'grad', '#e0a000', null],
    ]],
    ['공공기관', [
      ['office', '관공서', 'building', '#a01f2a', null], ['bank', '은행', 'bank', '#a01f2a', 'Bank'], ['court', '법원', 'courthouse', '#a01f2a', null], ['library', '도서관', 'book', '#a01f2a', 'Library'],
      ['fire', '소방서', 'soldier', '#a01f2a', null], ['military', '군사 시설', 'tank', '#a01f2a', 'Military'], ['police', '경찰', 'police', '#a01f2a', 'Police Station'], ['post', '우체국', 'letter', '#a01f2a', 'Post Office'],
    ]],
    ['기타', [
      ['star', '별', 'star', '#f2b705', null], ['heart', '하트', 'heart', '#e53935', null], ['lips', '입술', 'lips', '#e53935', null], ['globe', '지구', 'globe', '#2e7d32', null],
      ['sun', '해', 'sun', '#29b6f6', null], ['moon', '달 · 밤', 'moon', '#212121', null], ['photo', '사진', 'ic:camera', '#9e9e9e', null], ['sound', '소리', 'speaker', '#9e9e9e', null],
      ['video', '영상', 'video', '#9e9e9e', null], ['binoc', '살펴볼 곳', 'binoc', '#607d8b', null],
    ]],
  ] },
};

// ── 찾기 · 그리기 ─────────────────────────────────────────────────
const _psIdx = new Map();
Object.keys(PT_SYM_SETS).forEach(sk => PT_SYM_SETS[sk].cats.forEach(([cat, list]) => list.forEach(r => _psIdx.set(`${sk}/${r[0]}`, { set: sk, cat, k: r[0], nm: r[1], g: r[2], c: r[3], gx: r[4] || null }))));
function ptSymIs(icon) { return typeof icon === 'string' && icon.startsWith('sym:'); }
function ptSymGet(icon) { return ptSymIs(icon) ? _psIdx.get(icon.slice(4)) || null : null; }
function _psGlyph(g, fg) {
  if (!g) return '';
  if (g.startsWith('ic:')) {
    const p = typeof ICON_PATHS !== 'undefined' ? ICON_PATHS[g.slice(3)] : '';
    return `<g fill="none" stroke="${fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p || ''}</g>`;
  }
  if (g.startsWith('t:')) {
    const t = g.slice(2), n = [...t].length;
    const fs = n <= 1 ? 15 : n === 2 ? 11.5 : n <= 3 ? 9 : 6.2;
    return `<text x="12" y="${12 + fs * 0.36}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="${fs}" fill="${fg}">${String(t).replace(/[<>&]/g, '')}</text>`;
  }
  // 잠수 깃발 — 빨강 바탕 흰 사선 / 파랑 · 흰 반반(국제신호기 A)
  if (g === 'dive1') return `<rect x="2" y="4" width="20" height="16" fill="#e53935"/><path d="M2 4l20 16" stroke="#fff" stroke-width="3.4"/>`;
  if (g === 'dive2') return `<path d="M2 4h10v16H2z" fill="#fff"/><path d="M12 4h10l-4 8 4 8H12z" fill="#1565c0"/>`;
  const p = PS_G[g] || '';
  if (p.startsWith('f:')) return `<path d="${p.slice(2)}" fill="${fg}"/>`;
  return `<path d="${p}" fill="none" stroke="${fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
}
// 기호 하나 — SVG 글. px 는 바깥 상자 크기.
function ptSymSvg(icon, px) {
  const s = ptSymGet(icon);
  if (!s) return '';
  const P = px || 24, sty = PT_SYM_SETS[s.set].style;
  // 마커 모양 — 바탕 없이 그 모양 그대로
  if (String(s.g).startsWith('mk:')) {
    const [, shape, col] = s.g.split(':');
    const f = PS_MARK[shape] || PS_MARK.circle;
    return `<svg class="ps-ic" width="${P}" height="${P}" viewBox="0 0 24 24" style="display:block;overflow:visible;filter:drop-shadow(0 0 1px rgba(0,0,0,.7))">${f(col)}</svg>`;
  }
  if (s.g === 'heart' || s.g === 'star') {
    if (sty === 'badge') return `<svg class="ps-ic" width="${P}" height="${P}" viewBox="0 0 24 24" style="display:block;filter:drop-shadow(0 0 1px rgba(0,0,0,.8))"><path d="${PS_G[s.g].slice(2)}" fill="${s.c}" stroke="#222" stroke-width="1"/></svg>`;
  }
  if (s.g === 'dive1' || s.g === 'dive2') {
    return `<svg class="ps-ic" width="${P}" height="${P}" viewBox="0 0 24 24" style="display:block;filter:drop-shadow(0 0 1px rgba(0,0,0,.7))"><g stroke="#222" stroke-width=".6">${_psGlyph(s.g)}</g></svg>`;
  }
  if (sty === 'pin') {
    // 기본 포인트 — 둥근 네모 핀(아래 꼭지가 그 자리)
    return `<svg class="ps-ic" width="${P}" height="${Math.round(P * 1.2)}" viewBox="0 0 24 29" style="display:block;overflow:visible;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.6))">` +
      `<path d="M4 1.5h16a2.5 2.5 0 0 1 2.5 2.5v16a2.5 2.5 0 0 1-2.5 2.5h-5L12 27.5 9 22.5H4A2.5 2.5 0 0 1 1.5 20V4A2.5 2.5 0 0 1 4 1.5z" fill="${s.c}" stroke="#fff" stroke-width="1.4"/>` +
      `<g transform="translate(4.2 3.4) scale(.65)">${_psGlyph(s.g, '#fff')}</g></svg>`;
  }
  // 가민 스타일 — 둥근 네모 판에 흰 그림
  return `<svg class="ps-ic" width="${P}" height="${P}" viewBox="0 0 24 24" style="display:block;filter:drop-shadow(0 0 1.2px rgba(0,0,0,.7))">` +
    `<rect x="1.5" y="1.5" width="21" height="21" rx="4.5" fill="${s.c}" stroke="rgba(255,255,255,.85)" stroke-width="1"/>` +
    `<g transform="translate(3.6 3.6) scale(.7)">${_psGlyph(s.g, '#fff')}</g></svg>`;
}
// 아래 끝이 그 자리인 기호인가(핀 · 깃발) — 나머지는 가운데
function ptSymBottom(icon) {
  const s = ptSymGet(icon);
  if (!s) return true;
  if (PT_SYM_SETS[s.set].style === 'pin' && !String(s.g).startsWith('mk:')) return true;
  return /^mk:(flag|pin|arrow|down):/.test(s.g) || s.g === 'flag';
}
// 글 줄 안에 작게(팝업 · 목록)
function ptIconInline(icon, px) {
  if (!icon) return '';
  if (ptSymIs(icon)) { const h = ptSymSvg(icon, px || 16); return h ? `<span class="ps-inl" style="display:inline-block;vertical-align:-3px">${h}</span>` : ''; }
  return String(icon).replace(/[<>&]/g, '');
}
function ptSymName(icon) { const s = ptSymGet(icon); return s ? s.nm : ''; }
// GPX <sym> — 가민 기호 이름 ↔ 이 앱 기호
function ptSymGarmin(icon) { const s = ptSymGet(icon); return s && s.gx ? s.gx : null; }
function ptSymFromGarmin(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return null;
  for (const [id, s] of _psIdx) if (s.set === 'g' && s.gx && s.gx.toLowerCase() === k) return 'sym:' + id;
  for (const [id, s] of _psIdx) if (s.gx && s.gx.toLowerCase() === k) return 'sym:' + id;
  return null;
}

// ── 고르는 판 ─────────────────────────────────────────────────────
// 이모지 · 가민 스타일 · 기본 포인트 — 갈래 제목 아래 칸으로 늘어놓는다. 고른 것은 테두리.
let ptSymTabKey = 'emoji';
try { ptSymTabKey = localStorage.getItem('ptSymTab') || 'emoji'; } catch (e) { _swallow(e); }
function ptSymTab(k) {
  ptSymTabKey = ['emoji', 'g', 'b'].includes(k) ? k : 'emoji';
  try { localStorage.setItem('ptSymTab', ptSymTabKey); } catch (e) { _swallow(e); }
  try { if (typeof _tpRefresh === 'function') _tpRefresh(); } catch (e) { _swallow(e); }
}
// actName: 고르면 부를 액션(인자 하나 — 고른 값) · extra: 액션 앞에 붙일 인자(예: 'emoji')
function ptSymPickerHtml(cur, actName, emojis, lead) {
  const tab = ptSymTabKey;   // 고른 탭 그대로(마지막에 쓴 탭을 기억한다)
  const a = v => lead != null ? act(actName, lead, v) : act(actName, v);
  const chip = (k, t) => `<span class="ps-tab${tab === k ? ' on' : ''}" ${act('ptSymTab', k)}>${t}</span>`;
  let h = `<div class="ps-tabs">${chip('emoji', '이모지')}${chip('g', '가민 스타일')}${chip('b', '기본 포인트')}</div>`;
  if (tab === 'emoji') {
    h += `<div class="ps-grid">` + (emojis || []).map(em => `<div class="ps-cell${cur === em ? ' on' : ''}" ${a(em)} title="${em}"><span class="ps-em">${em}</span></div>`).join('') + `</div>`;
    return h;
  }
  const S = PT_SYM_SETS[tab];
  S.cats.forEach(([cat, list]) => {
    h += `<div class="ps-cat">${cat}</div><div class="ps-grid">` + list.map(r => {
      const v = `sym:${tab}/${r[0]}`;
      return `<div class="ps-cell${cur === v ? ' on' : ''}" ${a(v)} title="${r[1]}" aria-label="${r[1]}">${ptSymSvg(v, 24)}</div>`;
    }).join('') + `</div>`;
  });
  return h;
}
function ptSymCount(set) { return PT_SYM_SETS[set].cats.reduce((n, c) => n + c[1].length, 0); }

appRegister({ ptSymTab });
