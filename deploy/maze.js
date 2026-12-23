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

  // A square grid trimmed to a circle, so the labyrinth looks round while up, down,
  // left and right always mean exactly that on screen.
  // cells: {i, x, y, nb:[ids]}, with 0,0 in the middle. Cell 0 is the center: a room
  // three cells wide with a gate on each side, shut until openCenter().
  function buildMaze(radius, rand) {
    var cells = [{ i: 0, x: 0, y: 0, nb: [] }], at = {}, x, y;
    for (y = -radius; y <= radius; y++) for (x = -radius; x <= radius; x++) {
      if (Math.hypot(x, y) > radius + 0.35 || (Math.abs(x) < 2 && Math.abs(y) < 2)) continue;
      at[x + "," + y] = cells.length;
      cells.push({ i: cells.length, x: x, y: y, nb: [] });
    }
    function link(a, b) { if (a && b) { a.nb.push(b.i); b.nb.push(a.i); } }
    cells.forEach(function (c) { if (c.i) { link(c, cells[at[(c.x + 1) + "," + c.y]]); link(c, cells[at[c.x + "," + (c.y + 1)]]); } });
    var gates = ["0,-2", "-2,0", "2,0", "0,2"].map(function (k) { return at[k]; });
    gates.forEach(function (g) { link(cells[0], cells[g]); });
    var m = { cells: cells, at: at, gates: gates, open: {}, radius: radius };
    // carve one connected maze, going straight on more often than not
    var seen = { 0: true }, stack = [gates[0]], before = {};
    seen[gates[0]] = true;
    while (stack.length) {
      var cur = cells[stack[stack.length - 1]];
      var next = cur.nb.filter(function (j) { return !seen[j]; });
      if (!next.length) { stack.pop(); continue; }
      var j = next[Math.floor(rand() * next.length)], b = before[cur.i];
      var ahead = b && at[(2 * cur.x - b.x) + "," + (2 * cur.y - b.y)];
      if (ahead && next.indexOf(ahead) >= 0 && rand() < 0.6) j = ahead;
      m.open[key(cur.i, j)] = true; seen[j] = true; before[j] = cur; stack.push(j);
    }
    // then open every dead end, and a few walls more, so there is always a way out
    function shut(c) { return c.nb.filter(function (j) { return j !== 0 && !m.open[key(c.i, j)]; }); }
    shuffle(cells.slice(1), rand).forEach(function (c, n) {
      var walls = shut(c);
      if (walls.length && (exits(m, c.i).length < 2 || n < cells.length * 0.08)) m.open[key(c.i, walls[Math.floor(rand() * walls.length)])] = true;
    });
    return m;
  }
  function openCenter(m) { m.cells[0].nb.forEach(function (j) { m.open[key(0, j)] = true; }); }

  function key(a, b) { return a < b ? a + "-" + b : b + "-" + a; }
  function shuffle(list, rand) {
    for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  }
  function exits(m, i) { return m.cells[i].nb.filter(function (j) { return m.open[key(i, j)]; }); }

  // corridor length between two neighbors, in cells
  function span(m, a, b) { return a === 0 || b === 0 ? 2 : 1; }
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
    var SPEED = 4.6;              // the kernel, in cells a second
    var PALE = 7, READY = 1.3, FALL = 1.1;   // seconds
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
        var spots = m.cells.filter(function (c) { return Math.hypot(c.x, c.y) > m.radius - 1.4 && c.x * (q % 2 ? 1 : -1) > 0 && c.y * (q > 1 ? 1 : -1) > 0; });
        seeds[spots[Math.floor(Math.random() * spots.length)].i] = 2;
      }
      takePlaces();
      delete seeds[me.at]; total--;
      paintSide();
    }
    // everyone back to the start: a new chamber, or a life lost
    function takePlaces() {
      me = { at: m.at["0," + m.radius], to: null, back: null, t: 0, face: { x: 1, y: 0 }, off: false };
      want = null; pale = 0; streak = 0; ready = READY; fallAt = 0;
      var count = chamber === 1 ? 2 : chamber < 4 ? 3 : 4;
      clouds = [];
      // they gather round the pomegranate, starting on the far side from the kernel
      for (var i = 0; i < count; i++) clouds.push({ at: m.gates[i], to: null, back: null, t: 0, wait: 0.4 + i * 1.8, kind: i, gone: 0 });
    }

    /* ---------- moving, shared by the kernel and the clouds ---------- */

    function pos(i) { return m.cells[i]; }
    function heading(a, b) {
      var A = pos(a), B = pos(b), x = B.x - A.x, y = B.y - A.y, l = Math.hypot(x, y) || 1;
      return { x: x / l, y: y / l };
    }
    // the open way out of a cell in one screen direction, if there is one
    function wayOut(from, dir) {
      var found = exits(m, from).filter(function (j) { var h = heading(from, j); return h.x * dir.x + h.y * dir.y > 0.9; });
      return found.length ? found[0] : null;
    }
    function where(o) {
      var A = pos(o.at);
      if (o.to === null) return A;
      var B = pos(o.to);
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
      me.off = true;
      if (me.to !== null) {   // between cells: turn straight round if asked
        var h = heading(me.at, me.to);
        if (h.x * want.x + h.y * want.y < -0.9) { turnBack(me); me.face = { x: want.x, y: want.y }; if (!held) want = null; }
      }
    }
    // the direction you asked for is taken at the first opening; until then it
    // carries straight on, and it stops at a wall
    function nextForMe() {
      if (!me.off) return null;
      var j = want ? wayOut(me.at, want) : null;
      if (j !== null) { if (!want.held) want = null; }
      else j = wayOut(me.at, me.face);
      if (j !== null) me.face = heading(me.at, j);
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
        else move(c, dt * SPEED * (pale > 0 ? 0.5 : Math.min(0.94, 0.68 + chamber * 0.045)), nextForCloud);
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
    function unit() { return (size / 2 - 5) / (m.radius + 0.95); }   // pixels in one cell
    function oval(x, y, rx, ry, a) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, TAU); ctx.fill(); }

    function drawWalls(u) {
      ctx.lineCap = "round"; ctx.strokeStyle = "#D2AA5A"; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.72;
      ctx.beginPath();
      m.cells.forEach(function (c) {
        if (!c.i) return;
        [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(function (d, side) {
          var j = m.at[(c.x + d[0]) + "," + (c.y + d[1])];
          if (j === undefined && m.gates.indexOf(c.i) >= 0 && c.x * d[0] + c.y * d[1] < 0) j = 0;
          if (j !== undefined && m.open[key(c.i, j)]) return;
          if (j && side > 1) return;   // a shared wall is drawn once
          var x = (c.x + d[0] / 2) * u, y = (c.y + d[1] / 2) * u, ex = d[1] / 2 * u, ey = d[0] / 2 * u;
          ctx.moveTo(x - ex, y - ey); ctx.lineTo(x + ex, y + ey);
        });
      });
      var R = (m.radius + 0.95) * u;
      ctx.moveTo(R, 0); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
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
        oval(c.x * u, c.y * u, u * (gold ? 0.17 : 0.075) * swell, u * (gold ? 0.26 : 0.12) * swell, 0.35);
      });
      if (won && !still.matches) {   // one slow ring when the kernel gets home, like the hero
        var q = Math.min(1, (time - winAt) / 1.9);
        ctx.globalAlpha = 0.5 * (1 - q); ctx.strokeStyle = "#F0C76E"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, (1 - Math.pow(1 - q, 2)) * (m.radius + 0.95) * u, 0, TAU); ctx.stroke();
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
