/*
 * The House of Yog — ambient soundscape
 * ------------------------------------------------------------
 * Everything here is synthesised live with the Web Audio API.
 * No audio files are needed, and the sound never loops or repeats.
 *
 *   • Tanpura drone  (Pa · Sa · Sa · low Sa), with the "jawari" shimmer
 *   • The Ganga      (soft brown-noise river with slow swells)
 *   • Singing bowls  (struck every so often)
 *   • Aarti bells    (fade in as the visitor scrolls into the night sections)
 */
(() => {
  "use strict";
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { window.HOYSound = null; return; }

  const SA = 138.59;                         // C#3, a traditional tanpura tonic
  const PATTERN = [SA * 0.75, SA, SA, SA * 0.5];
  const GAP = 1.3;                           // seconds between plucks
  const MASTER_LEVEL = 0.85;

  let ctx, master, reverbSend, tanpuraBus, bellBus, riverGain, sparkleGain;
  let warmWave, brightWave;
  let built = false, on = false, timer = null;
  let nextPluck = 0, pluckIdx = 0, nextBowl = 0, nextBell = 0;
  let night = 0;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function noiseBuffer(seconds, brown) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (brown) { last = (last + 0.02 * white) / 1.02; d[i] = last * 3.5; }
        else d[i] = white;
      }
      // crossfade the ends so the loop is seamless
      const fade = Math.floor(ctx.sampleRate * 0.5);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        d[i] = d[i] * k + d[len - fade + i] * (1 - k);
      }
    }
    return buf;
  }

  function impulse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function lfo(freq, depth, target) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start();
  }

  function build() {
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.05; comp.release.value = 0.4;
    master.connect(comp).connect(ctx.destination);

    // a long, soft hall, like a stone ghat at dawn
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(5.5, 2.8);
    const wet = ctx.createGain(); wet.gain.value = 0.6;
    reverb.connect(wet).connect(master);
    reverbSend = reverb;

    // tanpura
    tanpuraBus = ctx.createGain();
    tanpuraBus.gain.value = 0.3;
    const soften = ctx.createBiquadFilter();
    soften.type = "lowpass"; soften.frequency.value = 3200; soften.Q.value = 0.3;
    tanpuraBus.connect(soften);
    soften.connect(master);
    const tSend = ctx.createGain(); tSend.gain.value = 0.55;
    soften.connect(tSend).connect(reverbSend);

    const N = 28;
    const real = new Float32Array(N), warm = new Float32Array(N), bright = new Float32Array(N);
    for (let k = 1; k < N; k++) {
      warm[k] = 1 / Math.pow(k, 1.15);
      bright[k] = Math.exp(-((k - 11) ** 2) / 22) * (k % 2 ? 1 : 0.7);
    }
    warmWave = ctx.createPeriodicWave(real, warm);
    brightWave = ctx.createPeriodicWave(real, bright);

    // bells and bowls
    bellBus = ctx.createGain();
    bellBus.gain.value = 1;
    bellBus.connect(master);
    const bSend = ctx.createGain(); bSend.gain.value = 0.9;
    bellBus.connect(bSend).connect(reverbSend);

    // the river: low, rounded water
    const river = ctx.createBufferSource();
    river.buffer = noiseBuffer(8, true);
    river.loop = true;
    const rLow = ctx.createBiquadFilter(); rLow.type = "lowpass"; rLow.frequency.value = 520;
    const rHigh = ctx.createBiquadFilter(); rHigh.type = "highpass"; rHigh.frequency.value = 70;
    const swell = ctx.createGain(); swell.gain.value = 0.8;
    lfo(0.06, 0.22, swell.gain);
    lfo(0.017, 160, rLow.frequency);
    riverGain = ctx.createGain(); riverGain.gain.value = 0.16;
    river.connect(rHigh).connect(rLow).connect(swell).connect(riverGain).connect(master);
    river.start();

    // the river: light glinting over stones
    const spark = ctx.createBufferSource();
    spark.buffer = noiseBuffer(6, false);
    spark.loop = true;
    const sBand = ctx.createBiquadFilter(); sBand.type = "bandpass"; sBand.frequency.value = 2600; sBand.Q.value = 0.8;
    const sMod = ctx.createGain(); sMod.gain.value = 0.5;
    lfo(0.11, 0.45, sMod.gain);
    sparkleGain = ctx.createGain(); sparkleGain.gain.value = 0.012;
    spark.connect(sBand).connect(sMod).connect(sparkleGain).connect(master);
    spark.start();

    document.addEventListener("visibilitychange", () => {
      if (!on) return;
      if (document.hidden) ctx.suspend();
      else ctx.resume();
    });
    built = true;
  }

  /* one tanpura string: a warm body, then the jawari shimmer blooming out of it */
  function pluck(t, f) {
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(tanpuraBus);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = rnd(-0.25, 0.25); out.disconnect(); out.connect(pan).connect(tanpuraBus); }

    const voice = (wave, freq, peak, attack, hold, decay) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.setPeriodicWave(wave);
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.setTargetAtTime(peak * 0.7, t + attack, hold);
      g.gain.setTargetAtTime(0.0001, t + attack + hold, decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + attack + hold + decay * 6);
    };
    voice(warmWave, f, 0.5, 0.015, 0.4, 1.4);
    voice(warmWave, f * 1.0011, 0.22, 0.02, 0.4, 1.5);
    voice(brightWave, f, 0.16, 0.55, 0.8, 1.1);
  }

  /* singing bowl: inharmonic partials with a slow beating shimmer */
  function bowl(t, f, vol) {
    const parts = [[1, 1, 13], [2.71, 0.45, 9], [5.12, 0.2, 5.5], [8.21, 0.08, 3.2]];
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const dest = pan || bellBus;
    if (pan) { pan.pan.value = rnd(-0.5, 0.5); pan.connect(bellBus); }
    for (const [ratio, amp, decay] of parts) {
      for (const det of [1, 1.0028]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f * ratio * det;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * amp * 0.5), t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + decay + 0.1);
      }
    }
  }

  /* small brass temple bell, as rung during Ganga Aarti */
  function templeBell(t, vol) {
    const f = pick([880, 932, 988]);
    const parts = [[1, 1, 3.2], [2.4, 0.5, 2.2], [3.9, 0.35, 1.4], [5.4, 0.2, 0.9], [6.8, 0.12, 0.6]];
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const dest = pan || bellBus;
    if (pan) { pan.pan.value = rnd(-0.7, 0.7); pan.connect(bellBus); }
    for (const [ratio, amp, decay] of parts) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f * ratio * rnd(0.998, 1.002);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * amp), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + decay + 0.1);
    }
  }

  function schedule() {
    const now = ctx.currentTime;
    if (nextPluck < now - 1) nextPluck = now + 0.1; // after the tab was hidden
    const ahead = now + 0.5;
    while (nextPluck < ahead) {
      pluck(nextPluck, PATTERN[pluckIdx % 4]);
      nextPluck += pluckIdx % 4 === 3 ? GAP + 1.0 : GAP + rnd(-0.03, 0.03);
      pluckIdx++;
    }
    if (nextBowl < ahead) {
      bowl(Math.max(now, nextBowl), pick([SA * 2, SA * 3, SA * 1.5]), 0.11);
      nextBowl = now + rnd(22, 40);
    }
    if (night > 0.25 && nextBell < ahead) {
      // bells come in little clusters, like a priest's hand bell
      const n = Math.random() < 0.5 ? 1 : 3;
      for (let i = 0; i < n; i++) templeBell(Math.max(now, nextBell) + i * rnd(0.32, 0.45), 0.05 * night);
      nextBell = now + rnd(6, 12) / night;
    }
  }

  function ramp(param, value, time) {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + time);
  }

  const api = {
    isOn: () => on,
    start() {
      if (!built) build();
      ctx.resume();
      if (on) return;
      on = true;
      const now = ctx.currentTime;
      nextPluck = now + 0.6;
      nextBowl = now + 0.05;    // a single bowl to welcome the visitor
      nextBell = now + 4;
      ramp(master.gain, MASTER_LEVEL, 4);
      clearInterval(timer);
      timer = setInterval(schedule, 150);
      schedule();
    },
    stop() {
      if (!built || !on) return;
      on = false;
      ramp(master.gain, 0, 1.6);
      setTimeout(() => { if (!on) { clearInterval(timer); ctx.suspend(); } }, 1800);
    },
    toggle() { on ? api.stop() : api.start(); return on; },
    /* 0 = morning on the river, 1 = night at the aarti */
    setScene({ river = 1, nightness = 0 } = {}) {
      if (!built) return;
      night = nightness;
      ramp(riverGain.gain, 0.06 + 0.12 * river, 1.2);
      ramp(sparkleGain.gain, 0.004 + 0.01 * river, 1.2);
    },
    bowl() { if (on) bowl(ctx.currentTime + 0.02, SA * 2, 0.16); },
    bell() { if (on) [0, 0.4, 0.8].forEach((d) => templeBell(ctx.currentTime + d, 0.07)); },
  };
  window.HOYSound = api;
})();
