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

  // Every ring is the same rounded octagon at a different size. This walks its outline
  // clockwise from the middle of the top edge, for a ring of size 1.
  var ROUND = 0.55, FLAT = Math.tan(Math.PI / 8) * (1 - ROUND), BEND = ROUND * Math.PI / 4;
  var FACET = 2 * FLAT + BEND, LAP = 8 * FACET;
  function outline(u) {
    u = ((u % LAP) + LAP) % LAP;
    var n = Math.floor((u + FLAT) / FACET), v = u - n * FACET, turn = n * Math.PI / 4, x, y, a = 0;
    if (v <= FLAT) { x = v; y = -1; }
    else { a = (v - FLAT) / ROUND; x = FLAT + ROUND * Math.sin(a); y = -(1 - ROUND) - ROUND * Math.cos(a); }
    var c = Math.cos(turn), s = Math.sin(turn);
    return { x: x * c - y * s, y: x * s + y * c, tx: Math.cos(a + turn), ty: Math.sin(a + turn) };   // tx, ty: the way ahead
  }

  // Rings of corridor round a middle room, like the labyrinth in the hero. The rings
  // only join or stop on the flat top, right, bottom and left of the maze, so every
  // choice of turn is a true up, down, left or right on the screen.
  // cells: {i, r, u, x, y, nb:[ids]}; r is the ring, u the place on its outline.
  // Cell 0 is the middle room, shut until openCenter().
  function buildMaze(radius, rand) {
    var cells = [{ i: 0, r: 0, u: 0, x: 0, y: 0, nb: [] }], edges = {}, open = {}, rows = {}, r, side, k;
    var m = { cells: cells, edges: edges, open: open, radius: radius, gates: [], doors: [], spokes: [], ways: [] };
    function link(a, b, e) { a.nb.push(b.i); b.nb.push(a.i); e.a = a.i; edges[key(a.i, b.i)] = e; return key(a.i, b.i); }
    function add(ring, u) {
      var p = outline(u), c = { i: cells.length, r: ring, u: u, x: p.x * ring, y: p.y * ring, nb: [] };
      cells.push(c); return c;
    }
    function along(a, b, du) { return link(a, b, { du: du, len: du * a.r }); }
    for (r = 2; r <= radius; r++) {
      var spots = r > 4 ? [-1.5, -0.5, 0.5, 1.5] : [-0.5, 0.5], first = null, prev = null;
      for (side = 0; side < 4; side++) {
        var mid = side * 2 * FACET;
        for (k = 0; k < spots.length; k++) {
          var c = add(r, mid + spots[k] / r);
          rows[r + "," + side + "," + spots[k]] = c;
          if (!first) first = c;
          else if (spots[k] === 0.5) m.spokes.push({ e: along(prev, c, c.u - prev.u), r: r, side: side });
          else open[along(prev, c, c.u - prev.u)] = true;
          prev = c;
        }
        // the long curve round to the next side, in even steps
        var end = (side + 1) * 2 * FACET + spots[0] / r, gap = end - prev.u, steps = Math.round(gap * r);
        for (k = 1; k < steps; k++) { var n = add(r, prev.u + gap / steps); open[along(prev, n, gap / steps)] = true; prev = n; }
      }
      open[along(prev, first, first.u + LAP - prev.u)] = true;
    }
    // possible ways between one ring and the next
    for (r = 2; r < radius; r++) for (side = 0; side < 4; side++) [-1.5, -0.5, 0.5, 1.5].forEach(function (at) {
      var a = rows[r + "," + side + "," + at], b = rows[(r + 1) + "," + side + "," + at];
      if (a && b) m.ways.push({ e: link(a, b, { len: 1 }), r: r, side: side, at: at });
    });
    for (side = 0; side < 4; side++) {
      m.gates.push(rows["2," + side + ",-0.5"]);
      [-0.5, 0.5].forEach(function (at) { m.doors.push({ e: link(cells[0], rows["2," + side + "," + at], { len: 2 }), side: side, at: at }); });
    }
    m.gates = [m.gates[0].i, m.gates[3].i, m.gates[1].i, m.gates[2].i];
    m.start = rows[radius + ",2,-0.5"].i;

    // on each side most rings pair up in hairpin turns, back to back against a post,
    // and the rest run straight on past
    function post(ring, on) { return m.spokes.some(function (o) { return o.r === ring && o.side === on && !open[o.e]; }); }
    for (side = 0; side < 4; side++) for (r = 2; r <= radius; r++) {
      if (r < radius && rand() < 0.72) {
        m.ways.forEach(function (o) { if (o.r === r && o.side === side && Math.abs(o.at) === 0.5) open[o.e] = true; });
        r++;
      } else m.spokes.forEach(function (o) { if (o.r === r && o.side === side) open[o.e] = true; });
    }
    // two ways side by side, with no post between, would leave a hole in the wall: a last resort
    function crowded(w) {
      return w.at !== undefined && m.ways.some(function (o) {
        return open[o.e] && o.r === w.r && o.side === w.side && Math.abs(o.at - w.at) === 1 && !(o.at === -w.at && (post(w.r, w.side) || post(w.r + 1, w.side)));
      });
    }
    // join everything up, then make sure nothing is a dead end, then add a few more ways
    var options = shuffle(m.ways.slice(), rand).concat(shuffle(m.spokes.slice(), rand)), root = {};
    function find(i) { while (root[i] !== undefined) i = root[i]; return i; }
    Object.keys(open).forEach(function (e) { var q = e.split("-"), a = find(q[0]), b = find(q[1]); if (a !== b) root[a] = b; });
    function join(o) { var q = o.e.split("-"), a = find(q[0]), b = find(q[1]); if (a === b) return; root[a] = b; open[o.e] = true; }
    options.forEach(function (o) { if (!crowded(o)) join(o); });
    options.forEach(join);
    cells.forEach(function (c) {
      if (!c.i || exits(m, c.i).length > 1) return;
      var mine = options.filter(function (o) { return !open[o.e] && o.e.split("-").indexOf(String(c.i)) >= 0; });
      open[(mine.filter(function (o) { return !crowded(o); })[0] || mine[0]).e] = true;
    });
    var extra = Math.round(m.ways.length * 0.12);
    options.forEach(function (o) { if (extra > 0 && !open[o.e] && !crowded(o)) { open[o.e] = true; extra--; } });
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

    var chamber = 1, score = 0, lives = 3, best = 0, state = "idle";
    var m, me, want, seeds, total, eaten, clouds, pale, streak, ready, fallAt, home, time, winAt, last = 0, raf = 0, size = 0;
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

    function newGame() { chamber = 1; score = 0; lives = 3; newChamber(); }
    function newChamber() {
      m = buildMaze(Math.min(4 + chamber, phone.matches ? 6 : 7), Math.random);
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
      if (e.du) { var p = outline(A.u + e.du * way * t); return { x: p.tx * way, y: p.ty * way }; }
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
      if (e.du) { var p = outline(A.u + e.du * (e.a === o.at ? 1 : -1) * o.t); return { x: p.x * A.r, y: p.y * A.r }; }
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
        if (eaten === total) { home = true; openCenter(m); tell("Every seed eaten. The center is open: run home."); }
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
        else move(c, dt * SPEED * (pale > 0 ? 0.5 : Math.min(0.92, 0.6 + chamber * 0.04)), nextForCloud);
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
      if (b.top < 64 || b.bottom > window.innerHeight) canvas.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "center" });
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
      var w = canvas.clientWidth; if (!w) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = w; canvas.width = canvas.height = Math.round(w * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function unit() { return (size / 2 - 3) / (m.radius + 0.56); }   // pixels in one corridor width
    function oval(x, y, rx, ry, a) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, TAU); ctx.fill(); }

    function drawWalls(u) {
      ctx.lineCap = "round"; ctx.strokeStyle = "#D2AA5A"; ctx.lineJoin = "round"; ctx.lineWidth = u > 30 ? 2 : 1.6; ctx.globalAlpha = 0.78;
      ctx.beginPath();
      // walls between the rings, with a gap at each open way and hairpin ends like the hero's
      var gaps = {}, posts = {}, curl = 0.42;
      function gap(w, side, at) { (gaps[w] = gaps[w] || []).push({ side: side, at: at }); }
      m.ways.forEach(function (o) { if (m.open[o.e]) gap(o.r + 0.5, o.side, o.at); });
      m.doors.forEach(function (o) { if (m.open[o.e]) gap(1.5, o.side, o.at); });
      m.spokes.forEach(function (o) { posts[o.r + "," + o.side] = !m.open[o.e]; });
      function shut(w, side, at) { return !(gaps[w] || []).some(function (g) { return g.side === side && g.at === at; }); }
      function spot(side, x, y) {   // x to the right, y outward, seen from one side of the maze
        var c = [1, 0, -1, 0][side], s = [0, 1, 0, -1][side];
        return [(x * c + y * s) * u, (x * s - y * c) * u];
      }
      function trace(w, from, to) {
        var steps = Math.max(2, Math.ceil((to - from) * w * 5));
        for (var i = 0; i <= steps; i++) { var p = outline(from + (to - from) * i / steps); ctx[i ? "lineTo" : "moveTo"](p.x * w * u, p.y * w * u); }
      }
      for (var ring = 1; ring <= m.radius; ring++) {
        var w = ring + 0.5, cuts = [];
        (gaps[w] || []).forEach(function (g) { var c = g.side * 2 * FACET + g.at / w; cuts.push([c - 0.5 / w, c + 0.5 / w]); });
        for (var side = 0; side < 4; side++) {
          // where a post meets a wall, the corner is drawn as a curve on each side
          var inner = posts[ring + "," + side], outer = posts[(ring + 1) + "," + side], c0 = side * 2 * FACET;
          [-1, 1].forEach(function (hand) {
            if (!(inner || outer) || !shut(w, side, hand / 2)) return;
            cuts.push(hand > 0 ? [c0, c0 + curl / w] : [c0 - curl / w, c0]);
            [inner && -1, outer && 1].forEach(function (up) {
              if (!up) return;
              var a = spot(side, hand * curl, w), b = spot(side, 0, w), c = spot(side, 0, w + up * curl);
              ctx.moveTo(a[0], a[1]); ctx.arcTo(b[0], b[1], c[0], c[1], curl * u); ctx.lineTo(c[0], c[1]);
              posts[up > 0 ? (ring + 1) + "," + side + ",in" : ring + "," + side + ",out"] = true;
            });
          });
        }
        if (!cuts.length) { trace(w, 0, LAP); continue; }
        cuts.sort(function (p, q) { return p[0] - q[0]; });
        cuts.forEach(function (c, i) {
          var next = i + 1 < cuts.length ? cuts[i + 1][0] : cuts[0][0] + LAP;
          if (next - c[1] > 1e-6) trace(w, c[1], next);
        });
      }
      m.spokes.forEach(function (o) {
        var id = o.r + "," + o.side;
        if (!posts[id]) return;
        var a = spot(o.side, 0, o.r - 0.5 + (posts[id + ",in"] ? curl : 0)), b = spot(o.side, 0, o.r + 0.5 - (posts[id + ",out"] ? curl : 0));
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      });
      ctx.stroke();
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
      ctx.clearRect(0, 0, size, size);
      ctx.save(); ctx.translate(size / 2, size / 2);
      drawWalls(u);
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

    newGame(); fit(); draw();
    show("Feed the kernel", "Eat every seed and keep clear of the dark clouds. Then run home to the center.", "Start");
    window.addEventListener("resize", function () { fit(); draw(); });
  }

  window.KernelMaze = { start: start, buildMaze: buildMaze, distances: distances, exits: exits };
})();
