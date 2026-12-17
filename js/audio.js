/*
 * audio.js - all game sound.
 * Music, coin and crash are WAV files played through <audio> elements (works from file://).
 * The engine is synthesised with the Web Audio API so its pitch can follow the speed smoothly.
 */
(function () {
  'use strict';

  var music = new Audio('assets/sounds/music.wav');
  music.loop = true;
  var effects = {
    coin: new Audio('assets/sounds/coin.wav'),
    crash: new Audio('assets/sounds/crash.wav')
  };

  var ctx = null;          // AudioContext, created on the first user gesture
  var engine = null;       // { oscA, oscB, filter, gain }
  var engineRunning = false;
  var settings = { enabled: true, music: 0.5, sfx: 0.7 };

  /** play() returns a promise that rejects if the browser blocks autoplay; that is harmless. */
  function safePlay(el) {
    var p = el.play();
    if (p && p.catch) { p.catch(function () {}); }
  }

  function buildEngine() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { return; }
    ctx = new Ctx();
    var gain = ctx.createGain();
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    gain.gain.value = 0;
    filter.connect(gain);
    gain.connect(ctx.destination);
    var oscA = ctx.createOscillator();
    var oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'square';
    oscA.frequency.value = 55;
    oscB.frequency.value = 27.5;
    oscA.connect(filter);
    oscB.connect(filter);
    oscA.start();
    oscB.start();
    engine = { oscA: oscA, oscB: oscB, filter: filter, gain: gain };
  }

  function refresh() {
    music.volume = settings.music;
    if (settings.enabled && ctx) { safePlay(music); } else { music.pause(); }
    if (engine && (!settings.enabled || !engineRunning)) {
      engine.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    }
  }

  window.GameAudio = {
    /** Call from any click or key press: browsers only allow audio after a gesture. */
    unlock: function () {
      if (!ctx) { buildEngine(); }
      if (ctx && ctx.state === 'suspended') { ctx.resume(); }
      if (settings.enabled && music.paused) { safePlay(music); }
    },
    configure: function (options) {
      $.extend(settings, options);
      refresh();
    },
    play: function (name) {
      if (!settings.enabled || !effects[name]) { return; }
      var el = effects[name];
      el.volume = settings.sfx;
      el.currentTime = 0;
      safePlay(el);
    },
    setEngine: function (running) {
      engineRunning = running;
      refresh();
    },
    /** ratio: 0 (idle) .. 1 (flat out) */
    updateEngine: function (ratio) {
      if (!engine || !engineRunning || !settings.enabled) { return; }
      var t = ctx.currentTime;
      var freq = 45 + ratio * 110;
      engine.oscA.frequency.setTargetAtTime(freq, t, 0.08);
      engine.oscB.frequency.setTargetAtTime(freq / 2, t, 0.08);
      engine.filter.frequency.setTargetAtTime(300 + ratio * 900, t, 0.08);
      engine.gain.gain.setTargetAtTime(settings.sfx * 0.12, t, 0.08);
    }
  };
}());
