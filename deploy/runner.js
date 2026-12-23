/* Kernel Lab: "Let it roll", the downhill kernel game
   ------------------------------------------------------------------
   A small side-scrolling game about momentum. A kernel rolls downhill,
   gathers seeds, runs loops, and pops when it is hot.

   Nothing here runs until KernelRunner.mount(element) is called. It returns
   { pause, destroy }. The rules live in createRun(), which has no
   drawing in it, so a course can be played by a script (see KernelRunner.sim).

   Units are world pixels and seconds. y grows downward, as on a canvas. */
(function () {
  "use strict";
  var TAU = Math.PI * 2;

  /* ---------- tuning ---------- */
  var R = 18;              // kernel radius
  var RUN = 660;           // as fast as running alone will take you
  var MAX = 1150;          // hills and gusts can push you this far
  var ACC = 440, BRAKE = 1500, COAST = 130;
  var SLOPE = 640;         // pull of a slope along the ground
  var GRAV = 1500, JUMP = 640, CUT = 240;
  var HOT_AT = 700;        // faster than running alone: hills and gusts warm the kernel up
  var STICK = 170;         // slower than this upside down and you drop off

  /* ---------- courses ---------- */

  function course() {
    var spans = [], pts = null, x = 0, y = 0, later = [];
    var c = { spans: spans, seeds: [], clouds: [], springs: [], gusts: [], checks: [], loops: [] };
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
      ramp: function (dx, up) { curve(dx, function (t) { return -up * t * t; }); return b; },
      gap: function (dx, dy) { x += dx; y += dy || 0; begin(); return b; },
      loop: function (r) {
        var shift = 56, n = 56, x0 = x, y0 = y;
        c.loops.push({ x: x0 + shift / 2, y: y0 - r, r: r });
        for (var i = 1; i <= n; i++) {
          var a = -TAU * i / n;
          pts.push({ x: x0 + shift * i / n - r * Math.sin(a), y: y0 - r + r * Math.cos(a), a: 0, loop: i < n });
        }
        x = x0 + shift;
        for (i = 1; i < 8; i++) {
          var q = -TAU * i / 8;
          c.seeds.push({ x: x0 + shift * i / 8 - (r - 34) * Math.sin(q), y: y0 - r + (r - 34) * Math.cos(q) });
        }
        return b;
      },
      // things are placed dx past (or, if negative, before) the end of the ground laid so far
      seeds: function (dx, n, lift, gap) { var x0 = x + dx; later.push(function () { for (var i = 0; i < n; i++) { var px = x0 + i * (gap || 46); c.seeds.push({ x: px, y: groundY(c, px) - (lift || 26) }); } }); return b; },
      arc: function (dx, w, h, n) { var x0 = x + dx, y0 = y; for (var i = 0; i < n; i++) { var t = n > 1 ? i / (n - 1) : 0.5; c.seeds.push({ x: x0 + w * t, y: y0 - 30 - h * 4 * t * (1 - t) }); } return b; },
      ledge: function (dx, lift, w, n) {
        var x0 = x + dx, y0 = y - lift;
        spans.push({ thin: true, pts: [{ x: x0, y: y0, a: 0 }, { x: x0 + w, y: y0, a: 0 }] });
        for (var i = 0; i < (n || 0); i++) c.seeds.push({ x: x0 + w * (i + 1) / (n + 1), y: y0 - 26 });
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
        .flat(420).seeds(-160, 4)
        .hill(620, 190).seeds(-480, 7)
        .flat(260).hill(420, -90).hill(520, 200).seeds(-440, 7)
        .flat(380).cloud(-120).arc(-230, 220, 120, 5)
        .flat(300).check(-180)
        .hill(700, 260).seeds(-560, 8).gust(-40)
        .flat(260).loop(130).flat(420).seeds(-300, 5)
        .dip(520, 90).dip(520, 110).seeds(-420, 7)
        .flat(260).ramp(260, 70).arc(20, 240, 70, 5).gap(280, 40)
        .flat(520).check(-380).seeds(-240, 4)
        .hill(500, 170).flat(300).spring(-120).ledge(40, 230, 420, 7)
        .flat(620).cloud(-320, 70)
        .hill(800, 300).seeds(-620, 9).gust(0)
        .flat(300).loop(150).flat(260)
        .hill(500, -120).ramp(220, 60).arc(20, 300, 100, 6).gap(340, 90)
        .flat(500).seeds(-360, 5).check(-300).hill(420, -130).flat(260).cloud(-60, 40)
        .hill(620, 210).seeds(-480, 7).hill(360, -90).hill(560, 220).seeds(-430, 7)
        .flat(360).spring(-140).ledge(20, 240, 340, 5).ledge(470, 310, 300, 5)
        .flat(760).cloud(-460, 60).check(-60)
        .dip(560, 120).dip(560, 140).dip(560, 120).seeds(-1540, 14, 26, 100)
        .flat(300).hill(980, 400).seeds(-800, 11).gust(-10)
        .flat(280).loop(140).flat(220).loop(180).flat(420).seeds(-300, 5)
        .hill(420, -110).flat(240)
        .done("First field", "Long hills and soft landings.");
    },
    function () {
      return course()
        .flat(420).seeds(-180, 4)
        .hill(520, 220).seeds(-400, 6).hill(340, -110).hill(420, 170)
        .flat(300).cloud(-90, 50)
        .flat(260).gap(200, 0).flat(380).arc(-560, 160, 110, 4)
        .cloud(-120).flat(220).gap(240, -20).flat(420).arc(-640, 200, 110, 4)
        .check(-260).seeds(-160, 4)
        .hill(820, 340).seeds(-660, 10).gust(-20)
        .flat(240).loop(140).flat(240).loop(170).flat(420).seeds(-300, 5)
        .cloud(-60, 60).flat(260).spring(-60, 1080).ledge(80, 250, 360, 6).ledge(560, 330, 320, 6)
        .flat(640).cloud(-420, 80).cloud(-120)
        .hill(460, 160).check(-20)
        .flat(460).ramp(300, 100).arc(30, 330, 90, 6).gap(400, 60)
        .hill(620, 240).seeds(-480, 7)
        .dip(420, 110).dip(420, 130).dip(420, 110).seeds(-1160, 12, 26, 90)
        .flat(340).cloud(-150)
        .flat(200).ledge(40, 70, 220, 3).ledge(350, 90, 200, 3).gap(620, 0)
        .flat(460).check(-330)
        .hill(900, 380).seeds(-720, 10).gust(0)
        .flat(280).loop(180).flat(300)
        .hill(420, -140).check(-20).flat(320).cloud(-80, 50)
        .flat(260).gap(230, 30).flat(360).gap(230, 30).flat(360).arc(-1130, 170, 110, 4).arc(-540, 170, 110, 4)
        .cloud(-90).flat(300).spring(-100, 1120).ledge(40, 270, 300, 5).ledge(480, 360, 300, 5).ledge(920, 270, 300, 5)
        .flat(620).cloud(-400, 90).cloud(-100, 40).flat(520).check(-80)
        .hill(760, 320).seeds(-600, 9).gust(0).flat(160)
        .ramp(320, 120).arc(40, 400, 110, 7).gap(480, 120)
        .hill(640, 260).seeds(-500, 7)
        .flat(300).cloud(-60).hill(380, -120).hill(560, 260).gust(0)
        .flat(260).loop(150).flat(200).loop(190).flat(400).seeds(-280, 5)
        .hill(400, -100).flat(280)
        .done("The orchard", "More gaps, more weather.");
    },
    function () {
      return course()
        .flat(420).seeds(-180, 4)
        .hill(720, 320).seeds(-560, 8).gust(0)
        .flat(240).loop(150).flat(200).loop(150).flat(360)
        .ramp(280, 100).arc(30, 330, 100, 6).gap(400, 100)
        .flat(540).check(-420).cloud(-120, 60)
        .flat(260).spring(-80, 1100).ledge(60, 280, 260, 4).ledge(420, 360, 260, 4).ledge(790, 280, 260, 4)
        .flat(420).cloud(-200, 80).gap(260, 0).flat(460).cloud(-140, 40)
        .hill(560, 240).check(-10)
        .flat(420).gap(230, 0).flat(260).gap(230, -30).flat(280).gap(240, -30).flat(420)
        .arc(-1840, 170, 110, 4).arc(-1350, 170, 110, 4).arc(-840, 170, 110, 4).check(-240)
        .hill(1000, 460).seeds(-820, 11).gust(-20)
        .flat(260).loop(200).flat(260).gust(-60).loop(170).flat(240).loop(140).flat(420).seeds(-300, 5)
        .dip(460, 140).dip(460, 160).seeds(-800, 8, 26, 90)
        .flat(300).cloud(-80, 60).flat(320).cloud(-60, 60)
        .flat(260).check(-160)
        .hill(640, 260).seeds(-500, 7).gust(0)
        .flat(120).ramp(320, 130).arc(40, 420, 110, 7).gap(500, 120)
        .hill(700, 280).seeds(-560, 8).gust(0)
        .flat(260).loop(220).flat(360).check(-60).hill(420, -150)
        .flat(320).cloud(-100, 60).gap(230, -20).flat(300).cloud(-90).gap(240, 30).flat(420)
        .arc(-1090, 170, 110, 4).arc(-560, 180, 110, 4)
        .spring(-90, 1100).ledge(40, 280, 240, 4).ledge(400, 370, 240, 4).ledge(760, 460, 240, 4)
        .flat(560).cloud(-380, 80).cloud(-120, 50).flat(500).check(-60)
        .hill(560, 230).hill(300, -80).hill(560, 260).seeds(-1250, 13, 26, 95)
        .flat(260).ramp(260, 90).arc(30, 330, 90, 6).gap(400, 80)
        .dip(480, 150).dip(480, 170).dip(480, 150).seeds(-1300, 13, 26, 95)
        .flat(260).check(-120).cloud(80, 40)
        .flat(320).hill(1100, 520).seeds(-900, 12).gust(0)
        .flat(240).loop(140).flat(180).loop(170).flat(180).loop(200).flat(180).gust(-40).loop(230).flat(420).seeds(-300, 5)
        .hill(420, -110).flat(260)
        .done("The rings", "Loop after loop, all the way to the center.");
    }
  ];

  /* ---------- the rules ---------- */

  function createRun(index) {
    var c = COURSES[index]();
    var me = { x: 120, y: 0, vx: 0, vy: 0, on: c.spans[0], s: 120, v: 0, a: 0, spin: 0, heat: 0, popped: 0, hurt: 0, wait: 0, coyote: 0, loop: false };
    var run = { course: c, me: me, seeds: 0, total: c.seeds.length, time: 0, moving: false, state: "roll", events: [] };
    var home = { x: 120 }, buffer = 0, held = false, rose = false;
    place(120);

    function tell(name, x, y) { run.events.push({ name: name, x: x, y: y }); }
    function place(x) {
      var span = c.spans.filter(function (s) { return !s.thin && s.x0 <= x && s.x1 >= x; })[0], g = topAt(span, x);
      me.on = span; me.s = g.A.s + (g.B.s - g.A.s) * g.t; me.v = me.vx = me.vy = 0; me.a = 0; me.heat = 0; me.popped = 0; me.coyote = 0;
      follow();
    }
    function follow() {
      var p = at(me.on, me.s);
      me.a = p.a; me.loop = p.loop;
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
      v += SLOPE * Math.sin(me.a) * dt;
      if (way) {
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
      if (buffer > 0) { buffer = 0; leave(JUMP); tell("jump", me.x, me.y); }
    }

    function fly(input, dt) {
      var way = (input.right ? 1 : 0) - (input.left ? 1 : 0), px = me.x, py = me.y;
      if (me.wait > 0) way = 0;
      if (way && (me.vx * way < RUN)) me.vx += way * 620 * dt;
      if (rose && !input.jump && me.vy < -CUT) me.vy = -CUT;
      me.vy += GRAV * (me.popped > 0 ? (me.vy > 0 ? 0.32 : 0.8) : 1) * dt;
      if (me.popped > 0) me.vy = Math.min(me.vy, 260);
      me.vy = Math.min(me.vy, 1300);
      me.x += me.vx * dt; me.y += me.vy * dt;
      me.spin += me.vx * dt / R * 0.8;
      if (me.x < 20) { me.x = 20; me.vx = 0; }
      if (buffer > 0) {
        if (me.coyote > 0) { buffer = 0; me.coyote = 0; me.vy = -JUMP; rose = true; tell("jump", me.x, me.y); }
        else if (me.heat >= 1) { buffer = 0; me.heat = 0; me.popped = 1.5; me.vy = -JUMP * 1.02; rose = false; tell("pop", me.x, me.y); }
      }
      me.coyote -= dt;
      for (var i = 0; i < c.spans.length; i++) {
        var sp = c.spans[i];
        if (me.x < sp.x0 || me.x > sp.x1) continue;
        var g = topAt(sp, me.x), was = topAt(sp, Math.max(sp.x0, Math.min(sp.x1, px))).y, foot = me.y + R;
        if (foot < g.y) continue;
        if (py + R <= was + (sp.thin ? 3 : 14)) {
          var a = Math.atan2(g.B.y - g.A.y, g.B.x - g.A.x);
          if (me.vx * Math.sin(a) - me.vy * Math.cos(a) > 0) continue;   // moving away from it
          me.on = sp; me.popped = 0;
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
      var i, o, speed = Math.abs(me.v), hot = me.heat >= 1;
      if (me.on && speed > HOT_AT) me.heat = Math.min(1, me.heat + dt * 1.6);
      else if (me.on) me.heat = Math.max(0, me.heat - dt * 0.3);
      if (!hot && me.heat >= 1) tell("hot", me.x, me.y);

      for (i = 0; i < c.seeds.length; i++) {
        o = c.seeds[i];
        if (!o.got && Math.abs(o.x - me.x) < 34 && Math.abs(o.y - me.y) < 34) { o.got = true; run.seeds++; tell("seed", o.x, o.y); }
      }
      for (i = 0; i < c.springs.length; i++) {
        o = c.springs[i]; o.t += dt;
        if (o.t > 0.3 && Math.abs(o.x - me.x) < 34 && Math.abs(o.y - R - me.y) < 24 && (me.on || me.vy >= 0)) {
          o.t = 0; if (me.on) leave(0); me.vy = -o.power; rose = false; me.coyote = 0; tell("spring", o.x, o.y);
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
        if (above || me.heat >= 1 || me.popped > 0) {
          o.gone = dt; tell("burst", o.x, o.y);
          if (above) { me.vy = -Math.max(420, me.vy * 0.7); rose = false; }
        } else if (me.hurt <= 0) {
          var lost = Math.min(5, run.seeds), dir = me.x < o.x ? -1 : 1;
          run.seeds -= lost;
          if (me.on) leave(0);
          me.vx = 230 * dir; me.vy = -330; rose = false; me.coyote = 0; me.hurt = 1.6; me.wait = 0.3; me.heat = 0;
          tell("hit", me.x, me.y);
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
      me.hurt -= dt; me.wait -= dt; me.popped = Math.max(0, me.popped - dt);
      if (me.on) roll(input, dt); else fly(input, dt);
      touch(dt);
    };
    return run;
  }

  if (typeof window === "undefined") { globalThis.KernelRunner = { sim: createRun, count: COURSES.length, groundY: groundY }; return; }
  /* ---------- the picture, the controls and the panel ---------- */

  var HTML =
    '<div class="kr-stage" tabindex="0" role="application" aria-label="Let it roll, a downhill game. Hold the right arrow to roll, and press space to jump. Escape pauses.">' +
      '<canvas></canvas>' +
      '<div class="kr-hud"><span class="kr-seeds"><i aria-hidden="true"></i><b data-kr="seeds">0</b><span class="kr-sr"> seeds</span></span><span data-kr="time">0:00</span>' +
        '<span class="kr-hud-r"><button type="button" data-kr="sound" aria-pressed="false">Sound off</button><button type="button" data-kr="pause">Pause</button></span></div>' +
      '<div class="kr-over"><p class="kr-t"></p><p class="kr-p"></p><button type="button" class="btn btn-brass" data-kr="go"></button><div class="kr-pick" role="group" aria-label="Choose a course"></div></div>' +
    '</div>' +
    '<div class="kr-pad"><div class="kr-way" aria-label="Slide left or right to roll"><span>&larr;</span><span>&rarr;</span></div><div class="kr-jump">Jump</div></div>' +
    '<p class="kr-how kr-keys">Hold the right arrow, or D, to roll. Space jumps. A glowing kernel can jump again in the air, and pops.</p>' +
    '<p class="kr-how kr-touch">Hold the arrow to roll. A glowing kernel can jump again in the air, and pops.</p>' +
    '<p class="kr-sr" data-kr="say" aria-live="polite"></p>';

  function clock(t) { var s = Math.floor(t); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + s % 60; }

  function mount(host) {
    var root = document.createElement("div");
    root.className = "kr"; root.innerHTML = HTML; host.appendChild(root);
    function el(n) { return root.querySelector("[data-kr=" + n + "]"); }
    var stage = root.querySelector(".kr-stage"), canvas = root.querySelector("canvas"), g = canvas.getContext("2d");
    var over = root.querySelector(".kr-over"), title = root.querySelector(".kr-t"), text = root.querySelector(".kr-p"), pick = root.querySelector(".kr-pick");
    var go = el("go"), pauseBtn = el("pause"), soundBtn = el("sound"), way = root.querySelector(".kr-way"), jumpPad = root.querySelector(".kr-jump");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");
    var mark = readMark(), level = 0, state = "idle", run, input = {}, bits = [], trail = [], cam, last = 0, raf = 0, debt = 0, clockT = 0;
    var W = 0, H = 0, scale = 1, seen = { seeds: -1, time: "" }, off = [], best = {};
    try { best = JSON.parse(localStorage.getItem("kernel-runner-best")) || {}; } catch (e) { /* private mode: no best times */ }

    function on(target, name, fn, opt) { target.addEventListener(name, fn, opt); off.push(function () { target.removeEventListener(name, fn, opt); }); }

    // the pomegranate from the logo at the top of the page waits at the end of each course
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
    var scaleStep = 0, SCALE = [392, 440, 523, 587, 659, 784];
    var SOUNDS = {
      seed: function () { var f = SCALE[scaleStep++ % SCALE.length]; note(f, f, 0.22, 0.05, "triangle"); },
      jump: function () { note(180, 300, 0.16, 0.06); },
      pop: function () { note(120, 640, 0.09, 0.14, "triangle"); note(900, 500, 0.12, 0.03); },
      spring: function () { note(220, 560, 0.3, 0.06); },
      burst: function () { note(160, 70, 0.22, 0.1, "triangle"); },
      hit: function () { note(140, 60, 0.35, 0.12, "triangle"); },
      check: function () { note(523, 523, 0.3, 0.04); note(784, 784, 0.5, 0.03); },
      home: function () { note(392, 392, 0.9, 0.05); note(494, 494, 1.1, 0.05); note(587, 587, 1.4, 0.05); }
    };

    /* ---------- starting, pausing, finishing ---------- */
    function load(i) {
      level = i; run = createRun(i); bits = []; trail = []; debt = 0; scaleStep = 0;
      cam = { x: run.me.x + W * 0.16, y: run.me.y, z: 1 };
      hud(); draw(0);
    }
    function show(t, p, label) {
      title.textContent = t; text.textContent = p; go.textContent = label; over.hidden = false; pauseBtn.hidden = true;
      Array.prototype.forEach.call(pick.children, function (b, i) { b.setAttribute("aria-pressed", String(i === level)); });
    }
    function idle() {
      state = "idle";
      show("Let it roll", run.course.line + (best[level] ? " Your best is " + best[level].toFixed(1) + " seconds." : " Pick up speed, gather seeds, and get the kernel home."), "Start rolling");
    }
    function play() {
      if (state === "home") load(level < COURSES.length - 1 ? level + 1 : 0);
      state = "play"; input = {}; over.hidden = true; pauseBtn.hidden = false;
      stage.focus({ preventScroll: true }); stage.scrollIntoView({ block: "nearest" }); last = 0;
      if (!raf) raf = requestAnimationFrame(frame);
    }
    function pause() {
      if (state !== "play") return;
      state = "paused"; input = {};
      show("Paused", "The hill will wait.", "Keep rolling");
    }
    function finish() {
      var t = run.time, was = best[level], record = !was || t < was;
      if (record) { best[level] = t; try { localStorage.setItem("kernel-runner-best", JSON.stringify(best)); } catch (e) { /* not kept */ } }
      state = "ending";
      setTimeout(function () {
        if (state !== "ending") return;
        state = "home";
        var line = t.toFixed(1) + " seconds, with " + run.seeds + " of " + run.total + " seeds." + (was ? record ? " A new best." : " Your best is " + was.toFixed(1) + "." : "");
        show("The kernel is home", line, level < COURSES.length - 1 ? "Next: " + COURSES_NAMES[level + 1] : "Roll again");
        el("say").textContent = "The kernel is home. " + line;
        if (stage.contains(document.activeElement)) go.focus({ preventScroll: true });
      }, still.matches ? 200 : 1300);
    }
    function hud() {
      var t = clock(run.time);
      if (seen.seeds !== run.seeds) el("seeds").textContent = seen.seeds = run.seeds;
      if (seen.time !== t) el("time").textContent = seen.time = t;
    }

    /* ---------- controls ---------- */
    var KEYS = { ArrowRight: "right", KeyD: "right", ArrowLeft: "left", KeyA: "left", ArrowUp: "jump", KeyW: "jump", Space: "jump" };
    on(stage, "keydown", function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Escape" && state === "play") { e.preventDefault(); e.stopPropagation(); pause(); go.focus({ preventScroll: true }); return; }
      if (!KEYS[e.code] || e.target.tagName === "BUTTON" || state !== "play") return;
      e.preventDefault(); input[KEYS[e.code]] = true;
    });
    on(window, "keyup", function (e) { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
    on(stage, "focusout", function (e) { if (state === "play" && !root.contains(e.relatedTarget)) { input = {}; pause(); } });
    on(document, "visibilitychange", function () { if (document.hidden) pause(); });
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
    function jump() { input.jump = true; jumpPad.classList.add("is-on"); }
    function unjump() { input.jump = false; jumpPad.classList.remove("is-on"); }
    hold(jumpPad, jump, unjump); hold(canvas, jump, unjump);
    on(go, "click", play);
    on(pauseBtn, "click", pause);
    on(soundBtn, "click", function () {
      loud = !loud;
      if (loud && !audio) { var A = window.AudioContext || window.webkitAudioContext; if (A) audio = new A(); }
      if (loud && audio) audio.resume();
      soundBtn.textContent = loud ? "Sound on" : "Sound off"; soundBtn.setAttribute("aria-pressed", String(loud));
      if (state === "play") stage.focus({ preventScroll: true });
    });
    var COURSES_NAMES = COURSES.map(function (make, i) {
      var name = make().name, b = document.createElement("button");
      b.type = "button"; b.textContent = name;
      on(b, "click", function () { load(i); idle(); });
      pick.appendChild(b);
      return name;
    });

    /* ---------- the clock ---------- */
    function frame(now) {
      raf = 0;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (state !== "play" && state !== "ending") return;
      advance(dt);
      raf = requestAnimationFrame(frame);
    }
    function advance(dt) {
      clockT += dt;
      if (state === "play") {
        for (debt += dt; debt >= 1 / 120; debt -= 1 / 120) run.step(input, 1 / 120);
        run.events.forEach(react); run.events.length = 0;
        if (run.state === "home") finish();
      } else {
        // the last few feet: the kernel settles into the pomegranate
        var h = seat(), k = 1 - Math.pow(0.002, dt), me = run.me;
        me.x += (h.x - me.x) * k; me.y += (h.y - me.y) * k; me.spin += (Math.round(me.spin / TAU) * TAU - me.spin) * k; me.heat = 1; me.popped = 0;
      }
      hud(); draw(dt);
    }
    function react(e) {
      if (SOUNDS[e.name]) SOUNDS[e.name]();
      if (still.matches) return;
      var n = { seed: 4, pop: 14, burst: 12, hit: 10, gust: 6, check: 6, spring: 5 }[e.name] || 0;
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, v = (e.name === "seed" ? 60 : 170) * (0.4 + Math.random());
        bits.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, t: 0, life: 0.35 + Math.random() * 0.4, c: e.name === "burst" ? "#8E9C90" : e.name === "hit" ? "#C8695A" : e.name === "pop" ? "#FBF3DC" : "#E2BD72", r: e.name === "pop" ? 4 : 2.4 });
      }
    }

    /* ---------- drawing ---------- */
    function fit() {
      var r = canvas.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      if (!r.width) return;
      canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d);
      W = r.width > 620 ? 1080 : 720; scale = canvas.width / W; H = canvas.height / scale;
      if (run) draw(0);
    }
    function seat() { return { x: run.course.goal.x + 30, y: run.course.goal.y - 116 }; }

    function draw(dt) {
      if (!W) return;
      var me = run.me, c = run.course, speed = me.on ? me.v : me.vx, calm = still.matches;
      var wantX = me.x + W * 0.14 + (calm ? 0 : Math.max(-120, Math.min(170, speed * 0.17))), wantY = me.y - H * 0.04 + (me.on ? 0 : me.vy * 0.08);
      if (dt) {
        cam.x += (wantX - cam.x) * (1 - Math.exp(-dt * 5)); cam.y += (wantY - cam.y) * (1 - Math.exp(-dt * 7));
        cam.z += ((calm ? 1 : 1 - Math.max(0, Math.min(1, (Math.abs(speed) - 500) / 650)) * 0.16) - cam.z) * (1 - Math.exp(-dt * 2));
        // however fast it goes, the kernel stays in the picture
        cam.x = Math.max(me.x - W * 0.3, Math.min(me.x + W * 0.36, cam.x)); cam.y = Math.max(me.y - H * 0.3, Math.min(me.y + H * 0.3, cam.y));
      } else if (!run.moving) { cam.x = wantX; cam.y = wantY; }
      cam.x = Math.max(cam.x, W * 0.5 / cam.z + 4);
      var z = cam.z, w = W / z, h = H / z, left = cam.x - w / 2, top = cam.y - h / 2;
      g.setTransform(scale, 0, 0, scale, 0, 0);
      sky(left, top);
      g.setTransform(scale * z, 0, 0, scale * z, -left * scale * z, -top * scale * z);
      g.lineCap = g.lineJoin = "round";
      c.loops.forEach(function (o) { if (near(o.x, left, w, 300)) loop(o); });
      c.spans.forEach(function (s) { if (s.x1 > left - 20 && s.x0 < left + w + 20) s.thin ? ledge(s) : ground(s, left, w, top + h); });
      c.checks.forEach(function (o) { if (near(o.x, left, w, 60)) sprout(o); });
      c.gusts.forEach(function (o) { if (near(o.x, left, w, 90)) gust(o); });
      c.springs.forEach(function (o) { if (near(o.x, left, w, 60)) spring(o); });
      c.seeds.forEach(function (o, i) { if (!o.got && near(o.x, left, w, 20)) seed(o, i); });
      if (near(c.goal.x, left, w, 260)) home(c.goal);
      c.clouds.forEach(function (o, i) { if (near(o.x, left, w, 80) && (!o.gone || o.gone < 0.35)) cloud(o, i); });
      sparks(dt);
      kernel(me, dt);
    }
    function near(x, left, w, pad) { return x > left - pad && x < left + w + pad; }

    // the horizon: labyrinth rings for a sun, and two ranges of contour hills
    function sky(left, top) {
      var f = g.createLinearGradient(0, 0, 0, H);
      f.addColorStop(0, "#1F2C25"); f.addColorStop(1, "#3E5045");
      g.fillStyle = f; g.fillRect(0, 0, W, H);
      var sx = W * 0.7 - (left * 0.012) % 60, sy = H * 0.36;
      g.lineWidth = 1.2;
      for (var i = 1; i < 11; i++) {
        var gapAt = i * 2.4, gapW = 0.25 + 0.5 / i;
        g.strokeStyle = "rgba(210,170,90," + (0.3 - i * 0.022) + ")";
        g.beginPath(); g.arc(sx, sy, i * 17, gapAt + gapW, gapAt + TAU); g.stroke();
      }
      range(left * 0.08, H * 0.6, 60, 0.0052, "#33443A", 0.13);
      range(left * 0.2, H * 0.76, 74, 0.0038, "#2B3A32", 0.16);
    }
    function range(shift, base, tall, f, fill, line) {
      function y(x) { var u = (x + shift) * f; return base - tall * (0.55 * Math.sin(u) + 0.3 * Math.sin(u * 2.3 + 1.7) + 0.15 * Math.sin(u * 4.1 + 0.6)); }
      for (var k = 0; k < 4; k++) {
        g.beginPath();
        for (var x = -10; x <= W + 12; x += 12) g.lineTo(x, y(x + k * 9) + k * (15 + k * 3));
        if (k === 0) { g.save(); g.lineTo(W + 12, H); g.lineTo(-10, H); g.fillStyle = fill; g.fill(); g.restore(); }
        else { g.strokeStyle = "rgba(210,170,90," + (line - k * 0.025) + ")"; g.lineWidth = 1; g.stroke(); }
      }
    }

    function outline(s, left, w, drop) {
      var p = s.top, from = Math.max(0, find(p, "x", left - 30)), started = false, i;
      g.beginPath();
      for (i = from; i < p.length; i++) {
        if (started) g.lineTo(p[i].x, p[i].y + drop); else { g.moveTo(p[i].x, p[i].y + drop); started = true; }
        if (p[i].x > left + w + 30) break;
      }
      return { a: p[from], b: p[Math.min(i, p.length - 1)] };
    }
    function ground(s, left, w, floor) {
      var e = outline(s, left, w, 0), deep = Math.max(floor, e.a.y, e.b.y) + 60;
      g.lineTo(e.b.x, deep); g.lineTo(e.a.x, deep); g.closePath();
      g.fillStyle = "#1C2822"; g.fill();
      [12, 28, 48, 74, 106].forEach(function (d, k) {
        outline(s, left, w, d); g.strokeStyle = "rgba(210,170,90," + (0.3 - k * 0.055) + ")"; g.lineWidth = 1.1; g.stroke();
      });
      outline(s, left, w, 0); g.strokeStyle = "#D2AA5A"; g.lineWidth = 3; g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = "rgba(210,170,90,0.45)";
      [s.top[0], s.top[s.top.length - 1]].forEach(function (p) { if (p.x > 5 && p.x < run.course.end - 5) { g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x, deep); g.stroke(); } });
    }
    function ledge(s) {
      var a = s.pts[0], b = s.pts[1];
      for (var k = 0; k < 3; k++) {
        g.beginPath(); g.moveTo(a.x + k * 14, a.y + k * 9 + 1); g.lineTo(b.x - k * 14, b.y + k * 9 + 1);
        g.strokeStyle = k ? "rgba(210,170,90," + (0.5 - k * 0.15) + ")" : "#D2AA5A"; g.lineWidth = k ? 1.3 : 4; g.stroke();
      }
    }
    // a loop is a small labyrinth: rings around the one you ride
    function loop(o) {
      g.beginPath(); g.arc(o.x, o.y, o.r + 1, 0, TAU); g.fillStyle = "rgba(20,29,24,0.34)"; g.fill();
      g.strokeStyle = "#D2AA5A"; g.lineWidth = 3; g.stroke();
      [10, 21].forEach(function (d, k) {
        g.beginPath(); g.arc(o.x, o.y, o.r + d, Math.PI / 2 + 0.5 + k * 0.3, Math.PI / 2 - 0.5 - k * 0.3); g.strokeStyle = "rgba(210,170,90," + (0.45 - k * 0.2) + ")"; g.lineWidth = 1.3; g.stroke();
      });
      for (var k = 1; k < 4; k++) {
        g.beginPath(); g.arc(o.x, o.y, o.r * (0.52 - k * 0.12), k * 1.9 + 0.6, k * 1.9 + TAU - 0.2); g.strokeStyle = "rgba(210,170,90,0.2)"; g.lineWidth = 1.1; g.stroke();
      }
    }
    function seed(o, i) {
      var bob = still.matches ? 0 : Math.sin(clockT * 2.6 + i * 0.7) * 2.5;
      g.save(); g.translate(o.x, o.y + bob); g.rotate(0.45);
      g.beginPath(); g.ellipse(0, 0, 6.6, 9.8, 0, 0, TAU); g.fillStyle = "#C8695A"; g.fill();
      g.beginPath(); g.ellipse(-2, -3, 1.6, 3.2, 0.2, 0, TAU); g.fillStyle = "rgba(255,240,225,0.65)"; g.fill();
      g.restore();
    }
    function leaf(x, y, a, size) {
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(size * 0.5, -size * 0.45, size, 0); g.quadraticCurveTo(size * 0.5, size * 0.35, 0, 0); g.fill();
      g.restore();
    }
    // checkpoints: a sprout that opens as you pass
    function sprout(o) {
      g.strokeStyle = g.fillStyle = o.on ? "#A9BF8C" : "#6F8272"; g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(o.x, o.y); g.quadraticCurveTo(o.x + 5, o.y - 26, o.x, o.y - 50); g.stroke();
      if (o.on) { leaf(o.x, o.y - 48, -0.45, 27); leaf(o.x, o.y - 48, Math.PI + 0.45, 27); leaf(o.x + 2, o.y - 26, -0.6, 16); }
      else { leaf(o.x, o.y - 48, -1.35, 17); leaf(o.x, o.y - 48, -1.8, 17); }
    }
    function gust(o) {
      var y = o.y - 7, t = still.matches ? 0 : clockT * 3;
      g.lineWidth = 2.4;
      for (var k = 0; k < 4; k++) {
        g.strokeStyle = "rgba(240,199,110," + (0.35 + 0.55 * Math.max(0, Math.sin(t - k * 0.8))) + ")";
        g.beginPath(); g.moveTo(o.x - 40 + k * 20, y - 11); g.lineTo(o.x - 30 + k * 20, y - 3); g.lineTo(o.x - 40 + k * 20, y + 5); g.stroke();
      }
    }
    function spring(o) {
      var squash = o.t < 0.35 ? 1 + Math.sin(o.t / 0.35 * Math.PI) * 0.8 : 1, tall = 18 * squash;
      g.strokeStyle = "#A9BF8C"; g.lineWidth = 2.4; g.beginPath();
      for (var i = 0; i <= 24; i++) g.lineTo(o.x + Math.sin(i / 24 * TAU * 2.5) * 11, o.y - tall * i / 24);
      g.stroke(); g.fillStyle = "#A9BF8C"; leaf(o.x, o.y - tall, -0.12, 30); leaf(o.x, o.y - tall, Math.PI + 0.12, 30);
    }
    function cloud(o, i) {
      var fade = o.gone ? 1 - o.gone / 0.35 : 1, puff = o.gone ? 1 + o.gone * 1.6 : 1, bob = still.matches ? 0 : Math.sin(clockT * 2 + i) * 3;
      g.save(); g.globalAlpha = fade; g.translate(o.x, o.y + bob); g.scale(puff, puff);
      g.beginPath(); g.moveTo(-34, 14); g.arc(-24, 2, 14, 2.2, 4.9); g.arc(-4, -9, 20, 3.6, 5.8); g.arc(22, 0, 16, 4.6, 1.3); g.closePath();
      g.fillStyle = "#0F1613"; g.fill(); g.strokeStyle = "#8E9C90"; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = "#E2BD72";
      [-10, 8].forEach(function (x) { g.beginPath(); g.ellipse(x, -2, 2.6, 3.6, 0, 0, TAU); g.fill(); });
      g.strokeStyle = "rgba(142,156,144,0.7)"; g.lineWidth = 1.4;
      for (var k = -1; k < 2; k++) { var d = still.matches ? 0 : (clockT * 22 + k * 5 + 20) % 9; g.beginPath(); g.moveTo(k * 15 + 1 - d * 0.3, 19 + d * 0.4); g.lineTo(k * 15 - 2 - d * 0.3, 26 + d * 0.4); g.stroke(); }
      g.restore();
    }
    function home(o) {
      var s = seat();
      g.strokeStyle = "#D2AA5A"; g.lineWidth = 4; g.beginPath(); g.moveTo(s.x, o.y); g.lineTo(s.x, s.y + 82); g.stroke();
      g.fillStyle = "#A9BF8C"; leaf(s.x, o.y - 12, -0.5, 26); leaf(s.x, o.y - 12, Math.PI + 0.5, 26);
      for (var k = 1; k < 5; k++) { g.beginPath(); g.arc(s.x, s.y, 92 + k * 17, k * 1.4, k * 1.4 + TAU - 0.5); g.strokeStyle = "rgba(210,170,90," + (0.34 - k * 0.06) + ")"; g.lineWidth = 1.3; g.stroke(); }
      if (!mark.shell || !mark.seeds.length) { g.beginPath(); g.arc(s.x, s.y, 74, 0, TAU); g.fillStyle = "#24322B"; g.fill(); g.strokeStyle = "#D2AA5A"; g.lineWidth = 5; g.stroke(); return; }
      g.beginPath(); g.arc(s.x, s.y + 2, 78, 0, TAU); g.fillStyle = "#24322B"; g.fill();
      g.save(); g.translate(s.x, s.y); g.scale(0.17, 0.17); g.translate(-mark.seeds[0].x, -mark.seeds[0].y); g.fillStyle = "#D2AA5A";
      g.save(); g.scale(0.5, 0.5); g.translate(0, 2508); g.scale(0.1, -0.1); g.fill(mark.shell, "evenodd"); g.restore();
      // the middle seed is missing: that is where the kernel goes
      mark.seeds.slice(1).forEach(function (e) { g.beginPath(); g.ellipse(e.x, e.y, e.rx, e.ry, e.a, 0, TAU); g.fill(); });
      g.restore();
    }
    function sparks(dt) {
      bits = bits.filter(function (b) { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 420 * dt; return b.t < b.life; });
      bits.forEach(function (b) { g.globalAlpha = 1 - b.t / b.life; g.fillStyle = b.c; g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fill(); });
      g.globalAlpha = 1;
    }
    function kernel(me, dt) {
      var hot = me.heat >= 1, i;
      if (dt) { trail.push({ x: me.x, y: me.y }); if (trail.length > 16) trail.shift(); }
      if (!still.matches && state === "play" && me.heat > 0.15) {
        g.lineWidth = 2;
        [-10, 0, 10].forEach(function (d, k) {
          for (i = 1; i < trail.length; i++) {
            if (Math.abs(trail[i].x - trail[i - 1].x) > 90) continue;
            g.strokeStyle = "rgba(240,199,110," + (i / trail.length * me.heat * (k === 1 ? 0.55 : 0.28)) + ")";
            g.beginPath(); g.moveTo(trail[i - 1].x, trail[i - 1].y + d); g.lineTo(trail[i].x, trail[i].y + d); g.stroke();
          }
        });
      }
      if (me.hurt > 0 && !still.matches && Math.floor(me.hurt * 12) % 2) g.globalAlpha = 0.35;
      if (hot) { var f = g.createRadialGradient(me.x, me.y, R * 0.6, me.x, me.y, R * 2.5); f.addColorStop(0, "rgba(240,199,110,0.55)"); f.addColorStop(1, "rgba(240,199,110,0)"); g.fillStyle = f; g.beginPath(); g.arc(me.x, me.y, R * 2.5, 0, TAU); g.fill(); }
      g.save(); g.translate(me.x, me.y); g.rotate(me.spin);
      if (me.popped > 0) {
        // popped: a puff of white petals round a warm middle
        g.fillStyle = "#FBF6E6"; g.strokeStyle = "#D8C49A"; g.lineWidth = 1.4;
        for (i = 0; i < 5; i++) { var a = i / 5 * TAU; g.beginPath(); g.arc(Math.cos(a) * 14, Math.sin(a) * 14, 12.5 + i % 2 * 2, 0, TAU); g.fill(); g.stroke(); }
        g.beginPath(); g.arc(0, 0, 14, 0, TAU); g.fill();
        g.beginPath(); g.arc(1, 2, 5.5, 0, TAU); g.fillStyle = "#E2A93F"; g.fill();
      } else {
        // a kernel of corn: broad crown, narrow pale tip
        g.beginPath(); g.moveTo(-6, 19); g.bezierCurveTo(-13, 15, -20, 0, -17, -9); g.bezierCurveTo(-14, -18, -7, -19, 0, -19); g.bezierCurveTo(7, -19, 14, -18, 17, -9); g.bezierCurveTo(20, 0, 13, 15, 6, 19); g.quadraticCurveTo(0, 21, -6, 19); g.closePath();
        g.fillStyle = hot ? "#FFD873" : "#EDB94C"; g.fill(); g.strokeStyle = "#1C2822"; g.lineWidth = 2; g.stroke();
        g.beginPath(); g.moveTo(-5, 17.6); g.bezierCurveTo(-9, 14, -11, 9, -8, 5); g.quadraticCurveTo(0, -1, 8, 5); g.bezierCurveTo(11, 9, 9, 14, 5, 17.6); g.quadraticCurveTo(0, 19.4, -5, 17.6); g.fillStyle = "#FBF0D2"; g.fill();
        g.beginPath(); g.ellipse(-8, -8, 3, 5.5, 0.6, 0, TAU); g.fillStyle = "rgba(255,255,255,0.6)"; g.fill();
      }
      g.restore(); g.globalAlpha = 1;
    }

    /* ---------- go ---------- */
    var watch = window.ResizeObserver ? new ResizeObserver(fit) : null;
    if (watch) watch.observe(canvas); else on(window, "resize", fit);
    load(0); fit(); load(0); idle();

    return {
      pause: pause,
      destroy: function () {
        state = "gone"; if (raf) cancelAnimationFrame(raf); raf = 0;
        off.forEach(function (f) { f(); }); if (watch) watch.disconnect(); if (audio) audio.close();
        root.remove();
      },
      // for checking pictures by script: step the game without the screen's clock
      _step: function (keys, dt) { input = keys; advance(dt); return run; },
      _hold: function () { if (raf) cancelAnimationFrame(raf); raf = 0; }
    };
  }

  window.KernelRunner = { mount: mount, sim: createRun, count: COURSES.length };
})();
