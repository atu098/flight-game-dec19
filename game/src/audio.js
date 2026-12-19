// Skylark Courier — synthesized sound, no audio files.
//
// The engine is two detuned oscillators plus filtered noise whose
// pitch and loudness follow the throttle; chimes, warnings and the
// crash are short envelopes. Everything is created lazily after the
// first user gesture so browsers never block it.
'use strict';

var SKY = window.SKY;

SKY.Audio = (function () {
  var ctx = null;
  var master = null;
  var engineNodes = null;
  var muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
    return true;
  }

  function noiseBuffer() {
    var len = ctx.sampleRate * 1.2;
    var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function startEngine() {
    if (!ensure() || engineNodes) return;
    var oscA = ctx.createOscillator(); oscA.type = 'sawtooth';
    var oscB = ctx.createOscillator(); oscB.type = 'square';
    var noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer(); noise.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 2;
    var gain = ctx.createGain(); gain.gain.value = 0;
    oscA.connect(filter); oscB.connect(filter); noise.connect(filter);
    filter.connect(gain); gain.connect(master);
    oscA.start(); oscB.start(); noise.start();
    engineNodes = { oscA: oscA, oscB: oscB, filter: filter, gain: gain };
  }

  // Called every frame with throttle 0..1 and airspeed m/s.
  function updateEngine(throttle, speed, running) {
    if (!engineNodes) return;
    var t = ctx.currentTime;
    var rpm = running ? 0.24 + throttle * 0.76 : 0;
    var base = 42 + rpm * 96;
    engineNodes.oscA.frequency.setTargetAtTime(base, t, 0.08);
    engineNodes.oscB.frequency.setTargetAtTime(base * 1.494, t, 0.08);
    engineNodes.filter.frequency.setTargetAtTime(
      300 + rpm * 900 + speed * 4, t, 0.1);
    engineNodes.gain.gain.setTargetAtTime(
      running ? 0.035 + throttle * 0.085 : 0, t, 0.12);
  }

  function tone(freq, startIn, dur, type, vol, slideTo) {
    if (!ensure()) return;
    var t0 = ctx.currentTime + startIn;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol || 0.16, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, vol, filterFreq) {
    if (!ensure()) return;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer();
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = filterFreq || 700;
    var gain = ctx.createGain();
    var t0 = ctx.currentTime;
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  return {
    unlock: ensure,
    startEngine: startEngine,
    updateEngine: updateEngine,
    toggleMute: function () {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    isMuted: function () { return muted; },
    click: function () { tone(660, 0, 0.09, 'triangle', 0.1); },
    ringChime: function (combo) {
      var base = 523 * Math.pow(1.059, Math.min(combo, 8));
      tone(base, 0, 0.34, 'sine', 0.18);
      tone(base * 1.5, 0.07, 0.4, 'sine', 0.16);
      tone(base * 2, 0.14, 0.5, 'triangle', 0.12);
    },
    missBuzz: function () { tone(196, 0, 0.28, 'square', 0.07, 147); },
    warning: function () {
      tone(880, 0, 0.13, 'square', 0.06);
      tone(880, 0.18, 0.13, 'square', 0.06);
    },
    touchdown: function () { noiseBurst(0.35, 0.22, 500); tone(98, 0, 0.3, 'sine', 0.2, 62); },
    crash: function () {
      noiseBurst(1.1, 0.5, 900);
      tone(72, 0, 0.9, 'sine', 0.34, 34);
      tone(311, 0.05, 0.5, 'sawtooth', 0.08, 98);
    },
    fanfare: function () {
      var notes = [523, 659, 784, 1047];
      for (var i = 0; i < notes.length; i++) {
        tone(notes[i], i * 0.14, 0.55, 'triangle', 0.16);
      }
    }
  };
})();
