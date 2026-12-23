/* Race rules, driving, rivals, camera and screens. Tuning knobs are at the top. */
const SPEEDS = [{ name: 'Stroll', top: 25, ai: .84, assist: .55, slide: .65 }, { name: 'Prowl', top: 31, ai: .93, assist: .12, slide: .5 }, { name: 'Pounce', top: 37, ai: .97, assist: 0, slide: .34 }];
const TUNE = { accel: 17, steer: 1.55, driftSteer: 1.25, grass: .55, gravity: 19, glide: 11, sink: 7.5, flap: 6.2, flaps: 2, boost: 1.36, tiers: [.4, 1.05, 1.9], tierBoost: [.8, 1.35, 2.1] };
const TIER_COL = ['#f6ebda', '#ffd27a', '#ff9a6b', '#ff5fa2'];
const drop = '<path d="M32 6c14 18 19 27 19 35a19 19 0 0 1-38 0c0-8 5-17 19-35z" fill="#e8b04e"/><path d="M22 40a10 10 0 0 0 10 11" stroke="#f6ebda" stroke-width="4" fill="none" stroke-linecap="round"/>';
const nana = '<path d="M9 14c-1 27 16 42 40 38 6-1 8-7 3-9-15-3-24-13-26-30-1-7-16-7-17 1z" fill="#ff4fa0"/><path d="M17 17c1 15 9 25 21 28" stroke="#ffc2dd" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M11 11l2-8h8l3 7z" fill="#f6ebda"/>';
const flower = c => [0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="32" cy="15" rx="10" ry="13" fill="${c}" transform="rotate(${a} 32 32)"/>`).join('') + '<circle cx="32" cy="32" r="9" fill="#ffe08a"/>';
const mini = (s, x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})">${s}</g>`;
// how: what a tap does, shown beside the button
const ITEMS = {
  nectar: { name: 'Nectar', how: 'speed up', svg: drop },
  trio: { name: 'Nectar trio', how: 'speed up', svg: mini(drop, 0, 22, .55) + mini(drop, 29, 22, .55) + mini(drop, 15, 0, .55) },
  banana: { name: 'Pink banana', how: 'drop', svg: nana },
  bunch: { name: 'Banana bunch', how: 'drop', svg: mini(nana, -3, 24, .6) + mini(nana, 28, 24, .6) + mini(nana, 13, -2, .6) },
  flower: { name: 'Spinning flower', how: 'throw', svg: flower('#ff5fa2') },
  flowers: { name: 'Spinning flowers', how: 'throw', svg: mini(flower('#ff5fa2'), -1, 28, .55) + mini(flower('#ffb03a'), 30, 28, .55) + mini(flower('#b48cff'), 14, 0, .55) },
  moon: { name: 'Moon shield', how: 'block hits', svg: '<path d="M42 8a25 25 0 1 0 12 36A21 21 0 0 1 42 8z" fill="#f2c46d"/>' },
  feather: { name: 'Feather flight', how: 'fly', svg: '<path d="M10 56C10 30 26 9 56 7c0 26-12 42-37 40z" fill="#e0484f"/><path d="M8 58C18 40 30 27 45 18" stroke="#f6ebda" stroke-width="4" fill="none" stroke-linecap="round"/>' },
  bloom: { name: 'Night bloom', how: 'slow the leaders', svg: '<circle cx="32" cy="32" r="30" fill="#2b2350"/>' + mini(flower('#9c7be0'), 6, 6, .81) },
  comet: { name: 'Moon comet', how: 'smash through', svg: '<path d="M4 58L30 22l14 14z" fill="#f0a07c"/><path d="M12 60L34 28l8 8z" fill="#f6ebda"/><circle cx="42" cy="22" r="16" fill="#f2c46d"/><circle cx="37" cy="17" r="4" fill="#fff4d6"/>' }
};
// Who gets what: leaders get defence, the back of the pack gets ways to catch up.
const ODDS = [{ banana: 4, bunch: 1, moon: 3, flower: 2, nectar: 1, feather: 1 }, { banana: 1, bunch: 1, moon: 2, nectar: 2, trio: 1, flower: 2, flowers: 3, feather: 2 }, { nectar: 1, trio: 3, flower: 1, flowers: 4, feather: 3, bloom: 2, comet: 2 }];
const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0'), ord = n => ['st', 'nd', 'rd'][n - 1] || 'th';

let renderer, scene, cam, world, karts = [], me, mode = 'title', phase = 'grid', clock = 0, raceT = 0, count = 0, level = 1, bananas = [], pods = [], camPos = new T.Vector3(), camLook = new T.Vector3(), camYaw = 0, fov = 60, shown = {}, doneT = 0;
const input = { steer: 0, gas: 0, brake: 0, drift: false, item: false }, keys = {}, touch = { on: false, steer: 0, drift: false };

/* ---------- paint: flying drops and trails on the road ---------- */
const paint = { n: 260, i: 0, p: [] }, trail = { n: 420, i: 0 };
function buildPaint() {
  paint.m = new T.InstancedMesh(new T.SphereGeometry(.13, 6, 5), new T.MeshBasicMaterial(), paint.n); paint.m.frustumCulled = false; const M = new T.Matrix4().makeScale(0, 0, 0), c = new T.Color('#fff');
  for (let i = 0; i < paint.n; i++) { paint.p.push({ life: 0 }); paint.m.setMatrixAt(i, M); paint.m.setColorAt(i, c); } scene.add(paint.m);
  const g = new T.BufferGeometry(); trail.pos = new Float32Array(trail.n * 12); trail.col = new Float32Array(trail.n * 12); g.setAttribute('position', new T.BufferAttribute(trail.pos, 3)); g.setAttribute('color', new T.BufferAttribute(trail.col, 3)); const ix = []; for (let i = 0; i < trail.n; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); g.setIndex(ix);
  trail.m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, transparent: true, opacity: .8, depthWrite: false })); trail.m.frustumCulled = false; scene.add(trail.m);
}
function spray(x, y, z, col, n, sp = 3, vx = 0, vz = 0, size = 1) { for (let i = 0; i < n; i++) { const q = paint.p[paint.i], a = Math.random() * TAU; Object.assign(q, { x, y, z, vx: vx + Math.cos(a) * sp * Math.random(), vy: 1.5 + Math.random() * sp, vz: vz + Math.sin(a) * sp * Math.random(), life: .45 + Math.random() * .4, r: (.6 + Math.random()) * size }); paint.m.setColorAt(paint.i, new T.Color(col)); paint.i = (paint.i + 1) % paint.n; } paint.m.instanceColor.needsUpdate = true; }
function stepPaint(dt) { const M = new T.Matrix4(); paint.p.forEach((q, i) => { if (q.life > 0) { q.life -= dt; q.vy -= 13 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; } const s = Math.max(0, Math.min(1, q.life * 4)) * (q.r || 0) * smooth(3, 8, Math.hypot(q.x - cam.position.x, q.z - cam.position.z) || 0); M.makeScale(s, s, s); M.setPosition(q.x || 0, q.y || -50, q.z || 0); paint.m.setMatrixAt(i, M); }); paint.m.instanceMatrix.needsUpdate = true; }
function mark(k, col) {
  const c = new T.Color(col), sx = -Math.cos(k.vis), sz = Math.sin(k.vis), prev = k.mark, now = [-1, 1].map(w => { const x = k.x + sx * .95 * w - Math.sin(k.vis) * .9, z = k.z + sz * .95 * w - Math.cos(k.vis) * .9; return [x + sx * .17, z + sz * .17, x - sx * .17, z - sz * .17]; }); k.mark = now; if (!prev) return;
  for (let w = 0; w < 2; w++) { const a = prev[w], b = now[w], o = trail.i * 12, y = (x, z) => hill(x, z) + .1; trail.pos.set([a[0], y(a[0], a[1]), a[1], a[2], y(a[2], a[3]), a[3], b[0], y(b[0], b[1]), b[1], b[2], y(b[2], b[3]), b[3]], o); for (let q = 0; q < 4; q++) trail.col.set([c.r, c.g, c.b], o + q * 3); trail.i = (trail.i + 1) % trail.n; }
  trail.m.geometry.attributes.position.needsUpdate = trail.m.geometry.attributes.color.needsUpdate = true;
}

/* ---------- race set-up ---------- */
function reset() {
  raceT = 0; count = 0; phase = mode === 'title' ? 'grid' : 'count'; doneT = 0; shown = {}; bananas.concat(pods).forEach(o => scene.remove(o.m)); bananas = []; pods = [];
  trail.pos.fill(0); trail.m.geometry.attributes.position.needsUpdate = true; world.boxes.forEach(b => b.wait = 0);
  const grid = [1, 2, 3, 4, 5, 0]; // the cat starts last, so there is someone to catch
  grid.forEach((ri, g) => { const k = karts[ri], s = -8 - g * 4.6, lat = g % 2 ? 3.2 : -3.2, p = TRACK.at(s, lat);
    Object.assign(k, { prog: s, s: TRACK.wrap(s), lat, x: p.x, z: p.z, yaw: p.yaw, vis: p.yaw, y: hill(p.x, p.z), vy: 0, air: false, airT: 0, v: 0, steer: 0, drift: 0, charge: 0, tier: 0, boost: 0, spin: 0, safe: 0, shield: 0, item: null, itemT: 0, roll: 0, done: 0, mark: null, near: TRACK.near(p.x, p.z).i, pitch: 0, tilt: 0, slip: 0, seed: ri * 1.7, bias: [0, 1, .75, .3, .05, .55][ri], uses: 0, flaps: 0, comet: 0, tangle: 0, want: 0, float: 0, settle: 0, driftWas: false, wing: 0, maxLap: 0, wrong: 0, lapT: 0, bestLap: 1e9 }); place(k, 0); });
  hangRings(); rank(); const p = karts[0]; camYaw = p.yaw; camPos.set(0, -999, 0);
}
// Fly a pretend kart off each ramp at this speed and hang the rings where it goes.
function hangRings() {
  for (const r of TRACK.ramps) { const own = world.rings.filter(q => q.r === r), v = SPEEDS[level].top * 1.22; let s = r.s + r.len, p = TRACK.at(s), y = hill(p.x, p.z) + r.h, vy = Math.min(13, r.h * 1.35 / r.len * v), t = 0; const path = [];
    while (t < 5) { t += 1 / 60; vy = airV(vy, t, 1 / 60, true); y += vy / 60; s += v / 60; p = TRACK.at(s); if (y < hill(p.x, p.z) + 1.4) break; path.push([s, y]); }
    own.forEach((q, i) => { const [ps, py] = path[Math.floor(path.length * (own.length === 1 ? .45 : .22 + i * .25))], lat = [0, 2.4, -2.4][i], w = TRACK.at(ps, lat); q.s = TRACK.wrap(ps); q.lat = lat; q.y = py + 1; q.m.position.set(w.x, q.y, w.z); q.m.rotation.y = w.yaw; }); }
}
// vertical speed in the air: a quick rise, a long glide, then a gentle sink on open wings
function airV(vy, t, dt, wings) { const g = t < .25 || vy > 6 ? TUNE.gravity : vy > 0 ? TUNE.glide : wings ? TUNE.sink : TUNE.sink * 1.5; return Math.max(vy - g * dt, t < .25 ? -40 : wings ? -8.5 : -10); }
function rank() { [...karts].sort((a, b) => (a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.prog - a.prog)).forEach((k, i) => k.pos = i + 1); }

/* ---------- things that happen to a kart ---------- */
function boost(k, t) { if (k.boost < .1 && k === me) SOUND.play('boost'); k.boost = Math.max(k.boost, t); }
// what: how to tell the player, if it is the cat that gets hit
function hit(k, col, what) {
  if (k.spin > 0 || k.safe > 0 || k.comet > 0) return false;
  if (k.shield > 0 || orbiting(k)) { const f = !(k.shield > 0); if (f) spendFlower(k); else k.shield = 0; k.safe = .8; if (k === me) { SOUND.play('shield'); call(f ? 'Your flower blocked it' : 'Your shield blocked it', 1); } return false; }
  k.spin = 1.05; k.safe = 2.4; k.boost = 0; k.drift = 0; k.charge = 0; spray(k.x, k.y + 1, k.z, col, 26, 6); if (k === me) { SOUND.play('hit'); if (what) call(what, 1); } return true;
}
/* pink bananas: they stand on the road and face the karts, with a ring underneath so they read from far away */
const PINK = '#ff4fa0', FLOWER_COLS = ['#ff5fa2', '#ffb03a', '#b48cff']; let bananaKit; const flowerGeos = {};
// join coloured shapes into one mesh: [geometry, colour, matrix]
function merged(parts) {
  const pos = [], nor = [], col = [], c = new T.Color();
  for (const [geo, color, m] of parts) { const g = geo.index ? geo.toNonIndexed() : geo.clone(); if (m) g.applyMatrix4(m); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); c.set(color); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); return g;
}
function makeBanana() {
  if (!bananaKit) {
    // a crescent, thick in the middle and thin at both ends; fat is the extra width of the cream outline
    const body = fat => { const N = 18, K = 9, R = 1.15, at = (i, j) => { const u = i / N, a = Math.PI * (1.12 + u * .8), r = .1 + .29 * Math.sin(Math.PI * clamp(u * .9 + .05, 0, 1)) ** .7 + fat, b = j / K * TAU, q = R + Math.cos(b) * r; return [Math.cos(a) * q, Math.sin(a) * q + 1.65, Math.sin(b) * r]; }, p = []; for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) p.push(...at(i, j), ...at(i + 1, j), ...at(i, j + 1), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j + 1)); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g; };
    const end = (a, l, r) => new T.Matrix4().compose(new T.Vector3(Math.cos(a) * 1.15, Math.sin(a) * 1.15 + 1.65, 0), new T.Quaternion().setFromEuler(new T.Euler(0, 0, a)), new T.Vector3(r, l, r));
    const ring = canvasTex(128, 128, g => { g.fillStyle = 'rgba(60,8,36,.55)'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.strokeStyle = PINK; g.lineWidth = 9; g.stroke(); });
    bananaKit = { skin: merged([[body(0), PINK], [G.cyl, '#54171e', end(Math.PI * 1.1, .5, .13)], [G.ball, '#54171e', end(Math.PI * 1.93, .13, .13)]]), rim: body(.1), mat: new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x7a1c48 }), rimMat: new T.MeshBasicMaterial({ color: 0xfff1e0, side: T.BackSide }), ringGeo: new T.PlaneGeometry(3, 3).rotateX(-Math.PI / 2), ringMat: new T.MeshBasicMaterial({ map: ring, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }) };
  }
  const b = bananaKit, m = new T.Group(), up = new T.Group(); up.add(new T.Mesh(b.skin, b.mat), new T.Mesh(b.rim, b.rimMat)); m.add(up, new T.Mesh(b.ringGeo, b.ringMat)); m.up_ = up; return m;
}
function dropBanana(k) {
  const s = k.prog - 3.6, p = TRACK.at(s, k.lat), m = makeBanana(); m.position.set(p.x, groundY(p.x, p.z, s) + .16, p.z); m.rotation.y = p.yaw + Math.PI; m.scale.setScalar(.01); scene.add(m);
  bananas.push({ m, x: p.x, z: p.z, s: TRACK.wrap(s), lat: k.lat, from: k, t: 0, r: 1.7 }); if (bananas.length > 12) scene.remove(bananas.shift().m);
}
/* spinning flowers: they circle the kart until thrown, knock over anyone they touch and stop one hit each */
const flowerMat = () => mats.flower ||= new T.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a2030 });
function flowerMesh(col) {
  const M = (x, y, z, sx, sy, sz, r = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, 0, r)), new T.Vector3(sx, sy, sz));
  flowerGeos[col] ||= merged([...[0, 1, 2, 3, 4, 5].map(i => { const a = i / 6 * TAU; return [G.ball, i % 2 ? col : new T.Color(col).lerp(new T.Color('#fff'), .28), M(Math.cos(a) * .46, Math.sin(a) * .46, 0, .36, .25, .13, a)]; }), [G.ball, '#fff0b8', M(0, 0, .06, .25, .25, .18)]]);
  return new T.Mesh(flowerGeos[col], flowerMat());
}
const orbiting = k => (k.item === 'flowers' || k.item === 'flower') && k.roll <= 0 ? k.uses : 0;
function spendFlower(k) { if (--k.uses <= 0) k.item = null; spray(k.x, k.y + 1.2, k.z, '#ff8fc0', 12, 4, Math.sin(k.yaw) * k.v * .7, Math.cos(k.yaw) * k.v * .7); }
function placeFlowers(k) {
  const n = orbiting(k); k.ringOf ||= FLOWER_COLS.map(c => { const m = flowerMesh(c); m.visible = false; scene.add(m); return m; });
  k.ringOf.forEach((m, i) => { m.visible = i < n && k.model.root.visible; if (!m.visible) return; const a = clock * 3.6 + i / n * TAU; m.position.set(k.x + Math.cos(a) * 2.25, k.y + 1 + Math.sin(clock * 5 + i) * .08, k.z + Math.sin(a) * 2.25); m.rotation.set(-2.2, k.yaw, clock * 7, 'YXZ'); });
}
function throwFlower(k, col, target) { const m = flowerMesh(col); m.scale.setScalar(1.15); scene.add(m); pods.push({ m, col, prog: k.prog + 2.5, lat: k.lat, from: k, t: 0, target, aim: clamp(k.lat, -7, 7) }); }
function useItem(k) {
  const it = k.item; if (!it || k.roll > 0 || k.spin > 0 || k.comet > 0) return false; const say = (n, t) => { if (k === me) { SOUND.play(n); if (t) call(t, 1); } }, left = k.uses; if (--k.uses <= 0) k.item = null; else k.itemT = 1.3;
  if (it === 'nectar') boost(k, 1.5);
  if (it === 'trio') { k.boost = 0; boost(k, 1.15); }
  if (it === 'moon') { k.shield = 9; say('shield', 'Shield up'); }
  if (it === 'banana' || it === 'bunch') { dropBanana(k); say('drop', 'Banana dropped'); }
  // the cat's flowers all chase the next kart ahead; only a rival's single one does
  if (it === 'flower' || it === 'flowers') { throwFlower(k, FLOWER_COLS[left - 1], k === me || it === 'flower' ? karts.filter(o => o !== k && !o.done && o.prog > k.prog).sort((a, b) => a.prog - b.prog)[0] : null); say('throw'); }
  if (it === 'feather') { k.drift = 0; k.air = true; k.airT = .26; k.y += .1; k.vy = 9.5; k.flaps = TUNE.flaps; k.v = Math.max(k.v, SPEEDS[level].top * .8); boost(k, 1.8); spray(k.x, k.y + 1, k.z, '#ff5f66', 24, 5); say('jump'); }
  if (it === 'bloom') { say('bloom', 'Everyone ahead slows'); for (const o of karts) if (o !== k && !o.done && o.prog > k.prog && !o.comet) { if (o.shield) { o.shield = 0; continue; } o.tangle = o === me ? 1.8 : 2.6; o.boost = 0; if (o === me) { call('Night bloom', 1); SOUND.play('bloom'); } } }
  if (it === 'comet') { k.comet = 4.4; k.drift = 0; k.tangle = 0; say('comet', 'Moon comet'); }
  return true;
}
function giveItem(k) { const w = { ...ODDS[k.pos === 1 ? 0 : k.pos < 4 ? 1 : 2] }; if (k.pos < 5 || k.prog < TRACK.L * .3) delete w.comet; let r = Math.random() * Object.values(w).reduce((a, b) => a + b); for (const n in w) if ((r -= w[n]) <= 0) { k.item = n; break; } k.uses = ['trio', 'bunch', 'flowers'].includes(k.item) ? 3 : 1; k.roll = 1; k.itemT = 2 + Math.random() * 5; if (k === me) SOUND.play('box'); }

/* ---------- driving ---------- */
function drive(k, dt, c) { // a kart steered by hand
  const top = SPEEDS[level].top, off = Math.abs(k.lat) > TRACK.half + 1.2 && !k.air;
  let max = top * (k.boost > 0 ? TUNE.boost : off ? (k.drift ? .82 : TUNE.grass) : 1) * (k.tangle > 0 ? .62 : 1) * (!k.air && wet(k.x, k.z) ? .8 : 1), a = 0;
  if (k.spin > 0) { k.v *= Math.exp(-2.6 * dt); } else {
    if (c.gas) a = TUNE.accel * Math.max(-1.6, 1 - k.v / max) * (k.boost > 0 ? 3 : 1.25); else a = -7 * Math.sign(k.v) * Math.min(1, Math.abs(k.v));
    if (c.brake) a = k.v > .5 ? -30 : -9 * (1 + k.v / 8); if (off && k.v > max) a -= 16; k.v += a * dt;
  }
  k.steer = lerp(k.steer, c.steer, 1 - Math.exp(-11 * dt)); const grip = clamp(k.v / 9, -1, 1) * (1 - .22 * clamp(k.v / top - .5, 0, 1));
  const ahead = TRACK.at(k.prog + 7 + k.v * .3), err = clamp(angDiff(Math.atan2(ahead.x - k.x, ahead.z - k.z), k.yaw), -1, 1), press = c.drift && !k.driftWas; k.driftWas = c.drift;
  // in the air the drift button beats the wings
  if (press && k.air && !k.drift && k.airT > .2 && k.flaps > 0 && k.spin <= 0) { k.flaps--; k.vy = Math.max(k.vy, 0) * .4 + TUNE.flap; k.beat = .4; SOUND.play('flap'); for (const w of [-1, 1]) spray(k.x - Math.cos(k.vis) * w * 1.8, k.y + 1.8, k.z + Math.sin(k.vis) * w * 1.8, w > 0 ? '#ffd27a' : '#ff5f66', 9, 3, Math.sin(k.yaw) * k.v * .7, Math.cos(k.yaw) * k.v * .7, .8); }
  // drift: hold the button and lean either way. The slide follows the road, so you only trim it; let go for a boost.
  if (c.drift && !k.drift && !k.air && k.v > top * .3 && Math.abs(c.steer) > .12 && k.spin <= 0) { k.drift = Math.sign(c.steer); k.charge = 0; k.tier = 0; k.vy = 1.9; k.air = true; k.airT = 0; k.y += .03; }
  let turn = k.steer * TUNE.steer * grip;
  if (k.drift) {
    if (!c.drift || k.v < top * .22 || k.spin > 0) endDrift(k);
    else { const into = k.steer * k.drift; turn = lerp(k.drift * TUNE.driftSteer * (.72 + .62 * into), -err * 3 + k.steer * .35, SPEEDS[level].slide); k.charge += dt * (.85 + .35 * Math.max(0, into)); const t = TUNE.tiers.filter(q => k.charge > q).length; if (t > k.tier) { k.tier = t; SOUND.play('tier'); } }
  }
  const help = SPEEDS[level].assist + (touch.on ? .15 : 0);
  if (help && k.spin <= 0 && k.v > 5 && !k.drift) turn -= err * help * 1.9;
  if (k.settle > 0) { k.settle -= dt; turn -= err * 2.2; } // straighten up after a drift
  if (k.air && !k.drift) turn *= .6; if (k.spin <= 0) k.yaw -= turn * dt;
  k.slip = lerp(k.slip, k.drift ? -k.drift * .42 : -k.steer * .1, 1 - Math.exp(-7 * dt)); k.vis = k.yaw + k.slip;
  k.x += Math.sin(k.yaw) * k.v * dt; k.z += Math.cos(k.yaw) * k.v * dt; locate(k);
  if (Math.abs(k.lat) > TRACK.wall) { // garden edge: slide along it
    const side = Math.sign(k.lat), p = TRACK.at(k.s, side * TRACK.wall), into = Math.sin(angDiff(p.yaw, k.yaw)) * side; k.x = p.x; k.z = p.z; k.lat = side * TRACK.wall;
    if (into > 0 && k.v > 0) { if (into > .22 && k.v > 8) { SOUND.play('bump'); k.v *= 1 - .55 * into; } k.yaw += angDiff(p.yaw, k.yaw) * Math.min(1, 9 * dt); }
  }
}
function endDrift(k) { if (k.tier && k.spin <= 0) boost(k, TUNE.tierBoost[k.tier - 1]); k.drift = 0; k.tier = 0; k.charge = 0; k.settle = .35; k.mark = null; }
function locate(k) { const n = TRACK.near(k.x, k.z, k.near); k.near = n.i; let d = n.s - k.s; if (d > TRACK.L / 2) d -= TRACK.L; if (d < -TRACK.L / 2) d += TRACK.L; k.prog += d; k.s = n.s; k.lat = n.lat; }
function auto(k, dt) { // a rival: follows the track, leans into corners, dodges paint, stays loosely in touch with the cat
  const S = SPEEDS[level], look = TRACK.at(k.prog + 14).curv, far = TRACK.at(k.prog + 30).curv, gap = k === me ? 0 : clamp((me.prog - k.prog) / 90, -1, 1);
  let max = S.top * (S.ai + k.bias * .055 + (gap > 0 ? .09 : .07) * gap) * (k.boost > 0 ? TUNE.boost : 1); max = Math.min(max, Math.max(16, .95 / Math.max(Math.abs(look), Math.abs(far), .001) ** .98 * (1 + level * .1))); if (k.tangle > 0) max *= .62; if (k.comet > 0) max = S.top * 1.62;
  if (k.spin > 0) k.v *= Math.exp(-2.6 * dt); else k.v += clamp(max - k.v, -20 * dt, TUNE.accel * 1.15 * Math.max(.15, 1 - k.v / (max + 2)) * (k.boost > 0 || k.comet > 0 ? 3 : 1) * dt);
  let want = clamp(-look * 170, -4.6, 4.6) + Math.sin(raceT * .37 + k.seed * 3) * 2.6; // inside line plus a wander
  if (!k.item && k.bias > .2) for (const b of TRACK.boxes) { const d = TRACK.wrap(b - k.s); if (d < 45) want = [-5.4, -1.8, 1.8, 5.4][Math.floor(k.seed * 7) % 4]; }
  for (const p of bananas) { const d = TRACK.wrap(p.s - k.s); if (d < 22 && Math.abs(p.lat - k.lat) < 2.6 && k.seed % 1 > .2) want = p.lat + (k.lat > p.lat ? 4 : -4); }
  for (const o of karts) if (o !== k) { const d = o.prog - k.prog; if (d > 0 && d < 9 && Math.abs(o.lat - k.lat) < 2.3 && o.v < k.v + 1) want = o.lat + (o.lat > 0 ? -3.6 : 3.6); }
  const dl = clamp((clamp(want, -6.6, 6.6) - k.lat) * 1.5, -6, 6) * Math.min(1, k.v / 12) * (k.spin > 0 ? 0 : 1); k.lat += dl * dt; k.prog += k.v * dt * (1 / (1 - clamp(-TRACK.at(k.prog).curv * k.lat, -.4, .4))); k.s = TRACK.wrap(k.prog);
  const p = TRACK.at(k.prog, k.lat); k.x = p.x; k.z = p.z; k.near = Math.round(k.s / TRACK.ds) % TRACK.N; k.steer = lerp(k.steer, clamp(-look * 26 + dl * .06, -1, 1), 1 - Math.exp(-6 * dt)); k.yaw = p.yaw - Math.atan2(dl, Math.max(6, k.v)) * .8; k.slip = lerp(k.slip, -k.steer * .3 * (Math.abs(look) > .018), 1 - Math.exp(-5 * dt)); k.vis = k.yaw + k.slip;
  if (k.item && k.roll <= 0 && !k.done && (k.itemT -= dt) < 0) useItem(k);
}
function fly(k, dt) { // height: ground, hops, the ramps and gliding on the cat's wings
  const gy = groundY(k.x, k.z, k.s);
  if (!k.air) { const fall = k.y - gy; if (fall > .4 && k.v > 8) { if (k.drift) endDrift(k); k.air = true; k.airT = 0; k.flaps = TUNE.flaps; k.vy = clamp(k.climb || 0, 0, 13); if (k === me && !k.done && k.vy > 4) { SOUND.play('jump'); if (!me.told && !touch.on) { me.told = 1; call('Space to flap', 1); } } } else { if (dt) k.climb = lerp(k.climb || 0, (gy - k.y) / dt, .35); k.y = gy; k.vy = 0; } }
  if (k.air) {
    k.airT += dt; k.vy = k.drift ? k.vy - TUNE.gravity * dt : airV(k.vy, k.airT, dt, k === me); k.y += k.vy * dt;
    if (k === me && k.airT > .35 && !k.drift && Math.random() < .7) for (const w of [-1, 1]) spray(k.x - Math.cos(k.vis) * w * 2.2, k.y + 2, k.z + Math.sin(k.vis) * w * 2.2, w > 0 ? '#ffd27a' : '#ff8f7a', 1, .5, 0, 0, .55); // gold off the wingtips
    for (const q of world.rings) if (Math.abs(angS(k.s - q.s)) < 1.6 && Math.hypot(k.lat - q.lat, k.y + 1 - q.y) < 3.5) { if (k === me && k.ring !== q) { SOUND.play('ring'); spray(k.x, k.y + 1, k.z, '#ffcf6b', 14, 5, Math.sin(k.yaw) * k.v, Math.cos(k.yaw) * k.v); k.ring = q; } boost(k, 1); }
    if (k.y <= gy) { k.y = gy; k.climb = 0; if (k.airT > .7) { boost(k, .7); spray(k.x, k.y + .2, k.z, '#ffd27a', 16, 4); } k.air = false; k.airT = 0; k.ring = null; }
  }
  if (!k.air && wet(k.x, k.z) && Math.random() < .5) spray(k.x, k.y + .8, k.z, '#8fe0d6', 2, 4, 0, 0, .8);
}
function place(k, dt) { // put the model where the physics says
  const m = k.model, f = Math.sin(k.vis), c = Math.cos(k.vis), h = (a, b) => groundY(k.x + f * a - c * b, k.z + c * a + f * b, k.s + a * Math.cos(angDiff(k.vis, TRACK.at(k.s).yaw)));
  const e = 1 - Math.exp(-(k.air ? 3 : 14) * dt || -99); let pitch = 0, roll = 0; if (!k.air) { const lip = TRACK.ramps.some(r => Math.abs(angS(k.s - r.s - r.len)) < 1.3); pitch = lip ? k.pitch : -Math.atan2(h(1.1, 0) - h(-1.1, 0), 2.2); roll = Math.atan2(h(0, -1) - h(0, 1), 2); } else pitch = -k.vy * .025;
  k.pitch = lerp(k.pitch, pitch, e); k.tilt = lerp(k.tilt, roll, e); m.root.position.set(k.x, k.y + .08, k.z); m.root.rotation.set(k.pitch, k.vis + (k.spin > 0 ? (1.05 - k.spin) / 1.05 * TAU * 2 : 0), k.tilt, 'YXZ');
  m.body.rotation.z = lerp(m.body.rotation.z, k.steer * .06 + k.drift * .1, 1 - Math.exp(-8 * dt)); m.an.rotation.z = lerp(m.an.rotation.z, k.steer * .16 + k.drift * .12, 1 - Math.exp(-8 * dt)); m.head.rotation.y = lerp(m.head.rotation.y, -k.steer * .45 + k.drift * -.2, 1 - Math.exp(-8 * dt)); m.hoop.rotation.y = -k.steer * .7;
  m.body.position.y = k.v > 2 && !k.air && !still ? Math.abs(Math.sin(clock * 21 + k.seed)) * .025 * (Math.abs(k.lat) > TRACK.half + 1.2 ? 4 : 1) : 0;
  m.wheels.forEach((w, i) => { w.spin.rotation.x += k.v * dt / .42; if (i < 2) w.w.rotation.y = -k.steer * .42; });
  const aloft = k.air && !k.drift && k.airT > .15; k.beat = Math.max(0, (k.beat || 0) - dt);
  if (m.wings.length) { // folded on the road, half open on a boost, spread wide in flight
    const open = aloft ? 1.5 : k.boost > 0 || k.comet > 0 ? .6 : mode === 'title' ? .55 + .2 * Math.sin(clock * 1.6) : 0, flap = k.beat > 0 ? Math.sin((.4 - k.beat) / .4 * TAU) * .75 : aloft ? Math.sin(clock * 5.5) * .16 : Math.sin(clock * 3) * .04;
    k.wing = lerp(k.wing || 0, open, 1 - Math.exp(-9 * (dt || .1))); const o = Math.min(1, k.wing); m.wings.forEach(w => { const x = Math.sign(w.scale.x), z = 1 + k.wing * .62; w.rotation.set(0, x * (1.0 - o * .85), x * (.35 - o * .85 + flap)); w.scale.set(x * z, z, 1); }); m.tail.rotation.set(aloft ? -.5 : 0, Math.sin(clock * 2.2) * .16 + k.steer * .4, Math.sin(clock * 1.7) * .05);
  } else { k.wing = lerp(k.wing || 0, aloft && k.airT > .3 ? 1 : 0, 1 - Math.exp(-10 * dt)); m.glider.visible = k.wing > .05; m.glider.scale.setScalar(Math.max(.01, k.wing)); m.glider.rotation.z = Math.sin(clock * 3 + k.seed) * .12; }
  m.ears.forEach((q, i) => q.rotation.x = -.15 - k.v * .012 + Math.sin(clock * 9 + i) * .03);
  const gl = k.comet > 0 ? 1 : 0; m.shield.visible = gl ? k.comet > .8 || Math.sin(clock * 24) > 0 : k.shield > 0 && (k.shield > 2 || Math.sin(clock * 20) > 0); m.shield.material.opacity = gl ? .42 : .17; m.shield.material.color.set(gl ? 0xffb93d : 0xffdf9a);
  const gy = groundY(k.x, k.z, k.s), sc = clamp(1 - (k.y - gy) * .1, .45, 1); m.shadow.position.set(k.x, gy + .15, k.z); m.shadow.rotation.set(k.air ? 0 : k.pitch, k.vis, k.air ? 0 : k.tilt, 'YXZ'); m.shadow.scale.set(sc, 1, sc);
}

/* ---------- one step of the race ---------- */
function step(dt) {
  clock += dt;
  if (phase === 'count') { const was = Math.ceil(3.6 - count); count += dt; const now = Math.ceil(3.6 - count); if (now !== was && now > 0 && now < 4) { call(now); SOUND.play('beep'); } if (input.gas && me.revAt == null) me.revAt = count; if (!input.gas) me.revAt = null; if (count >= 3.6) { phase = 'race'; call('Go!'); SOUND.play('go'); SOUND.music(true); if (!touch.on && me.revAt != null && 3.6 - me.revAt < .75) boost(me, 1.1); me.revAt = null; } }
  if (phase === 'race') {
    raceT += dt;
    for (const k of karts) {
      for (const q of ['boost', 'spin', 'safe', 'shield', 'tangle', 'comet', 'want']) k[q] = Math.max(0, k[q] - dt);
      if (k.roll > 0) k.roll -= dt;
      k === me && !k.done && !k.comet ? drive(k, dt, input) : auto(k, dt); fly(k, dt);
      if (!k.air && rampAt(k.s)) boost(k, .5);
      if (orbiting(k)) for (const o of karts) if (o !== k && orbiting(k) && !(o.safe > 0 || o.spin > 0 || o.comet > 0) && Math.hypot(o.x - k.x, o.z - k.z) < 3 && Math.abs(o.y - k.y) < 1.6) { if (hit(o, '#ff8fc0', 'Bumped by a spinning flower') && k === me) call('Got ' + o.r.name, 1); spendFlower(k); }
      if (k.tangle > 0 && Math.random() < .5) spray(k.x, k.y + 1.6, k.z, Math.random() < .5 ? '#9c7be0' : '#d6447c', 1, 3, Math.sin(k.yaw) * k.v * .8, Math.cos(k.yaw) * k.v * .8, .8);
      if (k.comet > 0) { spray(k.x - Math.sin(k.yaw) * 1.6, k.y + 1, k.z - Math.cos(k.yaw) * 1.6, Math.random() < .5 ? '#ffd27a' : '#fff1d8', 2, 3, 0, 0, 1); for (const o of karts) if (o !== k && Math.hypot(o.x - k.x, o.z - k.z) < 3 && Math.abs(o.y - k.y) < 3 && hit(o, '#ffd27a') && k === me) call('Got ' + o.r.name, 1); }
      if (!k.air) for (const [s, l] of TRACK.pads) { const d = TRACK.wrap(k.s - s); if (d < 7 && Math.abs(k.lat - l) < 2.7) boost(k, .85); }
      for (const b of world.boxes) if (b.wait <= 0 && !k.done && Math.abs(angS(k.s - b.s)) < 1.9 && Math.abs(k.lat - b.l) < 1.8 && k.y - b.y < 1) { b.wait = 4; spray(b.m.position.x, b.y, b.m.position.z, ['#ffd27a', '#ff7fae', '#fff1d8'][Math.floor(b.l + 9) % 3], 14, 5); if (!k.item) giveItem(k); }
      const lap1 = Math.floor(k.prog / TRACK.L); // compared with the furthest lap so far, so a nudge over the line still counts
      if (lap1 > k.maxLap) { k.maxLap = lap1; if (lap1 > 0) { k.bestLap = Math.min(k.bestLap, raceT - k.lapT); } k.lapT = raceT; if (lap1 >= TRACK.laps && !k.done) { k.done = raceT; if (k === me) finish(); } else if (k === me && lap1 > 0) { call(lap1 === TRACK.laps - 1 ? 'Last lap' : 'Lap ' + (lap1 + 1), 1); SOUND.play('lap'); } }
      if (k.drift && !k.air && k === me) { const c = TIER_COL[k.tier]; mark(k, c); if (Math.random() < .6) for (const w of [-1, 1]) spray(k.x - Math.cos(k.vis) * w - Math.sin(k.vis), k.y + .2, k.z + Math.sin(k.vis) * w - Math.cos(k.vis), c, 1, 2.5, Math.sin(k.yaw) * k.v * .6, Math.cos(k.yaw) * k.v * .6, .6); } else k.mark = null;
      if (k.boost > 0 && Math.random() < 30 * dt) spray(k.x - Math.sin(k.vis) * 1.9, k.y + 1, k.z - Math.cos(k.vis) * 1.9, ['#ffd27a', '#ff9a6b', '#ff5fa2'][Math.floor(Math.random() * 3)], 2, 1.6, Math.sin(k.yaw) * k.v * .75, Math.cos(k.yaw) * k.v * .75, .6);
    }
    // karts nudge each other
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) { const a = karts[i], b = karts[j]; if (a.comet || b.comet) continue; const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d < 2.3 && d > .01 && Math.abs(a.y - b.y) < 1.4) { const o = (2.3 - d) / 2; for (const [k, q] of [[a, -1], [b, 1]]) { if (k === me && !k.done) { k.x += dx / d * o * q; k.z += dz / d * o * q; locate(k); } else { const t = TRACK.at(k.s); k.lat = clamp(k.lat + (-dx * Math.cos(t.yaw) + dz * Math.sin(t.yaw)) / d * o * q * 1.4, -7.4, 7.4); } } const f = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw) > 0 ? a : b; if (f.v > 6) f.v -= 5 * dt; if ((a === me || b === me) && clock - (me.bumpT || -9) > .4) { SOUND.play('bump'); me.bumpT = clock; } } }
    for (const p of [...bananas]) { p.t += dt; let gone = p.t > 45; const far = Math.hypot(p.x - cam.position.x, p.z - cam.position.z); p.m.scale.setScalar(Math.min(1, p.t * 5 + .01) * (1 + .7 * smooth(25, 90, far))); p.m.up_.rotation.set(0, still ? 0 : Math.sin(p.t * 2.4) * .45, still ? 0 : Math.sin(p.t * 4) * .07); for (const k of karts) if ((k !== p.from || p.t > 1.2) && !k.air && Math.hypot(k.x - p.x, k.z - p.z) < p.r) { if (hit(k, PINK, 'Slipped on a banana') && p.from === me && k !== me) call(k.r.name + ' slipped', 1); gone = true; break; } if (gone) { scene.remove(p.m); bananas = bananas.filter(q => q !== p); } }
    for (const p of [...pods]) { p.t += dt; p.prog += SPEEDS[level].top * 1.75 * dt; if (p.target && p.target.prog - p.prog < 45) p.lat = lerp(p.lat, p.target.lat, 1 - Math.exp(-6 * dt)); else p.lat = lerp(p.lat, p.aim, 1 - Math.exp(-3 * dt)); const w = TRACK.at(p.prog, p.lat); p.m.position.set(w.x, groundY(w.x, w.z, p.prog) + .9 + Math.sin(p.t * 9) * .15, w.z); p.m.rotation.set(-2.2, w.yaw, p.t * 14, 'YXZ'); let gone = p.t > 5; const peel = bananas.find(q => Math.hypot(q.x - w.x, q.z - w.z) < 1.8); if (peel) { spray(peel.x, p.m.position.y, peel.z, PINK, 16, 4); scene.remove(peel.m); bananas = bananas.filter(q => q !== peel); gone = true; } for (const k of karts) if (k !== p.from && Math.abs(k.prog - p.prog) < 2 && Math.abs(k.lat - p.lat) < 1.8 && k.y < p.m.position.y + 1.3) { if (hit(k, p.col, 'Hit by a flower') && p.from === me) call('Got ' + k.r.name, 1); gone = true; } if (gone) { scene.remove(p.m); pods = pods.filter(q => q !== p); } }
    rank(); if (input.item) { if (me.item) me.want = 1.2; else if (!me.done && clock - (me.hintT || -9) > 3) { me.hintT = clock; call('Drive through a glowing cube', 1); } } if (me.want > 0 && useItem(me)) { me.want = 0; popItem(); } // a tap while the item is still spinning counts
    if (me.done && raceT - me.done > 2.6 && mode === 'race') results();
    const back = Math.cos(angDiff(me.yaw, TRACK.at(me.s).yaw)); me.wrong = back < -.3 && me.v > 4 ? me.wrong + dt : 0; if (me.wrong > 1) { call('Turn around', 1); me.wrong = -1; }
  }
  input.item = false; for (const k of karts) { place(k, dt); placeFlowers(k); } stepPaint(dt); world.update(clock, dt, cam); me.camp = world.mood(me.s, clock, dt, cam); camera(dt);
  for (const k of karts) if (k !== me) k.model.root.visible = k.model.shadow.visible = mode === 'title' || Math.hypot(k.x - cam.position.x, k.z - cam.position.z) > (cam.aspect < 1 ? 5.4 : 4.2); // never block the view of the cat
}
const angS = d => { d = TRACK.wrap(d); return d > TRACK.L / 2 ? d - TRACK.L : d; };

function camera(dt) {
  const tall = cam.aspect < 1, k = me;
  if (mode === 'title') { const a = k.yaw + .62 + Math.sin(clock * .22) * .22, d = tall ? 7.4 : 6.4, side = tall ? 0 : 1.75, x = k.x + Math.sin(a) * d, z = k.z + Math.cos(a) * d; cam.position.set(x, Math.max(k.y + 1.9, hill(x, z) + 1), z); cam.lookAt(k.x - Math.cos(a) * side, k.y + (tall ? .1 : 1.35), k.z + Math.sin(a) * side); cam.fov = tall ? 52 : 44; cam.updateProjectionMatrix(); return; }
  const orbit = k.done ? Math.min(2.7, (raceT - k.done) * .9) : 0, intro = phase === 'count' ? (1 - smooth(0, 2.4, count)) * 2.4 : 0;
  camYaw += angDiff(k.yaw + k.slip * .35, camYaw) * (1 - Math.exp(-(k.air ? 4 : 7.5) * dt)); const a = camYaw + (still ? 0 : orbit + intro), d = (tall ? 8.4 : 7) + (k.boost > 0 && !still ? .7 : 0) + (k.fly = lerp(k.fly || 0, k.air && !k.drift && k.airT > .3 ? 1 : 0, 1 - Math.exp(-3 * dt))) * 1.1, x = k.x - Math.sin(a) * d, z = k.z - Math.cos(a) * d, y = Math.max(k.y + (tall ? 4.1 : 3.25) - k.fly * 1.3, hill(x, z) + 1.4);
  if (camPos.y < -900) camPos.set(x, y, z); const e = 1 - Math.exp(-9 * dt); camPos.x = x; camPos.z = z; camPos.y = lerp(camPos.y, y, e); cam.position.copy(camPos);
  const tight = orbit + intro > .3; cam.lookAt(k.x + Math.sin(a) * (tight ? 0 : 5), k.y + 1.35, k.z + Math.cos(a) * (tight ? 0 : 5)); const f = (tall ? 74 : 62) + (still ? 0 : (k.boost > 0 ? 11 : 0) + 5 * clamp(k.v / 34, 0, 1)); fov = lerp(fov, f, 1 - Math.exp(-5 * dt)); cam.fov = fov; cam.updateProjectionMatrix();
}

/* ---------- screens ---------- */
function setMode(m) { mode = document.body.dataset.mode = m; }
function call(t, small) { const c = $('call'); c.textContent = t; c.className = ''; void c.offsetWidth; c.className = 'on' + (small ? ' small' : ''); }
const set = (k, v, f) => { if (shown[k] !== v) { shown[k] = v; f(v); } };
let mapBg;
function popItem() { const c = $('item').classList; c.remove('used'); void $('item').offsetWidth; c.add('used'); }
function hud() {
  set('pos', me.pos, v => $('place').innerHTML = `<b>${v}</b><sup>${ord(v)}</sup>`); set('lap', clamp(Math.floor(me.prog / TRACK.L) + 1, 1, TRACK.laps), v => $('lap').textContent = `Lap ${v} of ${TRACK.laps}`); set('time', fmt(me.done || raceT), v => $('time').textContent = v);
  const names = Object.keys(ITEMS), on = me.item && me.roll <= 0, it = me.item ? (on ? me.item : names[Math.floor(clock * 14) % names.length]) : '';
  set('item', it + on + me.uses, () => { $('item').firstChild.innerHTML = it ? ITEMS[it].svg : ''; const n = $('item').lastChild; n.innerHTML = on ? `<b>${ITEMS[it].name}${me.uses > 1 ? ' x' + me.uses : ''}</b>${touch.on ? 'Tap' : 'E'} to ${ITEMS[it].how}` : ''; $('item').classList.toggle('ready', !!on); });
  const fl = me.air && !me.drift && me.airT > .2; set('charge', me.drift ? 'd' + me.tier : fl ? 'f' + me.flaps : '', v => { $('charge').className = v ? v[0] + ' on' : ''; $('charge').dataset.n = v[1] || 0; $('drift').textContent = fl ? 'Flap' : 'Drift'; });
  const pl = me.prog < 0 ? -1 : PLACES.findLastIndex(p => me.s >= p[0]); set('place', pl, v => v >= 0 && !me.done && place_(PLACES[v]));
  $('speedo').firstChild.style.transform = `scaleX(${clamp(me.v / (SPEEDS[level].top * TUNE.boost), 0, 1)})`;
  const c = $('map').getContext('2d'), mx = Math.max(...TRACK.x), nx = Math.min(...TRACK.x), mz = Math.max(...TRACK.z), nz = Math.min(...TRACK.z), sc = shown.sc ||= Math.min(270 / (mx - nx), 230 / (mz - nz)), X = x => 150 + (x - (mx + nx) / 2) * sc, Z = z => 130 + (z - (mz + nz) / 2) * sc; if (!mapBg) { mapBg = document.createElement('canvas'); mapBg.width = 300; mapBg.height = 260; const g = mapBg.getContext('2d'); g.lineJoin = 'round'; for (const [w, s] of [[17, '#10201d'], [10, '#f6ebda']]) { g.lineWidth = w; g.strokeStyle = s; g.beginPath(); for (let i = 0; i <= TRACK.N; i += 6) g.lineTo(X(TRACK.x[i % TRACK.N]), Z(TRACK.z[i % TRACK.N])); g.closePath(); g.stroke(); } g.fillStyle = '#d6447c'; g.fillRect(X(TRACK.x[0]) - 3, Z(TRACK.z[0]) - 10, 6, 20); }
  c.clearRect(0, 0, 300, 260); c.drawImage(mapBg, 0, 0); for (const k of [...karts].reverse()) { c.beginPath(); c.arc(X(k.x), Z(k.z), k === me ? 12 : 8, 0, 7); c.fillStyle = k === me ? '#a5182a' : k.r.kart; c.fill(); c.lineWidth = 3; c.strokeStyle = k === me ? '#f2c46d' : '#10201d'; c.stroke(); }
}
const bestKey = () => 'ngr2-best-' + level;
// name the place as the cat arrives, on every lap
function place_(p) { const w = $('where'); w.innerHTML = ''; for (const [tag, v] of [['b', p[1]], ['span', p[2]]]) if (v) { const e = document.createElement(tag); e.textContent = v; w.append(e); } w.className = ''; void w.offsetWidth; w.className = 'on'; }
function readBest() { try { return +localStorage.getItem(bestKey()) || 0; } catch { return 0; } }
function showBest() { const b = readBest(); $('best').textContent = b ? `Your best at ${SPEEDS[level].name}: ${fmt(b)}` : ''; }
function finish() { rank(); call(me.pos === 1 ? 'You won!' : 'Finished ' + me.pos + ord(me.pos), me.pos > 1); SOUND.play('win'); SOUND.music(false); }
function results() {
  const old = readBest(), rec = !old || me.done < old; if (rec) try { localStorage.setItem(bestKey(), me.done); } catch {}
  rank(); const rows = [...karts].sort((a, b) => a.pos - b.pos), left = k => k.done || Math.max(me.done + .4, raceT + (TRACK.L * TRACK.laps - k.prog) / (SPEEDS[level].top * .93)); let last = 0;
  $('rh').textContent = me.pos === 1 ? 'First place' : ['', '', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][me.pos] + ' place'; $('rt').textContent = `${rec && old ? 'New best time. ' : ''}Quickest lap ${fmt(me.bestLap)}`;
  $('board').replaceChildren(...rows.map((k, i) => { const li = document.createElement('li'), t = last = Math.max(last + .1, left(k)); li.className = k === me ? 'me' : ''; for (const v of [i + 1, k.r.name, fmt(t)]) { const s = document.createElement('span'); s.textContent = v; li.append(s); } return li; })); setMode('results'); $('again').focus({ preventScroll: true });
}
function start() { SOUND.init(); SOUND.music(false); release(); setMode('race'); reset(); me.revAt = null; me.told = 0; document.activeElement?.blur(); }
function toTitle() { SOUND.music(false); setMode('title'); reset(); showBest(); $('go').focus({ preventScroll: true }); }
function pause() { if (mode === 'race' && !me.done) { setMode('paused'); SOUND.engine(0, 0, false); SOUND.music(false); release(); $('resume').focus({ preventScroll: true }); } }
function resume() { if (mode === 'paused') { setMode('race'); SOUND.music(phase === 'race'); document.activeElement?.blur(); } }
function release() { for (const k in keys) keys[k] = false; touch.steer = 0; touch.drift = false; $('drift').classList.remove('held'); $('stick').firstChild.style.transform = ''; }

/* ---------- input ---------- */
const MAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift' };
function bind() {
  addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { mode === 'paused' ? resume() : pause(); return; }
    if (e.code === 'KeyM' && !e.repeat) return mute();
    if (mode !== 'race' || e.metaKey || e.ctrlKey) return; if (MAP[e.code]) { keys[MAP[e.code]] = true; setTouch(false); e.preventDefault(); } if (['KeyE', 'Enter', 'KeyX'].includes(e.code) && !e.repeat) { input.item = true; e.preventDefault(); }
  });
  addEventListener('keyup', e => { if (MAP[e.code]) keys[MAP[e.code]] = false; });
  addEventListener('blur', pause); document.addEventListener('visibilitychange', () => document.hidden && pause()); addEventListener('contextmenu', e => e.preventDefault());
  const st = $('stick'), mv = e => { const r = st.getBoundingClientRect(), q = clamp((e.clientX - r.left - r.width / 2) / (r.width * .32), -1, 1); touch.steer = Math.sign(q) * Math.abs(q) ** 1.3; st.firstChild.style.transform = `translateX(${q * r.width * .32}px)`; }, up = () => { touch.steer = 0; st.firstChild.style.transform = ''; };
  st.addEventListener('pointerdown', e => { st.setPointerCapture(e.pointerId); mv(e); }); st.addEventListener('pointermove', e => st.hasPointerCapture(e.pointerId) && mv(e)); for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, up);
  const dr = $('drift'), hold = on => { touch.drift = on; dr.classList.toggle('held', on); }; dr.addEventListener('pointerdown', e => { dr.setPointerCapture(e.pointerId); hold(true); }); for (const n of ['pointerup', 'pointercancel']) dr.addEventListener(n, () => hold(false));
  $('item').addEventListener('pointerdown', () => input.item = true);
  addEventListener('pointerdown', e => e.pointerType === 'touch' && setTouch(true), true); setTouch(matchMedia('(pointer:coarse)').matches);
  $('go').onclick = $('again').onclick = start; $('pause').onclick = pause; $('resume').onclick = resume; $('quit').onclick = $('home').onclick = toTitle; $('mute').onclick = mute; label();
  document.querySelectorAll('[name=speed]').forEach(r => r.onchange = () => { level = +r.value; showBest(); });
}
function setTouch(on) { touch.on = on; document.body.classList.toggle('touch', on); }
function mute() { SOUND.toggle(); label(); }
function label() { $('mute').textContent = SOUND.muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', SOUND.muted); }
let padWas = {};
function readInput() {
  let s = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), gas = keys.up, brake = keys.down, drift = keys.drift;
  if (touch.on) { s ||= touch.steer; gas = !brake; drift ||= touch.drift; }
  let g; try { g = [...(navigator.getGamepads?.() || [])].find(Boolean); } catch {}
  if (g) { const b = i => g.buttons[i]?.pressed; if (Math.abs(g.axes[0]) > .15) s = g.axes[0]; gas ||= b(0) || b(7); brake ||= b(1) || b(6); drift ||= b(5) || b(4); if ((b(2) || b(3)) && !padWas.i) input.item = true; if (b(9) && !padWas.p) mode === 'paused' ? resume() : mode === 'race' ? pause() : start(); padWas = { i: b(2) || b(3), p: b(9) }; }
  input.steer = s; input.gas = gas; input.brake = brake; input.drift = drift;
}

/* ---------- loop ---------- */
let last = 0, ratio = 1, slow = 0, frames = 0;
function size() { const w = innerWidth, h = innerHeight; if (!w || !h) return; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
function frame(now) {
  requestAnimationFrame(frame); if (window.HOLD) return; const raw = Math.min(.1, (now - last) / 1000); last = now; readInput();
  if (mode !== 'paused') { let left = raw; while (left > 1e-4) { const d = Math.min(left, 1 / 60); step(d); left -= d; } if (mode === 'race') hud(); SOUND.engine(clamp(me.v / SPEEDS[level].top, 0, 1.4), me.drift, mode === 'race'); SOUND.tick(me.prog > TRACK.L * 2, me.camp > .5); }
  renderer.render(scene, cam);
  // drop the resolution if this device can't keep up
  frames++; if (raw > .024) slow++; if (frames === 90) { if (slow > 45 && ratio > .7) { ratio = Math.max(.7, ratio * .8); size(); } frames = slow = 0; }
}
async function boot() {
  try { renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); } catch { $('fail').hidden = false; $('go').disabled = true; return; }
  ratio = Math.min(2, devicePixelRatio || 1); scene = new T.Scene(); cam = new T.PerspectiveCamera(60, 1, .3, 1500);
  await Promise.all([loadArt(), loadBrand()]); shapes(); world = buildWorld(scene); buildPaint(); karts = RACERS.map(r => { const model = buildKart(r); scene.add(model.root, model.shadow); return { r, model }; }); me = karts[0];
  bind(); addEventListener('resize', size); size(); reset(); showBest(); requestAnimationFrame(t => { last = t; frame(t); }); window.READY = true;
}
boot();
