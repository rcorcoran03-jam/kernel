/* All sound is synthesised here; nothing is sampled. */
const SOUND = (() => {
  let ac, out, music, eng, engF, engG, skG, noise, next = 0, step = 0, muted = true, playing = false;
  try { muted = localStorage.getItem('ngr-mute') !== '0'; } catch {}
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  // original 8-bar tune in D dorian: [bass root, melody notes on the eighths (0 = rest)]
  const bars = [[38, [74, 0, 77, 0, 81, 79, 77, 0]], [38, [76, 0, 74, 72, 74, 0, 0, 69]], [43, [74, 0, 79, 0, 83, 81, 79, 0]], [45, [76, 0, 79, 77, 76, 0, 72, 0]], [38, [81, 0, 81, 79, 77, 0, 74, 0]], [41, [77, 76, 77, 0, 81, 0, 84, 0]], [43, [83, 0, 79, 0, 74, 76, 77, 79]], [45, [76, 0, 0, 73, 76, 79, 81, 0]]];
  function tone(f, t, d, type, v, dest = out, to) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + d); o.connect(g).connect(dest); o.start(t); o.stop(t + d + .02); }
  function hiss(t, d, f, v, dest = out) { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; b.type = 'bandpass'; b.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0008, t + d); s.connect(b).connect(g).connect(dest); s.start(t, Math.random()); s.stop(t + d); }
  function init() {
    if (ac) { ac.resume(); return; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); out = ac.createGain(); out.gain.value = muted ? 0 : .8; const comp = ac.createDynamicsCompressor(); out.connect(comp).connect(ac.destination); music = ac.createGain(); music.gain.value = .5; music.connect(out);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    eng = [ac.createOscillator(), ac.createOscillator()]; eng[0].type = 'sawtooth'; eng[1].type = 'triangle'; engF = ac.createBiquadFilter(); engF.type = 'lowpass'; engG = ac.createGain(); engG.gain.value = 0; eng.forEach(o => { o.connect(engF); o.start(); }); engF.connect(engG).connect(out);
    const s = ac.createBufferSource(), b = ac.createBiquadFilter(); s.buffer = noise; s.loop = true; b.type = 'bandpass'; b.frequency.value = 1500; b.Q.value = 2; skG = ac.createGain(); skG.gain.value = 0; s.connect(b).connect(skG).connect(out); s.start();
  }
  function tick(fast, camp) { /* camp: the same tune as a music box */
    if (!ac || !playing) return; const e = 60 / (fast ? 150 : 128) / 2; if (next < ac.currentTime) next = ac.currentTime + .05;
    while (next < ac.currentTime + .18) { const [root, mel] = bars[(step >> 3) % 8], k = step & 7, n = mel[k]; if (n) { tone(hz(n), next, camp ? .5 : .34, camp ? 'sine' : 'triangle', .2, music); tone(hz(n + 12), next, camp ? .45 : .12, 'sine', camp ? .15 : .07, music); } if ([0, 3, 6].includes(k)) tone(hz(root + (k === 6 ? 7 : 0)), next, .26, 'triangle', .34, music); if (k % 2) hiss(next, .05, 7000, .1, music); if (k === 0 || k === 5) tone(120, next, .13, 'sine', .42, music, 48); if (k === 4) hiss(next, .11, 1900, .22, music); next += e; step++; }
  }
  const fx = {
    beep: t => tone(hz(69), t, .25, 'triangle', .4), go: t => [74, 78, 81].forEach(n => tone(hz(n), t, .7, 'triangle', .28)),
    boost: t => { tone(180, t, .5, 'sawtooth', .16, out, 720); hiss(t, .5, 1200, .3); }, tier: t => tone(hz(81), t, .1, 'square', .07), box: t => [76, 81, 85, 88].forEach((n, i) => tone(hz(n), t + i * .055, .16, 'triangle', .22)),
    hit: t => { tone(320, t, .5, 'sawtooth', .22, out, 70); hiss(t, .3, 700, .4); }, bump: t => tone(110, t, .14, 'sine', .5, out, 50), drop: t => tone(500, t, .22, 'sine', .3, out, 130), throw: t => tone(300, t, .25, 'square', .1, out, 900), shield: t => [69, 76, 81].forEach((n, i) => tone(hz(n), t + i * .04, .5, 'sine', .22)), jump: t => tone(220, t, .35, 'sine', .25, out, 660),
    hop: t => tone(300, t, .16, 'sine', .22, out, 520), flap: t => { hiss(t, .22, 600, .7); tone(260, t, .2, 'sine', .25, out, 520); }, ring: t => [83, 88, 95].forEach((n, i) => tone(hz(n), t + i * .05, .35, 'sine', .22)), bloom: t => [81, 77, 74, 69].forEach((n, i) => tone(hz(n), t + i * .07, .4, 'triangle', .22)), comet: t => [62, 69, 74, 81, 86, 93].forEach((n, i) => tone(hz(n), t + i * .05, .5, 'sawtooth', .09)),
    lap: t => [74, 79, 83].forEach((n, i) => tone(hz(n), t + i * .09, .3, 'triangle', .28)), win: t => [74, 78, 81, 86, 81, 86].forEach((n, i) => tone(hz(n), t + i * .13, .4, 'triangle', .3))
  };
  return {
    init, tick, play(n) { if (ac) fx[n](ac.currentTime); }, music(on) { playing = on; if (on) step = 0; },
    engine(v, drift, on) { if (!ac) return; const t = ac.currentTime, f = 48 + v * 105; eng[0].frequency.setTargetAtTime(f, t, .05); eng[1].frequency.setTargetAtTime(f * 1.5, t, .05); engF.frequency.setTargetAtTime(260 + v * 900, t, .08); engG.gain.setTargetAtTime(on ? .055 + v * .035 : 0, t, .08); skG.gain.setTargetAtTime(on && drift ? .07 : 0, t, .05); },
    get muted() { return muted; }, toggle() { muted = !muted; try { localStorage.setItem('ngr-mute', muted ? 1 : 0); } catch {} if (ac) out.gain.setTargetAtTime(muted ? 0 : .8, ac.currentTime, .03); return muted; }
  };
})();
