// Gera as molduras de avatar em SVG (public/image/frames). Desenhos originais do Purp.
// Uso: node scripts/generate-avatar-frames.js
// Sistema de coordenadas: 200×200, centro (100,100). O avatar ocupa o círculo de raio 64
// (64% da largura), então a moldura é exibida 1,5625× maior que o avatar.
const fs = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, '..', 'public', 'image', 'frames');
fs.mkdirSync(out, { recursive: true });

const C = 100;
const AVATAR_R = 64;
const f = n => Number(n.toFixed(2));
function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const polar = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [f(C + r * Math.cos(a)), f(C + r * Math.sin(a))]; };
const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400">` +
  `<defs>${defs}</defs>${body}</svg>\n`;
const glow = (id, std, extra = '') => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%">` +
  `<feGaussianBlur stdDeviation="${std}" result="b"/>${extra}<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const spin = (dur, reverse = false) => `<animateTransform attributeName="transform" type="rotate" ` +
  `from="${reverse ? 360 : 0} ${C} ${C}" to="${reverse ? 0 : 360} ${C} ${C}" dur="${dur}s" repeatCount="indefinite"/>`;
// Coroa circular entre dois raios (o miolo do avatar fica livre).
const annulus = (r1, r2) => `M${C + r2},${C}A${r2},${r2} 0 1,0 ${C - r2},${C}A${r2},${r2} 0 1,0 ${C + r2},${C}Z` +
  `M${C + r1},${C}A${r1},${r1} 0 1,1 ${C - r1},${C}A${r1},${r1} 0 1,1 ${C + r1},${C}Z`;
function jaggedRing(r, amp, points, rand) {
  let d = '';
  for (let i = 0; i <= points; i++) {
    const [x, y] = polar(r + (rand() * 2 - 1) * amp, (i / points) * 360);
    d += `${i ? 'L' : 'M'}${x},${y}`;
  }
  return d + 'Z';
}
const at = (r, deg, inner, rotate = 0, scale = 1) => {
  const [x, y] = polar(r, deg);
  return `<g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">${inner}</g>`;
};

// Formas reutilizadas
const SPARKLE = 'M0,-10C1,-3 3,-1 10,0C3,1 1,3 0,10C-1,3 -3,1 -10,0C-3,-1 -1,-3 0,-10Z';
const skull = (fill = '#f7a8c4', ink = '#2b1533') =>
  `<path d="M-9,-1C-9,-8 -5,-11 0,-11C5,-11 9,-8 9,-1C9,3 7,5 5,6L5,9C5,10.2 4,11 3,11L-3,11C-4,11 -5,10.2 -5,9L-5,6C-7,5 -9,3 -9,-1Z" fill="${fill}" stroke="${ink}" stroke-width="1.4" stroke-linejoin="round"/>` +
  `<ellipse cx="-3.6" cy="0" rx="2.6" ry="3" fill="${ink}"/><ellipse cx="3.6" cy="0" rx="2.6" ry="3" fill="${ink}"/>` +
  `<circle cx="-2.8" cy="-1" r=".8" fill="#fff"/><circle cx="4.4" cy="-1" r=".8" fill="#fff"/>` +
  `<path d="M0,3.4l-1.2,1.9h2.4Z" fill="${ink}"/><path d="M-2,8.2v2.2M0,8.2v2.6M2,8.2v2.2" stroke="${ink}" stroke-width=".9" stroke-linecap="round"/>` +
  `<path d="M-6.5,-6.5C-5.5,-8 -4,-8.6 -2.6,-8.6" stroke="#fff" stroke-opacity=".6" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
const petal = color => `<path d="M0,0C-5,-4 -6,-10 -3,-14L0,-12L3,-14C6,-10 5,-4 0,0Z" fill="${color}"/>`;
const sakura = (fill = '#ffc4dc', edge = '#f08cb7') => {
  let g = '';
  for (let i = 0; i < 5; i++) g += `<g transform="rotate(${i * 72})"><path d="M0,0C-5,-4 -6,-10 -3,-14L0,-12L3,-14C6,-10 5,-4 0,0Z" fill="${fill}" stroke="${edge}" stroke-width=".8"/><path d="M0,-2V-9" stroke="${edge}" stroke-width=".7" stroke-linecap="round"/></g>`;
  return g + '<circle r="2.6" fill="#ffd66b" stroke="#e8a63a" stroke-width=".6"/>';
};
const BAT = 'M0,-2C1.5,-4.5 3.5,-5 5,-3C8,-6.5 13,-6.5 16.5,-2C13.5,-2.2 12.3,.6 12,3C10.2,1.2 8.2,1 6.3,3C5.2,1.2 3,1 0,4C-3,1 -5.2,1.2 -6.3,3C-8.2,1 -10.2,1.2 -12,3C-12.3,.6 -13.5,-2.2 -16.5,-2C-13,-6.5 -8,-6.5 -5,-3C-3.5,-5 -1.5,-4.5 0,-2Z' +
  'M-1.6,-2.4L-2.6,-6.4L-.2,-3.6ZM1.6,-2.4L2.6,-6.4L.2,-3.6Z';
// Corvo visto de frente, asas abertas (as asas batem nas versões animadas).
const crowWings = '<path d="M-1.5,-1C-5,-6 -11,-9 -21,-8L-17.5,-6.2L-21,-5L-16.5,-3.6L-19,-2.2L-14,-1.4C-9,-.8 -5,.8 -2,3Z' +
  'M1.5,-1C5,-6 11,-9 21,-8L17.5,-6.2L21,-5L16.5,-3.6L19,-2.2L14,-1.4C9,-.8 5,.8 2,3Z" fill="#231a2b" stroke="#ff7b84" stroke-width=".6" stroke-linejoin="round"/>';
const crowBody = '<path d="M0,-6.2C2.2,-6.2 3.2,-4.6 3,-2.6C4.4,-.6 4.2,4 2.6,7L4.6,11.5L0,9.6L-4.6,11.5L-2.6,7C-4.2,4 -4.4,-.6 -3,-2.6C-3.2,-4.6 -2.2,-6.2 0,-6.2Z" fill="#1a1420" stroke="#ff7b84" stroke-width=".6" stroke-linejoin="round"/>' +
  '<path d="M-.9,-3.4L0,-1.2L.9,-3.4Z" fill="#e8b04a"/><circle cx="-1.3" cy="-4.4" r=".55" fill="#ff3b47"/><circle cx="1.3" cy="-4.4" r=".55" fill="#ff3b47"/>';
const crow = (flap = 0) => (flap
  ? `<g>${crowWings}<animateTransform attributeName="transform" type="scale" values="1 1;1 -.45;1 1" dur="${flap}s" repeatCount="indefinite"/></g>`
  : crowWings) + crowBody;
const cloud = (fill, line) =>
  `<path d="M-16,6C-21,6 -22,-2 -16,-3C-17,-9 -9,-12 -5,-7C-3,-13 7,-13 8,-6C13,-9 19,-5 16,0C21,1 20,7 15,7Z" fill="${fill}" stroke="${line}" stroke-width="1.2" stroke-linejoin="round"/>` +
  `<path d="M-9,2C-9,-1.5 -5,-2.5 -4,0C-3.2,2 -6,2.6 -6.4,.8M3,1C3,-2.5 8,-3 8.6,0C9,2 6.4,2.6 6,.9" fill="none" stroke="${line}" stroke-width="1" stroke-linecap="round"/>`;

const frames = [];
const add = (token, body, defs) => frames.push({ token, content: svg(body, defs) });

// 1. Anel lilás (estática, comum)
{
  let beads = '';
  for (let i = 0; i < 12; i++) beads += `<circle cx="${polar(71.5, i * 30)[0]}" cy="${polar(71.5, i * 30)[1]}" r="${i % 3 ? 1.6 : 2.6}" fill="#f4e8ff" stroke="#9b6fe0" stroke-width=".8"/>`;
  add('lilac-ring',
    `<path d="${annulus(62, 69)}" fill="url(#g)" fill-rule="evenodd"/><circle cx="100" cy="100" r="62.5" fill="none" stroke="#5b3a91" stroke-width="1.2"/>` +
    `<circle cx="100" cy="100" r="71.5" fill="none" stroke="#c9a7ff" stroke-width="1.4"/>${beads}`,
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7d4ff"/><stop offset=".5" stop-color="#a77be8"/><stop offset="1" stop-color="#6c46b4"/></linearGradient>');
}

// 2. Pétalas de cerejeira (estática, comum)
{
  let flowers = '';
  [[-50, 1.4], [-26, .95], [35, 1.15], [150, 1.45], [174, .95], [205, 1.1]].forEach(([deg, s]) => { flowers += at(69, deg, sakura(), deg * 1.7, s); });
  add('sakura',
    `<path d="${annulus(62, 68)}" fill="url(#g)" fill-rule="evenodd"/><circle cx="100" cy="100" r="68" fill="none" stroke="#e98bb5" stroke-width="1"/>` +
    `<path d="M${polar(73, -70).join(',')}A73,73 0 0,1 ${polar(73, 50).join(',')}" fill="none" stroke="#7a4b3a" stroke-width="2.2" stroke-linecap="round"/>` +
    `<path d="M${polar(73, 130).join(',')}A73,73 0 0,1 ${polar(73, 225).join(',')}" fill="none" stroke="#7a4b3a" stroke-width="2.2" stroke-linecap="round"/>${flowers}`,
    '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe1ee"/><stop offset="1" stop-color="#f5a3c7"/></linearGradient>');
}

// 3. Poeira estelar (estática, comum)
{
  const rand = rng(7); let stars = '';
  for (let i = 0; i < 26; i++) {
    const deg = i * (360 / 26) + rand() * 6; const s = .28 + rand() * .42;
    stars += at(70 + (rand() * 2 - 1) * 5, deg, `<path d="${SPARKLE}" fill="${['#ffffff', '#cfe3ff', '#e5cfff', '#ffe9a8'][i % 4]}"/>`, 0, s);
  }
  add('starlight',
    `<path d="${annulus(62, 66)}" fill="url(#g)" fill-rule="evenodd"/><circle cx="100" cy="100" r="70" fill="none" stroke="url(#g)" stroke-width=".8" stroke-dasharray="1 4" stroke-linecap="round"/>` +
    `<g filter="url(#glow)">${stars}</g>`,
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fb8ff"/><stop offset="1" stop-color="#b48cff"/></linearGradient>' + glow('glow', 1.2));
}

// 4. Caveirinhas fofas (estática, rara)
const cuteSkullsBase = (animated) => {
  const bob = (dur, delay) => animated
    ? `<animateTransform attributeName="transform" type="translate" additive="sum" values="0 0;0 -3;0 0" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/>` : '';
  const twinkle = (dur, delay) => animated
    ? `<animateTransform attributeName="transform" type="scale" additive="sum" values="1;.45;1" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/>` : '';
  const place = (r, deg, inner, scale, anim) => { const [x, y] = polar(r, deg); return `<g transform="translate(${x} ${y})"><g>${anim}<g transform="scale(${scale})">${inner}</g></g></g>`; };
  return `<path d="${annulus(62, 71)}" fill="url(#g)" fill-rule="evenodd"/>` +
    `<circle cx="100" cy="100" r="71" fill="none" stroke="#2b1533" stroke-width="3"/><circle cx="100" cy="100" r="62" fill="none" stroke="#6b3fa0" stroke-width="1.6"/>` +
    place(76, 0, skull(), 1.45, bob(2.2, 0)) + place(77, 166, skull(), 1.3, bob(2.2, .4)) + place(77, 194, skull(), 1.3, bob(2.2, .8)) +
    place(80, 40, `<path d="${SPARKLE}" fill="#f7c6e0" stroke="#2b1533" stroke-width="1"/>`, 1.25, twinkle(1.8, 0)) +
    place(86, 55, `<path d="${SPARKLE}" fill="#d9c4ff" stroke="#2b1533" stroke-width="1"/>`, .7, twinkle(1.8, .6)) +
    place(82, 300, `<path d="${SPARKLE}" fill="#d9c4ff" stroke="#2b1533" stroke-width="1"/>`, .85, twinkle(2.1, .3)) +
    place(76, 232, `<g transform="rotate(-35)"><path d="M-12,-4L-5,-2V2L-12,4Z M12,-4L5,-2V2L12,4Z" fill="#f7a8c4" stroke="#2b1533" stroke-width="1.1" stroke-linejoin="round"/><rect x="-5.5" y="-4" width="11" height="8" rx="3" fill="#fff" stroke="#2b1533" stroke-width="1.1"/><path d="M-2,-1.5h1M1,-1.5h1M-1.5,1.2h3" stroke="#2b1533" stroke-width=".9" stroke-linecap="round"/></g>`, 1.3, '') +
    place(77, 100, `<g transform="rotate(10)"><path d="M-6,-8C-7,-13 7,-13 6,-8" fill="none" stroke="#2b1533" stroke-width="1.1"/><rect x="-8" y="-8" width="16" height="17" rx="5" fill="#8c63c9" stroke="#2b1533" stroke-width="1.2"/><circle cx="0" cy="-1" r="4.2" fill="#f2e8ff" stroke="#2b1533" stroke-width="1"/><path d="M-2,-1h4M0,-3v4" stroke="#8c63c9" stroke-width="1.3" stroke-linecap="round"/><path d="M-1,5h2" stroke="#2b1533" stroke-width="1"/></g>`, 1.2, bob(2.6, .2));
};
add('cute-skulls', cuteSkullsBase(false),
  '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cdb6ee"/><stop offset="1" stop-color="#9f7fd6"/></linearGradient>');

// 5. Capuz de gatinho (estática, rara)
const catHood = (animated) => {
  const hood = 'M30,170C17,128 20,82 40,56L34,8L74,34C83,30 91,29 100,29C109,29 117,30 126,34L166,8L160,56C180,82 183,128 170,170' +
    'C160,158 150,152 140,160C128,176 72,176 60,160C50,152 40,158 30,170Z';
  const hole = `M${C + AVATAR_R - 1},${C}A${AVATAR_R - 1},${AVATAR_R - 1} 0 1,0 ${C - AVATAR_R + 1},${C}A${AVATAR_R - 1},${AVATAR_R - 1} 0 1,0 ${C + AVATAR_R - 1},${C}Z`;
  const blink = animated ? '<animateTransform attributeName="transform" type="scale" values="1 1;1 1;1 .1;1 1" keyTimes="0;.9;.95;1" dur="3.5s" repeatCount="indefinite"/>' : '';
  const twitch = (side) => animated ? `<animateTransform attributeName="transform" type="rotate" values="0 ${side} 40;${side < 100 ? -6 : 6} ${side} 40;0 ${side} 40;0 ${side} 40" keyTimes="0;.08;.16;1" dur="4s" begin="${side < 100 ? 0 : 1.3}s" repeatCount="indefinite"/>` : '';
  const wisps = animated ? [[22, 120, 0], [178, 96, 1.2], [26, 70, 2.1]].map(([x, y, d]) =>
    `<g transform="translate(${x} ${y})"><path d="M0,6C-5,2 -3,-4 0,-9C3,-4 5,2 0,6Z" fill="#c69bff" opacity="0"><animate attributeName="opacity" values="0;.85;0" dur="3s" begin="${d}s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 6;0 -10" dur="3s" begin="${d}s" repeatCount="indefinite"/></path></g>`).join('') : '';
  return `${wisps}<g filter="url(#shadow)">` +
    `<g>${twitch(54)}<path d="M40,56L34,8L74,34Z" fill="url(#hood)"/><path d="M44,48L41,20L66,36Z" fill="#5a0d16"/></g>` +
    `<g>${twitch(146)}<path d="M160,56L166,8L126,34Z" fill="url(#hood)"/><path d="M156,48L159,20L134,36Z" fill="#5a0d16"/></g>` +
    `<path d="${hood} ${hole}" fill="url(#hood)" fill-rule="evenodd" stroke="#3d070e" stroke-width="1.5"/>` +
    `<circle cx="100" cy="100" r="${AVATAR_R}" fill="none" stroke="#3d070e" stroke-width="3"/>` +
    `<path d="M24,102L36,114M36,102L24,114M164,102L176,114M176,102L164,114" stroke="#2a0509" stroke-width="2.4" stroke-linecap="round"/>` +
    `<path d="M30,92V128M170,92V128" stroke="#2a0509" stroke-width="2.4" stroke-linecap="round"/>` +
    `<path d="M168,60C172,64 174,70 173,74M174,62C177,66 178,71 177,75" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round" fill="none"/></g>` +
    // Medalhão do gatinho remendado
    `<g transform="translate(100 168)"><path d="M-17,-6L-19,-20L-8,-13C-3,-15 3,-15 8,-13L19,-20L17,-6C20,0 20,8 14,13C8,18 -8,18 -14,13C-20,8 -20,0 -17,-6Z" fill="url(#badge)" stroke="#1c1c22" stroke-width="1.6"/>` +
    `<path d="M-9,-4L-3,2M-3,-4L-9,2" stroke="#1c1c22" stroke-width="2" stroke-linecap="round"/>` +
    `<g transform="translate(6 -1)"><g>${blink}<circle r="4.4" fill="#cfd6ff" stroke="#1c1c22" stroke-width="1.4"/><circle r="1.6" fill="#1c1c22"/></g></g>` +
    `<path d="M-7,9C-3,12 3,12 7,9M-4,8.2v2.6M0,8.8v2.8M4,8.2v2.6" stroke="#1c1c22" stroke-width="1.1" fill="none" stroke-linecap="round"/>` +
    `<path d="M12,-12L15,-4M14,-10l-3,1.5M15,-7l-3,1.5" stroke="#1c1c22" stroke-width=".9"/><circle cx="-14" cy="4" r="1.4" fill="#c86b9e" opacity=".8"/></g>`;
};
const hoodDefs = '<linearGradient id="hood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c41e2d"/><stop offset=".6" stop-color="#9c1220"/><stop offset="1" stop-color="#6d0b15"/></linearGradient>' +
  '<linearGradient id="badge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a7a7b5"/><stop offset="1" stop-color="#6b6b7a"/></linearGradient>' +
  '<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity=".55"/></filter>';
add('cat-hood', catHood(false), hoodDefs);

// 6. Nuvens carmesim (estática, rara) e 11. Corvos da lua vermelha (animada, épica)
const crimson = (animated) => {
  const rand = rng(11); let brush = '';
  for (let i = 0; i < 5; i++) {
    brush += `<circle cx="100" cy="100" r="${f(66 + (rand() * 2 - 1) * 2.4)}" fill="none" stroke="${['#5c0a10', '#8e141c', '#2a0a0e', '#b31b25', '#3b0c12'][i]}" stroke-width="${f(4 + rand() * 3.5)}" stroke-dasharray="${f(40 + rand() * 80)} ${f(6 + rand() * 18)}" stroke-dashoffset="${f(rand() * 100)}" stroke-linecap="round"/>`;
  }
  const crowAt = (r, deg, s, tilt) => at(r, deg, crow(0), tilt, s);
  let crows;
  if (animated) {
    crows = [[0, 1.25, 1, .5], [120, 1, -1, .42], [240, 1.1, 1, .55]].map(([start, s, flip, flap]) =>
      `<g><animateTransform attributeName="transform" type="rotate" from="${start} 100 100" to="${start + 360} 100 100" dur="18s" repeatCount="indefinite"/>${at(86, 0, crow(flap), 0, s)}</g>`).join('');
  } else crows = crowAt(84, 48, 1.25, 18) + crowAt(86, 238, 1.1, -14);
  const moon = `<g transform="translate(${polar(82, 315).join(' ')})"><circle r="11" fill="url(#moon)" filter="url(#glow)">` +
    (animated ? '<animate attributeName="r" values="11;12.2;11" dur="3s" repeatCount="indefinite"/>' : '') + '</circle></g>';
  let embers = '';
  if (animated) {
    const er = rng(5);
    for (let i = 0; i < 10; i++) {
      const [x, y] = polar(64 + er() * 14, er() * 360); const d = f(2 + er() * 2); const b = f(er() * 3);
      embers += `<circle cx="${x}" cy="${y}" r="${f(.7 + er() * .9)}" fill="#ff5a4a" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="${d}s" begin="${b}s" repeatCount="indefinite"/><animate attributeName="cy" values="${y};${f(y - 10)}" dur="${d}s" begin="${b}s" repeatCount="indefinite"/></circle>`;
    }
  }
  const clouds = at(80, 298, cloud('#b01a27', '#f3c77a'), -20, 1.4) + at(80, 202, cloud('#b01a27', '#f3c77a'), 10, 1.25) + at(84, 145, cloud('#8e1420', '#f3c77a'), 25, .85);
  const charm = at(80, 100, '<path d="M0,-16V-8" stroke="#7a1a1a" stroke-width="1"/><rect x="-6" y="-8" width="12" height="20" rx="1.2" fill="#f3e6cf" stroke="#7a5a3a" stroke-width=".8"/>' +
    '<text x="0" y="5.5" text-anchor="middle" font-size="10" font-family="serif" fill="#7d0f17" font-weight="700">夜</text>', -8, 1.25);
  return `${moon}<g filter="url(#rough)">${brush}</g>${embers}${clouds}${crows}${charm}`;
};
const crimsonDefs = '<radialGradient id="moon"><stop offset="0" stop-color="#ffb3a3"/><stop offset=".6" stop-color="#e0303a"/><stop offset="1" stop-color="#8b0d16"/></radialGradient>' +
  glow('glow', 3) + '<filter id="rough"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter>';
add('crimson-clouds', crimson(false), crimsonDefs);

// 7. Morcegos góticos (estática, rara)
{
  let thorns = '';
  for (let i = 0; i < 24; i++) {
    const deg = i * 15 + 7; const [x1, y1] = polar(70, deg - 3); const [x2, y2] = polar(77, deg); const [x3, y3] = polar(70, deg + 3);
    thorns += `M${x1},${y1}L${x2},${y2}L${x3},${y3}`;
  }
  const bats = at(86, 30, `<path d="${BAT}" fill="#2a1640" stroke="#c9a3ff" stroke-width=".7"/>`, 15, 1.55) + at(88, 62, `<path d="${BAT}" fill="#2a1640" stroke="#c9a3ff" stroke-width=".7"/>`, 40, 1) + at(88, 212, `<path d="${BAT}" fill="#2a1640" stroke="#c9a3ff" stroke-width=".7"/>`, -20, 1.25);
  const moon = `<g transform="translate(${polar(82, 320).join(' ')})"><path d="M5,-11A12,12 0 1,0 5,11A9,9 0 1,1 5,-11Z" fill="#f2e6b8" filter="url(#glow)"/></g>`;
  add('gothic-bats',
    `${moon}<path d="${thorns}" fill="#3a1b4f" stroke="#120818" stroke-width=".8"/>` +
    `<path d="${annulus(62, 70)}" fill="url(#g)" fill-rule="evenodd" stroke="#120818" stroke-width="1.2"/>` +
    `<circle cx="100" cy="100" r="66" fill="none" stroke="#a37be0" stroke-width=".9" stroke-dasharray="3 3"/>` +
    `${at(70, 180, '<path d="M0,-7L5,0L0,7L-5,0Z" fill="#b1265a" stroke="#120818" stroke-width="1"/><circle r="1.6" fill="#ffd0e0"/>')}${bats}`,
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4c2470"/><stop offset="1" stop-color="#1d0d2b"/></linearGradient>' + glow('glow', 2.5));
}

// 8. Neon pulsante (animada, épica)
add('neon-pulse',
  `<circle cx="100" cy="100" r="66" fill="none" stroke="#ff3fd8" stroke-width="3.2" filter="url(#glow)"><animate attributeName="stroke-opacity" values="1;.55;1" dur="1.6s" repeatCount="indefinite"/></circle>` +
  `<circle cx="100" cy="100" r="72" fill="none" stroke="#3ee8ff" stroke-width="1.8" filter="url(#glow)"><animate attributeName="stroke-width" values="1.8;2.8;1.8" dur="1.6s" begin=".8s" repeatCount="indefinite"/></circle>` +
  `<g>${spin(6)}<circle cx="100" cy="100" r="77" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-dasharray="18 30" stroke-linecap="round" filter="url(#glow)" opacity=".9"/></g>` +
  `<g>${spin(9, true)}<circle cx="100" cy="100" r="61.5" fill="none" stroke="#ff9bf0" stroke-width="1" stroke-dasharray="2 7" stroke-linecap="round"/></g>`,
  glow('glow', 2.2));

// 9. Órbita galáctica (animada, épica)
{
  const rand = rng(21); let dust1 = ''; let dust2 = '';
  const colors = ['#ffffff', '#b9d4ff', '#e4c8ff', '#8fe9ff', '#ffd6f5'];
  for (let i = 0; i < 70; i++) {
    const [x, y] = polar(66 + (rand() * 2 - 1) * 6, rand() * 360);
    const dot = `<circle cx="${x}" cy="${y}" r="${f(.35 + rand() * 1.1)}" fill="${colors[i % 5]}" opacity="${f(.5 + rand() * .5)}"/>`;
    if (i % 2) dust1 += dot; else dust2 += dot;
  }
  add('galaxy-orbit',
    `<path d="${annulus(62, 78)}" fill="url(#neb)" fill-rule="evenodd"/>` +
    `<g>${spin(40)}${dust1}</g><g>${spin(55, true)}${dust2}</g>` +
    `<g>${spin(12)}<g transform="translate(${polar(82, 0).join(' ')})"><circle r="5.2" fill="url(#planet)"/><ellipse rx="9" ry="2.4" fill="none" stroke="#f5d9a8" stroke-width="1" transform="rotate(-20)"/></g></g>` +
    `<g>${spin(20, true)}<circle cx="${polar(76, 180)[0]}" cy="${polar(76, 180)[1]}" r="2.4" fill="#9fe7ff" filter="url(#glow)"/></g>`,
    '<radialGradient id="neb" cx="100" cy="100" r="78" gradientUnits="userSpaceOnUse"><stop offset=".79" stop-color="#7b3ff2" stop-opacity="0"/><stop offset=".86" stop-color="#7b3ff2" stop-opacity=".55"/><stop offset=".93" stop-color="#2f6bff" stop-opacity=".35"/><stop offset="1" stop-color="#2f6bff" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="planet" cx=".35" cy=".35"><stop offset="0" stop-color="#ffe4b8"/><stop offset="1" stop-color="#c0662f"/></radialGradient>' + glow('glow', 1.5));
}

// 10. Festa das caveirinhas (animada, épica)
add('dancing-skulls', cuteSkullsBase(true),
  '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9c2ff"/><stop offset="1" stop-color="#a27ddf"/>' +
  '<animate attributeName="x2" values="0;.4;0" dur="4s" repeatCount="indefinite"/></linearGradient>');

// 11. Corvos da lua vermelha (animada, épica)
add('moon-crows', crimson(true), crimsonDefs);

// 12. Gatinho fantasma (animada, épica)
add('ghost-cat', catHood(true), hoodDefs);

// 13. Chamas violetas (animada, lendária)
{
  const rand = rng(33); let flames = ''; let inner = '';
  const flame = (w, h) => `M${-w},0C${-w},${f(-h * .45)} ${f(-w * .25)},${f(-h * .55)} 0,${-h}C${f(w * .25)},${f(-h * .55)} ${w},${f(-h * .45)} ${w},0Z`;
  for (let i = 0; i < 22; i++) {
    const deg = i * (360 / 22) + rand() * 5; const h = f(9 + rand() * 11); const w = f(4 + rand() * 2.5); const d = f(.7 + rand() * .7);
    flames += `<g transform="translate(${polar(66, deg).join(' ')}) rotate(${f(deg)})"><path d="${flame(w, h)}" fill="url(#fl)"><animateTransform attributeName="transform" type="scale" values="1 1;1.1 .6;.9 1.15;1 1" dur="${d}s" repeatCount="indefinite"/></path></g>`;
    inner += `<g transform="translate(${polar(66, deg + 8).join(' ')}) rotate(${f(deg + 8)})"><path d="${flame(w * .55, h * .55)}" fill="#fff2ff" opacity=".85"><animateTransform attributeName="transform" type="scale" values="1 .8;1 1.2;1 .8" dur="${f(d * 1.3)}s" repeatCount="indefinite"/></path></g>`;
  }
  add('violet-flames',
    `<circle cx="100" cy="100" r="68" fill="none" stroke="#a24bff" stroke-width="7" opacity=".55" filter="url(#blur)"/>` +
    `<g filter="url(#glow)">${flames}${inner}</g>` +
    `<circle cx="100" cy="100" r="64" fill="none" stroke="#f1d5ff" stroke-width="2.6"/><circle cx="100" cy="100" r="66.5" fill="none" stroke="#7d2bdc" stroke-width="2"/>`,
    '<linearGradient id="fl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#5b10c9"/><stop offset=".5" stop-color="#b24dff"/><stop offset="1" stop-color="#ff9cf5"/></linearGradient>' +
    glow('glow', 1.6) + '<filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>');
}

// 14. Tempestade de pétalas (animada, lendária)
{
  const rand = rng(44); let petals = '';
  const colors = ['#ffd1e4', '#ffb3d1', '#ff9cc4', '#fff0f6'];
  for (let i = 0; i < 16; i++) {
    const r = f(68 + rand() * 18); const start = f(rand() * 360); const dur = f(7 + rand() * 7); const s = f(.5 + rand() * .4);
    petals += `<g><animateTransform attributeName="transform" type="rotate" from="${start} 100 100" to="${start + 360} 100 100" dur="${dur}s" repeatCount="indefinite"/>` +
      `<g transform="translate(100 ${100 - r})"><g>${`<animateTransform attributeName="transform" type="rotate" from="0" to="${rand() > .5 ? 360 : -360}" dur="${f(2 + rand() * 3)}s" repeatCount="indefinite"/>`}<g transform="scale(${s})">${petal(colors[i % 4])}</g></g></g></g>`;
  }
  let flowers = '';
  [[-35, 1.4], [140, 1.25], [215, 1]].forEach(([deg, s]) => { flowers += at(69, deg, sakura('#ffd6e7', '#ec7fae'), deg, s); });
  add('sakura-storm',
    `<path d="${annulus(62, 69)}" fill="url(#g)" fill-rule="evenodd"/><circle cx="100" cy="100" r="69" fill="none" stroke="#f472a8" stroke-width="1.2" filter="url(#glow)"/>` +
    `<g>${spin(30)}<circle cx="100" cy="100" r="74" fill="none" stroke="#ffd1e4" stroke-width="1" stroke-dasharray="1 6" stroke-linecap="round"/></g>${flowers}${petals}`,
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe4ef"/><stop offset="1" stop-color="#f28dbb"/></linearGradient>' + glow('glow', 2));
}

// 15. Portal de energia (animada, lendária)
{
  const rand = rng(55);
  const bolts = [0, 1, 2, 3].map(i => {
    const values = [0, 1, 2, 3].map(k => (k === i ? 1 : 0)).concat(i === 0 ? 1 : 0).join(';');
    return `<path d="${jaggedRing(67, 4.2, 70 + i * 9, rand)}" fill="none" stroke="#ffd6fb" stroke-width="1.2" stroke-linejoin="round" opacity="${i ? 0 : 1}">` +
      `<animate attributeName="opacity" values="${values}" dur=".48s" calcMode="discrete" repeatCount="indefinite"/></path>`;
  }).join('');
  let sparks = '';
  for (let i = 0; i < 14; i++) {
    const deg = rand() * 360; const len = 5 + rand() * 9; let d = `M${polar(69, deg).join(',')}`;
    for (let s = 1; s <= 3; s++) d += `L${polar(69 + (len * s) / 3, deg + (rand() * 2 - 1) * 4).join(',')}`;
    const b = f(rand() * 1.5);
    sparks += `<path d="${d}" fill="none" stroke="#ff7bf1" stroke-width=".9" opacity="0"><animate attributeName="opacity" values="0;1;0" dur=".35s" begin="${b}s;s${i}.end+${f(.6 + rand())}s" id="s${i}" repeatCount="1"/></path>`;
  }
  let particles = '';
  for (let i = 0; i < 70; i++) {
    const deg = 90 + (rand() * 2 - 1) * 110; const [x, y] = polar(56 + rand() * 9, deg);
    particles += `<circle cx="${x}" cy="${y}" r="${f(.3 + rand() * .7)}" fill="${['#58c7ff', '#4d7dff', '#b38cff', '#7ff3ff'][i % 4]}" opacity="${f(.4 + rand() * .6)}">` +
      `<animate attributeName="opacity" values="${f(.2 + rand() * .4)};1;${f(.2 + rand() * .4)}" dur="${f(1 + rand() * 2)}s" repeatCount="indefinite"/></circle>`;
  }
  add('energy-portal',
    `<circle cx="100" cy="100" r="67" fill="none" stroke="#ff2bd6" stroke-width="9" opacity=".6" filter="url(#blur)"><animate attributeName="opacity" values=".5;.8;.5" dur="1.2s" repeatCount="indefinite"/></circle>` +
    `${particles}<circle cx="100" cy="100" r="67" fill="none" stroke="#ff4fe0" stroke-width="4" filter="url(#glow)"/>` +
    `<g filter="url(#glow)">${bolts}${sparks}</g>`,
    glow('glow', 1.8) + '<filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>');
}

for (const frame of frames) fs.writeFileSync(path.join(out, `${frame.token}.svg`), frame.content);
console.log(`${frames.length} molduras geradas em ${out}`);
