/* The racers. Feral Alebrije, the winged cat, uses the wing and leaf cut from the hero art; the rivals are simple folk-art animals. */
const RACERS = [
  { id: 'cat', name: 'Feral Alebrije', skin: '#8f1524', belly: '#f6ebda', kart: '#e8b04e', trim: '#1f6a66' },
  { id: 'hare', name: 'Hare', skin: '#efe0c8', belly: '#fff7ea', kart: '#7d4fa8', trim: '#f0a07c' },
  { id: 'owl', name: 'Owl', skin: '#7a5a3a', belly: '#f2d6a2', kart: '#1f8a86', trim: '#e8b04e' },
  { id: 'frog', name: 'Frog', skin: '#6fa65a', belly: '#e4edba', kart: '#d6447c', trim: '#f6ebda' },
  { id: 'axolotl', name: 'Axolotl', skin: '#f2a3ae', belly: '#ffe1dc', kart: '#365ea8', trim: '#e8b04e' },
  { id: 'fox', name: 'Fox', skin: '#dd7a34', belly: '#fff1dc', kart: '#4b7d52', trim: '#f6ebda' }
];
const G = {}; // shared shapes
function shapes() {
  G.ball = new T.SphereGeometry(1, 20, 14); G.cyl = new T.CylinderGeometry(1, 1, 1, 16); G.cone = new T.ConeGeometry(1, 1, 14); G.wheel = new T.CylinderGeometry(.42, .42, .36, 18).rotateZ(Math.PI / 2); G.hub = new T.CylinderGeometry(.2, .24, .4, 8).rotateZ(Math.PI / 2);
  const s = new T.Shape(); s.moveTo(-.62, -1.25); s.lineTo(.62, -1.25); s.quadraticCurveTo(.95, -.4, .62, .3); s.quadraticCurveTo(.5, 1.5, 0, 1.62); s.quadraticCurveTo(-.5, 1.5, -.62, .3); s.quadraticCurveTo(-.95, -.4, -.62, -1.25);
  G.hull = new T.ExtrudeGeometry(s, { depth: .34, bevelEnabled: true, bevelSize: .1, bevelThickness: .1, bevelSegments: 3, curveSegments: 12 }).rotateX(Math.PI / 2).translate(0, .72, 0);
  const c = new T.Shape(); c.absarc(0, 0, 1, Math.PI * .08, Math.PI * .92, false); c.absarc(0, -.36, .98, Math.PI * .84, Math.PI * .16, true);
  G.spoiler = new T.ExtrudeGeometry(c, { depth: .1, bevelEnabled: false, curveSegments: 20 }).rotateZ(Math.PI);
  G.shadow = new T.PlaneGeometry(2.9, 3.9).rotateX(-Math.PI / 2);
  G.shadowMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, map: canvasTex(64, 64, g => { const q = g.createRadialGradient(32, 32, 4, 32, 32, 31); q.addColorStop(0, 'rgba(8,16,16,.75)'); q.addColorStop(.6, 'rgba(8,16,16,.5)'); q.addColorStop(1, 'rgba(8,16,16,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); }) });
  // felt: fine fibre noise so the animals read as stitched, like the cat in the painting
  G.felt = canvasTex(128, 128, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128); const q = rng(2); for (let i = 0; i < 2600; i++) { g.strokeStyle = `rgba(40,0,10,${.05 + q() * .13})`; const x = q() * 128, y = q() * 128, a = q() * 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); g.stroke(); } }, true); G.felt.repeat.set(3, 2);
}
const mats = {}; const mat = (c, felt) => mats[c + !!felt] ||= new T.MeshLambertMaterial({ color: c, map: felt ? G.felt : null });
function part(parent, geo, m, pos, scale = [1, 1, 1], rot = [0, 0, 0]) { const o = new T.Mesh(geo, m); o.position.set(...pos); o.scale.set(...scale); o.rotation.set(...rot); parent.add(o); return o; }

function buildKart(r) {
  const root = new T.Group(), body = new T.Group(); root.add(body);
  const paint = mat(r.kart), trim = mat(r.trim), dark = mat('#2a1218'), gold = mat('#e8b04e'), skin = mat(r.skin, 1), belly = mat(r.belly, 1);
  part(body, G.hull, paint, [0, 0, 0]); if (r.id !== 'cat') part(body, G.ball, trim, [0, .66, 1.12], [.34, .16, .42]);
  for (const x of [-1, 1]) {
    part(body, G.ball, trim, [x * .84, .5, -.1], [.2, .2, .74]);
    part(body, G.ball, mat('#f6ebda'), [x * .36, .6, 1.4], [.13, .13, .13]);
    // paintbrush exhausts
    part(body, G.cyl, mat('#7a2234'), [x * .42, .82, -1.28], [.1, .55, .1], [-1.15, 0, 0]); part(body, G.cyl, gold, [x * .42, .97, -1.62], [.125, .18, .125], [-1.15, 0, 0]); part(body, G.cone, mat('#d6447c'), [x * .42, 1.08, -1.87], [.13, .4, .13], [-1.15, 0, 0]);
  }
  part(body, G.ball, dark, [0, .8, -.62], [.56, .5, .2]); // seat
  part(body, G.spoiler, r.id === 'cat' ? trim : gold, [0, 1.38, -1.3], [.95, .7, 1]);
  // the studio's name on the back, where the camera spends the whole race, and the mark on the nose
  if (r.id === 'cat') { const plate = canvasTex(512, 170, (g, w, h) => { g.fillStyle = '#54171e'; g.fillRect(0, 0, w, h); fit(g, tint('feral', '#f6ebda'), 60, 14, w - 120, h - 28); }); part(body, new T.PlaneGeometry(1.12, .37), new T.MeshBasicMaterial({ map: plate }), [0, .55, -1.37], [1, 1, 1], [0, Math.PI, 0]);
    const nose = canvasTex(256, 360, (g, w, h) => fit(g, tint('mark', '#54171e'), 8, 8, w - 16, h - 16)); part(body, new T.PlaneGeometry(.5, .7), new T.MeshBasicMaterial({ map: nose, transparent: true, depthWrite: false }), [0, .845, .86], [1, 1, 1], [-Math.PI / 2, 0, 0]); }
  const wheels = []; for (const [x, z] of [[-.92, .92], [.92, .92], [-.95, -.88], [.95, -.88]]) { const w = new T.Group(); w.position.set(x, .42, z); const spin = new T.Group(); w.add(spin); part(spin, G.wheel, dark, [0, 0, 0]); part(spin, G.hub, gold, [0, 0, 0]); body.add(w); wheels.push({ w, spin }); }
  const hoop = part(body, new T.TorusGeometry(.24, .045, 6, 18), dark, [0, 1.08, .42], [1, 1, 1], [-.5, 0, 0]);

  // animal: torso, arms, head
  const an = new T.Group(); an.position.set(0, .72, -.22); body.add(an);
  part(an, G.ball, skin, [0, .42, 0], [.42, .58, .38]); part(an, G.ball, belly, [0, .42, .12], [.29, .46, .3]);
  for (const x of [-1, 1]) { part(an, G.ball, skin, [x * .36, .46, .3], [.13, .13, .36], [.3, -x * .35, 0]); part(an, G.ball, skin, [x * .22, .38, .6], [.13, .12, .13]); }
  const head = new T.Group(); head.position.set(0, 1.12, .06); an.add(head); part(head, G.ball, skin, [0, 0, 0], r.id === 'cat' ? [.37, .31, .42] : [.44, .42, .42]);
  const eye = (x, y, z, s = 1) => { part(head, G.ball, mat('#f6ebda'), [x, y, z], [.115 * s, .085 * s, .06], [0, x, x * -.7]); part(head, G.ball, mat('#1b0d10'), [x * .97, y, z + .035], [.055 * s, .07 * s, .05]); };
  const out = { root, body, wheels, hoop, an, head, wings: [], tail: null, ears: [] };
  const both = f => { f(-1); f(1); };
  if (r.id === 'cat') {
    // a panther, not a bear: long low skull, small round ears set wide, almond eyes under a cream brow, cream muzzle running into the throat
    part(head, G.ball, skin, [0, -.02, .3], [.2, .16, .3], [.18, 0, 0]); part(head, G.ball, belly, [0, -.13, .4], [.17, .1, .19]); part(head, G.ball, belly, [0, -.22, .3], [.13, .07, .2]);
    part(head, G.ball, mat('#54101a'), [0, -.01, .6], [.085, .055, .05]); part(an, G.ball, belly, [0, .86, .2], [.15, .24, .16], [-.35, 0, 0]);
    both(x => {
      part(head, G.ball, belly, [x * .1, -.1, .47], [.11, .085, .11]);
      part(head, G.ball, belly, [x * .215, .15, .31], [.12, .024, .06], [0, x * .75, x * -.12]); // brow
      part(head, G.ball, belly, [x * .2, .045, .355], [.105, .062, .05], [0, x * .7, x * .16]); part(head, G.ball, mat('#2a060c'), [x * .19, .045, .392], [.052, .06, .028], [0, x * .6, 0]); part(head, G.ball, mat('#e8b04e'), [x * .183, .062, .414], [.018, .019, .012]);
      part(head, G.ball, skin, [x * .33, .22, -.12], [.13, .14, .07], [0, x * .25, 0]); part(head, G.ball, belly, [x * .335, .215, -.07], [.08, .09, .04], [0, x * .25, 0]);
      for (let w = 0; w < 3; w++) part(head, G.cyl, belly, [x * .33, -.1 - w * .045, .42], [.006, .36, .006], [0, x * .3, Math.PI / 2 + x * (.18 - w * .16)]);
      part(an, G.ball, mat('#ffb08a'), [x * .39, .62, -.06], [.05, .11, .09]);
    });
    const leaf = new T.Mesh(new T.PlaneGeometry(.62, .62), new T.MeshBasicMaterial({ map: ART.leaf.tex, alphaTest: .4, side: T.DoubleSide })); leaf.position.set(.03, .5, -.41); leaf.rotation.set(-.12, Math.PI, 0); an.add(leaf);
    const wg = new T.PlaneGeometry(1.02, 1.68); wg.translate(.48, .3, 0); const wm = new T.MeshBasicMaterial({ map: ART.wing.tex, alphaTest: .5, side: T.DoubleSide });
    both(x => { const hinge = new T.Group(), w = new T.Mesh(wg, wm); hinge.position.set(x * .2, .68, -.36); hinge.scale.x = x; hinge.add(w); an.add(hinge); out.wings.push(hinge); });
    // spotted tail
    const pts = [[0, 0, 0], [.12, .02, -.4], [.5, .2, -.62], [.78, .62, -.55], [.72, 1.02, -.42], [.5, 1.14, -.36]].map(p => new T.Vector3(...p)), cv = new T.CatmullRomCurve3(pts), tail = new T.Group(); tail.position.set(.1, .1, -.42);
    tail.add(new T.Mesh(new T.TubeGeometry(cv, 28, .115, 10), skin)); part(tail, G.ball, skin, [.5, 1.14, -.36], [.14, .14, .14]);
    for (let i = 0; i < 5; i++) { const p = cv.getPoint(.34 + i * .14); part(tail, G.ball, mat(i % 2 ? '#f0a02c' : '#ffb08a'), [p.x, p.y, p.z - .09], [.06, .085, .05]); }
    an.add(tail); out.tail = tail;
  } else if (r.id === 'hare') { part(head, G.ball, belly, [0, -.12, .32], [.2, .15, .16]); part(head, G.ball, mat('#d6447c'), [0, -.04, .47], [.06, .045, .04]); both(x => { eye(x * .21, .08, .34); const e = part(head, G.ball, skin, [x * .19, .72, -.08], [.12, .46, .08], [-.15, 0, -x * .18]); out.ears.push(e); part(head, G.ball, mat('#f0a07c'), [x * .19, .72, -.02], [.065, .36, .05], [-.15, 0, -x * .18]); }); part(an, G.ball, belly, [0, .15, -.45], [.17, .17, .17]); }
  else if (r.id === 'owl') { both(x => { part(head, G.ball, belly, [x * .17, .04, .3], [.2, .21, .12]); eye(x * .17, .05, .41, 1.25); part(head, G.cone, skin, [x * .28, .42, 0], [.12, .32, .1], [0, 0, -x * .35]); part(an, G.ball, mat('#54351f'), [x * .43, .42, -.12], [.11, .42, .3]); }); part(head, G.cone, gold, [0, -.08, .47], [.07, .2, .07], [2.6, 0, 0]); }
  else if (r.id === 'frog') { part(head, G.ball, belly, [0, -.16, .12], [.38, .22, .34]); both(x => { part(head, G.ball, skin, [x * .25, .34, .1], [.17, .17, .17]); eye(x * .25, .37, .24, 1.2); part(an, G.ball, mat('#e8b04e'), [x * .2, .6, -.32], [.09, .09, .05]); }); }
  else if (r.id === 'axolotl') { part(head, G.ball, belly, [0, -.12, .3], [.26, .14, .16]); both(x => { eye(x * .24, .06, .34); for (let k = 0; k < 3; k++) part(head, G.ball, mat('#c93f6e'), [x * .52, .22 - k * .17, -.08], [.24, .06, .07], [0, 0, x * (.55 - k * .45)]); }); }
  else { part(head, G.cone, belly, [0, -.1, .5], [.17, .42, .15], [Math.PI / 2, 0, 0]); part(head, G.ball, mat('#1b0d10'), [0, -.08, .72], [.06, .05, .05]); both(x => { eye(x * .2, .09, .35); part(head, G.cone, skin, [x * .26, .44, 0], [.16, .36, .09], [0, 0, -x * .2]); }); part(an, G.ball, skin, [.28, .35, -.62], [.2, .5, .2], [-.5, 0, -.35]); part(an, G.ball, belly, [.42, .72, -.84], [.15, .22, .15], [-.5, 0, -.35]); }

  // rivals float down under a ginkgo leaf; only the cat has wings
  if (r.id !== 'cat') { const a = ART['ginkgo-sage-2'], g = new T.Mesh(new T.PlaneGeometry(2.5 * a.w / a.h, 2.5).rotateZ(Math.PI - .25).translate(0, 1.05, 0), new T.MeshBasicMaterial({ map: a.tex, alphaTest: .5, side: T.DoubleSide })); g.position.set(0, 1.35, -.1); an.add(g); out.glider = g; g.visible = false; }
  // moon shield bubble
  out.shield = part(root, G.ball, new T.MeshBasicMaterial({ color: 0xffdf9a, transparent: true, opacity: .17, depthWrite: false }), [0, 1.15, 0], [2, 1.75, 2.1]); out.shield.visible = false;
  out.shadow = new T.Mesh(G.shadow, G.shadowMat);
  return out;
}
