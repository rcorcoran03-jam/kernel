/* Kernel Lab: the 3D forest that "Let it roll" is played in
   ------------------------------------------------------------------
   runner.js owns the rules, which are flat: how far along the trail, how
   high, how fast. This file bends that flat trail through a forest and
   draws it with three.js. Nothing here changes how the game plays.

   Places are given as (u, h, lat): metres along the trail, metres up, and
   metres to the side. lat is positive uphill, away from the camera. */
(function () {
  "use strict";
  var T = window.THREE, TAU = Math.PI * 2, PX = 36;   // PX: course pixels in a metre
  var BRASS = 0xE0B45C, ROSE = 0xD9705F, MIST = 0x3B5A49;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function rng(s) { return function () { s = s + 0x6D2B79F5 | 0; var t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function ease(rate, dt) { return 1 - Math.exp(-rate * dt); }

  /* ---------- painted textures ---------- */
  function paint(w, h, draw, tile) {
    var c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
    if (tile) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function soft(stops) { return paint(128, 128, function (g) { var f = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(function (s) { f.addColorStop(s[0], s[1]); }); g.fillStyle = f; g.fillRect(0, 0, 128, 128); }); }
  function firTex(seed, dark, light) {
    return paint(320, 640, function (g, w, h) {
      var R = rng(seed), y, i, k; g.lineCap = "round";
      g.strokeStyle = "#1b1a14"; g.lineWidth = 11; g.beginPath(); g.moveTo(w / 2, 40); g.lineTo(w / 2, h); g.stroke();
      for (y = 14; y < h - 60; y += 9) {
        var t = y / h, reach = (18 + t * 136) * (0.72 + R() * 0.38);
        for (k = -1; k < 2; k += 2) {
          var droop = 18 + t * 44, tip = w / 2 + k * reach;
          for (i = 0; i < 16; i++) {
            var q = (i + R()) / 16, x = lerp(w / 2, tip, q), yy = y + droop * q * q + R() * 6, len = (24 - q * 12) * (0.6 + t * 0.6);
            g.strokeStyle = R() < 0.24 + q * 0.3 ? light : dark; g.globalAlpha = 0.9; g.lineWidth = 2.4 + R() * 2.2;
            g.beginPath(); g.moveTo(x, yy); g.quadraticCurveTo(x + k * len * 0.6, yy + 3, x + k * len * 0.8, yy + len * 0.75); g.stroke();
          }
        }
      }
    });
  }
  function fernTex() {
    return paint(384, 256, function (g, w, h) {
      g.lineCap = "round";
      [-0.15, 0.2, -0.45, 0.5, -0.75, 0.8, -1.02, 1.05, 0.02].forEach(function (lean, f) {
        // each frond arches out from the root, leaflets either side growing small toward the tip
        var len = 235 - Math.abs(lean) * 45, x = w / 2, y = h - 4, dir = -Math.PI / 2 + lean * 0.75, green = [["#2b4f30", "#3c6a3a"], ["#355f36", "#4f8242"], ["#40703b", "#6a9a4c"]][Math.floor(f / 3)];
        for (var i = 0; i < 34; i++) {
          var t = i / 34, nx = x + Math.cos(dir) * len / 34, ny = y + Math.sin(dir) * len / 34; g.strokeStyle = green[0]; g.lineWidth = 3.5 - t * 2; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
          var s = 27 * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.92)) + 2;
          if (i > 3) [-1, 1].forEach(function (k) { var a = dir + k * 1.12; g.strokeStyle = green[i % 2]; g.lineWidth = 4.6 - t * 2.4; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * s * 0.6, y + Math.sin(a) * s * 0.6, x + Math.cos(a - k * 0.25) * s, y + Math.sin(a - k * 0.25) * s + 2); g.stroke(); });
          x = nx; y = ny; dir += lean * 0.052;
        }
      });
    });
  }
  function groundTex() {
    return paint(256, 256, function (g, w, h) {
      var R = rng(9); g.fillStyle = "#c9c9c9"; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 5200; i++) {
        var v = 120 + R() * 135 | 0, x = R() * w, y = R() * h, s = 1 + R() * 4.5; g.fillStyle = "rgba(" + v + "," + v + "," + v + ",0.5)";
        for (var ox = -w; ox <= w; ox += w) { g.beginPath(); g.ellipse(x + ox, y, s, s * 0.6, R() * 3, 0, TAU); g.fill(); }
      }
    }, true);
  }
  function barkTex() {
    return paint(128, 256, function (g, w, h) {
      var R = rng(12); g.fillStyle = "#4a3b2c"; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 420; i++) { var x = R() * w, y = R() * h; g.strokeStyle = R() < 0.5 ? "rgba(20,16,12,0.5)" : "rgba(140,112,80,0.35)"; g.lineWidth = 1 + R() * 3; var dx = R() * 6 - 3, dy = 14 + R() * 46; [0, -h].forEach(function (o) { g.beginPath(); g.moveTo(x, y + o); g.lineTo(x + dx, y + dy + o); g.stroke(); }); }
    }, true);
  }
  // running water: pale streaks, level for a creek and upright for its falls
  function ripple(upright) {
    return paint(128, 128, function (g, w, h) {
      var R = rng(5); if (!upright) { g.fillStyle = "#b9c9c2"; g.fillRect(0, 0, w, h); } g.lineCap = "round";
      for (var i = 0; i < 70; i++) { var x = R() * w, y = R() * h, l = 14 + R() * 40; g.strokeStyle = "rgba(255,255,255," + (0.15 + R() * 0.55) + ")"; g.lineWidth = 1 + R() * 2.5; [0, -h].forEach(function (o) { g.beginPath(); g.moveTo(x, y + o); g.lineTo(x + (upright ? 0 : 3), y + o + l); g.stroke(); }); }
    }, true);
  }
  // cut timber: the growth rings are a labyrinth, broken where you would walk through
  function logTex() {
    return paint(256, 256, function (g) {
      g.fillStyle = "#8a6a42"; g.fillRect(0, 0, 256, 256); g.strokeStyle = "#E6BE6C"; g.lineWidth = 6; g.lineCap = "round";
      for (var i = 1; i < 6; i++) { var a = i * 2.3; g.beginPath(); g.arc(128, 128, i * 21, a, a + TAU - 0.9 / i - 0.1); g.stroke(); }
    });
  }

  /* ---------- geometry helpers ---------- */
  // join small geometries into one, each with its own colour, so the model is a handful of draws
  function join(parts) {
    var pos = [], nor = [], col = [], c = new T.Color();
    parts.forEach(function (p) {
      var g = p[0].index ? p[0].toNonIndexed() : p[0], P = g.attributes.position, N = g.attributes.normal; c.set(p[1]);
      for (var i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); col.push(c.r, c.g, c.b); }
    });
    var out = new T.BufferGeometry();
    out.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); out.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); out.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    return out;
  }
  function tube(points, r0, r1, seg) {   // a tapering limb
    var curve = new T.CatmullRomCurve3(points.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); })), g = new T.TubeGeometry(curve, seg || 10, 1, 8), P = g.attributes.position, n = (seg || 10) + 1;
    for (var i = 0; i < n; i++) { var c = curve.getPointAt(i / (n - 1)), r = lerp(r0, r1, i / (n - 1)); for (var j = 0; j < 9; j++) { var k = i * 9 + j; P.setXYZ(k, c.x + (P.getX(k) - c.x) * r, c.y + (P.getY(k) - c.y) * r, c.z + (P.getZ(k) - c.z) * r); } }
    g.computeVertexNormals(); return g;
  }
  function ball(r, x, y, z, sx, sy, sz) { return new T.SphereGeometry(r, 22, 16).scale(sx || 1, sy || 1, sz || 1).translate(x, y, z); }

  function rockGeo() {
    var g = new T.IcosahedronGeometry(1, 2), P = g.attributes.position; for (var i = 0; i < P.count; i++) { var x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 0.86 + 0.13 * Math.sin(x * 3.1 + y * 2.3) + 0.1 * Math.sin(z * 4.3 - x * 2.1); P.setXYZ(i, x * k, y * k, z * k); }
    g.computeVertexNormals(); return g;
  }

  /* ---------- the gold axolotl ---------- */
  // built facing +x, feet at y 0
  function axolotl(glow) {
    var GOLD = "#F6B82E", PALE = "#FFE3A0", GILL = "#E8705E", root = new T.Group(), body = new T.Group(), head = new T.Group(), curled = new T.Group(), legs = [], gills = [];
    var skin = new T.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 1.15, emissive: 0x6b3d00, emissiveIntensity: 0.28 });
    var plain = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, side: T.DoubleSide });
    function mesh(parts, mat, to) { var m = new T.Mesh(join(parts), mat); m.castShadow = true; to.add(m); return m; }
    mesh([
      [ball(0.4, 0, 0, 0, 1.45, 0.92, 0.95), GOLD], [ball(0.33, 0.12, -0.1, 0, 1.45, 0.9, 0.92), PALE],
      [ball(0.05, -0.2, 0.31, 0.12), "#FFD877"], [ball(0.04, 0.02, 0.34, 0.14), "#FFD877"], [ball(0.045, -0.34, 0.2, 0.24), "#FFD877"]
    ], skin, body);
    // tail: a finned paddle
    var tail = new T.Group(), fin = new T.Shape();
    fin.moveTo(0.1, 0.16); fin.bezierCurveTo(-0.3, 0.5, -0.9, 0.62, -1.35, 0.28); fin.bezierCurveTo(-1.45, 0.1, -1.2, -0.2, -0.75, -0.2); fin.bezierCurveTo(-0.4, -0.2, -0.1, -0.16, 0.1, -0.16);
    mesh([[tube([[0.1, 0, 0], [-0.4, 0.05, 0], [-0.85, 0.12, 0], [-1.2, 0.2, 0]], 0.25, 0.04, 14), GOLD], [new T.ExtrudeGeometry(fin, { depth: 0.035, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 16 }).translate(0, 0, -0.018), "#FFCF62"]], skin, tail);
    tail.position.set(-0.45, 0.02, 0); body.add(tail);
    // head: broad and flat, wide-set eyes, a long smile
    mesh([[ball(0.44, 0, 0, 0, 1.02, 0.8, 1.12), GOLD], [ball(0.35, 0.16, -0.09, 0, 1, 0.66, 1.1), PALE], [ball(0.07, 0.24, -0.02, 0.4), "#F59A6B"], [ball(0.07, 0.24, -0.02, -0.4), "#F59A6B"]], skin, head);
    var face = [];
    [-1, 1].forEach(function (k) {
      face.push([ball(0.105, 0.25, 0.13, 0.32 * k), "#14110d"], [ball(0.036, 0.325, 0.185, 0.35 * k), "#ffffff"], [ball(0.018, 0.345, 0.11, 0.33 * k), "#ffffff"]);
      face.push([tube([[0.505, -0.075, 0.02 * k], [0.485, -0.1, 0.14 * k], [0.41, -0.07, 0.28 * k], [0.33, -0.005, 0.38 * k]], 0.014, 0.012, 10), "#5a2a12"]);
    });
    mesh(face, plain, head); head.position.set(0.66, 0.2, 0); body.add(head);
    // gills: three feathered stalks a side
    [-1, 1].forEach(function (k) {
      for (var i = 0; i < 3; i++) {
        var up = [0.62, 0.3, -0.04][i], len = [0.74, 0.78, 0.6][i], pts = [[0, 0, 0], [-len * 0.42, up * 0.5, 0.17 * k], [-len, up * 1.05, 0.2 * k]], parts = [[tube(pts, 0.058, 0.02, 10), GILL]], cv = new T.CatmullRomCurve3(pts.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); }));
        for (var j = 1; j < 9; j++) { var c = cv.getPointAt(0.12 + j * 0.105); [-1, 1].forEach(function (d) { parts.push([new T.ConeGeometry(0.034, 0.24 - j * 0.011, 5).translate(0, 0.11, 0).rotateZ(d * 1.15 + 0.6).translate(c.x, c.y, c.z), j % 2 ? "#FF9A84" : GILL]); }); }
        var stalk = new T.Group(); mesh(parts, plain, stalk); stalk.position.set(-0.17, 0.12 + i * -0.04, 0.32 * k); stalk.userData = { k: k, i: i }; head.add(stalk); gills.push(stalk);
      }
    });
    // legs
    [[0.36, 1], [0.36, -1], [-0.36, -1], [-0.36, 1]].forEach(function (l, n) {
      var leg = new T.Group(), parts = [[tube([[0, 0, 0], [0.05, -0.17, 0.05 * l[1]], [-0.02, -0.34, 0.07 * l[1]]], 0.115, 0.085, 8), GOLD], [ball(0.12, 0.05, -0.37, 0.08 * l[1], 1.4, 0.55, 1.05), "#FFC94A"]];
      for (var t = -1; t < 2; t++) parts.push([ball(0.042, 0.2, -0.385, 0.08 * l[1] + t * 0.075, 1.5, 0.8, 1), PALE]);
      mesh(parts, skin, leg); leg.position.set(l[0], -0.12, 0.26 * l[1]); leg.userData.phase = n * Math.PI / 2 + (n > 1 ? 0.5 : 0); body.add(leg); legs.push(leg);
    });
    // curled up: a gold ball with a labyrinth on each side, gills swept back like a crest
    var parts = [[ball(0.6, 0, 0, 0, 1, 1, 0.9), GOLD]], i, k;
    for (k = -1; k < 2; k += 2) for (i = 1; i < 4; i++) parts.push([new T.TorusGeometry(i * 0.145, 0.022, 6, 36, TAU - 0.7).rotateZ(i * 2.1).translate(0, 0, k * (0.54 * Math.sqrt(1 - Math.pow(i * 0.145 / 0.6, 2)) + 0.004)), "#8A5310"]);
    mesh(parts, skin, curled); parts = [];
    for (i = 0; i < 7; i++) for (k = -1; k < 2; k++) parts.push([new T.ConeGeometry(0.1, 0.42, 6).scale(1, 1, 0.6).translate(0, 0.16, 0).rotateZ(1.0).translate(0, 0.55, k * 0.2).rotateZ(i / 7 * TAU + Math.abs(k) * 0.3), i % 2 ? "#FF9A84" : GILL]);
    mesh(parts, plain, curled);
    // at speed the crest smears into a disc
    var smear = new T.Mesh(new T.PlaneGeometry(2.5, 2.5), new T.MeshBasicMaterial({ map: glow, color: 0xFFC65A, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); curled.add(smear);
    body.position.y = 0.52; root.add(body, curled); root.scale.setScalar(1.12);
    var cycle = 0;
    return {
      root: root,
      pose: function (me, t, dt, calm) {
        var v = Math.abs(me.v) / PX, k = ease(12, dt || 1), run = me.on ? clamp(v / 16, 0, 1) : 0.75;
        body.visible = !me.ball; curled.visible = me.ball; curled.position.y = 0.5; curled.rotation.z = -me.spin;
        smear.material.opacity = calm ? 0 : clamp((me.on ? v + me.rev * 40 : 12) / 50, 0, 0.6);
        cycle += dt * (me.on ? 5 + v * 1.15 : 5);
        var lope = me.on && v > 0.6 ? 1 : 0;
        legs.forEach(function (l) { l.rotation.z = lerp(l.rotation.z, me.on ? lope * Math.sin(cycle + l.userData.phase) * (0.45 + run * 0.65) : (me.zip ? (l.position.x > 0 ? 2.5 : -0.5 + Math.sin(t * 7) * 0.2) : l.position.x > 0 ? 1.1 : -0.9), k); });
        body.position.y = 0.52 + (lope ? Math.abs(Math.sin(cycle)) * 0.09 * run : Math.sin(t * 2.2) * 0.015);
        body.rotation.z = lerp(body.rotation.z, me.zip ? 0.6 : me.on ? 0.1 + lope * (Math.sin(cycle) * 0.05 - run * 0.02) : clamp(-me.vy / 1500, -0.5, 0.5), k);
        head.rotation.z = lerp(head.rotation.z, me.on ? -0.02 - lope * Math.sin(cycle + 0.6) * 0.05 : 0.1, k); head.rotation.y = lope ? -0.16 : -0.5 + Math.sin(t * 0.7) * 0.12;
        tail.rotation.y = Math.sin(lope ? cycle : t * 2) * (0.16 + run * 0.3); tail.rotation.z = me.on ? 0.1 * run : 0.25;
        gills.forEach(function (s) { var u = s.userData; s.rotation.z = lerp(s.rotation.z, run * [0.42, 0.2, -0.08][u.i] + Math.sin(t * 3 + u.i * 1.1 + cycle * lope) * (0.05 + run * 0.05), k); s.rotation.y = u.k * (0.6 - run * 0.42); });
      }
    };
  }

  /* ---------- the forest ---------- */
  function create(canvas, mark) {
    var gl, phone = window.matchMedia("(hover:none) and (pointer:coarse)").matches;
    try { gl = new T.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" }); } catch (e) { return null; }
    gl.outputColorSpace = T.SRGBColorSpace; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.18;
    gl.shadowMap.enabled = true; gl.shadowMap.type = phone ? T.PCFShadowMap : T.PCFSoftShadowMap;
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");
    var cam = new T.PerspectiveCamera(40, 1, 0.3, 190), scene, act = null, view = null, clock = 0, slow = 0, dpr = Math.min(phone ? 1.6 : 2, window.devicePixelRatio || 1), half = false, odd = false, W = 1, H = 1;
    var tex = {
      firs: [firTex(1, "#1c382b", "#3a5f45"), firTex(2, "#19322a", "#325743"), firTex(3, "#213f31", "#466b4a")], fern: fernTex(), ripple: ripple(), falls: ripple(true), ground: groundTex(), bark: barkTex(), log: logTex(),
      glow: soft([[0, "rgba(255,240,200,1)"], [0.25, "rgba(255,214,130,0.55)"], [1, "rgba(255,200,100,0)"]]), mist: soft([[0, "rgba(150,185,150,0.5)"], [0.5, "rgba(130,165,135,0.22)"], [1, "rgba(120,150,125,0)"]]),
      shaft: paint(64, 256, function (g, w, h) { var a = g.createLinearGradient(0, 0, w, 0); a.addColorStop(0, "rgba(255,232,170,0)"); a.addColorStop(0.5, "rgba(255,232,170,0.75)"); a.addColorStop(1, "rgba(255,232,170,0)"); g.fillStyle = a; g.fillRect(0, 0, w, h); var b = g.createLinearGradient(0, 0, 0, h); b.addColorStop(0, "rgba(0,0,0,0)"); b.addColorStop(0.15, "rgba(0,0,0,1)"); b.addColorStop(1, "rgba(0,0,0,0)"); g.globalCompositeOperation = "destination-in"; g.fillStyle = b; g.fillRect(0, 0, w, h); })
    };
    tex.bark.repeat.set(2, 6);
    var badge = paint(256, 256, function (g) {   // the Kernel mark, for signs and gates
      g.translate(128, 132); g.scale(0.36, 0.36);
      if (!mark.shell || !mark.seeds.length) { g.strokeStyle = "#E0B45C"; g.lineWidth = 30; g.beginPath(); g.arc(0, 0, 220, 0, TAU); g.stroke(); return; }
      g.scale(0.62, 0.62); g.translate(-mark.seeds[0].x, -mark.seeds[0].y); g.fillStyle = "#F2C873";
      g.save(); g.scale(0.5, 0.5); g.translate(0, 2508); g.scale(0.1, -0.1); g.fill(mark.shell, "evenodd"); g.restore();
      mark.seeds.forEach(function (e) { g.beginPath(); g.ellipse(e.x, e.y, e.rx, e.ry, e.a, 0, TAU); g.fill(); });
    });
    var word = new T.TextureLoader().load("assets/kernel-lab-wordmark-brass.svg", function (t) { t.colorSpace = T.SRGBColorSpace; });
    // something for the brass to reflect: dark trees with bright gaps
    var env = (function () {
      var s = new T.Scene(), p = new T.PMREMGenerator(gl), box = new T.Mesh(new T.SphereGeometry(20, 16, 12), new T.MeshBasicMaterial({ color: 0x24392c, side: T.BackSide })); s.add(box);
      [[0, 14, 4, 12, 0xfff0c8, 5], [-12, 5, 9, 5, 0xffd890, 4], [13, 3, 6, 4, 0xbfe0b0, 2.4], [0, -9, 0, 14, 0x3a2a14, 1]].forEach(function (l) { var m = new T.Mesh(new T.PlaneGeometry(l[3], l[3] * 0.6), new T.MeshBasicMaterial({ color: new T.Color(l[4]).multiplyScalar(l[5]), side: T.DoubleSide })); m.position.set(l[0], l[1], l[2]); m.lookAt(0, 0, 0); s.add(m); });
      var t = p.fromScene(s, 0.03).texture; p.dispose(); return t;
    })();
    var mats = {
      ground: new T.MeshStandardMaterial({ vertexColors: true, map: tex.ground, bumpMap: tex.ground, bumpScale: 1.6, roughness: 0.96, envMapIntensity: 0.35 }),
      brass: new T.MeshStandardMaterial({ color: BRASS, metalness: 0.95, roughness: 0.24, emissive: 0x5a3a08, emissiveIntensity: 0.5 }),
      line: new T.MeshBasicMaterial({ color: 0xF3C466, side: T.DoubleSide }),
      bark: new T.MeshStandardMaterial({ map: tex.bark, bumpMap: tex.bark, bumpScale: 3, roughness: 0.95, envMapIntensity: 0.4 }),
      wood: new T.MeshStandardMaterial({ color: 0xe0b684, map: tex.bark, roughness: 0.8, envMapIntensity: 0.5 }),
      plank: new T.MeshStandardMaterial({ color: 0xb58a52, roughness: 0.72, envMapIntensity: 0.5 }),
      end: new T.MeshStandardMaterial({ map: tex.log, roughness: 0.6, emissive: 0x3a2608, emissiveIntensity: 0.5 }),
      rock: new T.MeshStandardMaterial({ color: 0x66735c, map: tex.ground, roughness: 0.95, envMapIntensity: 0.6 }),
      fern: new T.MeshLambertMaterial({ map: tex.fern, alphaTest: 0.45, side: T.DoubleSide, emissive: 0x1c3018, emissiveIntensity: 0.6 }),
      firs: tex.firs.map(function (t) { return new T.MeshLambertMaterial({ map: t, alphaTest: 0.42, side: T.DoubleSide, emissive: 0x16281c, emissiveIntensity: 0.7 }); }),
      shaft: new T.MeshBasicMaterial({ map: tex.shaft, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }),
      mist: new T.SpriteMaterial({ map: tex.mist, transparent: true, opacity: 0.55, depthWrite: false, fog: false }),
      glow: new T.SpriteMaterial({ map: tex.glow, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false }),
      badge: new T.MeshBasicMaterial({ map: badge, toneMapped: false, transparent: true, alphaTest: 0.2, side: T.DoubleSide }),
      word: new T.MeshBasicMaterial({ map: word, transparent: true, side: T.DoubleSide }),
      sign: new T.MeshStandardMaterial({ color: 0x24382d, roughness: 0.6 }),
      leaf: new T.MeshStandardMaterial({ color: 0x9DBB72, roughness: 0.5, side: T.DoubleSide }),
      water: new T.MeshStandardMaterial({ color: 0x2c4a44, map: tex.ripple, roughness: 0.2, metalness: 0.15, transparent: true, opacity: 0.9, envMapIntensity: 0.8, side: T.DoubleSide }),
      falls: new T.MeshBasicMaterial({ color: 0x9fd0bd, map: tex.falls, transparent: true, opacity: 0.6, depthWrite: false, side: T.DoubleSide }),
      hollow: new T.MeshStandardMaterial({ color: 0xc79a63, map: tex.bark, roughness: 0.85, envMapIntensity: 0.9, emissive: 0xb07a3c, emissiveMap: tex.bark, emissiveIntensity: 1.7, side: T.DoubleSide }),
      shell: new T.MeshPhysicalMaterial({ color: 0x2f6a5a, roughness: 0.3, clearcoat: 0.7 }), slug: new T.MeshStandardMaterial({ color: 0xE4D3A4, roughness: 0.55 }),
      thorn: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), old: new T.MeshStandardMaterial({ color: 0x8d7c66, map: tex.bark, roughness: 0.9, envMapIntensity: 0.4 }),
      cloud: new T.MeshStandardMaterial({ color: 0x46524f, roughness: 0.8, envMapIntensity: 0.9 }),
      eye: new T.MeshBasicMaterial({ color: 0xFFCB66 })
    };
    var ringGeo = new T.TorusGeometry(0.36, 0.085, 10, 30, TAU - 0.55).rotateZ(-Math.PI / 2 + 0.275);   // brass rings with the labyrinth's way in

    /* ---------- one course, bent through the trees ---------- */
    function load(run, index) {
      if (scene) scene.traverse(function (o) { if (o.geometry && o.geometry !== ringGeo) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
      scene = new T.Scene(); scene.environment = env;
      var c = run.course, R = rng(40 + index), end = c.end / PX, a = act = { run: run, index: index, rings: [], clouds: [], springs: [], checks: [], gusts: [], foes: [], loose: [], zips: [], bits: [], trail: [], cam: null };
      var deep = [0, 0.5, 1][index], fogC = new T.Color(MIST).lerp(new T.Color(0x1f382d), deep * 0.75);
      scene.fog = new T.Fog(fogC, 17, 66 - deep * 6); scene.background = fogC;
      scene.add(new T.HemisphereLight(0xcfe6c4, 0x2b2a1c, 1.25 - deep * 0.3));
      var sun = a.sun = new T.DirectionalLight(0xffdca0, 3.1 - deep * 0.7); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
      var sc = sun.shadow.camera; sc.left = -17; sc.right = 17; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 60; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04; scene.add(sun, sun.target);

      /* the bend: gentle in the open, tighter the nearer the center, changing sides where the labyrinth doubles back */
      var DU = 0.5, U0 = -46, N = Math.ceil((end + 60 - U0) / DU), cx = [0], cz = [0], th = [0], i, u;
      for (i = 1; i <= N; i++) { u = U0 + i * DU; var way = Math.sin(u / (60 - index * 9) + index * 2), k = clamp(way * 2.4, -1, 1) / (104 - index * 14); th[i] = th[i - 1] + k * DU; cx[i] = cx[i - 1] + Math.cos(th[i]) * DU; cz[i] = cz[i - 1] + Math.sin(th[i]) * DU; }
      function bend(u) { var f = clamp((u - U0) / DU, 0, N - 1.001), j = Math.floor(f), t = f - j; return { x: lerp(cx[j], cx[j + 1], t), z: lerp(cz[j], cz[j + 1], t), a: lerp(th[j], th[j + 1], t) }; }
      a.bend = bend;
      a.at = function (u, h, lat, out) { var b = bend(u); return (out || new T.Vector3()).set(b.x + Math.sin(b.a) * lat, h, b.z - Math.cos(b.a) * lat); };

      /* the ground */
      var solid = c.spans.filter(function (s) { return !s.thin; });
      function top(px) {   // height of the trail, and whether there is a trail here at all
        for (var i = 0; i < solid.length; i++) {
          var s = solid[i]; if (px > s.x1 && solid[i + 1] && px < solid[i + 1].x0) { var n = solid[i + 1], t = (px - s.x1) / (n.x0 - s.x1); if (n.x0 - s.x1 < 10) return { h: -(t < 0.5 ? s.top[s.top.length - 1] : n.top[0]).y / PX, gap: 0 }; return { h: -lerp(s.top[s.top.length - 1].y, n.top[0].y, t) / PX, gap: Math.min(1, 0.35 + Math.min(px - s.x1, n.x0 - px) / 60) }; }
        }
        return { h: -run.groundY(c, px) / PX, gap: 0 };
      }
      var hs = [], HS = 0.5, hn = Math.ceil((end + 60 - U0) / HS), raw = [];
      for (i = 0; i <= hn; i++) raw.push(top((U0 + i * HS) * PX).h);
      for (i = 0; i <= hn; i++) { var sum = 0, cnt = 0; for (var j = -12; j <= 12; j++) if (raw[i + j] !== undefined) { sum += raw[i + j]; cnt++; } hs.push(sum / cnt); }
      function far(u) { var f = clamp((u - U0) / HS, 0, hn - 0.001), j = Math.floor(f); return lerp(hs[j], hs[j + 1], f - j); }
      a.far = far;
      function bump(u, lat) { return Math.sin(u * 0.31 + lat * 0.7) * 0.5 + Math.sin(u * 0.83 - lat * 0.41 + 1.3) * 0.28 + Math.sin(u * 0.11 + lat * 0.17) * 0.9; }
      function land(u, lat, t) {
        t = t || top(u * PX); var d = Math.abs(lat), h = lerp(t.h, far(u), smooth(2.6, 9, d));
        if (d < 1.75) h += 0.02 + d * d * 0.015; else h += lat > 0 ? 0.16 * (1 - smooth(1.8, 3, d)) + Math.pow(d - 1.75, 1.15) * 0.3 : -Math.pow(d - 1.75, 1.18) * 0.34;
        h += bump(u, lat) * smooth(2, 8, d) * (lat > 0 ? 0.75 : 0.35);
        return h - 11 * t.gap * (1 - smooth(9, 26, lat));
      }
      a.land = land;
      var LATS = [-24, -17, -12, -8.5, -6, -4.2, -3, -2.2, -1.8, -1.5, -0.8, 0, 0.8, 1.5, 1.8, 2.2, 3, 4.2, 6, 8.5, 12, 17, 24, 34, 48], edges = [];
      solid.forEach(function (s, i) { if (i) edges.push(s.x0 / PX - 0.02, s.x0 / PX); if (i < solid.length - 1) edges.push(s.x1 / PX, s.x1 / PX + 0.02); });
      var dirt = new T.Color(0x86684a), dirt2 = new T.Color(0x5f4a36), moss = new T.Color(0x35553a), moss2 = new T.Color(0x1f3b2c), rockC = new T.Color(0x3b382c), col = new T.Color(), v3 = new T.Vector3();
      var CH = 24;
      for (var u0 = U0 + 6; u0 < end + 50; u0 += CH) {
        var us = []; for (u = u0; u <= u0 + CH + 0.001; u += 0.5) us.push(u); edges.forEach(function (e) { if (e > u0 && e < u0 + CH) us.push(e); }); us.sort(function (p, q) { return p - q; });
        var pos = [], colr = [], uv = [], idx = [], line = [], lidx = [], m = LATS.length;
        us.forEach(function (u, n) {
          var t = top(u * PX);
          LATS.forEach(function (lat, q) {
            var h = land(u, lat, t); a.at(u, h, lat, v3); pos.push(v3.x, v3.y, v3.z); uv.push(u / 3.2, lat / 3.2);
            var d = Math.abs(lat), nn = bump(u * 1.7, lat * 1.3) * 0.5 + 0.5;
            if (d < 1.7) col.copy(dirt).lerp(dirt2, clamp(nn * 0.8, 0, 1)); else col.copy(moss).lerp(moss2, clamp(nn, 0, 1)).lerp(dirt2, (1 - smooth(1.7, 3, d)) * 0.5);
            if (t.gap) col.lerp(rockC, 0.8); colr.push(col.r, col.g, col.b);
            if (n && q) { var p = n * m + q; idx.push(p, p - m - 1, p - 1, p, p - m, p - m - 1); }
          });
          // a thin brass line along the near lip, so the edge of the trail always reads
          [-1.72, -1.62].forEach(function (lat) { a.at(u, land(u, lat, t) + 0.035, lat, v3); line.push(v3.x, v3.y, v3.z); });
          if (n && !t.gap && !top(us[n - 1] * PX).gap) { var w = n * 2; lidx.push(w, w + 1, w - 2, w + 1, w - 1, w - 2); }
        });
        var g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(colr, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        var ground = new T.Mesh(g, mats.ground); ground.receiveShadow = true; scene.add(ground);
        g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(line, 3)); g.setIndex(lidx); scene.add(new T.Mesh(g, mats.line));
      }

      /* things placed in number, a batch for each stretch so the unseen ones cost nothing */
      var M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), S = new T.Vector3(), P = new T.Vector3();
      function batch(geo, mat, shadow) {
        var by = {};
        return {
          put: function (u, h, lat, sx, sy, sz, yaw, tilt, pitch) { var k = Math.floor(u / 30); a.at(u, h, lat, P); E.set(tilt || 0, -bend(u).a + (yaw || 0), pitch || 0, "YXZ"); M.compose(P, Q.setFromEuler(E), S.set(sx, sy, sz)); (by[k] = by[k] || []).push(M.clone()); },
          done: function () { Object.keys(by).forEach(function (k) { var im = new T.InstancedMesh(geo, mat, by[k].length); by[k].forEach(function (m, i) { im.setMatrixAt(i, m); }); im.computeBoundingSphere(); im.castShadow = !!shadow; im.receiveShadow = shadow === 2; scene.add(im); }); }
        };
      }
      var card = new T.PlaneGeometry(1, 2).translate(0, 1, 0), firs = mats.firs.map(function (m) { return batch(card, m); });
      var trunks = batch(new T.CylinderGeometry(0.62, 1, 1, 9, 1, true).translate(0, 0.5, 0), mats.bark, 2), ferns = batch(new T.PlaneGeometry(1.5, 1).translate(0, 0.46, 0), mats.fern), rocks = batch(rockGeo(), mats.rock, 2);
      var planks = batch(new T.BoxGeometry(1, 1, 1), mats.plank, 2), posts = batch(new T.CylinderGeometry(1, 1, 1, 8).translate(0, -0.5, 0), mats.wood, 2), ends = batch(new T.CircleGeometry(1, 20), mats.end), logs = batch(new T.CylinderGeometry(1, 1, 1, 12, 1, true).rotateX(Math.PI / 2), mats.bark, 2), posts2 = batch(new T.CylinderGeometry(1, 1, 1, 8).translate(0, -0.5, 0), mats.wood, 1), caps = batch(new T.SphereGeometry(1, 12, 8), mats.brass);
      function open(u) { return top(u * PX).gap > 0 || top((u + 1.2) * PX).gap > 0 || top((u - 1.2) * PX).gap > 0; }
      for (u = U0 + 8; u < end + 46; u += 0.8) {
        var lat = 7 + R() * 5, s;
        if (!open(u) && R() < 0.3 + deep * 0.12) { s = 0.34 + R() * 0.5; trunks.put(u, land(u, lat) - 0.5, lat, s, 26 + R() * 8, s, R() * 6, (R() - 0.5) * 0.06, (R() - 0.5) * 0.06); }
        [[11, 7, 6.5, 0.5], [18, 9, 9, 0.62], [28, 14, 13, 0.7]].forEach(function (row, n) { if (R() < row[3]) { lat = row[0] + R() * row[1]; s = row[2] * (0.7 + R() * 0.7); firs[Math.floor(R() * 3)].put(u + R(), land(u, lat) - 0.6, lat, s * (R() < 0.5 ? -0.86 : 0.86), s, 1, (R() - 0.5) * 0.7); } });
        if (R() < 0.62 && !open(u)) { lat = 2.5 + R() * 4.5; s = 0.8 + R() * 1.1; ferns.put(u, land(u, lat) - 0.12, lat, s, s, s, (R() - 0.5) * 0.9, -0.12); }
        if (R() < 0.85 && !open(u)) { lat = -2.8 - R() * 7; s = 0.8 + R() * 0.9; ferns.put(u, land(u, lat) - 0.2, lat, s, s, s, (R() - 0.5) * 0.9, 0.1); }
        if (R() < 0.16) { lat = R() < 0.6 ? 2.6 + R() * 7 : -2.8 - R() * 6; s = 0.18 + R() * R() * 0.75; rocks.put(u, land(u, lat), lat, s * 1.3, s * 0.85, s, R() * 6, R(), R()); }
        // fallen logs: cut ends show the labyrinth in the grain
        if (R() < 0.035 && !open(u)) { lat = 3.5 + R() * 1.6; s = 0.4 + R() * 0.45; var ly = land(u, lat) + s * 0.6, yaw = (R() - 0.5) * 0.7; logs.put(u, ly, lat + 1.4, s, s, 3, yaw); var bx = bend(u); ends.put(u - Math.sin(yaw) * -1.5, ly, lat + 1.4 - Math.cos(yaw) * 1.51, s, s, 1, yaw); }
      }
      // timber: kickers, ladder bridges, loops
      c.ramps.forEach(function (r) {
        for (var x = r.x0 + 30; x < r.x1; x += 13) { var y0 = -run.groundY(c, x) / PX, y1 = -run.groundY(c, Math.min(r.x1, x + 6)) / PX; planks.put(x / PX, y0 + 0.05, 0, 0.31, 0.09, 3.3, 0, 0, Math.atan2(y1 - y0, 6 / PX)); }
        [-1.5, 1.5].forEach(function (l) { posts.put(r.x1 / PX - 0.12, -run.groundY(c, r.x1) / PX + 0.1, l, 0.13, 4, 0.13); });
      });
      c.spans.forEach(function (sp) {
        if (!sp.thin || sp.loose !== undefined) return; var y = -sp.pts[0].y / PX, w = (sp.x1 - sp.x0) / PX, n = Math.round(w / 0.36), k;
        for (k = 0; k <= n; k++) planks.put(sp.x0 / PX + w * k / n, y - 0.05, 0, 0.27, 0.1, 2.5, (R() - 0.5) * 0.05);
        [-0.95, 0.95].forEach(function (l) { for (k = 0; k <= 8; k++) planks.put(sp.x0 / PX + w * k / 8, y - 0.2, l, w / 8 + 0.05, 0.16, 0.16); });
        [0.08, 0.92].forEach(function (q) { [-0.95, 0.95].forEach(function (l) { var pu = sp.x0 / PX + w * q; posts.put(pu, y - 0.12, l, 0.12, Math.max(1, y - land(pu, l) + 1), 0.12); }); });
      });
      function along(list, r, mat) { var g = new T.TubeGeometry(new T.CatmullRomCurve3(list), list.length * 2, r, 8), m = new T.Mesh(g, mat); m.castShadow = true; scene.add(m); return m; }
      a.side = function (px, s, onLoop) {   // a loop leans across the trail, so its way in and way out pass side by side
        for (var i = 0; i < c.loops.length; i++) { var o = c.loops[i]; if (onLoop && Math.abs(px - (o.x0 + o.x1) / 2) < o.r + 60) return lerp(-0.72, 0.72, clamp(onLoop - 1, 0, 1)); if (px > o.x0 - 170 && px <= o.x0 + 28) return -0.72 * smooth(o.x0 - 170, o.x0 - 20, px); if (px > o.x0 + 28 && px < o.x1 + 200) return 0.72 * (1 - smooth(o.x1 + 20, o.x1 + 200, px)); }
        return 0;
      };
      c.loops.forEach(function (o) {
        var n = Math.round(o.r / PX * TAU / 0.4), rail = [[], []], k;
        for (k = 0; k <= n; k++) {
          var t = k / n, q = -TAU * t, x = lerp(o.x0, o.x1, t) - o.r * Math.sin(q), y = o.y + o.r * Math.cos(q), l = lerp(-0.72, 0.72, t), nx = Math.sin(q), ny = Math.cos(q);
          planks.put(x / PX - nx * 0.07, -y / PX - ny * 0.07, l, 0.3, 0.09, 1.25, 0, 0, -q);
          [-0.66, 0.66].forEach(function (e, w) { rail[w].push(a.at(x / PX - nx * 0.02, -y / PX - ny * 0.02, l + e)); });
        }
        along(rail[0], 0.065, mats.brass); along(rail[1], 0.065, mats.brass);
        // the labyrinth's outer rings, standing round it with their way in at the foot
        [0.75, 1.5].forEach(function (d, w) { var list = [], rr = o.r / PX + d, open = 0.42 + w * 0.2; for (k = 0; k <= 48; k++) { var b = -Math.PI / 2 + open + (TAU - open * 2) * k / 48; list.push(a.at(o.x / PX + Math.cos(b) * rr, -o.y / PX + Math.sin(b) * rr, 0.9 + w * 0.5)); } along(list, 0.075 - w * 0.02, mats.brass); });
      });
      [].concat(firs, [trunks, ferns, rocks, planks, posts, ends, logs]).forEach(function (b) { b.done(); });

      function lamp(u, h, lat, size) { var s = new T.Sprite(mats.glow); a.at(u, h, lat, s.position); s.scale.setScalar(size); scene.add(s); return s; }
      function stand(obj, u, h, lat, yaw) { a.at(u, h, lat, obj.position); obj.rotation.y = -bend(u).a + (yaw || 0); scene.add(obj); return obj; }
      /* light through the canopy, mist, and old brass labyrinths among the trees */
      for (u = -20; u < end + 30; u += 9 + R() * 9) { var sh = new T.Mesh(new T.PlaneGeometry(2.2 + R() * 3.2, 26), mats.shaft); stand(sh, u, far(u) + 11, 5 + R() * 10); sh.rotation.z = 0.42 + R() * 0.08; sh.rotation.order = "YXZ"; }
      for (u = -20; u < end + 30; u += 8) { var ms = new T.Sprite(mats.mist); a.at(u + R() * 6, far(u) + 2 + R() * 5, 14 + R() * 16, ms.position); ms.scale.set(26, 9, 1); scene.add(ms); }
      for (u = 34; u < end; u += 46 + R() * 22) {
        var ruin = new T.Group(), lr = 12 + R() * 5, gone = R() * 6; for (i = 1; i < 6; i++) { var arc = new T.Mesh(new T.TorusGeometry(i * 1.02, 0.1, 8, 50, TAU - 0.5 - 0.7 / i), mats.brass); arc.rotation.z = gone + i * 2.1; ruin.add(arc); }
        stand(ruin, u, land(u, lr) + 3 + R() * 2.2, lr, (R() - 0.5) * 0.5); lamp(u, ruin.position.y, lr - 0.6, 11);
      }
      /* trail signs with the Kernel mark */
      for (u = 13; u < end - 10; u += 52) {
        if (open(u)) continue; var sg = new T.Group(), post = new T.Mesh(new T.CylinderGeometry(0.09, 0.11, 2.1, 8).translate(0, 1.05, 0), mats.wood), arrow = new T.Shape();
        arrow.moveTo(-0.9, -0.42); arrow.lineTo(0.75, -0.42); arrow.lineTo(1.2, 0); arrow.lineTo(0.75, 0.42); arrow.lineTo(-0.9, 0.42); arrow.closePath();
        var bd = new T.Mesh(new T.ExtrudeGeometry(arrow, { depth: 0.1, bevelEnabled: false }), mats.sign), mk = new T.Mesh(new T.PlaneGeometry(0.8, 0.8), mats.badge), trim = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[-0.9, -0.42], [0.75, -0.42], [1.2, 0], [0.75, 0.42], [-0.9, 0.42]].map(function (p) { return new T.Vector3(p[0], p[1], 0.1); }), true, "catmullrom", 0.02), 60, 0.028, 6), mats.brass);
        bd.position.y = trim.position.y = 1.85; mk.position.set(-0.05, 1.85, 0.12); post.castShadow = bd.castShadow = true; sg.add(post, bd, trim, mk); stand(sg, u, land(u, 2.7) - 0.1, 2.7);
      }
      /* the way in: a timber gate with the Lab name over it */
      function gate(u, final) {
        var gt = new T.Group(), y = land(u, 0);
        if (final) {
          var disc = new T.Mesh(new T.PlaneGeometry(4.6, 4.6), mats.badge); disc.position.y = 4.1; gt.add(disc); stand(gt, u, y, 1.9); lamp(u, y + 4.1, 2.8, 17);
          for (i = 1; i < 5; i++) { var h = new T.Mesh(new T.TorusGeometry(2.3 + i * 0.62, 0.075, 8, 64, TAU - 0.5), mats.brass); h.position.y = 4.1; h.rotation.z = i * 1.7; gt.add(h); a.halo = gt; }
          return;
        }
        var w = 8.6; [-w / 2, w / 2].forEach(function (x) { var p = new T.Mesh(new T.CylinderGeometry(0.24, 0.3, 4.9, 10).translate(0, 2.45, 0), mats.bark); p.position.x = x; p.castShadow = true; gt.add(p); });
        [[4.5, 9.8, 0.22], [2.75, 8.6, 0.14]].forEach(function (b) { var m = new T.Mesh(new T.CylinderGeometry(b[2], b[2], b[1], 10).rotateZ(Math.PI / 2), mats.bark); m.position.y = b[0]; m.castShadow = true; gt.add(m); });
        var bd = new T.Mesh(new T.BoxGeometry(4.9, 1.7, 0.14), mats.sign), nm = new T.Mesh(new T.PlaneGeometry(4, 4 * 456 / 1360), mats.word); bd.position.set(0, 3.62, 0.24); nm.position.set(0, 3.62, 0.34); gt.add(bd, nm); stand(gt, u, y - 0.3, 3.1);
      }
      gate(4.6); if (index === 2) gate(c.goal.x / PX + 0.8, true);
      else { // the first two courses end at a brass ring you run through, into the next turn of the labyrinth
        var port = new T.Group(), gu = c.goal.x / PX + 0.8; for (i = 0; i < 4; i++) { var pr = new T.Mesh(new T.TorusGeometry(2.1 + i * 0.55, i ? 0.07 : 0.16, 10, 60, TAU - (i ? 0.6 : 0)), mats.brass); pr.rotation.z = i * 2.2; port.add(pr); }
        stand(port, gu, land(gu, 0) + 1.9, 0, Math.PI / 2 - 0.75); a.halo = port; lamp(gu, land(gu, 0) + 1.9, 0.4, 9);
      }

      /* creeks run under the gaps, and spill over toward you */
      solid.forEach(function (s, i) {
        var n = solid[i + 1]; if (!n || n.x0 - s.x1 < 10) return;
        var ua = s.x1 / PX - 1, ub = n.x0 / PX + 1, y = -Math.max(s.top[s.top.length - 1].y, n.top[0].y) / PX - 2.7, k = Math.max(2, Math.ceil((ub - ua) / 1.5));
        [[mats.water, 15, y, -4.2, y], [mats.falls, -4.2, y + 0.02, -4.7, y - 12]].forEach(function (w) {
          var pos = [], uv = [], idx = [];
          for (var j = 0; j <= k; j++) { var uu = lerp(ua, ub, j / k); a.at(uu, w[2], w[1], v3); pos.push(v3.x, v3.y, v3.z); a.at(uu, w[4], w[3], v3); pos.push(v3.x, v3.y, v3.z); uv.push(uu / 4, w[1] === 15 ? 5 : 3, uu / 4, 0); if (j) idx.push(j * 2 - 2, j * 2 - 1, j * 2, j * 2, j * 2 - 1, j * 2 + 1); }
          var g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); scene.add(new T.Mesh(g, w[0]));
        });
      });
      /* hollow logs to run through, cut away on the near side, with brass hoops at each end */
      c.tunnels.forEach(function (o) {
        var ua = o.x0 / PX, ub = o.x1 / PX, n = Math.ceil((ub - ua) / 1.2), y = -run.groundY(c, o.x0) / PX, pos = [], uv = [], idx = [], K = 14, j, k;
        [2.7, 3.05].forEach(function (rad, w) {
          for (j = 0; j <= n; j++) for (k = 0; k <= K; k++) {
            var q = -0.35 + (Math.PI / 2 + 0.75) * k / K, ragged = k === K ? Math.sin(j * 2.3) * 0.12 : 0; a.at(lerp(ua, ub, j / n), y + 0.9 + Math.sin(q + ragged) * rad, Math.cos(q + ragged) * rad, v3); pos.push(v3.x, v3.y, v3.z); uv.push(k / 5, j / 5);
            if (j && k) { var p = w * (n + 1) * (K + 1) + j * (K + 1) + k; idx.push(p, p - 1, p - K - 2, p, p - K - 2, p - K - 1); }
          }
        });
        var g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); var m = new T.Mesh(g, mats.hollow); m.castShadow = m.receiveShadow = true; scene.add(m);
        for (j = 0; j <= 4; j++) { var list = []; for (k = 0; k <= 20; k++) { var b = -0.3 + (Math.PI / 2 + 0.7) * k / 20; list.push(a.at(lerp(ua, ub, j / 4), y + 0.9 + Math.sin(b) * 2.62, Math.cos(b) * 2.62)); } along(list, j % 4 ? 0.045 : 0.1, mats.brass); }
        for (j = 0; j < 3; j++) lamp(lerp(ua, ub, (j + 0.5) / 3), y + 2.2, 1.2, 1.9);
      });
      /* cables: a brass line between two posts, and a grip that rides along */
      c.zips.forEach(function (z) {
        var A = [z.x0 / PX, -z.y0 / PX], B = [z.x1 / PX, -z.y1 / PX], list = [], k;
        for (k = 0; k <= 12; k++) list.push(a.at(lerp(A[0], B[0], k / 12), lerp(A[1], B[1], k / 12), 0)); along(list, 0.05, mats.brass);
        [A, B].forEach(function (e) {
          var g = new T.Group(), h = 6, p = new T.Mesh(new T.CylinderGeometry(0.15, 0.2, h, 9).translate(0, -h / 2 + 0.5, 0), mats.wood), arm = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 1.7, 8).rotateX(Math.PI / 2).translate(0, 0, 0.75), mats.wood), hub = new T.Mesh(new T.TorusGeometry(0.34, 0.07, 8, 28, TAU - 0.6), mats.brass);
          p.castShadow = true; hub.position.z = 1.5; g.add(p, arm, hub); stand(g, e[0], e[1], 1.5);
        });
      });
      a.grip = new T.Group(); var gw1 = new T.Mesh(new T.TorusGeometry(0.17, 0.05, 8, 20), mats.brass), gb = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 0.5, 8).translate(0, -0.3, 0), mats.brass), gh = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.8, 8).rotateX(Math.PI / 2).translate(0, -0.55, 0), mats.wood); a.grip.add(gw1, gb, gh); a.grip.visible = false; scene.add(a.grip);
      /* loose planks: grey, uneven, and gone soon after you land */
      c.spans.forEach(function (sp) {
        if (sp.loose === undefined) return;
        var g = new T.Group(), w = (sp.x1 - sp.x0) / PX, n = Math.round(w / 0.42), geo = new T.BoxGeometry(0.34, 0.12, 2.3), mid = (sp.x0 + sp.x1) / 2 / PX, y = -sp.pts[0].y / PX;
        stand(g, mid, y, 0);
        for (var k = 0; k <= n; k++) { var m = new T.Mesh(geo, mats.old), q = w * (k / n - 0.5); m.position.set(q, -0.07, (R() - 0.5) * 0.3); m.rotation.set(0, (R() - 0.5) * 0.16, 0); m.userData = { d: R() * 0.35, s: (R() - 0.5) * 5 }; g.add(m); }
        // ropes hold it up between brass-capped poles standing in the water
        [-1, 1].forEach(function (e) { [-1, 1].forEach(function (l) { posts2.put(mid + e * w / 2, y + 0.75, l * 1.25, 0.09, 6, 0.09); caps.put(mid + e * w / 2, y + 0.8, l * 1.25, 0.13, 0.13, 0.13); }); });
        [-1, 1].forEach(function (l) { var list = []; for (var k = 0; k <= 8; k++) list.push(a.at(mid + w * (k / 8 - 0.5), y + 0.72 - Math.sin(Math.PI * k / 8) * 0.45, l * 1.25)); along(list, 0.03, mats.wood); });
        a.loose.push({ o: sp, g: g });
      });
      posts2.done(); caps.done();
      /* the locals */
      c.foes.forEach(function (o, n) {
        var m = new T.Group(), body, i;
        if (o.kind === "snail") {
          var sh = new T.Group(); sh.add(new T.Mesh(new T.SphereGeometry(0.56, 24, 18).scale(1, 1, 0.72), mats.shell)); body = new T.Group();
          for (i = 1; i < 4; i++) [-1, 1].forEach(function (k) { var tr = new T.Mesh(new T.TorusGeometry(i * 0.15, 0.034, 8, 32, TAU - 0.75), mats.brass); tr.rotation.z = i * 2.1; tr.position.z = k * 0.4 * Math.sqrt(1 - Math.pow(i * 0.15 / 0.56, 2)) + k * 0.01; sh.add(tr); });
          var rim = new T.Mesh(new T.TorusGeometry(0.56, 0.05, 8, 40), mats.brass); sh.add(rim); sh.position.set(0.12, 0.06, 0);
          body.add(new T.Mesh(ball(0.3, -0.1, -0.5, 0, 2.6, 0.55, 0.95), mats.slug), new T.Mesh(ball(0.25, -0.8, -0.24, 0, 0.95, 1.2, 0.95), mats.slug));
          [-1, 1].forEach(function (k) { body.add(new T.Mesh(tube([[-0.86, -0.05, 0.1 * k], [-0.95, 0.2, 0.15 * k], [-1.0, 0.36, 0.17 * k]], 0.045, 0.03, 6), mats.slug), new T.Mesh(ball(0.075, -1.0, 0.4, 0.17 * k), new T.MeshStandardMaterial({ color: 0x14110d, roughness: 0.2 }))); });
          m.add(sh, body); m.userData = { shell: sh, body: body };
        } else if (o.kind === "log") {
          body = new T.Group(); var cy = new T.Mesh(new T.CylinderGeometry(0.74, 0.74, 2.7, 18, 1, true).rotateX(Math.PI / 2), mats.bark); body.add(cy);
          [1, -1].forEach(function (k) { var e = new T.Mesh(new T.CircleGeometry(0.74, 24), mats.end); e.position.z = k * 1.351; if (k < 0) e.rotation.y = Math.PI; body.add(e); var hoop = new T.Mesh(new T.TorusGeometry(0.76, 0.05, 8, 30), mats.brass); hoop.position.z = k * 1.05; body.add(hoop); });
          m.add(body); m.userData = { body: body };
        } else {
          var parts = [], Z = rng(n * 7 + 3);
          for (i = 0; i < 7; i++) {
            var cv = [], x0 = -0.95 + Z() * 0.7, x1 = 0.25 + Z() * 0.75, hi = 0.65 + Z() * 0.75, z0 = (Z() - 0.5) * 1.7, z1 = (Z() - 0.5) * 1.7;
            for (var k = 0; k <= 6; k++) { var q = k / 6; cv.push([lerp(x0, x1, q) + Math.sin(q * 9 + i) * 0.08, Math.sin(Math.PI * q) * hi - 0.36, lerp(z0, z1, q)]); }
            parts.push([tube(cv, 0.075, 0.05, 14), i % 2 ? "#6E2F3A" : "#4E2430"]);
            for (k = 1; k < 6; k++) [0, 1].forEach(function (e) { parts.push([new T.ConeGeometry(0.05, 0.3, 5).translate(0, 0.16, 0).rotateZ((Z() - 0.5) * 3).rotateX((Z() - 0.5) * 2.4).translate(cv[k][0], cv[k][1], cv[k][2]), e ? "#F3C9A0" : "#E8906E"]); });
          }
          for (i = 0; i < 6; i++) parts.push([ball(0.1, (Z() - 0.5) * 1.5, Z() * 0.6 - 0.1, (Z() - 0.5) * 1.6), "#E2553F"]);
          m.add(new T.Mesh(join(parts), mats.thorn));
        }
        m.traverse(function (x) { if (x.isMesh) x.castShadow = true; }); scene.add(m); a.foes.push({ o: o, m: m, tuck: 0 });
      });

      /* things that move or can be picked up */
      a.ringMesh = new T.InstancedMesh(ringGeo, mats.brass, c.rings.length); a.ringMesh.frustumCulled = false; scene.add(a.ringMesh);
      c.rings.forEach(function (o) { var u = o.x / PX; a.rings.push({ o: o, u: u, h: -o.y / PX + 0.12 }); });
      c.checks.forEach(function (o) {
        var m = new T.Group(), p = new T.Mesh(new T.CylinderGeometry(0.07, 0.1, 2.5, 8).translate(0, 1.25, 0), mats.wood), hoop = new T.Mesh(new T.TorusGeometry(0.42, 0.05, 8, 30, TAU - 0.6), mats.brass), core = new T.Mesh(new T.SphereGeometry(0.2, 14, 10), new T.MeshStandardMaterial({ color: 0x55634f, emissive: 0xFFB84A, emissiveIntensity: 0 }));
        hoop.position.y = core.position.y = 2.85; m.add(p, hoop, core); p.castShadow = true; stand(m, o.x / PX, -o.y / PX, 1.95); var gw = lamp(o.x / PX, -o.y / PX + 2.85, 1.7, 0.01); a.checks.push({ o: o, hoop: hoop, core: core, glow: gw, t: 0 });
      });
      c.springs.forEach(function (o) {   // springs are broad mushrooms with a brass ring round the cap
        var m = new T.Group(), stem = new T.Mesh(new T.CylinderGeometry(0.2, 0.3, 0.5, 12).translate(0, 0.25, 0), new T.MeshStandardMaterial({ color: 0xE9DFC0, roughness: 0.7 })), cap = new T.Mesh(new T.SphereGeometry(0.85, 26, 12, 0, TAU, 0, Math.PI / 2).scale(1, 0.55, 1), new T.MeshPhysicalMaterial({ color: ROSE, roughness: 0.35, clearcoat: 0.6 })), rim = new T.Mesh(new T.TorusGeometry(0.85, 0.05, 8, 40).rotateX(Math.PI / 2), mats.brass), top = new T.Group();
        for (var i = 0; i < 6; i++) { var d = new T.Mesh(new T.SphereGeometry(0.11, 10, 8), mats.eye); d.position.set(Math.cos(i * 1.05) * 0.48, 0.36, Math.sin(i * 1.05) * 0.48); d.scale.y = 0.4; top.add(d); }
        cap.castShadow = true; top.add(cap, rim); top.position.y = 0.42; m.add(stem, top); stand(m, o.x / PX, -o.y / PX, 0); a.springs.push({ o: o, top: top });
      });
      c.gusts.forEach(function (o) {
        var m = new T.Group(); for (var i = 0; i < 4; i++) { var s = new T.Shape(); s.moveTo(0, -0.75); s.lineTo(0.42, 0); s.lineTo(0, 0.75); s.lineTo(0.24, 0.75); s.lineTo(0.7, 0); s.lineTo(0.24, -0.75); s.closePath(); var q = new T.Mesh(new T.ShapeGeometry(s).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xFFD27A, transparent: true, side: T.DoubleSide })); q.position.set(-1.3 + i * 0.66, 0.09, 0); m.add(q); }
        stand(m, o.x / PX, -o.y / PX, 0); m.rotation.order = "YXZ"; m.rotation.z = Math.atan2(-run.groundY(c, o.x + 20) + run.groundY(c, o.x - 20), 40); a.gusts.push(m);
      });
      c.clouds.forEach(function (o, n) {
        var m = new T.Group(); [[0, 0.12, 0, 0.58], [-0.55, -0.08, 0.05, 0.42], [0.58, -0.05, -0.03, 0.46], [0.12, -0.16, 0.3, 0.42], [-0.2, 0.05, -0.3, 0.45]].forEach(function (b) { var s = new T.Mesh(new T.IcosahedronGeometry(b[3], 3), mats.cloud); s.position.set(b[0], b[1], b[2]); s.castShadow = true; m.add(s); });
        [-0.17, 0.2].forEach(function (x) { var e = new T.Mesh(new T.SphereGeometry(0.085, 10, 8), mats.eye); e.position.set(x - 0.04, 0.1, 0.69); e.scale.y = 1.35; m.add(e); });
        scene.add(m); a.clouds.push({ o: o, m: m, n: n });
      });
      a.drops = new T.InstancedMesh(new T.CylinderGeometry(0.012, 0.012, 0.13, 4), new T.MeshBasicMaterial({ color: 0x9fb8a8 }), Math.max(1, c.clouds.length * 4)); a.drops.frustumCulled = false; scene.add(a.drops);
      // fireflies
      var fp = []; for (i = 0; i < 420 + index * 160; i++) { u = -20 + R() * (end + 40); lat = -3 + R() * 15; a.at(u, far(u) + 0.6 + R() * 6, lat, v3); fp.push(v3.x, v3.y, v3.z); }
      g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(fp, 3)); a.flies = new T.Points(g, new T.PointsMaterial({ color: 0xFFD98A, map: tex.glow, size: 0.34, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); scene.add(a.flies);
      // flying dirt, sparks and scattered rings
      a.dust = new T.InstancedMesh(new T.SphereGeometry(1, 6, 5), new T.MeshBasicMaterial(), 160); a.dust.frustumCulled = false; M.makeScale(0, 0, 0); for (i = 0; i < 160; i++) { a.dust.setMatrixAt(i, M); a.dust.setColorAt(i, col.set(0xffffff)); a.bits.push({ life: 0 }); } scene.add(a.dust); a.next = 0;
      a.lost = []; for (i = 0; i < 5; i++) { var lm = new T.Mesh(ringGeo, mats.brass); lm.visible = false; scene.add(lm); a.lost.push({ m: lm, life: 0 }); }
      // the gold streak behind a rolling ball
      g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(new Float32Array(20 * 6), 3)); g.setAttribute("color", new T.Float32BufferAttribute(new Float32Array(20 * 6), 3)); idx = []; for (i = 0; i < 19; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx);
      a.streak = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); a.streak.frustumCulled = false; scene.add(a.streak);
      a.hero = axolotl(tex.glow); scene.add(a.hero.root); a.lat = 0; a.yaw = 0; a.pitch = 0;
      a.blob = new T.Mesh(new T.CircleGeometry(0.62, 24).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.32, depthWrite: false })); scene.add(a.blob);
      warm();
    }

    function spray(px, py, color, n, power, up) {
      var a = act; if (!a || still.matches) return;
      for (var i = 0; i < n; i++) { var b = a.bits[a.next], w = Math.random() * TAU, v = power * (0.3 + Math.random()); b.u = px / PX; b.h = -py / PX; b.l = a.lat; b.vu = Math.cos(w) * v; b.vh = Math.sin(w) * v * 0.7 + (up || 1.5); b.vl = (Math.random() - 0.5) * v; b.life = b.full = 0.35 + Math.random() * 0.45; b.r = 0.04 + Math.random() * 0.06; a.dust.setColorAt(a.next, new T.Color(color)); a.next = (a.next + 1) % a.bits.length; }
      a.dust.instanceColor.needsUpdate = true;
    }
    function react(e) {
      if (!act) return;
      if (e.name === "ring") spray(e.x, e.y, 0xFFD67E, 5, 3);
      if (e.name === "burst") spray(e.x, e.y, 0x7f9486, 18, 6, 3);
      if (e.name === "smash") { spray(e.x, e.y, 0xB58A52, 18, 7, 3); spray(e.x, e.y, 0xE6BE6C, 8, 5, 4); }
      if (e.name === "bounce") spray(e.x, e.y - 24, 0xFFE3A0, 10, 4, 3);
      if (e.name === "crumble") spray(e.x, e.y, 0x8d7c66, 14, 6, 1);
      if (e.name === "fall") spray(e.x, e.y, 0xCFEADF, 26, 6, 7);
      if (e.name === "land") spray(e.x, e.y + 16, 0x9a7650, 7, 3.4);
      if (e.name === "launch" || e.name === "gust") spray(e.x, e.y + 14, 0xFFC65A, 16, 7);
      if (e.name === "check" || e.name === "spring") spray(e.x, e.y - 20, 0xFFE3A0, 12, 4, 3);
      if (e.name === "hit") act.lost.forEach(function (r, i) { if (i < (e.lost || 0)) { r.u = e.x / PX; r.h = -e.y / PX; r.vu = (i - 2) * 2.4; r.vh = 7 + i % 2 * 2; r.life = 1.5; } });
    }

    /* ---------- one picture ---------- */
    var m4 = new T.Matrix4(), q4 = new T.Quaternion(), e4 = new T.Euler(), s4 = new T.Vector3(), p4 = new T.Vector3(), p5 = new T.Vector3();
    function draw(dt, show) {
      var a = act; if (!a || !W) return;
      var run = a.run, me = run.me, calm = still.matches, u = me.x / PX, t = clock += dt, foot = 18 / PX;
      // where the hero is: the rules give the middle of the ball, the model stands on its feet
      var h = -me.y / PX, sinA = me.on ? Math.sin(me.a) : 0, cosA = me.on ? Math.cos(me.a) : 1, want = a.side(me.x, me.s, me.loop ? 1 + me.turn : 0);
      a.lat = dt ? lerp(a.lat, want, ease(me.loop ? 30 : 9, dt)) : want;
      var hero = a.hero.root, b = a.bend(u), ang = me.on ? me.a : 0; a.pitch = me.on ? ang : lerp(a.pitch % TAU, 0, ease(8, dt));
      if (show && show.home) { u = lerp(u, show.home.x / PX, show.k); h = lerp(h, -show.home.y / PX, show.k); }
      a.at(u - sinA * foot, h - cosA * foot, a.lat, hero.position); b = a.bend(u);
      hero.rotation.set(0, -b.a, -a.pitch, "YXZ"); a.yaw = lerp(a.yaw, me.face < 0 ? Math.PI : 0, dt ? ease(14, dt) : 1); hero.children[0].rotation.y = a.yaw;
      a.hero.pose(me, t, dt, calm); hero.visible = !(me.hurt > 0 && me.hurt < 1.5 && !calm && Math.floor(me.hurt * 11) % 2);
      var floor = -run.groundY(run.course, me.x) / PX, drop = h - foot - floor; a.blob.visible = !me.loop && run.lipY(run.course, me.x) === run.groundY(run.course, me.x) && drop > 0.4 && drop < 9; a.at(u, floor + 0.09, a.lat, a.blob.position); a.blob.scale.setScalar(clamp(1.25 - drop * 0.09, 0.4, 1.2));

      // camera: beside the trail, a little behind, looking on ahead
      var speed = (me.on ? me.v * Math.cos(me.a) : me.vx) / PX, tall = cam.aspect < 1.25, fast = calm ? 0 : clamp((Math.abs(speed) - 12) / 18, 0, 1);
      var intro = show && show.intro || 0, lead = lerp((tall ? 0.7 : 2.3) + (calm ? 0 : clamp(speed * 0.08, -2.4, 2.4) * (tall ? 0.55 : 1)), tall ? 0.4 : -1.9, intro), c = a.cam;
      if (!c || (!dt && !run.moving)) c = a.cam = { u: u + lead, h: h, d: tall ? 18 : 16.5, back: 3 };
      if (dt) {
        c.u = lerp(c.u, u + lead, ease(5, dt)); c.u = clamp(c.u, u - 4, u + (tall ? 2.4 : 5.6)); c.h = lerp(c.h, h, ease(me.on ? 7 : 4.5, dt)); c.h = clamp(c.h, h - 3.4, h + 2.6);
        c.d = lerp(c.d, (tall ? 18 : 16.5) + fast * 3.2 + (me.loop ? 2 : 0), ease(1.8, dt)); c.back = lerp(c.back, 3 + fast * 3, ease(1.5, dt));
      }
      var f = a.bend(c.u), fx = Math.cos(f.a), fz = Math.sin(f.a), close = 1 - intro * 0.52;
      p4.set(f.x - Math.sin(f.a) * c.d * close - fx * lerp(c.back, tall ? -1.5 : -2.2, intro), c.h + 2.5 - intro * 1.5, f.z + Math.cos(f.a) * c.d * close - fz * lerp(c.back, tall ? -1.5 : -2.2, intro));
      cam.position.copy(p4); cam.lookAt(f.x, c.h + 1.15 - intro * (tall ? 1.7 : 0.75), f.z);
      a.sun.target.position.set(f.x, c.h, f.z); a.sun.position.set(f.x + fx * 9 - Math.sin(f.a) * 13, c.h + 27, f.z + fz * 9 + Math.cos(f.a) * 13);

      a.rings.forEach(function (r, i) {
        if (r.o.got || Math.abs(r.u - u) > 60) { m4.makeScale(0, 0, 0); } else { a.at(r.u, r.h + (calm ? 0 : Math.sin(t * 2.4 + i * 0.6) * 0.06), a.side(r.o.x, 0, 0), p5); m4.compose(p5, q4.setFromEuler(e4.set(0, -a.bend(r.u).a + (calm ? 0.5 : t * 2.6 + i * 0.35), 0)), s4.set(1, 1, 1)); }
        a.ringMesh.setMatrixAt(i, m4);
      }); a.ringMesh.instanceMatrix.needsUpdate = true;
      a.clouds.forEach(function (k, i) {
        var o = k.o, gone = o.gone || 0, near = Math.abs(o.x / PX - u) < 60, y = -(o.y || run.groundY(run.course, o.x) - 34) / PX + (calm ? 0 : Math.sin(t * 2 + i) * 0.08); k.m.visible = near && gone < 0.3;
        if (k.m.visible) { a.at(o.x / PX, y, 0, k.m.position); k.m.rotation.y = -a.bend(o.x / PX).a - 0.25; k.m.scale.setScalar(1.12 * (1 + gone * 2) * (gone ? 1 - gone / 0.32 : 1) + 0.001); }
        for (var j = 0; j < 4; j++) { var fall = calm ? j * 0.1 : (t * 1.7 + j * 0.27 + i) % 0.55; if (k.m.visible && !gone) { a.at(o.x / PX - 0.5 + j * 0.34, y - 0.5 - fall, 0.25, p5); m4.makeTranslation(p5.x, p5.y, p5.z); } else m4.makeScale(0, 0, 0); a.drops.setMatrixAt(i * 4 + j, m4); }
      }); a.drops.instanceMatrix.needsUpdate = true;
      a.foes.forEach(function (k) {
        var o = k.o, u1 = o.x / PX, d = k.m.userData; k.m.visible = Math.abs(u1 - u) < 60 && !(o.gone > 0.02); if (!k.m.visible) return;
        a.at(u1, -(o.y || run.groundY(run.course, o.x) - 24) / PX, 0, k.m.position); k.m.rotation.set(0, -a.bend(u1).a, Math.atan2(run.groundY(run.course, o.x - 14) - run.groundY(run.course, o.x + 14), 28), "YXZ");
        if (o.kind === "log") d.body.rotation.z = calm && !o.awake ? 0 : (o.home - o.x) / 27;
        if (o.kind === "snail") {   // tucks in when bumped, and the shell gives like a spring
          k.tuck = lerp(k.tuck, o.t < 1.3 ? 1 : 0, dt ? ease(14, dt) : 1); var give = o.t < 0.5 ? Math.exp(-o.t * 7) * Math.cos(o.t * 30) : 0;
          d.shell.scale.set(1 + give * 0.2, 1 - give * 0.45, 1); d.body.scale.setScalar(1 - k.tuck * 0.6); d.body.position.set(k.tuck * 0.1 + (calm ? 0 : Math.sin(t * 3) * 0.03), -k.tuck * 0.15, 0);
        }
      });
      a.loose.forEach(function (k) {
        var s = k.o.loose, fell = s - 0.8;   // CRUMBLE in runner.js
        k.g.children.forEach(function (m) { var q = Math.max(0, fell - m.userData.d); m.visible = fell < 1.6 || s === 0; m.position.y = -0.07 - 14 * q * q + (s && fell < 0 && !calm ? Math.sin(t * 60 + m.position.x * 5) * 0.035 : 0); m.rotation.z = q * m.userData.s; });
      });
      a.grip.visible = !!me.zip; if (me.zip) { var z = me.zip, zq = (me.x - z.x0) / (z.x1 - z.x0); a.at(u, -lerp(z.y0, z.y1, zq) / PX, 0, a.grip.position); a.grip.rotation.y = -b.a; }
      if (!calm) { tex.ripple.offset.y = t * 0.45 % 1; tex.falls.offset.y = t * 1.6 % 1; }
      a.springs.forEach(function (k) { var q = k.o.t < 0.5 ? Math.exp(-k.o.t * 7) * Math.cos(k.o.t * 34) : 0; k.top.scale.set(1 + q * 0.18, 1 - q * 0.55, 1 + q * 0.18); });
      a.checks.forEach(function (k) { k.t = lerp(k.t, k.o.on ? 1 : 0, dt ? ease(5, dt) : k.o.on ? 1 : 0); k.core.material.emissiveIntensity = k.t * 2.4; k.glow.scale.setScalar(0.01 + k.t * 3.4); k.hoop.rotation.set(0, k.t * (calm ? 0 : t * 1.4), k.t * Math.PI); });
      a.gusts.forEach(function (m) { m.children.forEach(function (q, i) { q.material.opacity = calm ? 0.8 : 0.3 + 0.7 * Math.max(0, Math.sin(t * 7 - i * 0.9)); }); });
      if (a.halo && !calm) a.halo.children.forEach(function (r, i) { if (r.geometry.type === "TorusGeometry") r.rotation.z += dt * (i % 2 ? 0.22 : -0.16); });
      a.flies.material.opacity = calm ? 0.8 : 0.6 + 0.35 * Math.sin(t * 1.7); if (!calm) a.flies.position.y = Math.sin(t * 0.6) * 0.4;

      // dirt off the back tyre, so to speak
      if (dt && !calm && me.on && !(show && show.home)) { if (me.rev && Math.random() < 0.8) spray(me.x - me.face * 16, me.y + 16, Math.random() < 0.5 ? 0x9a7650 : 0xFFC65A, 2, 5, 2.4); else if (Math.abs(me.v) > 420 && !me.loop && Math.random() < 0.35) spray(me.x - me.face * 12, me.y + 16, 0x8a6844, 1, 2.2); }
      a.bits.forEach(function (k, i) { if (k.life > 0) { k.life -= dt; k.vh -= 11 * dt; k.u += k.vu * dt; k.h += k.vh * dt; k.l += k.vl * dt; a.at(k.u, k.h, k.l, p5); var s = Math.max(0, k.life / k.full) * k.r; m4.makeScale(s, s, s); m4.setPosition(p5); a.dust.setMatrixAt(i, m4); } }); a.dust.instanceMatrix.needsUpdate = true;
      a.lost.forEach(function (r, i) { r.m.visible = r.life > 0; if (r.life > 0) { r.life -= dt; r.vh -= 18 * dt; r.u += r.vu * dt; r.h += r.vh * dt; a.at(r.u, r.h, 0.4, r.m.position); r.m.rotation.y = t * 9 + i; } });
      if (dt) { a.trail.push(hero.position.clone().add(new T.Vector3(sinA * 0, cosA * foot, 0))); if (a.trail.length > 20) a.trail.shift(); }
      var P = a.streak.geometry.attributes.position, C = a.streak.geometry.attributes.color, on = !calm && me.ball && (Math.abs(me.v) > 300 || !me.on), n = a.trail.length;
      a.glint = lerp(a.glint || 0, on ? 1 : 0, ease(8, dt)); a.streak.visible = a.glint > 0.02 && n > 2;
      for (var i = 0; i < 20; i++) { var k = a.trail[Math.min(i, n - 1)] || hero.position, w = i / 19 * 0.42, g = i / 19 * a.glint * 0.6; P.setXYZ(i * 2, k.x, k.y + w, k.z); P.setXYZ(i * 2 + 1, k.x, k.y - w, k.z); C.setXYZ(i * 2, g, g * 0.68, g * 0.2); C.setXYZ(i * 2 + 1, g * 0.7, g * 0.36, g * 0.12); } P.needsUpdate = C.needsUpdate = true;
      if (half) { odd = !odd; gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = odd; }
      gl.render(scene, cam);
    }
    // draw everything once, very small, while the start screen is up: otherwise each new thing on the trail
    // is sent to the graphics chip the moment it comes into view, and the game stutters there
    function warm() {
      var was = [];
      scene.traverse(function (o) { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
      gl.setPixelRatio(1); gl.setSize(16, 16, false); gl.shadowMap.needsUpdate = true; gl.render(scene, cam);
      was.forEach(function (w) { w[0].visible = w[1]; w[0].frustumCulled = w[2]; });
      if (W > 1) resize(W, H);
    }
    function resize(w, h) { W = w; H = h; gl.setPixelRatio(dpr); gl.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < 1.25 ? 50 : 40; cam.updateProjectionMatrix(); }
    return {
      load: load, draw: draw, react: react, resize: resize,
      // called with the real time between frames: when a device can't keep up, give up a little sharpness, then
      // refresh shadows every other frame, then more sharpness. Shadows go only if it is still very slow
      pace: function (ms) {
        slow = lerp(slow, ms > 20 ? 1 : 0, 0.03); if (slow < 0.45) return; slow = 0;
        if (dpr > 1.3) { dpr = 1.3; resize(W, H); }
        else if (!half) half = true;
        else if (dpr > 1) { dpr = 1; resize(W, H); }
        else if (ms > 40 && gl.shadowMap.enabled && act) { gl.shadowMap.enabled = false; act.sun.castShadow = false; }
        else if (ms > 40 && dpr > 0.7) { dpr = 0.7; resize(W, H); }
      },
      destroy: function () { gl.dispose(); if (gl.forceContextLoss) gl.forceContextLoss(); }, info: gl.info
    };
  }
  window.KernelForest = { create: create };
})();
