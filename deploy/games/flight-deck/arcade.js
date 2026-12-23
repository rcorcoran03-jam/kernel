// A copy of Flight Deck's arcade for the Kernel Lab game panel. Changed here: the wording around
// leaving, sound starts off, and it stops drawing while the panel hides it. The original's notes:
//
// The Cockpit's arcade: a break from the queue, and nothing to do with the records on the desk.
//
// play(from, cockpit) opens the window out of the element it is given (the Cockpit's HUD). What was
// under it drops off the bottom of the screen; the bar and tabs above it stay, still live, and a
// narrow sill stays at the bottom with a few lamps from the real Cockpit on it. Esc folds it back up.
//
// The game itself knows nothing about the desk. `cockpit` hands it the lamps to show and a read()
// that fetches them again; it lights them and sounds an alarm when something new turns up. The only
// thing it keeps is the best score and the sound setting, in this browser.
//
// Everything is drawn at the screen's own resolution on a plain 2D canvas, with no 3D library to load.
// The planes are smooth 3D models that arcade-planes.js draws and this file places. The world is x across, y up, z ahead. The camera rides
// behind and well above the jet, tilted down, so the ground ahead runs up most of the screen and
// there is time to see what drops in over the horizon. `at` is the one place that makes pixels.

import { hangar, PAINTS, propsOf, facesOf, coatOf } from './arcade-planes.js?v=20261223a';

const STORE = 'fd-arcade';
const SHIELD = 5;
const PLAYER_Z = 2;
const FAR = 78;                 // where things appear
const SHOT = 120;               // how fast your own fire travels
const BACK = 5;                 // how far the camera sits behind the jet
const LOW = .5, HIGH = 2.7;     // how low and high the jet flies
const SIGHT = { left: .04, right: .96, foot: .68 };   // how much of the view the sight covers; its top is under the score row
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const between = (low, high) => low + Math.random() * (high - low);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- colour ---------------------------------------------------------------------------------

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, share) => a.map((value, i) => value + (b[i] - value) * share);
const css = (colour, alpha = 1) => `rgba(${colour.map(value => Math.round(clamp(value, 0, 255))).join()},${alpha})`;

// ---- crates ---------------------------------------------------------------------------------
// A list of faces, each a colour and its corners, written for the right-hand side and mirrored.
// The planes have a file of their own.

const PAINT = { white: [246, 251, 255] };

const mirrored = faces => faces.flatMap(([colour, points, lift = 0]) => [
  { colour, points, lift }, { colour, points: points.map(([x, y, z]) => [-x, y, z]), lift }]);

const box = (colour, [x0, x1], [y0, y1], [z0, z1]) => [
  [colour, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]],
  [colour, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]]],
  [colour, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]]],
  [colour, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
  [colour, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]]
];

// ---- hills ----------------------------------------------------------------------------------
// Each hill is a patch of eroded ground made from noise, seen from a little above, and lit once.
// What is kept is only how bright each pixel is and how solid, so a sector can colour it cheaply.

const HILL = { wide: 420, high: 170, kinds: 6 };

function noise(seed) {
  const table = Float32Array.from({ length: 1024 }, (_, i) => { const n = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453; return n - Math.floor(n); });
  const spot = (x, y) => table[(x * 73 + y * 179) & 1023];
  const plain = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    const a = x - i, b = y - j;
    const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
    return (spot(i, j) * (1 - u) + spot(i + 1, j) * u) * (1 - v) + (spot(i, j + 1) * (1 - u) + spot(i + 1, j + 1) * u) * v;
  };
  // Folding the noise about its middle gives ridgelines and gullies instead of lumps.
  return (x, y) => {
    let sum = 0, level = .55, weight = 1;
    for (let octave = 0; octave < 5; octave++) {
      const fold = (1 - Math.abs(plain(x, y) * 2 - 1)) ** 1.6;
      sum += fold * level * weight;
      weight = clamp(fold * 1.5, .25, 1);
      level *= .48;
      x = x * 2.03 + 11.3; y = y * 2.03 + 5.7;
    }
    return sum;
  };
}

let hills;
function carveHills() {
  if (hills) return hills;
  const { wide, high, kinds } = HILL;
  const rows = 130;
  hills = Array.from({ length: kinds }, (_, kind) => {
    const ridge = noise(kind + 3);
    const ground = new Float32Array(wide * rows);
    const lean = (kind % 3 - 1) * .22;
    for (let j = 0; j < rows; j++) for (let i = 0; i < wide; i++) {
      const u = i / (wide - 1) * 2 - 1, v = j / (rows - 1) * 2 - 1;
      const ragged = ridge(u * 1.3 + 20, v * 1.3 + 9) * .5;
      const away = Math.hypot((u - lean * (1 - u * u)) * (1.02 + ragged * .3), v * (1.05 + ragged * .3));
      const swell = Math.max(0, 1 - away) ** .9;
      ground[j * wide + i] = swell * (.3 + .85 * ridge(u * 2.1 + kind, v * 1.5 + kind * 2));
    }
    const shade = new Float32Array(wide * high);
    const solid = new Float32Array(wide * high);
    for (let i = 0; i < wide; i++) {
      let top = high;
      for (let j = 0; j < rows && top > 0; j++) {
        const h = ground[j * wide + i];
        const y = Math.max(0, Math.round(high - 1 - j * .3 - h * high * .84));
        if (y >= top) continue;
        const across = (ground[j * wide + Math.min(wide - 1, i + 2)] - ground[j * wide + Math.max(0, i - 2)]) * 14;
        const along = (ground[Math.min(rows - 1, j + 1) * wide + i] - ground[Math.max(0, j - 1) * wide + i]) * 8;
        const lit = clamp(.52 - across * .3 - along * .16, 0, 1) * .8 + h * .22;
        for (let row = y; row < top; row++) { shade[row * wide + i] = lit; solid[row * wide + i] = clamp(h * 9, 0, 1); }
        top = y;
      }
    }
    return { shade, solid };
  });
  return hills;
}

// One sector's hills: the lit picture, and a flat one in the colour of the haze to fade it into.
function paintHills(sector) {
  const { wide, high } = HILL;
  const dark = mix(sector.rockInk.map(value => value * .42), rgb(sector.ground), .35);
  const bright = mix(sector.rockInk.map(value => value * 1.25), rgb(sector.glow), .32);
  return carveHills().map(({ shade, solid }) => [false, true].map(hazy => {
    const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: high });
    const ink = canvas.getContext('2d');
    const image = ink.createImageData(wide, high);
    for (let i = 0; i < shade.length; i++) {
      if (!solid[i]) continue;
      for (let c = 0; c < 3; c++) image.data[i * 4 + c] = hazy ? sector.haze[c] : dark[c] + (bright[c] - dark[c]) * shade[i];
      image.data[i * 4 + 3] = solid[i] * 255;
    }
    ink.putImageData(image, 0, 0);
    return canvas;
  }));
}

const CRATE = mirrored(box('white', [0, .5], [-.5, .5], [-.5, .5]));

// What each kind of attack may be flown by, from vintage to modern.
const CREWS = {
  drone: ['biplane', 'triplane', 'spitfire', 'gullwing', 'sabre'],
  dart: ['raptor', 'delta', 'sabre', 'spitfire', 'gullwing'],
  gunship: ['twinboom', 'attacker']
};

// ---- where you are flying -------------------------------------------------------------------
// The sky runs top to horizon, and its last colour is the haze that distance fades into. A boss
// ends each sector and opens the next.

const SECTORS = [
  { name: 'Sunrise', sky: ['#2467b8', '#66aee6', '#ffd9a8', '#ffc489'], ground: '#0d6478', line: '#9ff0ea', rock: '#3f7f86',
    sun: '#fff6d8', glow: '#ffd27a', sunAt: [.5, .015], sunSize: .06, light: [.35, .8, .5], cloud: '#ffffff', clouds: .8, stars: 0 },
  { name: 'Dusk', sky: ['#1b1147', '#6b2370', '#f0586a', '#ffa066'], ground: '#33174f', line: '#ff8fb0', rock: '#6a2f6e',
    sun: '#fff0b8', glow: '#ff7a59', sunAt: [.64, .02], sunSize: .08, light: [.6, .6, .5], cloud: '#ff9db0', clouds: .5, stars: 50 },
  { name: 'Night', sky: ['#020814', '#061b34', '#0d3f5e', '#1c6f80'], ground: '#041a26', line: '#5dffc0', rock: '#12465a',
    sun: '#f2f9ff', glow: '#9cd4ff', sunAt: [.72, .6], sunSize: .035, light: [.5, .9, -.3], cloud: '#4d86a3', clouds: .3, stars: 170 },
  { name: 'Orbit', sky: ['#02020a', '#080720', '#1c1250', '#4a2f9a'], ground: '#17142e', line: '#a99bff', rock: '#4b4570',
    sun: '#59b2ff', glow: '#4c8dff', sunAt: [.7, .5], sunSize: .1, light: [-.5, .8, -.4], cloud: '#8f7dff', clouds: 0, stars: 320 }
].map(sector => ({ ...sector, haze: rgb(sector.sky.at(-1)), rockInk: rgb(sector.rock), lineInk: rgb(sector.line) }));

const FOES = {
  dart: { w: 2.6, h: .85, hp: 1, speed: 16, points: 100, sway: .8 },
  drone: { w: 2.5, h: .85, hp: 1, speed: 13, points: 150, sway: 1.1 },
  gunship: { w: 3.1, h: .9, hp: 4, speed: 14, points: 400, sway: .6, reload: 1.5 },
  boss: { w: 6.4, h: 1.2, hp: 40, speed: 24, points: 5000, sway: 1.7, reload: 1.35 }
};

// ---- sound ----------------------------------------------------------------------------------

function speaker() {
  let audio, out, noise;
  const start = () => {
    if (audio) { if (audio.state === 'suspended') audio.resume().catch(() => {}); return; }
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    audio = new Audio();
    out = audio.createGain();
    out.gain.value = .16;
    out.connect(audio.destination);
    noise = audio.createBuffer(1, audio.sampleRate * .6, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  };
  const envelope = (level, seconds) => {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(level, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + seconds);
    gain.connect(out);
    return gain;
  };
  const tone = (from, to, seconds, level = .5, type = 'square', delay = 0) => {
    const osc = audio.createOscillator();
    const t = audio.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    osc.connect(envelope(level, seconds + delay));
    osc.start(t);
    osc.stop(t + seconds);
  };
  const burst = (seconds, level, cutoff) => {
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    source.buffer = noise;
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    source.connect(filter).connect(envelope(level, seconds));
    source.start();
    source.stop(audio.currentTime + seconds);
  };
  const sounds = {
    shoot: () => tone(880, 220, .08, .22),
    tick: () => tone(300, 200, .05, .3),
    boom: () => burst(.35, 1, 1400),
    hurt: () => { burst(.5, 1.2, 700); tone(180, 50, .4, .6, 'sawtooth'); },
    alert: () => [0, .22, .44, .9, 1.12, 1.34].forEach(delay => tone(1040, 1030, .13, .55, 'triangle', delay)),
    pick: () => { tone(520, 540, .08, .4); tone(780, 800, .14, .4, 'square', .08); },
    call: () => { tone(330, 335, .12, .35); tone(495, 500, .2, .35, 'square', .13); },
    alarm: () => [0, .3, .6].forEach(delay => tone(620, 380, .24, .4, 'sawtooth', delay)),
    over: () => tone(440, 60, .9, .6, 'sawtooth')
  };
  return {
    start,
    say: name => { if (audio?.state === 'running') sounds[name](); },
    stop: () => { audio?.close().catch(() => {}); audio = null; }
  };
}

// ---- the game -------------------------------------------------------------------------------

let open = null;

async function stylesheet() {
  if (document.querySelector('link[data-arcade], style[data-arcade]')) return;
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/arcade.css' });
  link.dataset.arcade = '';
  await new Promise(done => { link.onload = done; link.onerror = done; document.head.append(link); });
}

// A soft round light, drawn once per colour and stamped wherever something glows.
const lights = new Map();
function light(hex) {
  if (lights.has(hex)) return lights.get(hex);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d');
  const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  const colour = rgb(hex);
  [[0, 1], [.18, .62], [.45, .2], [1, 0]].forEach(([stop, alpha]) => fade.addColorStop(stop, css(colour, alpha)));
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 128, 128);
  lights.set(hex, canvas);
  return canvas;
}

// cockpit: { lamps, read, falls, landed }, all optional. A lamp is { key, label, short, alarm, href,
// items: [{ id, text }] }; `falls` is the element that drops away; landed() runs once it is closed.
export async function play(from, cockpit = {}) {
  if (open) return open;
  open = {};                    // held while the stylesheet loads, so a double click opens one game
  await stylesheet();

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { /* private mode: no best score */ }
  let best = Number(saved.best) || 0;
  let muted = saved.muted !== false;
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ best, muted })); } catch { /* as above */ } };

  const root = document.createElement('dialog');
  root.className = 'arcade';
  root.setAttribute('aria-label', 'Flight Deck arcade');
  root.innerHTML = `<canvas></canvas>
    <div class="arcade-bar">
      <p><span>Score</span><b data-score>0</b></p>
      <p class="arcade-best"><span>Best</span><b data-best>0</b></p>
      <div><span>Shield</span><div class="arcade-shield" role="img">${'<i></i>'.repeat(SHIELD)}</div></div>
      <p><span>Combo</span><b data-combo>x1</b></p>
      <div class="arcade-keys">
        <button type="button" data-do="sound"></button>
        <button type="button" data-do="pause" aria-label="Pause" title="Pause (P)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3h3.5v14H5zM11.5 3H15v14h-3.5z"/></svg></button>
        <button type="button" data-do="leave" aria-label="Back to start" title="Back to start (Esc)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.4 3 10 8.6 15.6 3 17 4.4 11.4 10 17 15.6 15.6 17 10 11.4 4.4 17 3 15.6 8.6 10 3 4.4z"/></svg></button>
      </div>
    </div>
    <div class="arcade-boss" hidden>Heavy bomber<div><i></i></div></div>
    <p class="arcade-call" role="status"></p>
    <div class="arcade-card" hidden><h2></h2><p></p><div>
      <button type="button" class="go" data-do="go"></button>
      <button type="button" data-do="leave">Back to start</button></div></div>
    <div class="arcade-pad" hidden aria-hidden="true"><i></i><span>Slide to aim</span></div>
    <p class="arcade-news" role="alert"></p>
    <div class="arcade-sill"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M-2 2H4L8 22H92L96 2H102V110H-2z"/></svg></div>`;
  const $ = selector => root.querySelector(selector);
  const canvas = $('canvas');
  const pen = canvas.getContext('2d', { alpha: false });
  const sound = speaker();
  const say = name => { if (!muted) sound.say(name); };

  let W = 0, H = 0, V = 0, ceiling = .07, bulk = 1, low = LOW, focal = 1, horizon = 0, tiltSin = 0, tiltCos = 1, reach = 2, unit = 1, backdrop, vignette, range;
  let detail = 1;               // drops a step on a machine that cannot keep up
  let g;                        // everything about the flight in progress
  const keys = new Set();
  let aim = null;               // where the mouse or finger wants the sight; null while keys steer
  let trigger = false;
  let touch = null;
  let eyeX = 0, eyeY = 4;

  const lookFrom = () => { eyeX = g.x * .45; eyeY = 4.3 + (g.y - 1.6) * .4; };
  // World to screen: x, y, pixels per unit there, and how far away it is.
  const at = (x, y, z) => {
    const up = y - eyeY;
    const ahead = z - PLAYER_Z + BACK;
    const depth = ahead * tiltCos - up * tiltSin;
    const size = focal / Math.max(.05, depth);
    return { x: W / 2 + (x - eyeX) * size, y: V / 2 - (up * tiltCos + ahead * tiltSin) * size, size, depth };
  };
  // And back: what lies under a point of the view, at a given distance ahead.
  const under = (px, py, z) => {
    const rise = (V / 2 - py) / focal;
    const ahead = z - PLAYER_Z + BACK;
    const up = ahead * (rise * tiltCos - tiltSin) / (tiltCos + rise * tiltSin);
    return { x: eyeX + (px - W / 2) * (ahead * tiltCos - up * tiltSin) / focal, y: eyeY + up };
  };

  // ---- setting up ----

  function reset() {
    g = {
      mode: 'fly', x: 0, y: 1.4, vx: 0, vy: 0, bank: 0, time: 0, way: 0, score: 0, shield: SHIELD, safe: 2, chain: 0, sightX: .5, sightY: .36, slideX: 0, slideY: 0, mark: null,
      wave: 0, sector: document.documentElement.classList.contains('night') ? 2 : 0, queue: [], wait: 2.4,
      reload: 0, power: 0, shake: 0, flash: 0, call: 0,
      foes: [], shots: [], fire: [], bits: [], rings: [], crates: [], marks: [], clouds: [], rocks: []
    };
    for (let i = 0; i < 12; i++) g.clouds.push(cloud(between(8, FAR + 30)));
    for (let i = 0; i < 40; i++) g.rocks.push(rock(i / 40 * (FAR + 40)));
    keys.clear();
    trigger = false;
    aim = null;
    paintSky();
    announce('Get ready', matchMedia('(pointer: coarse)').matches
      ? 'Slide your thumb on the pad to aim. You fire while you touch.'
      : 'Aim with the mouse or arrow keys. Click or hold Space to fire.', 3.2);
    $('.arcade-boss').hidden = true;
    card();
    readout();
  }

  const side = () => Math.random() < .5 ? -1 : 1;
  const cloud = z => ({ x: side() * between(5, 34), y: between(8, 15), z, size: between(6, 13), puffs: Array.from({ length: 5 }, () => [between(-.4, .4), between(-.09, .09), between(.35, .6)]) });
  // Hills either side of the lane you fly down. They are what makes it feel fast.
  const rock = z => {
    const wide = between(3, 7.5);
    return { x: side() * (7 + wide + Math.random() ** 1.6 * 40), z, wide, tall: between(.75, 1.15), kind: Math.floor(Math.random() * HILL.kinds) };
  };

  function resize() {
    // The bar and tabs above the HUD stay put, unless the screen is too short to spare the room.
    root.style.top = (innerHeight < 520 || !from?.isConnected ? 0 : Math.max(0, Math.round(from.getBoundingClientRect().top))) + 'px';
    root.style.zIndex = innerHeight < 520 ? 40 : '';
    const width = canvas.clientWidth || innerWidth;
    const height = canvas.clientHeight || innerHeight;
    const sharp = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / (width * height))) * detail;
    W = canvas.width = Math.round(width * sharp);
    H = canvas.height = Math.round(height * sharp);
    unit = Math.min(W, H) / 900;
    // On a phone held upright, the foot of the screen is for the thumb. The view is composed above
    // it, so the jet and everything coming at it stay clear of the hand.
    const pad = matchMedia('(pointer: coarse)').matches && height > width ? clamp(height * .25, 100, 180) : 0;
    root.style.setProperty('--pad', pad + 'px');
    $('.arcade-pad').hidden = !pad;
    V = H - pad * sharp;
    focal = Math.min(V * .96, W * 1.5);
    ceiling = clamp(58 * sharp / V, .07, .2);
    low = pad ? 1.35 : LOW;                          // and the jet stays above the thumb
    bulk = pad ? 1.35 : 1;                           // bogeys are drawn larger where the view is small
    horizon = V * (pad ? .42 : .33);
    const tilt = Math.atan((V / 2 - horizon) / focal);
    tiltSin = Math.sin(tilt);
    tiltCos = Math.cos(tilt);
    reach = clamp((W / 2 * BACK / focal - .6) / .55, 1.2, 3.2);
    if (g) paintSky();
  }

  // The sky never moves, so it is painted once per sector and size.
  function paintSky() {
    const sector = SECTORS[g.sector];
    if (range?.sector !== sector) range = { sector, hills: paintHills(sector) };
    const small = Math.min(W, H);
    backdrop = document.createElement('canvas');
    backdrop.width = W;
    backdrop.height = H;
    const ink = backdrop.getContext('2d');
    const deep = horizon + 24 * unit;
    const sky = ink.createLinearGradient(0, 0, 0, deep);
    [0, .42, .84, 1].forEach((stop, i) => sky.addColorStop(stop, sector.sky[i]));
    ink.fillStyle = sky;
    ink.fillRect(0, 0, W, deep);
    ink.fillStyle = '#ffffff';
    for (let i = 0; i < sector.stars; i++) {
      ink.globalAlpha = between(.2, 1);
      ink.beginPath();
      ink.arc(Math.random() * W, Math.random() ** 1.2 * horizon, between(.5, 1.7) * Math.max(unit, .6), 0, 7);
      ink.fill();
    }
    ink.globalAlpha = 1;

    // The sun, or the moon, or home.
    const radius = sector.sunSize * small;
    const cx = W * sector.sunAt[0];
    const cy = horizon - sector.sunAt[1] * horizon - (sector.sunAt[1] < .1 ? radius * .35 : 0);
    ink.globalCompositeOperation = 'lighter';
    ink.globalAlpha = g.sector < 2 ? .75 : .4;
    ink.drawImage(light(sector.glow), cx - radius * 6, cy - radius * 6, radius * 12, radius * 12);
    ink.globalAlpha = 1;
    ink.globalCompositeOperation = 'source-over';
    ink.save();
    ink.beginPath();
    ink.arc(cx, cy, radius, 0, 7);
    ink.fillStyle = sector.sun;
    ink.fill();
    ink.clip();
    if (g.sector === 3) {
      ink.fillStyle = '#e9f7ff';
      for (const [x, y, w, h, turn] of [[-.4, -.5, .7, .13, .3], [.3, -.1, .8, .12, .2], [-.3, .35, .8, .14, .35], [.4, .6, .5, .1, .2]]) {
        ink.globalAlpha = .75;
        ink.beginPath();
        ink.ellipse(cx + x * radius, cy + y * radius, w * radius, h * radius, turn, 0, 7);
        ink.fill();
      }
      ink.globalAlpha = 1;
    }
    if (g.sector > 1) {
      const dark = ink.createRadialGradient(cx - radius * .5, cy - radius * .5, radius * .5, cx - radius * .3, cy - radius * .3, radius * 1.5);
      dark.addColorStop(0, 'rgba(2,8,20,0)');
      dark.addColorStop(1, 'rgba(2,8,20,.85)');
      ink.fillStyle = dark;
      ink.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ink.restore();

    // Two low ranges on the horizon, already half lost in the haze.
    for (const [tall, share, step] of [[.034, .3, 3], [.02, .5, 5]]) {
      const outline = noise(step);
      ink.beginPath();
      ink.moveTo(0, deep);
      for (let x = 0; x <= W; x += 2) {
        const a = x / small * step;
        ink.lineTo(x, horizon + 2 - small * tall * (outline(a, step) + .5 * outline(a * .37 + 7, 2) - .25));
      }
      ink.lineTo(W, deep);
      ink.fillStyle = css(mix(sector.haze, sector.rockInk, share));
      ink.fill();
    }

    const floor = ink.createLinearGradient(0, horizon, 0, H);
    const base = rgb(sector.ground);
    [[0, 1], [.05, .72], [.2, .3], [.5, .08], [1, 0]].forEach(([stop, haze]) => floor.addColorStop(stop, css(mix(base, sector.haze, haze))));
    ink.fillStyle = floor;
    ink.fillRect(0, horizon, W, H - horizon);
    // The sun's path across the ground.
    ink.globalCompositeOperation = 'lighter';
    ink.globalAlpha = .28;
    ink.save();
    ink.beginPath();
    ink.rect(0, horizon, W, H - horizon);
    ink.clip();
    ink.drawImage(light(sector.glow), cx - small * .22, horizon - (H - horizon) * .45, small * .44, (H - horizon) * .9);
    ink.restore();
    ink.globalCompositeOperation = 'source-over';
    ink.globalAlpha = 1;

    vignette = pen.createRadialGradient(W / 2, H * .55, Math.min(W, H) * .45, W / 2, H * .55, Math.hypot(W, H) * .6);
    vignette.addColorStop(0, 'rgba(0,8,20,0)');
    vignette.addColorStop(1, 'rgba(0,8,20,.42)');
  }

  function announce(text, more = '', seconds = 2) {
    const line = $('.arcade-call');
    line.textContent = text;
    if (more) line.append(Object.assign(document.createElement('small'), { textContent: more }));
    g.call = seconds;
  }

  const combo = () => Math.min(5, 1 + Math.floor(g.chain / 6));
  let shown = '';
  function readout() {
    const boss = g.foes.find(foe => foe.kind === 'boss');
    const next = [g.score, best, g.shield, combo(), boss?.hp].join();
    if (next === shown) return;
    shown = next;
    $('[data-score]').textContent = g.score.toLocaleString('en-US');
    $('[data-best]').textContent = Math.max(best, g.score).toLocaleString('en-US');
    $('[data-combo]').textContent = 'x' + combo();
    $('.arcade-shield').setAttribute('aria-label', `${g.shield} of ${SHIELD}`);
    root.querySelectorAll('.arcade-shield i').forEach((pip, i) => pip.classList.toggle('gone', i >= g.shield));
    $('.arcade-boss').hidden = !boss;
    if (boss) $('.arcade-boss i').style.width = Math.max(0, boss.hp / boss.full * 100) + '%';
  }

  function card(title, text, go, focus = true) {
    $('.arcade-card').hidden = !title;
    root.classList.toggle('resting', Boolean(title));
    if (!title) return;
    $('.arcade-card h2').textContent = title;
    $('.arcade-card p').textContent = text;
    $('[data-do="go"]').textContent = go;
    if (focus) $('[data-do="go"]').focus();
  }

  // ---- what comes at you ----

  // How a group gets here: a smooth curve from where it appears, bent toward one part of the view, to
  // where it leaves. The middle point is picked on the screen, not in the world, so the bogeys fill
  // the top and middle of the view at every height. `slots` deals the areas out evenly.
  let slots = [];
  function approach(charge = Math.random() < .5) {
    if (!slots.length) slots = [0, 1, 2, 3, 4, 5, 3, 4, 5].sort(() => Math.random() - .5);
    const slot = slots.pop();
    const sx = (slot % 3 + between(.1, .9)) / 3 * .84 + .08;
    const sy = slot < 3 ? between(ceiling + .03, horizon / V - .03) : between(horizon / V + .07, .62);
    const hold = slot < 3 ? 28 : 19;
    const keep = [eyeX, eyeY];
    eyeX = 0; eyeY = 4.3;                            // measured from the camera at rest
    const bend = under(sx * W, sy * V, hold);
    const start = under(between(.02, .98) * W, between(ceiling, horizon / V - .04) * V, FAR);
    [eyeX, eyeY] = keep;
    const out = side();
    return {
      start: { x: start.x, y: Math.max(2, start.y) }, bend: { x: bend.x, y: Math.max(1, bend.y) }, charge, hold,
      // It either comes for the jet, or goes by beside it or overhead.
      end: charge ? { x: between(-reach, reach) * .8, y: between(LOW + .2, HIGH) }
        : Math.random() < .5 ? { x: out * (reach + between(1.5, 5)), y: between(1.5, 6) } : { x: bend.x * .4, y: between(6, 9) }
    };
  }

  // Where a path has got to at a distance: eased in to the bend, then out of it to the end.
  const course = ({ start, bend, end, hold }, z) => {
    const early = z > hold;
    const from = early ? start : bend, to = early ? bend : end;
    const t = clamp(early ? (FAR - z) / (FAR - hold) : (hold - z) / (hold - PLAYER_Z), 0, 1);
    const share = t * t * (3 - 2 * t);
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  };

  // Deals planes and paint so that nothing comes round again until the rest have flown.
  const decks = {};
  const deal = (name, cards) => {
    if (!decks[name]?.length) decks[name] = [...cards].sort(() => Math.random() - .5);
    return decks[name].pop();
  };
  const crew = kind => {
    const plane = deal(kind, CREWS[kind]);
    const [main, trim] = deal(plane, PAINTS[plane]);
    return { plane, paint: { main: rgb(main), trim: rgb(trim) }, lamp: main };
  };

  function nextWave() {
    g.wave++;
    const n = g.wave;
    const pace = Math.max(.8, 2 - n * .1);
    let t = .8;
    for (let i = 0; i < 4 + Math.min(n, 8); i++) {
      const roll = Math.random();
      if (roll < .32) {
        const path = approach(false), look = crew('drone');
        const span = Math.min(2.9, reach);
        for (let k = -2; k <= 2; k++) g.queue.push({ t: t + Math.abs(k) * .14, kind: 'drone', x: k * span, y: -Math.abs(k) * .5, path, look });
      } else if (roll < .74 || n < 2) {
        const look = crew('dart');
        for (let k = 0; k < 3; k++) g.queue.push({ t: t + k * .45, kind: 'dart', x: 0, y: 0, path: approach(), look });
      } else g.queue.push({ t, kind: 'gunship', x: 0, y: 0, path: approach(), look: crew('gunship') });
      t += pace + (roll < .32 ? .5 : 0);
    }
    if (n % 3 === 0) g.queue.push({ t: t + 1.5, kind: 'boss', x: 0, y: 0, path: { start: { x: side() * 20, y: 16 }, bend: { x: 0, y: bulk > 1 ? 4.5 : 7 }, end: { x: 0, y: 4 }, hold: 22 } });
    g.queue.sort((a, b) => a.t - b.t);
    g.clock = 0;
    announce('Wave ' + n, n % 3 === 1 ? SECTORS[g.sector].name : '', 1.8);
    say('call');
  }

  function spawn({ kind, x, y, path, look }) {
    const kit = FOES[kind];
    const boss = kind === 'boss';
    const hp = boss ? kit.hp + (g.wave / 3 - 1) * 12 : kit.hp;
    g.foes.push({ kind, ...kit, w: kit.w * (boss ? 1 : bulk), h: kit.h * (boss ? 1 : bulk), hp, full: hp, path, look, bx: x, by: y, x: x + path.start.x, y: y + path.start.y, z: FAR, stay: kind === 'gunship' ? 4.5 : 0, mx: 0, my: 0, age: Math.random() * 6, hit: 0, roll: 0,
      timer: between(.5, 1.2), speed: boss ? kit.speed : kit.speed + Math.min(g.wave * .5, 7) });
    if (boss) {
      announce('Heavy inbound', 'Take it down to clear the sector.', 2.6);
      say('alarm');
    }
  }

  function shootAt(foe, spread = 0) {
    const run = foe.z - PLAYER_Z;
    if (run < 7) return;
    const seconds = run / (20 + Math.min(g.wave * .6, 8));
    g.fire.push({ x: foe.x, y: foe.y, z: foe.z, vx: (g.x + spread - foe.x) / seconds, vy: (g.y - foe.y) / seconds, vz: -run / seconds });
  }

  const SPARKS = ['#fff3c4', '#ffc93c', '#ff8a2a', '#ff5a3c'];
  function blast(x, y, z, size) {
    const count = Math.min(Math.round(10 + size * 12), 320 - g.bits.length);
    for (let i = 0; i < count; i++) {
      const turn = Math.random() * Math.PI * 2;
      const push = between(.6, 3.6) * (.5 + size);
      const life = between(.3, .95);
      g.bits.push({ x, y, z, vx: Math.cos(turn) * push, vy: Math.sin(turn) * push + .6, vz: between(-5, 5), life, full: life, size: between(.05, .15) * (.7 + size * .5),
        kind: i % 5 === 0 ? 'smoke' : i % 5 === 1 ? 'fire' : 'spark', colour: SPARKS[i % 4] });
    }
    g.rings.push({ x, y, z, size, life: .45, full: .45 });
  }

  function down(foe) {
    g.chain++;
    const points = foe.points * combo();
    g.score += points;
    g.marks.push({ x: foe.x, y: foe.y + .5, z: foe.z, text: '+' + points.toLocaleString('en-US'), life: .9 });
    blast(foe.x, foe.y, foe.z, foe.w);
    say('boom');
    if (foe.kind === 'boss') {
      for (let i = 0; i < 6; i++) blast(foe.x + between(-2.6, 2.6), foe.y + between(-.6, .6), foe.z, 2);
      g.fire = [];
      g.flash = .3;
      g.shake = .7;
      g.sector = (g.sector + 1) % SECTORS.length;
      g.shield = SHIELD;
      paintSky();
      announce('Sector clear', 'Shield restored.', 2.4);
      g.wait = 3;
    } else if (Math.random() < (foe.kind === 'gunship' ? .5 : .06)) {
      g.crates.push({ kind: g.shield < SHIELD && Math.random() < .6 ? 'repair' : 'power', x: foe.x, y: foe.y, z: foe.z,
        toX: clamp(foe.x, -reach * .8, reach * .8), toY: between(1, 2.2) });
    }
  }

  function hurt() {
    if (g.safe > 0) return;
    g.shield--;
    g.safe = 1.5;
    g.chain = 0;
    g.shake = .45;
    g.flash = .12;
    say('hurt');
    blast(g.x, g.y, PLAYER_Z + .4, .4);
    if (g.shield > 0) return;
    g.mode = 'falling';
    g.fall = 1.3;
    say('over');
    blast(g.x, g.y, PLAYER_Z + .2, .9);
  }

  function finish() {
    g.mode = 'over';
    g.ended = performance.now();
    g.held = keys.has('fire');
    const record = g.score > best;
    if (record) { best = g.score; save(); }
    $('.arcade-call').textContent = '';
    g.call = 0;
    card(record ? 'New best score' : 'Shot down',
      `${g.score.toLocaleString('en-US')} points, wave ${g.wave}. Best: ${best.toLocaleString('en-US')}.`, 'Fly again');
  }

  // ---- one step of the world ----

  // Fast things can cross the jet between two frames, so a hit is a crossing, not a position.
  const passes = (was, now, half) => was >= PLAYER_Z - half && now <= PLAYER_Z + half;

  function step(dt) {
    g.time += dt;
    const flying = g.mode === 'fly';
    const travel = 22 * dt;
    g.way += travel;
    for (const timer of ['safe', 'reload', 'power', 'shake', 'flash']) g[timer] = Math.max(0, g[timer] - dt);
    if (g.call > 0 && (g.call -= dt) <= 0) $('.arcade-call').textContent = '';

    if (flying) {
      const across = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      const down = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
      if (across || down) aim = null;
      const ease = 1 - Math.exp(-dt * 11);
      if (aim) {
        const quick = 1 - Math.exp(-dt * (touch ? 11 : 22));       // a thumb shakes more than a mouse
        g.sightX += (aim.x - g.sightX) * quick;
        g.sightY += (aim.y - g.sightY) * quick;
        g.slideX = g.slideY = 0;
      } else {
        g.slideX += (across * .85 - g.slideX) * ease;
        g.slideY += (down * .75 - g.slideY) * ease;
        g.sightX += g.slideX * dt;
        g.sightY += g.slideY * dt;
      }
      g.sightX = clamp(g.sightX, SIGHT.left, SIGHT.right);
      g.sightY = clamp(g.sightY, ceiling, SIGHT.foot);

      // The jet follows the sight, but stays low in the view so it is never in front of the target.
      const wantX = clamp(((g.sightX - .5) * 2.3 * reach - g.x) * 7, -10, 10);
      const wantY = clamp((low + (SIGHT.foot - g.sightY) / (SIGHT.foot - ceiling) * (HIGH - low) - g.y) * 7, -8, 8);
      g.vx += (wantX - g.vx) * ease;
      g.vy += (wantY - g.vy) * ease;
      g.x = clamp(g.x + g.vx * dt, -reach, reach);
      g.y = clamp(g.y + g.vy * dt, low, HIGH);
      g.bank += (clamp(g.vx / 5.5, -1, 1) - g.bank) * ease * .8;

      // Shots go where the sight points. One close to a bogey locks on and leads it.
      lookFrom();
      const sx = g.sightX * W, sy = g.sightY * V;
      g.mark = null;
      let nearest = 1;
      for (const foe of g.foes) {
        if (foe.z < 6 || foe.z > 54) continue;
        const spot = at(foe.x, foe.y, foe.z);
        const off = Math.hypot(spot.x - sx, spot.y - sy) / (foe.w * spot.size * .5 + 46 * unit);
        if (off < nearest) { nearest = off; g.mark = foe; }
      }
      if ((trigger || keys.has('fire')) && !g.reload) {
        g.reload = g.power ? .1 : .13;
        const target = g.mark ?? { ...under(sx, sy, 45), z: 45, mx: 0, my: 0, close: 0 };
        for (const offset of g.power ? [-.55, 0, .55] : [0]) {
          const flight = (target.z - PLAYER_Z - .8) / (SHOT + (target.close ?? 0));
          g.shots.push({ x: g.x + offset, y: g.y, z: PLAYER_Z + .8, vx: (target.x - g.x - offset) / flight + target.mx, vy: (target.y - g.y) / flight + target.my });
        }
        say('shoot');
      }
    } else if (g.mode === 'falling') {
      g.y = Math.max(.2, g.y - dt * 1.6);
      g.bank += dt * 3;
      if (Math.random() < .5) blast(g.x + between(-.2, .2), g.y, PLAYER_Z, .05);
      if ((g.fall -= dt) <= 0) { blast(g.x, g.y, PLAYER_Z, 1.2); say('boom'); finish(); }
    }

    if (flying) {
      if (g.wait > 0) { if ((g.wait -= dt) <= 0) nextWave(); }
      else {
        g.clock += dt;
        while (g.queue.length && g.queue[0].t <= g.clock) spawn(g.queue.shift());
        if (!g.queue.length && !g.foes.length) g.wait = 1.4;
      }
    }

    for (const foe of g.foes) {
      foe.age += dt;
      foe.hit = Math.max(0, foe.hit - dt);
      const boss = foe.kind === 'boss';
      const was = foe.z;
      const wasX = foe.x, wasY = foe.y;
      // The bomber holds off ahead of you. A gunship holds for a few seconds first, then comes on.
      const holding = boss ? foe.z <= 22 : foe.stay > 0 && foe.z <= foe.path.hold;
      if (holding) foe.stay -= dt;
      else foe.z -= foe.speed * dt * (boss ? clamp((foe.z - 14) / 20, .3, 1) : 1 + clamp((foe.z - 36) / 30, 0, 1) * 1.1);   // quick in from the horizon
      foe.drift = clamp((foe.drift ?? 0) + (holding ? dt : -dt) * .8, 0, 1);
      if (foe.path.charge && foe.kind === 'dart' && foe.z > 16) {
        foe.bx += clamp(g.x - foe.path.end.x - foe.bx, -1, 1) * dt * 1.2;
        foe.by += clamp(g.y - foe.path.end.y - foe.by, -1, 1) * dt;
      }
      const line = course(foe.path, foe.z);
      // Weaving is wider further off, and widest of all while one is holding its ground.
      const swing = foe.sway * (.4 + clamp(foe.z / 40, 0, 1) * .8);
      const roam = foe.drift * (boss ? 1 : .8);
      foe.x = line.x + foe.bx + Math.sin(foe.age * (boss ? .7 : 1.7)) * swing + Math.sin(foe.age * .9) * roam * reach * (boss ? .9 : 1.6);
      foe.y = Math.max(.6, line.y + foe.by + Math.sin(foe.age * 2.1) * swing * .5 + Math.sin(foe.age * 1.23 + 1) * roam * 2.2);
      const settle = Math.min(1, dt * 8);
      foe.mx += ((foe.x - wasX) / dt - foe.mx) * settle;
      foe.my += ((foe.y - wasY) / dt - foe.my) * settle;
      foe.close = (was - foe.z) / dt;
      foe.roll += (clamp(-foe.mx / 14, -1, 1) - foe.roll) * settle * .7;
      if (FOES[foe.kind].reload && flying && foe.z < 48 && (foe.timer -= dt) <= 0) {
        foe.timer = FOES[foe.kind].reload;
        for (const spread of boss ? [-1.5, 0, 1.5] : [0]) shootAt(foe, spread);
      }
      if (flying && passes(was, foe.z, .6) && Math.abs(foe.x - g.x) < foe.w / 2 + .15 && Math.abs(foe.y - g.y) < foe.h / 2 + .15) {
        foe.hp = 0;
        blast(foe.x, foe.y, foe.z, foe.w * .7);
        hurt();
      }
    }

    for (const shot of g.shots) {
      const was = shot.z;
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.z += SHOT * dt;
      for (const foe of g.foes) {
        if (foe.hp <= 0 || foe.z < was - 1.2 || foe.z > shot.z + .6) continue;
        if (Math.abs(foe.x - shot.x) > foe.w / 2 + .2 || Math.abs(foe.y - shot.y) > foe.h / 2 + .3) continue;
        shot.z = FAR + 1;
        foe.hit = .07;
        if (--foe.hp <= 0) down(foe);
        else {
          g.bits.push({ x: shot.x, y: shot.y, z: foe.z - .5, vx: 0, vy: 0, vz: 0, life: .1, full: .1, size: .3, kind: 'fire', colour: SPARKS[0] });
          say('tick');
        }
        break;
      }
    }

    for (const ball of g.fire) {
      const was = ball.z;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.z += ball.vz * dt;
      if (flying && passes(was, ball.z, .3) && Math.abs(ball.x - g.x) < .45 && Math.abs(ball.y - g.y) < .32) { ball.z = -9; hurt(); }
    }

    for (const crate of g.crates) {
      const was = crate.z;
      // It drops into the lane you can reach, wherever it was shot loose.
      const share = Math.min(1, 17 * dt / Math.max(.1, crate.z - PLAYER_Z - 6));
      if (crate.z > PLAYER_Z + 6) { crate.x += (crate.toX - crate.x) * share; crate.y += (crate.toY - crate.y) * share; }
      crate.z -= 17 * dt;
      if (flying && passes(was, crate.z, .5) && Math.abs(crate.x - g.x) < 1.1 && Math.abs(crate.y - g.y) < 1.3) {
        crate.z = -9;
        g.score += 250;
        if (crate.kind === 'repair') { g.shield = Math.min(SHIELD, g.shield + 1); announce('Shield +1', '', 1); }
        else { g.power = 9; announce('Triple guns', '', 1); }
        say('pick');
      }
    }

    for (const bit of g.bits) {
      const drag = 1 - dt * 1.8;
      bit.vx *= drag; bit.vy = bit.vy * drag - (bit.kind === 'spark' ? 2.4 * dt : 0); bit.vz *= drag;
      bit.x += bit.vx * dt; bit.y += bit.vy * dt; bit.z += bit.vz * dt - (bit.kind === 'smoke' ? travel * .5 : 0); bit.life -= dt;
    }
    for (const ring of g.rings) ring.life -= dt;
    for (const mark of g.marks) { mark.y += dt * 1.4; mark.life -= dt; }
    g.clouds.forEach((puff, i) => { puff.z -= travel * .8; if (puff.z < 3) g.clouds[i] = cloud(FAR + 30); });
    g.rocks.forEach((hill, i) => { hill.z -= travel; if (hill.z < -3) g.rocks[i] = rock(hill.z + FAR + 43); });
    g.foes = g.foes.filter(foe => foe.hp > 0 && foe.z > -2);
    g.shots = g.shots.filter(shot => shot.z < FAR);
    g.fire = g.fire.filter(ball => ball.z > -2);
    g.crates = g.crates.filter(crate => crate.z > -2);
    g.bits = g.bits.filter(bit => bit.life > 0);
    g.rings = g.rings.filter(ring => ring.life > 0);
    g.marks = g.marks.filter(mark => mark.life > 0);
    readout();
  }

  // ---- drawing ----

  let sector, sunlight;
  const fog = depth => clamp((depth - 24) / 85, 0, 1) ** 1.25;

  // Turn a model, light each face, and paint it back to front. `paint` recolours it.
  // The planes come ready drawn from the hangar, or as plain faces where the browser has no WebGL.
  const planes = hangar();
  let smooth = false;
  const plane = item => {
    if (smooth) { if (item.tile) pen.drawImage(planes.sheet, ...item.tile); }
    else solid(facesOf(item.name), item.x, item.y, item.z, item.scale, { ...item, paint: coatOf(item.name, item.paint) });
  };
  // Each points along its own path, so you can read where it is going.
  const pose = foe => {
    const boss = foe.kind === 'boss';
    const yaw = -Math.atan2(foe.mx, foe.speed);
    return { name: foe.look?.plane ?? 'boss', paint: foe.look?.paint, x: foe.x, y: foe.y, z: foe.z, scale: foe.w, haze: fog(foe.z), flash: foe.hit > 0,
      roll: foe.roll * (boss ? .5 : .9), pitch: -Math.atan2(foe.my, foe.speed), yaw: boss ? yaw * .4 : yaw };
  };
  const poseJet = () => ({ name: 'jet', x: g.x, y: g.y, z: PLAYER_Z, scale: 1.3, haze: 0, flash: false,      // turned to fly away from you
    roll: -g.bank * .85, pitch: -climb(), yaw: Math.PI + g.bank * .1 + (g.sightX - .5) * .35 });
  const climb = () => clamp(g.vy / 16 + (.45 - g.sightY) * .75, -.3, .5);      // nose up toward a high target

  function solid(model, x, y, z, scale, { roll = 0, pitch = 0, yaw = 0, flash = false, paint = PAINT } = {}) {
    const [sr, cr, sp, cp, sy, cy] = [Math.sin(roll), Math.cos(roll), Math.sin(pitch), Math.cos(pitch), Math.sin(yaw), Math.cos(yaw)];
    const haze = fog(z);
    const base = paint.main ? .78 : .5;                             // planes keep their colour with the sun behind them
    const drawn = [];
    for (const face of model) {
      let far = 0;
      let hidden = false;
      const world = face.points.map(([a, b, c]) => {
        const x1 = a * cr + b * sr, y1 = b * cr - a * sr;              // roll: right wing down in a right turn
        const y2 = y1 * cp + c * sp, z2 = c * cp - y1 * sp;           // pitch: nose up
        return [x + (x1 * cy + z2 * sy) * scale, y + y2 * scale, z + (z2 * cy - x1 * sy) * scale];
      });
      const spots = world.map(point => { const spot = at(...point); far += spot.depth; hidden ||= spot.depth < .4; return spot; });
      if (hidden) continue;
      let colour = paint[face.colour] ?? PAINT[face.colour];
      if (face.colour !== face.colour.toUpperCase()) {
        const [p, q, r] = world;
        const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        let normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const long = Math.hypot(...normal) || 1;
        // Faces have no inside, so light whichever side is turned to the camera.
        const facing = normal[0] * (eyeX - p[0]) + normal[1] * (eyeY - p[1]) + normal[2] * (PLAYER_Z - BACK - p[2]) < 0 ? -1 : 1;
        normal = normal.map(value => value / long * facing);
        const lit = Math.max(0, normal[0] * sunlight[0] + normal[1] * sunlight[1] + normal[2] * sunlight[2]);
        colour = mix(colour.map(value => value * (base + lit * .7)), [255, 255, 255], lit ** 8 * .35);
        colour = mix(colour, sector.haze, haze);
      }
      if (flash) colour = mix(colour, [255, 255, 255], .55);
      drawn.push([far / spots.length - face.lift * scale, spots, css(colour)]);
    }
    drawn.sort((a, b) => b[0] - a[0]);
    pen.lineJoin = 'round';
    pen.lineWidth = Math.max(.6, unit * .8);
    for (const [, spots, colour] of drawn) {
      pen.beginPath();
      spots.forEach((spot, i) => i ? pen.lineTo(spot.x, spot.y) : pen.moveTo(spot.x, spot.y));
      pen.closePath();
      pen.fillStyle = pen.strokeStyle = colour;
      pen.fill();
      pen.stroke();                    // closes the hairline seams between faces
    }
  }

  function glow(hex, x, y, radius, alpha = 1) {
    if (radius < .5) return;
    pen.globalCompositeOperation = 'lighter';
    pen.globalAlpha = clamp(alpha, 0, 1);
    pen.drawImage(light(hex), x - radius, y - radius, radius * 2, radius * 2);
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = 'source-over';
  }

  function shadow(x, z, width, alpha) {
    const spot = at(x, 0, z);
    if (spot.depth < .5) return;
    pen.fillStyle = `rgba(0,10,24,${alpha})`;
    pen.beginPath();
    pen.ellipse(spot.x, spot.y, width * spot.size / 2, width * spot.size * .13, 0, 0, 7);
    pen.fill();
  }

  // A streak of light between two points in the world.
  function beam(from, to, wide, hex, core, strength = 1) {
    const a = at(...from), b = at(...to);
    if (a.depth < .5 || b.depth < .5) return;
    pen.globalCompositeOperation = 'lighter';
    pen.lineCap = 'round';
    for (const [colour, share, alpha] of [[hex, 3.4, .18], [hex, 1.6, .6], [core, .7, 1]]) {
      pen.strokeStyle = colour;
      pen.globalAlpha = alpha * strength;
      pen.lineWidth = Math.max(.8, wide * share * (a.size + b.size) / 2);
      pen.beginPath();
      pen.moveTo(a.x, a.y);
      pen.lineTo(b.x, b.y);
      pen.stroke();
    }
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = 'source-over';
  }

  function ground() {
    // Lines across, rushing at you, and lines along, running to the horizon.
    const gap = 6;
    for (let z = Math.ceil(g.way / gap) * gap - g.way + FAR + 30; z > -3; z -= gap) {
      const spot = at(0, 0, z);
      if (spot.y > H + 4) break;
      pen.strokeStyle = css(sector.lineInk, .34 * (1 - fog(spot.depth)) ** 2);
      pen.lineWidth = Math.max(.5, .025 * spot.size);
      pen.beginPath();
      pen.moveTo(0, spot.y);
      pen.lineTo(W, spot.y);
      pen.stroke();
    }
    const near = at(0, 0, -1), far = at(0, 0, FAR + 30);
    const fade = pen.createLinearGradient(0, far.y, 0, H);
    fade.addColorStop(0, css(sector.lineInk, 0));
    fade.addColorStop(.25, css(sector.lineInk, .14));
    fade.addColorStop(1, css(sector.lineInk, .34));
    pen.strokeStyle = fade;
    pen.lineWidth = Math.max(.7, 1.3 * unit);
    pen.beginPath();
    for (let lane = -20; lane <= 20; lane++) {
      const x = lane * 3 + 1.5;
      pen.moveTo(W / 2 + (x - eyeX) * far.size, far.y);
      pen.lineTo(W / 2 + (x - eyeX) * near.size, near.y);
    }
    pen.stroke();
    // Beacons down each side of the lane.
    for (let z = Math.ceil(g.way / 9) * 9 - g.way + 81; z > -2; z -= 9) {
      for (const x of [-5.6, 5.6]) {
        const spot = at(x, .1, z);
        if (spot.depth > .8) glow(sector.line, spot.x, spot.y, spot.size * .42, .9 * (1 - fog(spot.depth)));
      }
    }
  }

  function hill({ x, z, wide, tall, kind }) {
    const foot = at(x, 0, z);
    if (foot.depth < 2) return;
    const width = wide * 2 * foot.size;
    const height = width * HILL.high / HILL.wide * tall;
    if (foot.x + width / 2 < 0 || foot.x - width / 2 > W) return;
    const seen = clamp((FAR + 38 - z) / 16, 0, 1) * clamp((foot.depth - 2) / 5, 0, 1);
    const [lit, hazy] = range.hills[kind];
    const haze = fog(foot.depth) * .9;
    pen.globalAlpha = seen;
    pen.drawImage(lit, foot.x - width / 2, foot.y - height * .92, width, height);
    pen.globalAlpha = seen * haze;
    pen.drawImage(hazy, foot.x - width / 2, foot.y - height * .92, width, height);
    pen.globalAlpha = 1;
  }

  function jet(item) {
    if (g.mode === 'over') return;
    const pitch = climb();
    const roll = g.bank * .85;
    const blink = g.safe && g.mode === 'fly';
    pen.globalAlpha = blink ? .55 + Math.sin(g.time * 22) * .35 : 1;
    plane(item);
    pen.globalAlpha = 1;
    const flicker = .85 + Math.sin(g.time * 70) * .15;
    for (const engine of [-.1, .1]) {
      const back = [g.x + engine * Math.cos(roll) - g.bank * .1, g.y - engine * Math.sin(roll) + .02 - pitch * .5, PLAYER_Z - .7];
      const spot = at(...back);
      beam(back, [back[0] - g.vx * .02, back[1] - g.vy * .02, back[2] - .75 * flicker], .045, '#ff8a2a', '#fff6d0');
      glow('#ffa040', spot.x, spot.y, spot.size * .26 * flicker, .8);
    }
    if (g.power) { const spot = at(g.x, g.y, PLAYER_Z); glow('#5fdcff', spot.x, spot.y, spot.size * 1.1, .22 + Math.sin(g.time * 9) * .08); }
    if (Math.abs(g.bank) > .35) for (const tip of [-.62, .62]) {     // vapour off the wingtips in a hard turn
      const start = [g.x + tip * Math.cos(roll), g.y - tip * Math.sin(roll), PLAYER_Z - .3];
      beam(start, [start[0] - g.vx * .06, start[1], start[2] - 1.3], .006, '#ffffff', '#ffffff', (Math.abs(g.bank) - .35) * .45);
    }
  }

  const DRAW = {
    foe(foe, item) {
      const boss = foe.kind === 'boss';
      plane(item);
      const spot = at(foe.x, foe.y, foe.z);
      if (spot.depth < .6) return;
      const lamp = foe.look?.lamp ?? '#ff4a3d';
      glow(lamp, spot.x, spot.y, Math.max(foe.w * spot.size * .75, 14 * unit), boss ? .4 : .1 + clamp((foe.z - 30) / 40, 0, 1) * .3);
      // A trail back along its path, so the eye catches it while it is still far off.
      if (foe.z > 26 && !foe.drift) {
        const now = course(foe.path, foe.z), then = course(foe.path, foe.z + 7);
        beam([foe.x, foe.y, foe.z], [foe.x + then.x - now.x, foe.y + then.y - now.y, foe.z + 7], .045, lamp, '#ffffff', Math.min(.6, (foe.z - 26) / 20));
      }
      for (const [across, up, along, radius] of propsOf(item.name)) {
        const { roll, pitch, yaw } = item;
        const x = across * Math.cos(roll) + up * Math.sin(roll), y = up * Math.cos(roll) - across * Math.sin(roll);
        const hub = at(foe.x + (x * Math.cos(yaw) + along * Math.sin(yaw)) * foe.w, foe.y + (y + along * Math.sin(pitch)) * foe.w, foe.z + (along * Math.cos(yaw) - x * Math.sin(yaw)) * foe.w);
        const size = radius * foe.w * hub.size;
        // Three blades, each smeared round behind itself, and the shimmer of the whole disc.
        pen.fillStyle = 'rgba(235,244,255,.13)';
        pen.beginPath();
        pen.ellipse(hub.x, hub.y, size * Math.max(.3, Math.cos(yaw)), size, 0, 0, 7);
        pen.fill();
        for (let blade = 0; blade < 3; blade++) for (const [smear, dark] of [[.75, .13], [.42, .2], [.16, .42]]) {
          const turn = foe.age * 23 + blade * 2.094;
          pen.fillStyle = `rgba(32,30,34,${dark})`;
          pen.beginPath();
          pen.moveTo(hub.x, hub.y);
          pen.ellipse(hub.x, hub.y, size * Math.max(.3, Math.cos(yaw)), size, 0, turn - smear, turn);
          pen.fill();
        }
      }
    },
    shot(shot) { beam([shot.x - .13, shot.y, shot.z], [shot.x - .13, shot.y, shot.z + 2.2], .03, '#35ffb0', '#f0fff8'); beam([shot.x + .13, shot.y, shot.z], [shot.x + .13, shot.y, shot.z + 2.2], .03, '#35ffb0', '#f0fff8'); },
    ball(ball) {
      const spot = at(ball.x, ball.y, ball.z);
      if (spot.depth < .6) return;
      const beat = 1 + Math.sin(g.time * 30) * .12;
      glow('#ff3b30', spot.x, spot.y, Math.max(spot.size * .62 * beat, 8 * unit), 1);
      pen.fillStyle = '#fff1d6';
      pen.beginPath();
      pen.arc(spot.x, spot.y, Math.max(spot.size * .13, 2.2 * unit), 0, 7);
      pen.fill();
    },
    crate(crate) {
      const hex = crate.kind === 'repair' ? '#35e08a' : '#3aa8ff';
      const y = crate.y + Math.sin(g.time * 4) * .1;
      const spot = at(crate.x, y, crate.z);
      if (spot.depth < 1) return;
      glow(hex, spot.x, spot.y, spot.size * 1.1, .7);
      solid(CRATE, crate.x, y, crate.z, .62, { yaw: g.time * 1.6, pitch: .25, paint: { white: rgb(hex) } });
      // Its sign floats above it, upright, so it can be read while the crate turns.
      const s = Math.max(spot.size * .2, 5 * unit);
      const top = spot.y - spot.size * .75;
      pen.strokeStyle = '#ffffff';
      pen.lineWidth = s * .42;
      pen.lineCap = 'round';
      pen.beginPath();
      if (crate.kind === 'repair') { pen.moveTo(spot.x - s, top); pen.lineTo(spot.x + s, top); pen.moveTo(spot.x, top - s); pen.lineTo(spot.x, top + s); }
      else for (const drop of [-.6, .3]) { pen.moveTo(spot.x - s, top + s * (drop + .7)); pen.lineTo(spot.x, top + s * drop); pen.lineTo(spot.x + s, top + s * (drop + .7)); }
      pen.stroke();
    },
    bit(bit) {
      const spot = at(bit.x, bit.y, bit.z);
      if (spot.depth < 1) return;
      const left = bit.life / bit.full;
      if (bit.kind === 'smoke') {
        pen.globalAlpha = left * .3;
        const radius = spot.size * bit.size * (6 - left * 3);
        pen.drawImage(light('#26303c'), spot.x - radius, spot.y - radius, radius * 2, radius * 2);
        pen.globalAlpha = 1;
      } else if (bit.kind === 'fire') glow(bit.colour, spot.x, spot.y, spot.size * bit.size * (5 + (1 - left) * 4), left);
      else {
        beam([bit.x, bit.y, bit.z], [bit.x - bit.vx * .07, bit.y - bit.vy * .07, bit.z], bit.size * .35, bit.colour, '#fff8e0', Math.min(1, left * 1.6));
      }
    },
    ring(ring) {
      const spot = at(ring.x, ring.y, ring.z);
      if (spot.depth < 1) return;
      const age = 1 - ring.life / ring.full;
      glow('#ffd9a0', spot.x, spot.y, spot.size * (.7 + ring.size) * (1 + age), (1 - age) ** 2);
      pen.globalCompositeOperation = 'lighter';
      pen.strokeStyle = `rgba(255,214,150,${(1 - age) * .7})`;
      pen.lineWidth = Math.max(.7, spot.size * .09 * (1 - age));
      pen.beginPath();
      pen.arc(spot.x, spot.y, spot.size * (.3 + ring.size * 1.1) * Math.sqrt(age), 0, 7);
      pen.stroke();
      pen.globalCompositeOperation = 'source-over';
    },
    jet, hill
  };

  function draw() {
    sector = SECTORS[g.sector];
    const long = Math.hypot(...sector.light);
    sunlight = sector.light.map(value => value / long);
    lookFrom();
    const calm = still();
    const jolt = g.shake && !calm ? g.shake * 26 * unit : 0;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.drawImage(backdrop, 0, 0);
    pen.setTransform(1, 0, 0, 1, between(-jolt, jolt), between(-jolt, jolt));
    ground();

    for (const puff of sector.clouds ? [...g.clouds].sort((a, b) => b.z - a.z) : []) {
      const spot = at(puff.x, puff.y, puff.z);
      const near = clamp((puff.z - 3) / 14, 0, 1) * clamp((FAR + 30 - puff.z) / 25, 0, 1);
      pen.globalAlpha = sector.clouds * near * .6;
      for (const [dx, dy, share] of puff.puffs) {
        const r = puff.size * share * spot.size;
        pen.drawImage(light(sector.cloud), spot.x + dx * puff.size * spot.size - r, spot.y + dy * puff.size * spot.size - r * .42, r * 2, r * .84);
      }
      pen.globalAlpha = 1;
    }

    // Shadows lie on the ground, under everything. They also show how high each thing is.
    for (const foe of g.foes) shadow(foe.x, foe.z, foe.w, .34 * (1 - fog(foe.z)) / (1 + foe.y * .15));
    for (const crate of g.crates) shadow(crate.x, crate.z, .7, .3);
    if (g.mode !== 'over') shadow(g.x, PLAYER_Z, 1.1, .4);

    // Everything standing or flying, far to near, with the jet in its place among it.
    const things = [['jet', PLAYER_Z, poseJet()]];
    const poses = new Map(g.foes.map(foe => [foe, pose(foe)]));
    const [zenith, , , horizonInk] = sector.sky;
    smooth = planes?.paint([things[0][2], ...poses.values()], { eye: [eyeX, eyeY, PLAYER_Z - BACK], tilt: [tiltSin, tiltCos], focal, middle: [W / 2, V / 2], wide: W, high: H,
      sun: sunlight, sky: rgb(zenith), edge: rgb(horizonInk), ground: rgb(sector.ground) }) ?? false;
    for (const [kind, list] of [['hill', g.rocks], ['foe', g.foes], ['shot', g.shots], ['ball', g.fire], ['crate', g.crates], ['bit', g.bits], ['ring', g.rings]]) {
      for (const thing of list) things.push([kind, thing.z, thing]);
    }
    things.sort((a, b) => b[1] - a[1]).forEach(([kind, , thing]) => DRAW[kind](thing, poses.get(thing)));

    // The sight: a ring where the shots will go, with a lighter one on the way to it from the jet.
    if (g.mode === 'fly') {
      const locked = g.mark && at(g.mark.x, g.mark.y, g.mark.z);
      const x = g.sightX * W, y = g.sightY * V;
      const from = at(g.x, g.y, PLAYER_Z);
      pen.lineCap = 'round';
      const ring = (cx, cy, radius, colour, width) => {
        pen.strokeStyle = colour;
        pen.lineWidth = Math.max(1, width * unit);
        for (let i = 0; i < 4; i++) {
          pen.beginPath();
          pen.arc(cx, cy, radius, i * Math.PI / 2 + .3, (i + 1) * Math.PI / 2 - .3);
          pen.stroke();
        }
      };
      ring(from.x + (x - from.x) * .55, from.y + (y - from.y) * .55, 13 * unit, 'rgba(160,255,214,.5)', 2);
      ring(x, y, 30 * unit, locked ? '#ffd35c' : 'rgba(170,255,220,.95)', 3);
      pen.fillStyle = locked ? '#ffd35c' : '#eafff5';
      pen.beginPath();
      pen.arc(x, y, 3 * unit, 0, 7);
      pen.fill();
      if (locked) {                       // corners close on the bogey it has locked
        const r = Math.max(g.mark.w * locked.size * .62, 16 * unit);
        pen.strokeStyle = '#ff6a4a';
        pen.lineWidth = Math.max(1, 2.4 * unit);
        pen.beginPath();
        for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          pen.moveTo(locked.x + dx * r, locked.y + dy * r * .45);
          pen.lineTo(locked.x + dx * r, locked.y + dy * r * .8);
          pen.lineTo(locked.x + dx * r * .6, locked.y + dy * r * .8);
        }
        pen.stroke();
      }
    }

    pen.textAlign = 'center';
    for (const mark of g.marks) {
      const spot = at(mark.x, mark.y, mark.z);
      pen.globalAlpha = Math.min(1, mark.life * 2.5);
      pen.font = `800 ${Math.round(clamp(spot.size * .55, 17 * unit, 34 * unit))}px system-ui, sans-serif`;
      pen.lineWidth = 4 * unit;
      pen.strokeStyle = 'rgba(0,14,30,.55)';
      pen.strokeText(mark.text, spot.x, spot.y);
      pen.fillStyle = '#fff1b8';
      pen.fillText(mark.text, spot.x, spot.y);
      pen.globalAlpha = 1;
    }

    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.fillStyle = vignette;
    pen.fillRect(0, 0, W, H);
    if (g.flash && !calm) { pen.fillStyle = `rgba(255,255,255,${Math.min(.4, g.flash * 2)})`; pen.fillRect(0, 0, W, H); }
  }

  // ---- lamps from the real Cockpit ----

  let watch = 0;
  let quiet = 0;
  let known = null;             // everything the lamps have counted so far, by lamp and id

  function setLamps(lamps) {
    if (!lamps) return;
    const sill = $('.arcade-sill');
    const fresh = [];
    for (const { key, label, short, alarm, href, items } of lamps) {
      let lamp = sill.querySelector(`[data-key="${key}"]`);
      if (!lamp) {
        lamp = Object.assign(document.createElement('a'), { className: 'arcade-lamp', href });
        lamp.dataset.key = key;
        lamp.innerHTML = '<span class="long"></span><span class="short"></span><b></b>';
        lamp.querySelector('.long').textContent = label;
        lamp.querySelector('.short').textContent = short;
        sill.append(lamp);
      }
      lamp.querySelector('b').textContent = items.length;
      lamp.classList.toggle('on', items.length > 0);
      const arrived = known ? items.filter(item => !known.has(key + item.id)) : [];
      if (arrived.length) fresh.push({ lamp, text: `${alarm}: ${arrived.map(item => item.text).join(', ')}` });
    }
    known = new Set([...(known ?? []), ...lamps.flatMap(({ key, items }) => items.map(item => key + item.id))]);
    if (!fresh.length) return;
    // The most pressing lamp is last, and one line is enough: an AOG request is also a new request.
    $('.arcade-news').textContent = fresh.at(-1).text;
    for (const { lamp } of fresh) lamp.classList.add('alarm');
    say('alert');
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      $('.arcade-news').textContent = '';
      sill.querySelectorAll('.alarm').forEach(lamp => lamp.classList.remove('alarm'));
    }, 7000);
  }

  // ---- hands on ----

  const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'fire' };

  function pause(on = g.mode === 'fly', focus = true) {
    if (on && g.mode === 'fly') {
      g.mode = 'paused';
      keys.clear();
      trigger = false;
      touch = null;
      thumb();
      card('Paused', 'Your flight is holding.', 'Keep flying', focus);
    } else if (!on && g.mode === 'paused') {
      g.mode = 'fly';
      card();
      canvas.focus();
    }
  }

  const soundLabel = () => {
    const button = $('[data-do="sound"]');
    button.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 7h4l5-4v14l-5-4H2z"/><path class="line" d="${muted ? 'M13.5 7.5l5 5m0-5l-5 5' : 'M13.5 7a4 4 0 0 1 0 6M15.5 4.5a7.5 7.5 0 0 1 0 11'}"/></svg>`;
    button.setAttribute('aria-label', 'Sound');
    button.title = muted ? 'Turn sound on (M)' : 'Turn sound off (M)';
    button.setAttribute('aria-pressed', String(!muted));
  };
  const actions = {
    sound() { muted = !muted; sound.start(); soundLabel(); save(); },
    pause() { pause(g.mode === 'fly'); },
    leave() { close(); },
    go() {
      if (g.mode === 'over' && performance.now() - g.ended < 600) return;      // still hammering the trigger
      if (g.mode === 'paused') pause(false); else { reset(); canvas.focus(); }
    }
  };

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-do]');
    if (!button) return;
    actions[button.dataset.do]();
    // Give the keyboard back to the jet, so Space fires instead of pressing the button again.
    if (g.mode === 'fly' && open) canvas.focus();
  });
  root.addEventListener('keydown', event => {
    event.stopPropagation();
    // Space held down as the flight ended must not press "Fly again" when it comes up.
    if (event.code === 'Space' && event.repeat && event.target.closest('button')) return event.preventDefault();
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') { event.preventDefault(); return close(); }
    if (event.code === 'KeyP' && !event.repeat) return actions.pause();
    if (event.code === 'KeyM' && !event.repeat) return actions.sound();
    if (!KEYS[event.code] || g.mode !== 'fly' || event.target.closest('button, a')) return;
    event.preventDefault();
    sound.start();
    keys.add(KEYS[event.code]);
  });
  root.addEventListener('keyup', event => {
    event.stopPropagation();
    keys.delete(KEYS[event.code]);
    if (event.code === 'Space' && g.held) { g.held = false; event.preventDefault(); }
  });
  // The bar and tabs are still there to be used. Reaching for one pauses the flight.
  root.addEventListener('focusout', event => { if (event.relatedTarget && !root.contains(event.relatedTarget)) pause(true, false); });
  const outside = event => { if (event.key === 'Escape' && !root.contains(event.target)) close(); };
  document.addEventListener('keydown', outside);

  // The mouse is the sight. A finger would cover it, so a finger slides it from the pad instead, and
  // the sight goes about as far as the thumb does.
  const spot = event => {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) * W / box.width, (event.clientY - box.top) * H / box.height];
  };
  const thumb = event => {
    const box = $('.arcade-pad').getBoundingClientRect();
    const dot = $('.arcade-pad i');
    dot.style.transform = event ? `translate(${clamp(event.clientX - box.left, 0, box.width) - box.width / 2}px, ${clamp(event.clientY - box.top, 0, box.height) - box.height / 2}px)` : '';
    $('.arcade-pad').classList.toggle('held', Boolean(event));
  };
  const point = event => {
    const [x, y] = spot(event);
    const within = (ax, ay) => ({ x: clamp(ax, SIGHT.left, SIGHT.right), y: clamp(ay, ceiling, SIGHT.foot) });
    if (event.pointerType === 'mouse') aim = within(x / W, y / V);
    else if (touch?.id === event.pointerId) {
      // A slow slide moves the sight finely; a quick one carries it further.
      const dx = x - touch.px, dy = y - touch.py;
      const pace = Math.hypot(dx, dy) * canvas.clientWidth / W / Math.max(8, event.timeStamp - touch.when);
      touch.pace += (pace - touch.pace) * .35;
      const reachOut = .8 + .5 * clamp((touch.pace - .1) / .6, 0, 1);
      aim = within(touch.x + dx / W * reachOut, touch.y + dy / V * reachOut * 1.6);
      // At the edge of the view the slide restarts from there, so turning back answers at once.
      Object.assign(touch, { x: aim.x, y: aim.y, px: x, py: y, when: event.timeStamp });
      thumb(event);
    }
  };
  canvas.tabIndex = -1;
  canvas.style.outline = 'none';
  canvas.addEventListener('pointerdown', event => {
    if (g.mode !== 'fly' || event.button) return;
    event.preventDefault();
    sound.start();
    canvas.focus();
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType !== 'mouse') {
      if (touch) return;
      const [px, py] = spot(event);
      touch = { id: event.pointerId, x: g.sightX, y: g.sightY, px, py, when: event.timeStamp, pace: 0 };
      thumb(event);
    }
    trigger = true;
    point(event);
  });
  canvas.addEventListener('pointermove', event => { if (g.mode === 'fly') point(event); });
  for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, event => {
    if (touch && touch.id !== event.pointerId) return;
    touch = null;
    trigger = false;
    thumb();
  });
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  const away = () => { if (document.hidden || !document.hasFocus()) pause(true); };
  const moved = () => close(true);      // a phone alert or a link opened a record: get out of its way
  addEventListener('blur', away);
  document.addEventListener('visibilitychange', away);
  addEventListener('hashchange', moved);
  addEventListener('resize', resize);

  // ---- opening and folding away ----

  // The window opens downward from the HUD. The sill is its lower edge, and pushes the rest of the
  // Cockpit down ahead of it and off the screen.
  let moving = [];
  const slide = async direction => {
    for (const animation of moving) animation.cancel();
    moving = [];
    if (still()) return;
    const tall = root.clientHeight;
    const drop = from?.isConnected ? clamp(tall - from.offsetHeight, 0, tall) : tall;
    const timing = { duration: direction === 'normal' ? 900 : 480, easing: direction === 'normal' ? 'cubic-bezier(.5, 0, .15, 1)' : 'cubic-bezier(.3, 0, .2, 1)', direction, fill: 'both' };
    moving = [
      [root, [{ clipPath: `inset(0 0 ${drop}px 0)`, opacity: 0 }, { opacity: 1, offset: .18 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }]],
      [$('.arcade-sill'), [{ transform: `translateY(${-drop}px)` }, { transform: 'none' }]],
      ...(cockpit.falls ? [[cockpit.falls, [{ transform: 'none' }, { transform: `translateY(${drop}px)` }]]] : [])
    ].map(([element, frames]) => element.animate(frames, timing));
    await Promise.all(moving.map(animation => animation.finished)).catch(() => {});
  };

  let frame = 0;
  let last = 0;
  let pace = .016;
  let settle = performance.now() + 2500;
  const loop = now => {
    frame = requestAnimationFrame(loop);
    const dt = Math.min(.05, (now - last) / 1000 || 0);
    last = now;
    if (window.HOLD) return;      // out of sight in the Lab panel
    // Two slow seconds in a row and the picture drops a step in sharpness rather than stutter.
    pace += (dt - pace) * .02;
    if (pace > .026 && now > settle && detail > .5) { detail -= .2; settle = now + 2000; pace = .016; resize(); }
    if (g.mode !== 'paused' && dt) step(dt);
    draw();
  };

  async function close(now = false) {
    if (!open) return;
    open = null;
    removeEventListener('blur', away);
    document.removeEventListener('visibilitychange', away);
    document.removeEventListener('keydown', outside);
    clearInterval(watch);
    clearTimeout(quiet);
    removeEventListener('hashchange', moved);
    removeEventListener('resize', resize);
    if (g.score > best) { best = g.score; save(); }
    cancelAnimationFrame(frame);
    sound.stop();
    if (!now) await slide('reverse');
    document.documentElement.style.overflow = scroll;
    root.remove();
    planes?.close();
    for (const animation of moving) animation.cancel();
    behind.forEach(element => { element.inert = false; });
    if (!now) { scrollTo(0, wasAt); opener?.focus({ preventScroll: true }); }
    cockpit.landed?.();
  }

  const scroll = document.documentElement.style.overflow;
  const wasAt = scrollY;
  const opener = document.activeElement;
  const behind = document.querySelectorAll('body > main, body > footer');
  scrollTo(0, 0);
  document.documentElement.style.overflow = 'hidden';
  document.body.append(root);
  root.show();
  behind.forEach(element => { element.inert = true; });
  canvas.focus();
  soundLabel();
  setLamps(cockpit.lamps);
  resize();
  reset();
  sound.start();
  frame = requestAnimationFrame(loop);
  slide('normal');
  if (cockpit.read) watch = setInterval(async () => {
    if (document.hidden) return;
    try { const lamps = await cockpit.read(); if (open) setLamps(lamps); } catch { /* the lamps hold their last reading */ }
  }, 30000);
  open = { get state() { return g; }, step, close, see: ({ x, y, z }) => { const spot = at(x, y, z); return { x: spot.x / W, y: spot.y / V }; } };
  return open;
}
