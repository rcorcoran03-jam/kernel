/* Kernel Lab: the labyrinth game
   ------------------------------------------------------------------
   A small game in the "Run the labyrinth" dropdown under the Lab hero.
   lab.js loads this file the first time someone opens the dropdown, so
   visitors who never open it download nothing extra.

   The maze is a set of rings. Every cell can always reach the center:
   walls only close when another way round stays open (see shiftPlan). */
(function () {
  "use strict";
  var TAU = Math.PI * 2;

  /* ---------- the maze ---------- */

  // rings: [{n, first}], ring 0 is the center. cells: {i, r, k, a, nb:[ids]}
  function buildMaze(ringCount, rand) {
    var rings = [{ n: 1, first: 0 }], cells = [{ i: 0, r: 0, k: 0, a: 0, nb: [] }];
    var n = 8, r, k;
    for (r = 1; r <= ringCount; r++) {
      // double the cells when they would get wide, so corridors stay even
      if (r > 1 && TAU * (r + 0.8) / n > 2.1) n *= 2;
      rings.push({ n: n, first: cells.length });
      for (k = 0; k < n; k++) cells.push({ i: cells.length, r: r, k: k, a: (k + 0.5) / n * TAU, nb: [] });
    }
    function link(a, b) { a.nb.push(b.i); b.nb.push(a.i); }
    for (r = 1; r <= ringCount; r++) {
      var ring = rings[r], inner = rings[r - 1];
      for (k = 0; k < ring.n; k++) {
        var c = cells[ring.first + k];
        link(c, cells[ring.first + (k + 1) % ring.n]);
        link(c, cells[inner.first + Math.floor(k * inner.n / ring.n)]);
      }
    }
    var open = {};
    // depth-first carve from the center, which gives long winding corridors
    var seen = { 0: true }, stack = [0];
    while (stack.length) {
      var cur = cells[stack[stack.length - 1]];
      var next = cur.nb.filter(function (j) { return !seen[j]; });
      if (!next.length || (cur.i === 0 && stack.length === 1 && Object.keys(open).length)) { stack.pop(); continue; }
      var j = next[Math.floor(rand() * next.length)];
      open[key(cur.i, j)] = true; seen[j] = true; stack.push(j);
    }
    var m = { rings: rings, cells: cells, open: open, ringCount: ringCount };
    // a few extra openings, so there is more than one way in and dead ends are rarer
    var extra = Math.round(cells.length * 0.07);
    closedEdges(m, rand).slice(0, extra).forEach(function (e) { open[e] = true; });
    return m;
  }

  function key(a, b) { return a < b ? a + "-" + b : b + "-" + a; }
  function ends(e) { return e.split("-").map(Number); }
  function shuffle(list, rand) {
    for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  }
  function closedEdges(m, rand) {
    var out = [];
    m.cells.forEach(function (c) { c.nb.forEach(function (j) { if (c.i < j && c.i !== 0 && !m.open[key(c.i, j)]) out.push(key(c.i, j)); }); });
    return shuffle(out, rand);
  }
  function exits(m, i) { return m.cells[i].nb.filter(function (j) { return m.open[key(i, j)]; }); }

  // corridor length between two neighbors, in ring widths
  function span(m, a, b) {
    var A = m.cells[a], B = m.cells[b];
    return A.r === B.r ? TAU / m.rings[A.r].n * (A.r + 0.8) : (A.r === 0 || B.r === 0 ? 1.8 : 1);
  }
  // walking distance from every cell to the center
  function distances(m) {
    var d = m.cells.map(function () { return Infinity; }), queue = [0];
    d[0] = 0;
    while (queue.length) {
      var i = queue.shift();
      exits(m, i).forEach(function (j) {
        var nd = d[i] + span(m, i, j);
        if (nd < d[j] - 1e-9) { d[j] = nd; queue.push(j); }
      });
    }
    return d;
  }
  function allReachable(m) { return distances(m).every(isFinite); }

  // choose walls to open and walls to close, never cutting any cell off
  function shiftPlan(m, count, rand) {
    var opening = closedEdges(m, rand).slice(0, count), closing = [];
    opening.forEach(function (e) { m.open[e] = true; });
    var candidates = shuffle(Object.keys(m.open).filter(function (e) { return m.open[e] && opening.indexOf(e) < 0 && ends(e)[0] !== 0; }), rand);
    for (var i = 0; i < candidates.length && closing.length < count; i++) {
      m.open[candidates[i]] = false;
      if (allReachable(m)) closing.push(candidates[i]); else m.open[candidates[i]] = true;
    }
    // hand back the maze as it was; the caller applies the plan when the walls move
    closing.forEach(function (e) { m.open[e] = true; });
    opening.forEach(function (e) { m.open[e] = false; });
    return { opening: opening, closing: closing };
  }

  /* ---------- the game ---------- */

  function start(root) {
    var canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
    var overlay = root.querySelector(".mz-over"), overTitle = root.querySelector(".mz-over-t"), overText = root.querySelector(".mz-over-p");
    var go = root.querySelector(".mz-go"), pauseBtn = root.querySelector(".mz-pause"), wander = root.querySelector(".mz-wander input");
    var elChamber = root.querySelector("[data-mz=chamber]"), elBest = root.querySelector("[data-mz=best]");
    var elLight = root.querySelector(".mz-light"), elLightFill = root.querySelector(".mz-light i"), say = root.querySelector(".mz-say");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");
    var phone = window.matchMedia("(max-width: 640px)");
    var SPEED = 4.6;            // ring widths a second
    var SHIFT_EVERY = 9, WARN = 2.2;
    var mark = readMark();

    var chamber = 1, state = "idle", m, me, input, seeds, crumbs, light, lightMax, shiftIn, plan, fades, time, winAt, last = 0, raf = 0, size = 0;
    var best = 0;
    try { best = parseInt(localStorage.getItem("kernel-maze-best"), 10) || 0; } catch (e) { /* private mode: no best score */ }

    // the pomegranate from the logo at the top of the page
    function readMark() {
      var p = document.querySelector(".lk-icon path"), out = { shell: null, seeds: [] };
      if (p && window.Path2D) out.shell = new Path2D(p.getAttribute("d"));
      Array.prototype.forEach.call(document.querySelectorAll(".lk-icon ellipse"), function (e) {
        function v(n) { return parseFloat(e.getAttribute(n)); }
        var rot = /rotate\(([-\d.]+)/.exec(e.getAttribute("transform") || "");
        out.seeds.push({ x: v("cx"), y: v("cy"), rx: v("rx"), ry: v("ry"), a: rot ? rot[1] * Math.PI / 180 : 0 });
      });
      // the first seed is the middle one: that place is left empty for the player
      out.home = out.seeds.shift() || { x: 647, y: 682 };
      return out;
    }

    function newChamber() {
      var ringCount = Math.min(3 + chamber, phone.matches ? 7 : 9);
      m = buildMaze(ringCount, Math.random);
      var d = distances(m), outer = m.rings[ringCount], from = outer.first;
      for (var k = 0; k < outer.n; k++) if (d[outer.first + k] > d[from]) from = outer.first + k;
      me = { at: from, to: null, back: null, t: 0 };
      input = { x: 0, y: 0, held: false, fresh: false };
      crumbs = {}; crumbs[from] = 1;
      seeds = {};
      var spots = shuffle(m.cells.filter(function (c) { return c.r > 0 && c.i !== from; }), Math.random).slice(0, 2 + Math.min(chamber, 4));
      spots.forEach(function (c) { seeds[c.i] = true; });
      lightMax = d[from] / SPEED * Math.max(1.7, 3 - chamber * 0.15) + 14;
      light = lightMax; shiftIn = SHIFT_EVERY; plan = null; fades = {}; time = 0; winAt = 0;
      paintSide();
    }

    /* ---------- moving ---------- */

    function pos(i) {
      var c = m.cells[i], r = c.r === 0 ? 0 : c.r + 0.8;
      return { r: r, a: c.a, x: Math.cos(c.a) * r, y: Math.sin(c.a) * r };
    }
    function heading(a, b) {
      var A = pos(a), B = pos(b), x = B.x - A.x, y = B.y - A.y, l = Math.hypot(x, y) || 1;
      return { x: x / l, y: y / l };
    }
    function pick(from, list) {
      var bestJ = null, bestDot = 0.25;
      list.forEach(function (j) { var h = heading(from, j), dot = h.x * input.x + h.y * input.y; if (dot > bestDot) { bestDot = dot; bestJ = j; } });
      return bestJ;
    }
    function steer(x, y, held) {
      var l = Math.hypot(x, y);
      if (!l) { input.held = false; return; }
      input.x = x / l; input.y = y / l; input.held = held; input.fresh = true; input.coast = false;
      if (me.to !== null) {   // mid-corridor: allow turning straight round
        var h = heading(me.at, me.to);
        if (h.x * input.x + h.y * input.y < -0.6) { var at = me.at; me.at = me.to; me.to = at; me.back = me.at; me.t = 1 - me.t; }
        input.fresh = false;
      }
    }
    function depart() {   // standing still: any open way that matches the direction
      if (!input.fresh) return;
      input.fresh = false;
      var j = pick(me.at, exits(m, me.at));
      if (j !== null) { me.back = me.at; me.to = j; me.t = 0; }
    }
    function arrive() {
      var came = me.back;
      me.at = me.to; me.to = null; crumbs[me.at] = 1;
      if (seeds[me.at]) { delete seeds[me.at]; light = Math.min(lightMax, light + lightMax * 0.22); tell("A seed. The light grows."); }
      if (me.at === 0) { win(); return; }
      if (!input.held) return;
      // follow a corridor on its own; at a fork, the held direction picks the way
      var on = exits(m, me.at).filter(function (j) { return j !== came; });
      if (on.length > 1 && input.coast) return;   // the finger has lifted: wait at the fork
      var j = on.length === 1 ? on[0] : pick(me.at, on);
      if (on.length && j !== null) { me.back = me.at; me.to = j; }
    }
    function walk(dt) {
      var left = dt * SPEED;
      if (me.to === null) depart();
      while (left > 0 && me.to !== null && state === "play") {
        var len = span(m, me.at, me.to), need = (1 - me.t) * len;
        if (left < need) { me.t += left / len; left = 0; }
        else { left -= need; me.t = 0; arrive(); }
      }
    }
    function whereAmI() {
      var A = pos(me.at);
      if (me.to === null) return A;
      var B = pos(me.to), a = A.r === 0 ? B.a : A.a, b = B.r === 0 ? A.a : B.a, da = b - a;
      if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
      var r = A.r + (B.r - A.r) * me.t; a += da * me.t;
      return { r: r, a: a, x: Math.cos(a) * r, y: Math.sin(a) * r };
    }

    /* ---------- the walls move ---------- */

    function shiftWalls(dt) {
      if (wander.checked) { plan = null; return; }
      shiftIn -= dt;
      if (!plan && shiftIn <= WARN) {
        plan = shiftPlan(m, 2 + Math.round(m.ringCount * 0.8), Math.random);
      }
      if (shiftIn > 0) return;
      var mine = me.to === null ? "" : key(me.at, me.to);
      plan.opening.forEach(function (e) { m.open[e] = true; fades[e] = { from: 1, at: time }; });
      plan.closing.forEach(function (e) {
        if (e === mine) return;   // never on top of the player
        m.open[e] = false; fades[e] = { from: 0, at: time };
      });
      plan = null; shiftIn = SHIFT_EVERY;
    }

    /* ---------- states ---------- */

    function tell(t) { say.textContent = t; }
    function show(title, text, button) {
      overTitle.textContent = title; overText.textContent = text; go.textContent = button;
      overlay.hidden = false; pauseBtn.hidden = true; canvas.classList.remove("is-live");
    }
    function play() {
      state = "play"; overlay.hidden = true; pauseBtn.hidden = false; canvas.classList.add("is-live");
      canvas.focus({ preventScroll: true });
      // the whole maze should be on screen, clear of the sticky menu, before the clock runs
      var b = canvas.getBoundingClientRect();
      if (b.top < 64 || b.bottom > window.innerHeight) canvas.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "center" });
      run();
    }
    function pause() {
      if (state !== "play") return;
      state = "paused"; input.held = false; input.fresh = false; keys = {}; touch = null;
      show("Paused", "The light is waiting where you left it.", "Keep running");
    }
    function win() {
      state = "won"; winAt = time; input.held = false; keys = {}; touch = null;
      if (!wander.checked && chamber > best) {
        best = chamber;
        try { localStorage.setItem("kernel-maze-best", String(best)); } catch (e) { /* private mode */ }
      }
      paintSide();
      tell("Chamber " + chamber + " complete.");
      setTimeout(function () {
        if (state !== "won") return;
        show("Home at the core", "Chamber " + chamber + " done. The next one is " + (m.ringCount < (phone.matches ? 7 : 9) ? "a ring wider." : "a new labyrinth."), "Next chamber");
        if (root.contains(document.activeElement)) go.focus({ preventScroll: true });
      }, still.matches ? 300 : 1900);
    }
    function lose() {
      state = "lost"; input.held = false; keys = {}; touch = null;
      show("The light went out", "You reached chamber " + chamber + ". Gather seeds along the way to keep it burning.", "Try again");
      if (root.contains(document.activeElement)) go.focus({ preventScroll: true });
      tell("The light went out in chamber " + chamber + ".");
    }
    function paintSide() {
      elChamber.textContent = chamber;
      elBest.textContent = best ? "Chamber " + best : "None yet";
      elLight.classList.toggle("is-off", wander.checked);
    }
    go.addEventListener("click", function () {
      if (state === "won") { chamber++; newChamber(); }
      else if (state === "lost") { chamber = 1; newChamber(); }
      play();
    });
    // keep focus on the maze when the pause button is pressed, so blur does not pause first
    pauseBtn.addEventListener("mousedown", function (e) { e.preventDefault(); });
    pauseBtn.addEventListener("click", function () { pause(); go.focus({ preventScroll: true }); });
    wander.addEventListener("change", function () { paintSide(); draw(); });

    /* ---------- input ---------- */

    var DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
    var keys = {}, touch = null;
    function steerFromKeys() {
      var x = 0, y = 0;
      Object.keys(keys).forEach(function (c) { x += DIRS[c][0]; y += DIRS[c][1]; });
      steer(x, y, true);
    }
    canvas.addEventListener("keydown", function (e) {
      if (state !== "play" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); pause(); go.focus({ preventScroll: true }); return; }
      if (!DIRS[e.code]) return;
      e.preventDefault();
      if (e.repeat || keys[e.code]) return;
      keys[e.code] = true; steerFromKeys();
    });
    canvas.addEventListener("keyup", function (e) { if (keys[e.code]) { delete keys[e.code]; if (state === "play") steerFromKeys(); } });
    canvas.addEventListener("blur", pause);

    // touch or mouse: drag to steer like a joystick, or tap to run toward a spot.
    // the kernel keeps running after the finger lifts, until a fork or a dead end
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
      if (!touch.dragged || (x * touch.dx + y * touch.dy) / l < 0.9) { touch.dx = x / l; touch.dy = y / l; steer(x, y, true); }
      touch.dragged = true;
      // the joystick follows the finger, so a change of direction is always a short move
      if (l > 34) { touch.x = e.clientX - x / l * 34; touch.y = e.clientY - y / l * 34; }
    });
    function lift(e) {
      if (!touch || touch.id !== e.pointerId) return;
      if (e.type === "pointerup" && !touch.dragged && state === "play") {
        var b = canvas.getBoundingClientRect(), p = whereAmI(), u = unit() * b.width / size;
        steer(e.clientX - b.left - b.width / 2 - p.x * u, e.clientY - b.top - b.height / 2 - p.y * u, true);
      }
      input.coast = true;
      touch = null;
    }
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);

    document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
    root.addEventListener("toggle", function () { if (!root.open) pause(); else { fit(); draw(); } });
    if ("IntersectionObserver" in window) new IntersectionObserver(function (en) { if (!en[en.length - 1].isIntersecting) pause(); }).observe(canvas);

    /* ---------- drawing ---------- */

    function fit() {
      var w = canvas.clientWidth; if (!w) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = w; canvas.width = canvas.height = Math.round(w * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function unit() { return (size / 2 - 5) / (m.ringCount + 1.3); }   // pixels in one ring width

    function wallAlpha(e) {
      var f = fades[e], solid = m.open[e] ? 0 : 1;
      if (f && !still.matches) {
        var p = Math.min(1, (time - f.at) / 0.9);
        if (p < 1) return f.from + (solid - f.from) * p;
      }
      return solid;
    }
    function seedShape(x, y, rx, ry, a) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, TAU); ctx.fill(); }

    function draw() {
      if (!size) return;
      var u = unit(), p = whereAmI(), won = state === "won";
      var glow = wander.checked || won ? 1 : Math.max(0, light / lightMax);
      var reach = 2.1 + glow * (m.ringCount * 0.75);     // how far the light carries, in ring widths
      var dim = won ? 0.55 : 0.16 + glow * 0.18;
      function lit(x, y) { var q = Math.min(1, Math.hypot(x - p.x, y - p.y) / reach); return dim + (0.95 - dim) * (1 - q) * (1 - q * 0.4); }

      ctx.clearRect(0, 0, size, size);
      ctx.save(); ctx.translate(size / 2, size / 2);
      var g = ctx.createRadialGradient(p.x * u, p.y * u, 0, p.x * u, p.y * u, reach * u);
      g.addColorStop(0, "rgba(217,184,114,0.17)"); g.addColorStop(1, "rgba(217,184,114,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, (m.ringCount + 1.3) * u, 0, TAU); ctx.fill();

      // where you have been
      ctx.fillStyle = "#C9D1BC";
      Object.keys(crumbs).forEach(function (i) { if (+i === me.at || +i === 0) return; var c = pos(i); ctx.globalAlpha = 0.45 * lit(c.x, c.y); ctx.beginPath(); ctx.arc(c.x * u, c.y * u, 1.4, 0, TAU); ctx.fill(); });

      // walls
      var coming = {};
      if (plan) { plan.closing.forEach(function (e) { coming[e] = 1; }); plan.opening.forEach(function (e) { coming[e] = -1; }); }
      ctx.lineCap = "round";
      m.cells.forEach(function (c) {
        c.nb.forEach(function (j) {
          if (j > c.i) return;
          var o = m.cells[j], e = key(c.i, j), a = wallAlpha(e), w = coming[e];
          if (w) { var beat = still.matches ? 0.5 : 0.5 + 0.5 * Math.sin(time * 5); a = w > 0 ? 0.18 + 0.3 * beat : 0.35 + 0.4 * beat; }
          if (a <= 0.01) return;
          var n = m.rings[c.r].n, mx, my, mid;
          ctx.beginPath();
          if (o.r === c.r) {   // spoke between neighbors on one ring
            var at = (Math.abs(c.k - o.k) === 1 ? Math.max(c.k, o.k) : 0) / n * TAU, r1 = c.r + 0.3, r2 = c.r + 1.3;
            mx = Math.cos(at) * (c.r + 0.8); my = Math.sin(at) * (c.r + 0.8);
            ctx.moveTo(Math.cos(at) * r1 * u, Math.sin(at) * r1 * u); ctx.lineTo(Math.cos(at) * r2 * u, Math.sin(at) * r2 * u);
          } else {             // arc between a ring and the one inside it
            mid = c.a; mx = Math.cos(mid) * (c.r + 0.3); my = Math.sin(mid) * (c.r + 0.3);
            ctx.arc(0, 0, (c.r + 0.3) * u, c.k / n * TAU, (c.k + 1) / n * TAU);
          }
          ctx.globalAlpha = a * lit(mx, my);
          ctx.strokeStyle = w ? "#F0C76E" : "#D2AA5A"; ctx.lineWidth = 1.6;
          ctx.setLineDash(w ? [3, 5] : []); ctx.stroke();
        });
      });
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.6; ctx.strokeStyle = "#D2AA5A"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, (m.ringCount + 1.3) * u, 0, TAU); ctx.stroke();

      // the pomegranate, with its middle seed missing
      var s = 1.12 * u / 610;
      ctx.save(); ctx.scale(s, s); ctx.translate(-mark.home.x, -mark.home.y);
      ctx.fillStyle = "#D2AA5A"; ctx.globalAlpha = won ? 1 : 0.85;
      mark.seeds.forEach(function (q) { seedShape(q.x, q.y, q.rx, q.ry, q.a); });
      if (mark.shell) { ctx.scale(0.5, 0.5); ctx.translate(0, 2508); ctx.scale(0.1, -0.1); ctx.fill(mark.shell, "evenodd"); }
      ctx.restore();

      // seeds that feed the light
      if (!wander.checked) {
        ctx.fillStyle = "#E58A77";
        Object.keys(seeds).forEach(function (i) { var c = pos(i); ctx.globalAlpha = Math.max(0.55, lit(c.x, c.y)); seedShape(c.x * u, c.y * u, u * 0.13, u * 0.2, c.a); });
      }

      // one slow ring when the kernel gets home, like the hero
      if (won && !still.matches) {
        var q2 = Math.min(1, (time - winAt) / 1.9), ease = 1 - Math.pow(1 - q2, 2);
        ctx.globalAlpha = 0.5 * (1 - q2); ctx.strokeStyle = "#F0C76E"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, ease * (m.ringCount + 1.3) * u, 0, TAU); ctx.stroke();
      }

      // the kernel
      ctx.globalAlpha = 1; ctx.fillStyle = "#FFFDF7";
      var home = won ? s : 0;
      if (home) seedShape(0, 0, 74 * s, 117 * s, 0);
      else {
        var h = me.to === null ? me.face || { x: 0, y: -1 } : heading(me.at, me.to);
        me.face = h;
        ctx.shadowColor = "rgba(240,199,110,0.9)"; ctx.shadowBlur = u * 0.5;
        seedShape(p.x * u, p.y * u, u * 0.2, u * 0.3, Math.atan2(h.y, h.x) + Math.PI / 2);
      }
      ctx.restore();
    }

    function frame(now) {
      raf = 0;
      var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
      if (state === "play") {
        time += dt;
        walk(dt);
        if (state === "play") {
          shiftWalls(dt);
          if (!wander.checked) { light -= dt; if (light <= 0) { light = 0; lose(); } }
        }
      } else if (state === "won") time += dt;
      var pct = Math.round(100 * light / lightMax);
      elLightFill.style.transform = "scaleX(" + pct / 100 + ")";
      elLight.setAttribute("aria-valuenow", pct);
      draw();
      if (state === "play" || (state === "won" && time - winAt < 2)) run();
    }
    function run() { if (!raf) { if (state === "play" && !time) last = performance.now(); raf = requestAnimationFrame(frame); } }

    newChamber(); fit(); draw();
    show("Bring the kernel home", "One seed is missing from the pomegranate. Find the way in before the light goes out.", "Start running");
    window.addEventListener("resize", function () { fit(); draw(); });
  }

  window.KernelMaze = { start: start, buildMaze: buildMaze, shiftPlan: shiftPlan, allReachable: allReachable, distances: distances };
})();
