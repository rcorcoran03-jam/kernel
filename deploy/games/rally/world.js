/* The night garden: track shape, ground, scenery. Everything hangs off TRACK. */
const T = THREE, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const TRACK = (() => {
  // Edit these points to redraw the circuit. Units are metres after the 1.04 scale; the kart drives through them in order.
  const P = [[-170,168],[-60,176],[50,176],[150,172],[222,140],[240,80],[200,35],[140,20],[105,-25],[135,-75],[205,-100],[232,-155],[180,-205],[90,-212],[0,-212],[-90,-208],[-170,-190],[-205,-140],[-170,-95],[-100,-80],[-35,-50],[10,0],[5,60],[-55,85],[-120,55],[-180,10],[-240,20],[-262,75],[-235,135]].map(p => [p[0] * 1.04, p[1] * 1.04]);
  const n = P.length, raw = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < 80; j++) {
    const t = j / 80, w = [(1 - t) ** 3, 3 * t ** 3 - 6 * t * t + 4, -3 * t ** 3 + 3 * t * t + 3 * t + 1, t ** 3];
    const q = [0, 0]; for (let k = 0; k < 4; k++) { const p = P[(i + k) % n]; q[0] += p[0] * w[k] / 6; q[1] += p[1] * w[k] / 6; } raw.push(q);
  }
  raw.push(raw[0]);
  const cum = [0]; for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const L = cum[cum.length - 1], N = 1600, ds = L / N, x = [], z = [], tx = [], tz = [], curv = [];
  let k = 0;
  for (let i = 0; i < N; i++) { const s = i * ds; while (cum[k + 1] < s) k++; const f = (s - cum[k]) / (cum[k + 1] - cum[k]); x.push(lerp(raw[k][0], raw[k + 1][0], f)); z.push(lerp(raw[k][1], raw[k + 1][1], f)); }
  for (let i = 0; i < N; i++) { const a = (i + 1) % N, b = (i + N - 1) % N, dx = x[a] - x[b], dz = z[a] - z[b], l = Math.hypot(dx, dz); tx.push(dx / l); tz.push(dz / l); }
  for (let i = 0; i < N; i++) { const a = (i + 3) % N, b = (i + N - 3) % N; curv.push(angDiff(Math.atan2(tx[a], tz[a]), Math.atan2(tx[b], tz[b])) / (6 * ds)); } // + is a left turn
  const wrap = s => ((s % L) + L) % L;
  return {
    L, N, ds, x, z, tx, tz, curv, wrap, half: 8, wall: 12.6, laps: 3,
    // jumps: s = metres from the start line, then ramp length and height, and how many moon rings hang in the flight path
    ramps: [{ s: 72, len: 12, h: 1.5, rings: 1 }, { s: 186, len: 13, h: 2.1, rings: 1 }, { s: 848, len: 16, h: 3.7, rings: 3 }, { s: 1262, len: 17, h: 4.3, rings: 3 }],
    // valleys the big jumps fly over. Miss the jump and you just drive through.
    valleys: [{ s: 899, half: 33, depth: 5.4, water: true }, { s: 1316, half: 35, depth: 5 }],
    pads: [[268, -3], [490, 3.5], [720, -3.5], [1010, 0], [1500, 3], [1890, -3]], boxes: [42, 330, 600, 800, 1090, 1450, 1780],
    at(s, lat = 0) { const f = wrap(s) / ds, i = Math.floor(f) % N, j = (i + 1) % N, u = f - Math.floor(f); const X = lerp(tx[i], tx[j], u), Z = lerp(tz[i], tz[j], u); return { x: lerp(x[i], x[j], u) - Z * lat, z: lerp(z[i], z[j], u) + X * lat, yaw: Math.atan2(X, Z), curv: curv[i] }; },
    // nearest place on the track, searching near sample i (or everywhere when i < 0)
    near(px, pz, i = -1) {
      let b = 0, bd = 1e9; const from = i < 0 ? 0 : i - 14, to = i < 0 ? N : i + 15;
      for (let q = from; q < to; q++) { const j = (q + N) % N, d = (x[j] - px) ** 2 + (z[j] - pz) ** 2; if (d < bd) { bd = d; b = j; } }
      const dx = px - x[b], dz = pz - z[b]; return { i: b, s: wrap(b * ds + dx * tx[b] + dz * tz[b]), lat: -dx * tz[b] + dz * tx[b], d: Math.sqrt(bd) };
    }
  };
})();
const roll = (x, z) => 7 * Math.sin(x / 78 + .6) * Math.cos(z / 66) + 3 * Math.sin((x + z) / 88);
for (const v of TRACK.valleys) { const p = TRACK.at(v.s); Object.assign(v, { x: p.x, z: p.z, fx: Math.sin(p.yaw), fz: Math.cos(p.yaw), yaw: p.yaw, base: roll(p.x, p.z) }); v.surface = v.base - v.depth + 1.5; }
function hill(x, z) {
  let y = roll(x, z);
  for (const v of TRACK.valleys) { const dx = x - v.x, dz = z - v.z, u = Math.abs(dx * v.fx + dz * v.fz), w = Math.abs(dx * v.fz - dz * v.fx); if (u > v.half + 40 || w > 96) continue; y = lerp(y, v.base, (1 - smooth(v.half, v.half + 40, u)) * (1 - smooth(50, 95, w))) - v.depth * (1 - smooth(v.half * .5, v.half, u)) * (1 - smooth(45, 85, w)); }
  return y;
}
const rampAt = s => TRACK.ramps.find(r => TRACK.wrap(s - r.s) < r.len);
const wet = (x, z) => TRACK.valleys.find(v => v.water && hill(x, z) < v.surface && Math.hypot(x - v.x, z - v.z) < 70);
function groundY(x, z, s) { const r = rampAt(s); return hill(x, z) + (r ? r.h * (TRACK.wrap(s - r.s) / r.len) ** 1.35 : 0); }

/* ---------- textures ---------- */
function canvasTex(w, h, draw, repeat) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping; return t; }
// The painting's pebble mosaic: rounded cells with dark grout, tiling in both directions.
function mosaic(w, h, cell, colors, grout, seed, contrast = .16) {
  return canvasTex(w, h, g => {
    const R = rng(seed), cx = Math.round(w / cell), cy = Math.round(h / cell), pts = [];
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) { const c = new T.Color(colors[Math.floor(R() * colors.length)]), v = 1 + (R() - .5) * contrast * 2; pts.push([(i + .2 + R() * .6) * w / cx, (j + .2 + R() * .6) * h / cy, ...[c.r, c.g, c.b].map(q => Math.min(255, 255 * (q * v) ** (1 / 2.2)))]); }
    const gr = new T.Color(grout), G = [gr.r, gr.g, gr.b].map(q => 255 * q ** (1 / 2.2)), im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ci = Math.floor(x / w * cx), cj = Math.floor(y / h * cy); let d1 = 1e9, d2 = 1e9, p = null;
      for (let b = -2; b < 3; b++) for (let a = -2; a < 3; a++) { const q = pts[((cj + b + cy) % cy) * cx + (ci + a + cx) % cx]; let dx = Math.abs(x - q[0]), dy = Math.abs(y - q[1]); if (dx > w / 2) dx = w - dx; if (dy > h / 2) dy = h - dy; const d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; p = q; } else if (d < d2) d2 = d; }
      const m = smooth(cell * .1, cell * .26, d2 - d1), o = (y * w + x) * 4; for (let k = 0; k < 3; k++) im.data[o + k] = lerp(G[k], p[k + 2], m); im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, true);
}
function loadArt() { return Promise.all(Object.entries(ART).map(([k, a]) => new Promise((ok, no) => { const im = new Image(); im.onload = () => { const t = new T.Texture(im); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; a.tex = t; ok(); }; im.onerror = no; im.src = a.src; }))); }

/* ---------- build ---------- */
function buildWorld(scene) {
  const world = { sway: { value: 0 }, boxes: [], update: null }, W = TRACK.half, R = rng(7);
  scene.fog = new T.Fog(0x1c3f40, 80, 390);
  world.hemi = new T.HemisphereLight(0xf2ece0, 0x7a6660, 2.5); scene.add(world.hemi); world.moons = [];
  const key = new T.DirectionalLight(0xffe2b0, 1.9); key.position.set(-60, 90, 40); scene.add(key);

  // sky: gradient dome, stars and the hero's gold crescent, all centred on the camera
  const sky = new T.Group(); scene.add(sky);
  const dome = new T.Mesh(new T.SphereGeometry(700, 24, 16), new T.MeshBasicMaterial({ side: T.BackSide, fog: false, depthWrite: false, map: canvasTex(8, 256, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#0a1518'); q.addColorStop(.3, '#12292d'); q.addColorStop(.46, '#2c5553'); q.addColorStop(.5, '#1f4344'); q.addColorStop(1, '#1f4344'); g.fillStyle = q; g.fillRect(0, 0, w, h); }) })); dome.renderOrder = -3; sky.add(dome);
  const sp = []; for (let i = 0; i < 420; i++) { const a = R() * TAU, e = .12 + R() * 1.3; sp.push(Math.cos(a) * Math.cos(e) * 640, Math.sin(e) * 640, Math.sin(a) * Math.cos(e) * 640); }
  const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3)); const stars = new T.Points(sg, new T.PointsMaterial({ color: 0xf6ebda, size: 2.2, sizeAttenuation: false, fog: false, depthWrite: false, transparent: true, opacity: .8 })); stars.renderOrder = -2; sky.add(stars); world.stars = stars;
  const cres = (r, off, ri) => { const s = new T.Shape(), d = off, a = Math.acos((r * r - ri * ri + d * d) / (2 * d * r)), b = Math.atan2(r * Math.sin(a), r * Math.cos(a) - d); s.absarc(0, 0, r, a, TAU - a, false); s.absarc(d, 0, ri, TAU - b, b, true); return s; };
  for (const [az, el, r, rot] of [[1.12, .29, 84, .5], [.12, .3, 92, -.5]]) { const m = new T.Mesh(new T.ShapeGeometry(cres(r, r * .42, r * .8), 40), new T.MeshBasicMaterial({ color: 0xf0b954, fog: false, depthWrite: false, transparent: true })); m.position.setFromSphericalCoords(600, Math.PI / 2 - el, az); m.lookAt(0, 0, 0); m.rotateZ(rot); m.renderOrder = -1.8; sky.add(m); world.moons.push(m); }
  world.sky = sky;

  // ground
  const groundTex = mosaic(256, 256, 26, ['#24544a', '#2c6152', '#1f4a47', '#37694f', '#28585c'], '#183c38', 3, .12);
  const gg = new T.PlaneGeometry(1040, 900, 208, 180); gg.rotateX(-Math.PI / 2); gg.translate(0, 0, 0);
  const gp = gg.attributes.position, camp = new Float32Array(gp.count), uv = gg.attributes.uv;
  for (let i = 0; i < gp.count; i++) { const x = gp.getX(i), z = gp.getZ(i), n = TRACK.near(x, z), d = n.d; camp[i] = campAt(x, z, n); gp.setY(i, hill(x, z) - (d < 14 ? 1.2 : 0) + smooth(40, 120, d) * 4 * (1 + Math.sin(x / 23) * Math.cos(z / 29))); uv.setXY(i, x / 17, z / 17); }
  gg.computeVertexNormals(); gg.setAttribute('camp', new T.BufferAttribute(camp, 1));
  // the ground changes to the camp's sage paper across a torn edge
  const gm = new T.MeshLambertMaterial({ map: groundTex }), campTex = { value: campGround() };
  gm.onBeforeCompile = sh => { sh.uniforms.campTex = campTex; sh.vertexShader = 'attribute float camp;\nvarying float vCamp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCamp = camp;'); sh.fragmentShader = 'uniform sampler2D campTex;\nvarying float vCamp;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float e = vCamp + .05*sin(vMapUv.x*9.) *sin(vMapUv.y*11.) + .015*sin(vMapUv.x*47.+vMapUv.y*39.); if (e > .5) diffuseColor.rgb = e < .56 ? vec3(1., .95, .86) : texture2D(campTex, vMapUv).rgb;'); };
  scene.add(new T.Mesh(gg, gm));

  // a strip following the track between two sideways offsets
  function strip(a, b, lift, uScale, vLen, mat, s0 = 0, s1 = TRACK.L, extra) {
    const pos = [], uvs = [], idx = [], n = Math.max(2, Math.round((s1 - s0) / TRACK.ds)), cols = Math.max(1, Math.ceil((b - a) / 3)), rep = Math.max(1, Math.round((s1 - s0) / vLen));
    for (let i = 0; i <= n; i++) for (let c = 0; c <= cols; c++) { const s = lerp(s0, s1, i / n), l = lerp(a, b, c / cols), p = TRACK.at(s, l); pos.push(p.x, (extra ? extra(s, l, p) : hill(p.x, p.z)) + lift, p.z); uvs.push(c / cols * uScale, i / n * rep); }
    for (let i = 0; i < n; i++) for (let c = 0; c < cols; c++) { const q = i * (cols + 1) + c, r = q + cols + 1; idx.push(q, q + 1, r, q + 1, r + 1, r); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    mat.side = T.DoubleSide; const m = new T.Mesh(g, mat); scene.add(m); return m;
  }
  const L = m => new T.MeshLambertMaterial(m);
  const road = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#6f8f86'; g.fillRect(0, 0, w, h); const q = rng(5);
    for (let i = 0; i < 900; i++) { g.fillStyle = q() < .5 ? 'rgba(30,60,58,.10)' : 'rgba(246,235,218,.07)'; g.fillRect(q() * w, q() * h, 1 + q() * 2.5, 20 + q() * 130); }
    // centre line of painted petals
    for (let k = 0; k < 4; k++) { g.save(); g.translate(w / 2, (k + .5) * h / 4); g.fillStyle = k % 2 ? '#f0b98f' : '#f6e3b8'; g.beginPath(); g.moveTo(0, -36); g.bezierCurveTo(13, -8, 11, 26, 0, 36); g.bezierCurveTo(-11, 26, -13, -8, 0, -36); g.fill(); g.restore(); }
  }, true);
  strip(-W - 6.5, W + 6.5, .02, 1.6, 17, L({ map: mosaic(256, 256, 26, ['#3b7058', '#4c7d5c', '#2f6457', '#5e8a63', '#3f7a70'], '#1d4540', 9) }));
  strip(-W, W, .06, 1, 16, L({ map: road }));
  const curb = mosaic(256, 64, 21, ['#e8b04e', '#f0a07c', '#d6447c', '#f6ebda', '#c6802a'], '#4d141d', 11); curb.repeat.set(1, 1);
  const cm = L({ map: curb }); curb.rotation = Math.PI / 2;
  strip(-W - 1.1, -W, .13, 1, 5, cm); strip(W, W + 1.1, .13, 1, 5, cm);
  // start line
  strip(-W, W, .1, 1, 3, L({ map: canvasTex(256, 48, (g, w, h) => { for (let y = 0; y < 3; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#54171e' : '#f6ebda'; g.fillRect(x * 16, y * 16, 16, 16); } }) }), 0, 3);

  // boost pads and the glide ramp
  const chev = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#e8b04e'; g.fillRect(0, 0, w, h); g.fillStyle = '#d6447c'; for (let k = 0; k < 2; k++) { const y = k * 64; g.beginPath(); g.moveTo(0, y + 60); g.lineTo(64, y + 14); g.lineTo(128, y + 60); g.lineTo(128, y + 34); g.lineTo(64, y - 12); g.lineTo(0, y + 34); g.fill(); } }, true);
  const padMat = new T.MeshBasicMaterial({ map: chev });
  for (const [s, l] of TRACK.pads) strip(l - 2.2, l + 2.2, .12, 1, 4, padMat, s, s + 7);
  const face = new T.MeshBasicMaterial({ color: 0x7a2234, side: T.DoubleSide });
  for (const r of TRACK.ramps) {
    strip(-W - 5, W + 5, .1, 3, 6.5, padMat, r.s, r.s + r.len, (s, l, p) => groundY(p.x, p.z, Math.min(s, r.s + r.len - .01)));
    const pos = [], n = 10; for (let i = 0; i < n; i++) { const a = TRACK.at(r.s + r.len, lerp(-W - 5, W + 5, i / n)), b = TRACK.at(r.s + r.len, lerp(-W - 5, W + 5, (i + 1) / n)), y0 = hill(a.x, a.z), y1 = hill(b.x, b.z), t = r.h + .1; pos.push(a.x, y0, a.z, b.x, y1, b.z, a.x, y0 + t, a.z, b.x, y1, b.z, b.x, y1 + t, b.z, a.x, y0 + t, a.z); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); scene.add(new T.Mesh(g, face));
  }
  // the river, with blooms floating on it
  for (const v of TRACK.valleys) if (v.water) {
    const wt = mosaic(256, 256, 30, ['#2f8f96', '#3aa3a0', '#267d8c', '#58b9ae', '#2b6f8e'], '#1c5563', 41, .12); wt.repeat.set(9, 9); world.water = wt;
    const m = new T.Mesh(new T.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: wt, transparent: true, opacity: .9 })); m.scale.set(62, 1, v.half); m.rotation.y = v.yaw; m.position.set(v.x, v.surface, v.z); scene.add(m);
    ['bloom-magenta', 'bloom-amber', 'bloom-peach', 'bloom-rose'].forEach((n, i) => { for (let j = 0; j < 4; j++) { const side = j % 2 ? 1 : -1, p = TRACK.at(v.s + (i - 1.5) * 9, side * (18 + j * 7 + i * 2)); const f = new T.Mesh(new T.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: ART[n].tex, alphaTest: .5 })); f.position.set(p.x, v.surface + .12, p.z); f.rotation.y = i + j; scene.add(f); } });
  }
  // moon rings: game.js hangs them along the flight path for the chosen speed
  world.rings = []; const rg = new T.TorusGeometry(2.7, .27, 8, 30), rm = new T.MeshBasicMaterial({ color: 0xffcf6b });
  TRACK.ramps.forEach(r => { for (let i = 0; i < r.rings; i++) { const m = new T.Mesh(rg, rm); scene.add(m); world.rings.push({ m, r, i }); } });
  world.pad = chev;

  // moon gate over the start line
  const gate = new T.Group(), g0 = TRACK.at(1.5), arch = new T.ExtrudeGeometry(cres(13.5, 3.4, 11.6), { depth: 1.1, bevelEnabled: true, bevelSize: .18, bevelThickness: .18, bevelSegments: 2, curveSegments: 40 });
  const am = new T.Mesh(arch, L({ map: mosaic(256, 256, 22, ['#e8b04e', '#f2c46d', '#d99a35', '#efb95a'], '#8a5216', 21, .1) })); arch.attributes.uv.array.forEach((v, i, a) => a[i] = v / 5); am.rotation.z = -Math.PI / 2; am.position.z = -.5; gate.add(am);
  const wordTex = canvasTex(1024, 300, (g, w, h) => { g.fillStyle = '#54171e'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w - 50, h / 2); g.lineTo(w, h); g.lineTo(0, h); g.lineTo(50, h / 2); g.fill(); const p = document.querySelector('#word path'); g.fillStyle = '#f6ebda'; g.translate(w / 2 - 300, h / 2 - 132); g.scale(.6, .6); g.fill(new Path2D(p.getAttribute('d')), p.getAttribute('fill-rule') || 'nonzero'); });
  const wm = new T.MeshBasicMaterial({ map: wordTex, transparent: true, alphaTest: .4 });
  for (const f of [0, 1]) { const b = new T.Mesh(new T.PlaneGeometry(11.5, 3.4), wm); b.position.set(0, 6.1, f ? .75 : -.75); b.rotation.y = f ? 0 : Math.PI; gate.add(b); }
  gate.position.set(g0.x, hill(g0.x, g0.z) + 1.2, g0.z); gate.rotation.y = g0.yaw; scene.add(gate);

  // garden flats: cut-outs from the painting, stood up like a paper theatre facing the oncoming karts
  // [art, height, upright rotation, sink, needs a stem]
  const kinds = [['ginkgo-moss', 9, -.25, .04], ['ginkgo-sage-2', 10, Math.PI - .25, .04], ['ginkgo-teal', 8, Math.PI + .5, .1], ['ginkgo-wine', 8, 1.05, .1], ['cap-rose', 7, .25, .05], ['fern-rose', 10, .5, .08], ['fern-violet', 11, .42, .08], ['fern-teal', 11, -.5, .08], ['fern-ochre', 7, .95, -.45, 1], ['bloom-magenta', 6, 0, -.55, 1], ['bloom-rose', 5, 0, -.6, 1], ['bloom-amber', 6, 0, -.5, 1], ['bloom-peach', 5, 0, -.6, 1]];
  // inside the camp the same spots grow Lunisa's paper ginkgos and flowers instead
  const paper = [['ginkgo-denim', 8, 0, .02, .7], ['ginkgo-gold', 9, 0, .02, .7], ['ginkgo-lilac', 9, 0, .02, .7], ['ginkgo-peach', 8, 0, .02, .7], ['flower-coral', 5, 0, -.6, 1], ['flower-lilac', 5, 0, -.6, 1], ['flower-cream', 5, 0, -.6, 1], ['bud-sprig', 6]];
  for (const [n] of paper) ART[n] = { w: BRAND[n].width, h: BRAND[n].height, tex: texOf(n) };
  const night = kinds.length; for (const [n, h, r = 0, k = .02, st = 0] of paper) kinds.push([n, h, r, k, st]);
  const lists = kinds.map(() => []), stems = [];
  const put = (k, x, z, yaw, sc, dark) => { if (isClear(x, z)) return; if (campAt(x, z) > .45) { k = night + Math.floor(R() * paper.length); sc *= .85; dark = .8 + dark * .2; } lists[k].push([x, z, yaw, sc, dark, R()]); if (kinds[k][4]) stems.push([x, z, yaw, sc * kinds[k][1] * kinds[k][4], dark]); };
  let bag = [];
  const pick = () => { if (!bag.length) bag = kinds.slice(0, night).map((_, i) => i).sort(() => R() - .5); return bag.pop(); };
  for (let s = 4; s < TRACK.L; s += 6.2) for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
    if (row && R() < .28) continue; const lat = side * (W + [8.2, 16, 27][row] + R() * [3, 7, 14][row]), p = TRACK.at(s + R() * 5, lat); if (TRACK.near(p.x, p.z).d < W + 7.6 || wet(p.x, p.z)) continue;
    put(pick(), p.x, p.z, p.yaw + Math.PI + side * .45 + (R() - .5) * .4, [.55, .95, 1.6][row] * (.8 + R() * .5), [1, .82, .6][row]);
  }
  for (let i = 0; i < 260; i++) { const x = (R() - .5) * 640, z = (R() - .5) * 540, d = TRACK.near(x, z).d; if (d > 40 && !wet(x, z)) put(pick(), x, z, R() * TAU, 1.3 + R() * 1.6, .6); }
  for (let i = 0; i < 110; i++) { const a = i / 110 * TAU, x = Math.cos(a) * (400 + R() * 45), z = Math.sin(a) * (340 + R() * 45); put(pick(), x, z, Math.atan2(-x, -z), 3.6 + R() * 2, .5); }
  const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), S = new T.Vector3(), C = new T.Color();
  kinds.forEach(([name, h, rot, sink], k) => {
    const a = ART[name], g = new T.PlaneGeometry(h * a.w / a.h, h); g.rotateZ(rot); g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y - sink * h, 0);
    const mat = new T.MeshBasicMaterial({ map: a.tex, alphaTest: .5, side: T.DoubleSide });
    mat.onBeforeCompile = sh => { sh.uniforms.sway = world.sway; sh.vertexShader = 'uniform float sway;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float ph = instanceMatrix[3].x*.13 + instanceMatrix[3].z*.17; transformed.x += sin(sway + ph) * position.y * .035;'); };
    const im = new T.InstancedMesh(g, mat, lists[k].length); im.frustumCulled = false;
    lists[k].forEach(([x, z, yaw, sc, dark, q], i) => { M.compose(V.set(x, hill(x, z) + smooth(40, 120, TRACK.near(x, z).d) * 3 - .1, z), Q.setFromEuler(E.set(0, yaw, (q - .5) * .2)), S.set(q > .5 && !rot ? -sc : sc, sc, sc)); im.setMatrixAt(i, M); im.setColorAt(i, C.setRGB(dark, dark, dark)); });
    scene.add(im);
  });
  const stem = new T.InstancedMesh(new T.CylinderGeometry(.03, .045, 1, 5).translate(0, .5, 0), new T.MeshBasicMaterial({ color: 0x7f9a74 }), stems.length); stem.frustumCulled = false;
  stems.forEach(([x, z, yaw, h, dark], i) => { M.compose(V.set(x - Math.sin(yaw) * .15, hill(x, z) + smooth(40, 120, TRACK.near(x, z).d) * 3 - .3, z - Math.cos(yaw) * .15), Q.identity(), S.set(h * .7, h * .85 + .3, h * .7)); stem.setMatrixAt(i, M); stem.setColorAt(i, C.setRGB(dark, dark, dark)); }); scene.add(stem);

  // bead lanterns marking the edge of the driveable garden
  const posts = [], every = 9.2; for (let s = 6; s < TRACK.L; s += every) for (const side of [-1, 1]) if (campK(s) < .5) posts.push(TRACK.at(s, side * (W + 6)));
  const beads = new T.InstancedMesh(new T.SphereGeometry(.42, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff }), posts.length), sticks = new T.InstancedMesh(new T.CylinderGeometry(.09, .12, 1.7, 6), L({ color: 0x7a2234 }), posts.length); beads.frustumCulled = sticks.frustumCulled = false;
  const bc = ['#ffd27a', '#ffb491', '#ff7fae', '#fff1d8']; posts.forEach((p, i) => { const y = hill(p.x, p.z); M.makeTranslation(p.x, y + 1.95, p.z); beads.setMatrixAt(i, M); beads.setColorAt(i, C.set(bc[(i >> 1) % 4])); M.makeTranslation(p.x, y + .85, p.z); sticks.setMatrixAt(i, M); }); scene.add(beads, sticks);

  // fireflies
  const fp = []; for (let i = 0; i < 620; i++) { const p = TRACK.at(R() * TRACK.L, (R() - .5) * 60); fp.push(p.x, hill(p.x, p.z) + 1.5 + R() * 8, p.z); }
  const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.Float32BufferAttribute(fp, 3)); const flies = new T.Points(fg, new T.PointsMaterial({ color: 0xffd98a, size: .34, transparent: true, opacity: .85, depthWrite: false })); scene.add(flies);

  // item lanterns: mosaic cubes
  const bt = mosaic(128, 128, 26, ['#e8b04e', '#d6447c', '#f0a07c', '#7d68c9', '#8fc3a4', '#f6ebda'], '#54171e', 31), bg = new T.BoxGeometry(1.7, 1.7, 1.7), bm = new T.MeshBasicMaterial({ map: bt });
  for (const s of TRACK.boxes) for (const l of [-5.4, -1.8, 1.8, 5.4]) { const p = TRACK.at(s, l), m = new T.Mesh(bg, bm); m.position.set(p.x, hill(p.x, p.z) + 1.5, p.z); scene.add(m); world.boxes.push({ m, s, l, y: m.position.y, wait: 0 }); }

  buildBrand(scene, world, strip);
  world.update = (t, dt, cam) => {
    world.sway.value = t * 1.3; sky.position.copy(cam.position); chev.offset.y = -(t * 1.6 % 1); if (world.water) world.water.offset.set(t * .02, t * .05); for (const q of world.rings) q.m.scale.setScalar(1 + Math.sin(t * 4 - q.i) * .05); flies.position.y = Math.sin(t * .7) * .7; flies.material.opacity = .65 + .25 * Math.sin(t * 2.1);
    for (const b of world.boxes) { b.wait = Math.max(0, b.wait - dt); b.m.visible = b.wait <= 0; b.m.rotation.set(t * .9 + b.l, t * 1.3 + b.l, 0); b.m.position.y = b.y + Math.sin(t * 2 + b.l) * .18; }
  };
  return world;
}
