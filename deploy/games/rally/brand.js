/* Brand moments. Feral runs through the night garden; Lunisa Arts camp is a stretch of the track where the sky turns to
   the camp's own paper moonrise. Artwork comes from the two sites, so a change there shows up here. */
const CAMP = { from: 1338, to: 1720 };
const campK = s => { s = TRACK.wrap(s); return smooth(CAMP.from - 42, CAMP.from + 42, s) * (1 - smooth(CAMP.to - 42, CAMP.to + 42, s)); };
// the sky turns while the cat is still in the air
const dawnK = s => { s = TRACK.wrap(s); return smooth(1272, 1345, s) * (1 - smooth(1690, 1755, s)); };
const campAt = (x, z, n = TRACK.near(x, z)) => campK(n.s) * (1 - smooth(50, 80, n.d));
// roadside pieces, as [metres round the track, metres from the middle, turn]; the garden leaves room in front of each
const FRAMES = [[668, -22, .5], [1800, 22, -.5], [1850, -22, .5], [1910, 22, -.5]], EASELS = [[1462, 20, -.55]];
// camp photos: crops of pictures already on lunisaarts.com, chosen so no child's face is clear
const PHOTOS = [[1530, -20, .5, 'circle'], [1598, -20, .5, 'parachute'], [1646, -20, .5, 'drawing']];
const TENTS = [[1392, -25], [1408, 25], [1476, -26], [1500, 30], [1556, 27], [1612, -25], [1668, -27]];
// billboards that name each place: [metres round the track, metres from the middle, turn, title, line, camp paper?]
const SIGNS = [[112, 21, -.45, 'The night garden', 'Three laps by moonlight'], [738, 21, -.45, 'The river', 'Spread your wings'], [1372, 21, -.45, 'Lunisa Arts camp', 'Rocky\u2019s art camp for kids', 1], [1762, 21, -.45, 'The gallery', 'Straight from the Feral home page']];
const CLEAR = [...FRAMES, ...EASELS, ...PHOTOS, ...SIGNS].flatMap(([s, l]) => [[s, l, 8], [s - 9, l * .85, 7], [s - 18, l * .75, 5]]).concat([...SIGNS, ...PHOTOS].flatMap(([s, l]) => [[s - 28, l * .85, 7], [s - 40, l * .8, 6]])).concat(TENTS.map(([s, l]) => [s, l, 7])).map(([s, l, r]) => ({ ...TRACK.at(s, l), r }));
const isClear = (x, z) => CLEAR.some(c => Math.hypot(c.x - x, c.z - z) < c.r) || Math.hypot(x - 330, z - 188) < 34;

const BRAND = {}, A = 'assets/';
const FILES = { cat: ['hero-cat.webp'], painting: ['painting.webp'], sky: ['moonrise-sky.webp'], brush: [A + 'feral/scroll/brush.webp'], mountain: [A + 'lunisa/mountain-painting-800.webp'], feral: [A + 'brand/feral-word.svg', 1000, 440], mark: [A + 'brand/feral-cat.svg', 494, 700], lunisa: [A + 'lunisa/lunisa-word.svg', 1000, 330], moon: [A + 'lunisa/moon.svg', 300, 300] };
for (const n of ['ginkgo-denim', 'ginkgo-gold', 'ginkgo-lilac', 'ginkgo-peach', 'flower-coral', 'flower-cream', 'flower-lilac', 'bud-sprig']) FILES[n] = [A + 'lunisa/deco/' + n + '.svg', 0, 384];
for (const [, , , n] of PHOTOS) FILES['photo-' + n] = [A + 'lunisa/rally-camp-' + n + '.webp'];
async function loadBrand() {
  const fonts = ['600 80px Fraunces', 'italic 500 80px Fraunces', '80px "Pinyon Script"'].map(f => document.fonts.load(f)); // the painted signs use the sites' own type
  await Promise.all([Promise.race([Promise.allSettled(fonts), new Promise(r => setTimeout(r, 2500))]), ...Object.entries(FILES).map(([k, [src, w, h]]) => new Promise(ok => {
    const im = new Image(); im.onerror = () => { const c = document.createElement('canvas'); c.width = c.height = 2; BRAND[k] = c; ok(); }; // a missing picture must never stop the race
    im.onload = () => { const H = h || im.naturalHeight, W = w || Math.round(H * im.naturalWidth / im.naturalHeight) || H, c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(im, 0, 0, W, H); BRAND[k] = c; ok(); }; im.src = src;
  }))]);
}
const texOf = k => { const t = new T.CanvasTexture(BRAND[k]); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
function tint(k, color) { const c = document.createElement('canvas'); c.width = BRAND[k].width; c.height = BRAND[k].height; const g = c.getContext('2d'); g.drawImage(BRAND[k], 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); return c; }
const fit = (g, im, x, y, w, h) => { const k = Math.min(w / im.width, h / im.height); g.drawImage(im, x + (w - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k); };
// a sheet of paper with a torn edge, the camp's signature
function torn(g, w, h, fill, seed, m = 16) { const q = rng(seed); for (const [c, e] of [['#fffaf0', 0], [fill, 7]]) { g.fillStyle = c; g.beginPath(); const r = () => m * .35 + e + q() * m * .5; for (let x = 0; x <= w; x += 14) g.lineTo(clamp(x, m, w - m), r()); for (let y = m; y <= h - m; y += 14) g.lineTo(w - r(), y); for (let x = w; x >= 0; x -= 14) g.lineTo(clamp(x, m, w - m), h - r()); for (let y = h - m; y >= m; y -= 14) g.lineTo(r(), y); g.fill(); } }

function campGround() { // soft sage paper with scattered petals
  return canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#a7c596'; g.fillRect(0, 0, w, h); const q = rng(12); for (let i = 0; i < 2600; i++) { g.fillStyle = q() < .5 ? 'rgba(255,250,240,.10)' : 'rgba(70,110,75,.09)'; g.fillRect(q() * w, q() * h, 2 + q() * 12, 1.5); } for (let i = 0; i < 26; i++) { g.save(); g.translate(20 + q() * 472, 20 + q() * 472); g.rotate(q() * 6); g.fillStyle = ['#cdbdea', '#f7c9ae', '#f6dc9c', '#fff6e4'][i % 4]; g.beginPath(); g.ellipse(0, 0, 13, 6, 0, 0, 7); g.fill(); g.restore(); } }, true);
}

function buildBrand(scene, world, strip) {
  const W = TRACK.half, B = m => new T.MeshBasicMaterial({ side: T.DoubleSide, ...m }), L = m => new T.MeshLambertMaterial(m), cyl = new T.CylinderGeometry(1, 1, 1, 12), ball = new T.SphereGeometry(1, 16, 12);
  const add = (g, geo, mt, p, s = [1, 1, 1], r = [0, 0, 0]) => { const o = new T.Mesh(geo, mt); o.position.set(...p); o.scale.set(...s); o.rotation.set(...r); g.add(o); return o; };
  const near = []; // roadside groups, drawn only when they are close enough to see
  const at = (s, lat = 0, turn = 0) => { const p = TRACK.at(s, lat), g = new T.Group(); g.position.set(p.x, hill(p.x, p.z), p.z); g.rotation.y = p.yaw + Math.PI + turn; scene.add(g); near.push(g); return g; }; // faces oncoming karts
  const sheet = (w, h, px, draw) => canvasTex(px, Math.round(px * h / w), draw);

  /* ---- Feral ---- */
  // the hero of the home page as a landmark at the end of the first straight: the cat in its crescent
  const lm = new T.Group(); lm.position.set(335, hill(335, 188) + 1, 188); lm.scale.setScalar(1.5); lm.rotation.y = -Math.PI / 2 - .05; scene.add(lm);
  const R = 25, cres = new T.Shape(); { const d = R * .38, ri = R * .78, a = Math.acos((R * R - ri * ri + d * d) / (2 * d * R)), b = Math.atan2(R * Math.sin(a), R * Math.cos(a) - d); cres.absarc(0, 0, R, a, TAU - a, false); cres.absarc(d, 0, ri, TAU - b, b, true); }
  add(lm, new T.ShapeGeometry(cres, 48), B({ color: 0xe8b04e, fog: false }), [0, 25, -1], [1, 1, 1], [0, 0, .75]);
  add(lm, new T.PlaneGeometry(39 * BRAND.cat.width / BRAND.cat.height, 39), B({ map: texOf('cat'), alphaTest: .5, fog: false }), [4.5, 25.5, 0]);

  // flags down the start and finish straights
  const flagCat = canvasTex(256, 512, (g, w, h) => { g.fillStyle = '#54171e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8b04e'; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32); fit(g, tint('mark', '#e8b04e'), 40, 70, w - 80, h - 140); });
  const flagWord = canvasTex(256, 512, (g, w, h) => { g.fillStyle = '#e8b04e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#54171e'; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); fit(g, tint('feral', '#54171e'), -205, -85, 410, 170); });
  const flags = [flagCat, flagWord].map(map => new T.MeshBasicMaterial({ map })), flagG = new T.PlaneGeometry(2.6, 5.2), pole = L({ color: 0x7a2234 }), gold = L({ color: 0xe8b04e }); world.flags = [];
  [2000, 2024, 2048, 2072, 16, 40, 64].forEach((s, i) => [-1, 1].forEach(sd => { const g = at(s, sd * (W + 7.2)); add(g, cyl, pole, [0, 4.3, 0], [.12, 8.6, .12]); add(g, ball, gold, [0, 8.7, 0], [.28, .28, .28]); const f = add(g, flagG, flags[(i + (sd > 0)) % 2], [sd * -1.55, 5.7, 0]); add(f, flagG, f.material, [0, 0, -.02], [1, 1, 1], [0, Math.PI, 0]); world.flags.push(f); }));

  // the home page headline, in two halves, strung across the road
  function span(s, tex, w, h, y, postMat) { const g = at(s); for (const x of [-1, 1]) { add(g, cyl, postMat, [x * (W + 5.8), y / 2 + h / 4, 0], [.2, y + h / 2, .2]); add(g, cyl, postMat, [x * (w / 2 + (W + 5.8 - w / 2) / 2), y + h * .3, 0], [.05, W + 5.8 - w / 2, .05], [0, 0, Math.PI / 2]); } add(g, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, alphaTest: .5 }), [0, y, .05]); add(g, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, alphaTest: .5 }), [0, y, -.05], [1, 1, 1], [0, Math.PI, 0]); return g; }
  const head = (a, b) => sheet(16, 3.6, 1280, (g, w, h) => { g.fillStyle = '#10201d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8b04e'; g.lineWidth = 7; g.strokeRect(14, 14, w - 28, h - 28); g.textBaseline = 'middle'; g.font = '600 134px Fraunces, Georgia, serif'; const wa = g.measureText(a).width; const fb = b.script ? '190px "Pinyon Script", cursive' : g.font; g.font = fb; const wb = g.measureText(b.t).width, x = (w - wa - wb) / 2; g.fillStyle = b.script ? '#f0a07c' : '#f6ebda'; g.fillText(b.t, x + wa, h / 2 + 6); g.font = '600 134px Fraunces, Georgia, serif'; g.fillStyle = '#f6ebda'; g.fillText(a, x, h / 2 + 6); });
  span(462, head('Untamed ', { t: 'curiosity', script: 1 }), 16, 3.6, 8.4, pole); span(560, head('Intentional ', { t: 'craft' }), 16, 3.6, 8.4, pole);

  // two of the painting's brushes make a gate before the river jump
  const bg = at(782), bt = texOf('brush'), bh = 19, bw = bh * BRAND.brush.width / BRAND.brush.height; for (const x of [-1, 1]) add(bg, new T.PlaneGeometry(bw, bh), B({ map: bt, alphaTest: .5 }), [x * (W + 3.4), bh / 2 - .6, 0], [-x, 1, 1], [0, 0, x * .1]);

  // the painting itself, framed at the roadside
  const pt = texOf('painting'), frame = (s, lat, turn, w) => { const g = at(s, lat, turn), h = w * BRAND.painting.height / BRAND.painting.width; add(g, new T.BoxGeometry(w + .9, h + .9, .4), gold, [0, h / 2 + 2.4, -.25]); add(g, new T.PlaneGeometry(w, h), B({ map: pt }), [0, h / 2 + 2.4, 0]); for (const x of [-1, 1]) add(g, cyl, pole, [x * w * .36, 1.2, -.3], [.18, 2.6, .18]); };
  for (const f of FRAMES) frame(...f, 13);

  // billboards, in Feral's oxblood and gold or the camp's torn paper
  for (const [s, l, turn, title, sub, paper] of SIGNS) {
    const g = at(s, l, turn), w = 14, h = 5.6, post = paper ? L({ color: 0xb9a6d9 }) : pole;
    const tex = sheet(w, h, 1120, (c, W, H) => {
      if (paper) torn(c, W, H, '#fff1dd', 21); else { c.fillStyle = '#54171e'; c.fillRect(0, 0, W, H); c.strokeStyle = '#e8b04e'; c.lineWidth = 12; c.strokeRect(20, 20, W - 40, H - 40); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; const line = (t, y, px, font, color) => { do c.font = font.replace('$', px); while (c.measureText(t).width > W - 130 && (px -= 4) > 20); c.fillStyle = color; c.fillText(t, W / 2, y); };
      line(title, H * .4, 150, '600 $px Fraunces, Georgia, serif', paper ? '#5b4b8a' : '#e8b04e'); line(sub, H * .71, 74, '700 $px "DM Sans", sans-serif', paper ? '#4c3d76' : '#f6ebda');
    });
    add(g, new T.PlaneGeometry(w, h), B({ map: tex, alphaTest: .5 }), [0, h / 2 + 2.6, 0]); for (const x of [-1, 1]) add(g, cyl, post, [x * w * .34, 1.6, -.2], [.2, 5, .2]);
  }

  // the cat mark painted on the road
  const decal = canvasTex(256, 384, (g, w, h) => fit(g, tint('mark', '#e8b04e'), 10, 10, w - 20, h - 20)), dm = B({ map: decal, transparent: true, opacity: .85, depthWrite: false });
  for (const s of [24, 640, 1950]) strip(3.4, -3.4, .09, 1, 11, dm.clone(), s, s + 11);

  /* ---- Lunisa Arts camp ---- */
  const lil = '#b9a6d9', dusk = '#5b4b8a', sun = '#f4c35a', cor = '#e2795a', den = '#6f8fc0', pea = '#f5b793';
  // the road and its edges turn to paper
  const road = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#f0ddc6'; g.fillRect(0, 0, w, h); const q = rng(8); for (let i = 0; i < 1500; i++) { g.fillStyle = q() < .5 ? 'rgba(255,255,255,.16)' : 'rgba(150,110,120,.08)'; g.fillRect(q() * w, q() * h, 1.5, 8 + q() * 40); } for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(150,125,180,.5)'; g.fillRect(w / 2 - 4, (k + .5) * h / 4 - 30, 8, 60); } }, true);
  const gt = campGround(); strip(-W - 6.5, W + 6.5, .05, 1.6, 17, L({ map: gt }), CAMP.from, CAMP.to); strip(-W, W, .085, 1, 16, L({ map: road }), CAMP.from, CAMP.to);
  const curb = canvasTex(32, 256, g => [cor, sun, lil, den].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 64, 32, 60); g.fillStyle = '#fff8ee'; g.fillRect(0, i * 64 + 60, 32, 4); }), true), cm = L({ map: curb }); strip(-W - 1.1, -W, .16, 1, 9, cm, CAMP.from, CAMP.to); strip(W, W + 1.1, .16, 1, 9, cm, CAMP.from, CAMP.to);
  const tear = canvasTex(1024, 96, (g, w) => { const q = rng(3); g.fillStyle = '#fffaf0'; g.beginPath(); for (let x = 0; x <= w; x += 12) g.lineTo(x, 8 + q() * 26); for (let x = w; x >= 0; x -= 12) g.lineTo(x, 88 - q() * 26); g.fill(); }); for (const s of [CAMP.from, CAMP.to]) strip(-W - 6.5, W + 6.5, .12, 1, 3, new T.MeshBasicMaterial({ map: tear, transparent: true, depthWrite: false }), s - 1.5, s + 1.5);

  // coloured pencils stand where the lanterns were
  const pens = []; for (let s = CAMP.from + 4; s < CAMP.to; s += 8) for (const sd of [-1, 1]) pens.push(TRACK.at(s, sd * (W + 6)));
  const M = new T.Matrix4(), C = new T.Color(), inst = (geo, y, col) => { const m = new T.InstancedMesh(geo, L({}), pens.length); m.frustumCulled = false; pens.forEach((p, i) => { M.makeTranslation(p.x, hill(p.x, p.z) + y, p.z); m.setMatrixAt(i, M); m.setColorAt(i, C.set(col || [cor, sun, '#9a82cf', den, '#7fae86'][(i >> 1) % 5])); }); scene.add(m); };
  inst(new T.CylinderGeometry(.34, .34, 2.4, 6), 1.2); inst(new T.CylinderGeometry(.13, .34, .6, 6), 2.7, '#f3d9b0'); inst(new T.ConeGeometry(.13, .28, 6), 3.14);

  // the welcome arch, just past the landing: paper rainbow, gold moon and the camp's wordmark
  const ar = at(1428); [[15, cor], [14.2, pea], [13.4, sun], [12.6, lil], [11.8, den]].forEach(([r, c], i) => { const s = new T.Shape(); s.absarc(0, 0, r, 0, Math.PI, false); s.absarc(0, 0, r - .95, Math.PI, 0, true); add(ar, new T.ExtrudeGeometry(s, { depth: .8 - i * .1, bevelEnabled: false, curveSegments: 40 }), L({ color: c }), [0, 0, -.4 + i * .05]); });
  const sign = sheet(13, 5.2, 1040, (g, w, h) => { torn(g, w, h, '#fff1dd', 6); fit(g, tint('moon', '#f4c35a'), 130, 60, 270, 270); fit(g, tint('lunisa', dusk), 190, 80, 740, 260); });
  for (const f of [0, 1]) add(ar, new T.PlaneGeometry(11, 4.4), new T.MeshBasicMaterial({ map: sign, alphaTest: .5 }), [0, 7.9, f ? -.55 : .6], [1, 1, 1], [0, f * Math.PI, 0]);

  // Rocky's mantra, on torn paper
  const mantra = sheet(17, 3.4, 1360, (g, w, h) => { torn(g, w, h, '#5b4b8a', 14); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 500 104px Fraunces, Georgia, serif'; g.fillStyle = '#ffffff'; const a = 'Art is air. ', b = 'Art is life.', wa = g.measureText(a).width, wb = g.measureText(b).width; g.textAlign = 'left'; g.fillText(a, (w - wa - wb) / 2, h / 2 + 4); g.fillStyle = '#f4c35a'; g.fillText(b, (w - wb + wa) / 2, h / 2 + 4); });
  span(1580, mantra, 17, 3.4, 8.2, L({ color: 0xb9a6d9 }));
  // camp news across the road. Update these when registration or the season changes
  const news = (title, sub, fill, ink, seed) => sheet(17, 4.6, 1360, (g, w, h) => { torn(g, w, h, fill, seed); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink; g.font = '600 140px Fraunces, Georgia, serif'; g.fillText(title, w / 2, h * .37); g.font = '700 88px "DM Sans", sans-serif'; g.fillText(sub, w / 2, h * .73); });
  span(1500, news('School release days', 'Registration open', '#f4c35a', '#4c3d76', 17), 17, 4.6, 8.6, L({ color: 0xe2795a }));
  span(1660, news('Summer 2027', 'Details at lunisaarts.com', '#fff1dd', '#5b4b8a', 9), 17, 4.6, 8.6, L({ color: 0x6f8fc0 }));
  for (const [s, l, turn, n] of PHOTOS) { const im = BRAND['photo-' + n], g = at(s, l, turn), w = 11, h = w * .92 * im.height / im.width + w * .08; add(g, new T.PlaneGeometry(w, h), B({ map: sheet(w, h, 900, (c, W, H) => { torn(c, W, H, '#fff8ee', 30 + s); c.drawImage(im, W * .04, W * .04, W * .92, H - W * .08); }), alphaTest: .5 }), [0, h / 2 + 2.4, 0]); for (const x of [-1, 1]) add(g, cyl, L({ color: 0xb9a6d9 }), [x * w * .34, 1.5, -.2], [.18, 4.6, .18]); }

  // easels with the mountain painting, tents, paint jars, bunting and kites
  const mt = texOf('mountain'), wood = L({ color: 0xc99663 });
  for (const [s, l, t] of EASELS) { const g = at(s, l, t), w = 9, h = w * BRAND.mountain.height / BRAND.mountain.width; add(g, new T.BoxGeometry(w + .5, h + .5, .25), L({ color: 0xfff8ee }), [0, 4.4, -.16]); add(g, new T.PlaneGeometry(w, h), B({ map: mt }), [0, 4.4, 0]); for (const x of [-1, 1]) add(g, cyl, wood, [x * 2.6, 3.4, -.4], [.16, 7.2, .16], [0, 0, x * .16]); add(g, new T.BoxGeometry(w + .8, .25, .8), wood, [0, 1.95, 0]); }
  const stripes = (a, b) => canvasTex(256, 32, g => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 16, 0, 16, 32); } }), tentG = new T.ConeGeometry(4.6, 6.4, 8, 1, true), ts = [[cor, '#fff3e2'], [lil, '#fff3e2'], [sun, '#fff3e2'], [den, '#fff3e2']].map(c => L({ map: stripes(...c), side: T.DoubleSide }));
  TENTS.forEach(([s, l], i) => { const g = at(s, l); g.scale.setScalar(1.35); add(g, tentG, ts[i % 4], [0, 3, 0]); add(g, ball, L({ color: 0xf4c35a }), [0, 6.4, 0], [.35, .35, .35]); });
  [[1445, -W - 9.5], [1510, W + 9.5], [1600, W + 9.5], [1690, -W - 9.5]].forEach(([s, l], j) => { const g = at(s, l); [cor, '#9a82cf', sun, den].forEach((c, i) => { const x = (i - 1.5) * 2.1, h = 1.7 + (i + j) % 2 * .5; add(g, cyl, L({ color: 0xfff8ee }), [x, h / 2, 0], [.85, h, .85]); add(g, cyl, L({ color: c }), [x, h / 2, 0], [.88, h * .62, .88]); add(g, cyl, L({ color: c }), [x, h + .04, 0], [.72, .1, .72]); }); });
  const tri = new T.Shape(); tri.moveTo(-.6, 0); tri.lineTo(.6, 0); tri.lineTo(0, -1.5); const tg = new T.ShapeGeometry(tri), fm = [cor, sun, lil, den, '#fff8ee'].map(c => B({ color: c }));
  for (const s of [1540, 1620, 1700]) { const g = at(s); for (const x of [-1, 1]) add(g, cyl, wood, [x * (W + 5.4), 4.6, 0], [.14, 9.2, .14]); for (let i = 0; i < 17; i++) { const x = (i / 16 * 2 - 1) * (W + 5.2); add(g, tg, fm[i % 5], [x, 9 - 1.7 * (1 - (x / (W + 5.2)) ** 2), 0], [1, 1, 1], [0, 0, x / (W + 5.2) * .22]); } }
  world.kites = []; const ks = new T.Shape(); ks.moveTo(0, 2.4); ks.lineTo(1.6, .5); ks.lineTo(0, -2.4); ks.lineTo(-1.6, .5); const kg = new T.ShapeGeometry(ks);
  [[1400, 24, 17], [1440, -26, 21], [1500, 22, 19], [1560, -22, 17], [1630, 24, 22]].forEach(([s, l, y], i) => { const g = at(s, l); g.position.y += y; add(g, kg, fm[i % 4], [0, 0, 0], [1.3, 1.3, 1]); for (let k = 0; k < 4; k++) add(g, tg, fm[(i + k + 1) % 5], [Math.sin(k) * .5, -3.6 - k * 1.5, 0], [.7, .7, 1]); g.userData = { y: g.position.y, i, r: g.rotation.y }; world.kites.push(g); });

  // the camp's sky: Lunisa's paper moonrise wrapped around the horizon, moon ahead of the landing
  const st = texOf('sky'); st.wrapS = T.MirroredRepeatWrapping; st.repeat.set(4, 1); const cv = new T.CylinderGeometry(560, 560, 420, 64, 1, true), pan = new T.Mesh(cv, new T.MeshBasicMaterial({ map: st, side: T.BackSide, fog: false, depthWrite: false, transparent: true, opacity: 0 })); pan.position.y = 106; pan.renderOrder = -1;
  const cap = new T.Mesh(new T.SphereGeometry(650, 24, 14), new T.MeshBasicMaterial({ side: T.BackSide, fog: false, depthWrite: false, transparent: true, opacity: 0, map: canvasTex(8, 256, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#c9b3e0'); q.addColorStop(.3, '#f0b0b0'); q.addColorStop(.48, '#f7bfa6'); q.addColorStop(1, '#fbe3c8'); g.fillStyle = q; g.fillRect(0, 0, w, h); }) })); cap.renderOrder = -1.5;
  world.sky.add(cap, pan); pan.rotation.y = TRACK.at(1330).yaw - .22 - 1.147;
  let k0 = -1; const night = new T.Color(0x1c3f40), day = new T.Color(0xf5c6ae);
  world.mood = (s, t, dt, cam) => { for (const g of near) g.visible = Math.hypot(g.position.x - cam.position.x, g.position.z - cam.position.z) < 270; const want = dawnK(s), k = k0 < 0 ? want : lerp(k0, want, 1 - Math.exp(-3.5 * dt)); k0 = k; pan.material.opacity = cap.material.opacity = k; pan.visible = cap.visible = k > .004; scene.fog.color.lerpColors(night, day, k); scene.fog.near = lerp(80, 60, k); scene.fog.far = lerp(390, 300, k); world.hemi.intensity = lerp(2.5, 2.9, k); world.stars.material.opacity = .8 * (1 - k); for (const m of world.moons) { m.visible = k < .98; m.material.opacity = 1 - k; } document.body.classList.toggle('camp', k > .5);
    world.flags.forEach((f, i) => { f.rotation.y = Math.sin(t * 2.1 + i) * .22; }); for (const q of world.kites) { q.position.y = q.userData.y + Math.sin(t * .9 + q.userData.i * 2) * 1.1; q.rotation.z = Math.sin(t * .7 + q.userData.i) * .3; } return k; };
}
