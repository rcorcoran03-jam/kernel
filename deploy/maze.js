/* Kernel Lab: the labyrinth game
   ------------------------------------------------------------------
   A small game that opens over the Lab hero from the labyrinth icon.
   lab.js loads this file the first time someone opens it, so visitors
   who never open it download nothing extra.

   Steer a chomping kernel through a round labyrinth, eat every seed,
   keep clear of the dark clouds, then run home to the pomegranate. */
(function () {
  "use strict";
  var TAU = Math.PI * 2;

  /* ---------- the maze ---------- */

  // The maze is rings of corridor round a middle block, h wide and v tall each way from the
  // center. With no block the rings are true circles, like the labyrinth in the hero; with
  // one they stretch into a long oval. This walks a ring clockwise from the top middle:
  // r is how far out it lies, s the distance walked.
  var AHEAD = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0]], OUT = [[0, -1], [1, 0], [0, 1], [-1, 0], [0, -1]];
  function lapOf(f, r) { return 4 * f.h + 4 * f.v + TAU * r; }
  function ringAt(f, r, s) {
    var lap = lapOf(f, r), bend = r * TAU / 4, h = f.h, v = f.v;
    var from = [[0, -v], [h, -v], [h, v], [-h, v], [-h, -v]], flat = [h, 2 * v, 2 * h, 2 * v, h];
    s = ((s % lap) + lap) % lap;
    for (var q = 0; q < 5; q++) {
      var d = AHEAD[q], n = OUT[q], c = from[q];
      if (s <= flat[q] || q === 4) return { x: c[0] + d[0] * s + n[0] * r, y: c[1] + d[1] * s + n[1] * r, tx: d[0], ty: d[1] };
      s -= flat[q];
      if (s <= bend) {
        var a = s / r, co = Math.cos(a), si = Math.sin(a); c = from[q + 1];
        return { x: c[0] + r * (n[0] * co + d[0] * si), y: c[1] + r * (n[1] * co + d[1] * si), tx: d[0] * co - n[0] * si, ty: d[1] * co - n[1] * si };
      }
      s -= bend;
    }
  }
  // The cross corridors, clockwise from the top. Each cuts through the rings at the top,
  // right, bottom or left, so every choice of turn is a true up, down, left or right.
  // A corridor meets ring r at distance d + q quarter turns.
  function crossings(f) {
    var h = f.h, v = f.v, list = [{ d: 0, q: 0, mid: true }];
    if (h) list.push({ d: h, q: 0 });
    if (v) list.push({ d: h, q: 1 });
    list.push({ d: h + v, q: 1, mid: true });
    if (v) list.push({ d: h + 2 * v, q: 1 });
    if (h) list.push({ d: h + 2 * v, q: 2 });
    list.push({ d: 2 * h + 2 * v, q: 2, mid: true });
    if (h) list.push({ d: 3 * h + 2 * v, q: 2 });
    if (v) list.push({ d: 3 * h + 2 * v, q: 3 });
    list.push({ d: 3 * h + 3 * v, q: 3, mid: true });
    if (v) list.push({ d: 3 * h + 4 * v, q: 3 });
    if (h) list.push({ d: 3 * h + 4 * v, q: 4 });
    return list;
  }
  function meets(c, r) { return c.d + c.q * r * TAU / 4; }

  // f: {radius, h, v, arm, tunnel}. Between two cross corridors a stretch of ring is either
  // open at both ends or sealed at both, with the hairpin ends of the hero's labyrinth, so
  // there is never a dead end. Some walls run straight across a cross corridor.
  // With a tunnel, the side corridors run on out of the maze and lead to the opposite side.
  // cells: {i, r, s, x, y, nb:[ids]}. Cell 0 is the middle room, shut until openCenter().
  function buildMaze(f, rand) {
    var R = f.radius, cols = crossings(f), N = cols.length, r, j, k;
    var cells = [{ i: 0, r: 0, s: 0, x: 0, y: 0, nb: [] }], edges = {}, open = {};
    var m = { cells: cells, edges: edges, open: open, form: f, radius: R, cols: cols, sealed: {}, across: {}, gates: [], ends: [] };
    var list = [], sealed = m.sealed, across = m.across;
    function id(r, j) { return r + "," + ((j + N) % N); }
    // does everything still join up, with two ways or more out of every crossing?
    function sound() {
      var seen = {}, queue = [[2, 0]], count = 1, r, j; seen[id(2, 0)] = true;
      function ways(r, j) {
        var w = [];
        if (!sealed[id(r, j)]) w.push([r, (j + 1) % N]);
        if (!sealed[id(r, j - 1)]) w.push([r, (j + N - 1) % N]);
        if (r > 2 && !across[id(r - 1, j)]) w.push([r - 1, j]);
        if (r < R && !across[id(r, j)]) w.push([r + 1, j]);
        return w;
      }
      while (queue.length) {
        var q = queue.pop(), w = ways(q[0], q[1]);
        if (w.length < 2) return false;
        w.forEach(function (n) { if (!seen[id(n[0], n[1])]) { seen[id(n[0], n[1])] = true; count++; queue.push(n); } });
      }
      return count === (R - 1) * N;
    }
    for (r = 3; r < R; r++) for (j = 0; j < N; j++) list.push([r, j]);
    var most = Math.round(list.length * 0.4);
    shuffle(list, rand).forEach(function (q) {
      var e = id(q[0], q[1]);
      if (most <= 0 || sealed[id(q[0] - 1, q[1])] || sealed[id(q[0] + 1, q[1])]) return;
      sealed[e] = true; most--;
    });
    list = [];
    for (r = 2; r < R; r++) for (j = 0; j < N; j++) list.push([r, j]);
    most = Math.round(list.length * 0.45);
    shuffle(list, rand).forEach(function (q) {
      if (most <= 0) return;
      across[id(q[0], q[1])] = true;
      if (sound()) most--; else delete across[id(q[0], q[1])];
    });

    function add(r, s, x, y) { var c = { i: cells.length, r: r, s: s, x: x, y: y, nb: [] }; cells.push(c); return c; }
    function onRing(r, s) { var p = ringAt(f, r, s); return add(r, s, p.x, p.y); }
    function link(a, b, e, on) { a.nb.push(b.i); b.nb.push(a.i); e.a = a.i; edges[key(a.i, b.i)] = e; if (on) open[key(a.i, b.i)] = true; }
    var at = {};
    for (r = 2; r <= R; r++) for (j = 0; j < N; j++) at[id(r, j)] = onRing(r, meets(cols[j], r));
    for (r = 2; r <= R; r++) for (j = 0; j < N; j++) {
      var a = at[id(r, j)], b = at[id(r, j + 1)];
      if (r < R) link(a, at[id(r + 1, j)], { len: 1 }, !across[id(r, j)]);
      if (sealed[id(r, j)]) continue;
      var gap = (j === N - 1 ? lapOf(f, r) : b.s) - a.s, steps = Math.max(1, Math.round(gap)), prev = a;
      for (k = 1; k <= steps; k++) {
        var n = k === steps ? b : onRing(r, a.s + gap * k / steps);
        link(prev, n, { du: gap / steps, len: gap / steps }, true); prev = n;
      }
    }
    var mids = [];
    cols.forEach(function (c, i) { if (c.mid) mids.push(at[id(2, i)]); if (c.mid && c.q === 2) m.start = at[id(R, i)].i; });
    mids.forEach(function (c) { link(cells[0], c, { len: Math.hypot(c.x, c.y) }, false); });
    m.gates = [mids[0].i, mids[3].i, mids[1].i, mids[2].i];
    if (f.tunnel) {
      [1, -1].forEach(function (way) {
        var last = cells.filter(function (c) { return c.r === R && Math.abs(c.y) < 1e-6 && c.x * way > 0; })[0];
        for (k = 1; k <= f.arm; k++) { var c = add(R + k, 0, way * (f.h + R + k), 0); link(last, c, { len: 1 }, true); last = c; }
        m.ends.push(last);
      });
      link(m.ends[0], m.ends[1], { len: 2, wrap: true }, true);
    }
    return m;
  }
  function openCenter(m) { m.cells[0].nb.forEach(function (j) { m.open[key(0, j)] = true; }); }

  function key(a, b) { return a < b ? a + "-" + b : b + "-" + a; }
  function shuffle(list, rand) {
    for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  }
  function exits(m, i) { return m.cells[i].nb.filter(function (j) { return m.open[key(i, j)]; }); }

  function span(m, a, b) { return m.edges[key(a, b)].len; }   // corridor length between two neighbors
  // walking distance from every cell to one cell
  function distances(m, to) {
    var d = m.cells.map(function () { return Infinity; }), queue = [to];
    d[to] = 0;
    while (queue.length) {
      var i = queue.shift();
      exits(m, i).forEach(function (j) {
        var nd = d[i] + span(m, i, j);
        if (nd < d[j] - 1e-9) { d[j] = nd; queue.push(j); }
      });
    }
    return d;
  }

  /* ---------- the game ---------- */

  // Three looks to compare. h, v: how far the rings stretch, wide on a desktop and tall on
  // a phone. arm: how far the side paths run out. most: the most rings.
  var LOOKS = {
    a: { name: "Round", h: 0, v: 0, arm: 1, most: 7, ratio: 1.16, tallRatio: 1.12 },
    b: { name: "Deco frame", h: 0, v: 0, arm: 5, most: 7, ratio: 1.72, tallRatio: 1, frame: true, wide: true },
    c: { name: "Wide oval", h: 4, v: 2, arm: 1, most: 6, ratio: 1.6, tallRatio: 0.86, wide: true }
  };

  function start(root) {
    var canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
    var overlay = root.querySelector(".mz-over"), overTitle = root.querySelector(".mz-over-t"), overText = root.querySelector(".mz-over-p");
    var go = root.querySelector(".mz-go"), pauseBtn = root.querySelector(".mz-pause"), wander = root.querySelector(".mz-wander input");
    var elChamber = root.querySelector("[data-mz=chamber]"), elScore = root.querySelector("[data-mz=score]"), elBest = root.querySelector("[data-mz=best]");
    var elLives = root.querySelector(".mz-lives"), say = root.querySelector(".mz-say");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");
    var phone = window.matchMedia("(max-width: 640px)");
    var SPEED = 4.6;              // the kernel, in corridor widths a second
    var PALE = 7, READY = 1.3, FALL = 1.1;   // seconds
    var KEEP_TURN = 1.6;          // how long an early turn is remembered
    var mark = readMark();

    var first = +(/[?&]chamber=(\d)/.exec(location.search) || [])[1] || 1;   // preview only
    var chamber = 1, score = 0, lives = 3, best = 0, state = "idle";
    var m, me, want, seeds, total, eaten, clouds, pale, streak, ready, fallAt, home, time, winAt, last = 0, raf = 0, size = 0, tall = 0, walls = null;
    var look = LOOKS[(/[?&]maze=([abc])/.exec(location.search) || [])[1]] || LOOKS.a;
    try { best = parseInt(localStorage.getItem("kernel-maze-score"), 10) || 0; } catch (e) { /* private mode: no best score */ }

    // the pomegranate from the logo at the top of the page
    function readMark() {
      var p = document.querySelector(".lk-icon path"), out = { shell: null, seeds: [] };
      if (p && window.Path2D) out.shell = new Path2D(p.getAttribute("d"));
      Array.prototype.forEach.call(document.querySelectorAll(".lk-icon ellipse"), function (e) {
        function v(n) { return parseFloat(e.getAttribute(n)); }
        var rot = /rotate\(([-\d.]+)/.exec(e.getAttribute("transform") || "");
        out.seeds.push({ x: v("cx"), y: v("cy"), rx: v("rx"), ry: v("ry"), a: rot ? rot[1] * Math.PI / 180 : 0 });
      });
      out.home = out.seeds.shift() || { x: 647, y: 682, rx: 74, ry: 117, a: 0 };
      // fill the rest in clockwise from the top as seeds are eaten
      function turn(q) { return (Math.atan2(q.y - out.home.y, q.x - out.home.x) + TAU * 1.25 + 0.2) % TAU; }
      out.seeds.sort(function (a, b) { return turn(a) - turn(b); });
      return out;
    }

    // the shape of this chamber. The side paths open from chamber 2
    function form() {
      var small = phone.matches, r = small ? 5 : Math.min(4 + chamber, look.most);
      return { radius: r, h: small ? 0 : look.h, v: small ? look.v : 0, arm: small ? 1 : look.arm, tunnel: chamber > 1 };
    }
    function newGame() { chamber = first; score = 0; lives = 3; newChamber(); }
    function newChamber() {
      m = buildMaze(form(), Math.random); walls = null;
      seeds = {}; total = 0; eaten = 0; home = false; time = 0; winAt = 0;
      m.cells.forEach(function (c) { if (c.i) { seeds[c.i] = 1; total++; } });
      // four gold seeds, one to a quarter, away from the center
      for (var q = 0; q < 4; q++) {
        var spots = m.cells.filter(function (c) { return c.r >= m.radius - 1 && c.x * (q % 2 ? 1 : -1) > 0 && c.y * (q > 1 ? 1 : -1) > 0; });
        seeds[spots[Math.floor(Math.random() * spots.length)].i] = 2;
      }
      takePlaces();
      delete seeds[me.at]; total--;
      paintSide();
    }
    // everyone back to the start: a new chamber, or a life lost
    function takePlaces() {
      me = { waiting: true, at: m.start, to: null, back: null, t: 0, face: { x: 1, y: 0 }, off: false };
      want = null; pale = 0; streak = 0; ready = READY; fallAt = 0;
      var count = chamber === 1 ? 2 : chamber < 4 ? 3 : 4;
      clouds = [];
      // they gather round the pomegranate, starting on the far side from the kernel
      for (var i = 0; i < count; i++) clouds.push({ at: m.gates[i], to: null, back: null, t: 0, wait: 0.4 + i * 1.8, kind: i, gone: 0 });
    }

    /* ---------- moving, shared by the kernel and the clouds ---------- */

    function pos(i) { return m.cells[i]; }
    // which way the corridor runs on screen, part of the way (t) from cell a to cell b
    function along(a, b, t) {
      var e = m.edges[key(a, b)], A = m.cells[a], B = m.cells[b], way = e.a === a ? 1 : -1;
      if (e.du) { var p = ringAt(m.form, A.r, A.s + e.du * way * t); return { x: p.tx * way, y: p.ty * way }; }
      if (e.wrap) return { x: way, y: 0 };
      // between rings it is straight up, down, left or right
      var x = B.x - A.x, y = B.y - A.y;
      return Math.abs(x) > Math.abs(y) ? { x: x > 0 ? 1 : -1, y: 0 } : { x: 0, y: y > 0 ? 1 : -1 };
    }
    // the open way that best fits a screen direction, if one fits at least this well
    function wayOut(from, list, dir, fit) {
      var found = null;
      list.forEach(function (j) { var h = along(from, j, 0), dot = h.x * dir.x + h.y * dir.y; if (dot > fit) { fit = dot; found = j; } });
      return found;
    }
    function where(o) {
      var A = pos(o.at);
      if (o.to === null) return A;
      var e = m.edges[key(o.at, o.to)], B = pos(o.to);
      if (e.du) return ringAt(m.form, A.r, A.s + e.du * (e.a === o.at ? 1 : -1) * o.t);
      // out at one side of the maze, in at the other
      if (e.wrap) return { x: o.t < 0.5 ? A.x + (A.x > 0 ? 1 : -1) * o.t * e.len : B.x + (B.x > 0 ? 1 : -1) * (1 - o.t) * e.len, y: 0 };
      return { x: A.x + (B.x - A.x) * o.t, y: A.y + (B.y - A.y) * o.t };
    }
    function turnBack(o) { var at = o.at; o.at = o.to; o.to = at; o.back = o.at; o.t = 1 - o.t; }
    // carry something along; choose(o) names the next cell whenever it stands in one
    function move(o, dist, choose, arrived) {
      for (var guard = 0; dist > 0 && guard < 20; guard++) {
        if (o.to === null) {
          var j = choose(o);
          if (j === null) return;
          o.back = o.at; o.to = j; o.t = 0;
        }
        var len = span(m, o.at, o.to), need = (1 - o.t) * len;
        if (dist < need) { o.t += dist / len; return; }
        dist -= need;
        var came = o.at; o.at = o.to; o.to = null; o.t = 0; o.back = came;
        if (arrived && arrived()) return;
      }
    }

    /* ---------- the kernel ---------- */

    // up, down, left or right on the screen, whichever is closest
    function steer(x, y, held) {
      if (!x && !y) return;
      want = Math.abs(x) > Math.abs(y) ? { x: x > 0 ? 1 : -1, y: 0, held: held } : { x: 0, y: y > 0 ? 1 : -1, held: held };
      want.at = time; me.off = true;
      if (me.to) {   // not at rest, and not already stepping into the center (cell 0)
        // part way along a corridor: turn round if that is what the direction means here,
        // unless it is also the next turning, just ahead
        var h = along(me.at, me.to, me.t);
        if (h.x * want.x + h.y * want.y < -0.5 && !turningAhead()) {
          turnBack(me); h = along(me.at, me.to, me.t); me.face = h;
          if (!held) want = null;
        }
      }
    }
    function turningAhead() {
      var from = me.at, to = me.to, left = (1 - me.t) * span(m, from, to);
      while (left < 1.3) {
        var on = exits(m, to).filter(function (j) { return j !== from; });
        if (on.length !== 1) return wayOut(to, on, want, 0.9) !== null;
        from = to; to = on[0]; left += span(m, from, to);
      }
      return false;
    }
    // the direction you asked for is taken at the first opening. Until then it follows
    // the corridor round, and it waits where the way splits and nothing lies straight on
    function nextForMe() {
      if (!me.off) return null;
      if (want && !want.held && time - want.at > KEEP_TURN) want = null;
      var all = exits(m, me.at), moving = me.back !== null && !me.waiting, j = null;
      var on = moving ? all.filter(function (q) { return q !== me.back; }) : all;
      if (moving) { var b = along(me.at, me.back, 0); me.face = { x: -b.x, y: -b.y }; }
      if (want) j = wayOut(me.at, on, want, moving ? 0.8 : 0.35);
      if (j !== null) { if (!want.held && (on.length > 1 || !moving)) want = null; }
      else if (moving) j = on.length === 1 ? on[0] : wayOut(me.at, on, me.face, 0.8);
      me.waiting = j === null;
      return j;
    }
    function eat() {
      var s = seeds[me.at];
      if (s) {
        delete seeds[me.at]; eaten++; score += s === 2 ? 50 : 10;
        if (s === 2 && !wander.checked) { pale = PALE; streak = 0; clouds.forEach(function (c) { if (c.to !== null && !c.gone) turnBack(c); }); }
        if (eaten === total) { home = true; openCenter(m); walls = null; tell("Every seed eaten. The center is open: run home."); }
        paintSide();
      }
      if (me.at === 0) { win(); return true; }
    }

    /* ---------- the dark clouds ---------- */

    function nextForCloud(c) {
      var on = exits(m, c.at).filter(function (j) { return j !== c.back && j !== 0; });
      if (!on.length) on = exits(m, c.at).filter(function (j) { return j !== 0; });
      if (on.length === 1) return on[0];
      // they drift for a while, then hunt for a while; later chambers hunt more
      var hunting = (time + c.kind * 2) % 16 > Math.max(3, 7 - chamber * 0.6);
      var stray = c.kind === 2 ? 0.55 : Math.max(0.08, 0.34 - chamber * 0.04);
      if (pale <= 0 && (!hunting || Math.random() < stray)) return on[Math.floor(Math.random() * on.length)];
      var goal = me.at;
      if (c.kind === 1 && pale <= 0) {   // this one tries to cut the kernel off
        var p = where(me), nearest = Infinity;
        m.cells.forEach(function (q) { if (!q.i) return; var z = pos(q.i), far = Math.hypot(z.x - p.x - me.face.x * 2.5, z.y - p.y - me.face.y * 2.5); if (far < nearest) { nearest = far; goal = q.i; } });
      }
      var d = distances(m, goal);
      on.sort(function (a, b) { return pale > 0 ? d[b] - d[a] : d[a] - d[b]; });
      return on[0];
    }
    function moveClouds(dt) {
      if (wander.checked) return false;
      pale = Math.max(0, pale - dt);
      var p = where(me), caught = false;
      clouds.forEach(function (c) {
        if (c.gone > 0) {   // blown away: gathers again by the center
          c.gone -= dt;
          if (c.gone <= 0) { c.gone = 0; c.at = m.gates[c.kind]; c.to = c.back = null; c.t = 0; c.wait = 0.8; }
          return;
        }
        if (c.wait > 0) c.wait -= dt;
        else move(c, dt * SPEED * (pale > 0 ? 0.5 : Math.min(0.92, 0.6 + chamber * 0.04)) * (pos(c.at).r > m.radius ? 0.6 : 1), nextForCloud);
        var q = where(c);
        if (Math.hypot(q.x - p.x, q.y - p.y) > 0.6) return;
        if (pale > 0) { streak++; score += 100 * Math.pow(2, streak); c.gone = 4; paintSide(); }
        else caught = true;
      });
      return caught;
    }

    /* ---------- states ---------- */

    function tell(t) { say.textContent = t; }
    function show(title, text, button) {
      overTitle.textContent = title; overText.textContent = text; go.textContent = button;
      overlay.hidden = false; pauseBtn.hidden = true; canvas.classList.remove("is-live");
    }
    function letGo() { want = null; me.off = false; keys = {}; touch = null; }
    function play() {
      state = "play"; overlay.hidden = true; pauseBtn.hidden = false; canvas.classList.add("is-live");
      canvas.focus({ preventScroll: true });
      // the whole maze should be on screen, clear of the sticky menu, before the clouds move
      var b = canvas.getBoundingClientRect();
      if (b.top < 0 || b.bottom > window.innerHeight) canvas.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "center" });
      ready = Math.max(ready, 0.8);
      run();
    }
    function pause() {
      if (state !== "play") return;
      state = "paused"; letGo();
      show("Paused", "The clouds will wait.", "Keep going");
    }
    function keepBest() {
      if (wander.checked || score <= best) return;
      best = score;
      try { localStorage.setItem("kernel-maze-score", String(best)); } catch (e) { /* private mode */ }
    }
    function win() {
      state = "won"; winAt = time; letGo(); score += 500; keepBest(); paintSide();
      tell("Chamber " + chamber + " complete. Score " + score + ".");
      setTimeout(function () {
        if (state !== "won") return;
        show("Home at the core", "Chamber " + chamber + " cleared, " + score + " points so far.", "Next chamber");
        if (root.contains(document.activeElement)) go.focus({ preventScroll: true });
      }, still.matches ? 300 : 1900);
    }
    function caught() {
      lives--; fallAt = time; letGo(); paintSide();
      tell(lives ? "Caught by a cloud. Lives left: " + lives + "." : "Caught by a cloud.");
    }
    function afterFall() {
      if (lives > 0) { takePlaces(); return; }
      state = "lost"; keepBest(); paintSide();
      show("Clouded over", "You reached chamber " + chamber + " with " + score + " points.", "Play again");
      if (root.contains(document.activeElement)) go.focus({ preventScroll: true });
    }
    function paintSide() {
      elChamber.textContent = chamber; elScore.textContent = score; elBest.textContent = best;
      elLives.setAttribute("aria-label", "Lives left: " + lives);
      Array.prototype.forEach.call(elLives.children, function (n, i) { n.classList.toggle("is-spent", i >= lives); });
      elLives.classList.toggle("is-off", wander.checked);
    }
    go.addEventListener("click", function () {
      if (state === "won") { chamber++; newChamber(); }
      else if (state === "lost") newGame();
      play();
    });
    // keep focus on the maze when the pause button is pressed, so blur does not pause first
    pauseBtn.addEventListener("mousedown", function (e) { e.preventDefault(); });
    pauseBtn.addEventListener("click", function () { pause(); go.focus({ preventScroll: true }); });
    wander.addEventListener("change", function () { paintSide(); draw(); });

    /* ---------- input ---------- */

    var DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
    var keys = {}, touch = null;
    canvas.addEventListener("keydown", function (e) {
      if (state !== "play" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); pause(); go.focus({ preventScroll: true }); return; }
      if (!DIRS[e.code]) return;
      e.preventDefault();
      if (e.repeat || keys[e.code]) return;
      keys[e.code] = true; steer(DIRS[e.code][0], DIRS[e.code][1], true);
    });
    canvas.addEventListener("keyup", function (e) {
      if (!keys[e.code]) return;
      delete keys[e.code];
      var still = Object.keys(keys);   // a key still held takes over again
      if (still.length) steer(DIRS[still[still.length - 1]][0], DIRS[still[still.length - 1]][1], true);
      else if (want) want.held = false;
    });
    canvas.addEventListener("blur", pause);

    // touch or mouse: swipe to turn, or tap to head toward a spot
    canvas.addEventListener("pointerdown", function (e) {
      if (state !== "play" || touch) return;
      touch = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!touch || touch.id !== e.pointerId || state !== "play") return;
      var x = e.clientX - touch.x, y = e.clientY - touch.y, l = Math.hypot(x, y);
      if (l < 14) return;
      // steer again only when the direction really changes
      if (!touch.dragged || (x * touch.dx + y * touch.dy) / l < 0.9) { touch.dx = x / l; touch.dy = y / l; steer(x, y, false); }
      touch.dragged = true;
      // the start point follows the finger, so the next turn is always a short move
      if (l > 34) { touch.x = e.clientX - x / l * 34; touch.y = e.clientY - y / l * 34; }
    });
    function lift(e) {
      if (!touch || touch.id !== e.pointerId) return;
      if (e.type === "pointerup" && !touch.dragged && state === "play") {
        var b = canvas.getBoundingClientRect(), p = where(me), u = unit() * b.width / size;
        steer(e.clientX - b.left - b.width / 2 - p.x * u, e.clientY - b.top - b.height / 2 - p.y * u, false);
      }
      touch = null;
    }
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);

    document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
    root.addEventListener("toggle", function () { if (root.hidden) pause(); else { fit(); draw(); } });
    if ("IntersectionObserver" in window) new IntersectionObserver(function (en) { if (!en[en.length - 1].isIntersecting) pause(); }).observe(canvas);

    /* ---------- drawing ---------- */

    function fit() {
      var w = canvas.clientWidth, h = canvas.clientHeight; if (!w) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = w; tall = h; walls = null;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // pixels in one corridor width
    function unit() {
      var f = m.form, rim = look.frame ? 1.25 : 0.62;
      return Math.min(size / 2 / (f.h + f.radius + f.arm + 0.56), (tall / 2 - 2) / (f.v + f.radius + rim));
    }
    function oval(x, y, rx, ry, a) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, TAU); ctx.fill(); }

    // The walls and everything round them are drawn once and kept, in the hero's gold hairlines.
    function drawWalls(g, u) {
      var f = m.form, R = m.radius, N = m.cols.length, HALF = 0.5, CURL = 0.45, dots = [];
      var dpr = walls.width / size, edgeX = size / 2 / u, edgeY = tall / 2 / u;
      g.setTransform(dpr * u, 0, 0, dpr * u, walls.width / 2, walls.height / 2);   // from here on, one unit is one corridor
      var gold = g.createLinearGradient(-edgeY, edgeY, edgeY, -edgeY);
      [[0, "#B98C40"], [0.26, "#D2AA5A"], [0.45, "#F3D58C"], [0.6, "#CDA04B"], [0.78, "#EBC677"], [1, "#C2954A"]].forEach(function (c) { gold.addColorStop(c[0], c[1]); });
      g.strokeStyle = g.fillStyle = gold; g.lineCap = "round"; g.lineJoin = "round";
      function ink(px, alpha) { g.lineWidth = px / u; g.globalAlpha = alpha; }
      function trace(w, from, to) {
        var steps = Math.max(2, Math.ceil((to - from) * 6));
        for (var i = 0; i <= steps; i++) { var p = ringAt(f, w, from + (to - from) * i / steps); g[i ? "lineTo" : "moveTo"](p.x, p.y); }
      }
      function isOpen(r, j) { return r === 1 ? home && m.cols[j].mid : r === R ? f.tunnel && m.cols[j].mid && m.cols[j].q % 2 === 1 : !m.across[r + "," + j]; }
      function shutLane(r, j) { return !!m.sealed[r + "," + ((j + N) % N)]; }

      for (var r = 1; r <= R; r++) {
        var w = r + 0.5, cuts = [], lap = lapOf(f, w), strong = r === R || r === 1 || (R - r) % 3 === 0;
        for (var j = 0; j < N; j++) {
          if (!isOpen(r, j)) continue;
          var s = meets(m.cols[j], w);
          // beside a sealed stretch the wall bends away into the hairpin
          var left = shutLane(r, j - 1) || shutLane(r + 1, j - 1), right = shutLane(r, j) || shutLane(r + 1, j);
          cuts.push([s - HALF - (left ? CURL : 0), s + HALF + (right ? CURL : 0)]);
        }
        g.beginPath();
        if (!cuts.length) { trace(w, 0, lap); g.closePath(); }
        cuts.forEach(function (c, i) { trace(w, c[1], i + 1 < cuts.length ? cuts[i + 1][0] : cuts[0][0] + lap); });
        ink(strong ? 2.1 : 1.4, strong ? 0.95 : 0.8); g.stroke();
      }
      // the sealed stretches: a hairpin at each end, and a finer one nested inside
      Object.keys(m.sealed).forEach(function (id) {
        var q = id.split(","), r = +q[0], j = +q[1], a = m.cols[j], b = m.cols[(j + 1) % N];
        [[0.5, 1.4, 0.8], [0.2, 0.8, 0.45]].forEach(function (nest) {
          var d = nest[0], inset = HALF + CURL + (0.5 - d) * 0.6, curl = CURL * d * 2, ends = [];
          [r - d, r + d].forEach(function (w) {
            var from = meets(a, w) + inset, to = (j === N - 1 ? lapOf(f, w) : meets(b, w)) - inset;
            if (from > to) from = to = (from + to) / 2;
            if (d < 0.5) { g.beginPath(); trace(w, from, to); ink(nest[1], nest[2]); g.stroke(); }
            ends.push([ringAt(f, w, from), ringAt(f, w, to)]);
          });
          g.beginPath();
          [0, 1].forEach(function (end) {
            var p = ends[0][end], q = ends[1][end], k = (end ? 1 : -1) * curl * 4 / 3;
            g.moveTo(p.x, p.y); g.bezierCurveTo(p.x + p.tx * k, p.y + p.ty * k, q.x + q.tx * k, q.y + q.ty * k, q.x, q.y);
            if (d === 0.5) dots.push([(p.x + q.x) / 2 + p.tx * k * 0.75, (p.y + q.y) / 2 + p.ty * k * 0.75]);
          });
          ink(nest[1], nest[2]); g.stroke();
        });
      });
      // the side paths out of the maze, or their place in the frame while they are shut
      var rim = f.h + R + 0.5, far = edgeX + 0.1;
      [1, -1].forEach(function (way) {
        g.beginPath();
        [-1, 1].forEach(function (up) { g.moveTo(way * rim, up * 0.5); g.lineTo(way * far, up * 0.5); });
        if (f.tunnel) { ink(1.6, 0.85); g.stroke(); } else if (look.frame) { ink(1, 0.4); g.stroke(); }
      });
      // a long middle room gets a pinstripe and a few chevrons pointing home
      if (f.h || f.v) {
        g.beginPath(); trace(1.3, 0, lapOf(f, 1.3)); g.closePath(); ink(0.8, 0.4); g.stroke();
        g.beginPath();
        [1, -1].forEach(function (way) {
          for (var k = 0; k < (f.h ? 3 : 2); k++) {
            var x = way * (1.75 + k * 0.55), w = 0.3 + k * 0.12, pts = [[x + way * w, -w], [x, 0], [x + way * w, w]];
            pts.forEach(function (p, i) { g[i ? "lineTo" : "moveTo"](f.h ? p[0] : p[1], f.h ? p[1] : p[0]); });
          }
        });
        ink(0.9, 0.4); g.stroke();
      }
      // sunburst ticks outside the outer wall
      g.beginPath();
      var lapR = lapOf(f, R + 0.5), ticks = Math.round(lapR / 0.42);
      for (var t = 0; t < ticks; t++) {
        var p = ringAt(f, R + 0.5, lapR * t / ticks), len = t % 3 ? 0.1 : 0.2;
        if (Math.abs(p.y) < 0.75) continue;
        g.moveTo(p.x + p.ty * 0.13, p.y - p.tx * 0.13); g.lineTo(p.x + p.ty * (0.13 + len), p.y - p.tx * (0.13 + len));
      }
      ink(0.8, 0.5); g.stroke();
      if (look.frame) drawFrame(g, ink, f.h + R, edgeX, edgeY);
      // six small lights on the hairpins, spread round the maze
      dots.sort(function (p, q) { return Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]); });
      for (var n = 0; n < Math.min(6, dots.length); n++) {
        var dot = dots[Math.floor(n * dots.length / Math.min(6, dots.length))];
        g.save(); g.translate(dot[0], dot[1]);
        var glow = g.createRadialGradient(0, 0, 0, 0, 0, 0.8);
        glow.addColorStop(0, "rgba(246,220,152,0.34)"); glow.addColorStop(0.4, "rgba(226,189,114,0.1)"); glow.addColorStop(1, "rgba(226,189,114,0)");
        g.globalAlpha = 1; g.fillStyle = glow; g.fillRect(-0.8, -0.8, 1.6, 1.6);
        g.fillStyle = "#F3D58C"; g.beginPath(); g.moveTo(0, -0.13); g.lineTo(0.08, 0); g.lineTo(0, 0.13); g.lineTo(-0.08, 0); g.fill();
        g.restore();
      }
    }
    // the hero's Art Deco surround: stepped frame, long diamond, diagonal bands
    function drawFrame(g, ink, R, edgeX, edgeY) {
      g.save();
      // only outside the maze, and clear of the side paths
      g.beginPath(); g.rect(-edgeX, -edgeY, edgeX * 2, edgeY * 2); g.arc(0, 0, R + 0.86, 0, TAU, true); g.clip();
      g.beginPath(); g.rect(-edgeX, -edgeY, edgeX * 2, edgeY - 0.5); g.rect(-edgeX, 0.5, edgeX * 2, edgeY); g.clip();
      function stepped(x, y, step) {
        g.beginPath();
        [[1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(function (c, i) {
          var pts = [[x - 3 * step, y], [x - 3 * step, y - step], [x - 2 * step, y - step], [x - 2 * step, y - 2 * step], [x - step, y - 2 * step], [x - step, y - 3 * step], [x, y - 3 * step]];
          if (i % 2) pts.reverse();
          pts.forEach(function (p, k) { g[i || k ? "lineTo" : "moveTo"](p[0] * c[0], p[1] * c[1]); });
        });
        g.closePath(); g.stroke();
      }
      var X = edgeX - 0.5, Y = edgeY - 0.12;
      ink(1.5, 0.75); stepped(X - 0.2, Y - 0.2, 0.32);
      ink(0.7, 0.5); stepped(X, Y, 0.32);
      ink(0.6, 0.35); stepped(X - 1, Y - 1, 0.32);
      // the diamond
      [[0, 1.2, 0.6], [0.35, 0.6, 0.4]].forEach(function (d) {
        var w = edgeX - 0.1 - d[0], h = (edgeX - d[0]) * 0.78;
        g.beginPath(); g.moveTo(w, 0); g.lineTo(0, h); g.lineTo(-w, 0); g.lineTo(0, -h); g.closePath(); ink(d[1], d[2]); g.stroke();
      });
      // double bands from the corners toward the center, with chevrons riding them
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (c) {
        var a = Math.atan2(c[1] * (Y - 0.6), c[0] * (X - 0.6)), l = Math.hypot(X - 0.9, Y - 0.9);
        g.save(); g.rotate(a);
        g.beginPath(); [-0.24, -0.12, 0.12, 0.24].forEach(function (o) { g.moveTo(R, o); g.lineTo(l, o); }); ink(0.8, 0.5); g.stroke();
        g.beginPath();
        for (var k = 0; k < 4; k++) { var x = R + 1.6 + k * 0.7, w = 0.5 + k * 0.08; g.moveTo(x - w, -w); g.lineTo(x, 0); g.lineTo(x - w, w); }
        ink(0.8, 0.4); g.stroke(); g.restore();
      });
      // stepped boxes where the side paths cross the frame
      g.beginPath();
      [1, -1].forEach(function (way) {
        g.rect(way * (X - 0.55) - 0.16, -1.15, 0.32, 2.3); g.rect(way * (X - 1.1) - 0.13, -0.88, 0.26, 1.76);
      });
      ink(1, 0.65); g.stroke();
      g.restore();
    }

    // the logo's pomegranate: its seeds fill in as the maze empties
    function drawHome(u) {
      var s = 1.12 * u / 610, full = Math.floor(eaten / total * mark.seeds.length + 1e-6);
      ctx.save(); ctx.scale(s, s); ctx.translate(-mark.home.x, -mark.home.y); ctx.fillStyle = "#D2AA5A";
      mark.seeds.forEach(function (q, i) { ctx.globalAlpha = i < full ? 1 : 0.16; oval(q.x, q.y, q.rx, q.ry, q.a); });
      ctx.globalAlpha = home ? 1 : 0.7;
      if (state === "won") { ctx.fillStyle = "#FFFDF7"; oval(mark.home.x, mark.home.y, mark.home.rx, mark.home.ry, 0); ctx.fillStyle = "#D2AA5A"; }
      if (mark.shell) { ctx.scale(0.5, 0.5); ctx.translate(0, 2508); ctx.scale(0.1, -0.1); ctx.fill(mark.shell, "evenodd"); }
      ctx.restore();
    }

    // the chomping kernel: the pomegranate mark in profile, crown up, mouth first
    function drawKernel(u) {
      var p = where(me), left = 1;
      if (fallAt) left = Math.max(0, 1 - (time - fallAt) / (FALL * 0.8));
      if (!left) return;
      var r = u * 0.36 * left, bite = still.matches ? 0.5 : 0.08 + 0.62 * Math.abs(Math.sin(time * 9));
      if (me.to === null && !still.matches) bite = 0.35;
      ctx.save(); ctx.globalAlpha = left; ctx.translate(p.x * u, p.y * u);
      var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, u * 0.85);
      glow.addColorStop(0.3, "rgba(240,199,110,0.32)"); glow.addColorStop(1, "rgba(240,199,110,0)");
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, u * 0.85, 0, TAU); ctx.fill();
      ctx.rotate(Math.atan2(me.face.y, me.face.x));
      if (me.face.x < -0.01) ctx.scale(1, -1);   // keep the crown on top when facing left
      ctx.fillStyle = "#F0C76E";
      ctx.beginPath(); ctx.moveTo(r * 0.12, 0); ctx.arc(0, 0, r, bite, TAU - bite); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-r * 0.42, -r * 0.8); ctx.lineTo(-r * 0.58, -r * 1.5); ctx.lineTo(-r * 0.2, -r * 1.2);
      ctx.lineTo(0, -r * 1.65); ctx.lineTo(r * 0.2, -r * 1.2); ctx.lineTo(r * 0.58, -r * 1.5); ctx.lineTo(r * 0.42, -r * 0.8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#28362E"; oval(r * 0.08, -r * 0.5, r * 0.12, r * 0.17, 0);
      ctx.restore();
    }

    function drawCloud(c, u) {
      if (c.gone) return;
      var p = where(c), r = u * 0.4, bob = still.matches ? 0 : Math.sin(time * 2.4 + c.kind * 1.7) * u * 0.04;
      // pale while it can be eaten, flickering back just before that ends
      var soft = pale > 0 && (pale > 2 || still.matches || Math.floor(pale * 4) % 2 === 1);
      ctx.save(); ctx.translate(p.x * u, p.y * u + bob);
      ctx.beginPath();
      [[-0.52, 0.2, 0.42], [-0.2, -0.26, 0.5], [0.34, -0.16, 0.45], [0.58, 0.24, 0.38], [0.04, 0.28, 0.46]].forEach(function (b) {
        ctx.moveTo((b[0] + b[2]) * r, b[1] * r); ctx.arc(b[0] * r, b[1] * r, b[2] * r, 0, TAU);
      });
      ctx.globalAlpha = soft ? 0.5 : 1;
      ctx.lineWidth = u > 26 ? 3 : 2.4; ctx.strokeStyle = soft ? "#EFEADB" : "#8FA095"; ctx.stroke();   // drawn first, so only the outer edge shows
      ctx.globalAlpha = 1; ctx.fillStyle = soft ? "#C9D1BC" : "#0E1412"; ctx.fill();
      // eyes follow the kernel
      var k = where(me), l = Math.hypot(k.x - p.x, k.y - p.y) || 1, ex = (k.x - p.x) / l * r * 0.07, ey = (k.y - p.y) / l * r * 0.07;
      ctx.fillStyle = soft ? "#4A564E" : "#F7F1E8";
      oval(-r * 0.2 + ex, ey, r * 0.1, soft ? r * 0.06 : r * 0.16, 0); oval(r * 0.24 + ex, ey, r * 0.1, soft ? r * 0.06 : r * 0.16, 0);
      ctx.restore();
    }

    function draw() {
      if (!size) return;
      var u = unit(), won = state === "won";
      if (!walls) { walls = document.createElement("canvas"); walls.width = canvas.width; walls.height = canvas.height; drawWalls(walls.getContext("2d"), u); }
      ctx.clearRect(0, 0, size, tall);
      ctx.drawImage(walls, 0, 0, size, tall);
      ctx.save(); ctx.translate(size / 2, tall / 2);
      drawHome(u);
      Object.keys(seeds).forEach(function (i) {
        var c = pos(i), gold = seeds[i] === 2;
        var swell = gold && !still.matches ? 1 + 0.12 * Math.sin(time * 3) : 1;
        ctx.globalAlpha = 1; ctx.fillStyle = gold ? "#F0C76E" : "#D9826F";
        oval(c.x * u, c.y * u, u * (gold ? 0.17 : 0.075) * swell, u * (gold ? 0.26 : 0.12) * swell, c.x || c.y ? Math.atan2(c.y, c.x) + Math.PI / 2 : 0);
      });
      if (won && !still.matches) {   // one slow ring when the kernel gets home, like the hero
        var q = Math.min(1, (time - winAt) / 1.9);
        ctx.globalAlpha = 0.5 * (1 - q); ctx.strokeStyle = "#F0C76E"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, (1 - Math.pow(1 - q, 2)) * (m.radius + 0.5) * u, 0, TAU); ctx.stroke();
      }
      if (!won) {
        drawKernel(u);
        if (!wander.checked) clouds.forEach(function (c) { drawCloud(c, u); });
      }
      ctx.restore();
    }

    function frame(now) {
      raf = 0;
      var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
      if (state === "play" || state === "won") time += dt;
      if (state === "play") {
        if (fallAt) { if (time - fallAt > FALL) afterFall(); }
        else if (ready > 0) ready -= dt;
        else {
          move(me, dt * SPEED, nextForMe, eat);
          if (state === "play" && moveClouds(dt)) caught();
        }
      }
      draw();
      if (state === "play" || (state === "won" && time - winAt < 2)) run();
    }
    function run() { if (!raf) raf = requestAnimationFrame(frame); }

    if (/[?&]maze=/.test(location.search)) {   // preview only: switch between the options
      var bar = document.createElement("div"); bar.className = "mz-looks";
      Object.keys(LOOKS).forEach(function (k, i) {
        var to = document.createElement("a"); to.href = "?maze=" + k + "&chamber=" + first + "#maze"; to.textContent = (i + 1) + ". " + LOOKS[k].name;
        if (LOOKS[k] === look) to.setAttribute("aria-current", "true");
        bar.appendChild(to);
      });
      root.querySelector(".mz-in").appendChild(bar);
    }
    root.classList.toggle("is-wide", !!look.wide);
    root.style.setProperty("--mz-ratio", look.ratio); root.style.setProperty("--mz-tall", look.tallRatio);
    newGame(); fit(); draw();
    show("Feed the kernel", "Eat every seed and keep clear of the dark clouds. Then run home to the center.", "Start");
    window.addEventListener("resize", function () { fit(); draw(); });
  }

  window.KernelMaze = { start: start, buildMaze: buildMaze, distances: distances, exits: exits };
})();
