/*
 * game.js - game state, rules, spawning, collisions, scoring and the screen flow.
 */
(function () {
  'use strict';

  var CONFIG = {
    pxPerKmh: 2.6,            // how fast the road scrolls for each km/h
    startSpeed: 100,
    maxCruiseBonus: 130,      // cruise speed tops out at start + bonus
    boost: 80,                // extra km/h while accelerating
    coinPoints: 50,
    timeLimit: 60,
    checkpointEvery: 500,     // metres to the first checkpoint (Time Challenge)
    checkpointGrowth: 100,    // each following gap is this much longer, so the clock wins eventually
    checkpointBonus: 10,      // seconds
    crashPenalty: 5,          // seconds
    lives: 3
  };

  var MODES = {
    endless:  { name: 'Endless Racing', density: 1.0 },
    time:     { name: 'Time Challenge', density: 1.1 },
    survival: { name: 'Survival',       density: 1.35 }
  };

  var CAR_SPRITES = ['red', 'purple', 'taxi', 'green', 'police', 'truck'];

  var state = 'menu';         // menu | countdown | running | paused | crashed | over
  var mode = 'endless';
  var settings = $.extend(
    { sound: true, music: 50, sfx: 70, shake: true, touch: 'auto' },
    Store.get('usr.settings', {})
  );
  var run;                    // data for the current race
  var world;                  // road, entities and player
  var lastFrame = 0;
  var hudCache = {};

  /* ---------------------------------------------------------------- helpers */

  function rand(min, max) { return min + Math.random() * (max - min); }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function bestScore(m) { return Store.get('usr.best.' + m, 0); }
  function playerName() { return Leaderboard.cleanName(Store.get('usr.name', '')); }

  function playerBaseY() {
    var touchSpace = $('body').hasClass('touch-on') ? 90 / Renderer.view.scale : 0;
    return Renderer.view.h - Math.max(130, touchSpace + 80);
  }

  /* ------------------------------------------------------------------ world */

  /** Resets the road. Also used for the animated menu background. */
  function resetWorld() {
    world = {
      scroll: 0,
      time: 0,
      entities: [],
      particles: [],
      shake: 0,
      nextHazard: 250,        // scroll distance at which the next hazard is tried
      nextCoin: 500,
      nextRepair: 6000,
      corridor: [],
      speedRatio: 0,
      player: {
        lane: 1, x: Renderer.laneX(1), y: playerBaseY(), w: 58, h: 108,
        tilt: 0, invulnerable: 0, boost: false
      }
    };
  }

  function resetRun() {
    run = {
      speed: CONFIG.startSpeed * 0.6,
      distance: 0,
      coins: 0,
      level: 1,
      elapsed: 0,
      timeLeft: CONFIG.timeLimit,
      lives: CONFIG.lives,
      nextCheckpoint: CONFIG.checkpointEvery,
      checkpointGap: CONFIG.checkpointEvery,
      countdown: 3,
      crashTimer: 0,
      score: 0,
      saved: false
    };
  }

  /*
   * FAIRNESS: a "safe corridor" guarantees there is always a way through.
   * Positions depend only on the distance scrolled (s), never on time, so we can predict
   * exactly when a new hazard will pass the player and keep it out of the corridor.
   */
  function extendCorridor(untilS) {
    var list = world.corridor;
    if (!list.length) { list.push({ from: -1e9, to: 700, lanes: [1], end: 1 }); }
    while (list[list.length - 1].to < untilS) {
      var last = list[list.length - 1];
      var next = last.end === 1 ? pick([0, 2]) : 1;
      var change = last.to + 420;               // both lanes stay clear while switching
      list.push({ from: last.to, to: change, lanes: [last.end, next], end: next });
      list.push({ from: change, to: change + rand(350, 800), lanes: [next], end: next });
    }
    while (list.length > 2 && list[0].to < world.scroll - 600) { list.shift(); }
  }

  /** Would this hazard ever be in the corridor lane while passing the player? */
  function blocksCorridor(e) {
    var reach = e.h / 2 + world.player.h / 2 + 30;
    var toPlayer = world.player.y - e.y;
    var from = world.scroll + (toPlayer - reach) / e.factor;
    var to = world.scroll + (toPlayer + reach) / e.factor;
    extendCorridor(to + 100);
    return world.corridor.some(function (seg) {
      return seg.from < to && seg.to > from && seg.lanes.indexOf(e.lane) !== -1;
    });
  }

  /** Would two things in the same lane drive through each other while on screen? */
  function overlapsOther(e) {
    var bottom = Renderer.view.h + 150;
    return world.entities.some(function (o) {
      if (o.lane !== e.lane) { return false; }
      var gap = (o.h + e.h) / 2 + 12;
      var dy = e.y - o.y;
      var until = Math.max(0, (bottom - o.y) / o.factor);      // until the other one leaves
      var later = dy + (e.factor - o.factor) * until;
      return Math.abs(dy) < gap || Math.abs(later) < gap || dy * later < 0;
    });
  }

  function spawnHazard() {
    var roll = Math.random();
    var e;
    if (roll < 0.68) {
      var sprite = pick(CAR_SPRITES);
      var truck = sprite === 'truck';
      e = { kind: 'car', sprite: sprite, w: truck ? 62 : 58, h: truck ? 145 : 108, factor: rand(0.62, 0.78) };
    } else if (roll < 0.78) {
      e = { kind: 'cone', sprite: 'cone', w: 46, h: 46, factor: 1 };
    } else if (roll < 0.90) {
      e = { kind: 'barrier', sprite: 'barrier', w: 94, h: 42, factor: 1 };
    } else {
      e = { kind: 'oil', sprite: 'oil', w: 74, h: 64, factor: 1 };
    }
    e.y = -e.h;

    var lanes = [0, 1, 2].sort(function () { return Math.random() - 0.5; });
    for (var i = 0; i < lanes.length; i++) {
      e.lane = lanes[i];
      if (!overlapsOther(e) && !blocksCorridor(e)) {
        world.entities.push(e);
        return;
      }
    }
  }

  /** A short line of coins, placed in the safe lane so they are reachable. */
  function spawnCoins() {
    var sAtPlayer = world.scroll + world.player.y + 60;
    extendCorridor(sAtPlayer + 300);
    var seg = world.corridor.filter(function (c) { return c.to > sAtPlayer; })[0];
    var lane = Math.random() < 0.7 ? seg.end : pick([0, 1, 2]);
    var count = 3 + Math.floor(Math.random() * 4);
    for (var i = 0; i < count; i++) {
      var coin = { kind: 'coin', lane: lane, y: -40 - i * 56, w: 36, h: 36, factor: 1, phase: i * 0.4 };
      if (!overlapsOther(coin)) { world.entities.push(coin); }
    }
  }

  function spawnRepair() {
    var item = { kind: 'repair', lane: pick([0, 1, 2]), y: -60, w: 40, h: 40, factor: 1 };
    if (!overlapsOther(item)) { world.entities.push(item); }
  }

  /** Moves the road and everything on it by `px` world units. */
  function advanceWorld(px, dt, level) {
    world.scroll += px;
    world.time += dt;

    world.entities.forEach(function (e) { e.y += px * e.factor; });
    world.entities = world.entities.filter(function (e) {
      return !e.taken && e.y - e.h / 2 < Renderer.view.h + 20;
    });

    if (world.scroll >= world.nextHazard) {
      spawnHazard();
      var density = MODES[state === 'menu' ? 'endless' : mode].density * (1 + (level - 1) * 0.09);
      world.nextHazard = world.scroll + clamp(rand(250, 400) / density, 135, 400);
    }
    if (world.scroll >= world.nextCoin) {
      spawnCoins();
      world.nextCoin = world.scroll + rand(600, 1100);
    }
    if (mode === 'survival' && state !== 'menu' && world.scroll >= world.nextRepair) {
      spawnRepair();
      world.nextRepair = world.scroll + rand(7000, 11000);
    }

    // Player slides smoothly towards the chosen lane and leans into the turn
    var p = world.player;
    var target = Renderer.laneX(p.lane);
    var step = (target - p.x) * Math.min(1, dt * 16);
    p.x += step;
    p.y = playerBaseY();
    p.tilt = clamp((target - p.x) * 0.0035, -0.22, 0.22);
    p.invulnerable = Math.max(0, p.invulnerable - dt);
  }

  function updateParticles(dt) {
    world.particles.forEach(function (q) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.life -= dt;
    });
    world.particles = world.particles.filter(function (q) { return q.life > 0; });
    world.shake = Math.max(0, world.shake - dt * 40);
  }

  function burst(x, y, colors, count, power) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = rand(0.2, 1) * power;
      var life = rand(0.3, 0.8);
      world.particles.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: rand(3, 9), color: pick(colors), life: life, max: life
      });
    }
  }

  function floatText(text, color) {
    var p = world.player;
    world.particles.push({ x: p.x, y: p.y - 70, vx: 0, vy: -70, text: text, color: color, life: 0.8, max: 0.8 });
  }

  /* -------------------------------------------------------------- collision */

  /** Axis-aligned box test with slightly shrunken boxes, so near misses feel fair. */
  function collides(p, e) {
    var ex = Renderer.laneX(e.lane);
    var shrink = (e.kind === 'coin' || e.kind === 'repair') ? 1 : 0.82;
    return Math.abs(p.x - ex) < (p.w + e.w) / 2 * shrink &&
           Math.abs(p.y - e.y) < (p.h + e.h) / 2 * (shrink === 1 ? 1 : 0.9);
  }

  function handleCollisions() {
    var p = world.player;
    world.entities.forEach(function (e) {
      if (e.taken || state !== 'running' || !collides(p, e)) { return; }

      if (e.kind === 'coin') {
        e.taken = true;
        run.coins++;
        GameAudio.play('coin');
        floatText('+' + CONFIG.coinPoints, '#ffd93d');
        burst(Renderer.laneX(e.lane), e.y, ['#ffd93d', '#fff3b0'], 10, 160);
      } else if (e.kind === 'repair') {
        e.taken = true;
        run.lives = Math.min(CONFIG.lives, run.lives + 1);
        GameAudio.play('coin');
        floatText('REPAIRED', '#4dffa0');
      } else if (e.kind === 'oil') {
        e.taken = true;
        run.speed *= 0.55;
        world.shake = 10;
        floatText('SLIPPED!', '#b69cff');
      } else if (p.invulnerable <= 0) {
        crash(e);
      }
    });
  }

  function crash(e) {
    e.taken = true;
    GameAudio.play('crash');
    world.shake = 26;
    burst(world.player.x, world.player.y - 45, ['#ff8a1f', '#ffd93d', '#ff2e55', '#777'], 60, 320);
    run.speed = CONFIG.startSpeed * 0.5;
    world.player.invulnerable = 1.8;

    if (mode === 'time') {
      run.timeLeft = Math.max(0, run.timeLeft - CONFIG.crashPenalty);
      floatText('-' + CONFIG.crashPenalty + ' s', '#ff5470');
    } else if (mode === 'survival' && run.lives > 1) {
      run.lives--;
      floatText('-1 LIFE', '#ff5470');
    } else {
      if (mode === 'survival') { run.lives = 0; }
      // Let the explosion play briefly before showing the results
      state = 'crashed';
      run.crashTimer = 0.9;
      world.player.invulnerable = 0;
      GameAudio.setEngine(false);
    }
  }

  /* ----------------------------------------------------------------- update */

  function updateRunning(dt) {
    var held = Controls.held;
    var cruise = CONFIG.startSpeed + Math.min(CONFIG.maxCruiseBonus, run.score * 0.03);
    var target = held.down ? cruise * 0.55 : held.up ? cruise + CONFIG.boost : cruise;
    var rate = held.down ? 160 : 90;                    // km/h per second
    run.speed += clamp(target - run.speed, -rate * dt, rate * dt);
    world.player.boost = held.up && !held.down;

    run.elapsed += dt;
    run.level = 1 + Math.floor(run.elapsed / 20);       // difficulty rises over time

    advanceWorld(run.speed * CONFIG.pxPerKmh * dt, dt, run.level);
    run.distance += run.speed / 3.6 * dt;
    handleCollisions();
    run.score = Math.floor(run.distance) + run.coins * CONFIG.coinPoints;

    var maxSpeed = CONFIG.startSpeed + CONFIG.maxCruiseBonus + CONFIG.boost;
    world.speedRatio = clamp(run.speed / maxSpeed, 0, 1);
    GameAudio.updateEngine(world.speedRatio);

    if (mode === 'time' && state === 'running') {
      run.timeLeft -= dt;
      if (run.distance >= run.nextCheckpoint) {
        run.checkpointGap += CONFIG.checkpointGrowth;
        run.nextCheckpoint += run.checkpointGap;
        run.timeLeft += CONFIG.checkpointBonus;
        flash('+' + CONFIG.checkpointBonus + ' SEC');
      }
      if (run.timeLeft <= 0) {
        run.timeLeft = 0;
        endGame('Time\u2019s Up!');
      }
    }
  }

  function update(dt) {
    if (state === 'menu') {
      // Attract mode: the car follows the safe corridor by itself
      var s = world.scroll + 260;
      extendCorridor(s);
      var seg = world.corridor.filter(function (c) { return c.to > s; })[0];
      world.player.lane = seg.end;
      world.player.invulnerable = 0;
      advanceWorld(330 * dt, dt, 1);
    } else if (state === 'countdown') {
      var before = Math.ceil(run.countdown);
      run.countdown -= dt;
      var after = Math.ceil(run.countdown);
      advanceWorld(0, dt, 1);
      if (after !== before) { flash(after > 0 ? String(after) : 'GO!'); }
      if (run.countdown <= 0) {
        state = 'running';
        GameAudio.setEngine(true);
      }
    } else if (state === 'running') {
      updateRunning(dt);
    } else if (state === 'crashed') {
      run.crashTimer -= dt;
      if (run.crashTimer <= 0) { endGame(mode === 'survival' ? 'Out of Lives' : 'Game Over'); }
    }
    if (state !== 'paused') { updateParticles(dt); }
  }

  /* -------------------------------------------------------------------- HUD */

  /** Touches the DOM only when a value actually changed. */
  function setText(id, value) {
    if (hudCache[id] !== value) {
      hudCache[id] = value;
      $('#' + id).text(value);
    }
  }

  function updateHud() {
    setText('hud-score', run.score);
    setText('hud-distance', Math.floor(run.distance) + ' m');
    setText('hud-coins', run.coins);
    setText('hud-best', Math.max(bestScore(mode), run.score));
    setText('hud-speed', Math.round(state === 'countdown' ? 0 : run.speed));

    var warn = false;
    if (mode === 'time') {
      setText('hud-mode-label', 'Time');
      setText('hud-mode-value', Math.ceil(run.timeLeft) + ' s');
      warn = run.timeLeft <= 10;
    } else if (mode === 'survival') {
      setText('hud-mode-label', 'Lives');
      setText('hud-mode-value', new Array(run.lives + 1).join('\u2665') || '\u2013');
      warn = run.lives <= 1;
    } else {
      setText('hud-mode-label', 'Level');
      setText('hud-mode-value', run.level);
    }
    $('#hud-mode-value').parent().toggleClass('warn', warn);
    $('#hud-speedbar').css('width', Math.round(world.speedRatio * 100) + '%');
  }

  var flashTimer = null;
  function flash(text) {
    var $m = $('#hud-message');
    clearTimeout(flashTimer);
    $m.text(text).removeClass('pop');
    void $m[0].offsetWidth;                 // restart the CSS animation
    $m.addClass('pop');
    flashTimer = setTimeout(function () { $m.text(''); }, 800);
  }

  /* ------------------------------------------------------------ screen flow */

  function showScreen(id) {
    $('.screen').removeClass('active');
    if (id) { $('#' + id).addClass('active'); }
    if (document.activeElement && document.activeElement.blur) { document.activeElement.blur(); }
  }

  function applyTouchSetting() {
    var coarse = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    var on = settings.touch === 'on' || (settings.touch === 'auto' && coarse);
    var playing = state === 'countdown' || state === 'running' || state === 'crashed';
    $('body').toggleClass('touch-on', on);
    $('#touch-controls').toggleClass('hidden', !(on && playing));
  }

  function setState(next) {
    state = next;
    applyTouchSetting();
  }

  function startGame() {
    saveScore();                       // never lose the previous run's score
    GameAudio.unlock();
    Controls.releaseAll();
    resetRun();
    setState('countdown');
    resetWorld();
    hudCache = {};
    GameAudio.setEngine(false);
    showScreen(null);
    $('#hud').removeClass('hidden');
    flash('3');
  }

  function pauseGame() {
    if (state !== 'running' && state !== 'countdown') { return; }
    run.resumeTo = state;
    setState('paused');
    GameAudio.setEngine(false);
    Controls.releaseAll();
    showScreen('screen-pause');
  }

  function resumeGame() {
    if (state !== 'paused') { return; }
    setState(run.resumeTo);
    GameAudio.setEngine(state === 'running');
    showScreen(null);
  }

  function goHome() {
    saveScore();
    setState('menu');
    run = null;
    mode = $('.mode.selected').data('mode');
    resetWorld();
    GameAudio.setEngine(false);
    $('#hud').addClass('hidden');
    $('#home-best').text(bestScore(mode));
    showScreen('screen-home');
  }

  function endGame(title) {
    setState('over');
    GameAudio.setEngine(false);
    Controls.releaseAll();

    var previous = bestScore(mode);
    var record = run.score > previous;
    if (record) { Store.set('usr.best.' + mode, run.score); }

    $('#over-title').text(title);
    $('#over-record').toggleClass('hidden', !record);
    $('#over-score').text(run.score);
    $('#over-best').text(Math.max(previous, run.score));
    $('#over-distance').text(Math.floor(run.distance) + ' m');
    $('#over-coins').text(run.coins);
    $('#over-name').val(playerName());
    $('#btn-save').prop('disabled', false).text('Save Score');
    showScreen('screen-over');
  }

  /** Sends the finished run to the leaderboard exactly once. */
  function saveScore() {
    if (state !== 'over' || !run || run.saved || run.score <= 0) { return; }
    run.saved = true;
    var name = Leaderboard.cleanName($('#over-name').val());
    Store.set('usr.name', name);
    $('#player-name').val(name);
    $('#btn-save').prop('disabled', true).text('Saved');
    Leaderboard.submit({
      name: name, score: run.score, distance: Math.floor(run.distance),
      mode: mode, date: new Date().toISOString()
    }).fail(function () { $('#btn-save').text('Saved locally'); });
  }

  /* --------------------------------------------------------------- settings */

  function applySettings() {
    Store.set('usr.settings', settings);
    GameAudio.configure({ enabled: settings.sound, music: settings.music / 100, sfx: settings.sfx / 100 });
    $('.btn-sound').text('Sound: ' + (settings.sound ? 'ON' : 'OFF'));
    $('.btn-mute').html(settings.sound ? '&#128266;' : '&#128263;');
    $('#set-sound').prop('checked', settings.sound);
    $('#set-shake').prop('checked', settings.shake);
    $('#set-music').val(settings.music);
    $('#set-sfx').val(settings.sfx);
    $('#set-touch').val(settings.touch);
    applyTouchSetting();
  }

  function toggleSound() {
    settings.sound = !settings.sound;
    GameAudio.unlock();
    applySettings();
  }

  /* ----------------------------------------------------------------- wiring */

  function bindUi() {
    $('#btn-start').on('click', startGame);
    $('.btn-restart').on('click', startGame);
    $('.btn-home').on('click', goHome);
    $('#btn-pause').on('click', pauseGame);
    $('#btn-resume').on('click', resumeGame);
    $('.btn-sound, .btn-mute').on('click', function () { toggleSound(); this.blur(); });

    $('.mode').on('click', function () {
      $('.mode').removeClass('selected').attr('aria-checked', 'false');
      $(this).addClass('selected').attr('aria-checked', 'true');
      mode = $(this).data('mode');
      $('#home-best').text(bestScore(mode));
    });

    $('#player-name').val(Store.get('usr.name', '')).on('input', function () {
      Store.set('usr.name', $(this).val());
    });

    $('[data-open]').on('click', function () {
      var id = $(this).data('open');
      if (id === 'modal-board') {
        saveScore();
        $('.tab').removeClass('selected').filter('[data-mode="' + mode + '"]').addClass('selected');
        Leaderboard.render(mode);
      }
      $('#' + id).addClass('open');
      this.blur();
    });
    $('.btn-close').on('click', function () { $(this).closest('.modal').removeClass('open'); });
    $('.modal').on('click', function (e) { if (e.target === this) { $(this).removeClass('open'); } });

    $('.tab').on('click', function () {
      $('.tab').removeClass('selected');
      $(this).addClass('selected');
      Leaderboard.render($(this).data('mode'));
    });

    $('#save-form').on('submit', function (e) { e.preventDefault(); saveScore(); });

    $('#set-sound').on('change', toggleSound);
    $('#set-shake').on('change', function () { settings.shake = this.checked; applySettings(); });
    $('#set-music').on('input', function () { settings.music = +this.value; applySettings(); });
    $('#set-sfx').on('input', function () { settings.sfx = +this.value; applySettings(); });
    $('#set-touch').on('change', function () { settings.touch = this.value; applySettings(); });
    $('#btn-reset').on('click', function () {
      if (!window.confirm('Erase all high scores and the local leaderboard?')) { return; }
      Object.keys(MODES).forEach(function (m) { Store.set('usr.best.' + m, 0); });
      Leaderboard.reset();
      $('#home-best').text(0);
    });

    Controls.on('left', function () { steer(-1); });
    Controls.on('right', function () { steer(1); });
    Controls.on('mute', toggleSound);
    Controls.on('pause', function () {
      var $open = $('.modal.open');
      if ($open.length) { $open.removeClass('open'); }
      else if (state === 'paused') { resumeGame(); }
      else { pauseGame(); }
    });

    $(document).one('pointerdown keydown', function () { GameAudio.unlock(); });
    $(document).on('visibilitychange', function () { if (document.hidden) { pauseGame(); } });
    $(window).on('blur', pauseGame);
    $(window).on('resize orientationchange', function () {
      Renderer.resize();
      world.entities = [];                  // old positions no longer match the new screen
      world.corridor = [];
      world.player.x = Renderer.laneX(world.player.lane);
      world.player.y = playerBaseY();
    });
  }

  function steer(direction) {
    if (state !== 'running' && state !== 'countdown') { return; }
    world.player.lane = clamp(world.player.lane + direction, 0, 2);
  }

  /* -------------------------------------------------------------- main loop */

  function frame(now) {
    var dt = Math.min((now - lastFrame) / 1000 || 0, 0.05);   // cap after tab switches
    lastFrame = now;
    update(dt);
    Renderer.draw({
      scroll: world.scroll, time: world.time, entities: world.entities, player: world.player,
      particles: world.particles, shake: settings.shake && state !== 'paused' ? world.shake : 0,
      speedRatio: state === 'running' ? world.speedRatio : 0
    });
    if (run && state !== 'menu') { updateHud(); }
    window.requestAnimationFrame(frame);
  }

  $(function () {
    Renderer.init(document.getElementById('game-canvas'));
    bindUi();
    applySettings();
    resetWorld();
    $('#home-best').text(bestScore(mode));
    window.requestAnimationFrame(frame);
  });

  // Read-only window into the game, used for testing (see README).
  window.Game = {
    snapshot: function () {
      return $.extend({ state: state, mode: mode }, run, {
        lane: world.player.lane, x: world.player.x, y: world.player.y,
        entities: world.entities.map(function (e) {
          return { kind: e.kind, lane: e.lane, y: e.y, h: e.h, factor: e.factor };
        })
      });
    }
  };
}());
