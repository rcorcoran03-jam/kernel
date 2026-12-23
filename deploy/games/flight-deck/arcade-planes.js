// The arcade's planes: their shapes, their paint, and the smooth 3D drawing of them.
//
// Every shape is lofted from a few cross-sections: bodies through rounded rings, wings and fins
// through airfoils. WebGL draws the planes onto a sheet, each in its own tile, and the game copies
// the tiles into its scene in the right order. Without WebGL the game draws the same shapes coarsely.
//
// One unit is one wingspan. The nose points along -z, and the right wing along +x.

const SLOTS = ['main', 'trim', 'dark', 'glass', 'metal', 'FIRE', 'wood', 'white', 'amber'];
const slotOf = Object.fromEntries(SLOTS.map((name, i) => [name, i]));
const hue = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const STOCK = { main: hue('#c0c8d0'), trim: hue('#e2373f'), dark: hue('#161d26'), glass: hue('#0f3550'), metal: hue('#aab6c2'),
  FIRE: hue('#ff8a3c'), wood: hue('#8a5630'), white: hue('#f4f7fa'), amber: hue('#e08a12') };

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const long = Math.hypot(...a) || 1; return a.map(value => value / long); };
const along = (a, b, share) => a.map((value, i) => value + (b[i] - value) * share);

// A smooth run through rows of numbers that never overshoots them, so a body stays as drawn.
function smooth(rows, steps, place) {
  if (steps < 2) return rows;
  const at = rows.reduce((sum, row, i) => [...sum, i ? sum[i - 1] + Math.max(.004, place(row, rows[i - 1])) : 0], []);
  const slope = rows.map((row, i) => row.map((_, c) => {
    if (!i || i === rows.length - 1) return null;
    const before = (row[c] - rows[i - 1][c]) / (at[i] - at[i - 1]), after = (rows[i + 1][c] - row[c]) / (at[i + 1] - at[i]);
    return before * after <= 0 ? 0 : 2 * before * after / (before + after);
  }));
  const last = rows.length - 1;
  slope[0] = rows[0].map((v, c) => (rows[1][c] - v) / at[1] * 1.4);
  slope[last] = rows[last].map((v, c) => (v - rows[last - 1][c]) / (at[last] - at[last - 1]));
  const out = [];
  for (let i = 0; i < last; i++) {
    const wide = at[i + 1] - at[i];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push(rows[i].map((v, c) => v * (1 + 2 * t) * u * u + slope[i][c] * wide * t * u * u + rows[i + 1][c] * t * t * (3 - 2 * t) - slope[i + 1][c] * wide * t * t * u));
    }
  }
  return [...out, rows[last]];
}

// ---- parts ----------------------------------------------------------------------------------
// A part gives a grid of points at the detail asked for, and says what each patch is made of.

// Rings are [along, half width, top, bottom]. `paint` is one material, or [[up to this far back, material], ...].
const body = (rings, paint = 'main', { x = 0, y = 0, both = x !== 0, square = 0, ends = [], lines = 1 } = {}) => ({ both, grid(fine) {
  const sides = fine ? 24 : 8;
  const rows = smooth(rings, fine ? 5 : 1, (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]));
  const cells = rows.map(([z, w, top, foot]) => Array.from({ length: sides + 1 }, (_, i) => {
    const turn = i / sides * 2 * Math.PI, power = 1 - square * .55;
    const c = Math.cos(turn), s = Math.sin(turn);
    return [x + Math.sign(c) * Math.abs(c) ** power * w, y + (top + foot) / 2 + Math.sign(s) * Math.abs(s) ** power * (top - foot) / 2, z];
  }));
  const stuff = z => typeof paint === 'string' ? paint : (paint.find(([end]) => z <= end) ?? paint.at(-1))[1];
  const parts = [{ cells, wrap: true, kind: lines ? 1 : 0, slot: i => stuff((rows[i][0] + rows[i + 1][0]) / 2), uv: (i, k) => [k / sides, rows[i][0]] }];
  ends.forEach((slot, end) => slot && parts.push({ kind: 0, slot: () => slot, uv: () => [0, 0],
    cells: [cells.at(-end), cells.at(-end).map(() => [x, y + (rows.at(-end)[2] + rows.at(-end)[3]) / 2, rows.at(-end)[0]])] }));
  return parts;
} });

// Sections run from root to tip: [front point, back point, thickness]. `bands` paint a stretch of the span.
const wing = (sections, { paint = 'main', bands = [], both = true, curve = false, lines = 2 } = {}) => ({ both, grid(fine) {
  let rows = sections.map(([front, back, thick]) => [...front, ...back, thick * Math.hypot(...minus(back, front))]);
  const reach = rows.reduce((sum, row, i) => [...sum, i ? sum[i - 1] + Math.max(1e-4, Math.hypot(...minus(row, rows[i - 1]))) : 0], []);
  rows = rows.map((row, i) => [...row, reach[i] / reach.at(-1)]);
  if (curve) rows = smooth(rows, fine ? 5 : 2, (a, b) => Math.abs(a[7] - b[7]));
  else if (fine) rows = rows.flatMap((row, i) => i === rows.length - 1 ? [row] : [0, .25, .5, .75].map(t => along(row, rows[i + 1], t)));
  // Rounded off at the tip.
  const tip = rows.at(-1), out = unit(minus(tip, rows.at(-2)));
  const mid = along(tip.slice(0, 3), tip.slice(3, 6), .5);
  for (const [grow, keep, thick] of fine ? [[.5, .95, .75], [.85, .86, .4], [1, .7, 0]] : [[.6, .8, 0]]) {
    const push = out.map(value => value * tip[6] * grow);
    const put = point => along(mid, point, keep).map((value, i) => value + push[i]);
    rows.push([...put(tip.slice(0, 3)), ...put(tip.slice(3, 6)), tip[6] * thick, 1]);
  }
  const half = fine ? 9 : 3;
  const profile = Array.from({ length: half * 2 + 1 }, (_, i) => {
    const u = (1 - Math.cos(Math.abs(i - half) / half * Math.PI)) / 2;
    return [u, Math.sign(half - i) * 5 * (.2969 * Math.sqrt(u) - .126 * u - .3516 * u * u + .2843 * u ** 3 - .1036 * u ** 4)];
  });
  const cells = rows.map((row, i) => {
    const front = row.slice(0, 3), back = row.slice(3, 6);
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(sections.length > 1 ? rows.length - 1 : i, i + 1)];
    const up = unit(cross(minus(back, front), minus(b, a)));
    return profile.map(([u, high]) => along(front, back, u).map((value, c) => value + up[c] * high * row[6]));
  });
  const slot = i => { const v = (rows[i][7] + rows[i + 1][7]) / 2; return bands.find(([from, to]) => v >= from && v <= to)?.[2] ?? paint; };
  return [{ cells, kind: lines, slot, uv: (i, k) => [profile[k][0], rows[i][7]] }];
} });

const rod = (a, b, r, paint = 'metal', both = true) => ({ both, grid(fine) {
  const way = unit(minus(b, a)), side = unit(cross(way, Math.abs(way[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, way);
  const sides = fine ? 8 : 4;
  const cells = [a, b].map(end => Array.from({ length: sides + 1 }, (_, i) => {
    const turn = i / sides * 2 * Math.PI;
    return end.map((value, c) => value + (side[c] * Math.cos(turn) + up[c] * Math.sin(turn)) * r);
  }));
  return [{ cells, wrap: true, kind: 0, slot: () => paint, uv: () => [0, 0] }];
} });

const ball = (x, y, z, r, paint) => body([[z - r, 0, 0, 0], [z - r * .7, r * .71, r * .71, -r * .71], [z, r, r, -r], [z + r * .7, r * .71, r * .71, -r * .71], [z + r, 0, 0, 0]], paint, { x, y, lines: 0 });
const wheel = (x, y, z, r) => [
  { both: true, grid(fine) {
    const sides = fine ? 16 : 6;
    const ring = [[.012, .5], [.016, .85], [.008, 1], [-.008, 1], [-.016, .85], [-.012, .5]];
    return [{ kind: 0, slot: () => 'dark', uv: () => [0, 0], cells: ring.map(([dx, share]) => Array.from({ length: sides + 1 }, (_, i) =>
      [x + dx, y + Math.sin(i / sides * 2 * Math.PI) * r * share, z + Math.cos(i / sides * 2 * Math.PI) * r * share])) }];
  } },
  rod([x - .01, y, z], [x + .01, y, z], r * .55, 'trim')
];
// An open mouth: a lip that turns back inside to a dark face.
const mouth = ([z, w, top, foot], deep = .05, lip = .82) => [[z + deep, w * lip * .9, top * lip * .9, foot * lip * .9], [z + .008, w * lip, top * lip, foot * lip], [z, w * .93, top * .93, foot * .93]];
const inside = (z, deep = .05) => [[z + deep * .8, 'dark'], [z + deep, 'dark']];
const canopy = (from, to, foot, high, w) => body([[from, .003, foot + .004, foot], [from + (to - from) * .22, w * .8, foot + (high - foot) * .72, foot - .01], [from + (to - from) * .45, w, high, foot - .015],
  [from + (to - from) * .75, w * .78, foot + (high - foot) * .66, foot - .01], [to, .004, foot + .006, foot]], 'glass', { lines: 3 });
const fin = (points, thick, options) => wing([[points[0], points[1], thick], [points[2], points[3], thick]], { both: false, lines: 4, ...options });
const tailplane = (z, y, reach, chord, sweep, options) => wing([[[.0, y, z], [.0, y, z + chord], .09], [[reach, y, z + sweep], [reach, y, z + sweep + chord * .55], .08]], options);

// ---- shapes ---------------------------------------------------------------------------------
// `props` are [across, up, along, radius]. `gloss` runs from doped cloth to polished metal.

const radial = (z, r) => [      // an open cowl with the engine showing in it
  body([[z + .04, r * .8, r * .8, -r * .8], [z + .004, r * .86, r * .86, -r * .86], [z, r * .95, r * .95, -r * .95], [z + .02, r * 1.04, r * 1.04, -r * 1.04], [z + .1, r * 1.05, r * 1.05, -r * 1.05], [z + .115, r * .98, r * .98, -r * .98]], 'trim', { lines: 0 }),
  body([[z + .03, r * .84, r * .84, -r * .84], [z + .045, r * .84, r * .84, -r * .84]], 'dark', { lines: 0, ends: ['dark'] }),
  ...Array.from({ length: 7 }, (_, i) => { const a = i / 7 * 2 * Math.PI + .3; return rod([Math.cos(a) * r * .25, Math.sin(a) * r * .25, z + .022], [Math.cos(a) * r * .76, Math.sin(a) * r * .76, z + .022], r * .12, 'metal', false); }),
  body([[z - .03, .001, .001, -.001], [z - .015, r * .2, r * .2, -r * .2], [z + .03, r * .28, r * .28, -r * .28]], 'metal', { lines: 0 })
];
const spinner = (z, r, long = .07, x = 0, y = 0) => body([[z - long, .001, .001, -.001], [z - long * .6, r * .55, r * .55, -r * .55], [z, r, r, -r]], 'trim', { x, y, lines: 0 });
const pilot = (y, z) => [ball(0, y, z, .026, 'wood'), body([[z - .06, .003, y + .004, y - .02], [z - .045, .035, y + .012, y - .03], [z - .035, .036, y + .014, y - .03]], 'glass', { lines: 0 })];
const oldTail = z => [
  tailplane(z, .015, .16, .13, .035, { paint: 'trim', bands: [[0, .3, 'main']] }),
  wing([[[0, .0, z + .02], [0, .0, z + .15], .1], [[0, .09, z + .05], [0, .09, z + .18], .09], [[0, .15, z + .09], [0, .15, z + .17], .08]], { paint: 'trim', both: false, curve: true })];

const SHAPES = {
  biplane: { gloss: .25, cloth: 1, props: [[0, 0, -.375, .17]], parts: [
    ...radial(-.35, .078), body([[-.25, .076, .076, -.078], [-.1, .078, .085, -.085], [.12, .056, .07, -.06], [.44, .008, .035, -.0]]),
    wing([[[0, .185, -.27], [0, .185, -.08], .1], [[.4, .195, -.27], [.4, .195, -.08], .1], [[.5, .197, -.235], [.5, .197, -.12], .08]], { bands: [[.72, 1, 'trim']] }),
    wing([[[0, -.075, -.2], [0, -.075, -.02], .1], [[.38, -.05, -.2], [.38, -.05, -.02], .1], [[.46, -.045, -.165], [.46, -.045, -.06], .08]], { bands: [[.72, 1, 'trim']] }),
    rod([.33, -.055, -.16], [.33, .19, -.23], .007, 'wood'), rod([.33, -.055, -.05], [.33, .19, -.12], .007, 'wood'),
    rod([.05, .07, -.2], [.09, .185, -.23], .006, 'wood'), rod([.05, .075, -.09], [.09, .185, -.12], .006, 'wood'),
    rod([.07, -.07, -.15], [.33, .19, -.2], .002), rod([.33, -.05, -.12], [.09, .18, -.18], .002),
    rod([.04, -.075, -.22], [.11, -.17, -.2], .007, 'wood'), rod([.04, -.075, -.1], [.11, -.17, -.2], .006, 'wood'), rod([0, -.17, -.2], [.12, -.17, -.2], .005), ...wheel(.125, -.17, -.2, .05),
    ...pilot(.095, .0), ...oldTail(.32) ] },
  triplane: { gloss: .3, cloth: 1, props: [[0, 0, -.345, .165]], parts: [
    ...radial(-.32, .08), body([[-.22, .078, .078, -.08], [-.05, .078, .085, -.085], [.12, .05, .065, -.055], [.38, .008, .03, 0]], 'main', { square: .25 }),
    ...[[-.095, .4, -.17], [.06, .43, -.19], [.225, .48, -.22]].map(([y, reach, z]) => wing([[[0, y, z], [0, y, z + .14], .12], [[reach * .86, y, z], [reach * .86, y, z + .14], .12], [[reach, y, z + .03], [reach, y, z + .13], .09]], { bands: [[.74, 1, 'trim']] })),
    wing([[[.31, -.09, -.14], [.31, -.09, -.08], .16], [[.32, .222, -.18], [.32, .222, -.11], .16]], { paint: 'wood', lines: 0 }),
    rod([.05, .08, -.16], [.08, .222, -.18], .006, 'wood'), rod([.05, .08, -.06], [.08, .222, -.1], .006, 'wood'),
    rod([.04, -.08, -.2], [.1, -.18, -.17], .007, 'wood'), rod([.04, -.08, -.08], [.1, -.18, -.17], .006, 'wood'), wing([[[0, -.18, -.2], [0, -.18, -.13], .14], [[.1, -.18, -.2], [.1, -.18, -.13], .14]], { lines: 0 }), ...wheel(.12, -.18, -.17, .048),
    ...pilot(.095, .03), ...oldTail(.27) ] },
  spitfire: { gloss: .5, props: [[0, 0, -.47, .17]], parts: [
    spinner(-.45, .04, .08), body([[-.455, .04, .04, -.04], [-.38, .052, .056, -.062], [-.2, .058, .07, -.075], [0, .058, .075, -.07], [.2, .036, .055, -.035], [.46, .006, .032, .012]]),
    wing([[[0, -.055, -.21], [0, -.055, .06], .13], [[.12, -.042, -.215], [.12, -.042, .06], .12], [[.28, -.016, -.195], [.28, -.016, .035], .1], [[.42, .008, -.145], [.42, .008, -.015], .09], [[.49, .02, -.095], [.49, .02, -.05], .08]], { curve: true, bands: [[.8, 1, 'trim']] }),
    body([[-.1, .02, .0, -.02], [-.09, .034, .012, -.028], [.03, .03, .012, -.02], [.06, .004, .004, .0]], [[-.09, 'dark'], [1, 'main']], { x: .16, y: -.05, square: .6, ends: ['dark'], lines: 0 }),
    ...[.03].map(x => rod([x + .025, .01, -.36], [x + .032, .012, -.24], .009, 'dark')),
    canopy(-.1, .1, .062, .115, .036), body([[.03, .03, .09, .05], [.12, .022, .078, .04], [.24, .004, .054, .04]], 'main', { lines: 0 }),
    tailplane(.34, .03, .17, .12, .03, { curve: false, bands: [[.7, 1, 'trim']] }),
    wing([[[0, .02, .3], [0, .02, .47], .08], [[0, .1, .35], [0, .1, .485], .08], [[0, .165, .4], [0, .165, .46], .08]], { both: false, curve: true, paint: 'trim' }) ] },
  gullwing: { gloss: .5, props: [[0, 0, -.42, .2]], parts: [
    ...radial(-.39, .088), body([[-.28, .088, .088, -.088], [-.1, .082, .092, -.085], [.1, .06, .08, -.06], [.3, .03, .055, -.02], [.44, .006, .035, .015]]),
    wing([[[0, -.03, -.2], [0, -.03, .05], .15], [[.06, -.04, -.2], [.06, -.04, .05], .15], [[.17, -.112, -.2], [.17, -.112, .045], .14], [[.185, -.112, -.2], [.185, -.112, .042], .14], [[.43, -.012, -.16], [.43, -.012, .005], .11], [[.49, .012, -.12], [.49, .012, -.02], .09]], { bands: [[.8, 1, 'trim']] }),
    canopy(-.03, .17, .072, .135, .04), body([[.08, .034, .105, .06], [.18, .026, .088, .05], [.3, .006, .06, .04]], 'main', { lines: 0 }),
    tailplane(.31, .045, .18, .12, .03, { bands: [[.7, 1, 'trim']] }),
    wing([[[0, .03, .26], [0, .03, .43], .09], [[0, .12, .31], [0, .12, .46], .08], [[0, .185, .36], [0, .185, .44], .08]], { both: false, curve: true, paint: 'trim' }) ] },
  sabre: { gloss: .85, parts: [
    body([...mouth([-.5, .055, .045, -.06], .09), [-.485, .058, .05, -.066], [-.4, .068, .064, -.078], [-.15, .08, .082, -.085], [.12, .08, .08, -.08], [.32, .058, .06, -.055], [.42, .045, .048, -.042], [.45, .042, .045, -.04], [.4, .036, .038, -.034]], [[-.47, 'trim'], [.4, 'main'], [1, 'metal']], { ends: ['dark', 'FIRE'] }),
    wing([[[0, -.03, -.17], [0, -.03, .11], .1], [[.12, -.025, -.09], [.12, -.025, .13], .09], [[.5, .0, .165], [.5, .0, .275], .08]], { bands: [[.7, .8, 'trim'], [.86, 1, 'trim']] }),
    canopy(-.34, -.06, .058, .135, .042), body([[-.15, .03, .105, .05], [0, .024, .095, .05], [.2, .008, .08, .05]], 'main', { lines: 0 }),
    tailplane(.27, .075, .19, .12, .11, { bands: [[.72, 1, 'trim']] }), fin([[0, .06, .12], [0, .05, .38], [0, .26, .37], [0, .26, .46]], .08, { bands: [[.55, 1, 'trim']] }) ] },
  delta: { gloss: .75, parts: [
    body([[-.76, .0005, .001, -.001], [-.7, .006, .007, -.007], [-.5, .032, .036, -.036], [-.3, .052, .06, -.055], [0, .07, .072, -.068], [.25, .066, .066, -.062], [.38, .052, .052, -.05], [.42, .046, .046, -.044], [.37, .038, .038, -.036]], [[-.56, 'dark'], [.36, 'main'], [1, 'metal']], { ends: [null, 'FIRE'] }),
    body([...mouth([-.22, .022, .05, -.05], .07), [-.2, .026, .056, -.056], [0, .036, .06, -.058], [.2, .01, .04, -.04]], [[-.2, 'trim'], [1, 'main']], { x: .072, square: .3, ends: ['dark'], lines: 0 }),
    wing([[[0, -.02, -.3], [0, -.02, .35], .05], [[.08, -.02, -.2], [.08, -.02, .35], .05], [[.47, -.03, .27], [.47, -.03, .35], .06]], { bands: [[.8, 1, 'trim']] }),
    canopy(-.42, -.12, .044, .105, .036), body([[-.24, .026, .083, .04], [-.1, .02, .085, .04], [.15, .008, .075, .04]], 'main', { lines: 0 }),
    fin([[0, .05, -.02], [0, .05, .36], [0, .3, .3], [0, .3, .41]], .06, { bands: [[.5, .85, 'trim']] }) ] },
  raptor: { gloss: .55, parts: [
    body([[-.68, .001, .004, .0], [-.6, .022, .024, -.018], [-.42, .056, .062, -.042], [-.22, .085, .085, -.055], [.05, .11, .08, -.06], [.32, .1, .062, -.045], [.44, .085, .04, -.03]], 'main', { square: .1 }),
    body([...mouth([-.24, .042, .04, -.05], .1, .86), [-.22, .045, .043, -.054], [0, .055, .05, -.058], [.3, .05, .045, -.045], [.46, .04, .03, -.03], [.42, .034, .022, -.022]], [[.3, 'main'], [1, 'metal']], { x: .1, y: -.01, square: .75, ends: ['dark', 'FIRE'] }),
    wing([[[0, .012, -.3], [0, .012, .3], .05], [[.13, .012, -.2], [.13, .012, .3], .05], [[.5, .0, .13], [.5, .0, .22], .05]], { bands: [[.84, 1, 'trim']] }),
    tailplane(.33, .01, .3, .2, .15, { bands: [[.8, 1, 'trim']] }),
    fin([[.12, .04, .1], [.12, .04, .38], [.23, .25, .32], [.23, .25, .43]], .055, { both: true, bands: [[.68, 1, 'trim']] }),
    canopy(-.5, -.14, .05, .125, .046) ] },
  twinboom: { gloss: .7, props: [[.2, 0, -.4, .14], [-.2, 0, -.4, .14]], parts: [
    body([[-.42, .001, .002, -.012], [-.38, .03, .025, -.04], [-.26, .055, .055, -.06], [-.05, .058, .065, -.06], [.1, .035, .04, -.035], [.2, .002, .008, .0]], [[-.36, 'dark'], [1, 'main']]),
    canopy(-.27, .02, .045, .125, .044),
    spinner(-.385, .034, .06, .2), body([[-.39, .034, .034, -.036], [-.32, .046, .05, -.056], [-.1, .048, .054, -.056], [.15, .036, .04, -.036], [.42, .016, .026, -.014], [.54, .004, .012, 0]], [[-.32, 'trim'], [1, 'main']], { x: .2 }),
    body([[-.02, .018, .02, -.02], [-.01, .024, .024, -.024], [.08, .022, .022, -.022], [.12, .003, .004, -.004]], [[-.01, 'dark'], [1, 'main']], { x: .255, ends: ['dark'], lines: 0 }),
    wing([[[0, -.01, -.16], [0, -.01, .09], .12], [[.2, .0, -.15], [.2, .0, .08], .11], [[.44, .025, -.105], [.44, .025, .02], .1], [[.5, .032, -.07], [.5, .032, -.01], .08]], { bands: [[.82, 1, 'trim']] }),
    wing([[[0, .02, .42], [0, .02, .52], .09], [[.26, .02, .42], [.26, .02, .52], .09]], { bands: [[0, .4, 'trim']] }),
    wing([[[.2, -.055, .43], [.2, -.055, .53], .08], [[.2, .03, .38], [.2, .03, .54], .08], [[.2, .14, .45], [.2, .14, .53], .08]], { curve: true, paint: 'trim' }) ] },
  attacker: { gloss: .4, parts: [
    body([[-.56, .002, -.012, -.022], [-.52, .03, .014, -.05], [-.4, .058, .045, -.072], [-.15, .066, .066, -.075], [.1, .064, .066, -.068], [.3, .042, .056, -.035], [.5, .008, .045, .02]]),
    rod([0, -.045, -.61], [0, -.045, -.5], .014, 'dark', false),
    wing([[[0, -.05, -.13], [0, -.05, .09], .13], [[.2, -.05, -.13], [.2, -.05, .09], .13], [[.48, -.01, -.08], [.48, -.01, .05], .11], [[.5, -.02, -.065], [.5, -.02, .035], .09]], { bands: [[.84, 1, 'trim']] }),
    body([[-.15, .012, .012, -.02], [-.12, .022, .02, -.026], [.06, .022, .02, -.026], [.12, .003, .003, -.003]], 'main', { x: .2, y: -.062, lines: 0 }),
    ...[.12, .28, .37].map(x => body([[-.13, .001, .001, -.001], [-.1, .011, .011, -.011], [.03, .011, .011, -.011], [.06, .003, .003, -.003]], 'white', { x, y: x < .2 ? -.095 : x < .3 ? -.075 : -.06, lines: 0 })),
    body([...mouth([.0, .062, .062, -.062], .06, .8), [.02, .067, .067, -.067], [.13, .066, .066, -.066], [.24, .05, .05, -.05], [.27, .044, .044, -.044], [.23, .036, .036, -.036]], [[.025, 'trim'], [.22, 'main'], [1, 'metal']], { x: .125, y: .105, ends: ['dark', 'FIRE'], lines: 0 }),
    ball(.125, .105, .035, .018, 'metal'), rod([.03, .04, .13], [.1, .09, .13], .02, 'main'),
    canopy(-.42, -.14, .034, .118, .045), wing([[[0, .04, .4], [0, .04, .5], .1], [[.24, .04, .4], [.24, .04, .5], .1]]),
    fin([[.24, -.03, .38], [.24, -.03, .51], [.24, .15, .42], [.24, .15, .51]], .09, { both: true, bands: [[.55, 1, 'trim']] }) ] },
  // Yours. It is seen from behind, so the work is in its tail and engines.
  jet: { gloss: .7, paint: { main: hue('#ffbe2b'), trim: hue('#12456e') }, parts: [
    body([[-.82, .001, .003, -.001], [-.74, .014, .016, -.014], [-.55, .044, .05, -.042], [-.3, .068, .082, -.06], [0, .085, .088, -.066], [.3, .09, .072, -.055], [.48, .075, .05, -.035]], [[-.68, 'trim'], [1, 'main']], { square: .1 }),
    body([...mouth([-.2, .038, .035, -.045], .09, .86), [-.18, .042, .04, -.05], [.05, .052, .05, -.055], [.3, .052, .052, -.052], [.4, .048, .048, -.048]], 'main', { x: .085, y: -.008, square: .5, ends: ['dark'] }),
    body([[.38, .048, .048, -.048], [.46, .047, .047, -.047], [.55, .04, .04, -.04], [.55, .034, .034, -.034], [.47, .03, .03, -.03]], [[.4, 'metal'], [.44, 'dark'], [1, 'metal']], { x: .078, y: -.006, ends: [null, 'FIRE'] }),
    wing([[[0, .012, -.36], [0, .012, .34], .05], [[.1, .012, -.2], [.1, .012, .34], .055], [[.5, -.004, .2], [.5, -.004, .32], .05]], { bands: [[.8, .84, 'white'], [.84, 1, 'trim']] }),
    rod([.505, -.004, .1], [.505, -.004, .3], .009, 'white'),
    tailplane(.36, .008, .27, .18, .16, { paint: 'trim', bands: [[0, .35, 'main']] }),
    fin([[.095, .04, .14], [.095, .04, .42], [.165, .27, .38], [.165, .27, .49]], .06, { both: true, bands: [[.62, .68, 'white'], [.68, 1, 'trim']] }),
    canopy(-.5, -.08, .056, .15, .05), body([[-.2, .035, .11, .05], [-.05, .03, .108, .05], [.25, .01, .08, .04]], 'main', { lines: 0 }) ] },
  boss: { gloss: .5, paint: { main: hue('#74818f'), trim: hue('#a81c3d') }, parts: [
    body([[-.43, .001, .002, -.004], [-.36, .04, .03, -.04], [-.2, .09, .072, -.075], [0, .115, .092, -.09], [.16, .09, .065, -.06], [.3, .03, .02, -.012]]),
    wing([[[0, .0, -.36], [0, .0, .24], .1], [[.1, .0, -.27], [.1, .0, .26], .11], [[.24, .0, -.12], [.24, .0, .2], .1], [[.36, .004, .0], [.36, .004, .27], .08], [[.5, .015, .17], [.5, .015, .235], .07]], { bands: [[.62, .72, 'trim'], [.9, 1, 'trim']] }),
    ...[[.19, -.19], [.31, -.07]].map(([x, z]) => body([...mouth([z, .034, .03, -.034], .06, .84), [z + .015, .037, .033, -.037], [z + .14, .036, .032, -.034], [z + .3, .012, .012, -.01]], [[z + .015, 'trim'], [1, 'main']], { x, y: -.022, ends: ['FIRE'], lines: 0 })),
    fin([[.075, .06, .02], [.075, .05, .24], [.125, .2, .19], [.125, .2, .3]], .07, { both: true, paint: 'trim' }),
    canopy(-.31, -.1, .045, .115, .04), ball(0, -.085, -.12, .03, 'dark'), rod([.02, -.09, -.2], [.02, -.09, -.1], .006, 'dark'),
    ...[.0].map(() => rod([.26, .02, .2], [.26, .02, .27], .02, 'dark')) ] }
};

// The paint each comes in: main, trim.
export const PAINTS = {
  biplane: [['#d8323c', '#fff3d6'], ['#2f7fd0', '#ffd23f'], ['#f0dcae', '#d8482f']],
  triplane: [['#e01f2d', '#ffffff'], ['#1f9e86', '#ffe9a8'], ['#7446c9', '#ffd23f']],
  spitfire: [['#4f7d46', '#f2d36b'], ['#b9c7d3', '#e2373f'], ['#2c62b8', '#ffffff']],
  gullwing: [['#28509c', '#f4f7fb'], ['#e9772b', '#fff3d6'], ['#d9dfe6', '#1c7fd6']],
  sabre: [['#cfd9e2', '#ff4a3d'], ['#e4473b', '#ffffff'], ['#5a9a5c', '#ffe26a']],
  delta: [['#e8eef4', '#2979d8'], ['#2fa7a0', '#ffd23f'], ['#d23a8a', '#ffffff']],
  raptor: [['#7e8fa1', '#ff5f4a'], ['#46566e', '#5fe0ff'], ['#c4483a', '#ffd9a0']],
  twinboom: [['#c3ccd4', '#e2373f'], ['#6d8a3c', '#ffe26a'], ['#2d6f9e', '#fff3d6']],
  attacker: [['#5f7a55', '#ffe26a'], ['#8996a3', '#ff5f4a'], ['#b98a52', '#fff3d6']]
};
export const propsOf = name => SHAPES[name]?.props ?? [];

// ---- building -------------------------------------------------------------------------------

const patches = (name, fine) => SHAPES[name].parts.flatMap(part => part.grid(fine).flatMap(grid =>
  part.both ? [grid, { ...grid, cells: grid.cells.map(row => row.map(([x, y, z]) => [-x, y, z])) }] : [grid]));

// The same shape as flat faces, for a browser that has no WebGL.
const rough = {};
export const facesOf = name => rough[name] ??= patches(name, false).flatMap(({ cells, slot }) => cells.slice(1).flatMap((row, i) =>
  row.slice(1).map((_, k) => ({ colour: slot(i), lift: 0, points: [cells[i][k], cells[i][k + 1], row[k + 1], row[k]] }))));
export const coatOf = (name, paint) => ({ ...STOCK, ...SHAPES[name].paint, ...paint });

function mesh(name) {
  const data = [];
  let radius = 0;
  for (const { cells, wrap, kind, slot, uv } of patches(name, true)) {
    const wide = cells[0].length - 1;
    const slopes = cells.map(row => row.map(() => [0, 0, 0]));
    for (let i = 0; i + 1 < cells.length; i++) for (let k = 0; k < wide; k++) {
      const face = cross(minus(cells[i + 1][k + 1], cells[i][k]), minus(cells[i][k + 1], cells[i + 1][k]));
      for (const [a, b] of [[i, k], [i, k + 1], [i + 1, k], [i + 1, k + 1]]) for (let c = 0; c < 3; c++) slopes[a][b][c] += face[c];
    }
    if (wrap) for (const row of slopes) { const sum = row[0].map((value, c) => value + row[wide][c]); row[0] = row[wide] = sum; }
    for (let i = 0; i + 1 < cells.length; i++) for (let k = 0; k < wide; k++) {
      for (const [a, b] of [[i, k], [i, k + 1], [i + 1, k + 1], [i, k], [i + 1, k + 1], [i + 1, k]]) {
        const point = cells[a][b];
        radius = Math.max(radius, Math.hypot(...point));
        data.push(...point, ...unit(slopes[a][b]), slotOf[slot(i)], kind, ...uv(a, b));
      }
    }
  }
  return { data: new Float32Array(data), count: data.length / 10, radius };
}

// ---- drawing --------------------------------------------------------------------------------

const VERTEX = `#version 300 es
in vec3 spot; in vec3 slope; in vec4 stuff;
uniform mat3 turn; uniform vec3 place; uniform float scale;
uniform vec3 eye; uniform vec2 tilt; uniform vec4 frame; uniform vec2 deep;
out vec3 world; out vec3 normal; out vec2 uv; out float up; flat out int slot; flat out int kind;
void main() {
  world = turn * spot * scale + place;
  normal = turn * slope;
  uv = stuff.zw; up = spot.y; slot = int(stuff.x + .5); kind = int(stuff.y + .5);
  vec3 from = world - eye;
  float depth = from.z * tilt.y - from.y * tilt.x, rise = from.y * tilt.y + from.z * tilt.x;
  gl_Position = vec4((from.x * frame.x + frame.y * depth) / frame.w, (rise * frame.x + frame.z * depth) / frame.w, (depth - deep.x) / deep.y * depth, depth);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 world; in vec3 normal; in vec2 uv; in float up; flat in int slot; flat in int kind;
uniform vec3 coat[9]; uniform vec3 eye; uniform vec3 sun; uniform vec3 sky; uniform vec3 edge; uniform vec3 ground;
uniform float gloss; uniform float cloth; uniform float haze; uniform float flash;
out vec4 colour;
// How much of a thin line, repeated every step, falls on this pixel. Lines too fine to see fade out.
float line(float at, float step, float wide) {
  float blur = fwidth(at) + 1e-5;
  float off = abs(fract(at / step + .5) - .5) * step;
  return (1. - smoothstep(wide, wide + blur * 1.2, off)) * clamp(wide * 2.2 / blur, 0., 1.);
}
void main() {
  vec3 n = normalize(normal), view = normalize(eye - world);
  if (dot(n, view) < 0.) n = -n;
  vec3 base = coat[slot];
  if (slot == 5) { colour = vec4(mix(mix(base * 1.5, vec3(1., .95, .8), .35), edge, haze * .5), 1.); return; }
  bool glass = slot == 3, metal = slot == 4;
  float shine = glass ? 1. : metal ? .9 : gloss;
  float seam = 0.;
  if (kind == 1) seam = max(line(uv.y, .13, .0011), line(uv.x + .125, .25, .002) * .6);
  if (kind == 2) {
    seam = cloth > .5 ? line(uv.y, .085, .003) * .8 : max(line(uv.y, .2, .002), line(uv.x - .3, 1., .003));
    seam = max(seam, line(uv.x - .76, 1., .005) * step(.45, uv.y) * step(uv.y, .93) * 1.6);
  }
  if (kind == 4) seam = line(uv.x - .7, 1., .006) * 1.4;
  if (kind == 3) { float bar = line(uv.y, .075, .0035); base = mix(base, coat[2] * 1.6, bar); shine *= 1. - bar; }
  base *= 1. - seam * .28;

  vec3 bounce = reflect(-view, n);
  vec3 above = mix(edge, sky, smoothstep(0., .75, bounce.y));
  vec3 around = mix(ground, above, smoothstep(-.12, .1, bounce.y));
  vec3 light = mix(ground * .4 + .52, sky * .3 + .78, n.y * .5 + .5);
  float day = max(dot(n, sun), 0.), fill = max(dot(n, normalize(vec3(-.35, .55, -.8))), 0.);
  vec3 lit = base * (light * .62 + day * vec3(1., .96, .88) * .6 + fill * .42);
  float rim = pow(1. - max(dot(n, view), 0.), 4.);
  lit = mix(lit, around, clamp((glass ? .38 : metal ? .34 : .03 + shine * .1) + rim * (.18 + shine * .5), 0., .85));
  vec3 half1 = normalize(sun + view), half2 = normalize(normalize(vec3(-.35, .75, -.55)) + view);
  float tight = mix(18., 140., shine);
  lit += (pow(max(dot(n, half1), 0.), tight) * 1.1 + pow(max(dot(n, half2), 0.), tight) * .75) * (.08 + shine * .62);
  lit = mix(lit, edge, haze);
  lit = mix(lit, vec3(1.), flash * .55);
  colour = vec4(lit, 1.);
}`;

const LARGEST = 1000;             // no plane is drawn larger than this, in pixels

// Returns null where WebGL is missing or fails, and the game falls back to flat faces.
export function hangar() {
  let wide = 512, high = 340;      // the sheet, sized to the view it serves
  const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: high });
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const sheet = Object.assign(document.createElement('canvas'), { width: wide, height: high });
  const ink = sheet.getContext('2d');
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  ['spot', 'slope', 'stuff'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('Arcade planes:', gl.getProgramInfoLog(program)); return null; }
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.SCISSOR_TEST);
  const where = {};
  const put = name => where[name] ??= gl.getUniformLocation(program, name);
  const one = value => value.map(part => part / 255);

  const built = {};
  const load = name => built[name] ??= (() => {
    const { data, count, radius } = mesh(name);
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[3, 0], [3, 12], [4, 24]].forEach(([size, from], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 40, from); });
    return { array, count, radius };
  })();

  let lost = false;
  canvas.addEventListener('webglcontextlost', () => { lost = true; });

  // Draws every plane in the list onto the sheet and notes on each where its tile is.
  function paint(list, view) {
    const next = Object.keys(SHAPES).find(name => !built[name]);
    if (next && !lost) load(next);                                // one a frame, so nothing is built mid-flight
    const fit = Math.round(Math.min(2048, Math.max(512, Math.sqrt(view.wide * view.high))) / 64) * 64;
    if (fit !== wide) {
      wide = fit; high = Math.round(fit * .66);
      for (const each of [canvas, sheet]) Object.assign(each, { width: wide, height: high });
    }
    const tiles = [];
    for (const plane of list) {
      plane.tile = null;
      const model = load(plane.name);
      const from = [plane.x - view.eye[0], plane.y - view.eye[1], plane.z - view.eye[2]];
      const depth = from[2] * view.tilt[1] - from[1] * view.tilt[0];
      const ball = model.radius * plane.scale * 1.04;
      if (depth < ball * 1.15) continue;                          // about to pass the camera
      const near = view.focal / Math.sqrt(depth * depth - ball * ball);
      const x = view.middle[0] + from[0] * view.focal / depth, y = view.middle[1] - (from[1] * view.tilt[1] + from[2] * view.tilt[0]) * view.focal / depth;
      const half = Math.ceil(ball * near * 1.06) + 3;
      if (x + half < 0 || x - half > view.wide || y + half < 0 || y - half > view.high) continue;
      tiles.push({ plane, model, depth, ball, x, y, half, size: Math.min(LARGEST, wide, half * 2) });
    }
    if (!tiles.length || lost) return !lost;
    tiles.sort((a, b) => b.size - a.size);
    // Shelves, largest first. If a crowded sky will not fit, everything on the sheet is drawn a little smaller.
    let used;
    for (let share = 1; ; share *= .8) {
      let left = 0, top = 0, shelf = 0;
      for (const tile of tiles) {
        const size = Math.ceil(tile.size * share);
        if (left + size > wide) { left = 0; top += shelf; shelf = 0; }
        Object.assign(tile, { left, top, across: size });
        left += size;
        shelf = Math.max(shelf, size);
      }
      used = top + shelf;
      if (used <= high) break;
    }

    gl.scissor(0, high - used, wide, used);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(put('eye'), view.eye);
    gl.uniform2fv(put('tilt'), view.tilt);
    gl.uniform3fv(put('sun'), view.sun);
    for (const name of ['sky', 'edge', 'ground']) gl.uniform3fv(put(name), one(view[name]));
    for (const { plane, model, depth, ball, x, y, half, left, top, across } of tiles) {
      const shape = SHAPES[plane.name];
      const [sr, cr, sp, cp, sy, cy] = [plane.roll, plane.pitch, plane.yaw].flatMap(value => [Math.sin(value), Math.cos(value)]);
      const turned = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap(([a, b, c]) => {
        const x1 = a * cr + b * sr, y1 = b * cr - a * sr, y2 = y1 * cp + c * sp, z2 = c * cp - y1 * sp;
        return [x1 * cy + z2 * sy, y2, z2 * cy - x1 * sy];
      });
      gl.viewport(left, high - top - across, across, across);
      gl.scissor(left, high - top - across, across, across);
      gl.uniformMatrix3fv(put('turn'), false, turned);
      gl.uniform3f(put('place'), plane.x, plane.y, plane.z);
      gl.uniform1f(put('scale'), plane.scale);
      gl.uniform4f(put('frame'), view.focal, view.middle[0] - x, y - view.middle[1], half);
      gl.uniform2f(put('deep'), depth, ball * 1.1);
      const coat = coatOf(plane.name, plane.paint);
      gl.uniform3fv(put('coat'), SLOTS.flatMap(slot => one(coat[slot])));
      gl.uniform1f(put('gloss'), shape.gloss);
      gl.uniform1f(put('cloth'), shape.cloth ?? 0);
      gl.uniform1f(put('haze'), plane.haze);
      gl.uniform1f(put('flash'), plane.flash ? 1 : 0);
      gl.bindVertexArray(model.array);
      gl.drawArrays(gl.TRIANGLES, 0, model.count);
      plane.tile = [left, top, across, across, x - half, y - half, half * 2, half * 2];
    }
    // Copied across once, so the browser does not fetch the whole drawing again for every plane.
    ink.globalCompositeOperation = 'copy';
    ink.drawImage(canvas, 0, 0, wide, used, 0, 0, wide, used);
    return true;
  }
  return { sheet, paint, close: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}
