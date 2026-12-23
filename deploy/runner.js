/* Kernel Lab: "Let it roll", a side-on forest run about momentum
   ------------------------------------------------------------------
   A gold axolotl runs, jumps and curls into a ball along a mountain
   trail, gathering brass rings. The three courses are one labyrinth path,
   from the edge of the wood in to the center. forest.js draws it.

   Nothing here runs until KernelRunner.mount(element) is called. It returns
   { pause, destroy }. The rules live in createRun(), which has no
   drawing in it, so a course can be played by a script (see KernelRunner.sim).

   Units are world pixels and seconds. y grows downward, as on a canvas. */
(function () {
  "use strict";
  var TAU = Math.PI * 2;

  /* ---------- tuning ---------- */
  var R = 18;              // radius of the curled-up axolotl
  var RUN = 660;           // as fast as running alone will take you
  var MAX = 1150;          // hills and gusts can push you this far
  var ACC = 440, BRAKE = 1500, COAST = 130;
  var SLOPE = 640;         // pull of a slope along the ground
  var GRAV = 1500, JUMP = 640, CUT = 240;
  var REV = 640, REVMAX = 460;   // letting go of a spin-up: least speed, and how much a full one adds
  var STICK = 170;         // slower than this upside down and you drop off

  /* ---------- courses ---------- */

  function course() {
    var spans = [], pts = null, x = 0, y = 0, later = [];
    var c = { spans: spans, rings: [], clouds: [], springs: [], gusts: [], checks: [], loops: [], ramps: [] };
    function begin() { pts = [{ x: x, y: y, a: 0 }]; spans.push({ pts: pts, thin: false }); }
    function curve(dx, f) {
      var n = Math.max(2, Math.ceil(dx / 12)), y0 = y, x0 = x;
      for (var i = 1; i <= n; i++) pts.push({ x: x0 + dx * i / n, y: y0 + f(i / n), a: 0 });
      x = x0 + dx; y = y0 + f(1);
    }
    begin();
    var b = {
      flat: function (dx) { curve(dx, function () { return 0; }); return b; },
      hill: function (dx, dy) { curve(dx, function (t) { return dy * (1 - Math.cos(Math.PI * t)) / 2; }); return b; },
      dip: function (dx, d) { curve(dx, function (t) { return d * (1 - Math.cos(TAU * t)) / 2; }); return b; },
      ramp: function (dx, up) { c.ramps.push({ x0: x, x1: x + dx }); curve(dx, function (t) { return -up * t * t; }); return b; },
      gap: function (dx, dy) { x += dx; y += dy || 0; begin(); return b; },
      loop: function (r) {
        var shift = 56, n = 56, x0 = x, y0 = y;
        c.loops.push({ x: x0 + shift / 2, y: y0 - r, r: r, x0: x0, x1: x0 + shift });
        for (var i = 1; i <= n; i++) {
          var a = -TAU * i / n;
          pts.push({ x: x0 + shift * i / n - r * Math.sin(a), y: y0 - r + r * Math.cos(a), a: 0, loop: i < n });
        }
        x = x0 + shift;
        for (i = 1; i < 8; i++) {
          var q = -TAU * i / 8;
          c.rings.push({ x: x0 + shift * i / 8 - (r - 34) * Math.sin(q), y: y0 - r + (r - 34) * Math.cos(q) });
        }
        return b;
      },
      // things are placed dx past (or, if negative, before) the end of the ground laid so far
      rings: function (dx, n, lift, gap) { var x0 = x + dx; later.push(function () { for (var i = 0; i < n; i++) { var px = x0 + i * (gap || 46); c.rings.push({ x: px, y: groundY(c, px) - (lift || 26) }); } }); return b; },
      arc: function (dx, w, h, n) { var x0 = x + dx, y0 = y; for (var i = 0; i < n; i++) { var t = n > 1 ? i / (n - 1) : 0.5; c.rings.push({ x: x0 + w * t, y: y0 - 30 - h * 4 * t * (1 - t) }); } return b; },
      ledge: function (dx, lift, w, n) {
        var x0 = x + dx, y0 = y - lift;
        spans.push({ thin: true, pts: [{ x: x0, y: y0, a: 0 }, { x: x0 + w, y: y0, a: 0 }] });
        for (var i = 0; i < (n || 0); i++) c.rings.push({ x: x0 + w * (i + 1) / (n + 1), y: y0 - 26 });
        return b;
      },
      cloud: function (dx, roam) { var x0 = x + dx; later.push(function () { c.clouds.push({ x: x0, home: x0, roam: roam || 0, y: 0, gone: 0 }); }); return b; },
      spring: function (dx, power) { var x0 = x + dx; later.push(function () { c.springs.push({ x: x0, y: groundY(c, x0), power: power || 1000, t: 9 }); }); return b; },
      gust: function (dx) { var x0 = x + dx; later.push(function () { c.gusts.push({ x: x0, y: groundY(c, x0) }); }); return b; },
      check: function (dx) { var x0 = x + dx; later.push(function () { c.checks.push({ x: x0, y: groundY(c, x0), on: false }); }); return b; },
      done: function (name, line) {
        c.name = name; c.line = line;
        c.goal = { x: x + 260, y: y };
        curve(1500, function () { return 0; });
        c.end = x;
        spans.forEach(measure);
        later.forEach(function (f) { f(); });
        c.bottom = -Infinity;
        spans.forEach(function (s) { s.pts.forEach(function (p) { c.bottom = Math.max(c.bottom, p.y); }); });
        return c;
      }
    };
    return b;
  }

  // running length and a smooth, unwrapped angle at every point of a span
  function measure(span) {
    var p = span.pts, i, prev = 0, seg = [];
    p[0].s = 0;
    for (i = 1; i < p.length; i++) {
      var dx = p[i].x - p[i - 1].x, dy = p[i].y - p[i - 1].y, a = Math.atan2(dy, dx);
      while (a - prev > Math.PI) a -= TAU;
      while (a - prev < -Math.PI) a += TAU;
      seg.push(a); prev = a;
      p[i].s = p[i - 1].s + Math.hypot(dx, dy);
    }
    for (i = 0; i < p.length; i++) p[i].a = i === 0 ? seg[0] : i === p.length - 1 ? seg[i - 1] : (seg[i - 1] + seg[i]) / 2;
    span.len = p[p.length - 1].s;
    span.x0 = p[0].x; span.x1 = p[p.length - 1].x;
    // the ground as seen from above: loops left out, so x always increases
    span.top = p.filter(function (q) { return !q.loop; });
  }

  function find(list, k, v) {
    var lo = 0, hi = list.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (list[mid][k] <= v) lo = mid; else hi = mid; }
    return lo;
  }
  function at(span, s) {
    var p = span.pts, i = find(p, "s", s), A = p[i], B = p[i + 1], t = (s - A.s) / (B.s - A.s || 1);
    return { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, a: A.a + (B.a - A.a) * t, k: (B.a - A.a) / (B.s - A.s || 1), loop: !!(A.loop || B.loop) };
  }
  function topAt(span, x) {
    var p = span.top, i = find(p, "x", x), A = p[i], B = p[i + 1], t = (x - A.x) / (B.x - A.x || 1);
    return { y: A.y + (B.y - A.y) * t, A: A, B: B, t: t };
  }
  function groundY(c, x) {
    var solid = c.spans.filter(function (s) { return !s.thin; }), near = solid[0];
    solid.forEach(function (s) { if (s.x0 <= x) near = s; });
    return topAt(near, Math.max(near.x0, Math.min(near.x1, x))).y;
  }

  var COURSES = [
    function () {
      return course()
        .flat(420).rings(-160, 4)
        .hill(620, 190).rings(-480, 7)
        .flat(260).hill(420, -90).hill(520, 200).rings(-440, 7)
        .flat(380).cloud(-120).arc(-230, 220, 120, 5)
        .flat(300).check(-180)
        .hill(700, 260).rings(-560, 8).gust(-40)
        .flat(260).loop(130).flat(420).rings(-300, 5)
        .dip(520, 90).dip(520, 110).rings(-420, 7)
        .flat(260).ramp(260, 70).arc(20, 240, 70, 5).gap(280, 40)
        .flat(520).check(-380).rings(-240, 4)
        .hill(500, 170).flat(300).spring(-120).ledge(40, 230, 420, 7)
        .flat(620).cloud(-320, 70)
        .hill(800, 300).rings(-620, 9).gust(0)
        .flat(300).loop(150).flat(260)
        .hill(500, -120).ramp(220, 60).arc(20, 300, 100, 6).gap(340, 90)
        .flat(500).rings(-360, 5).check(-300).hill(420, -130).flat(260).cloud(-60, 40)
        .hill(620, 210).rings(-480, 7).hill(360, -90).hill(560, 220).rings(-430, 7)
        .flat(360).spring(-140).ledge(20, 240, 340, 5).ledge(470, 310, 300, 5)
        .flat(760).cloud(-460, 60).check(-60)
        .dip(560, 120).dip(560, 140).dip(560, 120).rings(-1540, 14, 26, 100)
        .flat(300).hill(980, 400).rings(-800, 11).gust(-10)
        .flat(280).loop(140).flat(220).loop(180).flat(420).rings(-300, 5)
        .hill(420, -110).flat(240)
        .done("The trailhead", "Long hills and soft landings, at the edge of the wood.");
    },
    function () {
      return course()
        .flat(420).rings(-180, 4)
        .hill(520, 220).rings(-400, 6).hill(340, -110).hill(420, 170)
        .flat(300).cloud(-90, 50)
        .flat(260).gap(200, 0).flat(380).arc(-560, 160, 110, 4)
        .cloud(-120).flat(220).gap(240, -20).flat(420).arc(-640, 200, 110, 4)
        .check(-260).rings(-160, 4)
        .hill(820, 340).rings(-660, 10).gust(-20)
        .flat(240).loop(140).flat(240).loop(170).flat(420).rings(-300, 5)
        .cloud(-60, 60).flat(260).spring(-60, 1080).ledge(80, 250, 360, 6).ledge(560, 330, 320, 6)
        .flat(640).cloud(-420, 80).cloud(-120)
        .hill(460, 160).check(-20)
        .flat(460).ramp(300, 100).arc(30, 330, 90, 6).gap(400, 60)
        .hill(620, 240).rings(-480, 7)
        .dip(420, 110).dip(420, 130).dip(420, 110).rings(-1160, 12, 26, 90)
        .flat(340).cloud(-150)
        .flat(200).ledge(40, 70, 220, 3).ledge(350, 90, 200, 3).gap(620, 0)
        .flat(460).check(-330)
        .hill(900, 380).rings(-720, 10).gust(0)
        .flat(280).loop(180).flat(300)
        .hill(420, -140).check(-20).flat(320).cloud(-80, 50)
        .flat(260).gap(230, 30).flat(360).gap(230, 30).flat(360).arc(-1130, 170, 110, 4).arc(-540, 170, 110, 4)
        .cloud(-90).flat(300).spring(-100, 1120).ledge(40, 270, 300, 5).ledge(480, 360, 300, 5).ledge(920, 270, 300, 5)
        .flat(620).cloud(-400, 90).cloud(-100, 40).flat(520).check(-80)
        .hill(760, 320).rings(-600, 9).gust(0).flat(160)
        .ramp(320, 120).arc(40, 400, 110, 7).gap(480, 120)
        .hill(640, 260).rings(-500, 7)
        .flat(300).cloud(-60).hill(380, -120).hill(560, 260).gust(0)
        .flat(260).loop(150).flat(200).loop(190).flat(400).rings(-280, 5)
        .hill(400, -100).flat(280)
        .done("The deep wood", "Darker, with more gaps and more weather.");
    },
    function () {
      return course()
        .flat(420).rings(-180, 4)
        .hill(720, 320).rings(-560, 8).gust(0)
        .flat(240).loop(150).flat(200).loop(150).flat(360)
        .ramp(280, 100).arc(30, 330, 100, 6).gap(400, 100)
        .flat(540).check(-420).cloud(-120, 60)
        .flat(260).spring(-80, 1100).ledge(60, 280, 260, 4).ledge(420, 360, 260, 4).ledge(790, 280, 260, 4)
        .flat(420).cloud(-200, 80).gap(260, 0).flat(460).cloud(-140, 40)
        .hill(560, 240).check(-10)
        .flat(420).gap(200, 0).flat(380).gap(200, -20).flat(400).gap(210, -20).flat(420)
        .arc(-1795, 170, 110, 4).arc(-1215, 170, 110, 4).arc(-610, 170, 110, 4).check(-240)
        .hill(1000, 460).rings(-820, 11).gust(-20)
        .flat(260).loop(200).flat(260).gust(-60).loop(170).flat(240).loop(140).flat(420).rings(-300, 5)
        .dip(460, 140).dip(460, 160).rings(-800, 8, 26, 90)
        .flat(300).cloud(-80, 60).flat(320).cloud(-60, 60)
        .flat(260).check(-160)
        .hill(640, 260).rings(-500, 7).gust(0)
        .flat(120).ramp(320, 130).arc(40, 420, 110, 7).gap(500, 120)
        .hill(700, 280).rings(-560, 8).gust(0)
        .flat(260).loop(220).flat(360).check(-60).hill(420, -150)
        .flat(320).cloud(-100, 60).gap(230, -20).flat(300).cloud(-90).gap(240, 30).flat(420)
        .arc(-1090, 170, 110, 4).arc(-560, 180, 110, 4)
        .spring(-90, 1100).ledge(40, 280, 240, 4).ledge(400, 370, 240, 4).ledge(760, 460, 240, 4)
        .flat(560).cloud(-380, 80).cloud(-120, 50).flat(500).check(-60)
        .hill(560, 230).hill(300, -80).hill(560, 260).rings(-1250, 13, 26, 95)
        .flat(260).ramp(260, 90).arc(30, 330, 90, 6).gap(400, 80)
        .dip(480, 150).dip(480, 170).dip(480, 150).rings(-1300, 13, 26, 95)
        .flat(260).check(-120).cloud(80, 40)
        .flat(320).hill(1100, 520).rings(-900, 12).gust(0)
        .flat(240).loop(140).flat(180).loop(170).flat(180).loop(200).flat(180).gust(-40).loop(230).flat(420).rings(-300, 5)
        .hill(420, -110).flat(260)
        .done("The center", "Loop after loop, all the way in.");
    }
  ];

  /* ---------- the rules ---------- */

  function createRun(index) {
    var c = COURSES[index]();
    var me = { x: 120, y: 0, vx: 0, vy: 0, on: c.spans[0], s: 120, v: 0, a: 0, face: 1, ball: false, rev: 0, spin: 0, hurt: 0, wait: 0, coyote: 0, loop: false };
    var run = { course: c, me: me, rings: 0, total: c.rings.length, groundY: groundY, time: 0, moving: false, state: "roll", events: [] };
    var home = { x: 120 }, buffer = 0, held = false, rose = false;
    place(120);

    function tell(name, x, y) { run.events.push({ name: name, x: x, y: y }); }
    function place(x) {
      var span = c.spans.filter(function (s) { return !s.thin && s.x0 <= x && s.x1 >= x; })[0], g = topAt(span, x);
      me.on = span; me.s = g.A.s + (g.B.s - g.A.s) * g.t; me.v = me.vx = me.vy = 0; me.a = 0; me.ball = false; me.rev = 0; me.face = 1; me.coyote = 0;
      follow();
    }
    function follow() {
      var p = at(me.on, me.s);
      me.a = p.a; me.loop = p.loop; me.turn = p.loop ? (-p.a / TAU % 1 + 1) % 1 : 0;
      me.x = p.x + Math.sin(p.a) * R; me.y = p.y - Math.cos(p.a) * R;
      return p;
    }
    function leave(kick) {
      me.vx = me.v * Math.cos(me.a) + Math.sin(me.a) * kick;
      me.vy = me.v * Math.sin(me.a) - Math.cos(me.a) * kick;
      me.on = null; me.loop = false; rose = kick > 0;
    }

    function roll(input, dt) {
      var way = (input.right ? 1 : 0) - (input.left ? 1 : 0), v = me.v, p;
      if (me.wait > 0) way = 0;
      // standing still with down held: spin on the spot, then let go to launch
      if (me.rev > 0 || (input.down && Math.abs(v) < 70 && Math.abs(Math.sin(me.a)) < 0.5 && !me.loop)) {
        if (way) me.face = way;
        if (input.down) {
          if (!me.rev) { me.rev = 0.12; tell("rev", me.x, me.y); }
          if (buffer > 0) { buffer = 0; me.rev += 0.3; tell("rev", me.x, me.y); }
          me.rev = Math.min(1, me.rev + dt * 0.9); me.v = 0; me.ball = true; me.spin += me.face * (16 + me.rev * 26) * dt;
          return;
        }
        v = me.face * (REV + REVMAX * me.rev); me.rev = 0; tell("launch", me.x, me.y);
      }
      if (input.down && Math.abs(v) >= 70 && !me.ball) { me.ball = true; tell("curl", me.x, me.y); }
      if (me.ball && Math.abs(v) < 70 && !input.down) me.ball = false;
      v += SLOPE * Math.sin(me.a) * (me.ball && v * Math.sin(me.a) > 0 ? 1.3 : 1) * dt;
      if (me.ball) {
        // curled up: no running, but the ground hardly slows you
        if (way && v * way < 0) v += way * BRAKE * 0.4 * dt;
        else v -= Math.sign(v) * Math.min(Math.abs(v), 55 * dt);
      } else if (way) {
        me.face = way;
        if (v * way < 0) v += way * BRAKE * dt;
        else if (Math.abs(v) < RUN) v += way * ACC * dt;
        else v -= Math.sign(v) * 60 * dt;
      } else v -= Math.sign(v) * Math.min(Math.abs(v), COAST * dt);
      me.v = v = Math.max(-MAX, Math.min(MAX, v));
      me.s += v * dt;
      me.spin += v * dt / R;
      if (me.s <= 0 && me.on === c.spans[0]) { me.s = 0; me.v = 0; }
      if (me.s < 0 || me.s > me.on.len) {
        me.s = Math.max(0, Math.min(me.on.len, me.s)); follow(); leave(0); me.coyote = 0.09;
        return;
      }
      p = follow();
      if (Math.cos(me.a) < 0.15 && Math.abs(me.v) < STICK) { leave(40); return; }
      // fast over a crest: the ground falls away and you fly
      if (!p.loop && p.k > 0 && me.v * me.v * p.k > GRAV * 1.9) { leave(0); me.coyote = 0.09; return; }
      if (buffer > 0) { buffer = 0; leave(JUMP); me.ball = true; tell("jump", me.x, me.y); }
    }

    function fly(input, dt) {
      var way = (input.right ? 1 : 0) - (input.left ? 1 : 0), px = me.x, py = me.y;
      if (me.wait > 0) way = 0;
      if (way) me.face = way;
      if (way && (me.vx * way < RUN)) me.vx += way * 620 * dt;
      if (rose && !input.jump && me.vy < -CUT) me.vy = -CUT;
      me.vy = Math.min(me.vy + GRAV * dt, 1300);
      me.x += me.vx * dt; me.y += me.vy * dt;
      me.spin += (Math.abs(me.vx) > 200 ? me.vx : 200 * me.face) * dt / R * 0.9;
      if (me.x < 20) { me.x = 20; me.vx = 0; }
      if (buffer > 0 && me.coyote > 0) { buffer = 0; me.coyote = 0; me.vy = -JUMP; rose = true; me.ball = true; tell("jump", me.x, me.y); }
      if (input.down) me.ball = true;
      me.coyote -= dt;
      for (var i = 0; i < c.spans.length; i++) {
        var sp = c.spans[i];
        if (me.x < sp.x0 || me.x > sp.x1) continue;
        var g = topAt(sp, me.x), was = topAt(sp, Math.max(sp.x0, Math.min(sp.x1, px))).y, foot = me.y + R;
        if (foot < g.y) continue;
        if (py + R <= was + (sp.thin ? 3 : 14)) {
          var a = Math.atan2(g.B.y - g.A.y, g.B.x - g.A.x);
          if (me.vx * Math.sin(a) - me.vy * Math.cos(a) > 0) continue;   // moving away from it
          me.on = sp; me.ball = !!input.down;
          me.v = me.vx * Math.cos(a) + me.vy * Math.sin(a);
          // the short floor under a loop: carry on past it, or back out the way you came
          me.s = g.A.loop || g.B.s - g.A.s > 60 && !sp.thin ? (me.vx < 0 ? g.A.s : g.B.s) : g.A.s + (g.B.s - g.A.s) * g.t;
          follow(); tell("land", me.x, me.y);
          return;
        }
        if (!sp.thin) { me.x = me.x - sp.x0 < sp.x1 - me.x ? Math.min(px, sp.x0 - 1) : Math.max(px, sp.x1 + 1); me.vx = 0; }
      }
      if (me.y > groundY(c, me.x) + 520) { tell("fall", me.x, me.y); place(home.x); me.wait = 0.35; me.hurt = 1; }
    }

    function touch(dt) {
      var i, o;
      for (i = 0; i < c.rings.length; i++) {
        o = c.rings[i];
        if (!o.got && Math.abs(o.x - me.x) < 34 && Math.abs(o.y - me.y) < 34) { o.got = true; run.rings++; tell("ring", o.x, o.y); }
      }
      for (i = 0; i < c.springs.length; i++) {
        o = c.springs[i]; o.t += dt;
        if (o.t > 0.3 && Math.abs(o.x - me.x) < 34 && Math.abs(o.y - R - me.y) < 24 && (me.on || me.vy >= 0)) {
          o.t = 0; if (me.on) leave(0); me.vy = -o.power; rose = false; me.ball = false; me.coyote = 0; tell("spring", o.x, o.y);
        }
      }
      if (me.on) for (i = 0; i < c.gusts.length; i++) {
        o = c.gusts[i];
        if (Math.abs(o.x - me.x) < 40 && !me.loop && me.v > 0 && me.v < 860 && !(o.t > run.time)) { o.t = run.time + 1; me.v = 860; tell("gust", o.x, o.y); }
      }
      for (i = 0; i < c.checks.length; i++) {
        o = c.checks[i];
        if (!o.on && me.x > o.x) { o.on = true; home = o; tell("check", o.x, o.y); }
      }
      for (i = 0; i < c.clouds.length; i++) {
        o = c.clouds[i];
        if (o.gone) { o.gone += dt; continue; }
        o.x = o.home + Math.sin(run.time * 1.3 + i) * o.roam;
        o.y = groundY(c, o.x) - 34;
        if (me.loop || Math.abs(o.x - me.x) > 46 || Math.abs(o.y - me.y) > 40) continue;
        var above = !me.on && me.vy > 0 && me.y < o.y - 4;
        if (above || me.ball) {
          o.gone = dt; tell("burst", o.x, o.y);
          if (above) { me.vy = -Math.max(420, me.vy * 0.7); rose = false; }
        } else if (me.hurt <= 0) {
          var lost = Math.min(5, run.rings), dir = me.x < o.x ? -1 : 1;
          run.rings -= lost;
          if (me.on) leave(0);
          me.vx = 230 * dir; me.vy = -330; rose = false; me.coyote = 0; me.hurt = 1.6; me.wait = 0.3; me.ball = false; me.rev = 0;
          tell("hit", me.x, me.y); run.events[run.events.length - 1].lost = lost;
        }
      }
      if (me.x > c.goal.x - 30) { run.state = "home"; tell("home", me.x, me.y); }
    }

    // input: { left, right, jump }, all true while held
    run.step = function (input, dt) {
      if (run.state !== "roll") return;
      if (input.left || input.right || input.jump) run.moving = true;
      if (run.moving) run.time += dt;
      buffer = input.jump && !held ? 0.12 : buffer - dt;
      held = !!input.jump;
      me.hurt -= dt; me.wait -= dt;
      if (me.on) roll(input, dt); else fly(input, dt);
      touch(dt);
    };
    return run;
  }

  if (typeof window === "undefined") { globalThis.KernelRunner = { sim: createRun, count: COURSES.length }; return; }
  /* ---------- the labyrinth: one winding path that holds all three courses ---------- */

  // six rings, walked there and back, each a little nearer the center. Points are in a circle of radius 1.
  var PATH = (function () {
    var pts = [], rings = 6, way = 1, start = Math.PI / 2 + 0.2;   // begins at the foot, like the way into a labyrinth
    function radius(i) { return 0.94 - i * 0.142; }
    var a = start;
    pts.push([Math.cos(a) * 1.16, Math.sin(a) * 1.16]);
    for (var i = 0; i < rings; i++) {
      var r = radius(i), sweep = TAU - 0.55 - i * 0.07, n = Math.ceil(sweep * r * 26);
      for (var k = 0; k <= n; k++) pts.push([Math.cos(a + way * sweep * k / n) * r, Math.sin(a + way * sweep * k / n) * r]);
      a += way * sweep;
      if (i < rings - 1) { // double back into the next ring
        var mid = (r + radius(i + 1)) / 2, half = (r - radius(i + 1)) / 2;
        for (k = 1; k < 8; k++) { var q = Math.PI * k / 8, rr = mid + half * Math.cos(q), aa = a + way * half * Math.sin(q) / mid; pts.push([Math.cos(aa) * rr, Math.sin(aa) * rr]); }
      }
      way = -way;
    }
    pts.push([0, 0]);
    var len = [0];
    for (i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts: pts, len: len, total: len[len.length - 1] };
  })();

  /* ---------- the panel, the controls and the sound ---------- */

  var HTML =
    '<div class="kr-stage" tabindex="0" role="application" aria-label="Let it roll, a downhill forest game. Hold the right arrow to run, space to jump, down to curl into a ball. Escape pauses.">' +
      '<canvas class="kr-view"></canvas>' +
      '<div class="kr-hud"><span class="kr-count"><i aria-hidden="true"></i><b data-kr="rings">0</b><span class="kr-sr"> rings</span></span><span data-kr="time">0:00</span>' +
        '<span class="kr-hud-r"><button type="button" data-kr="sound" aria-pressed="false">Sound off</button><button type="button" data-kr="pause">Pause</button></span></div>' +
      '<canvas class="kr-map" role="img" aria-label="Map: a labyrinth, with your place on the path to the center"></canvas>' +
      '<div class="kr-over"><p class="kr-t">Let it roll</p><p class="kr-p">Finding the trail.</p><button type="button" class="btn btn-brass" data-kr="go" hidden></button><div class="kr-pick" role="group" aria-label="Choose a course"></div></div>' +
    '</div>' +
    '<div class="kr-pad"><div class="kr-way" aria-label="Slide left or right to run"><span>&larr;</span><span>&rarr;</span></div><div class="kr-btn kr-curl">Curl</div><div class="kr-btn kr-jump">Jump</div></div>' +
    '<p class="kr-how kr-keys">Right arrow runs and space jumps. Down curls you into a ball. Hold down while standing still, then let go, to launch.</p>' +
    '<p class="kr-how kr-touch">Hold an arrow to run. Curl rolls you into a ball. Hold Curl while standing still, then let go, to launch.</p>' +
    '<p class="kr-sr" data-kr="say" aria-live="polite"></p>';

  var BASE = (document.currentScript && document.currentScript.src || "").replace(/[^\/]*$/, "");
  function fetchScript(name) {
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = BASE + name; s.onload = ok; s.onerror = function () { s.remove(); no(); }; document.head.appendChild(s); });
  }
  var parts = null;
  function forestReady() {
    if (!parts) parts = (window.THREE ? Promise.resolve() : fetchScript("three.min.js?v=160")).then(function () { return window.KernelForest || fetchScript("forest.js?v=20261223b"); }).catch(function (e) { parts = null; throw e; });
    return parts;
  }

  function clock(t) { var s = Math.floor(t); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + s % 60; }

  function mount(host) {
    var root = document.createElement("div");
    root.className = "kr"; root.innerHTML = HTML; host.appendChild(root);
    function el(n) { return root.querySelector("[data-kr=" + n + "]"); }
    var stage = root.querySelector(".kr-stage"), canvas = root.querySelector(".kr-view"), map = root.querySelector(".kr-map"), mg = map.getContext("2d");
    var over = root.querySelector(".kr-over"), title = root.querySelector(".kr-t"), text = root.querySelector(".kr-p"), pick = root.querySelector(".kr-pick");
    var go = el("go"), pauseBtn = el("pause"), soundBtn = el("sound"), way = root.querySelector(".kr-way"), jumpPad = root.querySelector(".kr-jump"), curlPad = root.querySelector(".kr-curl");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");
    var forest = null, level = 0, state = "loading", run, input = {}, last = 0, raf = 0, debt = 0, intro = 1, endT = 0, by = false;
    var seen = { rings: -1, time: "" }, off = [], best = {};
    try { best = JSON.parse(localStorage.getItem("kernel-runner-best2")) || {}; } catch (e) { /* private mode: no best times */ }
    pauseBtn.hidden = true;

    function on(target, name, fn, opt) { target.addEventListener(name, fn, opt); off.push(function () { target.removeEventListener(name, fn, opt); }); }

    // the pomegranate from the logo at the top of the page, for the signs and the center
    function readMark() {
      var p = document.querySelector(".lk-icon path"), out = { shell: null, seeds: [] };
      if (p && window.Path2D) out.shell = new Path2D(p.getAttribute("d"));
      Array.prototype.forEach.call(document.querySelectorAll(".lk-icon ellipse"), function (e) {
        function v(n) { return parseFloat(e.getAttribute(n)); }
        var rot = /rotate\(([-\d.]+)/.exec(e.getAttribute("transform") || "");
        out.seeds.push({ x: v("cx"), y: v("cy"), rx: v("rx"), ry: v("ry"), a: rot ? rot[1] * Math.PI / 180 : 0 });
      });
      return out;
    }

    /* ---------- sound: off until asked for ---------- */
    var audio = null, loud = false;
    function note(freq, to, len, vol, type) {
      if (!loud || !audio) return;
      var o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime;
      o.type = type || "sine"; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
      v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(v); v.connect(audio.destination); o.start(t); o.stop(t + len);
    }
    var step = 0, SCALE = [392, 440, 523, 587, 659, 784];
    var SOUNDS = {
      ring: function () { var f = SCALE[step++ % SCALE.length]; note(f, f, 0.26, 0.05, "triangle"); note(f * 3, f * 3, 0.12, 0.012); },
      jump: function () { note(180, 310, 0.16, 0.06); },
      curl: function () { note(240, 120, 0.18, 0.05); },
      rev: function () { note(110 + run.me.rev * 160, 260 + run.me.rev * 260, 0.2, 0.06, "triangle"); },
      launch: function () { note(520, 130, 0.35, 0.09, "triangle"); },
      spring: function () { note(200, 560, 0.3, 0.07); },
      burst: function () { note(160, 70, 0.22, 0.1, "triangle"); },
      hit: function () { note(140, 60, 0.35, 0.12, "triangle"); },
      check: function () { note(523, 523, 0.3, 0.04); note(784, 784, 0.5, 0.03); },
      home: function () { note(392, 392, 0.9, 0.05); note(494, 494, 1.1, 0.05); note(587, 587, 1.4, 0.05); }
    };

    /* ---------- starting, pausing, finishing ---------- */
    function load(i) {
      level = i; run = createRun(i); debt = 0; step = 0; endT = 0; intro = 1;
      forest.load(run, i); hud();
    }
    function show(t, p, label) {
      title.textContent = t; text.textContent = p; go.textContent = label; go.hidden = false; over.hidden = false; pauseBtn.hidden = true;
      Array.prototype.forEach.call(pick.children, function (b, i) { b.setAttribute("aria-pressed", String(i === level)); });
    }
    function idle() {
      state = "idle"; over.className = "kr-over";
      show("Let it roll", run.course.line + (best[level] ? " Your best is " + best[level].toFixed(1) + " seconds." : " Follow the labyrinth in to the center."), "Start running");
      wake();
    }
    function play() {
      if (!forest) return;
      if (state === "home") load(level < COURSES.length - 1 ? level + 1 : 0);
      state = "play"; input = {}; over.hidden = true; pauseBtn.hidden = false;
      stage.focus({ preventScroll: true }); stage.scrollIntoView({ block: "nearest" }); wake();
    }
    function pause() {
      if (state !== "play") return;
      state = "paused"; input = {}; over.className = "kr-over is-dim";
      show("Paused", "The forest will wait.", "Keep running");
    }
    function finish() {
      var t = run.time, was = best[level], record = !was || t < was;
      if (record) { best[level] = t; try { localStorage.setItem("kernel-runner-best2", JSON.stringify(best)); } catch (e) { /* not kept */ } }
      state = "ending"; endT = 0;
      setTimeout(function () {
        if (state !== "ending") return;
        state = "home"; over.className = "kr-over is-dim";
        var line = t.toFixed(1) + " seconds, with " + run.rings + " of " + run.total + " rings." + (was ? record ? " A new best." : " Your best is " + was.toFixed(1) + "." : ""), more = level < COURSES.length - 1;
        show(more ? "Further in" : "You found the center", line, more ? "Next: " + NAMES[level + 1] : "Run it again");
        el("say").textContent = line;
        if (stage.contains(document.activeElement)) go.focus({ preventScroll: true });
      }, still.matches ? 300 : 1500);
    }
    function hud() {
      var t = clock(run.time);
      if (seen.rings !== run.rings) el("rings").textContent = seen.rings = run.rings;
      if (seen.time !== t) el("time").textContent = seen.time = t;
      drawMap();
    }

    /* ---------- the map: where you are in the labyrinth ---------- */
    var LENGTHS = [], NAMES = [], sum = 0;
    COURSES.forEach(function (make, i) {
      var c = make(), b = document.createElement("button"); LENGTHS.push(c.goal.x); NAMES.push(c.name); sum += c.goal.x;
      b.type = "button"; b.textContent = c.name; pick.appendChild(b);
      on(b, "click", function () { if (!forest) return; load(i); idle(); });
    });
    function drawMap() {
      var w = map.width, half = w / 2, k = half * 0.8, i;
      if (!w) return;
      var before = 0; for (i = 0; i < level; i++) before += LENGTHS[i];
      var here = (before + Math.max(0, Math.min(LENGTHS[level], run.me.x))) / sum * PATH.total;
      mg.setTransform(1, 0, 0, 1, 0, 0); mg.clearRect(0, 0, w, w); mg.translate(half, half * 0.96); mg.scale(k, k); mg.lineCap = mg.lineJoin = "round";
      function trace(from, to, width, color) {
        var on = false; mg.beginPath();
        for (var i = 1; i < PATH.pts.length; i++) {
          var a = PATH.len[i - 1], b = PATH.len[i]; if (b < from || a > to) continue;
          var p = PATH.pts[i - 1], q = PATH.pts[i], s = Math.max(0, (from - a) / (b - a)), e = Math.min(1, (to - a) / (b - a));
          if (!on) { mg.moveTo(p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s); on = true; }
          mg.lineTo(p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e);
        }
        mg.lineWidth = width; mg.strokeStyle = color; mg.stroke();
      }
      trace(0, PATH.total, 0.125, "rgba(12,20,16,0.72)"); trace(0, PATH.total, 0.062, "#EFEADB"); trace(0, here, 0.07, "#E0A93A");
      mg.fillStyle = "#D9705F"; mg.beginPath(); mg.arc(0, 0, 0.1, 0, TAU); mg.fill();
      for (i = 1; i < PATH.pts.length - 1 && PATH.len[i] < here; i++);
      var t = (here - PATH.len[i - 1]) / (PATH.len[i] - PATH.len[i - 1] || 1), x = PATH.pts[i - 1][0] + (PATH.pts[i][0] - PATH.pts[i - 1][0]) * t, y = PATH.pts[i - 1][1] + (PATH.pts[i][1] - PATH.pts[i - 1][1]) * t;
      mg.fillStyle = "#F6B82E"; mg.strokeStyle = "#14201A"; mg.lineWidth = 0.045; mg.beginPath(); mg.arc(x, y, 0.115, 0, TAU); mg.fill(); mg.stroke();
    }

    /* ---------- controls ---------- */
    var KEYS = { ArrowRight: "right", KeyD: "right", ArrowLeft: "left", KeyA: "left", ArrowUp: "jump", KeyW: "jump", Space: "jump", ArrowDown: "down", KeyS: "down" };
    on(stage, "keydown", function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Escape" && state === "play") { e.preventDefault(); e.stopPropagation(); pause(); go.focus({ preventScroll: true }); return; }
      if (!KEYS[e.code] || e.target.tagName === "BUTTON" || state !== "play") return;
      e.preventDefault(); input[KEYS[e.code]] = true;
    });
    on(window, "keyup", function (e) { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
    on(stage, "focusout", function (e) { if (state === "play" && !root.contains(e.relatedTarget)) pause(); });
    on(document, "visibilitychange", function () { if (document.hidden) pause(); else wake(); });
    function hold(node, press, release) {
      on(node, "pointerdown", function (e) { if (state !== "play" || e.button) return; e.preventDefault(); node.setPointerCapture(e.pointerId); press(e); });
      on(node, "pointermove", function (e) { if (node.hasPointerCapture(e.pointerId) && state === "play") press(e); });
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { on(node, n, release); });
      on(node, "contextmenu", function (e) { e.preventDefault(); });
    }
    hold(way, function (e) {
      var r = way.getBoundingClientRect(), right = e.clientX > r.left + r.width / 2;
      input.right = right; input.left = !right; way.className = "kr-way " + (right ? "is-right" : "is-left");
    }, function () { input.right = input.left = false; way.className = "kr-way"; });
    function key(name, pad) { return [function () { input[name] = true; pad.classList.add("is-on"); }, function () { input[name] = false; pad.classList.remove("is-on"); }]; }
    var J = key("jump", jumpPad), C = key("down", curlPad);
    hold(jumpPad, J[0], J[1]); hold(canvas, J[0], J[1]); hold(curlPad, C[0], C[1]);
    on(go, "click", play);
    on(pauseBtn, "click", pause);
    on(soundBtn, "click", function () {
      loud = !loud;
      if (loud && !audio) { var A = window.AudioContext || window.webkitAudioContext; if (A) audio = new A(); }
      if (loud && audio) audio.resume();
      soundBtn.textContent = loud ? "Sound on" : "Sound off"; soundBtn.setAttribute("aria-pressed", String(loud));
      if (state === "play") stage.focus({ preventScroll: true });
    });

    /* ---------- the clock ---------- */
    function wake() { if (!raf && !by && forest && state !== "gone") { last = 0; raf = requestAnimationFrame(frame); } }
    function frame(now) {
      raf = 0;
      if (!forest || !canvas.offsetParent || document.hidden) return;   // put away: the size watcher wakes it again
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      if (last && state === "play") forest.pace(now - last);
      last = now;
      advance(dt);
      // a paused game holds still, and someone who asked for less motion gets a still title too
      if (state === "play" || state === "ending" || (state === "idle" && !still.matches) || (state === "home" && !still.matches)) raf = requestAnimationFrame(frame);
    }
    function advance(dt) {
      if (state === "play") {
        intro = Math.max(0, intro - dt * (still.matches ? 100 : 1.1));
        for (debt += dt; debt >= 1 / 120; debt -= 1 / 120) run.step(input, 1 / 120);
        run.events.forEach(function (e) { if (SOUNDS[e.name]) SOUNDS[e.name](); forest.react(e); }); run.events.length = 0;
        if (run.state === "home") finish();
      } else if (state === "ending" || state === "home") {
        endT += dt; run.me.on = null; run.me.ball = true; run.me.vx = 300; run.me.vy = 0; run.me.spin += dt * Math.max(2, 22 - endT * 14);
      }
      hud();
      var k = Math.min(1, endT / 0.9), c = run.course;
      forest.draw(dt, { intro: intro * intro * (3 - 2 * intro), k: 1 - Math.pow(1 - k, 3), home: endT > 0 ? { x: c.goal.x + 28, y: c.goal.y - (level === 2 ? 150 : 74) } : null });
    }

    function fit() {
      var r = canvas.getBoundingClientRect(), m = map.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      if (!r.width || !forest) return;
      map.width = map.height = Math.round(m.width * d); forest.resize(r.width, r.height);
      if (!raf) { advance(0); wake(); }
    }
    var watch = window.ResizeObserver ? new ResizeObserver(fit) : null;
    if (watch) watch.observe(canvas); else on(window, "resize", fit);

    function begin() {
      text.textContent = "Finding the trail."; go.hidden = true;
      return forestReady().then(function () {
        if (state === "gone") return;
        forest = window.KernelForest.create(canvas, readMark());
        if (!forest) { state = "failed"; text.textContent = "This game needs 3D graphics, which this browser has turned off. Try another browser or device."; pick.hidden = true; return; }
        load(0); fit(); idle();
        if (root.offsetParent && (!document.activeElement || document.activeElement === document.body)) go.focus({ preventScroll: true });
      }, function () { state = "failed"; text.textContent = "The forest didn't load. Check your connection, then close this and open it again."; });
    }
    var ready = begin();
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); pause(); });

    return {
      pause: pause, ready: ready,
      destroy: function () { state = "gone"; if (raf) cancelAnimationFrame(raf); raf = 0; off.forEach(function (f) { f(); }); if (watch) watch.disconnect(); if (audio) audio.close(); if (forest) forest.destroy(); root.remove(); },
      // for checking pictures by script: step the game without the screen's clock
      _hold: function () { by = true; if (raf) cancelAnimationFrame(raf); raf = 0; },
      _run: function () { return run; },
      _step: function (keys, dt, times) { input = keys; for (var i = 1; i < (times || 1); i++) { run.step(keys, 1 / 120); run.step(keys, 1 / 120); } advance(dt); return run; },
      _forest: function () { return forest; }
    };
  }

  window.KernelRunner = { mount: mount, sim: createRun, count: COURSES.length };
})();
